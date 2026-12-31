"""CHANGELOG.md is what the What's new page shows (frontend/src/changelog.ts reads the same file): its format, its order,
and one version number everywhere: pyproject.toml holds it, the changelog, the lock file and the API follow."""

import json
import re
import tomllib
import warnings
from datetime import date
from importlib import metadata
from pathlib import Path

import pytest

from ziying import __version__, about

ROOT = Path(__file__).resolve().parents[1]
TEXT = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
GROUPS = ["Added", "Changed", "Fixed", "Removed"]
HEAD = re.compile(r"## \[(Unreleased|\d+\.\d+\.\d+)\](?: - (\d{4}-\d{2}-\d{2}))?")


def sections() -> list[dict]:
    """The file line by line; a line that is no heading, item, summary or blank fails."""
    out: list[dict] = []
    for line in TEXT.split("## [Unreleased]", 1)[1].splitlines():
        if not out:
            out.append({"version": "Unreleased", "date": None, "summary": [], "groups": []})
        if line.startswith("## "):
            m = HEAD.fullmatch(line)
            assert m, line
            out.append({"version": m[1], "date": m[2], "summary": [], "groups": []})
        elif line.startswith("### "):
            out[-1]["groups"].append((line[4:], []))
        elif line.startswith("- "):
            assert out[-1]["groups"], f"an item outside a group: {line}"
            out[-1]["groups"][-1][1].append(line[2:])
        elif line.strip():
            assert not out[-1]["groups"], f"text after a group: {line}"
            out[-1]["summary"].append(line)
    return out


def test_every_version_has_a_date_and_groups_in_order_without_empty_ones():
    first, *released = sections()
    assert released
    for s in [first, *released]:
        names = [n for n, _ in s["groups"]]
        assert names == [g for g in GROUPS if g in names], s["version"]
        assert all(items for _, items in s["groups"]), f"{s['version']} has an empty group"
    for s in released:
        assert s["date"] and date.fromisoformat(s["date"]) and s["groups"], s["version"]


def test_a_version_with_more_than_three_changes_starts_with_one_sentence():
    for s in sections()[1:]:
        items = [i for _, group in s["groups"] for i in group]
        # x.y.0 stands under the sentence of its series
        assert len(s["summary"]) == (1 if len(items) > 3 and not s["version"].endswith(".0") else 0), s["version"]
        assert not s["summary"] or s["summary"][0] != items[0]


def series_sentences(text: str) -> dict[str, str]:
    """The list in the introduction: "- **0.8**: …"; any other line that starts a list there fails."""
    out = {}
    for line in text.split("## [", 1)[0].splitlines():
        if line.startswith("-"):
            m = re.fullmatch(r"- \*\*(\d+\.\d+|Before 1\.0)\*\*: (\S.*\.)", line)
            assert m, line
            assert m[1] not in out, f"{m[1]} twice"
            out[m[1]] = m[2]
    return out


def check_sentences(sentences: dict[str, str], versions: list[str]) -> list[str]:
    """Fails for a sentence without its series; returns the series that have none."""
    series = {".".join(v.split(".")[:2]) for v in versions}
    wanted = series | ({"Before 1.0"} if "1.0.0" in versions else set())
    assert not set(sentences) - wanted, f"no such series: {sorted(set(sentences) - wanted)}"
    numbers = [(0, 0) if k == "Before 1.0" else tuple(map(int, k.split("."))) for k in sentences]
    assert numbers == sorted(numbers, reverse=True), "newest first"
    return sorted(wanted - set(sentences))


def test_the_introduction_has_a_sentence_for_every_series():
    sentences = series_sentences(TEXT)
    released = sections()[1:]
    for name in check_sentences(sentences, [s["version"] for s in released]):
        warnings.warn(f"CHANGELOG.md: the series {name} has no sentence in the introduction", stacklevel=1)
    summaries = {line for s in released for line in s["summary"]}
    for name, sentence in sentences.items():
        assert len(sentence) <= 90 and sentence not in summaries, name


def test_a_sentence_without_a_series_fails_and_a_series_without_one_is_named():
    versions = ["1.1.0", "1.0.1", "1.0.0", "0.9.0"]
    everything = {"1.1": "A.", "1.0": "B.", "0.9": "C.", "Before 1.0": "D."}
    assert check_sentences(everything, versions) == []
    assert check_sentences({"1.0": "B."}, versions) == ["0.9", "1.1", "Before 1.0"]
    with pytest.raises(AssertionError, match="no such series"):
        check_sentences({"1.2": "A."}, versions)
    with pytest.raises(AssertionError, match="no such series"):
        check_sentences({"Before 1.0": "D."}, ["0.9.0"])
    with pytest.raises(AssertionError, match="newest first"):
        check_sentences({"0.9": "C.", "1.1": "A."}, versions)


def test_it_goes_back_to_the_first_version():
    released = [s["version"] for s in sections()[1:]]
    assert released[-1] == "0.1.0"
    assert set(series_sentences(TEXT)) >= {v.rsplit(".", 1)[0] for v in released}
    assert "\nThe public repository starts with 0.10.0. Earlier versions were development versions.\n" in TEXT.split("## [", 1)[0]
    assert "](" not in TEXT and "http" not in TEXT  # no links to tags or commits


def test_versions_and_dates_go_down():
    released = sections()[1:]
    numbers = [tuple(map(int, s["version"].split("."))) for s in released]
    assert numbers == sorted(set(numbers), reverse=True)
    dates = [s["date"] for s in released]
    assert dates == sorted(dates, reverse=True)


# ------------------------------------------------------------------ one version number
def test_the_newest_version_is_the_apps_everywhere(client):
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    locked = next(p for p in tomllib.loads((ROOT / "uv.lock").read_text(encoding="utf-8"))["package"] if p["name"] == "ziying")
    seen = {
        "changelog": sections()[1]["version"],
        "package": __version__,
        "uv.lock": locked["version"],
        "about": client.get("/api/about").json()["version"],
        "settings": client.get("/api/settings").json()["version"],
        "openapi": client.get("/api/openapi.json").json()["info"]["version"],
    }
    assert seen == dict.fromkeys(seen, project["version"])  # uv.lock behind: run `uv lock`


def test_no_other_file_holds_the_number():
    assert "version" not in json.loads((ROOT / "frontend" / "package.json").read_text(encoding="utf-8"))
    lock = json.loads((ROOT / "frontend" / "package-lock.json").read_text(encoding="utf-8"))
    assert "version" not in lock and "version" not in lock["packages"][""]
    assert not re.search(r"__version__ = [\"']", (ROOT / "src" / "ziying" / "__init__.py").read_text(encoding="utf-8"))


def test_the_file_wins_over_old_metadata_of_the_installed_package(tmp_path, monkeypatch):
    monkeypatch.setattr(metadata, "version", lambda name: "0.0.1")
    edited = tmp_path / "pyproject.toml"
    edited.write_text('[project]\nname = "ziying"\nversion = "9.9.9"\n', encoding="utf-8")
    assert about.read_version(edited) == "9.9.9"
    assert about.read_version() == __version__  # the repository's own file, not the metadata
    # an installed package has no such file (or another project's lies there): its metadata answers
    assert about.read_version(tmp_path / "none.toml") == "0.0.1"
    edited.write_text('[project]\nname = "other"\nversion = "3.0"\n', encoding="utf-8")
    assert about.read_version(edited) == "0.0.1"
