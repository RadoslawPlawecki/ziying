"""One made-up set of names for all test data: examples/example-content.json and the few more in tests/names.json. A name from
a real collection could stand in a test for years, so a guest, a place or a spot called anything else fails here."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
QUOTED = r"""["'`](?P<name>(?:[^"'`\\\n]|\\.)*)["'`]"""
KEY = r"""["']?{}["']?\s*:\s*"""
FOUND = {
    "guests": [
        KEY.format("initial") + r"""["'][^"']*["'],\s*""" + KEY.format("name") + QUOTED,
        r"""["'][^\W\d_]{1,3}-["'],\s*""" + QUOTED,
        r"\{guest:(?P<name>[^{}\n]*)\}",
    ],
    "places": [
        KEY.format("final") + r"""["'][^"']*["'],\s*""" + KEY.format("name") + QUOTED,
        r"""["']-[^\W\d_]{1,4}["'],\s*""" + QUOTED,
        r"\{place:(?P<name>[^{}\n]*)\}",
    ],
    "spots": [KEY.format("tone") + r"[1-5t],\s*" + KEY.format("name") + QUOTED, KEY.format("spot") + QUOTED],
}
# "Guest F", "Spot EI one", a key ("-ei", "b-"), one letter or a word in small letters say nothing about anybody
NEUTRAL = re.compile(r"(Guest|Place|Set|Spot|Name)\b.*|-?\w{1,4}-?|[^A-ZÀ-Þ].*|Changed|Again|Reference only")


def names() -> dict[str, set[str]]:
    content = json.loads((ROOT / "examples" / "example-content.json").read_text(encoding="utf-8"))
    more = json.loads((ROOT / "tests" / "names.json").read_text(encoding="utf-8"))
    return {
        "guests": {g["name"] for g in content["guests"]} | set(more["guests"]),
        "places": {p["name"] for p in content["places"]} | set(more["places"]),
        "spots": {s["name"] for p in content["places"] for s in p["spots"]} | set(more["spots"]),
    }


def test_test_data_uses_the_shared_names():
    known, wrong = names(), []
    files = [
        *ROOT.glob("tests/*.py"),
        *ROOT.glob("frontend/src/**/*.test.ts*"),
        *ROOT.glob("frontend/tools/*.mjs"),
        ROOT / "frontend" / "src" / "components" / "CardPreview.tsx",
    ]
    seen = 0
    for f in files:
        text = f.read_text(encoding="utf-8")
        for kind, patterns in FOUND.items():
            for m in (m for p in patterns for m in re.finditer(p, text)):
                name = m["name"].strip()
                seen += 1
                if name and name not in known[kind] and not (kind == "places" and name in known["guests"]) and not NEUTRAL.fullmatch(name):
                    wrong.append(f"{f.relative_to(ROOT).as_posix()}:{text.count(chr(10), 0, m.start()) + 1}: {name}")
    assert seen > 200  # the patterns still find them
    assert not wrong, "names outside the shared set (tests/names.json):\n" + "\n".join(sorted(set(wrong)))
