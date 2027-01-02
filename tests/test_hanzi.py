"""Which characters count as Chinese: the same in the app and on the server, and what that means for saving and importing."""

import json
import re
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from conftest import post, upload

from ziying import db, hanzi, importer

ROOT = Path(__file__).parents[1]
NOT_CHARACTERS = ("か", "한", "ㅎ", "⺡", "㇐", "々", "a")
WHOLE = {"keyword": "ten", "pinyin": "shí", "tone": 2, "level": 1, "guest": "sh-", "place": "-∅", "objects": ["一"]}


def members(pattern: str) -> set[int]:
    one = re.compile(f"[{pattern}]")
    return {n for n in range(0x110000) if one.match(chr(n))}


def test_the_app_and_the_server_have_the_same_two_sets():
    source = (ROOT / "frontend/src/hanzi.ts").read_text(encoding="utf-8")
    parts = dict(re.findall(r"^const (CHARACTER|GLYPH) = (?:CHARACTER \+ )?String\.raw`([^`]+)`$", source, re.M))
    app = {k: re.sub(r"\\u\{([0-9a-f]+)\}", lambda m: "\\U" + m[1].zfill(8), v) for k, v in parts.items()}
    character, glyph = members(hanzi.CHARACTER), members(hanzi.GLYPH)
    assert members(app["CHARACTER"]) == character
    assert members(app["CHARACTER"] + app["GLYPH"]) == glyph
    assert glyph - character == {0x3005, *range(0x2E80, 0x2FE0), *range(0x31C0, 0x31F0)}
    assert 0x3007 in character and not any(0x3041 <= n <= 0x318F or 0xAC00 <= n <= 0xD7FF or 0x1100 <= n <= 0x11FF for n in glyph)
    for name in ("hanzi.ts", "api.ts"):  # no second set beside these
        assert "\\uF900" not in (ROOT / "frontend/src" / name).read_text(encoding="utf-8")


@pytest.fixture
def stocked(client):
    content = {
        "guests": [{"initial": "sh-", "name": "Guest Sh"}],
        "places": [{"final": "-∅", "name": "Place N", "spots": [{"tone": 2, "name": "Spot two"}]}],
        "objects": [{"glyph": "一", "meaning": "One"}],
        "characters": [{**WHOLE, "hanzi": "十"}],
    }
    assert upload(client, content, dry_run=False)["applied"]
    return client


def saved_before_the_rule(client) -> int:
    """A character with a radical for its hanzi, as an earlier version took it."""
    with closing(sqlite3.connect(client.home / "ziying.db")) as c, c:
        c.execute("UPDATE character SET hanzi = '⼗' WHERE hanzi = '十'")
        return c.execute("SELECT id FROM character").fetchone()[0]


def test_a_new_character_is_one_chinese_character(stocked):
    for h in (*NOT_CHARACTERS, "十一"):
        r = stocked.post("/api/content/characters", json={**WHOLE, "hanzi": h})
        assert r.status_code == 400 and r.json()["missing"] == ["hanzi"] and "Enter one Chinese character" in r.text, h
        rep = upload(stocked, {"characters": [{**WHOLE, "hanzi": h}]}, dry_run=False)
        assert not rep["applied"] and rep["errors"] == [f"character {h}: it must be one Chinese character"]
    assert post(stocked, "/api/content/characters", {**WHOLE, "hanzi": "〇"})["hanzi"] == "〇"
    assert upload(stocked, {"characters": [{**WHOLE, "hanzi": "二"}]}, dry_run=False)["applied"]


def test_a_full_export_always_goes_back_in(stocked, tmp_path):
    assert upload(stocked, {"characters": [{**WHOLE, "hanzi": "二"}]}, dry_run=False)["applied"]
    with closing(sqlite3.connect(stocked.home / "ziying.db")) as c, c:  # as an earlier version took them
        c.executemany("UPDATE character SET hanzi = ? WHERE hanzi = ?", [("あ", "十"), ("ㅎ", "二")])
    raw = stocked.get("/api/export").content
    full = json.loads(raw)
    assert {ch["hanzi"] for ch in full["characters"]} == {"あ", "ㅎ"}
    with closing(db.connect(tmp_path / "empty.db")) as c:
        db.init_db(c)
        # the same characters in a content file are new ones, and refused
        content = {"format": importer.CONTENT_FORMAT, **{k: full[k] for k in ("levels", "guests", "places", "objects", "characters")}}
        rep = importer.import_content(c, content, dry_run=False)
        assert not rep["applied"] and sorted(rep["errors"]) == [f"character {h}: it must be one Chinese character" for h in "あㅎ"]
        for dry_run in (True, False):
            rep = importer.import_content(c, importer.parse_upload("export.json", raw), dry_run=dry_run)
            assert rep["errors"] == [] and rep["applied"] is not dry_run
        assert importer.export_full(c)["characters"] == full["characters"]


def test_what_is_saved_already_stays(stocked, tmp_path):
    at = saved_before_the_rule(stocked)
    url = f"/api/content/characters/{at}"
    assert stocked.get(url).json()["hanzi"] == "⼗"
    assert stocked.get("/api/needs-attention").json()["total"] == 0
    # saved again with the same one, here and by an import; another wrong one is refused, and then nothing changed
    assert stocked.put(url, json={**WHOLE, "hanzi": "⼗", "keyword": "cross"}).json()["keyword"] == "cross"
    assert upload(stocked, {"characters": [{**WHOLE, "hanzi": "⼗", "keyword": "plus"}]}, dry_run=False)["applied"]
    r = stocked.put(url, json={**WHOLE, "hanzi": "か", "keyword": "other"})
    assert r.status_code == 400 and r.json()["missing"] == ["hanzi"]
    assert [stocked.get(url).json()[k] for k in ("hanzi", "keyword")] == ["⼗", "plus"]
    # reviewed
    sid = post(stocked, "/api/sessions", {"mode": "new", "kinds": ["scene_read"]})["session_id"]
    card = stocked.get(f"/api/sessions/{sid}/next").json()["card"]
    assert post(stocked, f"/api/sessions/{sid}/answer", {"card_id": card["card_id"], "rating": 3})
    # exported and restored whole, then deleted
    full = stocked.get("/api/export").json()
    assert stocked.delete(url).status_code == 200
    empty = tmp_path / "empty.db"
    with closing(db.connect(empty)) as c:
        db.init_db(c)
        importer.restore_full(c, full)
        assert [r["hanzi"] for r in c.execute("SELECT hanzi FROM character")] == ["⼗"]
