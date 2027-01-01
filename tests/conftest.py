"""Shared test helpers: a fake clock, a temporary data folder, a complete content file, fake resources."""

import io
import json
import shutil
import sqlite3
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import unquote

import anyio
import pytest
from fastapi.testclient import TestClient

BASE_URL = "http://127.0.0.1"  # the app answers to no other name (request_layer.py)
T0 = datetime(2026, 12, 6, 10, 0, tzinfo=UTC)
FIXTURES = Path(__file__).parent / "fixtures"

# A complete content file: every required field of every item is filled in.
CONTENT = {
    "format": "ziying-content/1",
    "levels": [{"number": 14, "title": "Level fourteen"}],
    "guests": [
        {"initial": "f-", "name": "Guest F", "category": "Neighbours", "level": 14},
        {"initial": "zh-", "name": "Guest ZH", "category": "Work"},
    ],
    "places": [
        {
            "final": "-ei",
            "name": "Place EI",
            "spots": [{"tone": 1, "name": "Spot EI one"}, {"tone": 3, "name": "Spot EI three"}, {"tone": 4, "name": "Spot EI four"}],
        },
    ],
    "objects": [
        {"glyph": "冫", "meaning": "Ice"},
        {"glyph": "乙", "meaning": "Second"},
        {"glyph": "口", "meaning": "Mouth"},
    ],
    "characters": [
        {
            "hanzi": "甲",
            "keyword": "Keyword one",
            "pinyin": "jiǎ",
            "tone": 3,
            "level": 14,
            "order": 1,
            "guest": "f-",
            "place": "-ei",
            "objects": ["乙", "冫"],
            "scene": "Scene one.",
        },
        {
            "hanzi": "丙",
            "keyword": "Keyword two",
            "pinyin": "bǐng",
            "tone": 3,
            "level": 14,
            "order": 2,
            "guest": "zh-",
            "place": "-ei",
            "objects": ["口"],
            "scene": "Scene two.",
        },
        {
            "hanzi": "丁",
            "keyword": "Keyword three",
            "pinyin": "dīng",
            "tone": 1,
            "level": 15,
            "order": 1,
            "guest": "f-",
            "place": "-ei",
            "objects": ["口"],
            "scene": "Scene three.",
        },
    ],
}
# cards: 2 guests + 1 place + 3 objects + 3 characters x 2 = 12
CARDS_IN_CONTENT = 12


class Clock:
    def __init__(self, t):
        self.t = t

    def __call__(self):
        return self.t


@pytest.fixture(autouse=True)
def no_data_folder(tmp_path_factory, monkeypatch):
    """A test that sets no data folder of its own finds none: never ~/Ziying, which would be the user's real data."""
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path_factory.getbasetemp() / "no-data-folder"))


@pytest.fixture(scope="session")
def prepared(tmp_path_factory):
    """What every test starts from, made once: the app, its event loop and an empty database."""
    from anyio.from_thread import start_blocking_portal

    from ziying import db
    from ziying.api import create_app

    connect = db.connect

    def quick(path=None):  # a test's database need not survive a power cut
        conn = connect(path)
        conn.execute("PRAGMA synchronous = OFF")
        return conn

    db.connect = quick
    home = tmp_path_factory.mktemp("prepared")
    with pytest.MonkeyPatch.context() as m:
        m.setenv("ZIYING_HOME", str(home))
        app = create_app(Clock(T0))
        with sqlite3.connect(db.db_path(), isolation_level=None) as c:
            c.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        c.close()
        name = db.db_path().name
    with start_blocking_portal() as portal:
        yield app, portal, home / name


@pytest.fixture()
def env(tmp_path, monkeypatch, prepared):
    from ziying import db

    app, portal, empty = prepared
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    db.ensure_layout()
    shutil.copyfile(empty, db.db_path())
    clock = Clock(T0)
    app.state.clock = clock
    client = TestClient(app, base_url=BASE_URL)
    client.portal = portal
    return client, clock, tmp_path


@pytest.fixture()
def client(env):
    c, clock, home = env
    c.home = home
    c.clock = clock
    return c


def rows(path) -> dict:
    """Every table of a database, its columns and all its rows by id: to say that nothing changed, or what did."""
    with closing(sqlite3.connect(path)) as c:
        tables = [t for (t,) in c.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")]
        return {t: ([r[1] for r in c.execute(f'PRAGMA table_info("{t}")')], c.execute(f'SELECT * FROM "{t}" ORDER BY rowid').fetchall()) for t in tables}


def ask(client, method: str, path: str, headers: dict | list, body: bytes = b""):
    """A request with exactly this address and these headers, a repeated or a missing one too, past the test client, which would tidy
    them up: (status, headers, body)."""
    pairs = list(headers.items()) if isinstance(headers, dict) else headers
    sent, read = [], [0]

    async def receive():
        read[0] += 1
        if read[0] > 1:  # the browser stays connected
            await anyio.sleep_forever()
        return {"type": "http.request", "body": body, "more_body": False}

    async def send(message):
        sent.append(message)

    raw = path.encode()
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "scheme": "http",
        "path": unquote(path.split("?")[0]),
        "raw_path": raw,
        "query_string": raw.partition(b"?")[2],
        "headers": [(k.lower().encode("latin-1"), v.encode("latin-1")) for k, v in pairs],
        "client": ("127.0.0.1", 50000),
        "server": ("127.0.0.1", 80),
    }
    client.portal.call(client.app, scope, receive, send)
    start = next(m for m in sent if m["type"] == "http.response.start")
    found = {k.decode().lower(): v.decode("latin-1") for k, v in start["headers"]}
    found["body-was-read"] = str(read[0])
    return start["status"], found, b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")


def upload(client, payload, dry_run, name="c.json", entity=None):
    data = {"dry_run": "true" if dry_run else "false"}
    if entity:
        data["entity"] = entity
    raw = payload if isinstance(payload, (bytes, str)) else json.dumps({"format": "ziying-content/1", **payload})
    if isinstance(raw, str):
        raw = raw.encode()
    r = client.post("/api/import", files={"file": (name, io.BytesIO(raw))}, data=data)
    return r.json()


def post(client, url, body):
    r = client.post(url, json=body)
    assert r.status_code == 200, r.text
    return r.json()


def drain(client, sid, rating=3, limit=80, new_phase=True):
    """Answer every card a session serves; return the cards in order. At the transition between Reviews and
    New cards it goes on (new_phase) or stops there."""
    seen = []
    for _ in range(limit):
        n = client.get(f"/api/sessions/{sid}/next").json()
        if n["done"]:
            return seen
        if n.get("transition"):
            if not new_phase:
                return seen
            post(client, f"/api/sessions/{sid}/phase", {"phase": "new"})
            continue
        seen.append(n["card"])
        client.post(f"/api/sessions/{sid}/answer", json={"card_id": n["card"]["card_id"], "rating": rating})
    raise AssertionError("session did not finish")


FAKE_RECORDINGS = ("tu3", "tu4", "du3", "du4", "gan1", "gan4", "luu4", "lu4", "zuo4", "jia3", "bing3", "ding1", "ma5", "ma", "zi")
FAKE_STROKES = {"strokes": ["M 100 100 L 900 100 L 900 200 L 100 200 Z"], "medians": [[[100, 150], [900, 150]]]}


def install_fake_resources(home: Path, strokes_for: str = "土坐甲丙丁口") -> None:
    """Small stand-ins for what `ziying setup` installs: recordings, the dictionary, stroke data."""
    from ziying import cedict

    res = home / "resources"
    (res / "audio").mkdir(parents=True, exist_ok=True)
    for s in FAKE_RECORDINGS:
        (res / "audio" / f"{s}.mp3").write_bytes(b"ID3" + s.encode())
    (res / "strokes").mkdir(exist_ok=True)
    for ch in strokes_for:
        (res / "strokes" / f"{ch}.json").write_text(json.dumps(FAKE_STROKES), encoding="utf-8")
    cedict.build_db(FIXTURES / "cedict_sample.u8", res / "cedict.db")


@pytest.fixture()
def loaded(client):
    rep = upload(client, CONTENT, dry_run=False)
    assert rep["applied"], rep
    return client
