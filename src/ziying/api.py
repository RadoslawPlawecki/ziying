"""HTTP API (FastAPI) and static file serving for the review UI."""

from __future__ import annotations

import json
import sqlite3
import threading
from collections.abc import Callable, Iterator
from contextlib import closing
from datetime import UTC, datetime, timedelta
from datetime import date as date_type
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import AfterValidator, BaseModel
from starlette._utils import get_route_path
from starlette.concurrency import run_in_threadpool
from starlette.types import Receive, Scope, Send

from . import (
    __version__,
    about,
    backup,
    cedict,
    checks,
    content,
    db,
    guest_categories,
    hsk,
    importer,
    labels,
    media,
    paths,
    pronounce,
    readings,
    resources,
    reviews,
)
from .request_layer import RequestLayer
from .scheduler import DEFAULT_PARAMS, PARAM_DOCS, available
from .settings import get_settings, update_settings

STATIC_DIR = Path(__file__).parent / "static"
LICENSES_DIR = Path(__file__).parent / "licenses"


Int = Annotated[int, AfterValidator(checks.int64)]  # every whole number of a request: one that SQLite can hold
Data = Annotated[dict[str, Any], AfterValidator(checks.plain)]  # a body whose fields are checked where they are used (checks.py)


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


class SuspendIn(BaseModel):
    suspended: bool


class LinkIn(BaseModel):
    character_id: Int
    stroke_gif_path: str | None = None  # the object's own, from before it was unlinked


class SuspendCardsIn(BaseModel):
    card_ids: list[Int]
    suspended: bool


class CategoryIn(BaseModel):
    name: str


class CategoryBackIn(CategoryIn):
    position: Int
    guest_ids: list[Int] = []


class HideWord(BaseModel):
    text: str
    hidden: bool = True


class ConfirmIn(BaseModel):
    confirm: bool = False


IDEMPOTENCY_HEADER = "Idempotency-Key"
IDEMPOTENCY_KEEP = timedelta(hours=24)
WRITES = {"POST", "PUT", "PATCH", "DELETE"}


def install_idempotency(app: FastAPI, now: Callable[[], datetime]) -> None:
    """A write that carries an `Idempotency-Key` header runs once: a repeat of the key gets the stored answer (same
    status and body) instead of writing again, and one that arrives while the first still runs waits for it. Answers
    of 5xx are not kept, so a failed write can be sent again. Keys older than a day are dropped."""
    # one lock per key while a request with it runs; a thread lock, taken in a worker thread, so it holds across event
    # loops (the test client runs each request in a loop of its own)
    locks: dict[str, list] = {}  # key -> [lock, users]
    guard = threading.Lock()

    def take(key: str) -> list:
        with guard:
            entry = locks.setdefault(key, [threading.Lock(), 0])
            entry[1] += 1
        entry[0].acquire()
        return entry

    def give(key: str, entry: list) -> None:
        entry[0].release()
        with guard:
            entry[1] -= 1
            if entry[1] == 0 and locks.get(key) is entry:
                del locks[key]

    def stored(key: str):
        with closing(db.connect()) as c:
            return c.execute("SELECT method, path, status, media_type, body FROM idempotency WHERE key = ?", (key,)).fetchone()

    def store(key: str, method: str, path: str, status: int, media_type: str | None, body: bytes) -> None:
        t = now()
        with closing(db.connect()) as c:
            if "idempotency" not in db.tables(c):  # a restore just replaced the database: nothing to keep it in
                return
            with db.Tx(c):
                c.execute("DELETE FROM idempotency WHERE created_at < ?", (content.iso(t - IDEMPOTENCY_KEEP),))
                c.execute(
                    "INSERT OR REPLACE INTO idempotency(key, method, path, status, media_type, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (key, method, path, status, media_type, body, content.iso(t)),
                )

    @app.middleware("http")
    async def idempotent(request: Request, call_next):
        key = request.headers.get(IDEMPOTENCY_HEADER)
        if request.method not in WRITES or not key:
            return await call_next(request)
        if len(key) > 200:
            return JSONResponse(status_code=400, content={"detail": f"{IDEMPOTENCY_HEADER} is too long"})
        path = request.url.path + (f"?{request.url.query}" if request.url.query else "")
        entry = await run_in_threadpool(take, key)
        try:
            row = await run_in_threadpool(stored, key)
            if row is not None:
                if (row[0], row[1]) != (request.method, path):
                    return JSONResponse(status_code=422, content={"detail": f"{IDEMPOTENCY_HEADER} was used for another request"})
                return Response(content=row[4], status_code=row[2], media_type=row[3], headers={"Idempotent-Replay": "true"})
            response = await call_next(request)
            body = b"".join([chunk async for chunk in response.body_iterator])
            if response.status_code < 500:
                await run_in_threadpool(store, key, request.method, path, response.status_code, response.headers.get("content-type"), body)
            headers = {k: v for k, v in response.headers.items() if k.lower() != "content-length"}
            return Response(content=body, status_code=response.status_code, headers=headers)
        finally:
            give(key, entry)


def checked(path: str) -> str:
    try:
        return paths.relative(path)
    except paths.BadPath:
        raise HTTPException(404, "not found") from None


class Assets(StaticFiles):
    def get_path(self, scope: Scope) -> str:
        checked(get_route_path(scope).removeprefix("/"))
        return super().get_path(scope)


class App(FastAPI):
    """Every request goes through the request layer first, and every answer leaves through it: also the one to a fault of our own,
    which Starlette makes outside everything added with add_middleware()."""

    def __init__(self, **kw: Any) -> None:
        super().__init__(**kw)
        self.requests = RequestLayer(super().__call__, STATIC_DIR / "index.html")

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        await self.requests(scope, receive, send)


def create_app(clock: Callable[[], datetime] | None = None) -> FastAPI:
    # no pages with the API's documentation: they load their scripts from other servers
    app = App(title="Ziying 字影", version=__version__, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.clock = clock or (lambda: datetime.now(UTC))
    db.ensure_layout()
    with closing(db.connect()) as c:  # closing(): `with conn` alone would leave the file open
        db.init_db(c)
        with db.Tx(c):
            content.sync_cards(c)

    def get_conn() -> Iterator[sqlite3.Connection]:
        conn = db.connect()
        try:
            yield conn
        finally:
            conn.close()

    def now() -> datetime:
        return app.state.clock()

    install_idempotency(app, now)

    @app.exception_handler(content.Incomplete)
    async def incomplete(_: Request, exc: content.Incomplete):
        return JSONResponse(status_code=400, content={"detail": str(exc), "missing": exc.fields, "problems": [m for _, m in exc.problems]})

    @app.exception_handler(ValueError)
    async def value_error(_: Request, exc: ValueError):
        field = getattr(exc, "field", None)  # content.FieldError: the field it is about
        return JSONResponse(status_code=400, content={"detail": str(exc), **({"field": field} if field else {})})

    @app.exception_handler(RequestValidationError)
    async def unusable(_: Request, exc: RequestValidationError):
        return JSONResponse(status_code=400, content={"detail": checks.sentence(exc.errors()[0])})

    @app.exception_handler(sqlite3.IntegrityError)
    async def integrity_error(_: Request, exc: sqlite3.IntegrityError):
        msg = str(exc)
        field = None
        if "UNIQUE" in msg:
            column = msg.split(":")[-1].strip()  # "object.glyph"
            field = column.split(".")[-1].split(",")[0].strip() or None
            table = column.split(".")[0]
            if field and "," not in column:
                # "There is already an object with this glyph": readable under the field that caused it
                article = "an" if table[:1] in "aeiou" else "a"
                msg = f"There is already {article} {table} with this {field.replace('_', ' ')}"
            else:
                msg = "That key already exists (" + column + ")"
        return JSONResponse(status_code=409, content={"detail": msg, **({"field": field} if field else {})})

    # ------------------------------------------------------------------ dashboard, progress
    @app.get("/api/dashboard")
    def dashboard(conn=Depends(get_conn)):
        return reviews.dashboard(conn, now())

    @app.get("/api/forecast")
    def get_forecast(days: Int = 14, conn=Depends(get_conn)):
        if not 1 <= days <= reviews.FORECAST_MAX_DAYS:
            raise HTTPException(400, f"days must be between 1 and {reviews.FORECAST_MAX_DAYS}")
        return reviews.forecast(conn, get_settings(conn), now(), days)

    @app.get("/api/activity/day")
    def get_activity_day(date: date_type, conn=Depends(get_conn)):
        """The cards reviewed on one study day (a square of the Activity tile)."""
        if not 1971 <= date.year <= 2999:  # what every system can turn into local time
            raise HTTPException(400, "There is no such day")
        return reviews.reviewed_on(conn, get_settings(conn), date)

    @app.get("/api/activity/new-this-week")
    def get_new_this_week(conn=Depends(get_conn)):
        """The characters first reviewed in the last 7 days: the Dashboard tile's, for its panel."""
        return reviews.new_this_week(conn, get_settings(conn), now())

    @app.get("/api/forecast/day")
    def get_forecast_day(offset: Int = 0, conn=Depends(get_conn)):
        """The review cards due on one day of the forecast."""
        return reviews.due_on(conn, get_settings(conn), now(), offset)

    @app.post("/api/milestones/{key}/dismiss")
    def dismiss_milestone(key: str, conn=Depends(get_conn)):
        conn.execute("UPDATE milestone SET dismissed = 1 WHERE key = ?", (key,))
        return {"dismissed": key}

    @app.get("/api/needs-attention")
    def needs_attention(conn=Depends(get_conn)):
        return content.needs_attention(conn)

    # ------------------------------------------------------------------ sessions
    @app.post("/api/sessions")
    def start_session(body: SessionIn, conn=Depends(get_conn)):
        if body.mode not in ("due", "overdue", "new"):
            raise HTTPException(400, "mode must be due, overdue or new")
        for k in body.kinds or []:
            if k not in db.CARD_KINDS:
                raise HTTPException(400, f"unknown card kind {k}")
        return {"session_id": reviews.start_session(conn, body.model_dump(), now())}

    @app.get("/api/sessions")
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

    @app.get("/api/sessions/{sid}/next")
    def next_card(sid: Int, after: Int | None = None, conn=Depends(get_conn)):
        """The next card, the phase (reviews | new) and the progress within it; or a transition between the
        phases (card null), or done. `after`: the card just taken out of review, when that came before it, not an answer."""
        try:
            return reviews.session_next(conn, sid, now(), after)
        except KeyError:
            raise HTTPException(404, "no such session")

    @app.post("/api/sessions/{sid}/phase")
    def start_phase(sid: Int, body: Data, conn=Depends(get_conn)):
        """From the transition screen: go on with the new cards."""
        if body.get("phase") != "new":
            raise HTTPException(400, "phase must be new")
        try:
            reviews.start_new_phase(conn, sid, now())
        except KeyError:
            raise HTTPException(404, "no such session")
        return {"phase": "new"}

    @app.post("/api/sessions/{sid}/answer")
    def answer(sid: Int, body: AnswerIn, conn=Depends(get_conn)):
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

    @app.post("/api/sessions/{sid}/answers/{log_id}/rating")
    def change_rating(sid: Int, log_id: Int, body: RatingIn, conn=Depends(get_conn)):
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

    @app.post("/api/sessions/{sid}/undo")
    def undo(sid: Int, conn=Depends(get_conn)):
        try:
            res = reviews.undo_last(conn, sid)
        except reviews.RatingNotAllowed as e:
            raise HTTPException(409, str(e))
        if res is None:
            raise HTTPException(404, "nothing to undo in this session")
        card = conn.execute("SELECT * FROM card WHERE id = ?", (res["card_id"],)).fetchone()
        return {**res, "card": reviews.card_view(conn, card, get_settings(conn), now(), sid)}

    @app.post("/api/sessions/{sid}/end")
    def end(sid: Int, conn=Depends(get_conn)):
        new_milestones = reviews.end_session(conn, sid, now())
        return {**reviews.session_summary(conn, sid), "new_milestones": new_milestones}

    @app.get("/api/sessions/{sid}/summary")
    def summary(sid: Int, conn=Depends(get_conn)):
        try:
            return reviews.session_summary(conn, sid)
        except KeyError:
            raise HTTPException(404, "no such session")

    # ------------------------------------------------------------------ cards
    @app.get("/api/cards/{card_id}/answer")
    def card_answer(card_id: Int, conn=Depends(get_conn)):
        """The answer side of a card, with the audio and stroke GIF to play on reveal."""
        try:
            return reviews.answer_view(conn, card_id)
        except KeyError:
            raise HTTPException(404, "no such card")

    @app.get("/api/cards/{card_id}/strokes")
    def card_strokes(card_id: Int, conn=Depends(get_conn)):
        """Stroke data for the writing quiz, without naming the character in the URL."""
        card = conn.execute("SELECT * FROM card WHERE id = ?", (card_id,)).fetchone()
        glyph = reviews.quiz_glyph(conn, card) if card else None
        f = resources.stroke_file(glyph) if glyph else None
        if f is None:
            raise HTTPException(404, "no stroke data for this card")
        return FileResponse(f, media_type="application/json")

    @app.post("/api/cards/{card_id}/suspend")
    def suspend(card_id: Int, body: SuspendIn, conn=Depends(get_conn)):
        reviews.set_suspended(conn, card_id, body.suspended)
        card = conn.execute("SELECT * FROM card WHERE id = ?", (card_id,)).fetchone()
        return {"card_id": card_id, "suspended": body.suspended, "title": content.card_title(conn, card) if card else None}

    ITEM_COLUMN = {"characters": "character_id", "guests": "guest_id", "places": "place_id", "objects": "object_id", "words": "word_id"}

    @app.post("/api/content/{entity}/{item_id}/suspend")
    def suspend_item(entity: str, item_id: Int, body: SuspendIn, conn=Depends(get_conn)):
        """Take every card of an item out of review (or back in). Nothing is deleted: the history stays."""
        col = ITEM_COLUMN.get(entity)
        if col is None:
            raise HTTPException(404, "not found")
        value = 1 if body.suspended else 0
        with db.Tx(conn):
            ids = [r[0] for r in conn.execute(f"SELECT id FROM card WHERE {col} = ?", (item_id,))]
            changed = [r[0] for r in conn.execute(f"SELECT id FROM card WHERE {col} = ? AND suspended != ? ORDER BY id", (item_id, value))]
            conn.execute(f"UPDATE card SET suspended = ? WHERE {col} = ?", (value, item_id))
        if not ids:
            raise HTTPException(404, "no cards for this item")
        # `changed`: the cards this changed, so Undo puts back exactly those (a card suspended on its own stays so)
        return {"cards": len(ids), "changed": changed, "suspended": body.suspended}

    @app.post("/api/cards/suspend")
    def suspend_cards(body: SuspendCardsIn, conn=Depends(get_conn)):
        """Suspend or unsuspend the given cards: Undo of an item's Suspend, with the cards it changed."""
        with db.Tx(conn):
            for card_id in body.card_ids:
                reviews.set_suspended(conn, card_id, body.suspended)
        return {"card_ids": body.card_ids, "suspended": body.suspended}

    @app.get("/api/cards/{card_id}/history")
    def card_history(card_id: Int, conn=Depends(get_conn)):
        card = conn.execute("SELECT * FROM card WHERE id = ?", (card_id,)).fetchone()
        if card is None:
            raise HTTPException(404, "no such card")
        return card_histories(conn, card)

    @app.get("/api/content/{entity}/{item_id}/history")
    def item_history(entity: str, item_id: Int, conn=Depends(get_conn)):
        """The history of an item's card; for a character, of the card reviewed last (the other one in `others`). An item
        without a card (a locked word, an incomplete character) has its name, no `card` and no answers."""
        col = ITEM_COLUMN.get(entity)
        card = (
            conn.execute(f"SELECT * FROM card WHERE {col} = ? ORDER BY last_reviewed_at IS NULL, last_reviewed_at DESC, id LIMIT 1", (item_id,)).fetchone()
            if col
            else None
        )
        if card is None:
            parts = content.item_parts(conn, col, item_id) if col else None
            if parts is None:
                raise HTTPException(404, "no such item")
            return {"card": None, "key": parts[0], "name": parts[1], "history": [], "others": []}
        return card_histories(conn, card)

    def card_histories(conn, card) -> dict[str, Any]:
        """One card's answers with what its item is called, and the item's other cards with theirs."""
        col = next(c for c in ITEM_COLUMN.values() if card[c] is not None)
        others = conn.execute(f"SELECT * FROM card WHERE {col} = ? AND id <> ? ORDER BY id", (card[col], card["id"])).fetchall()
        key, name = content.card_parts(conn, card)
        return {
            "card": dict(card),
            "key": key,
            "name": name,
            "history": reviews.history(conn, card["id"]),
            "others": [{"card": dict(c), "history": reviews.history(conn, c["id"])} for c in others],
        }

    # ------------------------------------------------------------------ characters
    CHARACTER_STATUS = ("attention", "suspended", "mastered", "learning", "new", "review")

    @app.get("/api/content/characters")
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

    @app.get("/api/content/characters/{char_id}")
    def get_character(char_id: Int, conn=Depends(get_conn)):
        ch = content.character_full(conn, char_id)
        if ch is None:
            raise HTTPException(404, "no such character")
        ch["other_readings"] = reviews.character_readings(conn, ch["hanzi"])
        return ch

    @app.post("/api/content/characters")
    def create_character(body: Data, conn=Depends(get_conn)):
        return get_character(content.save_character(conn, body), conn)

    @app.put("/api/content/characters/{char_id}")
    def update_character(char_id: Int, body: Data, conn=Depends(get_conn)):
        if conn.execute("SELECT 1 FROM character WHERE id = ?", (char_id,)).fetchone() is None:
            raise HTTPException(404, "no such character")
        content.save_character(conn, body, char_id)
        return get_character(char_id, conn)

    @app.delete("/api/content/characters/{char_id}")
    def delete_character(char_id: Int, with_object: bool = False, conn=Depends(get_conn)):
        content.delete_character(conn, char_id, with_object)
        return {"deleted": char_id}

    # ------------------------------------------------------------------ words
    @app.get("/api/content/words")
    def list_words(conn=Depends(get_conn)):
        return content.list_words(conn)

    @app.get("/api/content/words/{word_id}")
    def get_word(word_id: Int, conn=Depends(get_conn)):
        w = content.word_row(conn, word_id)
        if w is None:
            raise HTTPException(404, "no such word")
        w["status"] = content.word_status(w, get_settings(conn))
        return readings.add_word_readings(resources.cedict_db(), w)

    @app.post("/api/content/words")
    def create_word(body: Data, conn=Depends(get_conn)):
        return get_word(content.save_word(conn, body), conn)

    @app.put("/api/content/words/{word_id}")
    def update_word(word_id: Int, body: Data, conn=Depends(get_conn)):
        if conn.execute("SELECT 1 FROM word WHERE id = ?", (word_id,)).fetchone() is None:
            raise HTTPException(404, "no such word")
        content.save_word(conn, body, word_id)
        return get_word(word_id, conn)

    @app.delete("/api/content/words/{word_id}")
    def delete_word(word_id: Int, conn=Depends(get_conn)):
        content.delete_word(conn, word_id)
        return {"deleted": word_id}

    @app.get("/api/words/preview")
    def word_preview(text: str = "", pinyin: str = "", meaning: str = "", conn=Depends(get_conn)):
        """For the editor, before saving: the character chips, read as the typed pinyin says, and the lock status of a typed word."""
        text = "".join(text.split())
        settings = get_settings(conn)
        chips = content.char_chips(conn, text, settings)
        readings.add_word_readings(resources.cedict_db(), {"text": text, "pinyin": pinyin, "meaning": meaning, "chars": chips})
        existing = conn.execute("SELECT id FROM word WHERE text = ?", (text,)).fetchone()
        return {
            "text": text,
            "chars": chips,
            **content.lock_status(chips, settings),
            "existing_id": existing["id"] if existing else None,
            "rule": content.unlock_rule(settings),
        }

    @app.get("/api/words/level")
    def new_word_level(text: str = "", conn=Depends(get_conn)):
        """The level New word fills in: the highest of its characters' (content.word_level())."""
        return content.word_level(conn, "".join(text.split()))

    @app.get("/api/words/dictionary")
    def word_dictionary(text: str = ""):
        """CC-CEDICT entries for a word: suggestions only, nothing is saved."""
        return cedict.lookup_word(resources.cedict_db(), "".join(text.split()))

    # ------------------------------------------------------------------ HSK lists
    @app.get("/api/words/suggestions")
    def word_suggestions(conn=Depends(get_conn)):
        """Every word that can be read already and is not in Words, and the hidden ones (the Dashboard's list)."""
        return reviews.suggested_words(conn, resources.cedict_db())

    @app.post("/api/words/suggestions/hidden")
    def hide_suggestion(body: HideWord, conn=Depends(get_conn)):
        with db.Tx(conn):
            reviews.hide_word(conn, body.text, body.hidden, now())
        return {"text": body.text, "hidden": body.hidden}

    @app.get("/api/hsk/characters/{hanzi}")
    def hsk_character(hanzi: str):
        """The HSK level of a character: 1 to 6, 7 for "HSK 7–9", null when it is not in the lists."""
        return {"hsk": hsk.character_level(hanzi)}

    @app.get("/api/hsk/missing")
    def hsk_level_missing(levels: str, conn=Depends(get_conn)):
        """The characters of HSK levels ("1,2") that are not added yet, the most useful first (hsk_missing())."""
        try:
            wanted = sorted({int(x) for x in levels.split(",")})
        except ValueError:
            raise HTTPException(404, "no such HSK level") from None
        if not wanted or any(n not in hsk.LEVELS for n in wanted):
            raise HTTPException(404, "no such HSK level")
        return {"levels": wanted, "missing": reviews.hsk_missing(conn, resources.cedict_db(), wanted)}

    @app.get("/api/hsk/missing/{hanzi}")
    def hsk_missing_character(hanzi: str, conn=Depends(get_conn)):
        """A character of the HSK lists, added or not, for the side panel: readings and the words it would make readable."""
        found = reviews.hsk_missing_character(conn, resources.cedict_db(), hanzi)
        if found is None:
            raise HTTPException(404, "not in the HSK lists")
        # each reading's recording, where the downloaded ones have it (the card's Audio)
        found["readings"] = [{**r, "audio_url": pronounce.recording_for(r["pinyin"], None)["audio_url"]} for r in found["readings"]]
        return found

    # ------------------------------------------------------------------ pickers, spots
    @app.get("/api/about")
    def about_get():
        """The version and the repository URL from pyproject.toml (None when it is not set)."""
        return about.about()

    @app.get("/api/search")
    def search(q: str = "", conn=Depends(get_conn)):
        """The global search: up to 5 matches per kind (character, word, guest, place, object)."""
        return {"q": q, "groups": content.search(conn, q)}

    @app.get("/api/content/{entity}/{item_id}/characters")
    def item_characters(entity: str, item_id: Int, limit: Int = 60, conn=Depends(get_conn)):
        """The characters that use a guest, place or object (lesson order): the first `limit` of them (hanzi,
        keyword, pinyin and tone, which is the spot of a place) and how many in all."""
        where = {
            "guests": ("guest", "SELECT ch.id FROM character ch WHERE ch.guest_id = ?"),
            "places": ("place", "SELECT ch.id FROM character ch WHERE ch.place_id = ?"),
            "objects": ("object", "SELECT co.character_id FROM character_object co WHERE co.object_id = ?"),
        }.get(entity)
        if where is None:
            raise HTTPException(404, "not found")
        table, ids = where
        if conn.execute(f"SELECT 1 FROM {table} WHERE id = ?", (item_id,)).fetchone() is None:
            raise HTTPException(404, f"no such {table}")
        rows = conn.execute(
            f"SELECT ch.id, ch.hanzi, ch.keyword, ch.pinyin, ch.tone FROM character ch WHERE ch.id IN ({ids}) ORDER BY ch.level, {content.LESSON_SQL}",
            (item_id,),
        ).fetchall()
        return {"total": len(rows), "characters": [dict(r) for r in rows[: max(0, limit)]]}

    @app.get("/api/review/status")
    def review_status(conn=Depends(get_conn)):
        """Review with nothing due: {"available": n, "next_due": iso or null}; the page stays and says when."""
        return reviews.review_status(conn, now())

    @app.get("/api/sidebar")
    def sidebar(conn=Depends(get_conn)):
        """The counts beside the sidebar items."""
        return reviews.sidebar_counts(conn, now())

    @app.get("/api/existing")
    def existing(entity: str, key: str = "", conn=Depends(get_conn)):
        """What the user already has under a key that must be unique (content.existing_item())."""
        return {"item": content.existing_item(conn, entity, key)}

    @app.get("/api/lookup")
    def lookup(type: str, q: str = "", limit: Int = 12, conn=Depends(get_conn)):
        return content.lookup(conn, type, q, limit)

    @app.put("/api/content/places/{place_id}/spots")
    def put_spots(place_id: Int, body: Data, conn=Depends(get_conn)):
        """All spots of a place in one go: {"spots": [{"tone": 1, "name": ..., "notes": ...}, ...]}; all or nothing."""
        items = body.get("spots")
        if not isinstance(items, list) or not all(isinstance(i, dict) for i in items):
            raise HTTPException(400, "spots must be a list")
        try:
            return {"spots": content.save_spots(conn, place_id, items)}
        except KeyError:
            raise HTTPException(404, "no such place")

    @app.put("/api/content/places/{place_id}/spots/{tone}")
    def put_spot(place_id: Int, tone: Int, body: Data, conn=Depends(get_conn)):
        try:
            return content.save_spot(conn, place_id, tone, body)
        except KeyError:
            raise HTTPException(404, "no such place")

    @app.get("/api/suggest/palace")
    def suggest_palace(pinyin: str, conn=Depends(get_conn)):
        """Guest and place for a syllable (from its initial and final), among the existing ones."""
        return content.suggest_palace(conn, pinyin)

    @app.get("/api/spot")
    def resolve_spot(place_id: Int | None = None, tone: str | None = None, conn=Depends(get_conn)):
        """The spot a place + tone resolves to (for the character editor's live preview)."""
        return {"spot": content.character_spot(conn, place_id, content.normalize_tone(tone) if tone else None)}

    # ------------------------------------------------------------------ guests, places, objects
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

    def _one(entity: str, conn, iid: int) -> dict[str, Any]:
        if entity == "guests":
            return content.guest_row(conn, iid)
        if entity == "places":
            return content.place_row(conn, iid, with_characters=True)
        return content.object_row(conn, iid)

    for entity in ("guests", "places", "objects"):

        def make_routes(entity: str):
            table = content.SIMPLE[entity][0]

            @app.get(f"/api/content/{entity}", name=f"list_{entity}")
            def list_items(conn=Depends(get_conn)):
                return _simple_list(entity, conn)

            @app.get(f"/api/content/{entity}/{{item_id}}", name=f"get_{entity}")
            def get_item(item_id: Int, conn=Depends(get_conn)):
                row = _one(entity, conn, item_id)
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

            @app.post(f"/api/content/{entity}", name=f"create_{entity}")
            def create_item(body: Data, conn=Depends(get_conn)):
                return _one(entity, conn, content.save_simple(conn, entity, body))

            @app.put(f"/api/content/{entity}/{{item_id}}", name=f"update_{entity}")
            def update_item(item_id: Int, body: Data, conn=Depends(get_conn)):
                if conn.execute(f"SELECT 1 FROM {table} WHERE id = ?", (item_id,)).fetchone() is None:
                    raise HTTPException(404, "not found")
                content.save_simple(conn, entity, body, item_id)
                return _one(entity, conn, item_id)

            @app.delete(f"/api/content/{entity}/{{item_id}}", name=f"delete_{entity}")
            def delete_item(item_id: Int, conn=Depends(get_conn)):
                content.delete_item(conn, entity, item_id)
                return {"deleted": item_id}

        make_routes(entity)

    # ------------------------------------------------------------------ objects that are also characters
    @app.get("/api/glyph")
    def glyph_matches(glyph: str, conn=Depends(get_conn)):
        return content.glyph_matches(conn, glyph)

    @app.post("/api/content/objects/{object_id}/unlink")
    def unlink_object(object_id: Int, conn=Depends(get_conn)):
        """Unlink an object from its character by hand. Answers the link as it was: what Undo sends to /relink."""
        row = conn.execute("SELECT character_id FROM object WHERE id = ?", (object_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "not found")
        if row["character_id"] is None:
            raise HTTPException(409, "It is not linked to a character any more")
        with db.Tx(conn):
            was = content.unlink_object(conn, object_id)
            content.sync_cards(conn)
        return was

    @app.post("/api/content/objects/{object_id}/relink")
    def relink_object(object_id: Int, body: LinkIn, conn=Depends(get_conn)):
        content.relink_object(conn, object_id, body.character_id, body.stroke_gif_path)
        return _one("objects", conn, object_id)

    # ------------------------------------------------------------------ levels
    @app.get("/api/levels")
    def levels(conn=Depends(get_conn)):
        return reviews.levels_overview(conn, now())

    @app.put("/api/levels/{number}")
    def put_level(number: Int, body: Data, conn=Depends(get_conn)):
        with db.Tx(conn):
            return reviews.save_level(conn, number, body)

    # ------------------------------------------------------------------ pronunciation, strokes
    @app.get("/api/dictionary/{hanzi}")
    def dictionary(hanzi: str):
        return pronounce.dictionary(hanzi)

    @app.get("/api/recording")
    def recording(pinyin: str | None = None, tone: str | None = None):
        return pronounce.recording_for(pinyin, content.normalize_tone(tone) if tone else None)

    @app.get("/api/missing-media")
    def missing_media(conn=Depends(get_conn)):
        return pronounce.missing_media(conn, pronounce.FILL.left)

    # ------------------------------------------------------------------ media
    @app.post("/api/media")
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

    @app.delete("/api/content/audio/{audio_id}")
    def delete_audio(audio_id: Int, conn=Depends(get_conn)):
        conn.execute("DELETE FROM audio WHERE id = ?", (audio_id,))
        return {"deleted": audio_id}

    def _file(root: Path, path: str) -> Path:
        found = paths.inside(root, path)
        if found is None:
            raise HTTPException(404, "not found")
        return found

    @app.get("/media/{path:path}")
    def media_file(path: str):
        return media.response(_file(db.media_dir(), path))

    @app.get("/resources/{path:path}")
    def resource_file(path: str):
        if not (path.startswith("audio/") or path.startswith("strokes/")):
            raise HTTPException(404, "not found")
        return media.response(_file(resources.root(), path))

    # ------------------------------------------------------------------ import / export / backup
    @app.post("/api/import")
    def import_file(
        file: UploadFile = File(...),
        entity: str | None = Form(None),
        dry_run: bool = Form(True),
        conn=Depends(get_conn),
    ):
        """With `dry_run` only the report. Without it the file is checked the same way first; once nothing is wrong, a backup is made and
        then it is written."""
        data = importer.parse_upload(file.filename or "", file.file.read(), entity)
        checked = importer.import_content(conn, data, dry_run=True)
        if dry_run:
            return checked
        if checked["errors"]:
            return {**checked, "dry_run": False}
        backup.create_backup("before-import")
        return importer.import_content(conn, data, dry_run=False)

    @app.get("/api/import/templates/{entity}.csv")
    def csv_template(entity: str):
        if entity not in importer.CSV_HEADERS:
            raise HTTPException(404, "unknown entity")
        return Response(
            ",".join(importer.CSV_HEADERS[entity]) + "\n",
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{entity}.csv"'},
        )

    @app.get("/api/export/words.csv")
    def export_words_csv(conn=Depends(get_conn)):
        return Response(importer.words_csv(conn), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="words.csv"'})

    @app.get("/api/export")
    def export(conn=Depends(get_conn)):
        data = importer.export_full(conn)
        stamp = datetime.now().strftime("%Y%m%d-%H%M")
        return Response(
            json.dumps(data, ensure_ascii=False, indent=1),
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="ziying-export-{stamp}.json"'},
        )

    @app.post("/api/backups")
    def make_backup():
        path = backup.create_backup("manual")
        return {"name": path.name, "path": str(path)}

    @app.get("/api/backups")
    def backups_list():
        return {"folder": str(db.backups_dir()), "data_folder": str(db.data_dir()), "backups": backup.list_backups()}

    @app.get("/api/backups/{name}")
    def backup_download(name: str):
        return FileResponse(_file(db.backups_dir(), name), filename=name)

    # ------------------------------------------------------------------ settings and labels
    def _settings_payload(conn, s: dict[str, Any]) -> dict[str, Any]:
        return {"settings": s, "guest_categories": guest_categories.listed(conn), "labels": labels.payload(s)}

    @app.get("/api/settings")
    def settings_get(conn=Depends(get_conn)):
        s = get_settings(conn)
        return {**_settings_payload(conn, s), "schedulers": available(), "param_docs": PARAM_DOCS, "default_params": DEFAULT_PARAMS, "version": __version__}

    @app.put("/api/settings")
    def settings_put(body: Data, conn=Depends(get_conn)):
        with db.Tx(conn):
            s = update_settings(conn, body)
            if "mastered_interval_days" in body:
                reviews.refresh_mastery(conn, s, now())
        return _settings_payload(conn, s)

    # the user's own guest categories; each answers with the whole list
    @app.post("/api/guest-categories")
    def category_create(body: CategoryIn, conn=Depends(get_conn)):
        made = guest_categories.create(conn, body.name)
        return {"id": made["id"], "guest_categories": guest_categories.listed(conn)}

    @app.post("/api/guest-categories/restore")
    def category_restore(body: CategoryBackIn, conn=Depends(get_conn)):
        made = guest_categories.restore(conn, body.name, body.position, body.guest_ids)
        return {"id": made["id"], "guest_categories": guest_categories.listed(conn)}

    @app.put("/api/guest-categories/{item_id}")
    def category_rename(item_id: Int, body: CategoryIn, conn=Depends(get_conn)):
        try:
            guest_categories.rename(conn, item_id, body.name)
        except KeyError:
            raise HTTPException(404, "This category is gone") from None
        return {"id": item_id, "guest_categories": guest_categories.listed(conn)}

    @app.delete("/api/guest-categories/{item_id}")
    def category_delete(item_id: Int, conn=Depends(get_conn)):
        try:
            gone = guest_categories.delete(conn, item_id)
        except KeyError:
            raise HTTPException(404, "This category is gone") from None
        return {"deleted": gone, "guest_categories": guest_categories.listed(conn)}

    @app.get("/api/labels")
    def labels_get(conn=Depends(get_conn)):
        return labels.payload(get_settings(conn))

    @app.post("/api/rebuild")
    def rebuild(body: ConfirmIn, conn=Depends(get_conn)):
        if not body.confirm:
            raise HTTPException(400, 'send {"confirm": true}')
        backup.create_backup("pre-rebuild")
        return reviews.rebuild(conn)

    @app.get("/api/progress")
    def progress(conn=Depends(get_conn)):
        return {**reviews.progress_counts(conn), "phrase": reviews.RESET_PHRASE}

    @app.post("/api/progress/reset")
    def reset_progress(body: Data, conn=Depends(get_conn)):
        """Forget all progress, keep the content. Guarded: the exact phrase must be typed, and a backup is made first."""
        if str(body.get("phrase", "")).strip().lower() != reviews.RESET_PHRASE:
            raise HTTPException(400, f'type "{reviews.RESET_PHRASE}" to confirm')
        path = backup.create_backup("before-reset-progress")
        return {**reviews.reset_progress(conn), "backup": path.name}

    # ------------------------------------------------------------------ resources and licences
    @app.get("/api/resources")
    def resources_status():
        return resources.status()

    @app.post("/api/resources/setup")
    def resources_setup(body: ConfirmIn):
        if not body.confirm:
            raise HTTPException(400, 'send {"confirm": true} after showing the download sizes')

        def setup(**kw):
            done = resources.setup(**kw)
            pronounce.FILL.start()  # the recordings are here now
            return done

        return {"started": resources.JOB.start(setup), "job": resources.JOB.snapshot()}

    @app.get("/api/licenses")
    def licenses():
        texts = {p.stem: p.read_text(encoding="utf-8") for p in sorted(LICENSES_DIR.glob("*.txt"))}
        return {"texts": texts, "resources": resources.status()["resources"]}

    # ------------------------------------------------------------------ front end
    if (STATIC_DIR / "index.html").exists():
        app.mount("/assets", Assets(directory=STATIC_DIR / "assets"), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def spa(full_path: str):
            if full_path.startswith("api/"):
                raise HTTPException(404, "not found")
            if full_path and (found := paths.inside(STATIC_DIR, checked(full_path))):
                return FileResponse(found)
            # no-cache: the browser must ask again each time, so a rebuilt front end (new hashed assets) is
            # picked up; without it the browser may keep an old index.html that points at the old bundle
            return FileResponse(STATIC_DIR / "index.html", headers={"Cache-Control": "no-cache"})

    return app
