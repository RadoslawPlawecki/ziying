"""Pinyin helpers: tone marks <-> tone numbers, and the syllable recording file names.

Recording files are named `<syllable><tone>.mp3`: `tu3.mp3`, `zuo4.mp3`. ü is written `uu`
(`lü4` -> `luu4.mp3`, `nüe4` -> `nuue4.mp3`). The neutral tone is sometimes `5` (`de5.mp3`) and
sometimes has no digit (`ma.mp3`): look for X5 first, then X.
"""

from __future__ import annotations

import re
import unicodedata

TONE_MARKS = {"̄": 1, "́": 2, "̌": 3, "̀": 4}  # combining macron, acute, caron, grave
MARK_FOR_TONE = {v: k for k, v in TONE_MARKS.items()}
VOWELS = "aeiouü"


def _decompose(s: str) -> str:
    return unicodedata.normalize("NFD", s)


def split_tone(syllable: str) -> tuple[str, int | None]:
    """'tǔ' -> ('tu', 3); 'tu3' -> ('tu', 3); 'lu:4' / 'lv4' / 'lü4' -> ('lü', 4); 'ma' -> ('ma', None).

    The base keeps ü as 'ü' and is lower case. A digit 5 or 0 means the neutral tone (5).
    Raises ValueError for anything that is not one syllable of letters.
    """
    s = (syllable or "").strip().lower()
    if not s:
        raise ValueError("empty pinyin")
    tone: int | None = None
    m = re.fullmatch(r"(.+?)([0-5])", s)
    if m:
        s, digit = m.group(1), int(m.group(2))
        tone = 5 if digit in (0, 5) else digit
    s = s.replace("u:", "ü").replace("v", "ü")
    out = []
    for ch in _decompose(s):
        if ch in TONE_MARKS:
            if tone is not None and tone != TONE_MARKS[ch]:
                raise ValueError(f"{syllable!r} has two different tones")
            tone = TONE_MARKS[ch]
        elif ch == "̈":  # combining diaeresis: u + ¨ = ü
            if not out or out[-1] != "u":
                raise ValueError(f"unexpected diaeresis in {syllable!r}")
            out[-1] = "ü"
        else:
            out.append(ch)
    base = "".join(out)
    if not re.fullmatch(r"[a-zü]+", base):
        raise ValueError(f"{syllable!r} is not one pinyin syllable")
    return base, tone


def mark_position(base: str) -> int | None:
    """Index of the vowel that carries the tone mark (standard rules)."""
    for v in ("a", "e"):
        if v in base:
            return base.index(v)
    if "ou" in base:
        return base.index("ou")
    for i in range(len(base) - 1, -1, -1):
        if base[i] in VOWELS:
            return i
    return None


def with_mark(base: str, tone: int | None) -> str:
    """('tu', 3) -> 'tǔ'; ('lü', 4) -> 'lǜ'; tone 5 or None -> no mark."""
    if tone in (None, 5):
        return base
    i = mark_position(base)
    if i is None:
        return base
    return unicodedata.normalize("NFC", base[: i + 1] + MARK_FOR_TONE[tone] + base[i + 1 :])


def to_marked(pinyin: str) -> str:
    """Normalise one syllable typed with a number or a mark to tone-mark form: 'lu:4' -> 'lǜ'."""
    base, tone = split_tone(pinyin)
    return with_mark(base, tone)


def numbered(pinyin: str) -> str:
    """'lǜ' -> 'lü4'; 'ma' -> 'ma5'."""
    base, tone = split_tone(pinyin)
    return f"{base}{tone or 5}"


def audio_file_candidates(syllable: str, tone: int | None = None) -> list[str]:
    """File names to look for, best first. Neutral tone: X5, then X."""
    base, t = split_tone(syllable)
    if tone is not None:
        t = tone
    stem = base.replace("ü", "uu")
    if t in (None, 5):
        return [f"{stem}5.mp3", f"{stem}.mp3"]
    return [f"{stem}{t}.mp3"]


def pinyin_to_audio_file(syllable: str, available: set[str] | frozenset[str] | None = None, tone: int | None = None) -> str | None:
    """The recording for one syllable, e.g. 'tǔ' or 'tu3' -> 'tu3.mp3', 'lü4' -> 'luu4.mp3'.

    With `available` (the file names that exist), returns the first candidate that exists, or None.
    Without it, returns the preferred name. Invalid input gives None.
    """
    try:
        candidates = audio_file_candidates(syllable, tone)
    except ValueError:
        return None
    if available is None:
        return candidates[0]
    return next((c for c in candidates if c in available), None)


def check_pinyin_tone(pinyin: str | None, tone: int | None) -> str | None:
    """None if pinyin (one syllable) agrees with tone; otherwise a message.

    Strict rule: the tone mark must match the tone; no mark is allowed only for tone 5 (neutral).
    """
    if not pinyin or tone is None:
        return None
    if re.search(r"\s", pinyin.strip()):
        return f"pinyin {pinyin!r} has several syllables; one character has one syllable"
    try:
        base, marked = split_tone(pinyin)
    except ValueError as e:
        return str(e)
    if re.search(r"[0-9]", pinyin):
        return f"write pinyin with a tone mark ({with_mark(base, marked)}), not a number"
    if marked is None and tone != 5:
        return f"pinyin {pinyin!r} has no tone mark but the tone is {tone}"
    if marked is not None and marked != tone:
        return f"pinyin {pinyin!r} has tone {marked} but the tone is {tone}"
    return None


def fold(s) -> str:
    """Lower case without tone marks or other accents: 'Fēi' -> 'fei'. For matching only."""
    if s is None:
        return ""
    decomposed = unicodedata.normalize("NFD", str(s))
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch)).casefold().strip()


INITIALS = ("zh", "ch", "sh", "b", "p", "m", "f", "d", "t", "n", "l", "g", "k", "h", "j", "q", "x", "r", "z", "c", "s", "y", "w")
APICAL = ("z", "c", "s", "zh", "ch", "sh", "r")
ZERO = ("ø", "0", "null", "none", "")  # how a missing initial or final is often written (Ø-, -Ø, -null)
_Y_W = {
    "yi": "i",
    "yin": "in",
    "ying": "ing",
    "ya": "ia",
    "ye": "ie",
    "yao": "iao",
    "you": "iu",
    "yan": "ian",
    "yang": "iang",
    "yong": "iong",
    "yu": "ü",
    "yue": "üe",
    "yuan": "üan",
    "yun": "ün",
    "wu": "u",
    "wa": "ua",
    "wo": "uo",
    "wai": "uai",
    "wei": "ui",
    "wan": "uan",
    "wen": "un",
    "wang": "uang",
    "weng": "ueng",
}


def split_initial(base: str) -> tuple[str, str]:
    """'zhuang' -> ('zh', 'uang'); 'an' -> ('', 'an'). The base has no tone (see split_tone)."""
    for ini in INITIALS:
        if base.startswith(ini) and len(base) > len(ini):
            return ini, base[len(ini) :]
    return "", base


def palace_candidates(pinyin: str) -> tuple[list[str], list[str]]:
    """Ways a syllable's initial and final may be written in a memory palace, most likely first,
    folded (no marks, lower case, no dashes). 'shì' -> (['sh'], ['ø', ..., 'i']); 'yuè' -> (['y', 'ø', ...], ['ue', 'üe'])."""
    base, _ = split_tone(pinyin)
    ini, fin = split_initial(base)
    inits = [ini] if ini else list(ZERO)
    finals = [fin]
    if ini in APICAL and fin == "i":
        finals = [*ZERO, "i"]  # zhi, chi, shi, ri, zi, ci, si: the "empty" final
    if ini in ("y", "w"):
        inits = [ini, *ZERO]
        std = _Y_W.get(base)
        if std:
            finals = [fin, std]
    if ini in ("j", "q", "x") and fin.startswith("u"):
        finals = [fin, "ü" + fin[1:]]
    return [fold(x) for x in inits], list(dict.fromkeys(fold(x) for x in finals))


# --------------------------------------------------------------------------- words
_SYLLABLE_NUM = re.compile(r"([A-Za-zÜü:]+?)([0-5])")


def word_to_marked(pinyin: str) -> str:
    """Pinyin of a word in tone-mark form. Tone numbers are converted ('ren2 kou3' / 'ren2kou3' -> 'rénkǒu',
    CC-CEDICT's 'Bei3 jing1' -> 'Běijīng'); pinyin that already has marks is kept as typed."""
    s = " ".join((pinyin or "").split())
    if not re.search(r"[0-5]", s):
        return s
    out = []
    for part in s.split(" "):
        pos, built = 0, ""
        for m in _SYLLABLE_NUM.finditer(part):
            if m.start() != pos:
                raise ValueError(f"{pinyin!r} is not pinyin with tone numbers")
            syl = to_marked(m.group(0))
            built += syl[0].upper() + syl[1:] if m.group(1)[0].isupper() else syl
            pos = m.end()
        if pos != len(part):
            raise ValueError(f"{pinyin!r} is not pinyin with tone numbers")
        out.append(built)
    return "".join(out)


def has_tone_marks(pinyin: str) -> bool:
    """True for pinyin letters with at least one tone mark (spaces and apostrophes allowed)."""
    d = _decompose(pinyin or "")
    letters = "".join(ch for ch in d if ch not in TONE_MARKS and ch != "̈")
    return bool(re.fullmatch(r"[A-Za-zü' ]+", letters)) and any(ch in TONE_MARKS for ch in d)
