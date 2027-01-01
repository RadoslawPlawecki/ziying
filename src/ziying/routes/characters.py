"""Characters: the list with its filters, one, saving and deleting."""

from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException

from .. import (
    content,
    hsk,
    reviews,
)
from ..settings import get_settings
from .common import Data, Int, clock, get_conn

router = APIRouter()


CHARACTER_STATUS = ("attention", "suspended", "mastered", "learning", "new", "review")


@router.get("/api/content/characters")
def list_characters(
    level: Int | None = None,
    q: str | None = None,
    tone: Int | None = None,
    guest_id: Int | None = None,
    place_id: Int | None = None,
    object_id: Int | None = None,
    status: str | None = None,
    audio: bool | None = None,
    gif: bool | None = None,
    min_misses: Int | None = None,
    now=Depends(clock),
    conn=Depends(get_conn),
):
    """Characters, filtered. `status`: attention (incomplete), suspended (no card in review), mastered,
    learning (a card in (re)learning), new (no card started yet) or review (the rest). `misses`: Incorrect
    answers on the character's cards in the last 30 days (`min_misses` keeps those with at least that many)."""
    if status is not None and status not in CHARACTER_STATUS:
        raise HTTPException(400, f"status must be one of {', '.join(CHARACTER_STATUS)}")
    inner = (
        "SELECT ch.id, ch.hanzi, ch.keyword, ch.pinyin, ch.tone, ch.level, ch.lesson_order, ch.missing, "
        "ch.guest_id, ch.place_id, g.initial AS guest, g.name AS guest_name, p.final AS place, p.name AS place_name, sp.name AS spot, "
        "(SELECT COUNT(*) FROM audio a WHERE a.character_id = ch.id) AS audio_count, "
        "(SELECT a.path FROM audio a WHERE a.character_id = ch.id ORDER BY a.id LIMIT 1) AS audio_path, "
        "ch.stroke_gif_path IS NOT NULL AS has_gif, "
        "(SELECT group_concat(o.glyph, ' ') FROM (SELECT o.glyph FROM character_object co JOIN object o ON o.id = co.object_id "
        "  WHERE co.character_id = ch.id ORDER BY co.position) o) AS objects, "
        "(SELECT group_concat(co.object_id, ',') FROM (SELECT object_id FROM character_object co "
        "  WHERE co.character_id = ch.id ORDER BY co.position) co) AS object_ids, "
        "EXISTS (SELECT 1 FROM card k WHERE k.character_id = ch.id AND k.last_reviewed_at IS NOT NULL) AS reviewed, "
        f"{content.CHARACTER_STATUS_SQL} AS status, {reviews.MISSES_SQL} AS misses "
        "FROM character ch LEFT JOIN guest g ON g.id = ch.guest_id LEFT JOIN place p ON p.id = ch.place_id "
        "LEFT JOIN spot sp ON sp.place_id = ch.place_id AND sp.tone = ch.tone"
    )
    where, args = [], [reviews.misses_since(get_settings(conn), now())]
    if min_misses is not None:
        where.append("x.misses >= ?")
        args.append(min_misses)
    for col, val in (("level", level), ("tone", tone), ("guest_id", guest_id), ("place_id", place_id), ("status", status)):
        if val is not None:
            where.append(f"x.{col} = ?")
            args.append(val)
    if object_id is not None:
        where.append("EXISTS (SELECT 1 FROM character_object co WHERE co.character_id = x.id AND co.object_id = ?)")
        args.append(object_id)
    if audio is not None:
        where.append("x.audio_count > 0" if audio else "x.audio_count = 0")
    if gif is not None:
        where.append("x.has_gif" if gif else "NOT x.has_gif")
    if q:
        where.append("(x.hanzi LIKE ? OR x.keyword LIKE ? OR x.pinyin LIKE ?)")
        args += [f"%{q.strip()}%"] * 3
    sql = f"SELECT * FROM ({inner}) x" + (f" WHERE {' AND '.join(where)}" if where else "")
    sql += f" ORDER BY x.level, {content.lesson_sql('x')}"
    rows = []
    for r in conn.execute(sql, args):
        d = dict(r)
        d["missing"] = json.loads(d["missing"]) if d["missing"] else []
        d["audio_url"] = content.media_url(d.pop("audio_path"))  # the row's play button
        d["reviewed"] = bool(d["reviewed"])  # its history has something to show
        d["hsk"] = hsk.character_level(d["hanzi"])
        rows.append(d)
    return rows


@router.get("/api/content/characters/{char_id}")
def get_character(char_id: Int, conn=Depends(get_conn)):
    ch = content.character_full(conn, char_id)
    if ch is None:
        raise HTTPException(404, "no such character")
    ch["other_readings"] = reviews.character_readings(conn, ch["hanzi"])
    return ch


@router.post("/api/content/characters")
def create_character(body: Data, conn=Depends(get_conn)):
    return get_character(content.save_character(conn, body), conn)


@router.put("/api/content/characters/{char_id}")
def update_character(char_id: Int, body: Data, conn=Depends(get_conn)):
    if conn.execute("SELECT 1 FROM character WHERE id = ?", (char_id,)).fetchone() is None:
        raise HTTPException(404, "no such character")
    content.save_character(conn, body, char_id)
    return get_character(char_id, conn)


@router.delete("/api/content/characters/{char_id}")
def delete_character(char_id: Int, with_object: bool = False, conn=Depends(get_conn)):
    content.delete_character(conn, char_id, with_object)
    return {"deleted": char_id}
