"""HTTP API (FastAPI) and static file serving for the review UI."""

from __future__ import annotations

import sqlite3
import threading
from collections.abc import Callable
from contextlib import closing
from datetime import UTC, datetime
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool
from starlette.types import Receive, Scope, Send

from . import (
    __version__,
    checks,
    content,
    db,
)
from .request_layer import RequestLayer
from .routes import (
    cards,
    characters,
    dashboard,
    downloads,
    hsk_lists,
    items,
    levels,
    linked_objects,
    media_files,
    pages,
    pickers,
    preferences,
    pronunciation,
    sessions,
    transfer,
    words,
)

# in the order the routes are asked; the page's own (pages.py) come after all of them
ROUTERS = (
    dashboard,
    sessions,
    cards,
    characters,
    words,
    hsk_lists,
    pickers,
    items,
    linked_objects,
    levels,
    pronunciation,
    media_files,
    transfer,
    preferences,
    downloads,
)

IDEMPOTENCY_HEADER = "Idempotency-Key"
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
                c.execute("DELETE FROM idempotency WHERE created_at < ?", (content.iso(t - db.IDEMPOTENCY_KEEP),))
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


class App(FastAPI):
    """Every request goes through the request layer first, and every answer leaves through it: also the one to a fault of our own,
    which Starlette makes outside everything added with add_middleware()."""

    def __init__(self, **kw: Any) -> None:
        super().__init__(**kw)
        self.requests = RequestLayer(super().__call__, pages.STATIC_DIR / "index.html")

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

    install_idempotency(app, lambda: app.state.clock())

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

    for part in ROUTERS:
        app.include_router(part.router)
    pages.add(app)
    return app
