"""Everything of others that the app ships is credited: in THIRD_PARTY_NOTICES.md, in the licence texts the app shows, and
in the data file made from the dictionary."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NOTICES = (ROOT / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
LICENCES = ROOT / "src" / "ziying" / "licenses"


def one_line(text: str) -> str:
    return " ".join(text.split())


def test_the_notices_hold_the_hsk_lists_licence_and_their_original_source():
    mit = (LICENCES / "hsk-lists-mit.txt").read_text(encoding="utf-8")
    assert "Copyright (c) 2026 Alvaro Serrano" in NOTICES
    assert one_line(mit[mit.index("MIT License") :]) in one_line(NOTICES)
    assert "Center for Language Education and Cooperation" in one_line(NOTICES) and "November 2025" in NOTICES
    for name, count in (("characters.tsv", "3,088"), ("words.tsv", "10,896")):
        lines = (ROOT / "src/ziying/hsk2025" / name).read_text(encoding="utf-8").splitlines()
        assert len([x for x in lines if x and not x.startswith("#")]) - 1 == int(count.replace(",", ""))
        assert f"{name}` ({count}" in NOTICES


def test_the_dictionary_data_we_ship_says_it_is_changed_and_under_its_own_licence():
    names = ("main_readings.tsv", "other_readings.tsv", "word_pinyin.tsv")
    texts = [(ROOT / "src/ziying" / n).read_text(encoding="utf-8") for n in names]
    heads = ["".join(x for x in t.splitlines(True) if x.startswith("#")) for t in texts]
    page = (LICENCES / "cc-cedict-attribution.txt").read_text(encoding="utf-8")
    for text in (*heads, page, NOTICES):
        assert "CC BY-SA 4.0" in text and "CC-CEDICT" in text and "change" in text.lower()
        assert "creativecommons.org/licenses/by-sa/4.0" in text
        assert "creativecommons.org" in text and all(n in text for n in names if text in (page, NOTICES))
    rows, others, words = ([x.split("\t") for x in t.splitlines() if x and not x.startswith("#")][1:] for t in texts)
    assert (
        f"({len(others)} other readings of characters, a meaning for each)" in NOTICES
        and f"(the pinyin of {len(words)} words, and a meaning for {sum(bool(r[3]) for r in words)} of them)" in one_line(NOTICES)
    )
    assert f"({len(rows)} characters: a reading for each, a meaning for {sum(bool(r[2]) for r in rows)} of them)" in NOTICES


# data files of our own in src/ziying, by their path there: none yet. A file with anything of others goes into the notices instead
OUR_OWN: set[str] = {"static/libraries.json"}
NOT_DATA = {".py", ".js", ".css", ".html", ".woff2", ".pyc"}  # the libraries and the fonts in them have tests of their own
ALLOWED = {"MIT", "BSD-2-Clause", "BSD-3-Clause", "0BSD", "ISC", "Apache-2.0", "OFL-1.1"}  # ask before adding another


def data_files() -> set[str]:
    root = ROOT / "src/ziying"
    return {
        p.relative_to(root).as_posix()
        for p in root.rglob("*")
        if p.is_file() and p.suffix not in NOT_DATA and "__pycache__" not in p.parts and LICENCES not in p.parents
    }


def test_every_data_file_we_ship_has_an_entry_or_is_our_own():
    credited = set(re.findall(r"`src/ziying/([^`]+)`", NOTICES)) - OUR_OWN
    found = data_files()
    assert found - credited - OUR_OWN == set(), "say in THIRD_PARTY_NOTICES.md where it comes from, or add it to OUR_OWN"
    assert {c for c in credited if not c.endswith("/")} - found == set(), "in the notices, but gone"
    assert OUR_OWN <= found


def libraries() -> dict[str, dict]:
    """What the last build put into the app (frontend/vite-libraries-plugin.ts)."""
    return {x["name"]: x for x in json.loads((ROOT / "src/ziying/static/libraries.json").read_text(encoding="utf-8"))}


def test_every_library_and_font_package_has_an_allowed_licence():
    wrong = {n: x["licence"] or "none" for n, x in libraries().items() if x["licence"] not in ALLOWED}
    assert not wrong, f"ask before one of these ships: {wrong}"
    for folder in (p for p in (ROOT / "frontend/src/assets/fonts").iterdir() if p.is_dir()):
        assert "SIL OPEN FONT LICENSE Version 1.1" in (folder / "LICENSE.txt").read_text(encoding="utf-8"), folder.name


def test_the_notices_list_exactly_the_libraries_and_fonts_that_ship():
    table = NOTICES[NOTICES.index("## Libraries built into the app") :]
    listed = dict(re.findall(r"`([@\w/.-]+)` (\d[\w.-]*)", table))
    assert listed == {n: x["version"] for n, x in libraries().items()}
    # and the build is made with the versions of the lock file
    lock = json.loads((ROOT / "frontend/package-lock.json").read_text(encoding="utf-8"))["packages"]
    for name, version in listed.items():
        assert lock[f"node_modules/{name}"]["version"] == version, name

    fonts = NOTICES[NOTICES.index("## Fonts") : NOTICES.index("## Icons")]
    rows = {x.split("|")[1].strip().lower().replace(" ", "-"): x for x in fonts.splitlines() if x.startswith("| ") and not x.startswith("| Font |")}
    assert set(rows) == {p.name for p in (ROOT / "frontend/src/assets/fonts").iterdir() if p.is_dir()}
    for folder, row in rows.items():
        version = lock.get(f"node_modules/@fontsource/{folder}", {}).get("version")
        assert version is None or f"Fontsource {version}" in row


def test_the_background_and_the_note_are_in_the_readme_and_in_the_app():
    page = one_line((ROOT / "frontend/src/pages/Licences.tsx").read_text(encoding="utf-8"))
    readme = one_line((ROOT / "README.md").read_text(encoding="utf-8"))
    for text in (page, readme):
        assert "https://countryoftheblind.blogspot.com/2012/01/mnemonics-for-pronouncing-chinese.html" in text
        assert (
            "Ziying is not affiliated with or endorsed by any course or author of a method, or by the organisers of the HSK exam. "
            "HSK levels are only used to describe the words and characters."
        ) in text
        assert "Ziying contains none of his text or examples." in text


def test_the_two_source_fonts_name_adobe_and_the_reserved_font_name():
    """Word for word the first line of Adobe's own LICENSE.md, beside the fonts and in the app."""
    for font, years in (("source-sans-3", "2010-2022"), ("source-serif-4", "2014-2021")):
        line = (
            f"Copyright {years} Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'. All Rights Reserved. "
            "Source is a trademark of Adobe in the United States and/or other countries."
        )
        for path in (ROOT / "frontend/src/assets/fonts" / font / "LICENSE.txt", LICENCES / f"font-{font}-ofl.txt"):
            assert path.read_text(encoding="utf-8").splitlines()[0] == line


def test_every_licence_text_has_a_title_on_the_licences_page_and_the_readme_links_the_notices():
    page = (ROOT / "frontend/src/pages/Licences.tsx").read_text(encoding="utf-8")
    titled = set(re.findall(r"\['([\w-]+)', '", page))
    assert {p.stem for p in LICENCES.glob("*.txt") if not p.stem.startswith("font-")} == titled
    assert "(THIRD_PARTY_NOTICES.md)" in (ROOT / "README.md").read_text(encoding="utf-8")
