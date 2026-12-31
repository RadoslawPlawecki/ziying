"""The reading of an HSK word that the dictionary has with several pinyin (看好 kànhǎo, not kānhǎo), chosen by hand in
word_pinyin.tsv with the source or the reason of each. Used wherever a word is suggested or its pinyin is filled in (cedict.py); a
word already added keeps what was saved.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import NamedTuple

FILE = Path(__file__).parent / "word_pinyin.tsv"


class Choice(NamedTuple):
    entry: str
    """The numbered pinyin of the dictionary entry whose meaning the word has."""
    pinyin: str
    """The pinyin shown, where it is another one than the entry's; else empty."""
    meaning: str
    """The meaning shown, where the entry's own does not do; else empty."""
    proves: bool
    """Whether the word counts as a use of its characters' readings (readings.other_readings())."""
    source: str


@lru_cache(maxsize=1)
def choices() -> dict[str, Choice]:
    rows = [x.split("\t") for x in FILE.read_text(encoding="utf-8").splitlines() if x and not x.startswith("#")][1:]
    return {word: Choice(entry, pinyin, meaning, proves == "yes", source) for word, entry, pinyin, meaning, proves, source in rows}


def same_pinyin(a: str, b: str) -> bool:
    """Whether two numbered pinyin of the dictionary are one, capitals and all."""
    return a.replace(",", " ").split() == b.replace(",", " ").split()
