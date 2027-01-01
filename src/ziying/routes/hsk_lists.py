"""The HSK lists: words to add, characters still missing."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import (
    db,
    hsk,
    pronounce,
    resources,
    reviews,
)
from .common import clock, get_conn

router = APIRouter()


class HideWord(BaseModel):
    text: str
    hidden: bool = True


@router.get("/api/words/suggestions")
def word_suggestions(conn=Depends(get_conn)):
    """Every word that can be read already and is not in Words, and the hidden ones (the Dashboard's list)."""
    return reviews.suggested_words(conn, resources.cedict_db())


@router.post("/api/words/suggestions/hidden")
def hide_suggestion(body: HideWord, now=Depends(clock), conn=Depends(get_conn)):
    with db.Tx(conn):
        reviews.hide_word(conn, body.text, body.hidden, now())
    return {"text": body.text, "hidden": body.hidden}


@router.get("/api/hsk/characters/{hanzi}")
def hsk_character(hanzi: str):
    """The HSK level of a character: 1 to 6, 7 for "HSK 7–9", null when it is not in the lists."""
    return {"hsk": hsk.character_level(hanzi)}


@router.get("/api/hsk/missing")
def hsk_level_missing(levels: str, conn=Depends(get_conn)):
    """The characters of HSK levels ("1,2") that are not added yet, the most useful first (hsk_missing())."""
    try:
        wanted = sorted({int(x) for x in levels.split(",")})
    except ValueError:
        raise HTTPException(404, "no such HSK level") from None
    if not wanted or any(n not in hsk.LEVELS for n in wanted):
        raise HTTPException(404, "no such HSK level")
    return {"levels": wanted, "missing": reviews.hsk_missing(conn, resources.cedict_db(), wanted)}


@router.get("/api/hsk/missing/{hanzi}")
def hsk_missing_character(hanzi: str, conn=Depends(get_conn)):
    """A character of the HSK lists, added or not, for the side panel: readings and the words it would make readable."""
    found = reviews.hsk_missing_character(conn, resources.cedict_db(), hanzi)
    if found is None:
        raise HTTPException(404, "not in the HSK lists")
    # each reading's recording, where the downloaded ones have it (the card's Audio)
    found["readings"] = [{**r, "audio_url": pronounce.recording_for(r["pinyin"], None)["audio_url"]} for r in found["readings"]]
    return found
