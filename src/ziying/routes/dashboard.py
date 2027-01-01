"""The Dashboard: its tiles, the forecast, the days of the Activity tile."""

from __future__ import annotations

from datetime import date as date_type

from fastapi import APIRouter, Depends, HTTPException

from .. import (
    content,
    reviews,
)
from ..settings import get_settings
from .common import Int, clock, get_conn

router = APIRouter()


@router.get("/api/dashboard")
def dashboard(now=Depends(clock), conn=Depends(get_conn)):
    return reviews.dashboard(conn, now())


@router.get("/api/forecast")
def get_forecast(days: Int = 14, now=Depends(clock), conn=Depends(get_conn)):
    if not 1 <= days <= reviews.FORECAST_MAX_DAYS:
        raise HTTPException(400, f"days must be between 1 and {reviews.FORECAST_MAX_DAYS}")
    return reviews.forecast(conn, get_settings(conn), now(), days)


@router.get("/api/activity/day")
def get_activity_day(date: date_type, conn=Depends(get_conn)):
    """The cards reviewed on one study day (a square of the Activity tile)."""
    if not 1971 <= date.year <= 2999:  # what every system can turn into local time
        raise HTTPException(400, "There is no such day")
    return reviews.reviewed_on(conn, get_settings(conn), date)


@router.get("/api/activity/new-this-week")
def get_new_this_week(now=Depends(clock), conn=Depends(get_conn)):
    """The characters first reviewed in the last 7 days: the Dashboard tile's, for its panel."""
    return reviews.new_this_week(conn, get_settings(conn), now())


@router.get("/api/forecast/day")
def get_forecast_day(offset: Int = 0, now=Depends(clock), conn=Depends(get_conn)):
    """The review cards due on one day of the forecast."""
    return reviews.due_on(conn, get_settings(conn), now(), offset)


@router.post("/api/milestones/{key}/dismiss")
def dismiss_milestone(key: str, conn=Depends(get_conn)):
    conn.execute("UPDATE milestone SET dismissed = 1 WHERE key = ?", (key,))
    return {"dismissed": key}


@router.get("/api/needs-attention")
def needs_attention(conn=Depends(get_conn)):
    return content.needs_attention(conn)
