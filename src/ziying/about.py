"""What the app says about itself: its version and where its source code lives.

The repository URL is `[project.urls] Repository` of pyproject.toml. Running from the source tree (as in
development) the file itself is read, so removing the URL there hides the GitHub link at once; an installed
package answers from its metadata instead. The app never contacts that address: it is only a link.
"""

from __future__ import annotations

import tomllib
from importlib import metadata
from pathlib import Path

from . import __version__

PYPROJECT = Path(__file__).resolve().parents[2] / "pyproject.toml"


def repository_url(pyproject: Path | None = None) -> str | None:
    path = pyproject or PYPROJECT
    if path.is_file():
        try:
            project = tomllib.loads(path.read_text(encoding="utf-8")).get("project", {})
        except (OSError, tomllib.TOMLDecodeError):
            return None
        if project.get("name") == "ziying":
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
    return {"version": __version__, "repository_url": repository_url(pyproject)}
