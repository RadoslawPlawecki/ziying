"""The user's own guest categories: a name and an order, and each guest is in one or in none. None is given with the app.

Names differ by more than capitals. Deleting one keeps its guests, without a category, and can be undone (`restore()`).
"""

from __future__ import annotations

import sqlite3
import unicodedata
from collections.abc import Iterable
from typing import Any

from . import db

MAX_NAME = 30
MAX_CATEGORIES = 12

# Up to 0.9 there were four categories with fixed keys, in this order; the last one's name was a setting. Only for what that
# version wrote: its database (`from_fixed()`), its exports and its import files.
OLD_NAMES = {"male": "Male", "female": "Female", "fictional": "Fictional", "custom": "Custom"}
OLD_SETTING = "guest_custom_category_label"


class BadName(ValueError):
    """A name that can't be used; `field` puts the message under the field it was typed in."""

    field = "name"


def same(name: str) -> str:
    return unicodedata.normalize("NFC", name).casefold()


def clean(name: Any) -> str:
    return " ".join(unicodedata.normalize("NFC", str(name or "")).split())


def listed(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    """In their order, each with how many guests it has."""
    return [
        dict(r)
        for r in conn.execute(
            "SELECT c.id, c.name, (SELECT COUNT(*) FROM guest g WHERE g.category_id = c.id) AS guests FROM guest_category c ORDER BY c.position, c.id"
        )
    ]


def find(conn: sqlite3.Connection, name: Any) -> int | None:
    key = same(clean(name))
    return next((r[0] for r in conn.execute("SELECT id, name FROM guest_category") if same(r[1]) == key), None)


def _checked(conn: sqlite3.Connection, name: Any, item_id: int | None = None) -> str:
    name = clean(name)
    if not name:
        raise BadName("Type a name")
    if len(name) > MAX_NAME:
        raise BadName(f"Use at most {MAX_NAME} characters")
    if find(conn, name) not in (None, item_id):
        raise BadName(f"You already have a category called {name}")
    return name


def _next_position(conn: sqlite3.Connection) -> int:
    return conn.execute("SELECT COALESCE(MAX(position), 0) + 1 FROM guest_category").fetchone()[0]


def create(conn: sqlite3.Connection, name: Any) -> dict[str, Any]:
    with db.Tx(conn):
        name = _checked(conn, name)
        if conn.execute("SELECT COUNT(*) FROM guest_category").fetchone()[0] >= MAX_CATEGORIES:
            raise BadName(f"You can have at most {MAX_CATEGORIES} categories")
        item_id = conn.execute("INSERT INTO guest_category(name, position) VALUES (?, ?)", (name, _next_position(conn))).lastrowid
    return {"id": item_id, "name": name, "guests": 0}


def rename(conn: sqlite3.Connection, item_id: int, name: Any) -> None:
    with db.Tx(conn):
        if conn.execute("SELECT 1 FROM guest_category WHERE id = ?", (item_id,)).fetchone() is None:
            raise KeyError(item_id)
        conn.execute("UPDATE guest_category SET name = ? WHERE id = ?", (_checked(conn, name, item_id), item_id))


def delete(conn: sqlite3.Connection, item_id: int) -> dict[str, Any]:
    """What was deleted, whole: `restore()` takes it back."""
    with db.Tx(conn):
        row = conn.execute("SELECT id, name, position FROM guest_category WHERE id = ?", (item_id,)).fetchone()
        if row is None:
            raise KeyError(item_id)
        guests = [r[0] for r in conn.execute("SELECT id FROM guest WHERE category_id = ? ORDER BY id", (item_id,))]
        conn.execute("DELETE FROM guest_category WHERE id = ?", (item_id,))  # its guests: ON DELETE SET NULL
    return {**dict(row), "guest_ids": guests}


def restore(conn: sqlite3.Connection, name: str, position: int, guest_ids: Iterable[int]) -> dict[str, Any]:
    """Undo of `delete()`: the category at its place, with its guests; one that got another category since keeps that."""
    with db.Tx(conn):
        item_id = create(conn, name)["id"]
        conn.execute("UPDATE guest_category SET position = ? WHERE id = ?", (position, item_id))
        for guest_id in guest_ids:
            conn.execute("UPDATE guest SET category_id = ? WHERE id = ? AND category_id IS NULL", (item_id, guest_id))
    return next(c for c in listed(conn) if c["id"] == item_id)


def for_import(conn: sqlite3.Connection, name: Any, custom: str | None = None) -> tuple[int, str | None]:
    """(id, name when it is new) of the category a file names. `custom`: what an old full export calls its fourth one."""
    name = clean(name)
    if name in OLD_NAMES:
        name = (custom if name == "custom" else None) or OLD_NAMES[name]
    found = find(conn, name)
    if found is not None:
        return found, None
    made = create(conn, name)
    return made["id"], made["name"]


def from_fixed(used: Iterable[str], custom: str | None) -> dict[str, str]:
    """{old key: name} of the fixed categories that have guests, in their old order. The names stay as they were shown."""
    names = {**OLD_NAMES, "custom": clean(custom) or OLD_NAMES["custom"]}
    used = set(used)
    return {k: names[k] for k in OLD_NAMES if k in used}


def rows_from_fixed(names: dict[str, str]) -> tuple[list[tuple[int, str, int]], dict[str, int]]:
    """The rows of guest_category for them, and which id each old key has now (two of the same name become one)."""
    rows: list[tuple[int, str, int]] = []
    ids: dict[str, int] = {}
    for key, name in names.items():
        at = next((r[0] for r in rows if same(r[1]) == same(name)), None)
        if at is None:
            at = len(rows) + 1
            rows.append((at, name, at))
        ids[key] = at
    return rows, ids
