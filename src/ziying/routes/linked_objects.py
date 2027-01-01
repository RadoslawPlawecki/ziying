"""Objects that are also characters: the link, Unlink and Undo."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import (
    content,
    db,
)
from .common import Int, get_conn
from .items import one_item

router = APIRouter()


class LinkIn(BaseModel):
    character_id: Int
    stroke_gif_path: str | None = None  # the object's own, from before it was unlinked


@router.get("/api/glyph")
def glyph_matches(glyph: str, conn=Depends(get_conn)):
    return content.glyph_matches(conn, glyph)


@router.post("/api/content/objects/{object_id}/unlink")
def unlink_object(object_id: Int, conn=Depends(get_conn)):
    """Unlink an object from its character by hand. Answers the link as it was: what Undo sends to /relink."""
    row = conn.execute("SELECT character_id FROM object WHERE id = ?", (object_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "not found")
    if row["character_id"] is None:
        raise HTTPException(409, "It is not linked to a character any more")
    with db.Tx(conn):
        was = content.unlink_object(conn, object_id)
        content.sync_cards(conn)
    return was


@router.post("/api/content/objects/{object_id}/relink")
def relink_object(object_id: Int, body: LinkIn, conn=Depends(get_conn)):
    content.relink_object(conn, object_id, body.character_id, body.stroke_gif_path)
    return one_item("objects", conn, object_id)
