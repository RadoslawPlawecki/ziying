"""v0.5 review sessions: the two phases (Reviews, then New cards), the Too easy rule, the typed keyword and
pinyin in the review log, the per-phase summary; plus the heatmap range, rating sound settings, saving all
spots at once, duplicate-key errors naming their field and the v0.4 -> v0.5 migration."""

import sqlite3
from contextlib import closing
from datetime import UTC, date, datetime, timedelta

from conftest import T0, drain, post

from ziying import db, reviews


def nxt(client, sid):
    return client.get(f"/api/sessions/{sid}/next").json()


def rate(client, sid, card_id, rating, **extra):
    return client.post(f"/api/sessions/{sid}/answer", json={"card_id": card_id, "rating": rating, **extra})


def with_due_reviews(client, n=3, new_after=2):
    """n cards in review that are due now, and `new_after` new cards allowed today."""
    client.put("/api/settings", json={"new_per_day": n})
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    assert len(drain(client, sid, rating=3)) == n  # Good: new -> review, 1 day
    post(client, f"/api/sessions/{sid}/end", {})
    client.clock.t = T0 + timedelta(days=3)
    client.put("/api/settings", json={"new_per_day": new_after})


# --------------------------------------------------------------------------- two phases
def test_a_session_runs_reviews_first_then_new_cards_after_a_transition(loaded):
    client = loaded
    with_due_reviews(client)
    sid = post(client, "/api/sessions", {"mode": "due"})["session_id"]
    first = nxt(client, sid)
    assert first["phase"] == "reviews" and first["progress"] == {"done": 0, "left": 3}
    assert first["card"]["state"] == "review"

    missed = first["card"]["card_id"]
    assert rate(client, sid, missed, 1).status_code == 200
    second = nxt(client, sid)
    # the card answered Incorrect stays in this phase: 1 done, 2 reviews + 1 relearning left
    assert second["phase"] == "reviews" and second["progress"] == {"done": 1, "left": 3}

    reviews_done = 1
    for _ in range(20):
        n = nxt(client, sid)
        if n.get("transition"):
            break
        assert n["phase"] == "reviews" and n["card"]["state"] != "new"
        assert rate(client, sid, n["card"]["card_id"], 3).status_code == 200
        reviews_done += 1
    assert n["card"] is None and not n["done"]
    assert n["transition"]["reviewed"] == reviews_done and n["transition"]["new_cards"] == 2
    assert n["progress"] == {"done": reviews_done, "left": 0}
    assert nxt(client, sid).get("transition"), "the New cards phase never starts by itself"

    post(client, f"/api/sessions/{sid}/phase", {"phase": "new"})
    n = nxt(client, sid)
    assert n["phase"] == "new" and n["card"]["state"] == "new" and n["progress"] == {"done": 0, "left": 2}
    new_cards = drain(client, sid, rating=3)
    assert len(new_cards) == 2 and all(c["state"] == "new" for c in new_cards)

    s = post(client, f"/api/sessions/{sid}/end", {})
    phases = {p["phase"]: p for p in s["phases"]}
    assert phases["reviews"]["reviewed"] == reviews_done and phases["reviews"]["counts"]["1"] == 1
    assert phases["new"]["reviewed"] == 2 and phases["new"]["counts"]["3"] == 2
    assert s["reviewed"] == reviews_done + 2
    assert {k: phases["reviews"]["counts"][k] + phases["new"]["counts"][k] for k in "1234"} == s["counts"]


def test_learning_steps_of_new_cards_count_in_the_new_phase(loaded):
    client = loaded
    client.put("/api/settings", json={"new_per_day": 2})
    sid = post(client, "/api/sessions", {"mode": "due"})["session_id"]
    first = nxt(client, sid)
    assert first["phase"] == "new" and first["progress"] == {"done": 0, "left": 2}  # nothing due: no transition
    rate(client, sid, first["card"]["card_id"], 1)
    n = nxt(client, sid)
    assert n["phase"] == "new" and n["progress"] == {"done": 1, "left": 2}  # 1 new + the one in learning


def test_a_session_without_new_cards_ends_after_reviews(loaded):
    client = loaded
    with_due_reviews(client, new_after=0)
    sid = post(client, "/api/sessions", {"mode": "due"})["session_id"]
    for _ in range(10):
        n = nxt(client, sid)
        assert not n.get("transition")
        if n["done"]:
            break
        rate(client, sid, n["card"]["card_id"], 3)
    assert n["done"] and n["phase"] == "reviews"
    s = post(client, f"/api/sessions/{sid}/end", {})
    assert [p["phase"] for p in s["phases"]] == ["reviews"]


def test_undo_from_the_new_phase_goes_back_to_reviews(loaded):
    client = loaded
    with_due_reviews(client, n=1)
    sid = post(client, "/api/sessions", {"mode": "due"})["session_id"]
    card = nxt(client, sid)["card"]
    rate(client, sid, card["card_id"], 3)
    assert nxt(client, sid).get("transition")
    post(client, f"/api/sessions/{sid}/phase", {"phase": "new"})
    assert nxt(client, sid)["phase"] == "new"
    undone = post(client, f"/api/sessions/{sid}/undo", {})
    assert undone["card_id"] == card["card_id"]
    n = nxt(client, sid)
    assert n["phase"] == "reviews" and n["card"]["card_id"] == card["card_id"]


def test_phase_endpoint_checks_its_input(loaded):
    sid = post(loaded, "/api/sessions", {"mode": "due"})["session_id"]
    assert loaded.post(f"/api/sessions/{sid}/phase", json={"phase": "reviews"}).status_code == 400
    assert loaded.post("/api/sessions/999/phase", json={"phase": "new"}).status_code == 404


# --------------------------------------------------------------------------- Too easy after Incorrect
def test_too_easy_is_refused_after_incorrect_in_the_same_session(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    card = nxt(client, sid)["card"]
    assert not any(b.get("disabled") for b in card["buttons"])
    rate(client, sid, card["card_id"], 1)

    r = rate(client, sid, card["card_id"], 4)
    assert r.status_code == 409 and "Incorrect" in r.json()["detail"]
    hist = client.get(f"/api/cards/{card['card_id']}/history").json()["history"]
    assert [h["rating"] for h in hist] == [1], "a refused rating is not logged"

    # the card's buttons say so when it comes back
    for _ in range(20):
        n = nxt(client, sid)
        if n["card"]["card_id"] == card["card_id"]:
            break
        rate(client, sid, n["card"]["card_id"], 3)
    four = next(b for b in n["card"]["buttons"] if b["rating"] == 4)
    assert four["disabled"] and four["days"] and "reason" not in four, "it keeps its interval"
    assert not any(b.get("disabled") for b in n["card"]["buttons"] if b["rating"] != 4)
    assert rate(client, sid, card["card_id"], 3).status_code == 200

    # another session starts afresh
    sid2 = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    assert rate(client, sid2, card["card_id"], 4).status_code == 200


def test_undoing_the_incorrect_rating_lifts_the_rule(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    card = nxt(client, sid)["card"]
    rate(client, sid, card["card_id"], 1)
    undone = post(client, f"/api/sessions/{sid}/undo", {})
    assert not any(b.get("disabled") for b in undone["card"]["buttons"])
    assert rate(client, sid, card["card_id"], 4).status_code == 200


# --------------------------------------------------------------------------- typed keyword and pinyin
def test_typed_keyword_and_pinyin_are_logged_apart(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new", "kinds": ["scene_read"]})["session_id"]
    card = nxt(client, sid)["card"]
    rate(client, sid, card["card_id"], 3, typed_keyword=" Keyword one ", typed_pinyin="jiǎ")
    other = nxt(client, sid)["card"]
    rate(client, sid, other["card_id"], 3, typed_keyword="", typed_pinyin="bǐng")
    h = client.get(f"/api/cards/{card['card_id']}/history").json()["history"][0]
    assert (h["typed_keyword"], h["typed_pinyin"], h["typed_answer"]) == ("Keyword one", "jiǎ", None)
    assert h["session_phase"] == "new"
    h = client.get(f"/api/cards/{other['card_id']}/history").json()["history"][0]
    assert (h["typed_keyword"], h["typed_pinyin"]) == (None, "bǐng")


def test_one_field_cards_keep_typed_answer(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new", "kinds": ["guest"]})["session_id"]
    card = nxt(client, sid)["card"]
    rate(client, sid, card["card_id"], 3, typed_answer="Guest F")
    h = client.get(f"/api/cards/{card['card_id']}/history").json()["history"][0]
    assert (h["typed_answer"], h["typed_keyword"], h["typed_pinyin"]) == ("Guest F", None, None)


# --------------------------------------------------------------------------- summary tiles
def test_summary_lists_incorrect_cards_most_missed_first(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new", "kinds": ["guest", "object"]})["session_id"]
    a = nxt(client, sid)["card"]
    rate(client, sid, a["card_id"], 1)
    client.clock.t = T0 + timedelta(minutes=1)
    b = nxt(client, sid)["card"]
    assert b["card_id"] != a["card_id"]
    rate(client, sid, b["card_id"], 1)
    client.clock.t = T0 + timedelta(minutes=10)  # both are due again; b is missed a second time
    for _ in range(20):
        n = nxt(client, sid)
        if n["card"]["card_id"] == b["card_id"]:
            break
        rate(client, sid, n["card"]["card_id"], 3)
    rate(client, sid, b["card_id"], 1)
    s = client.get(f"/api/sessions/{sid}/summary").json()
    tiles = s["incorrect_cards"]
    assert [t["card_id"] for t in tiles] == [b["card_id"], a["card_id"]]
    assert [t["incorrect_count"] for t in tiles] == [2, 1]
    guest = next(t for t in tiles if t["kind"] == "guest")
    assert guest["display"] == "f-" and guest["name"] == "Guest F" and guest["guest_id"]
    assert all("word_id" in t and "first_incorrect_at" in t for t in tiles)


# --------------------------------------------------------------------------- heatmap
def test_heatmap_starts_on_a_monday_and_ends_today(loaded):
    days = loaded.get("/api/dashboard").json()["heatmap"]
    first, last = date.fromisoformat(days[0]["date"]), date.fromisoformat(days[-1]["date"])
    assert first.weekday() == 0
    assert last == T0.astimezone().date() - (timedelta(days=1) if T0.astimezone().hour < 4 else timedelta())
    # 15 full weeks before this one, plus this week up to today
    assert len(days) == 15 * 7 + last.weekday() + 1
    assert [date.fromisoformat(d["date"]) for d in days] == [first + timedelta(days=i) for i in range(len(days))]


# --------------------------------------------------------------------------- rating sounds
def test_rating_sound_settings_persist_and_are_checked(client):
    s = client.get("/api/settings").json()["settings"]
    assert s["rating_sounds"] is True and s["rating_sound_volume"] == 40
    assert client.put("/api/settings", json={"rating_sounds": False, "rating_sound_volume": 70}).status_code == 200
    s = client.get("/api/settings").json()["settings"]
    assert s["rating_sounds"] is False and s["rating_sound_volume"] == 70
    assert client.put("/api/settings", json={"rating_sound_volume": 101}).status_code == 400
    assert client.put("/api/settings", json={"rating_sounds": "yes"}).status_code == 400


# --------------------------------------------------------------------------- spots, duplicate keys
def test_all_spots_are_saved_at_once_or_not_at_all(loaded):
    client = loaded
    place = client.get("/api/content/places").json()[0]
    pid = place["id"]
    spots = [{"tone": t, "name": f"Spot {t}", "notes": f"Note {t}"} for t in range(1, 6)]
    r = client.put(f"/api/content/places/{pid}/spots", json={"spots": spots})
    assert r.status_code == 200
    assert [(s["name"], s["notes"]) for s in r.json()["spots"]] == [(f"Spot {t}", f"Note {t}") for t in range(1, 6)]

    # tone 3 has characters (甲, 丙): emptying its name fails, and tone 1's change is not kept either
    bad = [{"tone": 1, "name": "Changed"}, {"tone": 3, "name": ""}]
    r = client.put(f"/api/content/places/{pid}/spots", json={"spots": bad})
    assert r.status_code == 400 and r.json()["detail"].startswith("Tone 3:")
    now = client.get(f"/api/content/places/{pid}").json()["spots"]
    assert now[0]["name"] == "Spot 1" and now[2]["name"] == "Spot 3"
    assert client.put(f"/api/content/places/{pid}/spots", json={"spots": [{"tone": 9}]}).status_code == 400
    assert client.put("/api/content/places/999/spots", json={"spots": []}).status_code == 404


def test_a_duplicate_key_names_its_field(loaded):
    r = loaded.post("/api/content/objects", json={"glyph": "冫", "meaning": "Ice again"})
    assert r.status_code == 409 and r.json()["field"] == "glyph"
    assert r.json()["detail"] == "There is already an object with this glyph"


# --------------------------------------------------------------------------- migration
def test_a_v04_database_gets_the_new_columns(tmp_path, monkeypatch):
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    from ziying import db

    path = tmp_path / "old.db"
    with closing(db.connect(path)) as c:
        db.init_db(c)
        c.execute("INSERT INTO session(started_at) VALUES ('2026-12-01T10:00:00+00:00')")
        c.commit()
        for table, column, _ in db.V8_COLUMNS:
            c.execute(f"ALTER TABLE {table} DROP COLUMN {column}")
        c.execute("PRAGMA user_version = 7")
        c.commit()
    with closing(db.connect(path)) as c:
        assert db.needs_migration(c)
        db.init_db(c)
        assert db.schema_version(c) == db.SCHEMA_VERSION
        for table, column, _ in db.V8_COLUMNS:
            assert column in db.columns(c, table)
        assert [tuple(r) for r in c.execute("SELECT phase, new_phase_at FROM session")] == [("reviews", None)]
    with closing(sqlite3.connect(path)) as c:
        assert c.execute("PRAGMA foreign_key_check").fetchall() == []


def test_a_drawn_answer_keeps_its_mode_and_older_ones_have_none(loaded):
    sid = post(loaded, "/api/sessions", {"mode": "new", "kinds": ["scene_write"]})["session_id"]
    card = loaded.get(f"/api/sessions/{sid}/next").json()["card"]
    url = f"/api/sessions/{sid}/answer"
    assert loaded.post(url, json={"card_id": card["card_id"], "rating": 3, "drawing": "by_state"}).status_code == 400
    assert loaded.post(url, json={"card_id": card["card_id"], "rating": 3, "drawing": "guided"}).status_code == 200
    kept = lambda: [h["drawing"] for h in loaded.get(f"/api/cards/{card['card_id']}/history").json()["history"]]  # noqa: E731
    assert kept() == ["guided"]
    with closing(db.connect()) as c:
        log = c.execute("SELECT id FROM review_log").fetchone()[0]
        reviews.change_rating(c, sid, log, 2, datetime.now(UTC))
        assert kept() == ["guided", "guided"]  # the new row is the same answer
        reviews.rebuild(c)
        assert kept() == ["guided", "guided"]
        # a database of 0.9.0: the column comes, the rows stay as they were
        c.execute("ALTER TABLE review_log DROP COLUMN drawing")
        c.execute("PRAGMA user_version = 16")
        c.commit()
        before = [tuple(r) for r in c.execute("SELECT * FROM review_log")]
        assert db.needs_migration(c)
        db.init_db(c)
        assert db.schema_version(c) == db.SCHEMA_VERSION and kept() == [None, None]
        names = [x for x in db.columns(c, "review_log") if x != "drawing"]
        assert [tuple(r) for r in c.execute(f"SELECT {', '.join(names)} FROM review_log")] == before
        db.migrate_to_v17(c)


def test_a_duplicate_word_names_its_field(loaded):
    word = {"text": "甲丙", "pinyin": "jiǎbǐng", "meaning": "Test word", "level": 14}
    assert loaded.post("/api/content/words", json=word).status_code == 200
    r = loaded.post("/api/content/words", json=word)
    assert r.status_code == 400 and r.json()["field"] == "text" and "already exists" in r.json()["detail"]


def test_lists_keep_the_lesson_order(loaded):
    # 一 sorts first by glyph, but no character uses it yet, so it comes after those in lesson order
    assert loaded.post("/api/content/objects", json={"glyph": "一", "meaning": "One"}).status_code == 200
    glyphs = [o["glyph"] for o in loaded.get("/api/content/objects").json()]
    assert glyphs == ["乙", "冫", "口", "一"]
