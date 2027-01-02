"""Review engine: queue building, answering, undo, rebuild, history, statistics and progress."""

from __future__ import annotations

import json
import re
import sqlite3
from collections import Counter
from collections.abc import Iterable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from . import cedict, checks, hsk, readings, resources
from . import labels as labels_mod
from .content import (
    CARD_KEY_SQL,
    CHARACTER_STATUS_SQL,
    LESSON_SQL,
    LEVEL_SQL,
    OBJECT_CHARACTERS_SQL,
    answer_payload,
    card_label,
    card_level,
    card_parts,
    card_title,
    hanzi_of,
    iso,
    item_status,
    lesson_sql,
    list_words,
    mastered_days,
    prompt_payload,
    ready_sql,
    shares_hanzi,
)
from .db import CARD_KINDS, Tx
from .scheduler import CardState, Rating, ReviewContext, Scheduler, make_scheduler
from .settings import get_settings, scheduler_from_settings

# The answers that count. The log is append-only, so a rating changed afterwards (change_rating()) is a new row whose
# `replaces` names the row it stands for. It replaces that row and the card's later answers of the same session, which
# followed from the old rating. Everything that counts or replays answers reads ANSWERS, never review_log itself;
# replaced rows only show in a card's history.
REPLACED_SQL = (
    "EXISTS (SELECT 1 FROM review_log r WHERE r.replaces IS NOT NULL AND r.card_id = x.card_id "
    "AND r.session_id IS x.session_id AND x.id >= r.replaces AND x.id < r.id)"
)
ANSWERS = f"(SELECT x.* FROM review_log x WHERE NOT {REPLACED_SQL})"

AFTER_ALL = 1000000000  # an item without a character of its level (a word too) comes after every character of the level

# A linked object (one that is also a character) is introduced at whichever comes first: right before the first
# character that uses it as a component, or right after its own character's scene cards. This is the second case: its
# own character is on the object's level, and no character of that level that uses it comes earlier or at the same place.
AFTER_OWN_CHARACTER_SQL = f"""EXISTS (
  SELECT 1 FROM object o JOIN character own ON own.id = o.character_id
  WHERE o.id = c.object_id AND own.level = {LEVEL_SQL} AND NOT EXISTS (
    SELECT 1 FROM character_object co JOIN character ch ON ch.id = co.character_id
    WHERE co.object_id = o.id AND ch.level = own.level
      AND {LESSON_SQL} <= {lesson_sql("own")}))"""
KIND_RANK_SQL = (
    "CASE c.kind WHEN 'guest' THEN 0 WHEN 'place' THEN 1 "
    f"WHEN 'object' THEN CASE WHEN {AFTER_OWN_CHARACTER_SQL} THEN 5 ELSE 2 END "
    "WHEN 'scene_read' THEN 3 WHEN 'scene_write' THEN 4 ELSE 6 END"
)  # words come last

# order of a card within its level: the lesson position of its character, or of the first character of that level
# that uses the guest / place / object or is linked to the object (a character of another level does not count: its
# position means nothing here); words keep the order they were added in (their cards' ids)
ORDER_SQL = f"""
COALESCE(
  (SELECT {LESSON_SQL} FROM character ch WHERE ch.id = c.character_id),
  (SELECT MIN({LESSON_SQL}) FROM character ch WHERE ch.guest_id = c.guest_id AND ch.level = {LEVEL_SQL}),
  (SELECT MIN({LESSON_SQL}) FROM character ch WHERE ch.place_id = c.place_id AND ch.level = {LEVEL_SQL}),
  (SELECT MIN({LESSON_SQL}) FROM character ch JOIN object o ON o.id = c.object_id
     WHERE {OBJECT_CHARACTERS_SQL} AND ch.level = {LEVEL_SQL}),
  {AFTER_ALL}
)
"""


def parse_dt(s: str | None) -> datetime | None:
    return datetime.fromisoformat(s) if s else None


def row_to_state(row: sqlite3.Row) -> CardState:
    return CardState(
        state=row["state"],
        due_at=parse_dt(row["due_at"]),
        interval_days=row["interval_days"],
        prev_interval_days=row["prev_interval_days"],
        ease=row["ease"],
        step=row["step"],
        reps=row["reps"],
        successes=row["successes"],
        lapses=row["lapses"],
        consecutive_failures=row["consecutive_failures"],
        last_reviewed_at=parse_dt(row["last_reviewed_at"]),
    )


def write_state(conn: sqlite3.Connection, card_id: int, st: CardState) -> None:
    conn.execute(
        "UPDATE card SET state=?, due_at=?, interval_days=?, prev_interval_days=?, ease=?, step=?, reps=?, "
        "successes=?, lapses=?, consecutive_failures=?, last_reviewed_at=? WHERE id=?",
        (
            st.state,
            iso(st.due_at),
            st.interval_days,
            st.prev_interval_days,
            st.ease,
            st.step,
            st.reps,
            st.successes,
            st.lapses,
            st.consecutive_failures,
            iso(st.last_reviewed_at),
            card_id,
        ),
    )


def make_ctx(settings: dict[str, Any], now: datetime, card_id: int, think_ms: int | None = None) -> ReviewContext:
    return ReviewContext(now=now, card_id=card_id, think_ms=think_ms, day_start_hour=int(settings["day_start_hour"]))


# --------------------------------------------------------------------------- queue
SCOPE_KEYS = ("kinds", "level", "level_from", "level_to", "up_to", "mode")


def level_bounds(flt: dict[str, Any]) -> tuple[int | None, int | None]:
    """Session scope -> (lowest, highest) level, either may be None (open).
    level = one level; level_from/level_to = a range; up_to = every level up to N."""
    if flt.get("level") is not None:
        return int(flt["level"]), int(flt["level"])
    lo = flt.get("level_from")
    hi = flt.get("level_to") if flt.get("level_to") is not None else flt.get("up_to")
    lo, hi = (int(lo) if lo is not None else None), (int(hi) if hi is not None else None)
    if lo is not None and hi is not None and lo > hi:
        lo, hi = hi, lo
    return lo, hi


def _filter_sql(flt: dict[str, Any], settings: dict[str, Any] | None = None) -> tuple[str, list[Any]]:
    where = ["c.suspended = 0", ready_sql(settings)]
    args: list[Any] = []
    kinds = flt.get("kinds")
    if kinds:
        where.append(f"c.kind IN ({', '.join('?' for _ in kinds)})")
        args.extend(kinds)
    lo, hi = level_bounds(flt)
    if lo is not None:
        where.append(f"{LEVEL_SQL} >= ?")
        args.append(lo)
    if hi is not None:
        where.append(f"{LEVEL_SQL} <= ?")
        args.append(hi)
    return " AND ".join(where), args


# New cards come in two groups with their own daily limits: words, and every other card.
NEW_GROUPS = {"cards": ("c.kind <> 'word_read'", "new_per_day"), "words": ("c.kind = 'word_read'", "new_words_per_day")}


def _new_scope(conn: sqlite3.Connection, where: str, args: list[Any], settings: dict[str, Any], group: str | None = None) -> tuple[str, list[Any]]:
    """Where new cards (of one group, or of both) may come from. With introduce_lowest_level_first, only the
    lowest level (within the session scope) that still has new cards of that group, so levels are learned
    one after another. Locked words are not ready, so they never hold a level back."""
    if group is None:
        parts = [_new_scope(conn, where, args, settings, g) for g in NEW_GROUPS]
        return "(" + " OR ".join(f"({w})" for w, _ in parts) + ")", [a for _, a_ in parts for a in a_]
    where_new, args_new = f"{where} AND c.state = 'new' AND {NEW_GROUPS[group][0]}", list(args)
    if settings.get("introduce_lowest_level_first", True):
        lowest = conn.execute(f"SELECT MIN({LEVEL_SQL}) FROM card c WHERE {where_new}", args_new).fetchone()[0]
        if lowest is not None:
            where_new += f" AND {LEVEL_SQL} = ?"
            args_new.append(lowest)
    return where_new, args_new


def new_left(conn: sqlite3.Connection, where: str, args: list[Any], settings: dict[str, Any], now: datetime) -> dict[str, int]:
    """New cards that may still be introduced today, per group: min(available, daily limit - introduced today)."""
    done = today_counts(conn, settings, now)
    out = {}
    for group, (_, limit_key) in NEW_GROUPS.items():
        where_new, args_new = _new_scope(conn, where, args, settings, group)
        avail = conn.execute(f"SELECT COUNT(*) FROM card c WHERE {where_new}", args_new).fetchone()[0]
        out[group] = max(0, min(avail, int(settings[limit_key]) - done[f"new_done_{group}"]))
    return out


def study_day_start(settings: dict[str, Any], now: datetime) -> datetime:
    return make_ctx(settings, now, 0).day_start(now)


# What "due" means: the only definition, for every number of due cards (sidebar, bottom bar, Today, the forecast's
# today bar, Levels) and for the queue. A card in review is due from the start of its due study day
# (day_start_hour), compared by study day: due before the next study day starts, overdue ones included. A card in
# learning or relearning is due once its step (minutes) has passed. A session still gives a learning card whose step
# has not passed when nothing else is left (next_card(), step 4); counts leave it out (queue_counts' "waiting").
LEARNING_SQL = "c.state IN ('learning','relearning')"


def next_day_start(settings: dict[str, Any], now: datetime) -> datetime:
    return study_day_start(settings, now) + timedelta(days=1)


def due_now_sql(settings: dict[str, Any], now: datetime) -> tuple[str, tuple[str, str]]:
    return (f"(({LEARNING_SQL} AND c.due_at <= ?) OR (c.state = 'review' AND c.due_at < ?))", (iso(now), iso(next_day_start(settings, now))))


def due_count(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> int:
    """Cards that can be reviewed now, of every type: the sidebar's and bottom bar's badge, Today's "due now", the
    forecast's today bar and a full review session's learning + reviews (queue_counts) all show this number."""
    cond, args = due_now_sql(settings, now)
    return conn.execute(f"SELECT COUNT(*) FROM card c WHERE c.suspended = 0 AND {ready_sql(settings)} AND {cond}", args).fetchone()[0]


def today_counts(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> dict[str, int]:
    start = iso(study_day_start(settings, now))
    words = conn.execute("SELECT COUNT(*) FROM card WHERE introduced_at >= ? AND kind = 'word_read'", (start,)).fetchone()[0]
    cards = conn.execute("SELECT COUNT(*) FROM card WHERE introduced_at >= ? AND kind <> 'word_read'", (start,)).fetchone()[0]
    reviews_done = conn.execute(f"SELECT COUNT(*) FROM {ANSWERS} WHERE reviewed_at >= ? AND state_before = 'review'", (start,)).fetchone()[0]
    return {"new_done": cards, "new_done_cards": cards, "new_done_words": words, "reviews_done": reviews_done}


PHASES = ("reviews", "new")


def queue_counts(conn: sqlite3.Connection, flt: dict[str, Any], settings: dict[str, Any], now: datetime, phase: str | None = None) -> dict[str, int]:
    """Cards left: learning, due reviews and new cards for today. A session phase narrows it: 'reviews' has
    no new cards, 'new' no due reviews (cards in learning count in both). In mode 'due', learning + review is
    due_count() for the filter (due_now_sql). `waiting`: cards in learning whose step has not passed yet (not due;
    a session gives them last)."""
    where, args = _filter_sql(flt, settings)
    mode = flt.get("mode", "due")
    now_s = iso(now)
    learning, waiting = conn.execute(
        f"SELECT COALESCE(SUM(c.due_at <= ?), 0), COALESCE(SUM(c.due_at > ?), 0) FROM card c WHERE {where} AND {LEARNING_SQL}",
        (now_s, now_s, *args),
    ).fetchone()
    review = 0
    if mode in ("due", "overdue") and phase != "new":
        # due by study day; overdue: due before today's study day
        cutoff = study_day_start(settings, now) if mode == "overdue" else next_day_start(settings, now)
        review = conn.execute(f"SELECT COUNT(*) FROM card c WHERE {where} AND c.state = 'review' AND c.due_at < ?", (*args, iso(cutoff))).fetchone()[0]
    new, new_words = 0, 0
    if mode in ("due", "new") and phase != "reviews":
        left = new_left(conn, where, args, settings, now)
        new, new_words = left["cards"] + left["words"], left["words"]
    return {"learning": learning, "review": review, "new": new, "new_words": new_words, "waiting": waiting}


SPACING = 5  # other cards between two about the same item or with a hanzi in common (content.shares_hanzi), where there are any


def _spaced(conn: sqlite3.Connection, recent: list[set[str]], queries: list[tuple[str, tuple]]) -> tuple[sqlite3.Row | None, sqlite3.Row | None]:
    """The first card of the queries (`SELECT c.*, key …`), in their order, that shares nothing with the cards just answered
    (`recent`, newest first); and the one to take when there is none: related to the card answered the longest ago."""
    best, ago = None, -1
    for sql, args in queries:
        for row in conn.execute(sql, args):
            mine = hanzi_of(row["kind"], row["item_key"])
            near = next((i for i, keys in enumerate(recent) if keys & mine), None)
            if near is None:
                return row, None
            if near > ago:
                best, ago = row, near
    return None, best


def _recent(conn: sqlite3.Connection, session_id: int | None) -> list[set[str]]:
    """What the session's last SPACING answers were about, newest first. From the log alone, so Undo, a reload and a session
    gone on with later all give the same next card."""
    return [
        hanzi_of(r["kind"], r["item_key"])
        for r in conn.execute(
            f"SELECT c.kind, {CARD_KEY_SQL} AS item_key FROM (SELECT card_id, reviewed_at, id FROM {ANSWERS} WHERE session_id = ? "
            "ORDER BY reviewed_at DESC, id DESC LIMIT ?) a JOIN card c ON c.id = a.card_id ORDER BY a.reviewed_at DESC, a.id DESC",
            (session_id, SPACING),
        )
    ]


def next_card(
    conn: sqlite3.Connection, flt: dict[str, Any], settings: dict[str, Any], now: datetime, phase: str | None = None, session_id: int | None = None
) -> sqlite3.Row | None:
    """The next card of a session. Cards due come in their order, but a card related to one of the session's last SPACING answers
    waits while others are due; new cards keep the lesson order, which teaches the parts first."""
    where, args = _filter_sql(flt, settings)
    mode = flt.get("mode", "due")
    now_s = iso(now)

    recent, cards = _recent(conn, session_id), f"SELECT c.*, {CARD_KEY_SQL} AS item_key FROM card c WHERE {where}"

    # 1. learning / relearning cards that are due
    due = [(f"{cards} AND {LEARNING_SQL} AND c.due_at <= ? ORDER BY c.due_at", (*args, now_s))]
    # 2. review cards: due today first, then yesterday, oldest backlog last
    if mode in ("due", "overdue") and phase != "new":
        cutoff = study_day_start(settings, now) if mode == "overdue" else next_day_start(settings, now)
        due.append((f"{cards} AND c.state = 'review' AND c.due_at < ? ORDER BY c.due_at DESC, c.id", (*args, iso(cutoff))))
    row, related = _spaced(conn, recent, due)
    if row:
        return row
    # 3. new cards in lesson order: level, lesson position, guest -> place -> object -> read -> write -> word
    #    (a linked object may come after its own character's cards, see KIND_RANK_SQL);
    #    only from the groups (words / other cards) whose daily limit is not used up
    left = new_left(conn, where, args, settings, now) if mode in ("due", "new") and phase != "reviews" else {}
    if any(left.values()):
        parts = [_new_scope(conn, where, args, settings, g) for g, n in left.items() if n > 0]
        where_new = "(" + " OR ".join(f"({w})" for w, _ in parts) + ")"
        args_new = [a for _, a_ in parts for a in a_]
        row = conn.execute(
            f"SELECT c.* FROM card c WHERE {where_new} ORDER BY {LEVEL_SQL}, {ORDER_SQL}, {KIND_RANK_SQL}, c.id LIMIT 1",
            args_new,
        ).fetchone()
        if row:
            return row
    if related:
        return related
    # 4. nothing else left: cards answered Incorrect whose repeat delay has not passed yet
    row, related = _spaced(conn, recent, [(f"{cards} AND {LEARNING_SQL} ORDER BY c.due_at", tuple(args))])
    return row or related


def interval_of(state: CardState, now: datetime) -> dict[str, Any]:
    """How long until the card comes back, as numbers: `seconds` for a learning step, else whole `days`. The front end
    words it (formatInterval in format.ts)."""
    if state.state in ("learning", "relearning") and state.due_at:
        return {"days": None, "seconds": max(0, round((state.due_at - now).total_seconds()))}
    return {"days": int(state.interval_days or 0), "seconds": None}


def quiz_glyph(conn: sqlite3.Connection, card: sqlite3.Row) -> str | None:
    """The character the writing quiz checks: scene · write -> the hanzi; object -> its glyph."""
    if card["kind"] == "scene_write":
        return conn.execute("SELECT hanzi FROM character WHERE id = ?", (card["character_id"],)).fetchone()[0]
    if card["kind"] == "object":
        return conn.execute("SELECT glyph FROM object WHERE id = ?", (card["object_id"],)).fetchone()[0]
    return None


def drawing_mode(card: sqlite3.Row, settings: dict[str, Any], strokes: bool) -> str:
    """How a writing card is drawn at first: "guided" (stroke by stroke, needs stroke data) or "free"."""
    if not strokes:
        return "free"
    mode = settings["drawing_mode"]
    return mode if mode != "by_state" else "free" if card["state"] == "review" else "guided"


class RatingNotAllowed(ValueError):
    """A rating the session rules forbid (Too easy for a card rated Incorrect earlier in the same session)."""


def too_easy_blocked(conn: sqlite3.Connection, session_id: int | None, card_id: int) -> bool:
    """Too easy is not offered for a card rated Incorrect earlier in the same session: it was just forgotten."""
    if session_id is None:
        return False
    return (
        conn.execute(
            f"SELECT 1 FROM {ANSWERS} WHERE session_id = ? AND card_id = ? AND rating = ? LIMIT 1",
            (session_id, card_id, int(Rating.INCORRECT)),
        ).fetchone()
        is not None
    )


def card_view(conn: sqlite3.Connection, card: sqlite3.Row, settings: dict[str, Any], now: datetime, session_id: int | None = None) -> dict[str, Any]:
    """A card for the prompt side: no answer, no audio or GIF URL (see answer_view). Within a session, a
    button the session rules switch off carries disabled; it keeps its interval."""
    from . import resources

    sched = scheduler_from_settings(settings)
    st = row_to_state(card)
    pv = sched.preview(st, make_ctx(settings, now, card["id"]))
    lab = labels_mod.effective(settings)
    glyph = quiz_glyph(conn, card)
    strokes = bool(glyph and resources.stroke_file(glyph))
    blocked = too_easy_blocked(conn, session_id, card["id"])
    prompt = prompt_payload(conn, card)
    if card["kind"] == "scene_read":  # typed instead of the character's own: "hào is another reading", never which one is right
        prompt["has_scene"] = bool(conn.execute("SELECT TRIM(COALESCE(scene, '')) <> '' FROM character WHERE id = ?", (card["character_id"],)).fetchone()[0])
        prompt["other_readings"] = [r["pinyin"] for r in character_readings(conn, prompt["hanzi"])]
    return {
        "card_id": card["id"],
        "kind": card["kind"],
        "kind_label": lab[f"review_{card['kind']}"],
        "state": card["state"],
        "level": card_level(conn, card["id"]),
        "prompt": prompt,
        # a writing card: how its canvas starts, and whether the character has stroke data (without it, only free)
        "drawing": drawing_mode(card, settings, strokes) if glyph else None,
        "strokes": strokes,
        "buttons": [
            {"rating": int(r), "label": lab[f"rating_{int(r)}"], **interval_of(pv[r], now), **({"disabled": True} if blocked and r == Rating.TOO_EASY else {})}
            for r in Rating
        ],
        "reps": card["reps"],
        "lapses": card["lapses"],
    }


def answer_view(conn: sqlite3.Connection, card_id: int) -> dict[str, Any]:
    card = conn.execute("SELECT * FROM card WHERE id = ?", (card_id,)).fetchone()
    if card is None:
        raise KeyError(card_id)
    out = answer_payload(conn, card)
    if card["kind"] == "word_read":
        readings.add_word_readings(resources.cedict_db(), out["item"])
    return out


def character_readings(conn: sqlite3.Connection, hanzi: str) -> list[dict[str, Any]]:
    """The other readings of a character that is added (readings.other_readings())."""
    ch = conn.execute("SELECT pinyin FROM character WHERE hanzi = ?", (hanzi,)).fetchone()
    return readings.other_readings(conn, resources.cedict_db(), hanzi, ch["pinyin"] if ch else None)


# --------------------------------------------------------------------------- answering
SOURCE_RE = re.compile(r"click|tap|key:\w{1,30}")  # key: and KeyboardEvent.code, such as key:Digit4


def check_source(source: str | None) -> None:
    if source is not None and not SOURCE_RE.fullmatch(source):
        raise ValueError("source must be click, tap or key:<code>")


def answer_time(conn: sqlite3.Connection, session_id: int, card_id: int, now: datetime, given: str | None) -> datetime:
    """When an answer was given. The client says so (`given`), as an answer kept while the server was down arrives late.
    The log stays in order: not after `now`, not before the session's start or last answer or the card's last one. A time
    outside that is moved to the nearest allowed one, an unreadable one is `now`: the time never refuses an answer."""
    at = _given_time(given)
    if at is None:
        return now
    row = conn.execute(
        "SELECT (SELECT started_at FROM session WHERE id = ?), (SELECT MAX(reviewed_at) FROM review_log WHERE session_id = ?), "
        "(SELECT MAX(reviewed_at) FROM review_log WHERE card_id = ?)",
        (session_id, session_id, card_id),
    ).fetchone()
    return min(now, max([at, *(parse_dt(x) for x in row if x)]))


def _given_time(given: str | None) -> datetime | None:
    try:
        at = datetime.fromisoformat(given) if given else None
        return at.astimezone(UTC) if at else None
    except (ValueError, OverflowError, OSError):
        return None


def stored_answer(conn: sqlite3.Connection, session_id: int, card_id: int, rating: int, given: str | None) -> dict[str, Any] | None:
    """The answer already stored for this very moment, or None: a kept answer sent again after its idempotency key has
    gone (a day) is not a second one."""
    at = _given_time(given)
    row = (
        at
        and conn.execute(
            "SELECT * FROM review_log WHERE session_id = ? AND card_id = ? AND rating = ? AND reviewed_at = ?", (session_id, card_id, int(rating), iso(at))
        ).fetchone()
    )
    if not row:
        return None
    after = CardState.from_json(json.loads(row["state_after_json"]))
    card = conn.execute("SELECT * FROM card WHERE id = ?", (card_id,)).fetchone()
    return {
        "card_id": card_id,
        "rating": int(rating),
        "title": card_title(conn, card),
        "due_at": iso(after.due_at),
        "state": after.to_json(),
        **interval_of(after, at),
    }


def answer(
    conn: sqlite3.Connection,
    card_id: int,
    rating: int,
    now: datetime,
    session_id: int | None = None,
    typed_answer: str | None = None,
    think_ms: int | None = None,
    quiz_mistakes: int | None = None,
    typed_keyword: str | None = None,
    typed_pinyin: str | None = None,
    source: str | None = None,
    drawing: str | None = None,
) -> dict[str, Any]:
    """Rate a card. Raises RatingNotAllowed for Too easy on a card rated Incorrect earlier in the session.
    `source` says how the rating was given (SOURCE_RE), so an unexpected one can be traced; `drawing` the mode of a writing card."""
    check_source(source)
    settings = get_settings(conn)
    sched = scheduler_from_settings(settings)
    rating = Rating(int(rating))
    clean = lambda v: (str(v).strip() or None) if v is not None else None  # noqa: E731
    with Tx(conn):
        row = conn.execute("SELECT * FROM card WHERE id = ?", (card_id,)).fetchone()
        if row is None:
            raise KeyError(card_id)
        if rating == Rating.TOO_EASY and too_easy_blocked(conn, session_id, card_id):
            raise RatingNotAllowed("Too easy is not available for this card: it was rated Incorrect earlier in this session")
        phase = None
        if session_id is not None:
            s = conn.execute("SELECT phase FROM session WHERE id = ?", (session_id,)).fetchone()
            phase = s["phase"] if s else None
            if phase == "reviews" and row["state"] == "new":  # a new card came because nothing was due (session_next()): from here on
                start_new_phase(conn, session_id, now)
                phase = "new"
        before = row_to_state(row)
        after = sched.apply(before, rating, make_ctx(settings, now, card_id, think_ms))
        conn.execute(
            "INSERT INTO review_log(card_id, session_id, reviewed_at, rating, typed_answer, typed_keyword, typed_pinyin, "
            "think_ms, state_before_json, state_after_json, state_before, interval_before, ease_before, "
            "state_after, interval_after, ease_after, due_after, scheduler, scheduler_version, params_hash, quiz_mistakes, "
            "session_phase, source, drawing) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                card_id,
                session_id,
                iso(now),
                int(rating),
                clean(typed_answer),
                clean(typed_keyword),
                clean(typed_pinyin),
                think_ms,
                json.dumps(before.to_json()),
                json.dumps(after.to_json()),
                before.state,
                before.interval_days,
                before.ease,
                after.state,
                after.interval_days,
                after.ease,
                iso(after.due_at),
                sched.name,
                sched.version,
                sched.params_hash(),
                quiz_mistakes,
                phase,
                source,
                drawing,
            ),
        )
        write_state(conn, card_id, after)
        if row["state"] == "new":
            conn.execute("UPDATE card SET introduced_at = ? WHERE id = ?", (iso(now), card_id))
        refresh_mastery(conn, settings, now)
    return {
        "card_id": card_id,
        "rating": int(rating),
        "title": card_title(conn, row),
        "due_at": iso(after.due_at),
        "state": after.to_json(),
        **interval_of(after, now),
    }


def undo_last(conn: sqlite3.Connection, session_id: int | None = None) -> dict[str, Any] | None:
    with Tx(conn):
        if session_id is not None:
            log = conn.execute("SELECT * FROM review_log WHERE session_id = ? ORDER BY id DESC LIMIT 1", (session_id,)).fetchone()
        else:
            log = conn.execute("SELECT * FROM review_log ORDER BY id DESC LIMIT 1").fetchone()
        if log is None:
            return None
        if log["replaces"] is not None:
            check_rating_open(conn, log)
        before = CardState.from_json(json.loads(log["state_before_json"]))
        conn.execute("DELETE FROM review_log WHERE id = ?", (log["id"],))
        if log["replaces"] is not None:  # a changed rating: the answers it replaced count again
            settings = get_settings(conn)
            write_state(conn, log["card_id"], replay(conn, scheduler_from_settings(settings), settings, log["card_id"], before, log["reviewed_at"]))
            refresh_mastery(conn, settings, datetime.fromisoformat(log["changed_at"]))
            return {"card_id": log["card_id"], "rating": log["rating"]}
        write_state(conn, log["card_id"], before)
        if before.state == "new":
            conn.execute("UPDATE card SET introduced_at = NULL WHERE id = ?", (log["card_id"],))
        if session_id is not None and log["session_phase"] == "reviews":
            # undoing the last rating of the Reviews phase from the New cards phase (or its transition) goes back
            conn.execute("UPDATE session SET phase = 'reviews', new_phase_at = NULL WHERE id = ? AND phase = 'new'", (session_id,))
        refresh_mastery(conn, get_settings(conn), datetime.fromisoformat(log["reviewed_at"]))
    return {"card_id": log["card_id"], "rating": log["rating"]}


def set_suspended(conn: sqlite3.Connection, card_id: int, suspended: bool) -> None:
    conn.execute("UPDATE card SET suspended = ? WHERE id = ?", (1 if suspended else 0, card_id))


def replay(conn: sqlite3.Connection, sched: Scheduler, settings: dict[str, Any], card_id: int, st: CardState, since: str = "") -> CardState:
    """Run a card's answers (ANSWERS) from the instant `since` on through the scheduler, starting from `st`. Rewrites
    their computed columns and returns the state after the last one."""
    rows = conn.execute(f"SELECT * FROM {ANSWERS} WHERE card_id = ? AND reviewed_at >= ? ORDER BY reviewed_at, id", (card_id, since)).fetchall()
    for lg in rows:
        now = datetime.fromisoformat(lg["reviewed_at"])
        after = sched.apply(st, Rating(lg["rating"]), make_ctx(settings, now, card_id, lg["think_ms"]))
        conn.execute(
            "UPDATE review_log SET state_before_json=?, state_after_json=?, state_before=?, interval_before=?, "
            "ease_before=?, state_after=?, interval_after=?, ease_after=?, due_after=?, scheduler=?, "
            "scheduler_version=?, params_hash=? WHERE id=?",
            (
                json.dumps(st.to_json()),
                json.dumps(after.to_json()),
                st.state,
                st.interval_days,
                st.ease,
                after.state,
                after.interval_days,
                after.ease,
                iso(after.due_at),
                sched.name,
                sched.version,
                sched.params_hash(),
                lg["id"],
            ),
        )
        st = after
    return st


def check_rating_open(conn: sqlite3.Connection, answer: sqlite3.Row) -> None:
    """Refuse to change an answer (or to undo its change) once more has happened: only the latest session is open, and
    only while the card has no later answer in another one. An old rating would move a schedule built on it since."""
    if conn.execute("SELECT 1 FROM session WHERE id > ?", (answer["session_id"],)).fetchone():
        raise RatingNotAllowed("Only the ratings of the latest session can be changed")
    if conn.execute(
        "SELECT 1 FROM review_log WHERE card_id = ? AND session_id IS NOT ? AND reviewed_at > ?",
        (answer["card_id"], answer["session_id"], answer["reviewed_at"]),
    ).fetchone():
        raise RatingNotAllowed("This card has been answered again since, so its rating can no longer be changed")


def change_rating(conn: sqlite3.Connection, session_id: int, log_id: int, rating: int, now: datetime, source: str | None = None) -> None:
    """Change the rating of an answer of a session, from its summary. Nothing in the log is edited: a new row takes the
    answer's place (same time, typed answer and thinking time) and also that of the card's later answers in the session
    (ANSWERS), and the card is replayed from there. undo_last() takes it back. Both only while check_rating_open()."""
    check_source(source)
    rating = Rating(int(rating))
    settings = get_settings(conn)
    with Tx(conn):
        old = conn.execute(f"SELECT * FROM {ANSWERS} WHERE id = ? AND session_id = ?", (log_id, session_id)).fetchone()
        if old is None:
            raise KeyError(log_id)
        check_rating_open(conn, old)
        if old["rating"] == rating:
            return
        if (
            rating == Rating.TOO_EASY
            and conn.execute(
                f"SELECT 1 FROM {ANSWERS} WHERE session_id = ? AND card_id = ? AND rating = ? AND reviewed_at < ?",
                (session_id, old["card_id"], int(Rating.INCORRECT), old["reviewed_at"]),
            ).fetchone()
        ):
            raise RatingNotAllowed("Too easy is not available for this answer: the card was rated Incorrect before it in this session")
        row = {k: old[k] for k in old.keys() if k != "id"}  # sqlite3.Row iterates over values
        row.update(rating=int(rating), source=source, replaces=log_id, changed_at=iso(now))
        conn.execute(f"INSERT INTO review_log({', '.join(row)}) VALUES ({', '.join('?' for _ in row)})", tuple(row.values()))
        st = CardState.from_json(json.loads(old["state_before_json"]))
        write_state(conn, old["card_id"], replay(conn, scheduler_from_settings(settings), settings, old["card_id"], st, old["reviewed_at"]))
        refresh_mastery(conn, settings, now)


def rebuild(conn: sqlite3.Connection, scheduler_name: str | None = None, params: dict | None = None) -> dict[str, int]:
    """Replay every card's answers through the (given or configured) scheduler."""
    settings = get_settings(conn)
    sched = make_scheduler(scheduler_name, params) if scheduler_name else scheduler_from_settings(settings)
    cards = 0
    with Tx(conn):
        for card in conn.execute("SELECT id FROM card").fetchall():
            write_state(conn, card["id"], replay(conn, sched, settings, card["id"], CardState()))
            cards += 1
        logs = conn.execute(f"SELECT COUNT(*) FROM {ANSWERS}").fetchone()[0]
        refresh_mastery(conn, settings, datetime.now(UTC))
    return {"cards": cards, "reviews_replayed": logs}


def history(conn: sqlite3.Connection, card_id: int) -> list[dict[str, Any]]:
    return [
        dict(r)
        for r in conn.execute(
            f"SELECT id, reviewed_at, rating, {REPLACED_SQL} AS replaced, source, changed_at, typed_answer, typed_keyword, typed_pinyin, think_ms, quiz_mistakes, drawing, "
            "session_phase, state_before, interval_before, "
            "ease_before, state_after, interval_after, ease_after, due_after FROM review_log x WHERE card_id = ? ORDER BY reviewed_at, id",
            (card_id,),
        )
    ]


# --------------------------------------------------------------------------- progress
MATURE_DAYS = 21


def mastered_sql(settings: dict[str, Any]) -> str:
    """SQL condition on character ch: every one of its cards is in review at >= mastered_interval_days."""
    n = float(settings["mastered_interval_days"])
    return (
        "(EXISTS (SELECT 1 FROM card c WHERE c.character_id = ch.id) AND NOT EXISTS ("
        f"SELECT 1 FROM card c WHERE c.character_id = ch.id AND (c.state <> 'review' OR COALESCE(c.interval_days, 0) < {n})))"
    )


def refresh_mastery(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> None:
    """Keep the mastery table in step with the cards: add newly mastered characters (dated by their
    last review), remove those that are no longer mastered."""
    cond = mastered_sql(settings)
    conn.execute(f"DELETE FROM mastery WHERE character_id NOT IN (SELECT ch.id FROM character ch WHERE {cond})")
    conn.execute(
        f"INSERT OR IGNORE INTO mastery(character_id, mastered_at) "
        f"SELECT ch.id, COALESCE((SELECT MAX(c.last_reviewed_at) FROM card c WHERE c.character_id = ch.id), ?) "
        f"FROM character ch WHERE {cond}",
        (iso(now),),
    )


def _local_study_date(settings: dict[str, Any], ts: str) -> date:
    """Calendar date of the study day a timestamp belongs to (a review at 02:00 with day start 4 counts for the day before)."""
    local = datetime.fromisoformat(ts).astimezone()
    return (local - timedelta(hours=int(settings["day_start_hour"]))).date()


def reviews_per_day(conn: sqlite3.Connection, settings: dict[str, Any], since: str | None = None) -> Counter:
    rows = conn.execute(f"SELECT reviewed_at FROM {ANSWERS}" + (" WHERE reviewed_at >= ?" if since else ""), ((since,) if since else ()))
    return Counter(_local_study_date(settings, r[0]) for r in rows)


# Points: every review earns points by its rating (Incorrect 1, Too hard 2, Good 3, Too easy 4).
# They are derived from the review log, never stored, so they always match the history.
POINTS = {1: 1, 2: 2, 3: 3, 4: 4}
POINTS_SQL = "CASE rating WHEN 1 THEN 1 WHEN 2 THEN 2 WHEN 3 THEN 3 WHEN 4 THEN 4 ELSE 0 END"


def points_per_day(conn: sqlite3.Connection, settings: dict[str, Any], since: str | None = None) -> Counter:
    rows = conn.execute(f"SELECT reviewed_at, rating FROM {ANSWERS}" + (" WHERE reviewed_at >= ?" if since else ""), ((since,) if since else ()))
    out: Counter = Counter()
    for ts, rating in rows:
        out[_local_study_date(settings, ts)] += POINTS.get(rating, 0)
    return out


def streaks(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> dict[str, int]:
    """Consecutive study days with at least one review. Today counts once a card is reviewed;
    until then the streak still stands on yesterday."""
    per_day = reviews_per_day(conn, settings)
    met = sorted(d for d, n in per_day.items() if n > 0)
    longest = run = 0
    prev: date | None = None
    for d in met:
        run = run + 1 if prev is not None and d - prev == timedelta(days=1) else 1
        longest = max(longest, run)
        prev = d
    today = _local_study_date(settings, iso(now))
    metset = set(met)
    day = today if today in metset else today - timedelta(days=1)
    current = 0
    while day in metset:
        current += 1
        day -= timedelta(days=1)
    return {"current": current, "longest": longest}


def heatmap(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime, weeks: int = 16) -> list[dict[str, Any]]:
    """Reviews per study day, oldest first, from the Monday that starts `weeks` complete calendar weeks (the
    last one being this week) up to today. The grid fills the rest of this week with empty days."""
    today = _local_study_date(settings, iso(now))
    first = today - timedelta(days=today.weekday() + 7 * (weeks - 1))
    since = iso(datetime.combine(first - timedelta(days=1), datetime.min.time()).astimezone())
    per_day = reviews_per_day(conn, settings, since)
    points = points_per_day(conn, settings, since)
    days = (first + timedelta(days=i) for i in range((today - first).days + 1))
    return [{"date": d.isoformat(), "count": per_day.get(d, 0), "points": points.get(d, 0)} for d in days]


def reviewed_on(conn: sqlite3.Connection, settings: dict[str, Any], day: date) -> dict[str, Any]:
    """One study day of the heatmap: its answers counted as reviews_per_day() counts them, the share recalled as
    _window_stats() does, and a row per card: the first and last rating of the day, how many answers and how many of
    them Incorrect. In the panel's groups: `group` is Incorrect for a card with an Incorrect answer that day, the most
    Incorrect ones first, else its first rating of the day, in the order they were first reviewed. An item deleted since
    is in none of it: its answers left the log with it."""
    noon = datetime.combine(day, datetime.min.time()).astimezone() + timedelta(hours=12)
    rows = [
        r
        for r in conn.execute(
            f"SELECT card_id, rating, reviewed_at FROM {ANSWERS} WHERE reviewed_at >= ? AND reviewed_at < ? ORDER BY reviewed_at, id",
            (iso(noon - timedelta(days=2)), iso(noon + timedelta(days=2))),
        )
        if _local_study_date(settings, r["reviewed_at"]) == day
    ]
    cards: dict[int, dict[str, Any]] = {}
    for r in rows:
        c = cards.setdefault(r["card_id"], {"first": r["rating"], "answers": 0, "incorrect": 0})
        c.update(last=r["rating"], answers=c["answers"] + 1, incorrect=c["incorrect"] + (r["rating"] == Rating.INCORRECT))
    for card_id, c in cards.items():
        c.update(dict(conn.execute(f"{_DUE_ITEM_SQL} WHERE c.id = ?", (card_id,)).fetchone()), group=1 if c["incorrect"] else c["first"])
    return {
        "date": day.isoformat(),
        "reviews": len(rows),
        "recall": (sum(1 for r in rows if r["rating"] > 1) / len(rows)) if rows else None,
        "cards": sorted(cards.values(), key=lambda c: (c["group"], -c["incorrect"])),  # stable: then in review order
    }


def mastery_summary(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> dict[str, Any]:
    total = conn.execute("SELECT COUNT(*) FROM mastery").fetchone()[0]
    today = _local_study_date(settings, iso(now))
    monday = today - timedelta(days=today.weekday())
    week = sum(1 for (ts,) in conn.execute("SELECT mastered_at FROM mastery") if _local_study_date(settings, ts) >= monday)
    per_level = [
        {"level": r["level"], "mastered": r["mastered"], "characters": r["n"]}
        for r in conn.execute(
            "SELECT ch.level AS level, COUNT(*) AS n, COUNT(m.character_id) AS mastered FROM character ch "
            "LEFT JOIN mastery m ON m.character_id = ch.id GROUP BY ch.level ORDER BY ch.level"
        )
    ]
    return {"total": total, "this_week": week, "per_level": per_level}


def words_learned_sql(settings: dict[str, Any]) -> str:
    """SQL condition on card c: a word card in review at an interval of at least the mastered threshold."""
    n = float(settings["mastered_interval_days"])
    return f"(c.kind = 'word_read' AND c.state = 'review' AND COALESCE(c.interval_days, 0) >= {n})"


def words_learned(conn: sqlite3.Connection, settings: dict[str, Any]) -> int:
    return conn.execute(f"SELECT COUNT(*) FROM card c WHERE {words_learned_sql(settings)}").fetchone()[0]


MASTERED_MILESTONES = (100, 250, 500, 1000)
WORD_MILESTONES = (100, 250, 500)
STREAK_MILESTONES = (7, 30, 100)


def milestone_title(key: str, settings: dict[str, Any] | None = None) -> str:
    kind, _, n = key.partition("-")
    if kind == "mastered":
        return f"{n} characters mastered"
    if kind == "streak":
        return f"{n}-day streak"
    if kind == "words":
        word = labels_mod.effective(settings or {}).get("words", "words").lower()
        return f"{n} {word} learned"
    if kind == "level":
        return f"Level {n} fully mastered"
    return key


def check_milestones(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> list[dict[str, Any]]:
    """Store milestones reached for the first time and return them (each fires exactly once)."""
    reached: list[str] = []
    total = conn.execute("SELECT COUNT(*) FROM mastery").fetchone()[0]
    reached += [f"mastered-{n}" for n in MASTERED_MILESTONES if total >= n]
    learned = words_learned(conn, settings)
    reached += [f"words-{n}" for n in WORD_MILESTONES if learned >= n]
    st = streaks(conn, settings, now)
    reached += [f"streak-{n}" for n in STREAK_MILESTONES if max(st["current"], st["longest"]) >= n]
    for r in conn.execute(
        "SELECT ch.level, COUNT(*) AS n, COUNT(m.character_id) AS m FROM character ch LEFT JOIN mastery m ON m.character_id = ch.id GROUP BY ch.level"
    ):
        if r["n"] and r["n"] == r["m"]:
            reached.append(f"level-{r['level']}")
    new = []
    for key in reached:
        if conn.execute("INSERT OR IGNORE INTO milestone(key, reached_at) VALUES (?, ?)", (key, iso(now))).rowcount:
            new.append({"key": key, "title": milestone_title(key, settings), "reached_at": iso(now)})
    return new


def milestones(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    return [
        {"key": r["key"], "title": milestone_title(r["key"]), "reached_at": r["reached_at"], "dismissed": bool(r["dismissed"])}
        for r in conn.execute("SELECT * FROM milestone ORDER BY reached_at DESC, key")
    ]


# --------------------------------------------------------------------------- statistics
def _state_bucket(r: sqlite3.Row | dict) -> str:
    if r["suspended"]:
        return "suspended"
    if r["state"] == "new":
        return "new"
    if r["state"] in ("learning", "relearning"):
        return "learning"
    return "mature" if (r["interval_days"] or 0) >= MATURE_DAYS else "young"


FORECAST_MAX_DAYS = 366


def forecast(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime, days: int) -> list[dict[str, Any]]:
    """Cards due on each of the next `days` study days. Today is due_count() (overdue reviews and learning cards whose
    step has passed included); later days are the review cards falling due that day."""
    days = max(1, min(FORECAST_MAX_DAYS, int(days)))
    today = study_day_start(settings, now)
    active = f"c.suspended = 0 AND {ready_sql(settings)}"
    one = lambda sql, *a: conn.execute(sql, a).fetchone()[0]  # noqa: E731
    out = []
    for i in range(days):
        start = today + timedelta(days=i)
        end = start + timedelta(days=1)
        day: dict[str, Any] = {"date": (start + timedelta(hours=1)).astimezone().date().isoformat()}
        if i == 0:
            day["count"] = due_count(conn, settings, now)
        else:
            day["count"] = one(f"SELECT COUNT(*) FROM card c WHERE {active} AND c.state = 'review' AND c.due_at >= ? AND c.due_at < ?", iso(start), iso(end))
        out.append(day)
    return out


# what a card is about, for the list of one day of the forecast or of the heatmap: the item's key, its name and where it opens
_DUE_ITEM_SQL = """
SELECT c.id, c.kind, c.due_at,
  COALESCE(ch.id, w.id, g.id, p.id, o.id) AS item_id,
  COALESCE(ch.hanzi, w.text, g.initial, p.final, o.glyph) AS item_key,
  COALESCE(ch.keyword, w.meaning, g.name, p.name, o.meaning) AS item_name
FROM card c
LEFT JOIN character ch ON ch.id = c.character_id LEFT JOIN word w ON w.id = c.word_id
LEFT JOIN guest g ON g.id = c.guest_id LEFT JOIN place p ON p.id = c.place_id LEFT JOIN object o ON o.id = c.object_id
"""


def due_on(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime, offset: int) -> dict[str, Any]:
    """The cards of one day of the forecast (`offset` study days from today; today is due_now_sql(), overdue and
    learning included), the same cards forecast() counts, in the order they fall due."""
    offset = max(0, min(FORECAST_MAX_DAYS - 1, int(offset)))
    start = study_day_start(settings, now) + timedelta(days=offset)
    end = start + timedelta(days=1)
    active = f"c.suspended = 0 AND {ready_sql(settings)}"
    if offset == 0:
        cond, args = due_now_sql(settings, now)
    else:
        cond, args = "c.state = 'review' AND c.due_at >= ? AND c.due_at < ?", (iso(start), iso(end))
    rows = conn.execute(f"{_DUE_ITEM_SQL} WHERE {active} AND {cond} ORDER BY c.due_at, c.id", args).fetchall()
    date = (start + timedelta(hours=1)).astimezone().date().isoformat()
    return {"date": date, "offset": offset, "cards": [dict(r) for r in rows]}


def activity_stats(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime, days: int = 30) -> dict[str, Any]:
    """Answers of the last `days` days: how many, the share recalled (anything but Incorrect) and the
    median thinking time (prompt shown -> answer revealed; the median keeps a coffee break from skewing it)."""
    since = iso(study_day_start(settings, now) - timedelta(days=days - 1))
    rows = conn.execute(f"SELECT rating, think_ms FROM {ANSWERS} WHERE reviewed_at >= ?", (since,)).fetchall()
    answers = len(rows)
    recalled = sum(1 for r in rows if r["rating"] > 1)
    times = sorted(r["think_ms"] for r in rows if r["think_ms"] is not None)
    median = None
    if times:
        mid = len(times) // 2
        median = times[mid] if len(times) % 2 else (times[mid - 1] + times[mid]) // 2
    return {"days": days, "answers": answers, "recall": (recalled / answers) if answers else None, "median_think_ms": median}


def _window_stats(conn: sqlite3.Connection, settings: dict[str, Any], start: datetime, end: datetime) -> dict[str, Any]:
    """Reviews between two instants: how many, the share recalled, the median thinking time and reviews per day
    with at least one review."""
    rows = conn.execute(f"SELECT rating, think_ms, reviewed_at FROM {ANSWERS} WHERE reviewed_at >= ? AND reviewed_at < ?", (iso(start), iso(end))).fetchall()
    n = len(rows)
    times = sorted(r["think_ms"] for r in rows if r["think_ms"] is not None)
    median = None
    if times:
        mid = len(times) // 2
        median = times[mid] if len(times) % 2 else (times[mid - 1] + times[mid]) // 2
    active_days = len({_local_study_date(settings, r["reviewed_at"]) for r in rows})
    return {
        "reviews": n,
        "recall": (sum(1 for r in rows if r["rating"] > 1) / n) if n else None,
        "median_think_ms": median,
        "per_active_day": (n / active_days) if active_days else None,
        "active_days": active_days,
    }


def week_bounds(settings: dict[str, Any], now: datetime) -> tuple[datetime, datetime, date, date]:
    """This calendar week, Monday to Sunday, by study days (with day start 4, Monday 03:59 still belongs to the
    Sunday before): its start and end instants and its first and last study dates."""
    today = _local_study_date(settings, iso(now))
    day_start = study_day_start(settings, now)
    start = day_start - timedelta(days=today.weekday())
    monday = today - timedelta(days=today.weekday())
    return start, start + timedelta(days=7), monday, monday + timedelta(days=6)


def week_stats(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> dict[str, Any]:
    """This calendar week (Monday to Sunday, study days) from the review log, with its first and last date."""
    start, end, monday, sunday = week_bounds(settings, now)
    current = _window_stats(conn, settings, start, end)
    current["mastered"] = conn.execute("SELECT COUNT(*) FROM mastery WHERE mastered_at >= ? AND mastered_at < ?", (iso(start), iso(end))).fetchone()[0]
    return {"current": current, "start": monday.isoformat(), "end": sunday.isoformat()}


def _median(values: list[int]) -> int | None:
    vs = sorted(values)
    if not vs:
        return None
    mid = len(vs) // 2
    return vs[mid] if len(vs) % 2 else (vs[mid - 1] + vs[mid]) // 2


PACE_DAYS = 14
PACE_MIN_ANSWERS = 20


def estimate_minutes(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime, cards_left: int) -> int | None:
    """How long the cards still to do should take: their number times the median answer time of the last 14
    days, in whole minutes (at least 1 while any are left). None with fewer than 20 timed answers in that time."""
    since = iso(study_day_start(settings, now) - timedelta(days=PACE_DAYS - 1))
    times = [r[0] for r in conn.execute(f"SELECT think_ms FROM {ANSWERS} WHERE reviewed_at >= ? AND think_ms IS NOT NULL", (since,))]
    if len(times) < PACE_MIN_ANSWERS or cards_left <= 0:
        return None
    return max(1, round(cards_left * (_median(times) or 0) / 60000))


HARDEST_DAYS = 30
HARDEST_MIN_MISSES = 2
HARDEST_SHOWN = 6
SUGGESTIONS_SHOWN = 5


def misses_since(settings: dict[str, Any], now: datetime) -> str:
    """Where "misses in the last 30 days" start: the study day 29 days before today."""
    return iso(study_day_start(settings, now) - timedelta(days=HARDEST_DAYS - 1))


# a character's Incorrect answers on its cards since a given instant (bound as the one parameter; alias ch)
MISSES_SQL = f"(SELECT COUNT(*) FROM {ANSWERS} l JOIN card c ON c.id = l.card_id WHERE c.character_id = ch.id AND l.rating = 1 AND l.reviewed_at >= ?)"


def hardest_count(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> int:
    """How many characters have at least 2 misses in the last 30 days (the "All n" of the Hardest tile)."""
    return conn.execute(
        f"SELECT COUNT(*) FROM (SELECT c.character_id FROM {ANSWERS} l JOIN card c ON c.id = l.card_id "
        "WHERE l.rating = 1 AND l.reviewed_at >= ? AND c.character_id IS NOT NULL GROUP BY c.character_id HAVING COUNT(*) >= ?)",
        (misses_since(settings, now), HARDEST_MIN_MISSES),
    ).fetchone()[0]


def hardest_characters(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> list[dict[str, Any]]:
    """Up to 6 characters with the most Incorrect answers on their cards in the last 30 days, at least 2 each."""
    since = misses_since(settings, now)
    return [
        dict(r)
        for r in conn.execute(
            f"SELECT ch.id, ch.hanzi, ch.keyword, ch.pinyin, {CHARACTER_STATUS_SQL} AS status, COUNT(*) AS misses FROM {ANSWERS} l "
            "JOIN card c ON c.id = l.card_id JOIN character ch ON ch.id = c.character_id "
            "WHERE l.rating = 1 AND l.reviewed_at >= ? GROUP BY ch.id HAVING COUNT(*) >= ? "
            "ORDER BY misses DESC, MAX(l.reviewed_at) DESC LIMIT ?",
            (since, HARDEST_MIN_MISSES, HARDEST_SHOWN),
        )
    ]


def dashboard_tiles(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> list[str]:
    """The tiles the Dashboard shows: each only once it has something real to show, and from then on every day (the
    thresholds look at everything so far, not at today or this week). Hardest and New this week have their own
    windows. Without characters there is only the Get started tile."""

    def any_row(sql: str) -> bool:
        return bool(conn.execute(f"SELECT EXISTS ({sql})").fetchone()[0])

    if not any_row("SELECT 1 FROM character"):
        return ["start"]
    reviewed = any_row("SELECT 1 FROM review_log")
    shown = {
        "today": True,
        "streak": reviewed,
        "progress": True,
        "hsk": True,
        # every answer gives its card a due date: the tile stays when all of them have passed
        "forecast": any_row("SELECT 1 FROM card WHERE due_at IS NOT NULL"),
        "activity": reviewed,
        "hardest": hardest_count(conn, settings, now) > 0,
        "new_this_week": new_this_week(conn, settings, now)["total"] > 0,
        "week": reviewed,
        "milestones": any_row("SELECT 1 FROM milestone"),
        "sessions": any_row("SELECT 1 FROM session s JOIN review_log l ON l.session_id = s.id"),
    }
    return [k for k, on in shown.items() if on]


def new_this_week(conn: sqlite3.Connection, settings: dict[str, Any], now: datetime) -> dict[str, Any]:
    """Characters whose first review was in the last 7 study days, newest first, and how many: the tile shows as many
    as fit (Dashboard.tsx), its panel all of them."""
    since = iso(study_day_start(settings, now) - timedelta(days=6))
    rows = conn.execute(
        f"SELECT ch.id, ch.hanzi, ch.keyword, ch.pinyin, ch.level, {CHARACTER_STATUS_SQL} AS status, MIN(l.reviewed_at) AS first FROM review_log l "
        "JOIN card c ON c.id = l.card_id JOIN character ch ON ch.id = c.character_id "
        "GROUP BY ch.id HAVING MIN(l.reviewed_at) >= ? ORDER BY first DESC",
        (since,),
    ).fetchall()
    return {"total": len(rows), "items": [{k: r[k] for k in ("id", "hanzi", "keyword", "pinyin", "level", "status")} for r in rows]}


PROGRESS_KINDS = (
    ("characters", None, None),
    ("words", "word", "word_read"),
    ("guests", "guest", "guest"),
    ("places", "place", "place"),
    ("objects", "object", "object"),
)


def progress_by_kind(conn: sqlite3.Connection, settings: dict[str, Any], characters: list[sqlite3.Row]) -> list[dict[str, Any]]:
    """The Progress tile: for characters, words, guests, places and objects, how many there are (the sidebar's
    counts) and how many are learning, in review and mastered, by the status their lists show and filter
    (CHARACTER_STATUS_SQL, content.item_status()); `new` is the rest (new, suspended, needing attention, locked)."""
    days = mastered_days(settings)
    out = []
    for name, table, kind in PROGRESS_KINDS:
        if table is None:
            st = [c["status"] for c in characters]
        elif table == "word":
            st = [w["status"] for w in list_words(conn)]
        else:
            st = [
                item_status(None if r["state"] is None else dict(r), days, missing=bool(json.loads(r["missing"] or "[]")))
                for r in conn.execute(
                    f"SELECT t.missing, c.state, c.suspended, c.interval_days FROM {table} t LEFT JOIN card c ON c.kind = ? AND c.{table}_id = t.id", (kind,)
                )
            ]
        out.append({"kind": name, "total": len(st), **state_counts(st)})
    return out


def state_counts(statuses: list[str]) -> dict[str, int]:
    """How many are learning, in review and mastered; `new` is the rest, so the four always add up to all of them."""
    n = {k: statuses.count(k) for k in ("learning", "review", "mastered")}
    return {**n, "new": len(statuses) - sum(n.values())}


# --------------------------------------------------------------------------- HSK: characters and words to add
def hsk_progress(characters: list[sqlite3.Row]) -> list[dict[str, Any]]:
    """Per HSK level (hsk.py): how many characters it has, how many of them are added, and those by state (`new` is every
    added one that is not learning, in review or mastered), so the states add up to `added`."""
    of: dict[int, list[str]] = {level: [] for level in hsk.LEVELS}
    for c in characters:
        level = hsk.character_level(c["hanzi"])
        if level:
            of[level].append(c["status"])
    size = Counter(hsk.characters().values())
    return [{"level": level, "total": size[level], "added": len(st), **state_counts(st)} for level, st in of.items()]


def _started(conn: sqlite3.Connection) -> set[str]:
    """The characters whose scene · read card is introduced: the ones that can be read."""
    return {
        r[0]
        for r in conn.execute(
            "SELECT ch.hanzi FROM character ch JOIN card c ON c.character_id = ch.id AND c.kind = 'scene_read' WHERE c.introduced_at IS NOT NULL"
        )
    }


def _unlocks(conn: sqlite3.Connection) -> dict[str, list[str]]:
    """{character: the HSK words it would make readable}: words of two or more characters, not in Words, whose other
    characters are all started already. In the order of the list."""
    started = _started(conn)
    have = {r[0] for r in conn.execute("SELECT text FROM word")}
    out: dict[str, list[str]] = {}
    for text in hsk.words():
        if len(text) > 1 and text not in have:
            rest = set(text) - started
            if len(rest) == 1:
                out.setdefault(next(iter(rest)), []).append(text)
    return out


def hsk_missing(conn: sqlite3.Connection, cedict_db: Path, levels: list[int]) -> list[dict[str, Any]]:
    """The characters of these HSK levels that are not added yet, the most useful first: the most HSK words they make
    readable with the characters started already (_unlocks()); ties in the order of the list. Each with its main reading
    and that reading's first meaning for the tile (readings.py; empty without the dictionary), and for the search all its
    common readings with their meanings."""
    have = {r[0] for r in conn.execute("SELECT hanzi FROM character")}
    unlocks = _unlocks(conn)
    missing = [(h, n) for h, n in hsk.characters().items() if n in levels and h not in have]
    missing.sort(key=lambda m: -len(unlocks.get(m[0], [])))  # stable: ties keep the order of the list
    glyphs = [h for h, _ in missing]
    main, common = readings.main_readings(cedict_db, glyphs), cedict.common_readings(cedict_db, glyphs)
    return [
        {
            "hanzi": h,
            "hsk": n,
            "words": len(unlocks.get(h, [])),
            **main.get(h, {"pinyin": "", "meaning": ""}),
            "search": "; ".join(f"{r['pinyin']} {r['meaning']}" for r in common.get(h, [])),
        }
        for h, n in missing
    ]


def hsk_missing_character(conn: sqlite3.Connection, cedict_db: Path, hanzi: str) -> dict[str, Any] | None:
    """One character of the HSK lists for the side panel: its level, whether it is added, its common readings (the main
    one first), and the words it would make readable (the lowest HSK level first, then in the order of the list). None
    outside the lists."""
    level = hsk.character_level(hanzi)
    if level is None:
        return None
    added = conn.execute("SELECT 1 FROM character WHERE hanzi = ?", (hanzi,)).fetchone() is not None
    words = sorted(_unlocks(conn).get(hanzi, []), key=lambda t: hsk.words()[t])  # stable: the list's order
    hints = cedict.word_hints(cedict_db, words)
    main = readings.main_readings(cedict_db, [hanzi]).get(hanzi)
    return {
        "hanzi": hanzi,
        "hsk": level,
        "added": added,
        "readings": readings.common_readings(cedict_db, hanzi),
        "other_readings": readings.other_readings(conn, cedict_db, hanzi, main["pinyin"] if main else None),
        "words": [{"text": t, "hsk": hsk.words()[t], **hints.get(t, {"pinyin": "", "meaning": ""})} for t in words],
    }


def suggested_words(conn: sqlite3.Connection, cedict_db: Path, shown: int | None = None) -> dict[str, Any]:
    """The words of the HSK list that can be read already: two or more characters, each with its scene · read card
    introduced, and not in Words. The lowest HSK level first, then as their characters were started. The first `shown` with
    pinyin and meaning from the dictionary (empty without one), how many there are, and those hidden by the user."""
    started = {
        r["hanzi"]: r["introduced_at"]
        for r in conn.execute(
            "SELECT ch.hanzi, c.introduced_at FROM character ch JOIN card c ON c.character_id = ch.id AND c.kind = 'scene_read' "
            "WHERE c.introduced_at IS NOT NULL"
        )
    }
    have = {r[0] for r in conn.execute("SELECT text FROM word")}
    hidden = {r[0] for r in conn.execute("SELECT text FROM hidden_word")}
    fit = [
        (level, max(started[h] for h in text), text)
        for text, level in hsk.words().items()
        if len(text) > 1 and text not in have and all(h in started for h in text)
    ]
    fit.sort(key=lambda w: w[:2])  # stable: words of the same moment stay in the order of the list
    open_, gone = ([w for w in fit if (w[2] in hidden) == off] for off in (False, True))
    first = open_ if shown is None else open_[:shown]
    listed = gone if shown is None else []
    hints = cedict.word_hints(cedict_db, [w[2] for w in [*first, *listed]])
    row = lambda w: {"text": w[2], "hsk": w[0], **hints.get(w[2], {"pinyin": "", "meaning": ""})}  # noqa: E731
    return {"total": len(open_), "words": [row(w) for w in first], "hidden": [row(w) for w in listed], "hidden_total": len(gone)}


def hide_word(conn: sqlite3.Connection, text: str, hidden: bool, now: datetime) -> None:
    """Keep a word out of the suggestions, or let it back in. The word itself is never added or changed."""
    if text not in hsk.words():
        raise ValueError(f"{text} is not in the HSK word list")
    if hidden:
        conn.execute("INSERT OR IGNORE INTO hidden_word(text, hidden_at) VALUES (?, ?)", (text, iso(now)))
    else:
        conn.execute("DELETE FROM hidden_word WHERE text = ?", (text,))


def review_status(conn: sqlite3.Connection, now: datetime) -> dict[str, Any]:
    """Whether Review (all due) has anything now, and if not, when the next card is due: a learning card's step, the
    next review card (from the start of its study day), or the next study day when new cards wait only for the daily
    limit. The same count as the badges (due_count) and today's new cards."""
    settings = get_settings(conn)
    flt = {"mode": "due"}
    c = queue_counts(conn, flt, settings, now)
    available = c["learning"] + c["review"] + c["new"]
    where, args = _filter_sql(flt, settings)
    nxt = conn.execute(
        f"SELECT MIN(c.due_at) FROM card c WHERE {where} AND ((c.state = 'review' AND c.due_at >= ?) OR ({LEARNING_SQL} AND c.due_at > ?))",
        (*args, iso(next_day_start(settings, now)), iso(now)),
    ).fetchone()[0]
    candidates = [datetime.fromisoformat(nxt)] if nxt else []
    for group, (_, limit_key) in NEW_GROUPS.items():
        if int(settings[limit_key]) <= 0:
            continue  # no new cards of this group on any day
        where_new, args_new = _new_scope(conn, where, args, settings, group)
        if conn.execute(f"SELECT 1 FROM card c WHERE {where_new} LIMIT 1", args_new).fetchone():
            candidates.append(study_day_start(settings, now) + timedelta(days=1))
            break
    return {"available": available, "next_due": iso(min(candidates)) if candidates else None}


def sidebar_counts(conn: sqlite3.Connection, now: datetime) -> dict[str, int]:
    """The numbers beside the sidebar items: cards due now (review and learning) and the size of each list."""
    settings = get_settings(conn)
    one = lambda sql, *a: conn.execute(sql, a).fetchone()[0]  # noqa: E731
    return {
        "due": due_count(conn, settings, now),
        "characters": one("SELECT COUNT(*) FROM character"),
        "words": one("SELECT COUNT(*) FROM word"),
        "guests": one("SELECT COUNT(*) FROM guest"),
        "places": one("SELECT COUNT(*) FROM place"),
        "objects": one("SELECT COUNT(*) FROM object"),
        "attention": sum(one(f"SELECT COUNT(*) FROM {t} WHERE missing IS NOT NULL") for t in ("guest", "place", "object", "character")),
    }


def dashboard(conn: sqlite3.Connection, now: datetime) -> dict[str, Any]:
    settings = get_settings(conn)
    characters = conn.execute(f"SELECT ch.hanzi, {CHARACTER_STATUS_SQL} AS status FROM character ch").fetchall()
    now_s = iso(now)
    today = study_day_start(settings, now)
    today_s = iso(today)
    one = lambda sql, *a: conn.execute(sql, a).fetchone()[0]  # noqa: E731
    items = {
        "characters": one("SELECT COUNT(*) FROM character"),
        "guests": one("SELECT COUNT(*) FROM guest"),
        "places": one("SELECT COUNT(*) FROM place"),
        "objects": one("SELECT COUNT(*) FROM object"),
        "words": one("SELECT COUNT(*) FROM word"),
    }
    ready = ready_sql(settings)
    active = f"c.suspended = 0 AND {ready}"
    cards_total = one("SELECT COUNT(*) FROM card")
    due_review = one(f"SELECT COUNT(*) FROM card c WHERE {active} AND c.state = 'review' AND c.due_at < ?", iso(next_day_start(settings, now)))
    overdue = one(f"SELECT COUNT(*) FROM card c WHERE {active} AND c.state = 'review' AND c.due_at < ?", today_s)
    learning = one(f"SELECT COUNT(*) FROM card c WHERE {active} AND {LEARNING_SQL} AND c.due_at <= ?", now_s)
    due_now_cond, a_now = due_now_sql(settings, now)
    due_now = due_count(conn, settings, now)
    new_available = one(f"SELECT COUNT(*) FROM card c WHERE {active} AND c.state = 'new' AND c.kind <> 'word_read'")
    new_words_available = one(f"SELECT COUNT(*) FROM card c WHERE {active} AND c.state = 'new' AND c.kind = 'word_read'")
    paused = one(f"SELECT COUNT(*) FROM card c WHERE c.kind <> 'word_read' AND NOT {ready}")
    locked_words = one(f"SELECT COUNT(*) FROM card c WHERE c.kind = 'word_read' AND NOT {ready}")
    suspended = one("SELECT COUNT(*) FROM card WHERE suspended = 1")
    done = today_counts(conn, settings, now)
    new_today = max(0, min(new_available, int(settings["new_per_day"]) - done["new_done_cards"]))
    new_words_today = max(0, min(new_words_available, int(settings["new_words_per_day"]) - done["new_done_words"]))

    forecast_days = forecast(conn, settings, now, 14)

    by_kind: dict[str, dict[str, int]] = {}
    for r in conn.execute(
        f"SELECT c.kind, COUNT(*) AS total, "
        f"SUM(CASE WHEN {active} AND {due_now_cond} THEN 1 ELSE 0 END) AS due, "
        f"SUM(CASE WHEN {active} AND c.state = 'new' THEN 1 ELSE 0 END) AS new "
        f"FROM card c GROUP BY c.kind",
        a_now,
    ):
        by_kind[r["kind"]] = {"total": r["total"], "due": r["due"] or 0, "new": r["new"] or 0}

    reviews_today = one(f"SELECT COUNT(*) FROM {ANSWERS} WHERE reviewed_at >= ?", today_s)
    levels = [r[0] for r in conn.execute("SELECT number FROM level ORDER BY number")]
    attention = sum(one(f"SELECT COUNT(*) FROM {t} WHERE missing IS NOT NULL") for t in ("guest", "place", "object", "character"))
    return {
        "items": items,
        "cards_total": cards_total,
        "due_now": due_now,
        "due_review": due_review,
        "overdue": overdue,
        "learning": learning,
        "new_available": new_available,
        "new_today": new_today,
        "new_introduced_today": done["new_done"],
        "new_words_available": new_words_available,
        "new_words_today": new_words_today,
        "new_words_introduced_today": done["new_done_words"],
        "locked_words": locked_words,
        "words_learned": words_learned(conn, settings),
        "paused": paused,
        "needs_attention": attention,
        "suspended": suspended,
        "reviews_today": reviews_today,
        # the goal: reviews done so far and cards still left (due now and new for today)
        "goal": {"done": reviews_today, "left": due_now + new_today + new_words_today},
        "estimate_minutes": estimate_minutes(conn, settings, now, due_now + new_today + new_words_today),
        "hardest": hardest_characters(conn, settings, now),
        "hardest_total": hardest_count(conn, settings, now),
        "new_this_week": new_this_week(conn, settings, now),
        "streak": streaks(conn, settings, now),
        "mastered": mastery_summary(conn, settings, now),
        "heatmap": heatmap(conn, settings, now),
        "milestones": milestones(conn),
        "forecast": forecast_days,
        "activity": activity_stats(conn, settings, now),
        "week": week_stats(conn, settings, now),
        "progress": progress_by_kind(conn, settings, characters),
        "hsk": hsk_progress(characters),
        "suggestions": suggested_words(conn, resources.cedict_db(), SUGGESTIONS_SHOWN),
        "tiles": dashboard_tiles(conn, settings, now),
        "by_kind": by_kind,
        "levels": levels,
    }


def levels_overview(conn: sqlite3.Connection, now: datetime) -> list[dict[str, Any]]:
    """One row per level: characters, mastered, all its cards
    (new/learning/young/mature, due today) and the same broken down by card type in `by_kind`; `available` (and
    `available_up_to` for this level and every one below) is how many cards a review session would offer now, and
    `due_now` the part of it that is not new (Levels' Review N); `due_today` the same cards counted from the cards
    themselves (due_now_sql: reviews by study day, learning once its step has passed). The cards are read once: a query for
    every level and card type took seconds with a large collection. A test holds the numbers against queue_counts()."""
    settings = get_settings(conn)
    tomorrow = iso(next_day_start(settings, now))
    now_s = iso(now)
    levels = {r["number"]: {"number": r["number"], "title": r["title"], "notes": r["notes"]} for r in conn.execute("SELECT * FROM level ORDER BY number")}
    mastered_days = float(settings["mastered_interval_days"])

    def counts() -> dict[str, Any]:
        return {
            "cards_total": 0,
            "due_today": 0,
            "states": {"new": 0, "learning": 0, "young": 0, "mature": 0, "suspended": 0, "paused": 0, "locked": 0},
            # the summary chips of the Levels page: review = in review below the mastered interval
            "progress": {"new": 0, "learning": 0, "review": 0, "mastered": 0},
        }

    for lvl in levels.values():
        lvl.update(characters=0, mastered=0, words=0, cards={}, by_kind={}, **counts())
    for r in conn.execute("SELECT level, COUNT(*) AS n FROM word GROUP BY level"):
        if r["level"] in levels:
            levels[r["level"]]["words"] = r["n"]
    for r in conn.execute(
        "SELECT ch.level, COUNT(*) AS n, COUNT(m.character_id) AS m FROM character ch LEFT JOIN mastery m ON m.character_id = ch.id GROUP BY ch.level"
    ):
        if r["level"] in levels:
            levels[r["level"]]["characters"] = r["n"]
            levels[r["level"]]["mastered"] = r["m"]
    due_cards: Counter[tuple[int, str]] = Counter()  # those a session would give, by level and card type
    new_cards: Counter[tuple[int, str]] = Counter()
    for r in conn.execute(f"SELECT {LEVEL_SQL} AS level, c.kind, c.state, c.suspended, c.interval_days, c.due_at, {ready_sql(settings)} AS ready FROM card c"):
        lvl = levels.get(r["level"])
        if lvl is None:
            continue
        lvl["cards"][r["kind"]] = lvl["cards"].get(r["kind"], 0) + 1
        kind = lvl["by_kind"].setdefault(r["kind"], counts())
        # due as due_now_sql() has it
        due = (
            bool(r["ready"])
            and not r["suspended"]
            and bool(r["due_at"])
            and ((r["state"] in ("learning", "relearning") and r["due_at"] <= now_s) or (r["state"] == "review" and r["due_at"] < tomorrow))
        )
        due_cards[r["level"], r["kind"]] += due
        new_cards[r["level"], r["kind"]] += bool(r["ready"]) and not r["suspended"] and r["state"] == "new"
        for target in (lvl, kind):
            target["cards_total"] += 1
            # a word card that is not ready is locked (words are never incomplete); other cards are paused
            blocked = "locked" if r["kind"] == "word_read" else "paused"
            target["states"][blocked if not r["ready"] and not r["suspended"] else _state_bucket(r)] += 1
            target["due_today"] += due
            if not r["suspended"]:
                if r["state"] == "new":
                    target["progress"]["new"] += 1
                elif r["state"] in ("learning", "relearning"):
                    target["progress"]["learning"] += 1
                else:
                    target["progress"]["mastered" if (r["interval_days"] or 0) >= mastered_days else "review"] += 1

    # what a session would offer right now (due and learning cards, new cards within today's limits): when it is
    # 0 the review buttons are switched off, so a finished level does not look like it still has work
    done = today_counts(conn, settings, now)
    left = {group: int(settings[limit]) - done[f"new_done_{group}"] for group, (_, limit) in NEW_GROUPS.items()}
    lowest_first = settings.get("introduce_lowest_level_first", True)

    def available(within: list[int], kinds: Iterable[str]) -> tuple[int, int]:
        """What queue_counts() says in mode "due" for these levels (lowest first) and card types: everything, and without the new cards."""
        due = sum(due_cards[n, k] for n in within for k in kinds)
        new = 0
        for group, room in left.items():
            mine = [k for k in kinds if (k == "word_read") == (group == "words")]
            by_level = [x for x in (sum(new_cards[n, k] for k in mine) for n in within) if x]
            new += max(0, min(sum(by_level[:1] if lowest_first else by_level), room))
        return due + new, due

    numbers = sorted(levels)
    for at, n in enumerate(numbers):
        lvl = levels[n]
        lvl["available"], lvl["due_now"] = available([n], CARD_KINDS)
        lvl["available_up_to"] = available(numbers[: at + 1], CARD_KINDS)[0]
        for kind, kc in lvl["by_kind"].items():
            kc["available"], kc["due_now"] = available([n], [kind])
    return list(levels.values())


def save_level(conn: sqlite3.Connection, number: int, data: dict[str, Any]) -> dict[str, Any]:
    checks.row(data)
    conn.execute("INSERT OR IGNORE INTO level(number) VALUES (?)", (number,))
    vals = {k: (str(data[k]).strip() or None) if data[k] is not None else None for k in ("title", "notes") if k in data}
    if vals:
        conn.execute(f"UPDATE level SET {', '.join(f'{k} = ?' for k in vals)} WHERE number = ?", (*vals.values(), number))
    return dict(conn.execute("SELECT * FROM level WHERE number = ?", (number,)).fetchone())


def _rating_counts(logs: list[sqlite3.Row]) -> dict[str, int]:
    counts = {str(int(r)): 0 for r in Rating}
    for lg in logs:
        counts[str(lg["rating"])] += 1
    return counts


def _span(start: str | None, end: str | None) -> int:
    if not start or not end:
        return 0
    return max(0, int((datetime.fromisoformat(end) - datetime.fromisoformat(start)).total_seconds()))


def _summary_card(conn: sqlite3.Connection, card_id: int) -> dict[str, Any]:
    card = conn.execute("SELECT * FROM card WHERE id = ?", (card_id,)).fetchone()  # there: its log rows go with it
    key, name = card_parts(conn, card)
    return {
        "card_id": card_id,
        "kind": card["kind"],
        "label": card_label(conn, card),
        "display": key,
        "name": name,
        "title": card_title(conn, card),
        **{k: card[k] for k in ("character_id", "guest_id", "place_id", "object_id", "word_id")},
    }


def session_summary(conn: sqlite3.Connection, session_id: int) -> dict[str, Any]:
    s = conn.execute("SELECT * FROM session WHERE id = ?", (session_id,)).fetchone()
    if s is None:
        raise KeyError(session_id)
    logs = conn.execute(f"SELECT * FROM {ANSWERS} WHERE session_id = ? ORDER BY reviewed_at, id", (session_id,)).fetchall()
    seconds = 0
    if logs:
        seconds = _span(s["started_at"], s["ended_at"] or logs[-1]["reviewed_at"])
    thinks = [lg["think_ms"] for lg in logs if lg["think_ms"] is not None]

    # each phase on its own: Reviews from the start to its last rating, New cards from the moment it started
    phases = []
    for name in PHASES:
        part = [lg for lg in logs if lg["session_phase"] == name]
        if not part:
            continue
        begin = (s["new_phase_at"] or s["started_at"]) if name == "new" else s["started_at"]
        phases.append(
            {
                "phase": name,
                "reviewed": len(part),
                "unique_cards": len({lg["card_id"] for lg in part}),
                "counts": _rating_counts(part),
                "points": sum(POINTS.get(lg["rating"], 0) for lg in part),
                "seconds": _span(begin, part[-1]["reviewed_at"]),
            }
        )

    # every card with its answers, in the order the cards first came up; each rating can be changed (change_rating())
    cards: dict[int, dict[str, Any]] = {}
    for lg in logs:
        if lg["card_id"] not in cards:
            cards[lg["card_id"]] = {**_summary_card(conn, lg["card_id"]), "answers": []}
        answers = cards[lg["card_id"]]["answers"]
        after = CardState.from_json(json.loads(lg["state_after_json"]))
        answers.append(
            {
                "id": lg["id"],
                "rating": lg["rating"],
                "changed": lg["replaces"] is not None,
                **interval_of(after, datetime.fromisoformat(lg["reviewed_at"])),
                "due_at": iso(after.due_at),
                "too_easy": all(a["rating"] != Rating.INCORRECT for a in answers),  # the session rule of too_easy_blocked()
            }
        )

    # cards rated Incorrect: how often, most often first, then in the order they were first missed
    missed: dict[int, dict[str, Any]] = {}
    for lg in logs:
        if lg["rating"] == Rating.INCORRECT:
            m = missed.setdefault(lg["card_id"], {"count": 0, "first": lg["reviewed_at"]})
            m["count"] += 1
    incorrect = []
    for cid, m in sorted(missed.items(), key=lambda kv: (-kv[1]["count"], kv[1]["first"], kv[0])):
        incorrect.append({**_summary_card(conn, cid), "incorrect_count": m["count"], "first_incorrect_at": m["first"]})
    return {
        "session_id": session_id,
        "filter": json.loads(s["filter_json"] or "{}"),
        "reviewed": len(logs),
        "unique_cards": len({lg["card_id"] for lg in logs}),
        "counts": _rating_counts(logs),
        "points": sum(POINTS.get(lg["rating"], 0) for lg in logs),
        "seconds": seconds,
        "avg_think_seconds": round(sum(thinks) / len(thinks) / 1000, 1) if thinks else None,
        "phases": phases,
        "incorrect_cards": incorrect,
        "cards": list(cards.values()),
        "started_at": s["started_at"],
        "ended_at": s["ended_at"],
    }


def start_session(conn: sqlite3.Connection, flt: dict[str, Any], now: datetime) -> int:
    """A session of mode 'new' has new cards only, so it starts in that phase, and so does one without anything to review; the others
    start with Reviews."""
    clean = {k: flt[k] for k in SCOPE_KEYS if flt.get(k) is not None}
    settings = get_settings(conn)
    new_only = clean.get("mode") == "new" or (
        next_card(conn, clean, settings, now, "reviews") is None and queue_counts(conn, clean, settings, now, "new")["new"] > 0
    )
    return conn.execute(
        "INSERT INTO session(started_at, filter_json, phase, new_phase_at) VALUES (?, ?, ?, ?)",
        (iso(now), json.dumps(clean), "new" if new_only else "reviews", iso(now) if new_only else None),
    ).lastrowid


def start_new_phase(conn: sqlite3.Connection, session_id: int, now: datetime) -> None:
    """Move a session on to its New cards phase (from the transition screen). Doing it twice changes nothing."""
    if conn.execute("SELECT 1 FROM session WHERE id = ?", (session_id,)).fetchone() is None:
        raise KeyError(session_id)
    conn.execute("UPDATE session SET phase = 'new', new_phase_at = COALESCE(new_phase_at, ?) WHERE id = ?", (iso(now), session_id))


def session_next(conn: sqlite3.Connection, session_id: int, now: datetime, after: int | None = None) -> dict[str, Any]:
    """The next card of a session, in two phases:
    1. Reviews: cards in learning and due review cards;
    2. New cards: today's new cards, and the learning steps of those just introduced.
    When Reviews is over and new cards are left, the answer is a transition (no card): the user chooses to
    go on (start_new_phase) or to finish. A session without due cards starts in New cards at once (start_session();
    when they went before any was answered, here, and answer() keeps it: reading writes nothing); one
    without new cards ends after Reviews. `progress` counts within the phase: done + left. `spoiler`: naming the item of
    the card before it (`after`, else the session's last answer) could answer this one."""
    s = conn.execute("SELECT * FROM session WHERE id = ?", (session_id,)).fetchone()
    if s is None:
        raise KeyError(session_id)
    flt = json.loads(s["filter_json"] or "{}")
    settings = get_settings(conn)
    phase = s["phase"]
    done_in = lambda p: conn.execute(  # noqa: E731
        f"SELECT COUNT(*) FROM {ANSWERS} WHERE session_id = ? AND session_phase = ?", (session_id, p)
    ).fetchone()[0]
    reviewed = conn.execute(f"SELECT COUNT(*) FROM {ANSWERS} WHERE session_id = ?", (session_id,)).fetchone()[0]
    # the message about the card before stays up over the next one: it must not name an item that answers it
    before = conn.execute(
        "SELECT * FROM card WHERE id = COALESCE(?, (SELECT card_id FROM review_log WHERE session_id = ? ORDER BY id DESC LIMIT 1))", (after, session_id)
    ).fetchone()
    spoils = lambda c: before is not None and c is not None and shares_hanzi(conn, before, c)  # noqa: E731
    card = None
    if phase == "reviews":
        card = next_card(conn, flt, settings, now, "reviews", session_id)
        if card is None and queue_counts(conn, flt, settings, now, "new")["new"] > 0:
            if done_in("reviews") == 0:  # nothing was due: straight to the new cards, no transition
                phase = "new"
            else:
                last = conn.execute("SELECT MAX(reviewed_at) FROM review_log WHERE session_id = ? AND session_phase = 'reviews'", (session_id,)).fetchone()[0]
                return {
                    "done": False,
                    "card": None,
                    "phase": "reviews",
                    "reviewed": reviewed,
                    "counts": queue_counts(conn, flt, settings, now),
                    "progress": {"done": done_in("reviews"), "left": 0},
                    "spoiler": spoils(next_card(conn, flt, settings, now, "new", session_id)),  # the message may still be there then
                    "transition": {
                        "reviewed": done_in("reviews"),
                        "seconds": _span(s["started_at"], last),
                        "new_cards": queue_counts(conn, flt, settings, now, "new")["new"],
                    },
                }
    if phase == "new":
        card = next_card(conn, flt, settings, now, "new", session_id)
    left = queue_counts(conn, flt, settings, now, phase)
    out = {
        "done": card is None,
        "phase": phase,
        "reviewed": reviewed,
        "counts": queue_counts(conn, flt, settings, now),
        # the session's own count also has the learning cards waiting for their step: it gives them before it ends
        "progress": {"done": done_in(phase), "left": left["learning"] + left["review"] + left["new"] + left["waiting"]},
    }
    if card is not None:
        out["card"] = card_view(conn, card, settings, now, session_id)
        out["spoiler"] = spoils(card)
    return out


def end_session(conn: sqlite3.Connection, session_id: int, now: datetime) -> list[dict[str, Any]]:
    """End a session; returns the milestones reached for the first time."""
    with Tx(conn):
        conn.execute("UPDATE session SET ended_at = COALESCE(ended_at, ?) WHERE id = ?", (iso(now), session_id))
        settings = get_settings(conn)
        refresh_mastery(conn, settings, now)
        return check_milestones(conn, settings, now)


RESET_PHRASE = "reset progress"  # typed by hand to confirm a reset in the app


def progress_counts(conn: sqlite3.Connection) -> dict[str, int]:
    """What a progress reset would clear."""
    one = lambda sql: conn.execute(sql).fetchone()[0]  # noqa: E731
    return {
        "reviews": one(f"SELECT COUNT(*) FROM {ANSWERS}"),
        "sessions": one("SELECT COUNT(*) FROM session"),
        "cards_started": one("SELECT COUNT(*) FROM card WHERE state != 'new' OR reps > 0"),
        "cards": one("SELECT COUNT(*) FROM card"),
        "mastered": one("SELECT COUNT(*) FROM mastery"),
        "milestones": one("SELECT COUNT(*) FROM milestone"),
    }


def reset_progress(conn: sqlite3.Connection) -> dict[str, int]:
    """Forget all learning progress and keep the content: every card becomes new again, and the
    review log, sessions, mastery and milestones are cleared. Suspended cards stay suspended."""
    with Tx(conn):
        out = {
            "reviews": conn.execute(f"SELECT COUNT(*) FROM {ANSWERS}").fetchone()[0],
            "cards": conn.execute("SELECT COUNT(*) FROM card").fetchone()[0],
        }
        for table in ("review_log", "session", "mastery", "milestone"):
            conn.execute(f"DELETE FROM {table}")
        conn.execute(
            "UPDATE card SET state = 'new', due_at = NULL, interval_days = NULL, prev_interval_days = NULL, ease = NULL, "
            "step = NULL, reps = 0, successes = 0, lapses = 0, consecutive_failures = 0, last_reviewed_at = NULL, "
            "introduced_at = NULL"
        )
    return out
