"""Single cards: the answer side, stroke data, suspending, histories."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .. import (
    content,
    db,
    resources,
    reviews,
)
from .common import Int, get_conn

router = APIRouter()


class SuspendIn(BaseModel):
    suspended: bool


class SuspendCardsIn(BaseModel):
    card_ids: list[Int]
    suspended: bool


@router.get("/api/cards/{card_id}/answer")
def card_answer(card_id: Int, conn=Depends(get_conn)):
    """The answer side of a card, with the audio and stroke GIF to play on reveal."""
    try:
        return reviews.answer_view(conn, card_id)
    except KeyError:
        raise HTTPException(404, "no such card")


@router.get("/api/cards/{card_id}/strokes")
def card_strokes(card_id: Int, conn=Depends(get_conn)):
    """Stroke data for the writing quiz, without naming the character in the URL."""
    card = conn.execute("SELECT * FROM card WHERE id = ?", (card_id,)).fetchone()
    glyph = reviews.quiz_glyph(conn, card) if card else None
    f = resources.stroke_file(glyph) if glyph else None
    if f is None:
        raise HTTPException(404, "no stroke data for this card")
    return FileResponse(f, media_type="application/json")


@router.post("/api/cards/{card_id}/suspend")
def suspend(card_id: Int, body: SuspendIn, conn=Depends(get_conn)):
    reviews.set_suspended(conn, card_id, body.suspended)
    card = conn.execute("SELECT * FROM card WHERE id = ?", (card_id,)).fetchone()
    return {"card_id": card_id, "suspended": body.suspended, "title": content.card_title(conn, card) if card else None}


ITEM_COLUMN = {"characters": "character_id", "guests": "guest_id", "places": "place_id", "objects": "object_id", "words": "word_id"}


@router.post("/api/content/{entity}/{item_id}/suspend")
def suspend_item(entity: str, item_id: Int, body: SuspendIn, conn=Depends(get_conn)):
    """Take every card of an item out of review (or back in). Nothing is deleted: the history stays."""
    col = ITEM_COLUMN.get(entity)
    if col is None:
        raise HTTPException(404, "not found")
    value = 1 if body.suspended else 0
    with db.Tx(conn):
        ids = [r[0] for r in conn.execute(f"SELECT id FROM card WHERE {col} = ?", (item_id,))]
        changed = [r[0] for r in conn.execute(f"SELECT id FROM card WHERE {col} = ? AND suspended != ? ORDER BY id", (item_id, value))]
        conn.execute(f"UPDATE card SET suspended = ? WHERE {col} = ?", (value, item_id))
    if not ids:
        raise HTTPException(404, "no cards for this item")
    # `changed`: the cards this changed, so Undo puts back exactly those (a card suspended on its own stays so)
    return {"cards": len(ids), "changed": changed, "suspended": body.suspended}


@router.post("/api/cards/suspend")
def suspend_cards(body: SuspendCardsIn, conn=Depends(get_conn)):
    """Suspend or unsuspend the given cards: Undo of an item's Suspend, with the cards it changed."""
    with db.Tx(conn):
        for card_id in body.card_ids:
            reviews.set_suspended(conn, card_id, body.suspended)
    return {"card_ids": body.card_ids, "suspended": body.suspended}


@router.get("/api/cards/{card_id}/history")
def card_history(card_id: Int, conn=Depends(get_conn)):
    card = conn.execute("SELECT * FROM card WHERE id = ?", (card_id,)).fetchone()
    if card is None:
        raise HTTPException(404, "no such card")
    return card_histories(conn, card)


@router.get("/api/content/{entity}/{item_id}/history")
def item_history(entity: str, item_id: Int, conn=Depends(get_conn)):
    """The history of an item's card; for a character, of the card reviewed last (the other one in `others`). An item
    without a card (a locked word, an incomplete character) has its name, no `card` and no answers."""
    col = ITEM_COLUMN.get(entity)
    card = (
        conn.execute(f"SELECT * FROM card WHERE {col} = ? ORDER BY last_reviewed_at IS NULL, last_reviewed_at DESC, id LIMIT 1", (item_id,)).fetchone()
        if col
        else None
    )
    if card is None:
        parts = content.item_parts(conn, col, item_id) if col else None
        if parts is None:
            raise HTTPException(404, "no such item")
        return {"card": None, "key": parts[0], "name": parts[1], "history": [], "others": []}
    return card_histories(conn, card)


def card_histories(conn, card) -> dict[str, Any]:
    """One card's answers with what its item is called, and the item's other cards with theirs."""
    col = next(c for c in ITEM_COLUMN.values() if card[c] is not None)
    others = conn.execute(f"SELECT * FROM card WHERE {col} = ? AND id <> ? ORDER BY id", (card[col], card["id"])).fetchall()
    key, name = content.card_parts(conn, card)
    return {
        "card": dict(card),
        "key": key,
        "name": name,
        "history": reviews.history(conn, card["id"]),
        "others": [{"card": dict(c), "history": reviews.history(conn, c["id"])} for c in others],
    }
