"""Guests, places and objects: the same five routes for each."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from .. import (
    content,
    resources,
)
from ..settings import get_settings
from .common import Data, Int, get_conn

router = APIRouter()


def _simple_list(entity: str, conn) -> list[dict[str, Any]]:
    table, key, _, _ = content.SIMPLE[entity]
    col = {"guests": "guest_id", "places": "place_id", "objects": "object_id"}[entity]
    kind = table
    if entity == "objects":
        used = "(SELECT COUNT(*) FROM character_object co WHERE co.object_id = t.id)"
        lowest = f"(SELECT MIN(ch.level) FROM character ch WHERE {content.object_characters_sql('t')})"
    else:
        used = f"(SELECT COUNT(*) FROM character ch WHERE ch.{col} = t.id)"
        lowest = f"(SELECT MIN(ch.level) FROM character ch WHERE ch.{col} = t.id)"
    # the level its card is reviewed with: its own, or the lowest level of the characters using it
    category = f"{content.CATEGORY_SQL}, " if entity == "guests" else ""
    extra = f"{category}{used} AS used_by, COALESCE(t.level, {lowest}) AS level_effective, {lowest} AS level_from_characters"
    card_cols = "".join(
        f", (SELECT {field} FROM card c WHERE c.kind = '{kind}' AND c.{col} = t.id) AS {alias}"
        for field, alias in (
            ("id", "card_id"),
            ("state", "card_state"),
            ("suspended", "card_suspended"),
            ("due_at", "card_due_at"),
            ("interval_days", "card_interval"),
            ("last_reviewed_at IS NOT NULL", "reviewed"),
        )
    )
    settings = get_settings(conn)
    days = content.mastered_days(settings)
    strokes_dir = resources.root() / "strokes"
    strokes_installed = entity == "objects" and strokes_dir.is_dir() and any(strokes_dir.iterdir())
    rows = []
    # lesson order: by the first character that uses the item (level, then its position in the level);
    # items no character uses yet come last
    # (a linked object also counts as used by its own character); then by key
    link = {
        "guest": "FROM character ch WHERE ch.guest_id = t.id",
        "place": "FROM character ch WHERE ch.place_id = t.id",
        "object": f"FROM character ch WHERE {content.object_characters_sql('t')}",
    }[table]
    lesson = f"(SELECT MIN(ch.level * 1000000000 + {content.LESSON_SQL}) {link})"
    for r in conn.execute(f"SELECT t.*, {extra}{card_cols} FROM {table} t ORDER BY {lesson} IS NULL, {lesson}, t.{key}"):
        d = dict(r)
        d["missing"] = json.loads(d["missing"]) if d["missing"] else []
        d["status"] = content.item_status(
            {"state": d["card_state"], "suspended": d["card_suspended"], "interval_days": d["card_interval"]}, days, missing=bool(d["missing"])
        )
        d["reviewed"] = bool(d["reviewed"])  # its card has a history
        if entity == "places":
            d["spots"] = content.spots(conn, d["id"], with_characters=True)
        if entity == "objects":
            d.update(content.linked_character(conn, r))
            # can a stroke-order GIF be made? None when the stroke data is not installed at all
            d["has_stroke_data"] = (resources.stroke_file(d["glyph"]) is not None) if strokes_installed else None
        rows.append(d)
    return rows


def one_item(entity: str, conn, iid: int) -> dict[str, Any]:
    if entity == "guests":
        return content.guest_row(conn, iid)
    if entity == "places":
        return content.place_row(conn, iid, with_characters=True)
    return content.object_row(conn, iid)


for entity in ("guests", "places", "objects"):

    def make_routes(entity: str):
        table = content.SIMPLE[entity][0]

        @router.get(f"/api/content/{entity}", name=f"list_{entity}")
        def list_items(conn=Depends(get_conn)):
            return _simple_list(entity, conn)

        @router.get(f"/api/content/{entity}/{{item_id}}", name=f"get_{entity}")
        def get_item(item_id: Int, conn=Depends(get_conn)):
            row = one_item(entity, conn, item_id)
            if row is None:
                raise HTTPException(404, "not found")
            col = {"guests": "guest_id", "places": "place_id", "objects": "object_id"}[entity]
            row["used_by"] = content.characters_using(conn, col, item_id)
            card = conn.execute(f"SELECT id, state, suspended, due_at, interval_days FROM card WHERE {col} = ?", (item_id,)).fetchone()
            row.update(
                card_id=card["id"] if card else None,
                card_state=card["state"] if card else None,
                card_suspended=card["suspended"] if card else None,
                card_due_at=card["due_at"] if card else None,
                card_interval=card["interval_days"] if card else None,
                status=content.item_status(dict(card) if card else None, content.mastered_days(get_settings(conn)), missing=bool(row.get("missing"))),
            )
            return row

        @router.post(f"/api/content/{entity}", name=f"create_{entity}")
        def create_item(body: Data, conn=Depends(get_conn)):
            return one_item(entity, conn, content.save_simple(conn, entity, body))

        @router.put(f"/api/content/{entity}/{{item_id}}", name=f"update_{entity}")
        def update_item(item_id: Int, body: Data, conn=Depends(get_conn)):
            if conn.execute(f"SELECT 1 FROM {table} WHERE id = ?", (item_id,)).fetchone() is None:
                raise HTTPException(404, "not found")
            content.save_simple(conn, entity, body, item_id)
            return one_item(entity, conn, item_id)

        @router.delete(f"/api/content/{entity}/{{item_id}}", name=f"delete_{entity}")
        def delete_item(item_id: Int, conn=Depends(get_conn)):
            content.delete_item(conn, entity, item_id)
            return {"deleted": item_id}

    make_routes(entity)
