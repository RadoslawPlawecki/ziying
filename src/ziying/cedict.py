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
from collections.abc import Iterable
from pathlib import Path

from .pinyin import split_tone, with_mark, word_to_marked
from .word_choices import choices, same_pinyin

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
POINTER = re.compile(
    r"(surname(?! and\b)|(old |archaic |unofficial |erhua |japanese |taiwan )?variant of|used in|see |also pr\.|also written|"
    r"also called|abbr\. for|cl:|taiwan pr\.|erhua (of|form of)|pr\. \[)",
    re.I,
)
# a pointer whose meaning is the other entry's: "erhua variant of 幹活|干活[gan4 huo2]", "colloquial term for 生肖[sheng1 xiao4] …"
FOLLOW = re.compile(r"((old |archaic |unofficial |erhua |japanese |taiwan )?variant of|see |abbr\. for|erhua (of|form of)|colloquial term for)", re.I)
# the entry a reference names, in its simplified form: 幹活|干活[gan4 huo2] -> 干活
TARGET = re.compile(r"(?:[^\s|\[\],;]+\|)?([^\s|\[\],;]+)\[")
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
    return {"characters": len(readings), "words": len({w[0] for w in words}), "date": info.get("date", ""), "version": info.get("version", "")}


def lookup(db_file: Path, hanzi: str) -> list[dict]:
    """Readings of one character, in dictionary order: [{numbered, marked, tone, gloss, short_gloss}]."""
    if not Path(db_file).is_file() or len(hanzi) != 1:
        return []
    conn = sqlite3.connect(f"file:{Path(db_file).as_posix()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute("SELECT numbered, marked, tone, gloss, short_gloss FROM reading WHERE hanzi = ? ORDER BY position", (hanzi,)).fetchall()
    finally:
        conn.close()
    return [dict(r) for r in rows]


def common_readings(db_file: Path, hanzi: list[str]) -> dict[str, list[dict[str, str]]]:
    """{character: [{pinyin, numbered, meaning}]}: the readings with a meaning of their own, in dictionary order (得: dé, de, děi;
    not dè, which is only "used in 得瑟"); the first reading when none has one. Empty without the dictionary."""
    if not Path(db_file).is_file() or not hanzi:
        return {}
    conn = sqlite3.connect(f"file:{Path(db_file).as_posix()}?mode=ro", uri=True)
    out: dict[str, list[dict[str, str]]] = {}
    try:
        for i in range(0, len(hanzi), 500):
            part = hanzi[i : i + 500]
            rows = conn.execute(
                f"SELECT hanzi, marked, numbered, gloss FROM reading WHERE hanzi IN ({','.join('?' * len(part))}) ORDER BY hanzi, position", part
            ).fetchall()
            by: dict[str, list[dict[str, str]]] = {}
            for h, marked, numbered, gloss in rows:
                by.setdefault(h, []).append(
                    {"pinyin": marked, "numbered": numbered.lower().replace("u:", "ü"), "meaning": short_gloss(gloss.split("/"), fallback=False)}
                )
            for h, rs in by.items():
                out[h] = [r for r in rs if r["meaning"]] or rs[:1]
    finally:
        conn.close()
    return out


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


def strip_references(g: str) -> str:
    """A gloss with its references taken out: "spring 春[chun1], summer 夏[xia4]" -> "spring, summer"."""
    g = REFERENCE.sub("", re.sub(r"\s*\([^()]*\[[^\]]*\][^()]*\)", "", g))
    return re.sub(r"\s{2,}", " ", re.sub(r"\s+([,;:.])", r"\1", g)).strip(" ,;:")


def own_meaning(glosses: list[str]) -> str:
    """A word's meaning from its own glosses, each split at "; ": the short gloss, or when every part names another entry
    and none is a pointer, the parts with their references taken out ("four seasons, namely: spring, summer, …")."""
    parts = [p.strip() for g in glosses for p in g.split("; ") if p.strip()]
    return short_gloss(parts, fallback=False) or short_gloss(
        [s for s in (strip_references(p) for p in parts if not POINTER.match(p) and not FOLLOW.match(p)) if s], fallback=False
    )


def word_meanings(conn: sqlite3.Connection, texts: list[str]) -> dict[str, tuple[str, str, str]]:
    """{word: (pinyin, meaning, glosses)} from the first entry of each word that has a meaning (own_meaning()); else the first entry.
    A word with several pinyin has the one chosen for it (word_choices.py)."""
    out: dict[str, tuple[str, str, str]] = {}
    chosen: dict[str, tuple[str, str, str]] = {}
    for i in range(0, len(texts), 500):
        part = texts[i : i + 500]
        for text, numbered, marked, gloss in conn.execute(
            f"SELECT text, numbered, marked, gloss FROM word_entry WHERE text IN ({','.join('?' * len(part))}) ORDER BY text, position", part
        ):
            meaning = own_meaning(gloss.split("/"))
            if text not in out or (meaning and not out[text][1]):
                out[text] = (marked, meaning, gloss)
            c = choices().get(text)
            if c and same_pinyin(numbered, c.entry) and (text not in chosen or not chosen[text][1]):
                chosen[text] = (c.pinyin or marked, c.meaning or meaning, gloss)
    return {**out, **chosen}


def word_hints(db_file: Path, texts: list[str]) -> dict[str, dict[str, str]]:
    """{word: {pinyin, meaning}} for a list of suggestions. A word whose entries only point to another ("erhua variant of
    干活", "see …") takes that entry's meaning, one step only; a word the dictionary lacks with a final 儿 takes the
    meaning of the word without it. A word with no meaning anywhere has an empty one; one not in the dictionary at
    all, and every word while the dictionary is not installed, are left out."""
    if not texts or not Path(db_file).is_file():
        return {}
    conn = sqlite3.connect(f"file:{Path(db_file).as_posix()}?mode=ro", uri=True)
    out: dict[str, dict[str, str]] = {}
    try:
        if not conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'word_entry'").fetchone():
            return {}
        found = word_meanings(conn, texts)
        bare = [t[:-1] for t in texts if t not in found and t.endswith("儿") and len(t) > 2]
        follow = {
            t: m.group(1)
            for t, (_, meaning, gloss) in found.items()
            if not meaning
            for first in [gloss.split("/")[0]]
            if FOLLOW.match(first)
            for m in [TARGET.search(first)]
            if m
        }
        more = word_meanings(conn, [*follow.values(), *bare])
        for text in texts:
            if text in found:
                marked, meaning, _ = found[text]
                if not meaning and text in follow:
                    meaning = more.get(follow[text], ("", "", ""))[1]
                out[text] = {"pinyin": marked, "meaning": meaning}
            elif text[:-1] in more:
                marked, meaning, _ = more[text[:-1]]
                out[text] = {"pinyin": f"{marked}r", "meaning": meaning}
    finally:
        conn.close()
    return out


def lookup_word(db_file: Path, text: str) -> dict:
    """Every dictionary entry for a word: {'available': False} when the dictionary is not installed or was
    built before words were kept; else {'available': True, 'entries': [{numbered, marked, gloss, short_gloss,
    readable}]}: `readable`, every meaning with its references as pinyin (readable_gloss()). The entry chosen for a word with
    several pinyin (word_choices.py) comes first and has `chosen`, with the pinyin and meaning a new word gets."""
    if not Path(db_file).is_file():
        return {"available": False, "entries": []}
    conn = sqlite3.connect(f"file:{Path(db_file).as_posix()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        has = conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'word_entry'").fetchone()
        if not has:
            return {"available": False, "entries": []}
        rows = conn.execute("SELECT numbered, marked, gloss, short_gloss FROM word_entry WHERE text = ? ORDER BY position", (text,)).fetchall()
    finally:
        conn.close()
    # the short gloss again from the full one, so a dictionary built before a change of short_gloss() follows it
    entries = [{**dict(r), "short_gloss": short_gloss(r["gloss"].split("/"), fallback=False), "readable": readable_gloss(r["gloss"].split("/"))} for r in rows]
    c = choices().get(text)
    # two entries of one pinyin (惡心 only points to 噁心): the one with a meaning
    mine = max((e for e in entries if c and same_pinyin(e["numbered"], c.entry)), key=lambda e: bool(e["short_gloss"]), default=None)
    if c and mine:
        entries.remove(mine)
        entries.insert(0, {**mine, "marked": c.pinyin or mine["marked"], "short_gloss": c.meaning or mine["short_gloss"], "chosen": True})
    return {"available": True, "entries": entries}
