"""How a rating was given (source), a rating changed afterwards from the session summary, and the rule that a card
rated Too easy does not come back the same day."""

import json
from contextlib import closing
from datetime import timedelta

import pytest
from conftest import T0, post

from ziying import db, reviews


def rows(sql, *args):
    with closing(db.connect()) as c:
        return [dict(r) for r in c.execute(sql, args)]


def state(card_id):
    return rows("SELECT state, due_at, interval_days, ease, step, reps, successes, lapses, last_reviewed_at, introduced_at FROM card WHERE id = ?", card_id)[0]


def start(client, mode="due"):
    return post(client, "/api/sessions", {"mode": mode})["session_id"]


def rate(client, sid, card_id, rating, **more):
    client.clock.t += timedelta(seconds=30)
    return post(client, f"/api/sessions/{sid}/answer", {"card_id": card_id, "rating": rating, **more})


def change(client, sid, log_id, rating):
    client.clock.t += timedelta(seconds=30)
    return client.post(f"/api/sessions/{sid}/answers/{log_id}/rating", json={"rating": rating, "source": "click"})


def answers(summary, card_id):
    return next(c for c in summary["cards"] if c["card_id"] == card_id)["answers"]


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


def test_a_changed_rating_replaces_the_answer_and_its_repeats(reviewed):
    client, card = reviewed
    before = state(card)
    sid = start(client)
    # what should have been stored: Too easy at once, on a copy of the clock
    t = client.clock.t
    rate(client, sid, card, 4)
    wanted = state(card)
    post(client, f"/api/sessions/{sid}/undo", {})
    assert state(card) == before
    client.clock.t = t

    rate(client, sid, card, 1, typed_keyword="from")
    client.clock.t += timedelta(minutes=5)
    rate(client, sid, card, 3)
    log = rows("SELECT * FROM review_log ORDER BY id")
    after_mistake = state(card)

    r = change(client, sid, log[-2]["id"], 4)
    assert r.status_code == 200, r.text
    assert state(card) == wanted, "as if it had been rated Too easy at once"
    now = rows("SELECT * FROM review_log ORDER BY id")
    assert now[:-1] == log, "nothing in the log is edited"
    new = now[-1]
    assert (new["replaces"], new["rating"], new["source"], new["typed_keyword"]) == (log[-2]["id"], 4, "click", "from")
    assert new["reviewed_at"] == log[-2]["reviewed_at"] < new["changed_at"]

    s = r.json()
    assert s["reviewed"] == 1 and s["counts"] == {"1": 0, "2": 0, "3": 0, "4": 1} and s["incorrect_cards"] == []
    assert [(a["rating"], a["changed"]) for a in answers(s, card)] == [(4, True)]
    dash = client.get("/api/dashboard").json()
    assert dash["reviews_today"] == 1 and dash["hardest"] == []
    assert client.get("/api/sessions").json()[0]["reviewed"] == 1
    history = client.get(f"/api/cards/{card}/history").json()["history"]
    assert [(h["rating"], h["replaced"]) for h in history][-3:] == [(1, 1), (4, 0), (3, 1)]

    # rebuild replays the changed answer, not the ones it replaced
    with closing(db.connect()) as c:
        reviews.rebuild(c)
    assert state(card) == wanted

    # Undo takes the change back
    post(client, f"/api/sessions/{sid}/undo", {})
    assert state(card) == after_mistake
    assert rows("SELECT * FROM review_log ORDER BY id") == log


def test_a_rating_changed_twice_counts_once(reviewed):
    client, card = reviewed
    sid = start(client)
    rate(client, sid, card, 1)
    client.clock.t += timedelta(minutes=5)
    rate(client, sid, card, 3)
    first, last = (r["id"] for r in rows("SELECT id FROM review_log ORDER BY id DESC LIMIT 2")[::-1])
    s = change(client, sid, last, 2).json()  # the repeat only: the first answer stays
    assert [a["rating"] for a in answers(s, card)] == [1, 2]
    s = change(client, sid, first, 2).json()  # the first: the changed repeat goes too
    assert [a["rating"] for a in answers(s, card)] == [2]
    s = change(client, sid, answers(s, card)[0]["id"], 3).json()
    assert [a["rating"] for a in answers(s, card)] == [3] and s["reviewed"] == 1
    n = len(rows("SELECT id FROM review_log"))
    assert change(client, sid, answers(s, card)[0]["id"], 3).status_code == 200  # the same rating: nothing to write
    assert len(rows("SELECT id FROM review_log")) == n
    assert change(client, sid, first, 4).status_code == 404  # replaced already


def everything():
    return rows("SELECT * FROM review_log ORDER BY id"), rows("SELECT * FROM card ORDER BY id")


def test_a_rating_of_an_older_session_cannot_be_changed(reviewed):
    """Not even with no later answer to the card: a new session closes the ones before it."""
    client, card = reviewed
    sid = start(client)
    rate(client, sid, card, 2)
    log_id = rows("SELECT MAX(id) AS id FROM review_log")[0]["id"]
    start(client)
    before = everything()
    r = change(client, sid, log_id, 4)
    assert r.status_code == 409 and "latest session" in r.json()["detail"]
    assert everything() == before


def test_a_rating_cannot_be_changed_once_the_card_has_a_later_answer(reviewed):
    """The latest session, but the card was answered after it in an older one still open in another window."""
    client, card = reviewed
    older, latest = start(client), start(client)
    rate(client, latest, card, 2)
    log_id = rows("SELECT MAX(id) AS id FROM review_log")[0]["id"]
    rate(client, older, card, 3)
    before = everything()
    r = change(client, latest, log_id, 4)
    assert r.status_code == 409 and "answered again" in r.json()["detail"]
    assert everything() == before


@pytest.mark.parametrize("later", ["session", "answer"])
def test_a_change_cannot_be_undone_after_that_either(reviewed, later):
    client, card = reviewed
    older, sid = start(client), start(client)
    rate(client, sid, card, 2)
    assert change(client, sid, rows("SELECT MAX(id) AS id FROM review_log")[0]["id"], 4).status_code == 200
    if later == "session":
        start(client)
    else:
        rate(client, older, card, 3)
    before = everything()
    assert client.post(f"/api/sessions/{sid}/undo", json={}).status_code == 409
    assert everything() == before


def test_changes_already_in_the_log_stay(reviewed):
    client, card = reviewed
    sid = start(client)
    rate(client, sid, card, 2)
    change(client, sid, rows("SELECT MAX(id) AS id FROM review_log")[0]["id"], 4)
    client.clock.t += timedelta(days=200)
    rate(client, start(client), card, 3)
    now = state(card)
    assert [(a["rating"], a["changed"]) for a in answers(client.get(f"/api/sessions/{sid}/summary").json(), card)] == [(4, True)]
    with closing(db.connect()) as c:
        reviews.rebuild(c)
    assert state(card) == now


def test_what_cannot_be_changed(reviewed):
    client, card = reviewed
    other, sid = start(client), start(client)
    rate(client, sid, card, 1)
    client.clock.t += timedelta(minutes=5)
    rate(client, sid, card, 3)
    s = client.get(f"/api/sessions/{sid}/summary").json()
    a = answers(s, card)
    assert [x["too_easy"] for x in a] == [True, False]
    assert change(client, sid, a[1]["id"], 4).status_code == 409  # rated Incorrect before it
    assert change(client, other, a[0]["id"], 4).status_code == 404
    assert change(client, sid, a[0]["id"], 5).status_code == 400


def test_a_full_export_keeps_changed_ratings(reviewed, tmp_path, monkeypatch):
    from ziying import importer

    client, card = reviewed
    sid = start(client)
    rate(client, sid, card, 1)
    change(client, sid, rows("SELECT MAX(id) AS id FROM review_log")[0]["id"], 3)
    log = rows("SELECT * FROM review_log ORDER BY id")
    with closing(db.connect()) as c:
        data = json.loads(json.dumps(importer.export_full(c)))
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path / "copy"))
    db.ensure_layout()
    with closing(db.connect()) as c:
        db.init_db(c)
        importer.restore_full(c, data)
    assert rows("SELECT * FROM review_log ORDER BY id") == log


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
            assert db.schema_version(c) == db.SCHEMA_VERSION
            new = [dict(r) for r in c.execute("SELECT * FROM review_log ORDER BY id")]
            assert new == [{**r, "source": None, "replaces": None, "changed_at": None} for r in old]
