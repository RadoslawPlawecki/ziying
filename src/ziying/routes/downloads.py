"""What `setup` downloads, and the licences."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, HTTPException

from .. import (
    pronounce,
    resources,
)
from .common import ConfirmIn

LICENSES_DIR = Path(__file__).parents[1] / "licenses"

router = APIRouter()


@router.get("/api/resources")
def resources_status():
    return resources.status()


@router.post("/api/resources/setup")
def resources_setup(body: ConfirmIn):
    if not body.confirm:
        raise HTTPException(400, 'send {"confirm": true} after showing the download sizes')

    def setup(**kw):
        done = resources.setup(**kw)
        pronounce.FILL.start()  # the recordings are here now
        return done

    return {"started": resources.JOB.start(setup), "job": resources.JOB.snapshot()}


@router.get("/api/licenses")
def licenses():
    texts = {p.stem: p.read_text(encoding="utf-8") for p in sorted(LICENSES_DIR.glob("*.txt"))}
    return {"texts": texts, "resources": resources.status()["resources"]}
