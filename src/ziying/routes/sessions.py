"""A review: starting it, the next card, answers, Undo and the summary."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import (
    db,
    reviews,
)
from ..settings import get_settings
from .common import Data, Int, clock, get_conn

router = APIRouter()


class SessionIn(BaseModel):
    kinds: list[str] | None = None
    level: Int | None = None  # one level
    level_from: Int | None = None  # a range (either end may be open)
    level_to: Int | None = None
    up_to: Int | None = None  # every level up to N
    mode: str = "due"  # due | overdue | new


class AnswerIn(BaseModel):
    card_id: Int
    rating: Int
    typed_answer: str | None = None  # one-field cards
    typed_keyword: str | None = None  # scene · read / word · read: the keyword (or meaning) typed
    typed_pinyin: str | None = None  # ...and the pinyin typed
    think_ms: Int | None = None
    quiz_mistakes: Int | None = None
    drawing: Literal["guided", "free"] | None = None  # writing cards: the mode when the answer was shown
    source: str | None = None  # how it was rated: click, tap or key:<KeyboardEvent.code>
    answered_at: str | None = None  # when it was rated (reviews.answer_time()): it may arrive late, once the server is back


class RatingIn(BaseModel):
    rating: Int
    source: str | None = None


@router.post("/api/sessions")
def start_session(body: SessionIn, now=Depends(clock), conn=Depends(get_conn)):
    if body.mode not in ("due", "overdue", "new"):
        raise HTTPException(400, "mode must be due, overdue or new")
    for k in body.kinds or []:
        if k not in db.CARD_KINDS:
            raise HTTPException(400, f"unknown card kind {k}")
    return {"session_id": reviews.start_session(conn, body.model_dump(), now())}


@router.get("/api/sessions")
def recent_sessions(limit: Int = 20, conn=Depends(get_conn)):
    return [
        dict(r)
        for r in conn.execute(
            "SELECT s.id, s.started_at, s.ended_at, s.filter_json, COUNT(l.id) AS reviewed, SUM(l.rating > 1) AS recalled, "
            "MAX(l.reviewed_at) AS last_review FROM session s "
            f"JOIN {reviews.ANSWERS} l ON l.session_id = s.id GROUP BY s.id ORDER BY s.started_at DESC LIMIT ?",
            (limit,),
        )
    ]


@router.get("/api/sessions/{sid}/next")
def next_card(sid: Int, after: Int | None = None, now=Depends(clock), conn=Depends(get_conn)):
    """The next card, the phase (reviews | new) and the progress within it; or a transition between the
    phases (card null), or done. `after`: the card just taken out of review, when that came before it, not an answer."""
    try:
        return reviews.session_next(conn, sid, now(), after)
    except KeyError:
        raise HTTPException(404, "no such session")


@router.post("/api/sessions/{sid}/phase")
def start_phase(sid: Int, body: Data, now=Depends(clock), conn=Depends(get_conn)):
    """From the transition screen: go on with the new cards."""
    if body.get("phase") != "new":
        raise HTTPException(400, "phase must be new")
    try:
        reviews.start_new_phase(conn, sid, now())
    except KeyError:
        raise HTTPException(404, "no such session")
    return {"phase": "new"}


@router.post("/api/sessions/{sid}/answer")
def answer(sid: Int, body: AnswerIn, now=Depends(clock), conn=Depends(get_conn)):
    if body.rating not in (1, 2, 3, 4):
        raise HTTPException(400, "rating must be 1-4")
    try:
        stored = reviews.stored_answer(conn, sid, body.card_id, body.rating, body.answered_at)
        if stored:
            return stored
        at = reviews.answer_time(conn, sid, body.card_id, now(), body.answered_at)
        return reviews.answer(
            conn,
            body.card_id,
            body.rating,
            at,
            sid,
            body.typed_answer,
            body.think_ms,
            body.quiz_mistakes,
            body.typed_keyword,
            body.typed_pinyin,
            body.source,
            body.drawing,
        )
    except reviews.RatingNotAllowed as e:
        raise HTTPException(409, str(e))
    except KeyError:
        raise HTTPException(404, "no such card")


@router.post("/api/sessions/{sid}/answers/{log_id}/rating")
def change_rating(sid: Int, log_id: Int, body: RatingIn, now=Depends(clock), conn=Depends(get_conn)):
    """Change a rating given in a session; the answer is the session's new summary."""
    if body.rating not in (1, 2, 3, 4):
        raise HTTPException(400, "rating must be 1-4")
    try:
        reviews.change_rating(conn, sid, log_id, body.rating, now(), body.source)
    except reviews.RatingNotAllowed as e:
        raise HTTPException(409, str(e))
    except KeyError:
        raise HTTPException(404, "no such answer in this session")
    return reviews.session_summary(conn, sid)


@router.post("/api/sessions/{sid}/undo")
def undo(sid: Int, now=Depends(clock), conn=Depends(get_conn)):
    try:
        res = reviews.undo_last(conn, sid)
    except reviews.RatingNotAllowed as e:
        raise HTTPException(409, str(e))
    if res is None:
        raise HTTPException(404, "nothing to undo in this session")
    card = conn.execute("SELECT * FROM card WHERE id = ?", (res["card_id"],)).fetchone()
    return {**res, "card": reviews.card_view(conn, card, get_settings(conn), now(), sid)}


@router.post("/api/sessions/{sid}/end")
def end(sid: Int, now=Depends(clock), conn=Depends(get_conn)):
    new_milestones = reviews.end_session(conn, sid, now())
    return {**reviews.session_summary(conn, sid), "new_milestones": new_milestones}


@router.get("/api/sessions/{sid}/summary")
def summary(sid: Int, conn=Depends(get_conn)):
    try:
        return reviews.session_summary(conn, sid)
    except KeyError:
        raise HTTPException(404, "no such session")
