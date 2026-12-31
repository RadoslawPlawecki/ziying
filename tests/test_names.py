"""Ziying is an independent app: no names of courses, methods, other apps or their authors anywhere in the repository, and no
stroke data or recordings committed. Font files are allowed only in frontend/src/assets/fonts/ (and in the
build output made from it), each family with its licence next to it; no CJK font anywhere (test_fonts.py).

The scan covers every file of the repository except .git, node_modules, build output and the
folders .gitignore keeps out (virtual environment, caches, user data, feedback notes). The names searched for are
assembled from pieces so that this file does not contain them either. A source we credit may be named where we credit it
(CREDITED). scripts/guard.py asks course_names() too, about every commit and its message.
"""

import functools
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIP_DIRS = {".git", "node_modules", ".venv", ".pytest_cache", "__pycache__", "dist", "build", "data", ".ruff_cache"}
LOCAL_NOTES = (ROOT / "FEEDBACK.md", ROOT / "feedback")  # by full path: .claude/skills/feedback is scanned
BUILD_OUTPUT = ROOT / "src" / "ziying" / "static"
FONTS_DIR = ROOT / "frontend" / "src" / "assets" / "fonts"

PATTERNS = [
    re.compile("Mandarin" + r"\s*" + "Blueprint", re.I),
    re.compile("Hanzi" + r"\s*" + "Movie" + r"\s*" + "Method", re.I),
    re.compile("mb" + "review", re.I),
    re.compile(r"\b" + "M" + "B" + r"\b"),
    re.compile("Tra" + "verse"),
    # methods, books and their authors
    re.compile("Hei" + "sig", re.I),
    re.compile("Remember" + r"ing\s+(the\s+)?((Simplified|Traditional)\s+)?(Han" + "zi|Kan" + "ji)", re.I),
    re.compile("Magnetic" + r"\s*" + "Memory" + r"\s*" + "Method", re.I),
    re.compile("Matt" + "hews"),
    re.compile("Pims" + "leur", re.I),
    # courses and apps
    *(
        re.compile(r"\b" + a + r"['’]?s?[\s-]*" + b + r"\b", re.I)
        for a, b in (
            ("Hack", "Chinese"),
            ("Du", "Chinese"),
            ("Hello", "Chinese"),
            ("Dong", "Chinese"),
            ("Domino", "Chinese"),
            ("Immersive", "Chinese"),
            ("Yoyo", "Chinese"),
            ("Ninch", "anese"),
            ("Chinese", "Pod"),
            ("Chinese", "Skill"),
            ("Chin", "easy"),
            ("Outlier", "Linguistics"),
            ("Hanzi", "Hero"),
            ("Hanzi", "Craft"),
            ("Wani", "Kani"),
            ("Chairman", "Bao"),
            ("Rosetta", "Stone"),
            ("Lingo", "Deer"),
            ("Skrit", "ter"),
            ("Duo", "lingo"),
            ("Mem", "rise"),
            ("Tofu", "Learn"),
        )
    ),
    re.compile(r"\b" + "Ple" + "co" + r"\b"),
    re.compile(r"\b" + "An" + "ki" + r"\b"),
]
# a source, and the only files that may name it (the build output holds the page's text)
CREDITED = {
    re.compile("Mari" + r"lyn\s*" + "Method|" + "Goro" + "dish", re.I): ("README.md", "THIRD_PARTY_NOTICES.md", "frontend/src/pages/Licences.tsx"),
}
FONT_FILES = {".ttf", ".otf", ".woff", ".woff2"}
FORBIDDEN_FILES = {".mp3"}


def course_names(name: str, text: str):
    """The names found in a file, or in a commit message (no file, so nothing is credited there)."""
    for pattern in PATTERNS:
        yield from pattern.finditer(text)
    for pattern, files in CREDITED.items():
        if name not in files:
            yield from pattern.finditer(text)


@functools.cache
def every_file() -> tuple[Path, ...]:
    out = []
    for folder, dirs, files in os.walk(ROOT):
        here = Path(folder)
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and here / d not in LOCAL_NOTES and not (here == ROOT and d.endswith(".egg-info"))]
        out += [here / f for f in files if f not in SKIP_DIRS and here / f not in LOCAL_NOTES]
    return tuple(out)


def repo_files(include_build: bool = False):
    return [p for p in every_file() if include_build or BUILD_OUTPUT not in p.parents]


def test_no_old_names_anywhere():
    hits = []
    for f in repo_files():
        try:
            text = f.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue  # binary files
        for m in course_names(f.relative_to(ROOT).as_posix(), text):
            line = text.count("\n", 0, m.start()) + 1
            hits.append(f"{f.relative_to(ROOT)}:{line}: {m.group(0)!r}")
    assert not hits, "old names found:\n" + "\n".join(hits)


def test_no_old_names_in_file_names():
    hits = [str(f.relative_to(ROOT)) for f in repo_files(include_build=True) if any(course_names("", f.name))]
    assert not hits


def test_no_recordings_or_stroke_data_committed_and_fonts_only_in_their_folder():
    found = [str(f.relative_to(ROOT)) for f in repo_files(include_build=True) if f.suffix.lower() in FORBIDDEN_FILES]
    assert not found, found
    fonts = [f for f in repo_files(include_build=True) if f.suffix.lower() in FONT_FILES]
    allowed = (FONTS_DIR, BUILD_OUTPUT)
    outside = [str(f.relative_to(ROOT)) for f in fonts if not any(d in f.parents for d in allowed)]
    assert not outside, f"font files outside frontend/src/assets/fonts: {outside}"
    # each family folder holds its licence next to its files
    unlicensed = [str(f.relative_to(ROOT)) for f in fonts if FONTS_DIR in f.parents and not (f.parent / "LICENSE.txt").exists()]
    assert not unlicensed, unlicensed
    assert fonts, "the bundled fonts are missing"
    # stroke data: one JSON file per character (e.g. 坐.json)
    stroke_json = [str(f.relative_to(ROOT)) for f in repo_files(include_build=True) if f.suffix == ".json" and len(f.stem) == 1 and ord(f.stem) > 0x2E80]
    assert not stroke_json, stroke_json


def test_a_credited_source_is_named_only_where_it_is_credited():
    name = "the Mari" + "lyn Method"
    assert not any(course_names("README.md", name))
    assert any(course_names("frontend/src/App.tsx", name)) and any(course_names("", name))
    for words in ("Hack " + "Chinese", "hack" + "chinese", "Skrit" + "ter", "The Chair" + "man's Bao", "Remember" + "ing the Han" + "zi"):
        assert any(course_names("README.md", words)), "not found in a text"
    for ordinary in ("learn Chinese", "the Chinese word", "an ankle", "remembering a character"):
        assert not any(course_names("", ordinary)), ordinary


def test_the_scan_covers_the_code():
    scanned = {f.relative_to(ROOT).as_posix() for f in repo_files()}
    assert {
        "src/ziying/api.py",
        "README.md",
        "frontend/src/App.tsx",
        "examples/example-content.json",
        "LICENSE.md",
        "tests/test_app.py",
        "pyproject.toml",
    } <= scanned
