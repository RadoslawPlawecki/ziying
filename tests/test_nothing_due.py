"""Review with nothing due (the page stays and says when the next card is due), and the peek
panel's data (character and word statuses, the word card's ease, pinyin and status of a word's characters)."""

from contextlib import closing
from datetime import datetime, timedelta

from conftest import drain, post

from ziying import db
from ziying.settings import update_settings


def status(c):
    return c.get("/api/review/status").json()


def test_nothing_new_and_nothing_due(client):
    assert status(client) == {"available": 0, "next_due": None}


def test_new_cards_waiting_for_the_daily_limit_are_due_the_next_study_day(loaded):
    assert status(loaded)["available"] > 0
    with closing(db.connect(loaded.home / "ziying.db")) as c:
        update_settings(c, {"new_per_day": 1, "new_words_per_day": 0})
        c.commit()
    sid = post(loaded, "/api/sessions", {"mode": "due"})["session_id"]
    nx = loaded.get(f"/api/sessions/{sid}/next").json()
    loaded.post(f"/api/sessions/{sid}/answer", json={"card_id": nx["card"]["card_id"], "rating": 4})  # Too easy: days ahead
    s = status(loaded)
    assert s["available"] == 0
    due = datetime.fromisoformat(s["next_due"]).astimezone()
    now = loaded.clock.t.astimezone()
    start = now.replace(hour=4, minute=0, second=0, microsecond=0)
    if now.hour < 4:
        start -= timedelta(days=1)
    assert due == start + timedelta(days=1)


def test_without_new_cards_the_next_review_card(loaded):
    with closing(db.connect(loaded.home / "ziying.db")) as c:
        update_settings(c, {"new_per_day": 100, "new_words_per_day": 100})
        c.commit()
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    drain(loaded, sid, rating=4)  # every card introduced, each due days ahead
    s = status(loaded)
    assert s["available"] == 0 and s["next_due"]
    first = min(
        c["due_at"]
        for ch in loaded.get("/api/content/characters").json()
        for c in loaded.get(f"/api/content/characters/{ch['id']}").json()["cards"]
        if c["state"] == "review"
    )
    assert datetime.fromisoformat(s["next_due"]) <= datetime.fromisoformat(first)
    loaded.clock.t += timedelta(days=60)
    assert status(loaded)["available"] > 0


def test_an_incorrect_card_waiting_its_delay_is_still_available(loaded):
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    nx = loaded.get(f"/api/sessions/{sid}/next").json()
    loaded.post(f"/api/sessions/{sid}/answer", json={"card_id": nx["card"]["card_id"], "rating": 1})
    assert status(loaded)["available"] > 0


def test_the_peek_data_has_statuses_pinyin_and_ease(loaded):
    ch = loaded.get("/api/content/characters").json()[0]
    full = loaded.get(f"/api/content/characters/{ch['id']}").json()
    assert full["status"] == ch["status"]
    w = post(loaded, "/api/content/words", {"text": ch["hanzi"] + "人", "pinyin": "jiǎrén", "meaning": "test word", "level": 1})
    word = loaded.get(f"/api/content/words/{w['id']}").json()
    first, second = word["chars"]
    assert first["pinyin"] == ch["pinyin"] and first["status"] == ch["status"]
    assert second["missing"] and second["pinyin"] is None and second["status"] is None
    assert word["card"] is None or "ease" in word["card"]
    listed = loaded.get(f"/api/content/characters/{ch['id']}").json()["words"]
    assert [x["status"] for x in listed] == ["locked"]


def test_the_characters_of_a_guest_place_or_object_first_n_and_the_total(loaded):
    for entity in ("objects", "guests", "places"):
        item = next(o for o in loaded.get(f"/api/content/{entity}").json() if o["used_by"])
        r = loaded.get(f"/api/content/{entity}/{item['id']}/characters?limit=2").json()
        assert r["total"] == item["used_by"] and len(r["characters"]) == min(2, r["total"]), entity
        assert set(r["characters"][0]) == {"id", "hanzi", "keyword", "pinyin", "tone"}
        assert loaded.get(f"/api/content/{entity}/{item['id']}/characters?limit=0").json()["characters"] == []
    assert loaded.get("/api/content/objects/99999/characters").status_code == 404
    assert loaded.get("/api/content/words/1/characters").status_code == 404
