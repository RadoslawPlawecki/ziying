"""The text of a GitHub release: the sentence of its series and its section of CHANGELOG.md, nothing written twice.

    uv run python scripts/release_text.py v0.10.0            prints it
    ... release_text.py v0.10.0 --on origin/master           and stops first if the commit checked out is not on that branch

Stops when the tag is not the version in pyproject.toml, or when the changelog has no section for it.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def release_text(tag: str, version: str, changelog: str) -> str:
    if tag != f"v{version}":
        raise SystemExit(f"Stopped: the tag is {tag}, but the version in pyproject.toml is {version}.")
    section = re.search(rf"^## \[{re.escape(version)}\] - \d{{4}}-\d{{2}}-\d{{2}}\n(.*?)(?=^## \[|\Z)", changelog, re.M | re.S)
    if not section or not section[1].strip():
        raise SystemExit(f"Stopped: CHANGELOG.md has no section for {version}.")
    parts = [section[1].strip()]
    if version.endswith(".0"):  # a patch version has a sentence of its own, if it needs one
        major, minor, _ = version.split(".")
        for series in (f"{major}.{minor}", f"{major}.0"):
            if sentence := re.search(rf"^- \*\*{re.escape(series)}\*\*: (.+)$", changelog.split("## [", 1)[0], re.M):
                parts.insert(0, sentence[1])
                break
    return "\n\n".join(parts) + "\n"


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("tag")
    p.add_argument("--on", metavar="BRANCH")
    args = p.parse_args()
    version = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    text = release_text(args.tag, version, (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"))
    if args.on and subprocess.run(["git", "-C", str(ROOT), "merge-base", "--is-ancestor", "HEAD", args.on]).returncode:
        raise SystemExit(f"Stopped: this commit is not on {args.on}.")
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")  # type: ignore[union-attr]
    print(text, end="")


if __name__ == "__main__":
    main()
