"""CLAUDE.md and .claude/rules/*.md stay true: the paths they name exist, they stay short, and each rule file
says which files it is for."""

import re
from pathlib import Path

import pytest
from test_names import repo_files

ROOT = Path(__file__).resolve().parents[1]
RULES = sorted((ROOT / ".claude" / "rules").glob("*.md"))
DOCS = [ROOT / "CLAUDE.md", *RULES]
MAX_LINES = 150
SUFFIXES = {".py", ".ts", ".tsx", ".mjs", ".js", ".css", ".html", ".json", ".md", ".toml", ".lock", ".txt", ".bat", ".sh"}


def paths_in(text: str) -> list[str]:
    """Every word in backticks (commands included) that looks like a file or folder of the repository: it has a
    slash or a known ending. Not addresses (/api), home or installed files, options or placeholders."""
    body = re.sub(r"\A---\n.*?\n---\n", "", text, flags=re.S)
    out = []
    for code in re.findall(r"`([^`]+)`", body):
        for word in code.split():
            if not re.fullmatch(r"[\w.*-][\w./*-]*", word) or "node_modules" in word:
                continue
            if "/" in word or Path(word).suffix in SUFFIXES:
                out.append(word)
    return out


def exists(path: str, names: set[str]) -> bool:
    if "/" not in path:
        return path in names  # a bare file name: somewhere in the repository
    # relative to the root or, in commands run there, to frontend/
    return any(any(base.glob(path)) if "*" in path else (base / path).exists() for base in (ROOT, ROOT / "frontend"))


def globs(text: str) -> list[str]:
    """The `paths` list of the frontmatter ([] when it is missing or malformed)."""
    m = re.match(r'---\npaths:\n((?:  - "[^"\n]+"\n)+)---\n', text)
    return re.findall(r'"([^"]+)"', m.group(1)) if m else []


def test_the_files_are_there():
    assert (ROOT / "CLAUDE.md").is_file()
    assert {"backend.md", "frontend-design.md"} <= {p.name for p in RULES}


@pytest.mark.parametrize("doc", DOCS, ids=lambda p: p.name)
def test_every_path_exists(doc):
    names = {p.name for p in repo_files()}
    found = paths_in(doc.read_text(encoding="utf-8"))
    assert found, "no paths recognised"
    assert [p for p in found if not exists(p, names)] == []


@pytest.mark.parametrize("doc", DOCS, ids=lambda p: p.name)
def test_at_most_150_lines(doc):
    assert len(doc.read_text(encoding="utf-8").splitlines()) <= MAX_LINES


@pytest.mark.parametrize("rule", RULES, ids=lambda p: p.name)
def test_rule_files_say_which_files_they_are_for(rule):
    patterns = globs(rule.read_text(encoding="utf-8"))
    assert patterns, "needs frontmatter with a `paths` list"
    for g in patterns:
        files = ROOT.glob(f"{g}/*" if g.endswith("**") else g)
        assert any(p.is_file() for p in files), f"{g} matches no file"


def test_the_check_notices_a_wrong_path():
    found = paths_in("`src/ziying/api.py` `src/ziying/gone.py` `gone.ts` `/api/x` `--port` `npm test -- src/gone.test.ts`")
    names = {p.name for p in repo_files()}
    assert [p for p in found if not exists(p, names)] == ["src/ziying/gone.py", "gone.ts", "src/gone.test.ts"]
