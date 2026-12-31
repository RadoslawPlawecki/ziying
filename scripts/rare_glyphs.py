"""The small bundled font for rare components (𤴓, 𠂉) that the system's Chinese fonts lack: build it, check the glyphs.

    uv run python scripts/rare_glyphs.py check [--data DIR]    which font draws each glyph in your data
    uv run python scripts/rare_glyphs.py build [--source TTF]  make the font again after a change of COMPONENTS

`check` only reads the database. It lists every glyph of an object, character or word that the system's font lacks: those
the bundled font draws, and those in neither font (exit code 1), which the browser shows in whatever font it finds. To
add one, put it into COMPONENTS, run `build` and then `npm run build`.

`build` takes the release of Plangothic named below (downloaded once to a temporary folder, or --source), checks its
SHA-256 and writes the subset, its licence, its source and its @font-face rule. The licence reserves the name
Plangothic, so the subset has a name of its own.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import sqlite3
import sys
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FONTS = ROOT / "frontend" / "src" / "assets" / "fonts"
FOLDER = FONTS / "ziying-components"
CSS = FONTS / "components.css"
LICENCE_PAGE = ROOT / "src" / "ziying" / "licenses" / "font-ziying-components-ofl.txt"

COMPONENTS = "𠂆𠂇𠂉𠂊𠃊𠃋𠃌𠃍𠃑𠄌𠆢𠔉𠔿𠕁𠦝𠫓𡗗𡭔𡭕𡿨𣎳𣥂𤣩𤴓𥃭𥫗𦍌𦣝𦣞𦥑𧘇𧾷𨸏𩙿𩰊𩰋𫝀𫠠"
NAME = "Ziying Components"
PROJECT = "https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project"
RELEASE = "V2.9.5795"
FILE = "PlangothicP1-Regular.ttf"
SHA256 = "550b5d0775b15405946b18f4843df439a51e69508d7e6778d94c1f7a53dc5ad6"

# the first of --font-hanzi (theme/fonts.ts) that is installed: (file, number of the face in a collection)
SYSTEM_FONTS = [
    ("PingFang SC", "/System/Library/Fonts/PingFang.ttc", 0),
    ("Microsoft YaHei", "C:/Windows/Fonts/msyhbd.ttc", 0),
    ("Microsoft YaHei", "C:/Windows/Fonts/msyh.ttc", 0),
    ("Noto Sans CJK SC", "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc", 2),
    ("Noto Sans CJK SC", "/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc", 2),
]


def covered(path: Path, number: int = -1) -> set[int]:
    from fontTools.ttLib import TTFont

    with TTFont(path, fontNumber=number, lazy=True) as font:
        return set(font.getBestCmap())


def system_font() -> tuple[str, set[int]] | None:
    return next(((name, covered(Path(f), n)) for name, f, n in SYSTEM_FONTS if Path(f).exists()), None)


# ------------------------------------------------------------------ check
def glyphs(database: Path) -> dict[str, list[str]]:
    """Every glyph in the data and where it is used: {"𤴓": ["object Small Lantern"]}."""
    conn = sqlite3.connect(f"{database.resolve().as_uri()}?mode=ro", uri=True)
    try:
        rows = [("object", g, name) for g, name in conn.execute("SELECT glyph, meaning FROM object")]
        rows += [("character", h, name) for h, name in conn.execute("SELECT hanzi, keyword FROM character")]
        rows += [("word", t, t) for (t,) in conn.execute("SELECT text FROM word")]
    finally:
        conn.close()
    out: dict[str, list[str]] = {}
    for kind, text, name in rows:
        for ch in text or "":
            if not ch.isspace() and f"{kind} {name}" not in out.setdefault(ch, []):
                out[ch].append(f"{kind} {name}")
    return out


def sort_glyphs(used: dict[str, list[str]], system: set[int], bundled: set[int]) -> tuple[list[str], list[str]]:
    """The glyphs the system font lacks: (drawn by the bundled font, in neither)."""
    lacking = sorted(g for g in used if ord(g) not in system)
    return [g for g in lacking if ord(g) in bundled], [g for g in lacking if ord(g) not in bundled]


def check(data: str | None) -> int:
    folder = Path(data or os.environ.get("ZIYING_HOME") or Path.home() / "Ziying").expanduser()
    database = folder / "ziying.db"
    if not database.exists():
        print(f"There is no database in {folder}.")
        return 2
    system = system_font()
    if system is None:
        print("None of the Chinese system fonts the app asks for was found, so there is nothing to compare with.")
        return 2
    used = glyphs(database)
    ours, neither = sort_glyphs(used, system[1], covered(next(FOLDER.glob("*.woff2"))))
    line = lambda g: f"  {g}  U+{ord(g):04X}  {', '.join(used[g])}"  # noqa: E731
    print(f"{len(used)} glyphs: {len(used) - len(ours) - len(neither)} in {system[0]}, {len(ours)} in {NAME}, {len(neither)} in neither.")
    if ours:
        print(f"\nDrawn by {NAME}:", *map(line, ours), sep="\n")
    if neither:
        print("\nIn neither font (add them to COMPONENTS in this script, then run build):", *map(line, neither), sep="\n")
    return 1 if neither else 0


# ------------------------------------------------------------------ build
def source(path: str | None) -> bytes:
    if path:
        data = Path(path).read_bytes()
    else:
        cached = Path(tempfile.gettempdir()) / f"{RELEASE}-{FILE}"
        if not cached.exists():
            url = f"{PROJECT}/releases/download/{RELEASE}/{FILE}"
            print(f"Downloading {url}")
            with urllib.request.urlopen(url, timeout=120) as r:  # a fixed https address
                cached.write_bytes(r.read())
        data = cached.read_bytes()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise SystemExit(f"This is not {FILE} of {RELEASE}: its SHA-256 differs from the one in this script.")
    return data


def build(path: str | None) -> int:
    import io

    from fontTools import subset
    from fontTools.ttLib import TTFont

    font = TTFont(io.BytesIO(source(path)))
    points = sorted(map(ord, set(COMPONENTS)))
    missing = [chr(c) for c in points if c not in font.getBestCmap()]
    if missing:
        raise SystemExit(f"Plangothic does not have {' '.join(missing)}: find another source or leave them out.")
    copyright_ = font["name"].getDebugName(0)
    licence = FOLDER / "LICENSE.txt"
    body = licence.read_text(encoding="utf-8")
    if copyright_ not in body:
        raise SystemExit(f"{licence} does not carry the font's copyright notice: {copyright_}")

    options = subset.Options(layout_features=[], hinting=False, drop_tables=["FFTM", "GlyphOrder", "DSIG", "GDEF", "gasp"], recalc_timestamp=False)
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=points)
    cutter.subset(font)
    names = font["name"]
    names.names = []
    for number, text in {
        0: copyright_,
        1: NAME,
        2: "Regular",
        3: f"{NAME}: {len(points)} glyphs of {RELEASE}",
        4: NAME,
        6: NAME.replace(" ", ""),
        10: f"A subset of the rare components in {PROJECT}, release {RELEASE}, renamed.",
        11: PROJECT,
        13: "This Font Software is licensed under the SIL Open Font License, Version 1.1.",
        14: "https://openfontlicense.org",
    }.items():
        names.setName(text, number, 3, 1, 0x409)
    font.flavor = "woff2"
    for old in FOLDER.glob("*.woff2"):
        old.unlink()
    target = FOLDER / "ziying-components-400-normal.woff2"
    font.save(target)

    (FOLDER / "SOURCE.txt").write_text(
        f"{NAME}: {len(points)} rare components that Chinese system fonts often lack.\n\n"
        f"A subset, renamed, of {FILE}, release {RELEASE}:\n{PROJECT}\n\n"
        f"Made by scripts/rare_glyphs.py. Licence: SIL Open Font License 1.1 (LICENSE.txt).\n\n{' '.join(map(chr, points))}\n",
        encoding="utf-8",
        newline="\n",
    )
    LICENCE_PAGE.write_text(body, encoding="utf-8", newline="\n")
    CSS.write_text(
        "/* Generated by scripts/rare_glyphs.py: do not edit. Rare components only; the browser makes the bold. */\n"
        f"@font-face {{ font-family: '{NAME}'; font-style: normal; font-weight: 400; font-display: swap;\n"
        f"  src: url('./{FOLDER.name}/{target.name}') format('woff2'); unicode-range: {', '.join(f'U+{c:X}' for c in points)}; }}\n",
        encoding="utf-8",
        newline="\n",
    )
    print(f"{target.relative_to(ROOT)}: {len(points)} glyphs, {target.stat().st_size:,} bytes")
    return 0


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = p.add_subparsers(dest="command", required=True)
    c = sub.add_parser("check", help="list the glyphs in the data that the system's font lacks")
    c.add_argument("--data", help="data folder (default: ~/Ziying, or $ZIYING_HOME)")
    b = sub.add_parser("build", help="make the bundled font again")
    b.add_argument("--source", help=f"{FILE} of release {RELEASE}, instead of downloading it")
    args = p.parse_args(argv)
    return check(args.data) if args.command == "check" else build(args.source)


if __name__ == "__main__":
    raise SystemExit(main())
