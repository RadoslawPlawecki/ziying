"""Recordings and the dictionary of the downloaded data, and what is missing."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from .. import (
    content,
    pronounce,
)
from .common import get_conn

router = APIRouter()


@router.get("/api/dictionary/{hanzi}")
def dictionary(hanzi: str):
    return pronounce.dictionary(hanzi)


@router.get("/api/recording")
def recording(pinyin: str | None = None, tone: str | None = None):
    return pronounce.recording_for(pinyin, content.normalize_tone(tone) if tone else None)


@router.get("/api/missing-media")
def missing_media(conn=Depends(get_conn)):
    return pronounce.missing_media(conn, pronounce.FILL.left)
