"""The bundled fonts: every subset contains every pinyin letter (read from the font files), each family has its
licence next to it, and no CJK font is bundled (Chinese characters use the system's fonts), except the small subset for
rare components missing from system fonts (scripts/rare_glyphs.py)."""

import importlib.util
import re
import sqlite3
from pathlib import Path

import pytest

fontTools = pytest.importorskip("fontTools.ttLib")

ROOT = Path(__file__).resolve().parents[1]
FONTS = ROOT / "frontend" / "src" / "assets" / "fonts"
PINYIN = "āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü"
FAMILIES = {  # folder -> weights, as in frontend/src/theme/fonts.ts
    "source-sans-3": (400, 500, 700),
    "inter": (400, 500, 700),
    "ibm-plex-sans": (400, 500, 700),
    "literata": (400, 500),
    "source-serif-4": (400, 500),
    "barlow-condensed": (600,),
}
# the display font of the Xuan theme: page titles and big numbers only. It lacks ǐ ǒ ǖ…, so it is never a UI or
# scene font (which show pinyin); the registry lists it apart, in DISPLAY_FONTS
DISPLAY_ONLY = {"barlow-condensed"}
COMPONENTS = "ziying-components"


def script():
    spec = importlib.util.spec_from_file_location("rare_glyphs", ROOT / "scripts" / "rare_glyphs.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def cmap(path: Path) -> set[int]:
    return set(fontTools.TTFont(path).getBestCmap())


def test_the_registry_lists_these_families():
    ts = (ROOT / "frontend" / "src" / "theme" / "fonts.ts").read_text(encoding="utf-8")
    listed = dict(re.findall(r"dir: '([\w-]+)', weights: \[([\d, ]+)\]", ts))
    display = ts[ts.index("export const DISPLAY_FONTS") : ts.index("export const DISPLAY_FONT_OF_THEME")]
    assert set(re.findall(r"dir: '([\w-]+)'", display)) == DISPLAY_ONLY
    assert {k: tuple(int(w) for w in v.split(",")) for k, v in listed.items()} == FAMILIES
    assert {p.name for p in FONTS.iterdir() if p.is_dir()} == {*FAMILIES, COMPONENTS}


@pytest.mark.parametrize("family", sorted(set(FAMILIES) - DISPLAY_ONLY))
def test_every_weight_has_every_pinyin_letter(family):
    for weight in FAMILIES[family]:
        files = sorted((FONTS / family).glob(f"{family}-latin*-{weight}-normal.woff2"))
        assert [f.name.split(f"{family}-")[1] for f in files] == [f"latin-{weight}-normal.woff2", f"latin-ext-{weight}-normal.woff2"]
        have = set().union(*(cmap(f) for f in files))
        missing = [c for c in PINYIN if ord(c) not in have]
        assert not missing, f"{family} {weight} lacks {' '.join(missing)}"


@pytest.mark.parametrize("family", [*FAMILIES, COMPONENTS])
def test_licence_next_to_the_files(family):
    text = (FONTS / family / "LICENSE.txt").read_text(encoding="utf-8")
    assert "SIL OPEN FONT LICENSE Version 1.1" in text.upper().replace("\n", " ") or "SIL Open Font License, Version 1.1" in text


def test_no_cjk_font_but_the_components():
    """Chinese characters always use the system's CJK stack: only the subset of rare components covers ideographs."""
    from test_names import FONT_FILES, repo_files

    for f in repo_files(include_build=True):
        if f.suffix.lower() in FONT_FILES:
            if f.stem.startswith(COMPONENTS):
                continue  # the next test
            cjk = [c for c in cmap(f) if 0x3400 <= c <= 0x9FFF or c >= 0x20000]
            assert not cjk, f"{f.relative_to(ROOT)} contains {len(cjk)} CJK characters"


def test_the_components_font_holds_its_list_and_is_used_for_nothing_else():
    rare = script()
    listed = set(map(ord, rare.COMPONENTS))
    [file] = (FONTS / COMPONENTS).glob("*.woff2")
    assert cmap(file) == listed and len(listed) == len(rare.COMPONENTS)
    assert file.stat().st_size < 20_000
    css = (FONTS / "components.css").read_text(encoding="utf-8")
    assert css.count("@font-face") == 1 and {int(c, 16) for c in re.findall(r"U\+([0-9A-F]+)", css)} == listed
    # after the system's fonts: they draw what they have
    stack = re.search(r'HANZI_STACK = "([^"]+)"', (ROOT / "frontend/src/theme/fonts.ts").read_text(encoding="utf-8"))[1]
    assert stack.split(", ")[-2:] == [f"'{rare.NAME}'", "sans-serif"]


def test_the_components_font_keeps_its_licence_and_not_the_reserved_name():
    rare = script()
    [file] = (FONTS / COMPONENTS).glob("*.woff2")
    names = fontTools.TTFont(file)["name"]
    assert names.getDebugName(1) == names.getDebugName(4) == rare.NAME
    assert not any("plangothic" in names.getDebugName(i).lower() for i in (1, 3, 4, 6))
    licence = (FONTS / COMPONENTS / "LICENSE.txt").read_text(encoding="utf-8")
    assert names.getDebugName(0) in licence and licence == rare.LICENCE_PAGE.read_text(encoding="utf-8")
    assert rare.PROJECT in (FONTS / COMPONENTS / "SOURCE.txt").read_text(encoding="utf-8")


def test_the_check_names_every_glyph_in_neither_font(tmp_path, monkeypatch, capsys):
    rare = script()
    with sqlite3.connect(tmp_path / "ziying.db") as c:
        c.executescript("CREATE TABLE object (glyph, meaning); CREATE TABLE character (hanzi, keyword); CREATE TABLE word (text)")
        c.executemany("INSERT INTO object VALUES (?, ?)", [("日", "Sun"), ("𤴓", "Small Lantern"), ("𪚥", "Four Dragons")])
        c.execute("INSERT INTO character VALUES ('日', 'day')")
        c.execute("INSERT INTO word VALUES ('日日')")
    c.close()
    assert rare.glyphs(tmp_path / "ziying.db")["日"] == ["object Sun", "character day", "word 日日"]
    monkeypatch.setattr(rare, "system_font", lambda: ("Test Sans", {ord("日")}))
    assert rare.main(["check", "--data", str(tmp_path)]) == 1
    out = capsys.readouterr().out
    assert "3 glyphs: 1 in Test Sans, 1 in Ziying Components, 1 in neither." in out
    assert "U+2A6A5  object Four Dragons" in out.split("In neither font")[1] and "Lantern" not in out.split("In neither font")[1]
    with sqlite3.connect(tmp_path / "ziying.db") as c:
        c.execute("DELETE FROM object WHERE glyph = '𪚥'")
    c.close()
    assert rare.main(["check", "--data", str(tmp_path)]) == 0
    assert rare.main(["check", "--data", str(tmp_path / "none")]) == 2
