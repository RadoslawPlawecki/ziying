"""An answer kept while the server was down: it arrives late with the time it was given (`answered_at`), and is stored
once, at that time or the nearest allowed one. The time never refuses an answer."""

from contextlib import closing
from datetime import timedelta

import pytest
from conftest import T0, post

from ziying import db


def rows(sql="SELECT card_id, rating, reviewed_at, interval_after, due_after FROM review_log ORDER BY id"):
    with closing(db.connect()) as c:
        return [tuple(r) for r in c.execute(sql)]


def start(client):
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    return sid, client.get(f"/api/sessions/{sid}/next").json()["card"]["card_id"]


def send(client, sid, card, at, rating=4, key=None):
    r = client.post(f"/api/sessions/{sid}/answer", json={"card_id": card, "rating": rating, "answered_at": at}, headers={"Idempotency-Key": key} if key else {})
    assert r.status_code == 200, r.text
    return r.json()


def test_the_schedule_does_not_depend_on_how_long_the_server_was_down(loaded):
    sid, card = start(loaded)
    loaded.clock.t = T0 + timedelta(minutes=1)
    at_once = send(loaded, sid, card, loaded.clock.t.isoformat())
    stored = rows()
    assert loaded.post(f"/api/sessions/{sid}/undo").status_code == 200
    loaded.clock.t = T0 + timedelta(days=3)
    late = send(loaded, sid, card, "2026-12-06T10:01:00.000Z")
    assert late == at_once and rows() == stored
    assert rows("SELECT introduced_at FROM card WHERE introduced_at IS NOT NULL") == [("2026-12-06T10:01:00+00:00",)]


@pytest.mark.parametrize(
    "given, want",
    [
        ("2026-12-01T00:00:00Z", T0),  # before the session: its start
        ("2030-01-01T00:00:00Z", T0 + timedelta(hours=2)),  # in the future: now
        ("not a time", T0 + timedelta(hours=2)),
        ("", T0 + timedelta(hours=2)),
        (None, T0 + timedelta(hours=2)),
        ("0001-01-01T00:00:00+14:00", T0 + timedelta(hours=2)),  # no such moment in UTC
    ],
)
def test_a_time_out_of_range_is_moved_never_refused(loaded, given, want):
    sid, card = start(loaded)
    loaded.clock.t = T0 + timedelta(hours=2)
    send(loaded, sid, card, given)
    assert [r[2] for r in rows()] == [want.isoformat()]


def test_not_before_the_last_answer(loaded):
    sid, card = start(loaded)
    loaded.clock.t = T0 + timedelta(minutes=5)
    send(loaded, sid, card, None, rating=1)
    loaded.clock.t = T0 + timedelta(minutes=30)
    send(loaded, sid, card, (T0 + timedelta(minutes=1)).isoformat(), rating=3)
    assert [r[2] for r in rows()] == [(T0 + timedelta(minutes=5)).isoformat()] * 2
    before = rows("SELECT id, due_at, interval_days, ease, state FROM card ORDER BY id")
    post(loaded, "/api/rebuild", {"confirm": True})
    assert rows("SELECT id, due_at, interval_days, ease, state FROM card ORDER BY id") == before


def test_sent_again_after_its_key_is_gone_it_is_still_one_answer(loaded):
    sid, card = start(loaded)
    at = (T0 + timedelta(minutes=1)).isoformat()
    loaded.clock.t = T0 + timedelta(minutes=2)
    first = send(loaded, sid, card, at, key="kept")
    loaded.clock.t = T0 + timedelta(days=2)
    post(
        loaded,
        "/api/sessions",
        {"mode": "new"},
    )  # a write clears the keys older than a day
    assert send(loaded, sid, card, at, key="kept") == first
    assert len(rows()) == 1
