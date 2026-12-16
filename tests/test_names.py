"""Ziying is an independent app: no course or product names anywhere in the repository, and no
stroke data or recordings committed. Font files are allowed only in frontend/src/assets/fonts/ (and in the
build output made from it), each family with its licence next to it; no CJK font anywhere (test_fonts.py).

The scan covers every file of the repository except .git, node_modules, build output and the
folders .gitignore keeps out (virtual environment, caches, user data, feedback notes). The names searched for are
assembled from pieces so that this file does not contain them either.
"""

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
]
FONT_FILES = {".ttf", ".otf", ".woff", ".woff2"}
FORBIDDEN_FILES = {".mp3"}


def repo_files(include_build: bool = False):
    for p in ROOT.rglob("*"):
        rel = p.relative_to(ROOT)
        if any(part in SKIP_DIRS for part in rel.parts) or rel.parts[0].endswith(".egg-info"):
            continue
        if any(p == n or n in p.parents for n in LOCAL_NOTES):
            continue
        if not include_build and (p == BUILD_OUTPUT or BUILD_OUTPUT in p.parents):
            continue
        if p.is_file():
            yield p


def test_no_old_names_anywhere():
    hits = []
    for f in repo_files():
        try:
            text = f.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue  # binary files
        for pat in PATTERNS:
            for m in pat.finditer(text):
                line = text.count("\n", 0, m.start()) + 1
                hits.append(f"{f.relative_to(ROOT)}:{line}: {m.group(0)!r}")
    assert not hits, "old names found:\n" + "\n".join(hits)


def test_no_old_names_in_file_names():
    hits = [str(f.relative_to(ROOT)) for f in repo_files(include_build=True) if any(p.search(f.name) for p in PATTERNS)]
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
    stroke_json = [str(f.relative_to(ROOT)) for f in repo_files(include_build=True)
                   if f.suffix == ".json" and len(f.stem) == 1 and ord(f.stem) > 0x2E80]
    assert not stroke_json, stroke_json


def test_the_scan_covers_the_code():
    scanned = {f.relative_to(ROOT).as_posix() for f in repo_files()}
    assert {"src/ziying/api.py", "README.md", "frontend/src/App.tsx", "examples/example-content.json", "LICENSE.md",
            "tests/test_app.py", "pyproject.toml"} <= scanned
