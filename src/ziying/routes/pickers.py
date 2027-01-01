"""What the forms, the search and the sidebar ask, and the spots of a place."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from .. import (
    about,
    content,
    reviews,
)
from .common import Data, Int, clock, get_conn

router = APIRouter()


@router.get("/api/about")
def about_get():
    """The version and the repository URL from pyproject.toml (None when it is not set)."""
    return about.about()


@router.get("/api/search")
def search(q: str = "", conn=Depends(get_conn)):
    """The global search: up to 5 matches per kind (character, word, guest, place, object)."""
    return {"q": q, "groups": content.search(conn, q)}


@router.get("/api/content/{entity}/{item_id}/characters")
def item_characters(entity: str, item_id: Int, limit: Int = 60, conn=Depends(get_conn)):
    """The characters that use a guest, place or object (lesson order): the first `limit` of them (hanzi,
    keyword, pinyin and tone, which is the spot of a place) and how many in all."""
    where = {
        "guests": ("guest", "SELECT ch.id FROM character ch WHERE ch.guest_id = ?"),
        "places": ("place", "SELECT ch.id FROM character ch WHERE ch.place_id = ?"),
        "objects": ("object", "SELECT co.character_id FROM character_object co WHERE co.object_id = ?"),
    }.get(entity)
    if where is None:
        raise HTTPException(404, "not found")
    table, ids = where
    if conn.execute(f"SELECT 1 FROM {table} WHERE id = ?", (item_id,)).fetchone() is None:
        raise HTTPException(404, f"no such {table}")
    rows = conn.execute(
        f"SELECT ch.id, ch.hanzi, ch.keyword, ch.pinyin, ch.tone FROM character ch WHERE ch.id IN ({ids}) ORDER BY ch.level, {content.LESSON_SQL}",
        (item_id,),
    ).fetchall()
    return {"total": len(rows), "characters": [dict(r) for r in rows[: max(0, limit)]]}


@router.get("/api/review/status")
def review_status(now=Depends(clock), conn=Depends(get_conn)):
    """Review with nothing due: {"available": n, "next_due": iso or null}; the page stays and says when."""
    return reviews.review_status(conn, now())


@router.get("/api/sidebar")
def sidebar(now=Depends(clock), conn=Depends(get_conn)):
    """The counts beside the sidebar items."""
    return reviews.sidebar_counts(conn, now())


@router.get("/api/existing")
def existing(entity: str, key: str = "", conn=Depends(get_conn)):
    """What the user already has under a key that must be unique (content.existing_item())."""
    return {"item": content.existing_item(conn, entity, key)}


@router.get("/api/lookup")
def lookup(type: str, q: str = "", limit: Int = 12, conn=Depends(get_conn)):
    return content.lookup(conn, type, q, limit)


@router.put("/api/content/places/{place_id}/spots")
def put_spots(place_id: Int, body: Data, conn=Depends(get_conn)):
    """All spots of a place in one go: {"spots": [{"tone": 1, "name": ..., "notes": ...}, ...]}; all or nothing."""
    items = body.get("spots")
    if not isinstance(items, list) or not all(isinstance(i, dict) for i in items):
        raise HTTPException(400, "spots must be a list")
    try:
        return {"spots": content.save_spots(conn, place_id, items)}
    except KeyError:
        raise HTTPException(404, "no such place")


@router.put("/api/content/places/{place_id}/spots/{tone}")
def put_spot(place_id: Int, tone: Int, body: Data, conn=Depends(get_conn)):
    try:
        return content.save_spot(conn, place_id, tone, body)
    except KeyError:
        raise HTTPException(404, "no such place")


@router.get("/api/suggest/palace")
def suggest_palace(pinyin: str, conn=Depends(get_conn)):
    """Guest and place for a syllable (from its initial and final), among the existing ones."""
    return content.suggest_palace(conn, pinyin)


@router.get("/api/spot")
def resolve_spot(place_id: Int | None = None, tone: str | None = None, conn=Depends(get_conn)):
    """The spot a place + tone resolves to (for the character editor's live preview)."""
    return {"spot": content.character_spot(conn, place_id, content.normalize_tone(tone) if tone else None)}
