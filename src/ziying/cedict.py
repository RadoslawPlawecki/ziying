"""CC-CEDICT: character -> readings + English glosses (CC BY-SA 4.0, see the Sources page).

`build_db` turns the downloaded `cedict_ts.u8` text into a small SQLite file: the `reading` table is
keyed by single characters (simplified, and traditional where it differs); readings that differ only
in case (`Tu3` surname vs `tu3`) are one reading. The `word_entry` table keeps the entries of two or
more characters, for the word editor (since v0.3; older files have no such table).

Dictionary data is only ever shown as a suggestion that the user confirms.
"""

from __future__ import annotations

import re
import sqlite3
from pathlib import Path
from typing import Iterable

from .pinyin import split_tone, with_mark, word_to_marked

LINE = re.compile(r"^(\S+) (\S+) \[([^\]]*)\] /(.*)/\s*$")


def parse_lines(lines: Iterable[str]) -> Iterable[tuple[str, str, str, list[str]]]:
    """Yield (traditional, simplified, pinyin with numbers, glosses) for each entry."""
    for line in lines:
        line = line.rstrip("\r\n")
        if not line or line.startswith("#"):
            continue
        m = LINE.match(line)
        if not m:
            continue
        trad, simp, pin, glosses = m.groups()
        yield trad, simp, pin.strip(), [g for g in glosses.split("/") if g]


def header(lines: Iterable[str]) -> dict[str, str]:
    """The `#! key=value` lines (version, date, entries, license)."""
    out = {}
    for line in lines:
        if not line.startswith("#"):
            break
        m = re.match(r"#!\s*(\w+)=(.*)", line.strip())
        if m:
            out[m.group(1)] = m.group(2).strip()
    return out


def single_char_readings(lines: Iterable[str]) -> dict[str, dict[str, list[str]]]:
    """{char: {numbered reading in lower case: [glosses]}} for single-character entries."""
    out: dict[str, dict[str, list[str]]] = {}
    for trad, simp, pin, glosses in parse_lines(lines):
        if len(simp) != 1 or " " in pin:
            continue
        reading = pin.lower()
        try:
            split_tone(reading)
        except ValueError:
            continue  # letters or symbols with no usable pinyin
        for ch in {simp, trad} if len(trad) == 1 else {simp}:
            bucket = out.setdefault(ch, {}).setdefault(reading, [])
            for g in glosses:  # in file order, without duplicates
                if g not in bucket:
                    bucket.append(g)
    return out


# a gloss that only points at another entry ("erhua variant of 一點|一点[yi1 dian3]", "also pr. [shang4 mian5]", "see 上面")
POINTER = re.compile(r"(surname|(old |archaic |unofficial |erhua |japanese |taiwan )?variant of|used in|see |also pr\.|also written|"
                     r"also called|abbr\. for|cl:|taiwan pr\.|erhua of|pr\. \[)", re.I)
# a reference to another entry inside a gloss: 一點|一点[yi1 dian3], or a bare [pin1 yin1]
REFERENCE = re.compile(r"\S*\[[a-z:]+[1-5]?( [a-z:]+[1-5]?)*\]", re.I)


def clean_gloss(g: str) -> str:
    """A gloss without its references: a bracket that holds one goes, and a gloss that still names one is dropped."""
    g = re.sub(r"\s*\([^()]*\[[^\]]*\][^()]*\)", "", g).strip()
    return "" if REFERENCE.search(g) else g


# a reference with its hanzi: 過來|过来[guo4 lai2], 个[ge4] or a bare [shang4 mian5]; group 1 is its pinyin
REFERENCE_PARTS = re.compile(r"(?:[^\s|\[\],;]+\|)?[^\s|\[\],;]*\[([a-z:]+[1-5]?(?: [a-z:]+[1-5]?)*)\]", re.I)


def readable_gloss(glosses: list[str]) -> str:
    """Every meaning, for people: a reference to another entry as its pinyin with tone marks ("see 過來|过来[guo4
    lai2]" -> "See guòlái"), joined with "; "; a capital when a pointer opens it. A classifier note (CL:個|个[ge4])
    is grammar, not a meaning: it is left out."""
    def pinyin(m: re.Match) -> str:
        try:
            return word_to_marked(m.group(1).replace("u:", "ü"))
        except ValueError:
            return m.group(0)
    kept = [g for g in glosses if not g.lower().startswith("cl:")]
    out = "; ".join(t for t in (REFERENCE_PARTS.sub(pinyin, g).strip() for g in kept) if t)
    return out[:1].upper() + out[1:] if kept and POINTER.match(kept[0]) else out


def short_gloss(glosses: list[str], limit: int = 60, fallback: bool = True) -> str:
    """A hint and a word's meaning: the first meanings that are not 'surname …' or a pointer to another entry
    ('variant of …', 'see …', 'also pr. …'), without references to other entries. When only those are left: all
    of them as they are (a reading's hint), or nothing with `fallback` off (a new word's meaning stays empty)."""
    useful = [c for c in (clean_gloss(g) for g in glosses if not POINTER.match(g)) if c]
    picked = useful or (glosses if fallback else [])
    text = ""
    for g in picked:
        nxt = f"{text}; {g}" if text else g
        if len(nxt) > limit and text:
            break
        text = nxt
    return text


def build_db(source: Path, target: Path) -> dict[str, str | int]:
    text = Path(source).read_text(encoding="utf-8")
    lines = text.splitlines()
    info = header(lines)
    readings = single_char_readings(lines)
    tmp = Path(str(target) + ".part")
    tmp.unlink(missing_ok=True)
    conn = sqlite3.connect(tmp)
    with conn:
        conn.executescript(
            "CREATE TABLE reading (hanzi TEXT NOT NULL, numbered TEXT NOT NULL, marked TEXT NOT NULL, tone INTEGER NOT NULL,"
            " gloss TEXT NOT NULL, short_gloss TEXT NOT NULL, position INTEGER NOT NULL, PRIMARY KEY (hanzi, numbered));"
            "CREATE TABLE info (key TEXT PRIMARY KEY, value TEXT);"
            "CREATE TABLE word_entry (text TEXT NOT NULL, numbered TEXT NOT NULL, marked TEXT NOT NULL,"
            " gloss TEXT NOT NULL, short_gloss TEXT NOT NULL, position INTEGER NOT NULL);"
        )
        words = word_entries(lines)
        conn.executemany("INSERT INTO word_entry VALUES (?, ?, ?, ?, ?, ?)", words)
        conn.execute("CREATE INDEX word_entry_text ON word_entry(text)")
        for ch, by_reading in readings.items():
            for pos, (num, glosses) in enumerate(by_reading.items()):
                base, tone = split_tone(num)
                conn.execute(
                    "INSERT INTO reading VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (ch, num, with_mark(base, tone), tone or 5, "/".join(glosses), short_gloss(glosses), pos),
                )
        conn.executemany("INSERT INTO info VALUES (?, ?)", list(info.items()))
    conn.close()
    tmp.replace(target)
    return {"characters": len(readings), "words": len({w[0] for w in words}), "date": info.get("date", ""),
            "version": info.get("version", "")}


def lookup(db_file: Path, hanzi: str) -> list[dict]:
    """Readings of one character, in dictionary order: [{numbered, marked, tone, gloss, short_gloss}]."""
    if not Path(db_file).is_file() or len(hanzi) != 1:
        return []
    conn = sqlite3.connect(f"file:{Path(db_file).as_posix()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            "SELECT numbered, marked, tone, gloss, short_gloss FROM reading WHERE hanzi = ? ORDER BY position", (hanzi,)
        ).fetchall()
    finally:
        conn.close()
    return [dict(r) for r in rows]


def all_readings(db_file: Path) -> list[str]:
    conn = sqlite3.connect(f"file:{Path(db_file).as_posix()}?mode=ro", uri=True)
    try:
        return [r[0] for r in conn.execute("SELECT DISTINCT numbered FROM reading")]
    finally:
        conn.close()


def word_entries(lines: Iterable[str]) -> list[tuple[str, str, str, str, str, int]]:
    """(text, numbered pinyin, tone-mark pinyin, glosses joined by '/', short gloss, position) for every
    entry of two or more characters, under its simplified and (where different) traditional form."""
    out: list[tuple[str, str, str, str, str, int]] = []
    seen: dict[str, int] = {}
    for trad, simp, pin, glosses in parse_lines(lines):
        if len(simp) < 2:
            continue
        try:
            marked = word_to_marked(pin.replace("u:", "ü"))
        except ValueError:
            continue  # entries with letters or symbols that are not pinyin
        for text in {simp, trad} if trad != simp else {simp}:
            pos = seen.get(text, 0)
            seen[text] = pos + 1
            out.append((text, pin, marked, "/".join(glosses), short_gloss(glosses), pos))
    return out


def lookup_word(db_file: Path, text: str) -> dict:
    """Every dictionary entry for a word: {'available': False} when the dictionary is not installed or was
    built before words were kept; else {'available': True, 'entries': [{numbered, marked, gloss, short_gloss,
    readable}]}: `readable`, every meaning with its references as pinyin (readable_gloss())."""
    if not Path(db_file).is_file():
        return {"available": False, "entries": []}
    conn = sqlite3.connect(f"file:{Path(db_file).as_posix()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        has = conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'word_entry'").fetchone()
        if not has:
            return {"available": False, "entries": []}
        rows = conn.execute(
            "SELECT numbered, marked, gloss, short_gloss FROM word_entry WHERE text = ? ORDER BY position", (text,)
        ).fetchall()
    finally:
        conn.close()
    # the short gloss again from the full one, so a dictionary built before a change of short_gloss() follows it
    return {"available": True, "entries": [{**dict(r), "short_gloss": short_gloss(r["gloss"].split("/"), fallback=False),
                                            "readable": readable_gloss(r["gloss"].split("/"))} for r in rows]}
