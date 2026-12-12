"""The bundled fonts: every subset contains every pinyin letter (read from the font files), each family has its
licence next to it, and no CJK font is bundled anywhere (Chinese characters use the system's fonts)."""

import re
from pathlib import Path

import pytest

fontTools = pytest.importorskip("fontTools.ttLib")

ROOT = Path(__file__).resolve().parents[1]
FONTS = ROOT / "frontend" / "src" / "assets" / "fonts"
PINYIN = "āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü"
FAMILIES = {  # folder -> weights, as in frontend/src/theme/fonts.ts
    "source-sans-3": (400, 500, 700), "inter": (400, 500, 700), "ibm-plex-sans": (400, 500, 700),
    "literata": (400, 500), "source-serif-4": (400, 500), "barlow-condensed": (600,),
}
# the display font of the Xuan theme: page titles and big numbers only. It lacks ǐ ǒ ǖ…, so it is never a UI or
# scene font (which show pinyin); the registry lists it apart, in DISPLAY_FONTS
DISPLAY_ONLY = {"barlow-condensed"}


def cmap(path: Path) -> set[int]:
    return set(fontTools.TTFont(path).getBestCmap())


def test_the_registry_lists_these_families():
    ts = (ROOT / "frontend" / "src" / "theme" / "fonts.ts").read_text(encoding="utf-8")
    listed = dict(re.findall(r"dir: '([\w-]+)', weights: \[([\d, ]+)\]", ts))
    display = ts[ts.index("export const DISPLAY_FONTS"):ts.index("export const DISPLAY_FONT_OF_THEME")]
    assert set(re.findall(r"dir: '([\w-]+)'", display)) == DISPLAY_ONLY
    assert {k: tuple(int(w) for w in v.split(",")) for k, v in listed.items()} == FAMILIES
    assert {p.name for p in FONTS.iterdir() if p.is_dir()} == set(FAMILIES)


@pytest.mark.parametrize("family", sorted(set(FAMILIES) - DISPLAY_ONLY))
def test_every_weight_has_every_pinyin_letter(family):
    for weight in FAMILIES[family]:
        files = sorted((FONTS / family).glob(f"{family}-latin*-{weight}-normal.woff2"))
        assert [f.name.split(f"{family}-")[1] for f in files] == [f"latin-{weight}-normal.woff2", f"latin-ext-{weight}-normal.woff2"]
        have = set().union(*(cmap(f) for f in files))
        missing = [c for c in PINYIN if ord(c) not in have]
        assert not missing, f"{family} {weight} lacks {' '.join(missing)}"


@pytest.mark.parametrize("family", FAMILIES)
def test_licence_next_to_the_files(family):
    text = (FONTS / family / "LICENSE.txt").read_text(encoding="utf-8")
    assert "SIL OPEN FONT LICENSE Version 1.1" in text.upper().replace("\n", " ") or "SIL Open Font License, Version 1.1" in text


def test_no_cjk_font_anywhere():
    """Chinese characters always use the system's CJK stack: no font file may cover CJK ideographs."""
    from test_names import FONT_FILES, repo_files

    for f in repo_files(include_build=True):
        if f.suffix.lower() in FONT_FILES:
            cjk = [c for c in cmap(f) if 0x4E00 <= c <= 0x9FFF]
            assert not cjk, f"{f.relative_to(ROOT)} contains {len(cjk)} CJK characters"
