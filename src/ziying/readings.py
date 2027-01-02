"""The main reading of a character and its meaning, for the tiles of missing characters and the form that adds one.

A character with several readings (好 hǎo, hào) shows the one that most HSK words use: every word of two or more characters
votes with its pinyin from the dictionary, a low level more than a high one. The choices this gets wrong, and the meanings
that mislead, are fixed by hand in main_readings.tsv. Nothing here is stored with a character: the user can choose another.

Its other readings (好 hào) are learned through words. One rule says which of them count, for the reviews, the panels and the
pages: at least one HSK word, or one of the user's words, reads the character that way (other_readings()).
"""

from __future__ import annotations

import re
import sqlite3
from collections import Counter
from contextlib import closing
from functools import lru_cache
from pathlib import Path
from typing import Any

from . import cedict, hsk
from .pinyin import numbered as as_numbered
from .pinyin import split_tone, with_mark, word_to_marked
from .word_choices import choices

FIXED = Path(__file__).parent / "main_readings.tsv"
OTHERS = Path(__file__).parent / "other_readings.tsv"
#: a word's votes by its HSK level (7 is the band 7–9): half as many a level up
WEIGHT = {1: 32, 2: 16, 3: 8, 4: 4, 5: 2, 6: 1, 7: 0.5}
_NOTE = re.compile(r"\([^()]*\)")


@lru_cache(maxsize=1)
def fixed() -> dict[str, tuple[str, str]]:
    """{character: (reading, meaning or "")} of main_readings.tsv."""
    lines = [x for x in FIXED.read_text(encoding="utf-8").splitlines() if x and not x.startswith("#")]
    return {hanzi: (pinyin, meaning) for hanzi, pinyin, meaning in (x.split("\t") for x in lines[1:])}


def _without_notes(part: str) -> str:
    """Without the notes in brackets and the spaces before each."""
    *before, last = _NOTE.split(part)
    return "".join(x.rstrip() for x in before) + last


def first_meaning(gloss: str) -> str:
    """The first meaning of a gloss, up to its first ";", without the notes in brackets; when every part is only a note
    ("(phonetic)"), the first note itself."""
    parts = [p.strip() for p in gloss.split(";")]
    said = next((t for t in (" ".join(_without_notes(p).split()) for p in parts) if t), "")
    return said or gloss.split(";")[0].strip().strip("()")


@lru_cache(maxsize=2)
def _votes(db_file: str, _changed: int) -> dict[str, Counter[str]]:
    """{character: {numbered syllable: votes}} from the HSK words, by the first dictionary entry of each."""
    texts = [t for w in hsk.words() if len(w) > 1 for t in {w, w.removesuffix("儿")}]
    entries: dict[str, str] = {}
    with closing(sqlite3.connect(f"file:{Path(db_file).as_posix()}?mode=ro", uri=True)) as conn:
        for i in range(0, len(texts), 500):
            part = texts[i : i + 500]
            for text, numbered in conn.execute(f"SELECT text, numbered FROM word_entry WHERE text IN ({','.join('?' * len(part))}) ORDER BY position", part):
                entries.setdefault(text, numbered)
    out: dict[str, Counter[str]] = {}
    for text, level in hsk.words().items():
        if len(text) < 2:
            continue
        numbered = entries.get(text) or entries.get(text.removesuffix("儿"))
        syllables = (numbered or "").lower().replace(",", " ").split()
        if len(syllables) < len(text.rstrip("儿")):
            continue
        for h, s in zip(text, syllables):  # 玩儿 may have one syllable less than characters
            out.setdefault(h, Counter())[s.replace("u:", "ü")] += WEIGHT[level]
    return out


def main_readings(db_file: Path, hanzi: list[str]) -> dict[str, dict[str, str]]:
    """{character: {pinyin, meaning}}, the meaning up to its first ";". Empty without the dictionary."""
    common = cedict.common_readings(db_file, hanzi)
    if not common:
        return {}
    votes = _votes(str(db_file), Path(db_file).stat().st_mtime_ns)
    out: dict[str, dict[str, str]] = {}
    for h, readings in common.items():
        pinyin, meaning = fixed().get(h, ("", ""))
        best = next((r for r in readings if r["pinyin"] == pinyin), None)
        if best is None and pinyin and meaning:  # 么 me: the dictionary has it only as a part of 什么
            out[h] = {"pinyin": pinyin, "meaning": meaning}
            continue
        if best is None:
            mine = votes.get(h, Counter[str]())
            best = max(readings, key=lambda r: mine[r["numbered"]])  # ties: the first in the dictionary
            meaning = ""
        out[h] = {"pinyin": best["pinyin"], "meaning": meaning or first_meaning(best["meaning"])}
    return out


def common_readings(db_file: Path, hanzi: str) -> list[dict[str, str]]:
    """A character's common readings [{pinyin, meaning}] as the side panel shows them: the main one first, and its main
    meaning before the others of that reading."""
    main = main_readings(db_file, [hanzi]).get(hanzi)
    if main is None:
        return []
    found = cedict.common_readings(db_file, [hanzi])[hanzi]
    gloss = next((r["meaning"] for r in found if r["pinyin"] == main["pinyin"]), "")
    rest = [p for p in gloss.split("; ") if p and first_meaning(p) != main["meaning"]]
    return [
        {"pinyin": main["pinyin"], "meaning": "; ".join([main["meaning"], *rest] if main["meaning"] else rest)},
        *({"pinyin": r["pinyin"], "meaning": r["meaning"]} for r in found if r["pinyin"] != main["pinyin"]),
    ]


# --------------------------------------------------------------------------- other readings
def _rows(path: Path) -> list[list[str]]:
    return [x.split("\t") for x in path.read_text(encoding="utf-8").splitlines() if x and not x.startswith("#")][1:]


@lru_cache(maxsize=1)
def fixed_others() -> dict[tuple[str, str], tuple[str, str]]:
    """{(character, reading with its tone mark): (example word, meaning)} of other_readings.tsv."""
    return {(hanzi, pinyin): (word, meaning) for hanzi, pinyin, word, meaning in _rows(OTHERS)}


@lru_cache(maxsize=1)
def checked_words() -> dict[str, str]:
    """{word: its numbered pinyin} of the words with several that prove a reading all the same (word_choices.py)."""
    return {word: c.entry for word, c in choices().items() if c.proves}


def _marked(numbered: str) -> str:
    return "r" if numbered == "r5" else with_mark(*split_tone(numbered))


def _base(numbered: str) -> str:
    return numbered.rstrip("12345")


def same_reading(reading: str, main: str) -> bool:
    """Whether a word's syllable (numbered) is the character's main reading: that one, its neutral tone (友 you in 朋友), or the r
    of 儿. Another syllable in the neutral tone is another reading (和 huo in 暖和)."""
    return reading == main or reading == "r5" or (reading.endswith("5") and _base(reading) == _base(main))


#: how a word of one's own may write 一 and 不 before other tones: the same reading
_SANDHI = {"一": {"yi2": "yi1", "yi4": "yi1"}, "不": {"bu2": "bu4"}}


def syllables(text: str, pinyin: str, known: dict[str, list[str]]) -> list[str] | None:
    """The numbered syllable of each character of a word written as one ("àihào" -> ["ai4", "hao4"]), by the characters' readings
    in the dictionary (`known`), any of them in the neutral tone too. None when they do not add up to the pinyin."""
    try:
        whole = re.sub(r"[\s'’·-]", "", word_to_marked(pinyin).lower())
    except ValueError:
        return None

    def rest(i: int, at: int) -> list[str] | None:
        if i == len(text):
            return [] if at == len(whole) else None
        own = known.get(text[i], [])
        ways = [(n, n) for n in dict.fromkeys([*own, *(f"{_base(n)}5" for n in own)])] + list(_SANDHI.get(text[i], {}).items())
        if text[i] == "儿":
            ways.append(("r5", "r5"))
        for spelled, reading in ways:
            s = _marked(spelled)
            if whole.startswith(s, at) and (more := rest(i + 1, at + len(s))) is not None:
                return [reading, *more]
        return None

    return rest(0, 0)


class _Dictionary:
    """What the dictionary says about readings, looked up once for each file (_dictionary())."""

    def __init__(self, db_file: str) -> None:
        #: {character: {numbered reading: gloss}}, in dictionary order
        self.readings: dict[str, dict[str, str]] = {}
        #: {word: {numbered pinyin: gloss}} of the HSK words
        self.words: dict[str, dict[str, str]] = {}
        #: {character: {numbered syllable: [HSK words read so, the lowest level first]}}
        self.used: dict[str, dict[str, list[str]]] = {}
        self.file = db_file
        with closing(sqlite3.connect(f"file:{Path(db_file).as_posix()}?mode=ro", uri=True)) as conn:
            for h, n, gloss in conn.execute("SELECT hanzi, numbered, gloss FROM reading ORDER BY hanzi, position"):
                self.readings.setdefault(h, {})[n.lower().replace("u:", "ü")] = gloss
            if not conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'word_entry'").fetchone():
                return
            texts = list({t for w in hsk.words() if len(w) > 1 for t in (w, w.removesuffix("儿"))})
            for i in range(0, len(texts), 500):
                part = texts[i : i + 500]
                for text, n, gloss in conn.execute(
                    f"SELECT text, numbered, gloss FROM word_entry WHERE text IN ({','.join('?' * len(part))}) ORDER BY text, position", part
                ):
                    of, n = self.words.setdefault(text, {}), " ".join(n.lower().replace("u:", "ü").replace(",", " ").split())
                    of[n] = f"{of[n]}/{gloss}" if n in of else gloss  # two entries of one pinyin: 惡心 only points to 噁心
        for word in sorted(hsk.words(), key=lambda w: hsk.words()[w]):  # stable: the list's order within a level
            found = self.words.get(word) or self.words.get(word.removesuffix("儿")) or {}
            pinyin = checked_words().get(word) or (next(iter(found)) if len(found) == 1 else "")
            parts = pinyin.split()
            if len(word) < 2 or len(parts) < len(word.rstrip("儿")):
                continue
            for h, s in zip(word, parts):  # 玩儿 may have one syllable less than characters
                words = self.used.setdefault(h, {}).setdefault(s, [])
                if word not in words:
                    words.append(word)

    def meaning(self, hanzi: str, reading: str, word: str, word_meaning: str = "") -> str:
        """What a reading means: the one fixed by hand, else its first in the dictionary, else (it has none of its own: 提 dī,
        "used in 提防") the meaning of the word it is in, `word_meaning` for one the user wrote."""
        if (hanzi, _marked(reading)) in fixed_others():
            return fixed_others()[(hanzi, _marked(reading))][1]
        gloss = self.readings.get(hanzi, {}).get(reading, "")
        own = cedict.short_gloss(gloss.split("/"), fallback=False) if gloss else ""
        if own:
            return first_meaning(own)
        entries = self.words.get(word) or {}
        entry = entries.get(checked_words().get(word, "")) or next(iter(entries.values()), "")
        return first_meaning(word_meaning or cedict.own_meaning(entry.split("/")) or "")


@lru_cache(maxsize=2)
def _load(db_file: str, _changed: int) -> _Dictionary:
    return _Dictionary(db_file)


def _dictionary(db_file: Path) -> _Dictionary | None:
    return _load(str(db_file), Path(db_file).stat().st_mtime_ns) if Path(db_file).is_file() else None


def _known(d: _Dictionary, text: str) -> dict[str, list[str]]:
    # the readings HSK words use too: the dictionary may lack one on its own (血 xiě)
    return {h: list(dict.fromkeys([*d.readings.get(h, {}), *d.used.get(h, {})])) for h in text}


def other_readings(conn: sqlite3.Connection, db_file: Path, hanzi: str, main: str | None) -> list[dict[str, Any]]:
    """The readings of a character besides `main` that count, the most used first: [{pinyin, meaning, word: {text, id}}]. One counts
    when an HSK word or one of the user's words uses it. `word`: an example, one of the user's own first (its id; else
    None), then the lowest HSK level. An HSK word with several pinyin in the dictionary proves nothing unless its row in
    word_pinyin.tsv says so; a word of the user's counts with the pinyin they saved. Empty without the dictionary."""
    d = _dictionary(db_file)
    if d is None or not main:
        return []
    try:
        main = as_numbered(main).lower()
    except ValueError:
        return []
    mine: dict[str, sqlite3.Row] = {}
    ids: dict[str, int] = {}
    for w in conn.execute(
        "SELECT id, text, pinyin, meaning FROM word WHERE id IN (SELECT word_id FROM word_char WHERE hanzi = ?) ORDER BY level, id", (hanzi,)
    ):
        ids[w["text"]] = w["id"]
        for h, s in zip(w["text"], syllables(w["text"], w["pinyin"], _known(d, w["text"])) or []):
            if h == hanzi:
                mine.setdefault(s, w)
    hsk_words = d.used.get(hanzi, {})
    found = [s for s in dict.fromkeys([*hsk_words, *mine]) if not same_reading(s, main)]
    # the neutral tone of another reading that counts is that one (得 de beside dé)
    found = [s for s in found if not any(t != s and same_reading(s, t) for t in found)]
    found.sort(key=lambda s: -len(hsk_words.get(s, [])))
    out = []
    for s in found:
        own, fixed_word = mine.get(s), fixed_others().get((hanzi, _marked(s)), ("", ""))[0]
        words = hsk_words.get(s, [])
        text = own["text"] if own else fixed_word if fixed_word in words else words[0]
        out.append({"pinyin": _marked(s), "meaning": d.meaning(hanzi, s, text, own["meaning"] if own else ""), "word": {"text": text, "id": ids.get(text)}})
    return out


def add_word_readings(db_file: Path, word: dict[str, Any]) -> dict[str, Any]:
    """Each of a word's characters (`word["chars"]`, content.char_chips()) with its reading in this word, what that means, and whether
    it is another one than the character's own (`other`). Its own reading means the character's keyword. A word whose pinyin does not
    fit its characters' readings, and every word without the dictionary, is left as it is."""
    d = _dictionary(db_file)
    found = syllables(word["text"], word.get("pinyin") or "", _known(d, word["text"])) if d else None
    for chip, s in zip(word["chars"], found or []):
        try:
            main = as_numbered(chip["pinyin"]).lower() if chip["pinyin"] else None
        except ValueError:
            main = None
        chip["other"] = main is not None and not same_reading(s, main)
        chip["reading"] = _marked(s)
        chip["reading_meaning"] = (
            chip["keyword"] if main is not None and not chip["other"] else d.meaning(chip["hanzi"], s, word["text"], word.get("meaning") or "")
        )
    return word
