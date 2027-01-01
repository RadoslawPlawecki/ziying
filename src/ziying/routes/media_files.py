"""Recordings and pictures: uploading, deleting, and serving them from the data folder."""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from .. import (
    content,
    db,
    media,
    resources,
)
from .common import Int, file_in, get_conn

router = APIRouter()


@router.post("/api/media")
async def upload_media(
    file: UploadFile = File(...),
    kind: str = Form(...),  # audio | sketch | stroke
    character_id: Int | None = Form(None),
    object_id: Int | None = Form(None),
    label: str | None = Form(None),
    conn=Depends(get_conn),
):
    if kind not in ("audio", "sketch", "stroke"):
        raise HTTPException(400, "kind must be audio, sketch or stroke")
    if (character_id is None) == (object_id is None):
        raise HTTPException(400, "give character_id or object_id")
    if object_id is not None and kind != "stroke":
        raise HTTPException(400, "objects have a stroke GIF only")
    table, iid = ("character", character_id) if character_id is not None else ("object", object_id)
    row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (iid,)).fetchone()
    if row is None:
        raise HTTPException(404, f"no such {table}")
    if table == "object" and row["character_id"]:  # a linked object shares its character's GIF
        table, iid = "character", row["character_id"]
    raw = await file.read()
    rel = media.place_for(kind, file.filename, raw)
    dest = db.media_dir() / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(raw)
    if kind == "audio":  # your own recording replaces the attached one
        content.remove_audio(conn, iid)
        conn.execute("INSERT INTO audio(character_id, path, label, source) VALUES (?, ?, ?, 'user')", (iid, rel, label))
    else:
        column = "sketch_path" if kind == "sketch" else "stroke_gif_path"
        conn.execute(f"UPDATE {table} SET {column} = ? WHERE id = ?", (rel, iid))
    return content.object_row(conn, object_id) if object_id is not None else content.character_full(conn, iid)


@router.delete("/api/content/audio/{audio_id}")
def delete_audio(audio_id: Int, conn=Depends(get_conn)):
    conn.execute("DELETE FROM audio WHERE id = ?", (audio_id,))
    return {"deleted": audio_id}


@router.get("/media/{path:path}")
def media_file(path: str):
    return media.response(file_in(db.media_dir(), path))


@router.get("/resources/{path:path}")
def resource_file(path: str):
    if not (path.startswith("audio/") or path.startswith("strokes/")):
        raise HTTPException(404, "not found")
    return media.response(file_in(resources.root(), path))
