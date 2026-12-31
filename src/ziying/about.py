"""What the app says about itself: its version and where its source code lives.

Both come from pyproject.toml, the only place that holds them. Running from the source tree (as in development and with
`uv run`) the file itself is read: the metadata of the installed package is written when it is installed, so it would
still give the old number after the file was edited. An installed package has no such file and answers from its metadata.
The app never contacts the repository's address: it is only a link.
"""

from __future__ import annotations

import tomllib
from importlib import metadata
from pathlib import Path
from typing import Any

PYPROJECT = Path(__file__).resolve().parents[2] / "pyproject.toml"


def _project(path: Path) -> dict[str, Any] | None:
    """The [project] table of this app's own pyproject.toml; None where there is none (an installed package)."""
    if not path.is_file():
        return None
    try:
        project = tomllib.loads(path.read_text(encoding="utf-8")).get("project", {})
    except (OSError, tomllib.TOMLDecodeError):
        return {}
    return project if project.get("name") == "ziying" else None


def read_version(pyproject: Path | None = None) -> str:
    project = _project(pyproject or PYPROJECT)
    if project and project.get("version"):
        return str(project["version"])
    try:
        return metadata.version("ziying")
    except metadata.PackageNotFoundError:
        return "unknown"


def repository_url(pyproject: Path | None = None) -> str | None:
    project = _project(pyproject or PYPROJECT)
    if project is not None:
        url = (project.get("urls") or {}).get("Repository")
        return url.strip() if isinstance(url, str) and url.strip() else None
    try:
        for entry in metadata.metadata("ziying").get_all("Project-URL") or []:
            label, _, url = entry.partition(",")
            if label.strip().lower() == "repository" and url.strip():
                return url.strip()
    except metadata.PackageNotFoundError:
        pass
    return None


def about(pyproject: Path | None = None) -> dict[str, str | None]:
    from . import __version__  # the number this process started with, the same one everywhere

    return {"version": __version__, "repository_url": repository_url(pyproject)}
