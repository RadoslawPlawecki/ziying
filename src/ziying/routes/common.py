"""What the routes share: the connection, the clock, the types of a request, and the files they may send."""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Iterator
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any

from fastapi import HTTPException, Request
from pydantic import AfterValidator, BaseModel

from .. import checks, db, paths

Int = Annotated[int, AfterValidator(checks.int64)]  # every whole number of a request: one that SQLite can hold
Data = Annotated[dict[str, Any], AfterValidator(checks.plain)]  # a body whose fields are checked where they are used (checks.py)


class ConfirmIn(BaseModel):
    confirm: bool = False


def get_conn() -> Iterator[sqlite3.Connection]:
    conn = db.connect()
    try:
        yield conn
    finally:
        conn.close()


def clock(request: Request) -> Callable[[], datetime]:
    """The app's clock, which the tests replace: a route takes `now=Depends(clock)` and calls it."""
    return request.app.state.clock


def checked(path: str) -> str:
    try:
        return paths.relative(path)
    except paths.BadPath:
        raise HTTPException(404, "not found") from None


def file_in(root: Path, path: str) -> Path:
    found = paths.inside(root, path)
    if found is None:
        raise HTTPException(404, "not found")
    return found
