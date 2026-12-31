"""The history of an item's card for the lists: found by the item, loaded only when asked for, never changing the log."""

from contextlib import closing

import pytest
from conftest import CONTENT, drain, post, upload

from ziying import db


@pytest.fixture()
def reviewed(client):
    """Every card of level 1 answered once."""
    char = {
        "hanzi": "大",
        "keyword": "big",
        "pinyin": "dà",
        "tone": 4,
        "level": 1,
        "order": 1,
        "guest": "zh-",
        "place": "-ei",
        "objects": ["口"],
        "scene": "A scene.",
    }
    assert upload(client, {**CONTENT, "characters": [char]}, dry_run=False)["applied"]
    drain(client, post(client, "/api/sessions", {"mode": "new", "level": 1})["session_id"], rating=3)
    return client


def _log(sql="SELECT * FROM review_log ORDER BY id"):
    with closing(db.connect()) as c:
        return [tuple(r) for r in c.execute(sql)]


@pytest.mark.parametrize(("entity", "kind", "key"), [("guests", "guest", "zh-"), ("places", "place", "-ei"), ("objects", "object", "口")])
def test_the_card_of_a_guest_a_place_and_an_object(reviewed, entity, kind, key):
    row = next(r for r in reviewed.get(f"/api/content/{entity}").json() if r["reviewed"])
    before = _log()
    h = reviewed.get(f"/api/content/{entity}/{row['id']}/history").json()
    assert (h["card"]["kind"], h["key"], h["others"]) == (kind, key, [])
    assert h["history"] and h["history"] == reviewed.get(f"/api/cards/{h['card']['id']}/history").json()["history"]
    assert _log() == before
    assert reviewed.get(f"/api/content/{entity}/{row['id']}").json()["card_interval"] == h["card"]["interval_days"]


def test_a_character_starts_with_the_card_reviewed_last_and_brings_the_other(reviewed):
    row = reviewed.get("/api/content/characters").json()[0]
    assert row["reviewed"] is True
    ids = {r[0]: r[1] for r in _log("SELECT kind, id FROM card WHERE character_id IS NOT NULL")}
    for kind, other in (("scene_read", "scene_write"), ("scene_write", "scene_read")):
        with closing(db.connect()) as c, c:
            c.execute("UPDATE card SET last_reviewed_at = '2020-01-01T00:00:00+00:00' WHERE id = ?", (ids[other],))
            c.execute("UPDATE card SET last_reviewed_at = '2020-01-02T00:00:00+00:00' WHERE id = ?", (ids[kind],))
        h = reviewed.get(f"/api/content/characters/{row['id']}/history").json()
        assert h["card"]["kind"] == kind and [o["card"]["kind"] for o in h["others"]] == [other]
        assert h["others"][0]["history"]


def test_a_card_without_reviews_and_an_item_that_is_not_there(client):
    assert upload(client, {**CONTENT, "characters": []}, dry_run=False)["applied"]
    guest = client.get("/api/content/guests").json()[0]
    assert guest["reviewed"] is False
    h = client.get(f"/api/content/guests/{guest['id']}/history").json()
    assert h["card"]["state"] == "new" and h["history"] == []
    assert client.get("/api/content/guests/9999/history").status_code == 404
    with closing(db.connect()) as c, db.Tx(c):  # as an incomplete character or a locked word: no card at all
        c.execute("DELETE FROM card WHERE guest_id = ?", (guest["id"],))
    h = client.get(f"/api/content/guests/{guest['id']}/history").json()
    assert h == {"card": None, "key": guest["initial"], "name": guest["name"], "history": [], "others": []}
    assert client.get("/api/content/nothing/1/history").status_code == 404
