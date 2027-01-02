"""Which characters count as Chinese. Two sets, the same in the app (frontend/src/hanzi.ts): tests/test_hanzi.py compares them.

Escapes only: a compatibility character typed here can turn into the usual one on the way, and the range would then take in Korean."""

import re

# What a character or a word is written with: 〇, the ideographs with extension A, the compatibility ones, and the later extensions.
CHARACTER = r"\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\U00020000-\U0003134f"
# The glyph of an object, and what is drawn in the hanzi font: these, 々, the radicals and the strokes. No kana and no Korean.
GLYPH = CHARACTER + r"\u3005\u2e80-\u2fdf\u31c0-\u31ef"

ONE_CHARACTER = "Enter one Chinese character"


def is_character(text: str) -> bool:
    """One Chinese character. Asked for a new one only: what is saved already stays as it is."""
    return re.fullmatch(f"[{CHARACTER}]", text) is not None


def is_hanzi(text: str) -> bool:
    """Chinese characters and nothing else, as a word is written."""
    return re.fullmatch(f"[{CHARACTER}]+", text) is not None
