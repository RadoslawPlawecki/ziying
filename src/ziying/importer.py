"""Content import (JSON or CSV), full export, and full-restore import.

Content import rules
  * Only Ziying formats: JSON files say "format": "ziying-content/1" (or a full export,
    "ziying-full/1"); CSV files have one entity each, with the template headers.
  * Upsert by natural key: guest.initial, place.final, object.glyph, character.hanzi.
  * A missing, null or empty value never erases an existing one (erase in the editor).
  * Importing the same file twice changes nothing.
  * Every row must end up complete (see content.py). Guests, places and objects that a character
    refers to must exist already or be in the same file: nothing is ever created as a stub.
  * Any problem fails the whole import, and the dry run lists every problem: nothing is written.
  * A new character, or one with another pinyin or tone, gets the recording of its syllable when it has no audio.
  * Scheduling data (cards, review log) is never touched by a content import.
  * Places may carry their spots: "spots": [{"tone": 1, "name": ..., "notes": ...}], or use
    spots.csv (final, tone, name, notes).
  * An object may name the character it also is ("character": the same glyph): the two get linked. An empty value
    never unlinks, and different glyphs are an error.
"""

from __future__ import annotations

import csv
import io
import json
import re
import sqlite3
from datetime import UTC
from typing import Any

from . import checks, db, guest_categories
from .content import (
    MEDIA_FIELDS,
    blank,
    character_problems,
    clean_word,
    fill_recording,
    guest_problems,
    link_object,
    link_same_glyph,
    media_path,
    normalize_pinyin,
    normalize_tone,
    object_problems,
    place_problems,
    sync_cards,
    sync_word_chars,
    word_level,
    word_problems,
)
from .hanzi import is_character

CONTENT_FORMAT = "ziying-content/1"
FULL_FORMAT = "ziying-full/1"

ENTITY_SPECS = {
    # entity: (table, key column, updatable columns, completeness check)
    "guests": ("guest", "initial", ("name", "category_id", "notes", "image_path", "level"), guest_problems),
    "places": ("place", "final", ("name", "notes", "level"), place_problems),
    "objects": ("object", "glyph", ("meaning", "notes", "image_path", "level", "stroke_gif_path"), object_problems),
}
CHAR_COLS = ("keyword", "pinyin", "tone", "level", "lesson_order", "scene", "notes", "sketch_path", "stroke_gif_path", "source_url")
INT_COLS = {"level", "lesson_order"}


class Report:
    def __init__(self) -> None:
        self.counts: dict[str, dict[str, int]] = {}
        self.changes: list[str] = []
        self.warnings: list[str] = []
        self.errors: list[str] = []
        self.cards_created = 0
        self.new_categories: list[str] = []  # guest categories the file names and the user has not
        self.spoken: list[int] = []  # characters new here or with another pinyin or tone: they get their recording

    def bump(self, entity: str, what: str) -> None:
        self.counts.setdefault(entity, {"added": 0, "updated": 0, "unchanged": 0})[what] += 1

    def as_dict(self, dry_run: bool) -> dict[str, Any]:
        return {
            "dry_run": dry_run,
            "counts": self.counts,
            "changes": self.changes[:300],
            "changes_total": len(self.changes),
            "warnings": self.warnings,
            "errors": self.errors,
            "cards_created": self.cards_created,
            "new_categories": self.new_categories,
        }


def _norm(col: str, v: Any) -> Any:
    if isinstance(v, str):
        v = v.strip()
        if v == "":
            return None
    if col in MEDIA_FIELDS:
        return media_path(v, col)
    if col == "tone":
        return normalize_tone(v)
    if col == "pinyin":
        return normalize_pinyin(v)
    if col in INT_COLS:
        return checks.whole(v, col)
    return v


LISTS = {"places": ("spots",), "characters": ("objects", "audio")}  # the fields of an item that are no text or number
FLAGS = {"objects": ("unlinked",)}


def _items(data: dict[str, Any], entity: str, rep: Report) -> list[dict[str, Any]]:
    """The items of a file that can be read; each of the others is a problem."""
    given = data.get(entity)
    if given is not None and not isinstance(given, list):
        rep.errors.append(f"{entity} must be a list")
        return []
    good = []
    for i, item in enumerate(given or []):
        try:
            good.append(checks.row(item, LISTS.get(entity, ()), FLAGS.get(entity, ())))
            for field in LISTS.get(entity, ()):
                value = item.get(field)
                if value is not None and not isinstance(value, list if field == "spots" else (list, str)):
                    raise ValueError(f"{field} must be a list")
                for x in value if isinstance(value, list) else ():
                    checks.row(x) if field == "spots" or isinstance(x, dict) and field == "audio" else checks.text(x, field)
        except ValueError as e:
            rep.errors.append(f"{entity}[{i}]: {e}")
    return good


def _upsert(conn, rep: Report, entity: str, table: str, key_col: str, key: str, values: dict[str, Any]) -> int:
    row = conn.execute(f"SELECT * FROM {table} WHERE {key_col} = ?", (key,)).fetchone()
    vals = {k: v for k, v in values.items() if v is not None}
    if row is None:
        cols = [key_col, *vals]
        cur = conn.execute(f"INSERT INTO {table}({', '.join(cols)}) VALUES ({', '.join('?' for _ in cols)})", (key, *vals.values()))
        rep.bump(entity, "added")
        rep.changes.append(f"+ {entity[:-1]} {key}")
        return cur.lastrowid
    diff = {k: v for k, v in vals.items() if row[k] != v}
    if diff:
        conn.execute(f"UPDATE {table} SET {', '.join(f'{k} = ?' for k in diff)} WHERE id = ?", (*diff.values(), row["id"]))
        rep.bump(entity, "updated")
        said = {k: (row[k], v) for k, v in diff.items()}
        if "category_id" in said:  # by its name
            names = dict(conn.execute("SELECT id, name FROM guest_category").fetchall())
            said = {("category" if k == "category_id" else k): tuple(map(names.get, v)) if k == "category_id" else v for k, v in said.items()}
        rep.changes.append(f"~ {entity[:-1]} {key}: " + ", ".join(f"{k} {a!r} -> {b!r}" for k, (a, b) in said.items()))
    else:
        rep.bump(entity, "unchanged")
    return row["id"]


def _ref(conn, rep: Report, table: str, key_col: str, key: str, what: str, owner: str) -> int | None:
    row = conn.execute(f"SELECT id FROM {table} WHERE {key_col} = ?", (key,)).fetchone()
    if row:
        return row["id"]
    rep.errors.append(f"{owner}: {what} {key!r} does not exist (add it to the file or create it first)")
    return None


def import_content_dict(conn: sqlite3.Connection, data: dict[str, Any], rep: Report) -> None:
    fmt = data.get("format")
    if fmt is not None and fmt not in (CONTENT_FORMAT, FULL_FORMAT):
        rep.errors.append(f"Unknown format {fmt!r}: this app reads {CONTENT_FORMAT} and {FULL_FORMAT} files")
        return
    if not any(k in data for k in ("levels", "guests", "places", "spots", "objects", "characters", "words")):
        rep.errors.append("There is nothing in this file that Ziying knows: guests, places, spots, objects, characters or words")
        return
    kinds = ("levels", "guests", "places", "spots", "objects", "characters", "words")
    before = len(rep.errors)
    data = {**data, **{k: _items(data, k, rep) for k in kinds}}
    if len(rep.errors) > before:
        return  # what the rest refers to may be among them
    for i, item in enumerate(data["levels"]):
        try:
            number = checks.whole(item.get("number"), "number")
            if number is None:
                raise ValueError("number is missing")
        except ValueError as e:
            rep.errors.append(f"levels[{i}]: {e}")
            continue
        conn.execute("INSERT OR IGNORE INTO level(number) VALUES (?)", (number,))
        row = conn.execute("SELECT * FROM level WHERE number = ?", (number,)).fetchone()
        diff = {k: v for k in ("title", "notes") if (v := _norm(k, item.get(k))) is not None and row[k] != v}
        if diff:
            conn.execute(f"UPDATE level SET {', '.join(f'{k} = ?' for k in diff)} WHERE number = ?", (*diff.values(), number))
            rep.bump("levels", "updated")
        else:
            rep.bump("levels", "unchanged")

    # a full export of 0.9 or before: the name its fourth category had
    custom = _old_label(checks.rows(data.get("table_setting"), "table_setting"))
    for entity, (table, key_col, cols, check) in ENTITY_SPECS.items():
        for i, item in enumerate(data.get(entity) or []):
            key = _norm(key_col, item.get(key_col))
            if blank(key):
                rep.errors.append(f"{entity}[{i}]: {key_col} is missing")
                continue
            try:
                values = {c: _norm(c, item.get(c)) for c in cols if c != "category_id"}
                if entity == "guests" and not blank(item.get("category")):
                    values["category_id"], new = guest_categories.for_import(conn, item["category"], custom)
                    if new:
                        rep.new_categories.append(new)
            except ValueError as e:
                rep.errors.append(f"{entity[:-1]} {key}: {e}")
                continue
            row_id = _upsert(conn, rep, entity, table, key_col, key, values)
            if entity == "places":
                _ensure_spots(conn, row_id)
                for spot in item.get("spots") or []:
                    _import_spot(conn, rep, row_id, key, spot)
            problems = check(dict(conn.execute(f"SELECT * FROM {table} WHERE id = ?", (row_id,)).fetchone()))
            if problems:
                rep.errors.append(f"{entity[:-1]} {key}: " + "; ".join(m for _, m in problems))

    for i, item in enumerate(data.get("spots") or []):
        final = _norm("final", item.get("final"))
        if blank(final):
            rep.errors.append(f"spots[{i}]: final is missing")
            continue
        pid = _ref(conn, rep, "place", "final", final, "place", f"spot {final} tone {item.get('tone')}")
        if pid:
            _ensure_spots(conn, pid)
            _import_spot(conn, rep, pid, final, item)

    for i, item in enumerate(data.get("characters") or []):
        hanzi = _norm("hanzi", item.get("hanzi"))
        if blank(hanzi):
            rep.errors.append(f"characters[{i}]: hanzi is missing")
            continue
        if "lesson_order" not in item and "order" in item:
            item = {**item, "lesson_order": item["order"]}
        exists = conn.execute("SELECT id, pinyin, tone, source_url FROM character WHERE hanzi = ?", (hanzi,)).fetchone()
        try:
            values = {c: _norm(c, item.get(c)) for c in CHAR_COLS}
            if not (exists and values["source_url"] == exists["source_url"]):  # one of an earlier version stays while unchanged
                values["source_url"] = checks.link(values["source_url"], "source_url")
        except ValueError as e:
            rep.errors.append(f"character {hanzi}: {e}")
            continue
        if not exists and values.get("level") is None:
            rep.errors.append(f"character {hanzi}: level is missing")
            continue
        # a full export holds what was saved already, also before that rule: it always goes back in
        if not exists and fmt != FULL_FORMAT and not is_character(hanzi):
            rep.errors.append(f"character {hanzi}: it must be one Chinese character")
            continue
        before = _snapshot_links(conn, hanzi)
        cid = _upsert(conn, rep, "characters", "character", "hanzi", hanzi, values)
        owner = f"character {hanzi}"
        if not blank(item.get("guest")):
            gid = _ref(conn, rep, "guest", "initial", str(item["guest"]).strip(), "guest", owner)
            if gid:
                conn.execute("UPDATE character SET guest_id = ? WHERE id = ?", (gid, cid))
        if not blank(item.get("place")):
            pid = _ref(conn, rep, "place", "final", str(item["place"]).strip(), "place", owner)
            if pid:
                conn.execute("UPDATE character SET place_id = ? WHERE id = ?", (pid, cid))
        objs = item.get("objects")
        if isinstance(objs, str):
            objs = objs.split()
        if objs:
            ids = [_ref(conn, rep, "object", "glyph", str(g).strip(), "object", owner) for g in objs if not blank(g)]
            if all(ids):
                conn.execute("DELETE FROM character_object WHERE character_id = ?", (cid,))
                for pos, oid in enumerate(dict.fromkeys(ids)):
                    conn.execute("INSERT INTO character_object(character_id, object_id, position) VALUES (?, ?, ?)", (cid, oid, pos))
        audio = item.get("audio")
        if isinstance(audio, str):
            audio = [a for a in audio.split("|")]
        named = set()
        for entry in audio or []:
            path, label, source = (entry.get("path"), entry.get("label"), entry.get("source") or "user") if isinstance(entry, dict) else (entry, None, "user")
            try:
                path = media_path(path, "audio")
            except ValueError as e:
                rep.errors.append(f"{owner}: {e}")
                continue
            named.add(path)
            if path and not conn.execute("SELECT 1 FROM audio WHERE character_id = ? AND path = ?", (cid, path)).fetchone():
                conn.execute(
                    "INSERT INTO audio(character_id, path, label, source) VALUES (?, ?, ?, ?)",
                    (cid, path, label, source if source in ("auto", "user") else "user"),
                )
        now = conn.execute("SELECT pinyin, tone FROM character WHERE id = ?", (cid,)).fetchone()
        if not exists or (exists["pinyin"], exists["tone"]) != (now["pinyin"], now["tone"]):
            rep.spoken.append(cid)
            # the recording attached for the old pinyin goes, unless the file names it
            kept = [r["path"] for r in conn.execute("SELECT path FROM audio WHERE character_id = ? AND source = 'auto'", (cid,))]
            for path in set(kept) - named:
                conn.execute("DELETE FROM audio WHERE character_id = ? AND path = ?", (cid, path))
        after = _snapshot_links(conn, hanzi)
        if exists and before != after:
            counts = rep.counts["characters"]
            if counts["unchanged"] and not any(c.startswith(f"~ character {hanzi}:") for c in rep.changes):
                counts["unchanged"] -= 1
                counts["updated"] += 1
            rep.changes.append(f"~ character {hanzi}: links {before} -> {after}")
        problems = character_problems(conn, dict(conn.execute("SELECT * FROM character WHERE id = ?", (cid,)).fetchone()))
        if problems:
            rep.errors.append(f"character {hanzi}: " + "; ".join(m for _, m in problems))

    import_links(conn, data.get("objects") or [], data.get("characters") or [], rep)
    import_words(conn, data.get("words") or [], rep)


def import_links(conn: sqlite3.Connection, objects: list[dict[str, Any]], characters: list[dict[str, Any]], rep: Report) -> None:
    """Link the imported objects and characters, after both exist: an object that names its character, and any with the
    same glyph (link_same_glyph) unless they were unlinked by hand, here or (`unlinked`) in the app the file is from."""
    given = {_norm("glyph", o.get("glyph")) for o in objects}

    def linked(glyph: str) -> None:
        rep.changes.append(f"~ object {glyph}: linked to the character {glyph}")
        if glyph not in given:  # it was here before, the file has only its character
            return rep.bump("objects", "updated")
        counts = rep.counts["objects"]
        if counts["unchanged"] and not any(c.startswith((f"+ object {glyph}", f"~ object {glyph}: ")) for c in rep.changes[:-1]):
            counts["unchanged"] -= 1
            counts["updated"] += 1

    for item in objects:
        glyph, hanzi = _norm("glyph", item.get("glyph")), _norm("hanzi", item.get("character"))
        if blank(glyph):
            continue
        if blank(hanzi):
            if item.get("unlinked") is True:
                conn.execute("UPDATE object SET unlinked = 1 WHERE glyph = ? AND character_id IS NULL", (glyph,))
            continue
        if glyph != hanzi:
            rep.errors.append(f"object {glyph}: it cannot be linked to the character {hanzi}, the glyphs differ")
            continue
        row = conn.execute("SELECT id, character_id FROM object WHERE glyph = ?", (glyph,)).fetchone()
        cid = _ref(conn, rep, "character", "hanzi", hanzi, "character", f"object {glyph}")
        if row and cid and row["character_id"] != cid:
            link_object(conn, row["id"], cid)
            linked(glyph)
    names = [_norm("glyph", o.get("glyph")) for o in objects] + [_norm("hanzi", c.get("hanzi")) for c in characters]
    for glyph in dict.fromkeys(n for n in names if not blank(n)):
        if link_same_glyph(conn, glyph):
            linked(glyph)


def import_words(conn: sqlite3.Connection, items: list[dict[str, Any]], rep: Report) -> None:
    """Words, upserted by their text. Incomplete rows are errors; characters missing from the database
    are a warning only (the words stay locked until those characters exist and are introduced)."""
    from datetime import datetime

    missing: dict[str, None] = {}
    with_missing = 0
    for i, item in enumerate(items):
        if not isinstance(item, dict):
            rep.errors.append(f"words row {i + 1}: not an object")
            continue
        raw = {
            "text": item.get("text", item.get("word")),
            "pinyin": item.get("pinyin"),
            "meaning": item.get("meaning"),
            "level": item.get("level"),
            "lesson_order": item.get("order", item.get("lesson_order")),
            "notes": item.get("notes"),
        }
        try:
            vals = clean_word({k: v for k, v in raw.items() if not blank(v)})
        except ValueError as e:
            rep.errors.append(f"words row {i + 1}: {e}")
            continue
        text = vals.get("text")
        # a new word without a level gets its latest character's (word_level()); a stored word keeps its own
        if vals.get("level") is None and text and conn.execute("SELECT 1 FROM word WHERE text = ?", (text,)).fetchone() is None:
            vals["level"] = word_level(conn, text)["level"]
        problems = word_problems(vals)
        if problems:
            rep.errors.append(f"word {text or f'row {i + 1}'}: " + "; ".join(m for _, m in problems))
            continue
        values = {k: vals.get(k) for k in ("pinyin", "meaning", "level", "lesson_order", "notes")}
        if conn.execute("SELECT 1 FROM word WHERE text = ?", (text,)).fetchone() is None:
            values["created_at"] = datetime.now(UTC).isoformat()
        wid = _upsert(conn, rep, "words", "word", "text", text, values)
        sync_word_chars(conn, wid, text)
        absent = [ch for ch in text if conn.execute("SELECT 1 FROM character WHERE hanzi = ?", (ch,)).fetchone() is None]
        if absent:
            with_missing += 1
            missing.update(dict.fromkeys(absent))
    if with_missing:
        rep.warnings.append(
            f"{with_missing} word(s) contain characters that are not in your characters yet: {' '.join(missing)}. "
            "They are imported and stay locked until those characters are added and introduced."
        )


def _ensure_spots(conn, place_id: int) -> None:
    for t in db.TONES:
        conn.execute("INSERT OR IGNORE INTO spot(place_id, tone) VALUES (?, ?)", (place_id, t))


def _import_spot(conn, rep: Report, place_id: int, final: str, item: dict[str, Any]) -> None:
    try:
        tone = int(str(item.get("tone", "")).strip())
        if tone not in db.TONES:
            raise ValueError
    except ValueError:
        rep.errors.append(f"place {final}: spot tone must be 1-5, got {item.get('tone')!r}")
        return
    row = conn.execute("SELECT * FROM spot WHERE place_id = ? AND tone = ?", (place_id, tone)).fetchone()
    vals = {k: _norm(k, item.get(k)) for k in ("name", "notes")}
    diff = {k: v for k, v in vals.items() if v is not None and row[k] != v}
    if diff:
        conn.execute(f"UPDATE spot SET {', '.join(f'{k} = ?' for k in diff)} WHERE id = ?", (*diff.values(), row["id"]))
        rep.bump("spots", "updated")
        rep.changes.append(f"~ spot {final} tone {tone}: " + ", ".join(f"{k} {row[k]!r} -> {v!r}" for k, v in diff.items()))
    else:
        rep.bump("spots", "unchanged")


def _snapshot_links(conn, hanzi: str) -> tuple:
    r = conn.execute(
        "SELECT ch.id, g.initial, p.final FROM character ch LEFT JOIN guest g ON g.id = ch.guest_id LEFT JOIN place p ON p.id = ch.place_id WHERE ch.hanzi = ?",
        (hanzi,),
    ).fetchone()
    if r is None:
        return ()
    objs = tuple(
        x["glyph"]
        for x in conn.execute(
            "SELECT o.glyph FROM character_object co JOIN object o ON o.id = co.object_id WHERE co.character_id = ? ORDER BY co.position", (r["id"],)
        )
    )
    audio = tuple(x["path"] for x in conn.execute("SELECT path FROM audio WHERE character_id = ? ORDER BY id", (r["id"],)))
    return (r["initial"], r["final"], objs, audio)


# ------------------------------------------------------------------------ CSV
CSV_HEADERS = {
    "guests": ["initial", "name", "category", "level", "notes"],
    "places": ["final", "name", "level", "notes"],
    "spots": ["final", "tone", "name", "notes"],
    "objects": ["glyph", "meaning", "level", "notes", "character"],
    "characters": [
        "hanzi",
        "keyword",
        "pinyin",
        "tone",
        "level",
        "order",
        "guest",
        "place",
        "objects",
        "scene",
        "notes",
        "audio",
        "sketch_path",
        "stroke_gif_path",
        "source_url",
    ],
    "words": ["word", "pinyin", "meaning", "level", "order", "notes"],
}


# A spreadsheet takes a cell that starts like this for a formula. In words.csv an apostrophe goes before it, which makes it text, and
# the import takes that one away again; a text that starts with apostrophes of its own before such a sign gets one more, so it comes
# back as it was.
FORMULA = re.compile(r"'*[=+\-@\t\r]")
QUOTED = re.compile(r"'+[=+\-@\t\r]")


def csv_cell(v: Any) -> str:
    v = "" if v is None else str(v)
    return f"'{v}" if FORMULA.match(v) else v


def csv_line(cells: list[str]) -> str:
    """One row. The csv module only quotes a carriage return in a cell when its own line ends have one."""
    buf = io.StringIO()
    csv.writer(buf, lineterminator="\r\n").writerow(cells)
    return buf.getvalue()[:-2] + "\n"


def csv_to_dict(entity: str, text: str) -> dict[str, Any]:
    if entity not in CSV_HEADERS:
        raise ValueError(f"CSV entity must be one of {', '.join(CSV_HEADERS)}")
    first = CSV_HEADERS[entity][0]
    try:
        reader = csv.DictReader(io.StringIO(text.lstrip("﻿"), newline=""))
        if first not in (reader.fieldnames or []):
            raise ValueError(f"CSV for {entity} needs a '{first}' column")
        rows = [{k.strip(): v for k, v in row.items() if k} for row in reader]
    except csv.Error as e:
        raise ValueError(f"This CSV cannot be read: {e}") from None
    if entity == "words":
        rows = [{k: v[1:] if v and QUOTED.match(v) else v for k, v in row.items()} for row in rows]
    return {"format": CONTENT_FORMAT, entity: rows}


def guess_csv_entity(filename: str) -> str | None:
    name = filename.lower()
    for entity in CSV_HEADERS:
        if entity in name or entity[:-1] in name:
            return entity
    return None


def import_content(conn: sqlite3.Connection, data: dict[str, Any], dry_run: bool = True) -> dict[str, Any]:
    rep = Report()
    conn.execute("BEGIN IMMEDIATE")
    try:
        import_content_dict(conn, data, rep)
        if not rep.errors:
            rep.cards_created = sync_cards(conn)
            if not dry_run:  # it copies files into media/, which a rollback would leave there
                for char_id in rep.spoken:
                    fill_recording(conn, char_id)
    except Exception:
        conn.execute("ROLLBACK")
        raise
    if dry_run or rep.errors:
        conn.execute("ROLLBACK")
    else:
        conn.execute("COMMIT")
    result = rep.as_dict(dry_run)
    result["applied"] = not dry_run and not rep.errors
    return result


# ------------------------------------------------------------------------ full export / restore
# restored in this order, with foreign keys on: an object points at the character it is linked to
FULL_TABLES = (
    "level",
    "guest_category",
    "guest",
    "place",
    "spot",
    "character",
    "object",
    "character_object",
    "audio",
    "word",
    "word_char",
    "card",
    "session",
    "review_log",
    "setting",
    "mastery",
    "milestone",
    "hidden_word",
)


def export_full(conn: sqlite3.Connection) -> dict[str, Any]:
    from datetime import datetime

    out: dict[str, Any] = {"format": FULL_FORMAT, "exported_at": datetime.now(UTC).isoformat()}
    for t in FULL_TABLES:
        out[f"table_{t}"] = [dict(r) for r in conn.execute(f"SELECT * FROM {t} ORDER BY rowid")]
    # also a readable content section so the file doubles as a content import
    out["levels"] = [dict(r) for r in conn.execute("SELECT number, title, notes FROM level ORDER BY number")]
    out["guests"] = [
        dict(r)
        for r in conn.execute(
            "SELECT t.initial, t.name, (SELECT gc.name FROM guest_category gc WHERE gc.id = t.category_id) AS category, "
            "t.notes, t.image_path, t.level FROM guest t ORDER BY t.id"
        )
    ]
    out["places"] = []
    for r in conn.execute("SELECT id, final, name, notes, level FROM place ORDER BY id"):
        spots = [dict(s) for s in conn.execute("SELECT tone, name, notes FROM spot WHERE place_id = ? ORDER BY tone", (r["id"],))]
        out["places"].append({"final": r["final"], "name": r["name"], "notes": r["notes"], "level": r["level"], "spots": spots})
    out["objects"] = [
        {k: v for k, v in dict(r).items() if k != "unlinked" or v}
        for r in conn.execute(
            "SELECT o.glyph, o.meaning, o.notes, o.image_path, o.level, o.stroke_gif_path, ch.hanzi AS character, "
            "o.unlinked = 1 AS unlinked FROM object o LEFT JOIN character ch ON ch.id = o.character_id ORDER BY o.id"
        )
    ]
    for o in out["objects"]:
        if "unlinked" in o:
            o["unlinked"] = True  # only named for a pair unlinked by hand
    chars = []
    for r in conn.execute(
        "SELECT ch.*, g.initial AS guest, p.final AS place_final FROM character ch "
        "LEFT JOIN guest g ON g.id = ch.guest_id LEFT JOIN place p ON p.id = ch.place_id ORDER BY ch.level, ch.lesson_order, ch.id"
    ):
        objs = [
            x["glyph"]
            for x in conn.execute(
                "SELECT o.glyph FROM character_object co JOIN object o ON o.id = co.object_id WHERE co.character_id = ? ORDER BY position", (r["id"],)
            )
        ]
        audio = [dict(x) for x in conn.execute("SELECT path, label, source FROM audio WHERE character_id = ? ORDER BY id", (r["id"],))]
        chars.append(
            {
                "hanzi": r["hanzi"],
                "keyword": r["keyword"],
                "pinyin": r["pinyin"],
                "tone": r["tone"],
                "level": r["level"],
                "order": r["lesson_order"],
                "guest": r["guest"],
                "place": r["place_final"],
                "objects": objs,
                "scene": r["scene"],
                "notes": r["notes"],
                "audio": audio,
                "sketch_path": r["sketch_path"],
                "stroke_gif_path": r["stroke_gif_path"],
                "source_url": r["source_url"],
            }
        )
    out["characters"] = chars
    out["words"] = [
        {"text": r["text"], "pinyin": r["pinyin"], "meaning": r["meaning"], "level": r["level"], "order": r["lesson_order"], "notes": r["notes"]}
        for r in conn.execute("SELECT * FROM word ORDER BY level, COALESCE(lesson_order, 1000000), id")
    ]
    return out


def words_csv(conn: sqlite3.Connection) -> str:
    """All words as words.csv (the import columns), so a CSV export imports back unchanged."""
    buf = io.StringIO()
    buf.write(csv_line(CSV_HEADERS["words"]))
    for r in conn.execute("SELECT * FROM word ORDER BY level, COALESCE(lesson_order, 1000000), id"):
        buf.write(csv_line([csv_cell(r[k]) for k in ("text", "pinyin", "meaning", "level", "lesson_order", "notes")]))
    return buf.getvalue()


def _old_label(settings: list[dict[str, Any]]) -> str | None:
    """The name an export of 0.9 or before has for its fourth category."""
    stored = next((r.get("value_json") for r in settings if r.get("key") == guest_categories.OLD_SETTING), None)
    return checks.text(_parsed(stored, "value_json"), "value_json") if stored is not None else None


def _parsed(stored: Any, field: str) -> Any:
    try:
        return json.loads(stored)
    except (TypeError, ValueError, RecursionError):
        raise ValueError(f"{field} in this file is no JSON") from None


def _checked_tables(conn: sqlite3.Connection, data: dict[str, Any]) -> None:
    """Every row of a full export, before any is written: only columns the table has, values of a kind it can hold, and paths inside
    the media folder."""
    for t in FULL_TABLES:
        columns = {r["name"] for r in conn.execute(f"PRAGMA table_info({t})")}
        for row in data.get(f"table_{t}") or []:
            if unknown := set(row) - columns:
                raise ValueError(f"table_{t} has a column this version does not know: {', '.join(sorted(unknown))}")
            checks.row(row)
            for field, v in row.items():
                if field in MEDIA_FIELDS or (t, field) == ("audio", "path"):
                    media_path(v, field)
                elif field.endswith("_json") and v is not None:
                    _parsed(v, field)


def _own_categories(data: dict[str, Any]) -> dict[str, Any]:
    """An export of 0.9 or before, with its fixed guest categories as rows (the same as migrate_to_v18() does)."""
    guests, settings = data["table_guest"], data.get("table_setting") or []
    if not any("category" in g for g in guests):
        return data
    label = _old_label(settings)
    rows, ids = guest_categories.rows_from_fixed(guest_categories.from_fixed((g.get("category") for g in guests), label))
    return {
        **data,
        "table_guest_category": [dict(zip(("id", "name", "position"), r)) for r in rows],
        "table_guest": [{**{k: v for k, v in g.items() if k != "category"}, "category_id": ids.get(g.get("category"))} for g in guests],
        "table_setting": [r for r in settings if r.get("key") != guest_categories.OLD_SETTING],
    }


def restore_full(conn: sqlite3.Connection, data: dict[str, Any]) -> dict[str, int]:
    """Load a full export into an EMPTY database, keeping all ids."""
    if data.get("format") != FULL_FORMAT or "table_guest" not in data:
        raise ValueError(
            f"Not a full export of this version (format {FULL_FORMAT} with table_guest). For data from an earlier version use `ziying migrate --from <folder>`."
        )
    data = {**data, **{f"table_{t}": checks.rows(data.get(f"table_{t}"), f"table_{t}") for t in FULL_TABLES}}
    for g in data["table_guest"]:
        checks.row(g)
    data = _own_categories(data)
    nonempty = [t for t in FULL_TABLES if conn.execute(f"SELECT 1 FROM {t} LIMIT 1").fetchone()]
    if nonempty:
        raise ValueError("Full restore needs an empty database; these tables have data: " + ", ".join(nonempty))
    _checked_tables(conn, data)
    counts = {}
    conn.execute("BEGIN IMMEDIATE")
    try:
        for t in FULL_TABLES:
            rows = data.get(f"table_{t}") or []
            for row in rows:
                cols = list(row)
                conn.execute(f"INSERT INTO {t}({', '.join(cols)}) VALUES ({', '.join('?' for _ in cols)})", tuple(row.values()))
            counts[t] = len(rows)
        db.backfill(conn)
        sync_cards(conn)
        db.migrate_to_v11(conn)  # an export of an older version: its due dates onto the restored day start
        db.migrate_to_v14(conn)  # and its free_drawing setting to drawing_mode
        db.migrate_labels(conn)
        conn.execute("COMMIT")
    except BaseException as e:
        conn.execute("ROLLBACK")
        if isinstance(e, sqlite3.IntegrityError):  # an id twice, or one that nothing has
            raise ValueError(f"The tables of this file do not fit together: {e}") from None
        raise
    return counts


def parse_upload(filename: str, raw: bytes, entity: str | None = None) -> dict[str, Any]:
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ValueError("The file is not UTF-8 text. Save it again as UTF-8") from None
    if filename.lower().endswith(".json"):
        try:
            data = json.loads(text)
        except RecursionError:
            raise ValueError("Invalid JSON: too many lists inside each other") from None
        except ValueError as e:  # also a number with thousands of digits
            raise ValueError(f"Invalid JSON: {e}") from None
        checks.plain(data, "This file")
        if not isinstance(data, dict) or data.get("format") not in (CONTENT_FORMAT, FULL_FORMAT):
            raise ValueError(f'Not a Ziying file: JSON imports need "format": "{CONTENT_FORMAT}" (or a {FULL_FORMAT} export)')
        return data
    if filename.lower().endswith(".csv"):
        ent = entity or guess_csv_entity(filename)
        if not ent:
            raise ValueError("Say which entity this CSV holds (guests, places, spots, objects, characters, words)")
        return csv_to_dict(ent, text)
    raise ValueError("Upload a .json or .csv file")
