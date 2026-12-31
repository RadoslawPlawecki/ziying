"""Writes with an Idempotency-Key run once: a repeated key gets the stored answer. Keys older than a day go."""

import threading
from contextlib import closing
from datetime import timedelta

from conftest import post

from ziying import db


def count(sql):
    with closing(db.connect()) as c:
        return c.execute(sql).fetchone()[0]


def test_a_double_submitted_answer_writes_one_review_log_row(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    body = {"card_id": card["card_id"], "rating": 3}
    first = client.post(f"/api/sessions/{sid}/answer", json=body, headers={"Idempotency-Key": "answer-1"})
    again = client.post(f"/api/sessions/{sid}/answer", json=body, headers={"Idempotency-Key": "answer-1"})
    assert first.status_code == again.status_code == 200
    assert first.json() == again.json() and again.headers["Idempotent-Replay"] == "true"
    assert count("SELECT COUNT(*) FROM review_log") == 1
    # a new key is a new answer
    nxt = client.get(f"/api/sessions/{sid}/next").json()["card"]
    client.post(f"/api/sessions/{sid}/answer", json={"card_id": nxt["card_id"], "rating": 3}, headers={"Idempotency-Key": "answer-2"})
    assert count("SELECT COUNT(*) FROM review_log") == 2


def test_two_answers_sent_at_once_write_one_row(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    answers = []

    def send():
        answers.append(client.post(f"/api/sessions/{sid}/answer", json={"card_id": card["card_id"], "rating": 3}, headers={"Idempotency-Key": "same"}))

    threads = [threading.Thread(target=send) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert [a.status_code for a in answers] == [200, 200] and answers[0].json() == answers[1].json()
    assert count("SELECT COUNT(*) FROM review_log") == 1


def test_a_repeated_create_makes_one_item(client):
    body = {"glyph": "冫", "meaning": "Ice"}
    first = client.post("/api/content/objects", json=body, headers={"Idempotency-Key": "create-1"})
    again = client.post("/api/content/objects", json=body, headers={"Idempotency-Key": "create-1"})
    assert first.status_code == again.status_code and first.json() == again.json()
    assert count("SELECT COUNT(*) FROM object") == 1
    # without a key the same body is a second request: the unique glyph refuses it (409), so nothing is doubled
    assert client.post("/api/content/objects", json=body).status_code == 409


def test_an_error_is_kept_too_and_a_key_cannot_be_reused_for_another_request(client):
    bad = client.post("/api/content/objects", json={"glyph": "", "meaning": ""}, headers={"Idempotency-Key": "k"})
    assert bad.status_code == 400
    assert client.post("/api/content/objects", json={"glyph": "冫", "meaning": "Ice"}, headers={"Idempotency-Key": "k"}).status_code == 400
    other = client.put("/api/settings", json={"new_per_day": 5}, headers={"Idempotency-Key": "k"})
    assert other.status_code == 422 and count("SELECT COUNT(*) FROM object") == 0


def test_a_server_error_is_not_kept_so_the_same_answer_can_be_sent_again(loaded, monkeypatch):
    """A full disk or a locked database for a moment: the app sends the kept rating again with its key, and it must be stored."""
    from fastapi import HTTPException

    from ziying import reviews

    sid = loaded.post("/api/sessions", json={"mode": "new"}).json()["session_id"]
    card = loaded.get(f"/api/sessions/{sid}/next").json()["card"]["card_id"]
    send = lambda: loaded.post(f"/api/sessions/{sid}/answer", json={"card_id": card, "rating": 3}, headers={"Idempotency-Key": "k"})  # noqa: E731
    with monkeypatch.context() as m:

        def full(*a, **k):
            raise HTTPException(503, "the disk is full")

        m.setattr(reviews, "answer", full)
        assert send().status_code == 503
    assert count("SELECT COUNT(*) FROM review_log") == 0
    assert send().status_code == 200 and send().status_code == 200
    assert count("SELECT COUNT(*) FROM review_log") == 1


def test_keys_older_than_a_day_are_dropped(client):
    client.post("/api/content/objects", json={"glyph": "冫", "meaning": "Ice"}, headers={"Idempotency-Key": "old"})
    client.clock.t += timedelta(hours=25)
    client.post("/api/content/objects", json={"glyph": "口", "meaning": "Mouth"}, headers={"Idempotency-Key": "new"})
    with closing(db.connect()) as c:
        assert [r[0] for r in c.execute("SELECT key FROM idempotency")] == ["new"]


def test_reads_and_unkeyed_writes_are_not_kept(client):
    client.get("/api/sidebar", headers={"Idempotency-Key": "read"})
    client.put("/api/settings", json={"new_per_day": 5})
    assert count("SELECT COUNT(*) FROM idempotency") == 0


def test_the_migration_adds_the_table_and_can_run_again(client):
    with closing(db.connect()) as c:
        c.execute("DROP TABLE idempotency")
        for version in (11, 11, None):
            if version:
                c.execute(f"PRAGMA user_version = {version}")
            db.init_db(c)
            assert db.schema_version(c) == db.SCHEMA_VERSION and "idempotency" in db.tables(c)
