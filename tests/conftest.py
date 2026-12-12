"""Shared test helpers: a fake clock, a temporary data folder, a complete content file, fake resources."""

import io
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

T0 = datetime(2026, 12, 6, 10, 0, tzinfo=timezone.utc)
FIXTURES = Path(__file__).parent / "fixtures"

# A complete content file: every required field of every item is filled in.
CONTENT = {
    "format": "ziying-content/1",
    "levels": [{"number": 14, "title": "Level fourteen"}],
    "guests": [
        {"initial": "f-", "name": "Guest F", "category": "male", "level": 14},
        {"initial": "zh-", "name": "Guest ZH", "category": "female"},
    ],
    "places": [
        {"final": "-ei", "name": "Place EI", "spots": [
            {"tone": 1, "name": "Spot EI one"}, {"tone": 3, "name": "Spot EI three"}, {"tone": 4, "name": "Spot EI four"}]},
    ],
    "objects": [
        {"glyph": "冫", "meaning": "Ice"},
        {"glyph": "乙", "meaning": "Second"},
        {"glyph": "口", "meaning": "Mouth"},
    ],
    "characters": [
        {"hanzi": "甲", "keyword": "Keyword one", "pinyin": "jiǎ", "tone": 3, "level": 14, "order": 1,
         "guest": "f-", "place": "-ei", "objects": ["乙", "冫"], "scene": "Scene one."},
        {"hanzi": "丙", "keyword": "Keyword two", "pinyin": "bǐng", "tone": 3, "level": 14, "order": 2,
         "guest": "zh-", "place": "-ei", "objects": ["口"], "scene": "Scene two."},
        {"hanzi": "丁", "keyword": "Keyword three", "pinyin": "dīng", "tone": 1, "level": 15, "order": 1,
         "guest": "f-", "place": "-ei", "objects": ["口"], "scene": "Scene three."},
    ],
}
# cards: 2 guests + 1 place + 3 objects + 3 characters x 2 = 12
CARDS_IN_CONTENT = 12


class Clock:
    def __init__(self, t):
        self.t = t

    def __call__(self):
        return self.t


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    from ziying.api import create_app

    clock = Clock(T0)
    client = TestClient(create_app(clock))
    return client, clock, tmp_path


@pytest.fixture()
def client(env):
    c, clock, home = env
    c.home = home
    c.clock = clock
    return c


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


FAKE_RECORDINGS = ("tu3", "tu4", "du3", "du4", "gan1", "gan4", "luu4", "lu4", "zuo4", "jia3", "bing3", "ding1",
                   "ma5", "ma", "zi")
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
