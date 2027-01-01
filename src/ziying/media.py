"""The files of `media/` and `resources/`: what may be uploaded, under which name it is kept, and as what it is sent.

An upload is known by its extension and its first bytes together. What is sent has its type from TYPES alone, never guessed: a file of
any other kind, one that is there already too, is only ever downloaded.
"""

from __future__ import annotations

import re
import uuid
from pathlib import Path, PurePosixPath

from fastapi.responses import FileResponse

TYPES = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".opus": "audio/ogg",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
    ".webm": "audio/webm",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".json": "application/json",  # stroke data
}
OGG, JPEG, GIF = rb"OggS", rb"\xff\xd8\xff", rb"GIF8[79]a"
# a new kind of upload needs both: its extension and the first bytes its files have
UPLOADS: dict[str, dict[str, bytes]] = {
    "audio": {
        ".mp3": rb"ID3|\xff[\xe2-\xe7\xf2-\xf7\xfa-\xff]",
        ".wav": rb"RIFF....WAVE",
        ".ogg": OGG,
        ".oga": OGG,
        ".opus": OGG,
        ".m4a": rb"....ftyp",
        ".aac": rb"ID3|ADIF|\xff[\xf0\xf1\xf8\xf9]",
        ".flac": rb"fLaC",
        ".webm": rb"\x1a\x45\xdf\xa3",
    },
    "sketch": {".png": rb"\x89PNG\r\n\x1a\n", ".jpg": JPEG, ".jpeg": JPEG, ".gif": GIF, ".webp": rb"RIFF....WEBP"},
    "stroke": {".gif": GIF},
}
FOLDERS = {"audio": "audio", "sketch": "sketches", "stroke": "strokes"}
REFUSED = {
    "audio": "Choose a recording: an MP3, WAV, OGG, Opus, M4A, AAC, FLAC or WebM file",
    "sketch": "Choose a picture: a PNG, JPG, GIF or WebP file",
    "stroke": "The stroke-order animation must be a GIF file",
}
UNSAFE = re.compile(r"[^A-Za-z0-9._-]+")


def place_for(kind: str, filename: str | None, raw: bytes) -> str:
    """Where an upload goes, as a path in media/: a name of its own in the folder of its kind, with what is left of the one it came
    with. ValueError for a file that is not of this kind."""
    name = re.split(r"[/\\]", filename or "")[-1]
    ext = PurePosixPath(name).suffix.lower()
    first = UPLOADS[kind].get(ext)
    if first is None or not re.match(first, raw[:32], re.S):
        raise ValueError(REFUSED[kind])
    stem = UNSAFE.sub("_", name[: -len(ext)])[-70:]
    return f"{FOLDERS[kind]}/{uuid.uuid4().hex[:8]}-{stem}{ext}"


def response(file: Path) -> FileResponse:
    kind = TYPES.get(file.suffix.lower())
    if kind is None:
        return FileResponse(file, media_type="application/octet-stream", filename=file.name)
    return FileResponse(file, media_type=kind)
