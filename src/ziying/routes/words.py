"""Words: the list, one, saving and deleting, and what the form asks."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from .. import (
    cedict,
    content,
    readings,
    resources,
)
from ..settings import get_settings
from .common import Data, Int, get_conn

router = APIRouter()


@router.get("/api/content/words")
def list_words(conn=Depends(get_conn)):
    return content.list_words(conn)


@router.get("/api/content/words/{word_id}")
def get_word(word_id: Int, conn=Depends(get_conn)):
    w = content.word_row(conn, word_id)
    if w is None:
        raise HTTPException(404, "no such word")
    w["status"] = content.word_status(w, get_settings(conn))
    return readings.add_word_readings(resources.cedict_db(), w)


@router.post("/api/content/words")
def create_word(body: Data, conn=Depends(get_conn)):
    return get_word(content.save_word(conn, body), conn)


@router.put("/api/content/words/{word_id}")
def update_word(word_id: Int, body: Data, conn=Depends(get_conn)):
    if conn.execute("SELECT 1 FROM word WHERE id = ?", (word_id,)).fetchone() is None:
        raise HTTPException(404, "no such word")
    content.save_word(conn, body, word_id)
    return get_word(word_id, conn)


@router.delete("/api/content/words/{word_id}")
def delete_word(word_id: Int, conn=Depends(get_conn)):
    content.delete_word(conn, word_id)
    return {"deleted": word_id}


@router.get("/api/words/preview")
def word_preview(text: str = "", pinyin: str = "", meaning: str = "", conn=Depends(get_conn)):
    """For the editor, before saving: the character chips, read as the typed pinyin says, and the lock status of a typed word."""
    text = "".join(text.split())
    settings = get_settings(conn)
    chips = content.char_chips(conn, text, settings)
    readings.add_word_readings(resources.cedict_db(), {"text": text, "pinyin": pinyin, "meaning": meaning, "chars": chips})
    existing = conn.execute("SELECT id FROM word WHERE text = ?", (text,)).fetchone()
    return {
        "text": text,
        "chars": chips,
        **content.lock_status(chips, settings),
        "existing_id": existing["id"] if existing else None,
        "rule": content.unlock_rule(settings),
    }


@router.get("/api/words/level")
def new_word_level(text: str = "", conn=Depends(get_conn)):
    """The level New word fills in: the highest of its characters' (content.word_level())."""
    return content.word_level(conn, "".join(text.split()))


@router.get("/api/words/dictionary")
def word_dictionary(text: str = ""):
    """CC-CEDICT entries for a word: suggestions only, nothing is saved."""
    return cedict.lookup_word(resources.cedict_db(), "".join(text.split()))
