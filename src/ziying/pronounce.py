"""Pronunciation and stroke data for the editor: dictionary readings with their recordings, and the
bulk action that attaches missing audio to existing characters.

Readings come from CC-CEDICT and are only suggestions: the editor never picks a reading of a
多音字 by itself, and the bulk action uses the pinyin and tone the user already typed.
"""

from __future__ import annotations

import sqlite3
from typing import Any

from . import cedict, resources
from .content import attach_recording, blank
from .pinyin import split_tone


def recording_url(syllable: str, tone: int | None = None) -> str | None:
    name = resources.recording_name(syllable, tone)
    return f"/resources/audio/{name}" if name else None


def dictionary(hanzi: str) -> dict[str, Any]:
    """Readings of one character: [{pinyin, numbered, tone, gloss, short_gloss, audio_url, syllable}]."""
    hanzi = (hanzi or "").strip()
    installed = resources.cedict_db().is_file()
    readings = []
    for r in cedict.lookup(resources.cedict_db(), hanzi) if installed else []:
        base, tone = split_tone(r["numbered"])
        syllable = f"{base}{tone or 5}"
        readings.append({
            "pinyin": r["marked"], "numbered": r["numbered"], "tone": r["tone"], "gloss": r["gloss"],
            "short_gloss": r["short_gloss"], "syllable": syllable, "audio_url": recording_url(syllable),
        })
    return {
        "hanzi": hanzi,
        "dictionary_installed": installed,
        "audio_installed": bool(resources.audio_files()),
        "strokes_installed": (resources.root() / "strokes").is_dir(),
        "readings": readings,
        "several": len(readings) > 1,  # 多音字: the user must choose
        "stroke_data_url": f"/resources/strokes/{hanzi}.json" if resources.stroke_file(hanzi) else None,
    }


def recording_for(pinyin: str | None, tone: int | None) -> dict[str, Any]:
    """The recording that matches a pinyin + tone typed by hand."""
    if blank(pinyin):
        return {"syllable": None, "audio_url": None}
    try:
        base, marked = split_tone(str(pinyin))
    except ValueError:
        return {"syllable": None, "audio_url": None}
    t = tone if tone is not None else marked
    syllable = f"{base}{t or 5}"
    return {"syllable": syllable, "audio_url": recording_url(syllable)}


def bulk_missing_media(conn: sqlite3.Connection, apply: bool) -> dict[str, Any]:
    """Characters without audio get the recording of their own pinyin + tone. Characters with no
    pinyin yet are skipped (多音字 listed separately: they need the user's choice). Also lists the
    characters and objects without a stroke GIF that have stroke data (the browser makes those)."""
    audio_added, no_recording, needs_choice, no_pinyin = [], [], [], []
    rows = conn.execute(
        "SELECT ch.id, ch.hanzi, ch.pinyin, ch.tone FROM character ch "
        "WHERE NOT EXISTS (SELECT 1 FROM audio a WHERE a.character_id = ch.id) ORDER BY ch.level, ch.lesson_order, ch.id"
    ).fetchall()
    have_dict = resources.cedict_db().is_file()
    for r in rows:
        item = {"id": r["id"], "hanzi": r["hanzi"], "pinyin": r["pinyin"]}
        if blank(r["pinyin"]) or r["tone"] is None:
            readings = cedict.lookup(resources.cedict_db(), r["hanzi"]) if have_dict else []
            if len(readings) > 1:
                needs_choice.append({**item, "readings": [x["marked"] for x in readings]})
            else:
                no_pinyin.append(item)
            continue
        rec = recording_for(r["pinyin"], r["tone"])
        if not rec["audio_url"]:
            no_recording.append({**item, "syllable": rec["syllable"]})
            continue
        if apply:
            attach_recording(conn, r["id"], rec["syllable"])
        audio_added.append({**item, "syllable": rec["syllable"]})
    gifs = [
        {"type": "character", "id": r["id"], "glyph": r["hanzi"]}
        for r in conn.execute("SELECT id, hanzi FROM character WHERE stroke_gif_path IS NULL ORDER BY level, lesson_order, id")
        if resources.stroke_file(r["hanzi"])
    ] + [
        {"type": "object", "id": r["id"], "glyph": r["glyph"]}
        for r in conn.execute("SELECT id, glyph FROM object WHERE stroke_gif_path IS NULL AND character_id IS NULL ORDER BY id")
        if resources.stroke_file(r["glyph"])
    ]
    no_stroke_data = [
        r["hanzi"] for r in conn.execute("SELECT hanzi FROM character WHERE stroke_gif_path IS NULL")
        if not resources.stroke_file(r["hanzi"])
    ]
    return {
        "applied": apply,
        "audio": audio_added,
        "no_recording": no_recording,
        "skipped_needs_reading": needs_choice,
        "skipped_no_pinyin": no_pinyin,
        "gifs": gifs,
        "no_stroke_data": no_stroke_data,
    }
