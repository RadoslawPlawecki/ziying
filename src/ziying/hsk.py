"""The HSK level of a character or a word: the lists of the HSK 3.0 syllabus published in November 2025 (not those of 2021
or of HSK 2.0), bundled in `hsk2025/` (source and licence: licenses/hsk-lists-mit.txt).

A level is looked up by the glyph and never stored, so it needs no migration and holds for everything added before. Levels
are 1 to 6 and 7, which is the band "HSK 7–9": the syllabus has one list for it. None: not in the lists.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

DATA = Path(__file__).parent / "hsk2025"
LEVELS = (1, 2, 3, 4, 5, 6, 7)


def _read(name: str) -> dict[str, int]:
    """{glyph: level} in the order of the file; `#` starts a comment, the first line after them names the columns."""
    lines = [x for x in (DATA / name).read_text(encoding="utf-8").splitlines() if x and not x.startswith("#")]
    return {glyph: int(level) for glyph, level in (x.split("\t") for x in lines[1:])}


@lru_cache(maxsize=1)
def characters() -> dict[str, int]:
    return _read("characters.tsv")


@lru_cache(maxsize=1)
def words() -> dict[str, int]:
    return _read("words.tsv")


def character_level(hanzi: str | None) -> int | None:
    return characters().get(hanzi or "")
