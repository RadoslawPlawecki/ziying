"""Pronunciation and stroke data for the editor: dictionary readings with their recordings, and the media a
character is still missing.

Readings come from CC-CEDICT and are only suggestions: of several the editor fills in the main one, where it is known (the HSK
characters, readings.py), and leaves the others to choose from; a recording is attached only for the pinyin and tone of the character. Saving or importing a character attaches its
recording (content.fill_recording()); FILL does it once for the characters from before that.
"""

from __future__ import annotations

import logging
import sqlite3
import threading
from contextlib import closing
from typing import Any

from . import cedict, db, hsk, resources
from .content import blank, fill_recording, lesson_sql, recording_syllable
from .pinyin import split_tone
from .readings import main_readings


def recording_url(syllable: str, tone: int | None = None) -> str | None:
    name = resources.recording_name(syllable, tone)
    return f"/resources/audio/{name}" if name else None


def dictionary(hanzi: str) -> dict[str, Any]:
    """Readings of one character: [{pinyin, numbered, tone, gloss, short_gloss, audio_url, syllable}]. `main`, for a
    character of the HSK lists: the reading and the meaning its tile shows (readings.py), else None."""
    hanzi = (hanzi or "").strip()
    installed = resources.cedict_db().is_file()
    readings = []
    for r in cedict.lookup(resources.cedict_db(), hanzi) if installed else []:
        base, tone = split_tone(r["numbered"])
        syllable = f"{base}{tone or 5}"
        readings.append(
            {
                "pinyin": r["marked"],
                "numbered": r["numbered"],
                "tone": r["tone"],
                "gloss": r["gloss"],
                "short_gloss": r["short_gloss"],
                "syllable": syllable,
                "audio_url": recording_url(syllable),
            }
        )
    return {
        "hanzi": hanzi,
        "dictionary_installed": installed,
        "audio_installed": bool(resources.audio_files()),
        "strokes_installed": (resources.root() / "strokes").is_dir(),
        "readings": readings,
        "main": main_readings(resources.cedict_db(), [hanzi]).get(hanzi) if hsk.character_level(hanzi) else None,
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


# --------------------------------------------------------------------------- what is still missing
FILLED = "recordings_filled"  # a row of `setting`, in the database so a restored backup knows whether its own fill is done
_NO_AUDIO = "NOT EXISTS (SELECT 1 FROM audio a WHERE a.character_id = ch.id)"


def fillable(conn: sqlite3.Connection) -> list[int]:
    """Characters without audio whose pinyin and tone have a recording in the library."""
    rows = conn.execute(f"SELECT ch.id, ch.pinyin, ch.tone FROM character ch WHERE {_NO_AUDIO} ORDER BY ch.level, {lesson_sql()}")
    return [r["id"] for r in rows.fetchall() if (s := recording_syllable(r["pinyin"], r["tone"])) and resources.recording_name(s)]


def is_filled(conn: sqlite3.Connection) -> bool:
    return conn.execute("SELECT 1 FROM setting WHERE key = ?", (FILLED,)).fetchone() is not None


class FillJob:
    """The recordings of the characters from before they were attached on saving: once for a database, in a background
    thread after the app has started. Each character is a transaction of its own and the job is marked done only at its
    end, so one that is interrupted goes on with the rest at the next start. Done, it never runs again: a recording the
    user removed stays removed."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.left = 0
        self.thread: threading.Thread | None = None

    def start(self) -> bool:
        with self.lock:
            if self.thread and self.thread.is_alive():
                return False
            self.thread = threading.Thread(target=self._work, daemon=True)
            self.thread.start()
            return True

    def _work(self) -> None:
        try:
            with closing(db.connect()) as conn:
                self.run(conn)
        except Exception:  # never in the way of the app: the next start goes on
            logging.getLogger(__name__).exception("Adding the missing recordings stopped; it goes on at the next start")
        finally:
            self.left = 0

    def run(self, conn: sqlite3.Connection) -> None:
        if is_filled(conn) or not resources.audio_files():  # without the library: once it is there
            return
        ids = fillable(conn)
        for n, char_id in enumerate(ids):
            self.left = len(ids) - n
            with db.Tx(conn):
                fill_recording(conn, char_id)
        conn.execute("INSERT OR REPLACE INTO setting(key, value_json) VALUES (?, 'true')", (FILLED,))


FILL = FillJob()


def missing_media(conn: sqlite3.Connection, filling: int = 0) -> dict[str, Any]:
    """`items`: the characters without a recording or a stroke animation that the app cannot complete by itself.
    `filling`: recordings the job is still adding (their characters are not in `items`). `gifs`: the characters and
    objects without a stroke GIF that have stroke data: the browser makes those (frontend media.ts fillGifs())."""
    has_audio, has_strokes = bool(resources.audio_files()), resources.strokes_installed()
    coming = set(fillable(conn)) if filling else set()
    items, gifs = [], []
    for r in conn.execute(
        f"SELECT ch.id, ch.hanzi, ch.pinyin, ch.stroke_gif_path, {_NO_AUDIO} AS silent FROM character ch ORDER BY ch.level, {lesson_sql()}"
    ).fetchall():
        drawn = bool(r["stroke_gif_path"])
        if not drawn and resources.stroke_file(r["hanzi"]):
            gifs.append({"type": "character", "id": r["id"], "glyph": r["hanzi"]})
            drawn = True
        recording = has_audio and bool(r["silent"]) and r["id"] not in coming
        strokes = has_strokes and not drawn
        if recording or strokes:
            items.append({"id": r["id"], "hanzi": r["hanzi"], "pinyin": r["pinyin"], "recording": recording, "strokes": strokes})
    gifs += [
        {"type": "object", "id": r["id"], "glyph": r["glyph"]}
        for r in conn.execute("SELECT id, glyph FROM object WHERE stroke_gif_path IS NULL AND character_id IS NULL ORDER BY id")
        if resources.stroke_file(r["glyph"])
    ]
    return {"audio_installed": has_audio, "strokes_installed": has_strokes, "filling": filling, "gifs": gifs, "items": items}
