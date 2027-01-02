"""Content model: guests, places (with their spots), objects, characters, words; completeness; cards;
word unlocking; lookup for the pickers; review payloads.

Every item is complete and every item is reviewed. Saving an incomplete item is refused with the
list of what is missing. Rows that were incomplete before the upgrade keep their data, are listed
in "Needs attention" (their `missing` column), and their cards are paused until they are completed.
"""

from __future__ import annotations

import json
import re
import shutil
import sqlite3
import uuid
from datetime import UTC, datetime
from typing import Any

from . import checks, db, hsk, paths
from .checks import FieldError, whole
from .db import TONES, sync_levels
from .hanzi import ONE_CHARACTER, is_character, is_hanzi
from .pinyin import check_pinyin_tone, fold, has_tone_marks, split_tone, to_marked, word_to_marked
from .settings import get_settings


class Incomplete(ValueError):
    """An item that would be saved without every required field. `problems` = [(field, message)]."""

    def __init__(self, what: str, problems: list[tuple[str, str]]):
        self.what = what
        self.problems = problems
        super().__init__(f"{what}: " + "; ".join(m for _, m in problems))

    @property
    def fields(self) -> list[str]:
        return list(dict.fromkeys(f for f, _ in self.problems))


def utcnow() -> datetime:
    return datetime.now(UTC)


def iso(dt: datetime | None) -> str | None:
    return dt.astimezone(UTC).isoformat() if dt else None


def blank(v: Any) -> bool:
    return v is None or (isinstance(v, str) and v.strip() == "")


MEDIA_FIELDS = ("sketch_path", "stroke_gif_path", "image_path")


def media_path(v: Any, field: str) -> str | None:
    """A file of the media folder as it is stored: a path inside it (paths.relative()). Empty -> None."""
    if blank(v):
        return None
    try:
        return paths.relative(v.strip() if isinstance(v, str) else "")
    except paths.BadPath:
        raise FieldError(f"{field} must name a file in the media folder, such as sketches/tree.png", field) from None


def normalize_tone(v: Any) -> int | None:
    """One tone, 1-5 (5 = neutral). Empty -> None."""
    if blank(v):
        return None
    s = str(v).strip()
    if not re.fullmatch(r"[1-5]", s):
        raise ValueError(f"Tone must be one digit 1-5 (5 = neutral), got {v!r}")
    return int(s)


def normalize_pinyin(v: Any) -> str | None:
    """Pinyin as typed, but a tone number is turned into a tone mark: 'lu:4' / 'lv4' -> 'lǜ'."""
    if blank(v):
        return None
    s = str(v).strip()
    if re.fullmatch(r"[A-Za-zÜüÀ-ǜ:]+[0-5]", s):
        try:
            return to_marked(s)
        except ValueError:
            return s
    return s


# --------------------------------------------------------------------------- completeness
def guest_problems(r: dict[str, Any]) -> list[tuple[str, str]]:
    out = []
    if blank(r.get("initial")):
        out.append(("initial", "initial is missing"))
    if blank(r.get("name")):
        out.append(("name", "name is missing"))
    return out


def place_problems(r: dict[str, Any]) -> list[tuple[str, str]]:
    out = []
    if blank(r.get("final")):
        out.append(("final", "final is missing"))
    if blank(r.get("name")):
        out.append(("name", "name is missing"))
    return out


def object_problems(r: dict[str, Any]) -> list[tuple[str, str]]:
    out = []
    if blank(r.get("glyph")):
        out.append(("glyph", "glyph is missing"))
    if blank(r.get("meaning")):
        out.append(("meaning", "meaning is missing"))
    return out


def character_problems(conn: sqlite3.Connection, r: dict[str, Any], object_count: int | None = None) -> list[tuple[str, str]]:
    """What a character row still needs. `r` has the character columns (guest_id, place_id, tone…)."""
    out = []
    hanzi = r.get("hanzi")
    if blank(hanzi):
        out.append(("hanzi", "hanzi is missing"))
    elif len(str(hanzi).strip()) != 1:
        out.append(("hanzi", "one character only (words are not supported)"))
    for f in ("keyword",):
        if blank(r.get(f)):
            out.append((f, f"{f} is missing"))
    tone = r.get("tone")
    if blank(r.get("pinyin")):
        out.append(("pinyin", "pinyin is missing"))
    if tone is None:
        out.append(("tone", "tone is missing"))
    msg = check_pinyin_tone(r.get("pinyin"), tone) if not blank(r.get("pinyin")) and tone is not None else None
    if msg:
        out.append(("pinyin", msg))
    if r.get("level") is None:
        out.append(("level", "level is missing"))
    if not r.get("guest_id"):
        out.append(("guest", "guest is missing"))
    if not r.get("place_id"):
        out.append(("place", "place is missing"))
    elif tone is not None:
        spot = conn.execute("SELECT name FROM spot WHERE place_id = ? AND tone = ?", (r["place_id"], tone)).fetchone()
        if spot is None or blank(spot["name"]):
            final = conn.execute("SELECT final FROM place WHERE id = ?", (r["place_id"],)).fetchone()
            out.append(("spot", f"place {final['final'] if final else '?'} has no named spot for tone {tone}"))
    if object_count is None:
        object_count = conn.execute("SELECT COUNT(*) FROM character_object WHERE character_id = ?", (r.get("id") or -1,)).fetchone()[0]
    if object_count < 1:
        out.append(("objects", "at least one object is needed"))
    return out  # the scene is optional


def _missing_json(problems: list[tuple[str, str]]) -> str | None:
    return json.dumps(list(dict.fromkeys(f for f, _ in problems))) if problems else None


def refresh_missing(conn: sqlite3.Connection) -> None:
    """Recompute the `missing` column of every row (it drives Needs attention and paused cards)."""
    for table, check in (("guest", guest_problems), ("place", place_problems), ("object", object_problems)):
        for r in conn.execute(f"SELECT * FROM {table}").fetchall():
            m = _missing_json(check(dict(r)))
            if m != r["missing"]:
                conn.execute(f"UPDATE {table} SET missing = ? WHERE id = ?", (m, r["id"]))
    counts = dict(conn.execute("SELECT character_id, COUNT(*) FROM character_object GROUP BY character_id").fetchall())
    for r in conn.execute("SELECT * FROM character").fetchall():
        m = _missing_json(character_problems(conn, dict(r), counts.get(r["id"], 0)))
        if m != r["missing"]:
            conn.execute("UPDATE character SET missing = ? WHERE id = ?", (m, r["id"]))


def needs_attention(conn: sqlite3.Connection) -> dict[str, list[dict[str, Any]]]:
    """Incomplete rows with what each one misses: `problems` (sentences), `fields` (the keys to fill in,
    so the page can ask for exactly those) and `values` (what is already there). A character missing
    a spot names the place and tone, because the spot is named on the place."""
    out: dict[str, list[dict[str, Any]]] = {"guests": [], "places": [], "objects": [], "characters": []}

    def entry(r: sqlite3.Row, key: str, name: str | None, problems: list[tuple[str, str]], values: tuple[str, ...]) -> dict[str, Any]:
        return {
            "id": r["id"],
            "key": r[key],
            "name": name,
            "problems": [m for _, m in problems],
            "fields": list(dict.fromkeys(f for f, _ in problems)),
            "values": {k: r[k] for k in values},
        }

    for r in conn.execute("SELECT * FROM guest WHERE missing IS NOT NULL ORDER BY initial"):
        out["guests"].append(entry(r, "initial", r["name"], guest_problems(dict(r)), ("initial", "name")))
    for r in conn.execute("SELECT * FROM place WHERE missing IS NOT NULL ORDER BY final"):
        out["places"].append(entry(r, "final", r["name"], place_problems(dict(r)), ("final", "name")))
    for r in conn.execute("SELECT * FROM object WHERE missing IS NOT NULL ORDER BY glyph"):
        out["objects"].append(entry(r, "glyph", r["meaning"], object_problems(dict(r)), ("glyph", "meaning")))
    for r in conn.execute(f"SELECT * FROM character ch WHERE missing IS NOT NULL ORDER BY level, {LESSON_SQL}"):
        e = entry(r, "hanzi", r["keyword"], character_problems(conn, dict(r)), ("hanzi", "keyword", "pinyin", "tone", "level"))
        e["level"] = r["level"]
        if "spot" in e["fields"]:
            place = conn.execute("SELECT id, final, name FROM place WHERE id = ?", (r["place_id"],)).fetchone()
            e["spot"] = {"place_id": place["id"], "place": place["final"], "place_name": place["name"], "tone": r["tone"]}
        out["characters"].append(e)
    out["total"] = sum(len(v) for v in out.values())  # type: ignore[assignment]
    return out


# --------------------------------------------------------------------------- cards
# SQL condition (alias c = card) for cards whose item is complete; the others are paused.
# For word cards "ready" means unlocked: see word_unlocked_sql().
COMPLETE_SQL = """
  (c.kind = 'guest' AND EXISTS (SELECT 1 FROM guest g WHERE g.id = c.guest_id AND g.missing IS NULL))
  OR (c.kind = 'place' AND EXISTS (SELECT 1 FROM place p WHERE p.id = c.place_id AND p.missing IS NULL))
  OR (c.kind = 'object' AND EXISTS (SELECT 1 FROM object o WHERE o.id = c.object_id AND o.missing IS NULL))
  OR (c.kind IN ('scene_read','scene_write') AND EXISTS (
        SELECT 1 FROM character ch WHERE ch.id = c.character_id AND ch.missing IS NULL))
"""

WORD_UNLOCK_RULES = ("introduced", "review", "mastered")
_ACTIVE_CHAR_CARD = "c.character_id = ch.id AND c.suspended = 0"


# a character's status, as the Characters list and the Dashboard show it (alias ch)
def lesson_sql(ch: str = "ch") -> str:
    """SQL: where a character (alias `ch`) stands in its level: its stored position, else after every stored one, in
    the order the characters were added. The app no longer sets positions; imported and older ones stay."""
    return f"COALESCE({ch}.lesson_order, {NO_POSITION} + {ch}.id)"


NO_POSITION = 1000000  # more than any stored position
LESSON_SQL = lesson_sql()

CHARACTER_STATUS_SQL = (
    "CASE WHEN ch.missing IS NOT NULL THEN 'attention' "
    f"  WHEN NOT EXISTS (SELECT 1 FROM card c WHERE {_ACTIVE_CHAR_CARD}) THEN 'suspended' "
    "  WHEN EXISTS (SELECT 1 FROM mastery m WHERE m.character_id = ch.id) THEN 'mastered' "
    f"  WHEN EXISTS (SELECT 1 FROM card c WHERE {_ACTIVE_CHAR_CARD} AND c.state IN ('learning', 'relearning')) THEN 'learning' "
    f"  WHEN NOT EXISTS (SELECT 1 FROM card c WHERE {_ACTIVE_CHAR_CARD} AND c.state != 'new') THEN 'new' "
    "  ELSE 'review' END"
)


# when the scene · read card of a character (alias sc, character ch) counts for unlocking its words
_UNLOCK_CONDITION = {
    "introduced": "sc.state <> 'new'",
    "review": "sc.state IN ('review','relearning')",  # graduated from learning at least once
    "mastered": "EXISTS (SELECT 1 FROM mastery m WHERE m.character_id = ch.id)",
}


def unlock_rule(settings: dict[str, Any] | None) -> str:
    rule = (settings or {}).get("word_unlock", "introduced")
    return rule if rule in WORD_UNLOCK_RULES else "introduced"


def word_unlocked_sql(settings: dict[str, Any] | None, word_id: str = "c.word_id") -> str:
    """SQL condition: every character of the word exists and its scene · read card qualifies.
    Suspending a character does not lock its words."""
    cond = _UNLOCK_CONDITION[unlock_rule(settings)]
    return (
        f"NOT EXISTS (SELECT 1 FROM word_char wc WHERE wc.word_id = {word_id} AND NOT EXISTS ("
        "SELECT 1 FROM character ch JOIN card sc ON sc.character_id = ch.id AND sc.kind = 'scene_read' "
        f"WHERE ch.hanzi = wc.hanzi AND {cond}))"
    )


def ready_sql(settings: dict[str, Any] | None) -> str:
    """SQL condition (alias c = card) for cards that may be reviewed: the item is complete, or for a
    word card, the word is unlocked."""
    return f"(\n{COMPLETE_SQL}  OR (c.kind = 'word_read' AND {word_unlocked_sql(settings)})\n)"


READY_SQL = ready_sql(None)  # with the default unlock rule


# The characters (alias ch) that give an object (alias o) its level and its place in the queue: those that use it
# as a component, and the one it is linked to.
def object_characters_sql(o: str = "o") -> str:
    return f"(ch.id = {o}.character_id OR ch.id IN (SELECT co.character_id FROM character_object co WHERE co.object_id = {o}.id))"


OBJECT_CHARACTERS_SQL = object_characters_sql()
# The stroke GIF of an object (alias o): the linked character's, else its own.
OBJECT_GIF_SQL = "COALESCE((SELECT lc.stroke_gif_path FROM character lc WHERE lc.id = o.character_id), o.stroke_gif_path)"

# Level of the item behind card c: its own level, or (guest/place/object without one) the lowest
# level of a character that uses it; for a linked object, its own character counts too.
LEVEL_SQL = f"""
COALESCE(
  (SELECT ch.level FROM character ch WHERE ch.id = c.character_id),
  (SELECT COALESCE(g.level, (SELECT MIN(ch.level) FROM character ch WHERE ch.guest_id = g.id)) FROM guest g WHERE g.id = c.guest_id),
  (SELECT COALESCE(p.level, (SELECT MIN(ch.level) FROM character ch WHERE ch.place_id = p.id)) FROM place p WHERE p.id = c.place_id),
  (SELECT COALESCE(o.level, (SELECT MIN(ch.level) FROM character ch WHERE {OBJECT_CHARACTERS_SQL}))
     FROM object o WHERE o.id = c.object_id),
  (SELECT w.level FROM word w WHERE w.id = c.word_id)
)
"""

CARD_ITEM = {"guest": ("guest", "guest_id"), "place": ("place", "place_id"), "object": ("object", "object_id")}


def sync_cards(conn: sqlite3.Connection) -> int:
    """Every guest, place, object and character has its cards. Creates missing ones; never deletes.
    Also refreshes completeness and the level list."""
    now = iso(utcnow())
    created = 0
    for kind, (table, col) in CARD_ITEM.items():
        created += conn.execute(f"INSERT OR IGNORE INTO card(kind, {col}, created_at) SELECT '{kind}', id, ? FROM {table}", (now,)).rowcount
    for kind in ("scene_read", "scene_write"):
        created += conn.execute("INSERT OR IGNORE INTO card(kind, character_id, created_at) SELECT ?, id, ? FROM character", (kind, now)).rowcount
    created += conn.execute("INSERT OR IGNORE INTO card(kind, word_id, created_at) SELECT 'word_read', id, ? FROM word", (now,)).rowcount
    refresh_missing(conn)
    sync_levels(conn)
    return created


def item_parts(conn: sqlite3.Connection, col: str, item_id: int) -> tuple[str, str | None] | None:
    """What an item is, in two parts: its key (hanzi, glyph, initial, final or word) and its name (keyword, name or
    meaning; None while it has none). `col` is its column in `card`; None when there is no such item."""
    table, key, name = {
        "character_id": ("character", "hanzi", "keyword"),
        "guest_id": ("guest", "initial", "name"),
        "place_id": ("place", "final", "name"),
        "object_id": ("object", "glyph", "meaning"),
        "word_id": ("word", "text", "meaning"),
    }[col]
    r = conn.execute(f"SELECT {key}, {name} FROM {table} WHERE id = ?", (item_id,)).fetchone()
    return (r[0], r[1]) if r else None


def card_parts(conn: sqlite3.Connection, card: sqlite3.Row) -> tuple[str, str | None]:
    """The same for the item a card is about."""
    col = {"guest": "guest_id", "place": "place_id", "object": "object_id", "word_read": "word_id"}.get(card["kind"], "character_id")
    return item_parts(conn, col, card[col])


def card_label(conn: sqlite3.Connection, card: sqlite3.Row) -> str:
    key, name = card_parts(conn, card)
    return f"{key} {name or ''}".strip()


def card_title(conn: sqlite3.Connection, card: sqlite3.Row) -> str:
    """How a message names a card's item: a character or a word with its pinyin ("年 nián"), else the key and the name
    ("f- Flora")."""
    key, name = card_parts(conn, card)
    if card["character_id"]:
        name = conn.execute("SELECT pinyin FROM character WHERE id = ?", (card["character_id"],)).fetchone()["pinyin"]
    elif card["word_id"]:
        name = conn.execute("SELECT pinyin FROM word WHERE id = ?", (card["word_id"],)).fetchone()["pinyin"]
    return f"{key} {name or ''}".strip()


def shares_hanzi(conn: sqlite3.Connection, a: sqlite3.Row, b: sqlite3.Row) -> bool:
    """Whether naming one card's item could answer the other: the same item, or characters, objects and words with a
    hanzi in common."""
    return bool(hanzi_of(a["kind"], card_parts(conn, a)[0]) & hanzi_of(b["kind"], card_parts(conn, b)[0]))


def hanzi_of(kind: str, key: str) -> set[str]:
    """What two cards are compared by (shares_hanzi): the hanzi of a character or a word, else the item's key."""
    return {key} if kind in ("guest", "place", "object") else set(key)


# The key of the item a card `c` is about, as card_parts() gives it, for a query over many cards
CARD_KEY_SQL = (
    "CASE c.kind WHEN 'guest' THEN (SELECT initial FROM guest WHERE id = c.guest_id) "
    "WHEN 'place' THEN (SELECT final FROM place WHERE id = c.place_id) "
    "WHEN 'object' THEN (SELECT glyph FROM object WHERE id = c.object_id) "
    "WHEN 'word_read' THEN (SELECT text FROM word WHERE id = c.word_id) "
    "ELSE (SELECT hanzi FROM character WHERE id = c.character_id) END"
)


# --------------------------------------------------------------------------- lookup (pickers)
def _rank(q: str, key: str, name: str) -> int | None:
    """0 exact key, 1 exact name, 2 prefix of key or name, 3 substring; None = no match."""
    if not q:
        return 3
    bare_q, bare_key = q.strip("-"), key.strip("-")
    if q == key or (bare_q and bare_q == bare_key):
        return 0
    if name and q == name:
        return 1
    if key.startswith(q) or (bare_q and bare_key.startswith(bare_q)) or (name and name.startswith(q)):
        return 2
    if q in key or (name and q in name):
        return 3
    return None


CATEGORY_SQL = "(SELECT gc.name FROM guest_category gc WHERE gc.id = t.category_id) AS category"  # the name, of a guest `t`

LOOKUP = {
    # type: (table, key column, name column)
    "guest": ("guest", "initial", "name"),
    "place": ("place", "final", "name"),
    "object": ("object", "glyph", "meaning"),
}


def lookup(conn: sqlite3.Connection, kind: str, q: str, limit: int = 12) -> list[dict[str, Any]]:
    """Ranked matches for the pickers: exact key, exact name (meaning), prefix, substring.
    Matching ignores case and tone marks. Never creates anything."""
    if kind not in LOOKUP:
        raise ValueError(f"type must be one of {', '.join(LOOKUP)}")
    table, key_col, name_col = LOOKUP[kind]
    fq = fold(q)
    scored = []
    for r in conn.execute(f"SELECT t.*{f', {CATEGORY_SQL}' if kind == 'guest' else ''} FROM {table} t"):
        rank = _rank(fq, fold(r[key_col]), fold(r[name_col]))
        if rank is None:
            continue
        item = {"id": r["id"], "key": r[key_col], "name": r[name_col], "level": r["level"], "rank": rank, "complete": r["missing"] is None}
        if kind == "guest":
            item.update(category_id=r["category_id"], category=r["category"])
        item["label"] = " ".join(x for x in (r[key_col], r[name_col], f"({item['category']})" if item.get("category") else None) if x)
        scored.append(item)
    scored.sort(key=lambda m: (m["rank"], fold(m["key"]), m["id"]))
    return scored[:limit]


SEARCH_GROUPS = ("character", "word", "guest", "place", "object")


def _search_text(q: str) -> str:
    """The query folded for matching: no case, no tone marks, and no tone numbers after letters ('fei1' -> 'fei')."""
    fq = fold(q)
    return re.sub(r"(?<=[a-zü])[1-5]", "", fq) if re.search(r"[a-zü]", fq) else fq


def search(conn: sqlite3.Connection, q: str, per_group: int = 5) -> list[dict[str, Any]]:
    """The global search: characters (hanzi, keyword, pinyin with or without tones), words, guests, places and
    objects, ranked like the pickers (exact, prefix, substring), at most `per_group` of each kind. Groups
    without a match are left out; an empty query finds nothing."""
    fq = _search_text(q)
    if not fq:
        return []

    def rank(*fields: str | None) -> int | None:
        best = None
        for i, f in enumerate(fields):
            if not f:
                continue
            ff = _search_text(f)
            ff_joined = ff.replace(" ", "")
            r = 0 if fq in (ff, ff_joined) else 2 if ff.startswith(fq) or ff_joined.startswith(fq) else 3 if fq in ff or fq in ff_joined else None
            if r is not None:
                r = r * 10 + i  # earlier fields first: the hanzi before the keyword before the pinyin
                best = r if best is None else min(best, r)
        return best

    sources = {
        "character": ("SELECT id, hanzi AS k, keyword AS n, pinyin AS p, level FROM character", ("k", "n", "p")),
        "word": ("SELECT id, text AS k, meaning AS n, pinyin AS p, level FROM word", ("k", "n", "p")),
        "guest": ("SELECT id, initial AS k, name AS n, NULL AS p, level FROM guest", ("k", "n")),
        "place": ("SELECT id, final AS k, name AS n, NULL AS p, level FROM place", ("k", "n")),
        "object": ("SELECT id, glyph AS k, meaning AS n, NULL AS p, level FROM object", ("k", "n")),
    }
    out = []
    for kind in SEARCH_GROUPS:
        sql, cols = sources[kind]
        hits = []
        for r in conn.execute(sql):
            score = rank(*(r[c] for c in cols))
            if score is not None:
                hits.append((score, fold(r["k"]), r["id"], {"id": r["id"], "key": r["k"], "name": r["n"], "pinyin": r["p"], "level": r["level"]}))
        hits.sort(key=lambda h: h[:3])
        if hits:
            out.append({"kind": kind, "total": len(hits), "items": [h[3] for h in hits[:per_group]]})
    return out


# --------------------------------------------------------------------------- reads
def guest_row(conn: sqlite3.Connection, guest_id: int | None) -> dict[str, Any] | None:
    if not guest_id:
        return None
    r = conn.execute(f"SELECT t.*, {CATEGORY_SQL} FROM guest t WHERE t.id = ?", (guest_id,)).fetchone()
    if r is None:
        return None
    out = dict(r)
    out["missing"] = json.loads(r["missing"]) if r["missing"] else []
    return out


def spots(conn: sqlite3.Connection, place_id: int, with_characters: bool = False) -> list[dict[str, Any]]:
    """The five spots of a place, tone 1..5, always all five (unnamed ones have name None)."""
    rows = {r["tone"]: dict(r) for r in conn.execute("SELECT * FROM spot WHERE place_id = ?", (place_id,))}
    out = [rows.get(t, {"id": None, "place_id": place_id, "tone": t, "name": None, "notes": None}) for t in TONES]
    if with_characters:
        for s in out:
            s["characters"] = [
                dict(r)
                for r in conn.execute(
                    f"SELECT id, hanzi, keyword, pinyin, level FROM character WHERE place_id = ? AND tone = ? ORDER BY level, {lesson_sql('character')}",
                    (place_id, s["tone"]),
                )
            ]
            s["character_count"] = len(s["characters"])
    return out


def place_row(conn: sqlite3.Connection, place_id: int | None, with_characters: bool = False) -> dict[str, Any] | None:
    if not place_id:
        return None
    r = conn.execute("SELECT * FROM place WHERE id = ?", (place_id,)).fetchone()
    if r is None:
        return None
    out = dict(r)
    out["missing"] = json.loads(r["missing"]) if r["missing"] else []
    out["spots"] = spots(conn, place_id, with_characters)
    return out


def object_row(conn: sqlite3.Connection, object_id: int) -> dict[str, Any] | None:
    r = conn.execute("SELECT * FROM object WHERE id = ?", (object_id,)).fetchone()
    if r is None:
        return None
    out = dict(r)
    out["missing"] = json.loads(r["missing"]) if r["missing"] else []
    out.update(linked_character(conn, r))
    return out


def linked_character(conn: sqlite3.Connection, obj: sqlite3.Row) -> dict[str, Any]:
    """The character an object is linked to: who it is, its recording (the object never plays it) and the shared stroke GIF."""
    ch = (
        conn.execute(
            "SELECT ch.id, ch.hanzi, ch.keyword, ch.pinyin, ch.level, ch.stroke_gif_path, "
            "(SELECT a.path FROM audio a WHERE a.character_id = ch.id ORDER BY a.id LIMIT 1) AS audio FROM character ch WHERE ch.id = ?",
            (obj["character_id"],),
        ).fetchone()
        if obj["character_id"]
        else None
    )
    if ch is None:
        return {"character": None}
    return {
        "character": {**{k: ch[k] for k in ("id", "hanzi", "keyword", "pinyin", "level")}, "audio_url": media_url(ch["audio"])},
        "stroke_gif_path": ch["stroke_gif_path"] or obj["stroke_gif_path"],
    }


def glyph_matches(conn: sqlite3.Connection, glyph: str) -> dict[str, Any]:
    """The character and the object with this glyph, or None for each (the forms suggest a link from it)."""
    g = (glyph or "").strip()
    ch = conn.execute(
        "SELECT ch.id, ch.hanzi, ch.keyword, (SELECT a.path FROM audio a WHERE a.character_id = ch.id ORDER BY a.id LIMIT 1) AS audio "
        "FROM character ch WHERE ch.hanzi = ?",
        (g,),
    ).fetchone()
    o = conn.execute("SELECT id, glyph, meaning, character_id, unlinked FROM object WHERE glyph = ?", (g,)).fetchone()
    found = {"id": ch["id"], "hanzi": ch["hanzi"], "keyword": ch["keyword"], "audio_url": media_url(ch["audio"])} if ch else None
    return {"character": found, "object": dict(o) if o else None}


def existing_item(conn: sqlite3.Connection, entity: str, key: str) -> dict[str, Any] | None:
    """The item that has this key already (a hanzi, a word, an initial, a final or a glyph, each of them unique), read as saving would
    read it, or None: the forms show it while it is typed. Its level is the one its cards are reviewed with."""
    if entity == "characters":
        row = conn.execute("SELECT id, hanzi AS key, keyword AS name, pinyin, level FROM character WHERE hanzi = ?", ((key or "").strip(),)).fetchone()
    elif entity == "words":
        row = conn.execute("SELECT id, text AS key, meaning AS name, pinyin, level FROM word WHERE text = ?", ("".join((key or "").split()),)).fetchone()
    elif entity in SIMPLE:
        table, col, _, _ = SIMPLE[entity]
        name = "meaning" if entity == "objects" else "name"
        uses = object_characters_sql("t") if entity == "objects" else f"ch.{table}_id = t.id"
        row = conn.execute(
            f"SELECT t.id, t.{col} AS key, t.{name} AS name, COALESCE(t.level, (SELECT MIN(ch.level) FROM character ch WHERE {uses})) AS level"
            f"{f', t.category_id, {CATEGORY_SQL}' if entity == 'guests' else ''} FROM {table} t WHERE t.{col} = ?",
            ((key or "").strip(),),
        ).fetchone()
    else:
        raise ValueError("entity must be one of characters, words, guests, places, objects")
    return dict(row) if row else None


def character_spot(conn: sqlite3.Connection, place_id: int | None, tone: int | None) -> dict[str, Any] | None:
    """The spot a character's scene happens at: its place + its tone."""
    if not place_id or tone is None:
        return None
    row = conn.execute("SELECT * FROM spot WHERE place_id = ? AND tone = ?", (place_id, int(tone))).fetchone()
    name = row["name"] if row else None
    return {
        "place_id": place_id,
        "tone": int(tone),
        "name": name,
        "notes": row["notes"] if row else None,
        "named": not blank(name),
    }


def characters_using(conn, column: str, item_id: int) -> list[dict[str, Any]]:
    if column in ("guest_id", "place_id"):
        rows = conn.execute(
            f"SELECT id, hanzi, keyword, pinyin, level FROM character ch WHERE {column} = ? ORDER BY level, {LESSON_SQL}",
            (item_id,),
        )
    else:
        rows = conn.execute(
            "SELECT ch.id, ch.hanzi, ch.keyword, ch.pinyin, ch.level FROM character ch "
            "JOIN character_object co ON co.character_id = ch.id WHERE co.object_id = ? "
            f"ORDER BY ch.level, {LESSON_SQL}",
            (item_id,),
        )
    return [dict(r) for r in rows]


def media_url(path: str | None) -> str | None:
    return f"/media/{path}" if path else None


def character_full(conn: sqlite3.Connection, char_id: int) -> dict[str, Any] | None:
    ch = conn.execute("SELECT * FROM character WHERE id = ?", (char_id,)).fetchone()
    if ch is None:
        return None
    out = dict(ch)
    out["hsk"] = hsk.character_level(ch["hanzi"])
    out["guest"] = guest_row(conn, ch["guest_id"])
    p = conn.execute("SELECT id, final, name, notes, level FROM place WHERE id = ?", (ch["place_id"],)).fetchone() if ch["place_id"] else None
    out["place"] = dict(p) if p else None
    out["spot"] = character_spot(conn, ch["place_id"], ch["tone"])
    out["objects"] = [
        dict(r)
        for r in conn.execute(
            f"SELECT o.id, o.glyph, o.meaning, {OBJECT_GIF_SQL} AS stroke_gif_path FROM object o JOIN character_object co ON co.object_id = o.id "
            "WHERE co.character_id = ? ORDER BY co.position",
            (char_id,),
        )
    ]
    out["linked_object"] = linked_object(conn, char_id)
    out["audio"] = [
        {**dict(r), "url": media_url(r["path"])}
        for r in conn.execute("SELECT id, path, label, source FROM audio WHERE character_id = ? ORDER BY id", (char_id,))
    ]
    out["stroke_gif_url"] = media_url(ch["stroke_gif_path"])
    settings = get_settings(conn)
    out["cards"] = [
        {**dict(r), "status": item_status(dict(r), mastered_days(settings))}
        for r in conn.execute(
            "SELECT id, kind, state, suspended, due_at, interval_days, ease, reps, lapses FROM card WHERE character_id = ? ORDER BY kind",
            (char_id,),
        )
    ]
    out["status"] = conn.execute(f"SELECT {CHARACTER_STATUS_SQL} FROM character ch WHERE ch.id = ?", (char_id,)).fetchone()[0]
    # the words that use this character, with their card and status (the peek panel lists them)
    out["words"] = []
    for r in conn.execute(
        "SELECT w.id, w.text, w.pinyin, w.meaning, w.level, c.state AS card_state, c.suspended AS card_suspended, "
        "c.interval_days AS card_interval, c.due_at AS card_due_at FROM word w LEFT JOIN card c ON c.word_id = w.id AND c.kind = 'word_read' "
        "WHERE EXISTS (SELECT 1 FROM word_char wc WHERE wc.word_id = w.id AND wc.hanzi = ?) "
        "ORDER BY w.level, w.id",  # words within a level: in the order they were added
        (ch["hanzi"],),
    ):
        w = dict(r)
        lock = lock_status(char_chips(conn, w["text"], settings), settings)
        w["status"] = word_status(
            {"locked": lock["locked"], "card": {"state": w["card_state"], "suspended": w["card_suspended"], "interval_days": w.pop("card_interval")}}, settings
        )
        out["words"].append(w)
    lvl = conn.execute("SELECT title FROM level WHERE number = ?", (ch["level"],)).fetchone()
    out["level_title"] = lvl["title"] if lvl else None
    out["missing"] = json.loads(ch["missing"]) if ch["missing"] else []
    out["problems"] = [m for _, m in character_problems(conn, dict(ch))]
    return out


def linked_object(conn: sqlite3.Connection, char_id: int) -> dict[str, Any] | None:
    """The object a character also is, with the number of other characters that use it as a component."""
    r = conn.execute(
        "SELECT o.id, o.glyph, o.meaning, (SELECT COUNT(*) FROM character_object co WHERE co.object_id = o.id "
        "AND co.character_id <> o.character_id) AS used_by_others FROM object o WHERE o.character_id = ?",
        (char_id,),
    ).fetchone()
    return dict(r) if r else None


def card_level(conn: sqlite3.Connection, card_id: int) -> int | None:
    return conn.execute(f"SELECT {LEVEL_SQL} FROM card c WHERE c.id = ?", (card_id,)).fetchone()[0]


def prompt_payload(conn: sqlite3.Connection, card: sqlite3.Row) -> dict[str, Any]:
    """The prompt side only: what the question shows. Never the answer, audio or stroke GIF."""
    kind = card["kind"]
    if kind == "guest":
        r = conn.execute("SELECT initial FROM guest WHERE id = ?", (card["guest_id"],)).fetchone()
        return {"initial": r["initial"]}
    if kind == "place":
        r = conn.execute("SELECT final FROM place WHERE id = ?", (card["place_id"],)).fetchone()
        return {"final": r["final"]}
    if kind == "object":
        r = conn.execute("SELECT meaning FROM object WHERE id = ?", (card["object_id"],)).fetchone()
        return {"meaning": r["meaning"]}
    if kind == "word_read":
        r = conn.execute("SELECT text FROM word WHERE id = ?", (card["word_id"],)).fetchone()
        return {"word": r["text"]}
    r = conn.execute("SELECT hanzi, keyword FROM character WHERE id = ?", (card["character_id"],)).fetchone()
    return {"hanzi": r["hanzi"]} if kind == "scene_read" else {"keyword": r["keyword"]}


def answer_payload(conn: sqlite3.Connection, card: sqlite3.Row) -> dict[str, Any]:
    """The answer side: the item, what uses it, and the media to play on reveal."""
    kind = card["kind"]
    out: dict[str, Any] = {"card_id": card["id"], "kind": kind}
    media: dict[str, Any] = {"audio": None, "gif": None}
    if kind == "guest":
        out["item"] = guest_row(conn, card["guest_id"])
        out["used_by"] = characters_using(conn, "guest_id", card["guest_id"])
    elif kind == "place":
        out["item"] = place_row(conn, card["place_id"])
        out["used_by"] = characters_using(conn, "place_id", card["place_id"])
    elif kind == "object":
        out["item"] = object_row(conn, card["object_id"])
        out["used_by"] = characters_using(conn, "object_id", card["object_id"])
        media["gif"] = media_url(out["item"]["stroke_gif_path"])
    elif kind == "word_read":
        # words have no audio: no media at all, so nothing can be played
        out["item"] = word_row(conn, card["word_id"])
        return out
    else:
        ch = character_full(conn, card["character_id"])
        out["item"] = ch
        out["used_in_words"] = words_with(conn, ch["hanzi"], limit=8)
        out["used_in_words_count"] = conn.execute("SELECT COUNT(DISTINCT word_id) FROM word_char WHERE hanzi = ?", (ch["hanzi"],)).fetchone()[0]
        media["audio"] = ch["audio"][0]["url"] if ch["audio"] else None
        media["audio_all"] = [a["url"] for a in ch["audio"]]
        media["gif"] = ch["stroke_gif_url"]
    out["media"] = media
    return out


# --------------------------------------------------------------------------- writes
def _existing_id(conn, table: str, key_col: str, value: Any, what: str, by_id: bool = True) -> int | None:
    """Resolve a link given as an id or as a key. Unknown values are an error: never create silently."""
    if blank(value):
        return None
    if by_id and (isinstance(value, (int, float)) or value.isdecimal()):
        row = conn.execute(f"SELECT id FROM {table} WHERE id = ?", (whole(value, what),)).fetchone()
    else:
        row = conn.execute(f"SELECT id FROM {table} WHERE {key_col} = ?", (str(value).strip(),)).fetchone()
    if row is None:
        raise ValueError(f"No {what} {value!r}. Create it first (or with the picker's Create option).")
    return row["id"]


def set_character_objects(conn, char_id: int, object_ids: list[int]) -> None:
    conn.execute("DELETE FROM character_object WHERE character_id = ?", (char_id,))
    seen: list[int] = []
    for oid in object_ids:
        if oid not in seen:
            seen.append(oid)
            conn.execute("INSERT INTO character_object(character_id, object_id, position) VALUES (?, ?, ?)", (char_id, oid, len(seen) - 1))


def link_object(conn, object_id: int, char_id: int) -> None:
    """Link an object to the character it also is: one to one, and only when their glyphs are the same. The character's
    glyph and stroke GIF are shared from then on (if only the object had a GIF, the character gets it); the name, the
    notes and the card stay the object's own, the recording the character's. The card's scheduling is not touched."""
    o = conn.execute("SELECT * FROM object WHERE id = ?", (object_id,)).fetchone()
    ch = conn.execute("SELECT * FROM character WHERE id = ?", (char_id,)).fetchone()
    if o is None:
        raise ValueError(f"No object {object_id}")
    if ch is None:
        raise ValueError(f"No character {char_id}")
    if o["glyph"] != ch["hanzi"]:
        raise FieldError(f"{o['glyph']} cannot be linked to {ch['hanzi']}: the glyphs differ", "glyph")
    if o["character_id"] == char_id:
        return
    with db.Tx(conn):
        conn.execute("UPDATE object SET character_id = ?, unlinked = 0 WHERE id = ?", (char_id, object_id))
        if o["stroke_gif_path"] and not ch["stroke_gif_path"]:
            conn.execute("UPDATE character SET stroke_gif_path = ? WHERE id = ?", (o["stroke_gif_path"], char_id))


def unlink_object(conn, object_id: int, by_hand: bool = True) -> dict[str, Any]:
    """The object stays with its glyph, its card and the stroke GIF. The recording stays with the character: it belongs
    to a pronunciation, not to a glyph. Unlinked by hand, the two are never linked by themselves again. Returns the link
    as it was, for relink_object(): the object's own GIF is replaced by the shared one."""
    was = conn.execute("SELECT character_id, stroke_gif_path FROM object WHERE id = ?", (object_id,)).fetchone()
    conn.execute(f"UPDATE object AS o SET stroke_gif_path = {OBJECT_GIF_SQL}, character_id = NULL, unlinked = ? WHERE id = ?", (int(by_hand), object_id))
    return dict(was)


def relink_object(conn, object_id: int, char_id: int, own_gif: str | None) -> None:
    """Undo of unlink_object(): the link and both stroke GIFs exactly as they were, unless a GIF was made since then."""
    own_gif = media_path(own_gif, "stroke_gif_path")
    with db.Tx(conn):
        o = conn.execute("SELECT character_id, stroke_gif_path FROM object WHERE id = ?", (object_id,)).fetchone()
        ch = conn.execute("SELECT stroke_gif_path FROM character WHERE id = ?", (char_id,)).fetchone()
        link_object(conn, object_id, char_id)
        if o["character_id"] is None and o["stroke_gif_path"] == (ch["stroke_gif_path"] or own_gif):
            conn.execute("UPDATE object SET stroke_gif_path = ? WHERE id = ?", (own_gif, object_id))
            conn.execute("UPDATE character SET stroke_gif_path = ? WHERE id = ?", (ch["stroke_gif_path"], char_id))
        sync_cards(conn)


def link_same_glyph(conn, glyph: str | None = None) -> list[str]:
    """Link objects and characters with the same glyph (this one, or all of them), except pairs the user unlinked.
    There is at most one of each per glyph: both are unique. Returns the glyphs linked."""
    rows = conn.execute(
        "SELECT o.id, o.glyph, ch.id AS character_id FROM object o JOIN character ch ON ch.hanzi = o.glyph "
        "WHERE o.character_id IS NULL AND o.unlinked = 0 AND (? IS NULL OR o.glyph = ?) "
        "AND NOT EXISTS (SELECT 1 FROM object x WHERE x.character_id = ch.id) ORDER BY ch.level, ch.id",
        (glyph, glyph),
    ).fetchall()
    for r in rows:
        link_object(conn, r["id"], r["character_id"])
    return [r["glyph"] for r in rows]


def save_linked_object(conn, char_id: int, name: Any = None) -> int:
    """'Also use as an object' of the character form: the linked object is created or, when an object with this glyph
    exists, linked. `name` sets its name; without one it keeps its own, and a new object takes the keyword."""
    ch = conn.execute("SELECT hanzi, keyword FROM character WHERE id = ?", (char_id,)).fetchone()
    name = None if blank(name) else str(name).strip()
    with db.Tx(conn):
        o = conn.execute("SELECT id, meaning FROM object WHERE glyph = ?", (ch["hanzi"],)).fetchone()
        if o is None:
            oid = conn.execute("INSERT INTO object(glyph, meaning) VALUES (?, ?)", (ch["hanzi"], name or ch["keyword"])).lastrowid
        else:
            oid = o["id"]
            conn.execute("UPDATE object SET meaning = ? WHERE id = ?", (name or o["meaning"] or ch["keyword"], oid))
        link_object(conn, oid, char_id)
    return oid


def delete_character(conn, char_id: int, with_object: bool = False) -> None:
    """Delete a character with its cards and their log. Its linked object is unlinked and stays, unless `with_object`."""
    with db.Tx(conn):
        linked = linked_object(conn, char_id)
        if linked:
            if with_object and linked["used_by_others"]:
                raise ValueError(f"{linked['used_by_others']} other character(s) use the object {linked['glyph']}; keep it or change them first")
            unlink_object(conn, linked["id"], by_hand=False)
        conn.execute("DELETE FROM character WHERE id = ?", (char_id,))
        if linked and with_object:
            delete_item(conn, "objects", linked["id"])


CHAR_FIELDS = ("keyword", "pinyin", "tone", "reading", "level", "lesson_order", "scene", "notes", "sketch_path", "stroke_gif_path", "source_url")


def save_character(conn, data: dict[str, Any], char_id: int | None = None, now: datetime | None = None) -> int:
    """Create or update a character from an editor payload; refuses an incomplete result.

    Links: `guest_id`, `place_id`, `object_ids` (ordered = position in the scene). The keys `guest`,
    `place` and `objects` (initial, final, glyphs) are also accepted, but only for items that exist.
    Audio: `audio_auto` = a syllable ('tu3') attaches its recording (null removes the attached one);
    `audio_remove` = true removes every clip. Without either, a new character, or one whose pinyin or tone changed, gets
    the recording of its pinyin and tone; a recording the user removed stays removed until then.
    Object: an object with the same glyph is linked (link_same_glyph). `as_object` = true makes the character an object
    too, named `object_name` (see save_linked_object); false unlinks its object, which stays as an object of its own.
    """
    checks.row(data, lists=("object_ids", "objects"), flags=("audio_remove", "as_object"))
    for k in ("object_ids", "objects"):
        if not isinstance(data.get(k) or [], (list, str) if k == "objects" else list):
            raise FieldError(f"{k} must be a list", k)
    with db.Tx(conn):
        before = conn.execute("SELECT hanzi, pinyin, tone, level, source_url FROM character WHERE id = ?", (char_id,)).fetchone() if char_id else None
        if char_id is None:
            if blank(data.get("hanzi")):
                raise Incomplete("character", [("hanzi", "hanzi is missing")])
            if blank(data.get("level")):
                raise Incomplete("character", [("level", "level is missing")])
            hanzi = str(data["hanzi"]).strip()
            if not is_character(hanzi):
                raise Incomplete("character", [("hanzi", ONE_CHARACTER)])
            char_id = conn.execute("INSERT INTO character(hanzi, level) VALUES (?, ?)", (hanzi, whole(data["level"], "level"))).lastrowid
        elif "hanzi" in data and not blank(data["hanzi"]):
            hanzi = str(data["hanzi"]).strip()
            if before and hanzi != before["hanzi"] and not is_character(hanzi):  # one saved before that rule stays as it is
                raise Incomplete("character", [("hanzi", ONE_CHARACTER)])
            conn.execute("UPDATE character SET hanzi = ? WHERE id = ?", (hanzi, char_id))
            # the glyph of a linked object is its character's
            if conn.execute("SELECT 1 FROM object WHERE glyph = ? AND character_id IS NOT ?", (hanzi, char_id)).fetchone() and linked_object(conn, char_id):
                raise FieldError(f"The linked object cannot become {hanzi}: an object {hanzi} already exists. Unlink it first", "hanzi")
            conn.execute("UPDATE object SET glyph = ? WHERE character_id = ?", (hanzi, char_id))
        sets = {k: data[k] for k in CHAR_FIELDS if k in data}
        if "tone" in sets:
            sets["tone"] = normalize_tone(sets["tone"])
        if "pinyin" in sets:
            sets["pinyin"] = normalize_pinyin(sets["pinyin"])
        for k in ("level", "lesson_order"):
            if k in sets:
                sets[k] = whole(sets[k], k)
        if "level" in sets and sets["level"] is None:
            raise Incomplete("character", [("level", "level is missing")])
        if before is not None and sets.get("level", before["level"]) != before["level"]:
            sets.setdefault("lesson_order", None)  # moved: to the end of its new level, where the old position means nothing
        for k, v in list(sets.items()):
            if k in MEDIA_FIELDS:
                sets[k] = media_path(v, k)
            elif k == "source_url" and not (before and v == before["source_url"]):  # one of an earlier version stays while unchanged
                sets[k] = checks.link(v, k)
            elif isinstance(v, str):
                sets[k] = v.strip() or None
        if sets:
            conn.execute(f"UPDATE character SET {', '.join(f'{k} = ?' for k in sets)} WHERE id = ?", (*sets.values(), char_id))
        for id_key, key_key, table, key_col in (("guest_id", "guest", "guest", "initial"), ("place_id", "place", "place", "final")):
            if id_key in data or key_key in data:
                value = data[id_key] if id_key in data else data[key_key]
                conn.execute(
                    f"UPDATE character SET {id_key} = ? WHERE id = ?",
                    (_existing_id(conn, table, key_col, value, table, by_id=id_key in data), char_id),
                )
        if "object_ids" in data:
            ids = [_existing_id(conn, "object", "id", whole(i, "object_ids"), "object") for i in data["object_ids"] or []]
            set_character_objects(conn, char_id, [i for i in ids if i])
        elif "objects" in data:
            objs = data["objects"]
            if isinstance(objs, str):
                objs = objs.split()
            ids = [_existing_id(conn, "object", "glyph", checks.text(g, "objects"), "object", by_id=False) for g in objs or []]
            set_character_objects(conn, char_id, [i for i in ids if i])
        row = conn.execute("SELECT * FROM character WHERE id = ?", (char_id,)).fetchone()
        problems = character_problems(conn, dict(row))
        if problems:
            raise Incomplete(f"character {row['hanzi']}", problems)
        # audio
        if data.get("audio_remove"):
            remove_audio(conn, char_id)
        if "audio_auto" in data:
            if blank(data["audio_auto"]):
                conn.execute("DELETE FROM audio WHERE character_id = ? AND source = 'auto'", (char_id,))
            else:
                attach_recording(conn, char_id, str(data["audio_auto"]))
        elif not data.get("audio_remove") and (before is None or (before["pinyin"], before["tone"]) != (row["pinyin"], row["tone"])):
            # new, or its pinyin or tone changed: the attached recording follows (none left when there is none for it)
            conn.execute("DELETE FROM audio WHERE character_id = ? AND source = 'auto'", (char_id,))
            fill_recording(conn, char_id)
        if data.get("as_object"):
            save_linked_object(conn, char_id, data.get("object_name"))
        elif data.get("as_object") is False:
            for o in conn.execute("SELECT id FROM object WHERE character_id = ?", (char_id,)).fetchall():
                unlink_object(conn, o["id"])
        else:
            link_same_glyph(conn, row["hanzi"])
        sync_cards(conn)
    return char_id


def remove_audio(conn, char_id: int) -> None:
    conn.execute("DELETE FROM audio WHERE character_id = ?", (char_id,))


def attach_recording(conn, char_id: int, syllable: str) -> str | None:
    """Copy the syllable recording into media/audio and make it the character's attached clip
    (replacing an earlier attached one; your own uploads are replaced too, as the user chose this).
    Returns the media path, or None when there is no recording (nothing changes then)."""
    from . import resources

    src = resources.recording_file(syllable)
    if src is None:
        return None
    rel = f"audio/syllables/{src.name}"
    dest = db.media_dir() / rel
    if not dest.is_file():
        dest.parent.mkdir(parents=True, exist_ok=True)
        part = dest.with_name(f"{dest.name}.{uuid.uuid4().hex[:8]}.part")  # never half a file under its own name
        shutil.copy2(src, part)
        part.replace(dest)
    conn.execute("DELETE FROM audio WHERE character_id = ?", (char_id,))
    conn.execute("INSERT INTO audio(character_id, path, label, source) VALUES (?, ?, ?, 'auto')", (char_id, rel, src.stem))
    return rel


def recording_syllable(pinyin: str | None, tone: int | None) -> str | None:
    """'xiu1' of xiū and 1; None while either is missing or the pinyin cannot be read."""
    if blank(pinyin) or tone is None:
        return None
    try:
        return f"{split_tone(str(pinyin))[0]}{tone}"
    except ValueError:
        return None


def fill_recording(conn, char_id: int) -> str | None:
    """Attach the recording of the character's own pinyin and tone, when it has no audio yet and there is one."""
    row = conn.execute(
        "SELECT pinyin, tone FROM character WHERE id = ? AND NOT EXISTS (SELECT 1 FROM audio WHERE character_id = ?)", (char_id, char_id)
    ).fetchone()
    syllable = recording_syllable(row["pinyin"], row["tone"]) if row else None
    return attach_recording(conn, char_id, syllable) if syllable else None


SIMPLE = {
    # entity: (table, key column, editable columns, problems)
    "guests": ("guest", "initial", ("initial", "name", "category_id", "notes", "image_path", "level"), guest_problems),
    "places": ("place", "final", ("final", "name", "notes", "level"), place_problems),
    "objects": ("object", "glyph", ("glyph", "meaning", "notes", "image_path", "level", "stroke_gif_path"), object_problems),
}


def gif_name(glyph: str) -> str:
    """The file name of a stroke GIF made by the app (gifName() in media.ts); one the user uploaded has its own."""
    return "-".join(f"{ord(c):x}" for c in glyph) + ".gif"


def save_simple(conn, entity: str, data: dict[str, Any], item_id: int | None = None) -> int:
    """Create or update a guest, place or object; refuses an incomplete result. For an object, `character_id` links it
    (an empty name takes the keyword) and, on an existing one, null unlinks it; without it, the character with its glyph
    is linked (link_same_glyph)."""
    table, key, cols, check = SIMPLE[entity]
    checks.row(data, lists=("spots",))
    vals = {k: data[k] for k in cols if k in data}
    for k, v in list(vals.items()):
        if k in MEDIA_FIELDS:
            vals[k] = media_path(v, k)
        elif isinstance(v, str):
            vals[k] = v.strip() or None
    for k in ("level", "category_id"):
        if k in vals:
            vals[k] = whole(vals[k], k)
    if vals.get("category_id") is not None:
        if conn.execute("SELECT 1 FROM guest_category WHERE id = ?", (vals["category_id"],)).fetchone() is None:
            raise FieldError("This category is gone. Choose another one", "category_id")
    link = whole(data.get("character_id"), "character_id") if entity == "objects" else None
    with db.Tx(conn):
        if link is not None and blank(vals.get("meaning")) and (item_id is None or "meaning" in vals):
            ch = conn.execute("SELECT keyword FROM character WHERE id = ?", (link,)).fetchone()
            vals["meaning"] = ch["keyword"] if ch else None
        if entity == "objects" and item_id is not None and link is None:
            now_linked = conn.execute("SELECT glyph, character_id, stroke_gif_path FROM object WHERE id = ?", (item_id,)).fetchone()
            if now_linked and vals.get("glyph", now_linked["glyph"]) != now_linked["glyph"]:
                conn.execute("UPDATE object SET unlinked = 0 WHERE id = ?", (item_id,))  # another glyph, another pair
                if not now_linked["character_id"] and (now_linked["stroke_gif_path"] or "").endswith(gif_name(now_linked["glyph"])):
                    vals.setdefault("stroke_gif_path", None)  # the strokes of the old glyph; the browser makes the new ones (mediaFill.ts)
            if now_linked and now_linked["character_id"]:
                if "character_id" in data:
                    unlink_object(conn, item_id)
                elif vals.get("glyph", now_linked["glyph"]) != now_linked["glyph"]:
                    raise FieldError("The glyph comes from the linked character. Unlink the object to change it", "glyph")
        if item_id is None:
            if blank(vals.get(key)):
                raise Incomplete(entity[:-1], [(key, f"{key} is missing")])
            item_id = conn.execute(f"INSERT INTO {table}({', '.join(vals)}) VALUES ({', '.join('?' for _ in vals)})", tuple(vals.values())).lastrowid
            if entity == "places":
                for t in TONES:
                    conn.execute("INSERT OR IGNORE INTO spot(place_id, tone) VALUES (?, ?)", (item_id, t))
        elif vals:
            conn.execute(f"UPDATE {table} SET {', '.join(f'{k} = ?' for k in vals)} WHERE id = ?", (*vals.values(), item_id))
        row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (item_id,)).fetchone()
        problems = check(dict(row))
        if problems:
            raise Incomplete(f"{entity[:-1]} {row[key] or ''}".strip(), problems)
        if entity == "places" and "spots" in data:
            for s in checks.rows(data["spots"], "spots"):
                save_spot(conn, item_id, whole(s.get("tone"), "tone"), s)
        if link is not None:
            link_object(conn, item_id, link)
        elif entity == "objects" and "character_id" not in data:
            link_same_glyph(conn, row["glyph"])
        sync_cards(conn)
    return item_id


def delete_item(conn, entity: str, item_id: int) -> None:
    """Delete a guest, place or object that no character uses (a character would become incomplete)."""
    table = SIMPLE[entity][0]
    col = {"guests": "guest_id", "places": "place_id"}.get(entity)
    used = (
        conn.execute(f"SELECT COUNT(*) FROM character WHERE {col} = ?", (item_id,)).fetchone()[0]
        if col
        else conn.execute("SELECT COUNT(*) FROM character_object WHERE object_id = ?", (item_id,)).fetchone()[0]
    )
    if used:
        raise ValueError(f"{used} character(s) use this {table}; change them first")
    conn.execute(f"DELETE FROM {table} WHERE id = ?", (item_id,))


def save_spot(conn, place_id: int, tone: int | None, data: dict[str, Any]) -> dict[str, Any]:
    checks.row(data)
    if tone not in TONES:
        raise ValueError("tone must be 1-5 (5 = neutral)")
    with db.Tx(conn):
        if conn.execute("SELECT 1 FROM place WHERE id = ?", (place_id,)).fetchone() is None:
            raise KeyError(place_id)
        conn.execute("INSERT OR IGNORE INTO spot(place_id, tone) VALUES (?, ?)", (place_id, tone))
        vals = {k: (str(data[k]).strip() or None) if data[k] is not None else None for k in ("name", "notes") if k in data}
        if "name" in vals and vals["name"] is None:
            used = conn.execute("SELECT COUNT(*) FROM character WHERE place_id = ? AND tone = ?", (place_id, tone)).fetchone()[0]
            if used:
                raise ValueError(f"This spot needs a name: {used} character(s) are set at it")
        if vals:
            conn.execute(
                f"UPDATE spot SET {', '.join(f'{k} = ?' for k in vals)} WHERE place_id = ? AND tone = ?",
                (*vals.values(), place_id, tone),
            )
        refresh_missing(conn)
    return next(s for s in spots(conn, place_id, with_characters=True) if s["tone"] == tone)


def save_spots(conn, place_id: int, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Save several spots of a place at once (the place view's Edit spots): all of them or, if one is
    invalid (a spot where characters are set left without a name), none."""
    seen = set()
    for it in items:
        checks.row(it)
        tone = it.get("tone")
        if tone not in TONES or tone in seen:
            raise ValueError("each spot needs a different tone 1-5 (5 = neutral)")
        seen.add(tone)
    with db.Tx(conn):
        if conn.execute("SELECT 1 FROM place WHERE id = ?", (place_id,)).fetchone() is None:
            raise KeyError(place_id)
        for it in items:
            try:
                save_spot(conn, place_id, it["tone"], {k: it[k] for k in ("name", "notes") if k in it})
            except ValueError as e:
                raise ValueError(f"Tone {it['tone']}: {e}") from None
    return spots(conn, place_id, with_characters=True)


def suggest_palace(conn: sqlite3.Connection, pinyin: str) -> dict[str, Any]:
    """The existing guest and place a syllable points to, or None. Only ever suggests items you created; never
    creates one. The initial is the longest one among your guests that starts the syllable (ti- before t- for
    tǐ); the final is the rest, and an empty rest is the -Ø place. A syllable no guest of yours starts (ài, or
    shì without an sh- guest) is split the standard way, with its usual spellings (palace_candidates())."""
    from .pinyin import ZERO, fold, palace_candidates, split_initial, split_tone

    try:
        inits, finals = palace_candidates(pinyin)
        base = fold(split_tone(pinyin)[0])
    except ValueError:
        return {"guest": None, "place": None}
    guests = {fold(r["initial"]).strip("-").strip(): r["id"] for r in conn.execute("SELECT id, initial FROM guest")}
    # fold() makes an -ü an -u, but dù never takes the place -ü, nor nǚ the place -u; jū (written u, said ü) takes -ü before -u
    written = split_tone(pinyin)[0]
    said = "ü" in written or written[:2] in ("ju", "qu", "xu", "yu")
    finals_of = [(fold(r["final"]).strip("-").strip(), "ü" in r["final"].lower(), r["id"]) for r in conn.execute("SELECT id, final FROM place")]
    places = {final: at for final, umlaut, at in sorted(finals_of, key=lambda f: f[1] == said) if (said if umlaut else final != "u" or "ü" not in written)}
    standard = fold(split_initial(split_tone(pinyin)[0])[0])
    # your own initials that start the syllable, longest first; the standard one keeps its usual final spellings
    own = sorted((i for i in guests if i not in ZERO and base.startswith(i)), key=len, reverse=True)
    if own and own[0] != standard:
        rest = base[len(own[0]) :]
        inits, finals = [own[0]], (list(ZERO) if not rest else [rest])
    g = next((guests[w] for w in inits if w in guests), None)
    p = next((places[w] for w in finals if w in places), None)
    return {"guest": guest_row(conn, g) if g else None, "place": place_row(conn, p) if p else None}


# --------------------------------------------------------------------------- words
WORD_FIELDS = ("text", "pinyin", "meaning", "level", "lesson_order", "notes")


def word_chars(text: str) -> list[str]:
    return list(text or "")


def word_problems(r: dict[str, Any]) -> list[tuple[str, str]]:
    """Required: text (2+ hanzi, hanzi only), pinyin with tone marks, meaning, level."""
    out: list[tuple[str, str]] = []
    text = (r.get("text") or "").strip()
    if not text:
        out.append(("text", "word is missing"))
    elif not is_hanzi(text):
        out.append(("text", "word must be hanzi only"))
    elif len(text) < 2:
        out.append(("text", "a word needs at least 2 hanzi"))
    pinyin = (r.get("pinyin") or "").strip()
    if not pinyin:
        out.append(("pinyin", "pinyin is missing"))
    elif not has_tone_marks(pinyin):
        out.append(("pinyin", "pinyin needs tone marks (or tone numbers)"))
    if blank(r.get("meaning")):
        out.append(("meaning", "meaning is missing"))
    if blank(r.get("level")):
        out.append(("level", "level is missing"))
    return out


def clean_word(data: dict[str, Any]) -> dict[str, Any]:
    """Typed values -> stored form; pinyin with tone numbers becomes tone marks."""
    checks.row(data)
    vals: dict[str, Any] = {}
    for k in WORD_FIELDS:
        if k not in data:
            continue
        v = data[k]
        if k not in ("level", "lesson_order"):
            v = None if v is None else str(v).strip() or None
        vals[k] = v
    if vals.get("text"):
        vals["text"] = re.sub(r"\s+", "", vals["text"])
    if vals.get("pinyin"):
        try:
            vals["pinyin"] = word_to_marked(vals["pinyin"])
        except ValueError:
            pass  # reported by word_problems
    for k in ("level", "lesson_order"):
        if k in vals:
            vals[k] = whole(vals[k], k)
    return vals


def sync_word_chars(conn, word_id: int, text: str) -> None:
    conn.execute("DELETE FROM word_char WHERE word_id = ?", (word_id,))
    conn.executemany(
        "INSERT INTO word_char(word_id, position, hanzi) VALUES (?, ?, ?)",
        [(word_id, i, ch) for i, ch in enumerate(word_chars(text))],
    )


def word_level(conn, text: str) -> dict[str, Any]:
    """The level a new word gets: the highest level among its characters, so it comes with the latest of them (总是: 总's
    13, not 是's 10). `from`: that character (the last of them in the word on a tie); `missing`: its characters not added
    yet, which do not count. No level when none of them is added. The same everywhere a word is made: New word, an
    import without a level, Add from the suggestions."""
    chars = list(dict.fromkeys(ch for ch in (text or "") if not ch.isspace()))
    levels = {r[0]: r[1] for r in conn.execute(f"SELECT hanzi, level FROM character WHERE hanzi IN ({','.join('?' * len(chars))})", chars)} if chars else {}
    known = [(ch, levels[ch]) for ch in chars if levels.get(ch) is not None]
    missing = [ch for ch in chars if ch not in levels]
    if not known:
        return {"level": None, "from": None, "missing": missing}
    top = max(level for _, level in known)
    return {"level": top, "from": [ch for ch, level in known if level == top][-1], "missing": missing}


def save_word(conn, data: dict[str, Any], word_id: int | None = None, now: datetime | None = None) -> int:
    """Create or update a word; refuses an incomplete one. Characters missing from the database never
    block saving: the word stays locked until they exist and are introduced."""
    vals = clean_word(data)
    with db.Tx(conn):
        if word_id is not None:
            row = conn.execute("SELECT * FROM word WHERE id = ?", (word_id,)).fetchone()
            if row is None:
                raise KeyError(word_id)
            merged = {**dict(row), **vals}
        else:
            merged = vals
        problems = word_problems(merged)
        if problems:
            raise Incomplete(f"word {merged.get('text') or ''}".strip(), problems)
        other = conn.execute("SELECT id FROM word WHERE text = ?", (merged["text"],)).fetchone()
        if other and other["id"] != word_id:
            raise FieldError(f"The word {merged['text']} already exists", "text")
        cols = [k for k in WORD_FIELDS if k in merged]
        if word_id is None:
            word_id = conn.execute(
                f"INSERT INTO word({', '.join(cols)}, created_at) VALUES ({', '.join('?' for _ in cols)}, ?)",
                (*(merged[k] for k in cols), iso(now or utcnow())),
            ).lastrowid
        else:
            conn.execute(f"UPDATE word SET {', '.join(f'{k} = ?' for k in cols)} WHERE id = ?", (*(merged[k] for k in cols), word_id))
        sync_word_chars(conn, word_id, merged["text"])
        # a word the suggestions hid is added after all: it is no longer hidden (deleted again, it is suggested again)
        conn.execute("DELETE FROM hidden_word WHERE text = ?", (merged["text"],))
        sync_cards(conn)
    return word_id


def delete_word(conn, word_id: int) -> None:
    conn.execute("DELETE FROM word WHERE id = ?", (word_id,))


def char_chips(conn, text: str, settings: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """One chip per character of a word, in order: the character (id, keyword) or missing, and whether it
    counts for unlocking under the current rule."""
    rule = unlock_rule(settings)
    cond = _UNLOCK_CONDITION[rule]
    out = []
    for ch in word_chars(text):
        r = conn.execute(
            f"SELECT ch.id, ch.keyword, ch.pinyin, ch.scene, sc.state, ({cond}) AS ok, {CHARACTER_STATUS_SQL} AS status FROM character ch "
            "LEFT JOIN card sc ON sc.character_id = ch.id AND sc.kind = 'scene_read' WHERE ch.hanzi = ?",
            (ch,),
        ).fetchone()
        out.append(
            {
                "hanzi": ch,
                "character_id": r["id"] if r else None,
                "keyword": r["keyword"] if r else None,
                "pinyin": r["pinyin"] if r else None,
                "status": r["status"] if r else None,
                "scene": bool(r and not blank(r["scene"])),
                "missing": r is None,
                "unlocks": bool(r and r["ok"]),
            }
        )
    return out


# Why a word is locked and what unlocks it, in plain words (shown in the word list, the editor and the toast).
UNLOCK_WORDS = {
    "introduced": "you have not reviewed {} yet",
    "review": "you are still learning {}",
    "mastered": "you have not mastered {} yet",
}
UNLOCK_HINTS = {
    "introduced": "The word unlocks by itself once each of its characters has had its first review.",
    "review": "The word unlocks by itself once each of its characters has left learning.",
    "mastered": "The word unlocks by itself once each of its characters is mastered.",
}


def _and_list(items: list[str]) -> str:
    """一 / 一 and 半 / 一, 半 and 口"""
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} and {items[-1]}"


def lock_status(chips: list[dict[str, Any]], settings: dict[str, Any] | None = None) -> dict[str, Any]:
    """{'locked', 'reason', 'hint'} for the editor, the list and the API, e.g. reason 'You have not reviewed 一 and 半
    yet', hint 'The word unlocks by itself once each of its characters has had its first review.'"""
    rule = unlock_rule(settings)
    missing = list(dict.fromkeys(c["hanzi"] for c in chips if c["missing"]))
    waiting = list(dict.fromkeys(c["hanzi"] for c in chips if not c["missing"] and not c["unlocks"]))
    parts = []
    if missing:
        parts.append(f"you have no character card for {_and_list(missing)} yet")
    if waiting:
        parts.append(UNLOCK_WORDS[rule].format(_and_list(waiting)))
    if not parts:
        return {"locked": False, "reason": None, "hint": None}
    reason = ", and ".join(parts)
    hint = (f"Create the missing character card{'s' if len(missing) > 1 else ''} first. " if missing else "") + UNLOCK_HINTS[rule]
    return {"locked": True, "reason": reason[0].upper() + reason[1:], "hint": hint}


def word_row(conn, word_id: int, settings: dict[str, Any] | None = None) -> dict[str, Any] | None:
    r = conn.execute("SELECT * FROM word WHERE id = ?", (word_id,)).fetchone()
    if r is None:
        return None
    settings = settings or get_settings(conn)
    out = dict(r)
    out["chars"] = char_chips(conn, r["text"], settings)
    out.update(lock_status(out["chars"], settings))
    card = conn.execute(
        "SELECT id, state, suspended, due_at, interval_days, ease, last_reviewed_at IS NOT NULL AS reviewed FROM card WHERE kind = 'word_read' AND word_id = ?",
        (word_id,),
    ).fetchone()
    out["card"] = {**dict(card), "reviewed": bool(card["reviewed"])} if card else None
    return out


def mastered_days(settings: dict[str, Any] | None) -> float:
    return float((settings or {}).get("mastered_interval_days", 21))


def item_status(card: dict[str, Any] | None, days: float, *, missing: bool = False, locked: bool = False) -> str:
    """The status of an item with one card of its own (a guest, place, object or word): the only definition, for
    its list and filter, its panel and dialog, and the Dashboard's Progress and Words column. attention (a required
    field is missing), suspended, locked (a word waiting for its characters), learning, mastered (in review at
    `days` or more: a character's rule, which every one of its cards meets), review, new."""
    card = card or {}
    if missing:
        return "attention"
    if card.get("suspended"):
        return "suspended"
    if locked:
        return "locked"
    st = card.get("state") or "new"
    if st in ("learning", "relearning"):
        return "learning"
    if st == "review":
        return "mastered" if float(card.get("interval_days") or 0) >= days else "review"
    return "new"


def word_status(row: dict[str, Any], settings: dict[str, Any] | None) -> str:
    """A word's status (item_status), as the list shows it: locked, new, learning, review, mastered, suspended."""
    return item_status(row.get("card"), mastered_days(settings), locked=bool(row.get("locked")))


def list_words(conn) -> list[dict[str, Any]]:
    settings = get_settings(conn)
    rows = []
    for (wid,) in conn.execute("SELECT id FROM word ORDER BY level, id").fetchall():
        w = word_row(conn, wid, settings)
        w["status"] = word_status(w, settings)
        rows.append(w)
    return rows


def words_with(conn, hanzi: str, limit: int = 8) -> list[dict[str, Any]]:
    """Words in the database that contain a character, for 'Used in words'."""
    return [
        dict(r)
        for r in conn.execute(
            "SELECT DISTINCT w.id, w.text, w.meaning FROM word w JOIN word_char wc ON wc.word_id = w.id WHERE wc.hanzi = ? ORDER BY w.level, w.id LIMIT ?",
            (hanzi, limit),
        )
    ]
