"""The release's text comes from CHANGELOG.md, and a tag that does not fit stops it (scripts/release_text.py, release.yml)."""

import importlib.util
from pathlib import Path

import pytest

spec = importlib.util.spec_from_file_location("release_text", Path(__file__).resolve().parents[1] / "scripts/release_text.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
release_text = module.release_text

LOG = """# Changelog

- **1.0**: The first full version.
- **0.2**: Words, and a calmer look.

## [Unreleased]

## [1.0.0] - 2027-03-01

### Added
- One.

## [0.2.1] - 2027-02-02

Small repairs.

### Fixed
- Two.

## [0.2.0] - 2027-02-01

### Added
- Three.
"""


def test_a_new_series_starts_with_its_sentence_and_a_patch_has_only_its_section():
    assert release_text("v0.2.0", "0.2.0", LOG) == "Words, and a calmer look.\n\n### Added\n- Three.\n"
    assert release_text("v0.2.1", "0.2.1", LOG) == "Small repairs.\n\n### Fixed\n- Two.\n"
    assert release_text("v1.0.0", "1.0.0", LOG) == "The first full version.\n\n### Added\n- One.\n"


def test_a_tag_that_is_not_the_version_or_has_no_section_stops():
    with pytest.raises(SystemExit, match="the tag is v0.2.1, but the version in pyproject.toml is 0.2.0"):
        release_text("v0.2.1", "0.2.0", LOG)
    with pytest.raises(SystemExit, match="no section for 0.3.0"):
        release_text("v0.3.0", "0.3.0", LOG)
