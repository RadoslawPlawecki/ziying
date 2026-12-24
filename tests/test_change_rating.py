"""How a rating was given (source), and the rule that a card rated Too easy does not come back the same day."""

from contextlib import closing
from datetime import timedelta

import pytest
from conftest import T0, post

from ziying import db


def rows(sql, *args):
    with closing(db.connect()) as c:
        return [dict(r) for r in c.execute(sql, args)]


def start(client, mode="due"):
    return post(client, "/api/sessions", {"mode": mode})["session_id"]


def rate(client, sid, card_id, rating, **more):
    client.clock.t += timedelta(seconds=30)
    return post(client, f"/api/sessions/{sid}/answer", {"card_id": card_id, "rating": rating, **more})


@pytest.fixture()
def reviewed(loaded):
    """A card in review with a long interval, due again: what the reported card was."""
    card = rows("SELECT id FROM card WHERE kind = 'scene_read' ORDER BY id LIMIT 1")[0]["id"]
    for days in (0, 7, 30):
        loaded.clock.t = T0 + timedelta(days=days)
        rate(loaded, start(loaded), card, 4)
    loaded.clock.t = T0 + timedelta(days=120)
    return loaded, card


@pytest.mark.parametrize("hours", [0, 6])
def test_a_card_rated_too_easy_does_not_come_back_the_same_day(reviewed, hours):
    client, card = reviewed
    sid = start(client)
    first = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert first["card_id"] == card
    assert next(b for b in first["buttons"] if b["rating"] == 4)["days"] > 28
    rate(client, sid, card, 4, source="key:Digit4")
    client.clock.t += timedelta(hours=hours)
    served = []
    for session in (sid, start(client)):
        for _ in range(60):
            n = client.get(f"/api/sessions/{session}/next").json()
            if n.get("transition"):
                post(client, f"/api/sessions/{session}/phase", {"phase": "new"})
            elif n["done"]:
                break
            else:
                served.append(n["card"]["card_id"])
                rate(client, session, served[-1], 3)
    assert served and card not in served


def test_the_source_of_a_rating_is_stored(loaded):
    sid = start(loaded)
    ids = [r["id"] for r in rows("SELECT id FROM card ORDER BY id LIMIT 4")]
    for card, source in zip(ids, ("click", "tap", "key:Digit4", None)):
        rate(loaded, sid, card, 3, source=source)
    assert [r["source"] for r in rows("SELECT source FROM review_log ORDER BY id")] == ["click", "tap", "key:Digit4", None]
    r = loaded.post(f"/api/sessions/{sid}/answer", json={"card_id": ids[0], "rating": 3, "source": "a mistake"})
    assert r.status_code == 400 and len(rows("SELECT id FROM review_log")) == 4


def test_the_migration_adds_the_columns_and_can_run_again(reviewed):
    with closing(db.connect()) as c:
        c.execute("DROP INDEX log_replaces")
        for _, column, _ in reversed(db.V13_COLUMNS):
            c.execute(f"ALTER TABLE review_log DROP COLUMN {column}")
        old = [dict(r) for r in c.execute("SELECT * FROM review_log ORDER BY id")]
        assert old
        for version in (12, 12, None):
            if version:
                c.execute(f"PRAGMA user_version = {version}")
            db.init_db(c)
            assert db.schema_version(c) == db.SCHEMA_VERSION == 13
            new = [dict(r) for r in c.execute("SELECT * FROM review_log ORDER BY id")]
            assert new == [{**r, "source": None, "replaces": None, "changed_at": None} for r in old]
