"""Settings, labels, guest categories, and the two actions on all progress."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import (
    __version__,
    backup,
    db,
    guest_categories,
    labels,
    reviews,
)
from ..scheduler import DEFAULT_PARAMS, PARAM_DOCS, available
from ..settings import get_settings, update_settings
from .common import ConfirmIn, Data, Int, clock, get_conn

router = APIRouter()


class CategoryIn(BaseModel):
    name: str


class CategoryBackIn(CategoryIn):
    position: Int
    guest_ids: list[Int] = []


def _settings_payload(conn, s: dict[str, Any]) -> dict[str, Any]:
    return {"settings": s, "guest_categories": guest_categories.listed(conn), "labels": labels.payload(s)}


@router.get("/api/settings")
def settings_get(conn=Depends(get_conn)):
    s = get_settings(conn)
    return {**_settings_payload(conn, s), "schedulers": available(), "param_docs": PARAM_DOCS, "default_params": DEFAULT_PARAMS, "version": __version__}


@router.put("/api/settings")
def settings_put(body: Data, now=Depends(clock), conn=Depends(get_conn)):
    with db.Tx(conn):
        s = update_settings(conn, body)
        if "mastered_interval_days" in body:
            reviews.refresh_mastery(conn, s, now())
    return _settings_payload(conn, s)


# the user's own guest categories; each answers with the whole list
@router.post("/api/guest-categories")
def category_create(body: CategoryIn, conn=Depends(get_conn)):
    made = guest_categories.create(conn, body.name)
    return {"id": made["id"], "guest_categories": guest_categories.listed(conn)}


@router.post("/api/guest-categories/restore")
def category_restore(body: CategoryBackIn, conn=Depends(get_conn)):
    made = guest_categories.restore(conn, body.name, body.position, body.guest_ids)
    return {"id": made["id"], "guest_categories": guest_categories.listed(conn)}


@router.put("/api/guest-categories/{item_id}")
def category_rename(item_id: Int, body: CategoryIn, conn=Depends(get_conn)):
    try:
        guest_categories.rename(conn, item_id, body.name)
    except KeyError:
        raise HTTPException(404, "This category is gone") from None
    return {"id": item_id, "guest_categories": guest_categories.listed(conn)}


@router.delete("/api/guest-categories/{item_id}")
def category_delete(item_id: Int, conn=Depends(get_conn)):
    try:
        gone = guest_categories.delete(conn, item_id)
    except KeyError:
        raise HTTPException(404, "This category is gone") from None
    return {"deleted": gone, "guest_categories": guest_categories.listed(conn)}


@router.get("/api/labels")
def labels_get(conn=Depends(get_conn)):
    return labels.payload(get_settings(conn))


@router.post("/api/rebuild")
def rebuild(body: ConfirmIn, conn=Depends(get_conn)):
    if not body.confirm:
        raise HTTPException(400, 'send {"confirm": true}')
    backup.create_backup("pre-rebuild")
    return reviews.rebuild(conn)


@router.get("/api/progress")
def progress(conn=Depends(get_conn)):
    return {**reviews.progress_counts(conn), "phrase": reviews.RESET_PHRASE}


@router.post("/api/progress/reset")
def reset_progress(body: Data, conn=Depends(get_conn)):
    """Forget all progress, keep the content. Guarded: the exact phrase must be typed, and a backup is made first."""
    if str(body.get("phrase", "")).strip().lower() != reviews.RESET_PHRASE:
        raise HTTPException(400, f'type "{reviews.RESET_PHRASE}" to confirm')
    path = backup.create_backup("before-reset-progress")
    return {**reviews.reset_progress(conn), "backup": path.name}
