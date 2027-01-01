"""The page itself and its files: every address that is no other route's, so it is added last."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette._utils import get_route_path
from starlette.types import Scope

from .. import paths
from .common import checked

STATIC_DIR = Path(__file__).parents[1] / "static"


class Assets(StaticFiles):
    def get_path(self, scope: Scope) -> str:
        checked(get_route_path(scope).removeprefix("/"))
        return super().get_path(scope)


def add(app: FastAPI) -> None:
    if (STATIC_DIR / "index.html").exists():
        app.mount("/assets", Assets(directory=STATIC_DIR / "assets"), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def spa(full_path: str):
            if full_path.startswith("api/"):
                raise HTTPException(404, "not found")
            if full_path and (found := paths.inside(STATIC_DIR, checked(full_path))):
                return FileResponse(found)
            # no-cache: the browser must ask again each time, so a rebuilt front end (new hashed assets) is
            # picked up; without it the browser may keep an old index.html that points at the old bundle
            return FileResponse(STATIC_DIR / "index.html", headers={"Cache-Control": "no-cache"})
