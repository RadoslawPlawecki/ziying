"""Levels."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from .. import (
    db,
    reviews,
)
from .common import Data, Int, clock, get_conn

router = APIRouter()


@router.get("/api/levels")
def levels(now=Depends(clock), conn=Depends(get_conn)):
    return reviews.levels_overview(conn, now())


@router.put("/api/levels/{number}")
def put_level(number: Int, body: Data, conn=Depends(get_conn)):
    with db.Tx(conn):
        return reviews.save_level(conn, number, body)
