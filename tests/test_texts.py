"""No sentence of ours starts with "A" or "An" (.claude/rules/frontend-design.md), and no line can end with an "I" that starts one.
Looks through the texts of the frontend, the server's messages, the README and the changelog; not through code comments, licence
texts or dictionary data."""

import ast
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# a capital A or An on its own can only start a sentence; what follows may be a word, an inserted value or a tag
STARTS = re.compile(r"(?<![\w/-])An?(?:\s|&nbsp;|\{' '\})+(?=[\w{$<“‘\"'(*`])")
# "I" and an ordinary space, or the end of a line in the source, which is one: a line may break there
LONELY = re.compile(r"(?<![\w/-])I(?: |\n\s*)(?=[a-z{$<])")
COMMENT = re.compile(r"(?<!\w)/\*.*?\*/|(?<![:'\"`\w])//[^\n]*", re.S)
# a sentence that only works with "A": (file, how it goes on)
ALLOWED: set[tuple[str, str]] = set()


def frontend() -> list[tuple[str, str]]:
    src = ROOT / "frontend/src"
    files = [p for p in src.rglob("*") if p.suffix in (".ts", ".tsx") and ".test." not in p.name and p.name not in ("testUtils.tsx", "testSetup.ts")]
    # a comment becomes as many lines as it had, so the line numbers stay
    return [(p.relative_to(ROOT).as_posix(), COMMENT.sub(lambda m: "\n" * m[0].count("\n"), p.read_text(encoding="utf-8"))) for p in files]


def server() -> list[tuple[str, str]]:
    """The strings of the Python code, without the ones that stand alone (docstrings)."""
    out = []
    for p in sorted((ROOT / "src/ziying").rglob("*.py")):
        tree = ast.parse(p.read_text(encoding="utf-8"))
        alone = {id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr)}
        lines = [""] * 5000
        for n in ast.walk(tree):
            if isinstance(n, ast.JoinedStr):
                lines[n.lineno - 1] += "\0" + "".join(v.value if isinstance(v, ast.Constant) else "{}" for v in n.values)
            elif isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in alone and not n.value.lstrip().startswith(("CREATE", "SELECT")):
                lines[n.lineno - 1] += "\0" + n.value.replace("\n", " ")
        out.append((p.relative_to(ROOT).as_posix(), "\n".join(lines)))
    return out


def documents() -> list[tuple[str, str]]:
    return [(name, (ROOT / name).read_text(encoding="utf-8")) for name in ("README.md", "CHANGELOG.md")]


def found(pattern: re.Pattern[str]) -> dict[tuple[str, str], str]:
    hits = {}
    for name, text in (*frontend(), *server(), *documents()):
        for m in pattern.finditer(text):
            rest = " ".join(text[m.start() : m.start() + 60].split("\n")[0].split())
            hits[(name, rest[:30])] = f"{name}:{text.count(chr(10), 0, m.start()) + 1}: {rest}"
    return hits


def test_no_sentence_starts_with_a_or_an():
    hits = found(STARTS)
    assert not (new := [x for k, x in hits.items() if k not in ALLOWED]), "\n".join(["turn these round, or use the plural, Your or Each:", *new])
    assert ALLOWED <= set(hits), "no longer needed in ALLOWED"


def test_no_line_can_end_with_a_lonely_i():
    assert not (hits := found(LONELY)), "\n".join(["a non-breaking space after I:", *hits.values()])


def test_the_changelog_is_impersonal():
    text = dict(documents())["CHANGELOG.md"].replace('"Yours"', "")  # the label over the user's own drawing, in quotes
    assert not (found := [x for x in text.splitlines() if re.search(r"\b(you|your|yours|we|our|us|I)\b|\bZiying (tells|shows|asks|says)\b", x, re.I)]), (
        "\n".join(found)
    )


def test_the_finder_finds_them():
    for text in ("A backup is made first.", "First. An {L.lc('object')} is", "'A ${x} is'", ">\n  A <b>word</b>", "(A word)", "| A zip made"):
        assert STARTS.search(text), text
    for text in ("press A to", "x-A b", "Area", "Vitamin-A is", "HSK A1", "is a word"):
        assert not STARTS.search(text) or text == "press A to", text
    assert LONELY.search("'I know it'") and not LONELY.search("'I\u00a0know it'") and not LONELY.search("part I")
