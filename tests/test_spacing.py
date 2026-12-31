"""The order in Reviews: at least five other cards between two about the same item or with a hanzi in common, while there are
others. Only the order: the same cards end in the same state."""

import sqlite3
from contextlib import closing
from datetime import timedelta

import pytest
from conftest import T0, drain, post, upload

from ziying import content, db, reviews

HANZI = "甲乙丙丁戊己庚辛"
WORDS = ("甲乙", "丙丁", "戊甲")


@pytest.fixture()
def due(client):
    """Eight characters, two objects, one of them linked to a character, a guest, a place and three words, all in review and due, a character's
    write card right after its read card."""
    rep = upload(
        client,
        {
            "levels": [{"number": 1}],
            "guests": [{"initial": "f-", "name": "Guest F"}],
            "places": [{"final": "-ei", "name": "Place EI", "spots": [{"tone": 1, "name": "Spot"}]}],
            "objects": [{"glyph": "甲", "meaning": "Shell"}, {"glyph": "口", "meaning": "Mouth"}],
            "characters": [
                {
                    "hanzi": h,
                    "keyword": f"Keyword {i}",
                    "pinyin": "fēi",
                    "tone": 1,
                    "level": 1,
                    "order": i,
                    "guest": "f-",
                    "place": "-ei",
                    "objects": ["甲"] if i else ["口"],
                    "scene": f"Scene {i}.",
                }
                for i, h in enumerate(HANZI)
            ],
            "words": [{"text": w, "pinyin": "fēi fēi", "meaning": f"Word {w}", "level": 1} for w in WORDS],
        },
        dry_run=False,
    )
    assert rep["applied"], rep["errors"]
    client.put("/api/settings", json={"new_per_day": 100, "new_words_per_day": 100})
    learned = drain(client, post(client, "/api/sessions", {"mode": "new"})["session_id"])
    client.clock.t = T0 + timedelta(days=5)
    with closing(db.connect()) as conn:  # due as they were learned: read, then write, of each character
        for i, card in enumerate(learned):
            conn.execute("UPDATE card SET due_at = ? WHERE id = ?", (content.iso(T0 + timedelta(days=4, seconds=-i)), card["card_id"]))
        conn.commit()
    return client


def nxt(client, sid):
    return client.get(f"/api/sessions/{sid}/next").json()


def run(spacing, monkeypatch, ratings=lambda card_id, nth: 3):
    """A whole session on a copy of the data, with this spacing: the cards in their order, and how every card ends."""
    monkeypatch.setattr(reviews, "SPACING", spacing)
    with closing(sqlite3.connect(":memory:")) as conn, closing(db.connect()) as real:
        real.backup(conn)
        conn.row_factory = sqlite3.Row
        now, order = T0 + timedelta(days=5), []
        sid = reviews.start_session(conn, {"mode": "due"}, now)
        while (n := reviews.session_next(conn, sid, now)).get("card"):
            card = n["card"]["card_id"]
            reviews.answer(conn, card, ratings(card, order.count(card)), now, session_id=sid)
            order.append(card)
            assert len(order) < 100
        ends = [tuple(r) for r in conn.execute("SELECT id, state, interval_days, ease, due_at, reps, lapses, suspended FROM card ORDER BY id")]
        return order, ends


def related():
    with closing(db.connect()) as conn:
        cards = conn.execute("SELECT * FROM card").fetchall()
        return {(a["id"], b["id"]) for a in cards for b in cards if content.shares_hanzi(conn, a, b)}


def test_related_cards_stay_five_cards_apart_and_the_order_is_the_old_one_otherwise(due, monkeypatch):
    before, _ = run(0, monkeypatch)
    order, _ = run(5, monkeypatch)
    shares = related()
    row = lambda o: sum((a, b) in shares for a, b in zip(o, o[1:]))  # noqa: E731
    assert len(before) == 23 and row(before) >= 8 and row(order) == 0
    # each card is the first of the old order that is far enough, or, with none, the one whose related card is the longest ago
    left = list(before)
    for i, card in enumerate(order):
        last = order[max(0, i - 5) : i][::-1]
        near = lambda c: next((k for k, x in enumerate(last) if (x, c) in shares), None)  # noqa: E731
        free = [c for c in left if near(c) is None]
        assert card == (free[0] if free else max(left, key=lambda c: (near(c), -left.index(c))))
        left.remove(card)
    assert not left


def test_only_the_order_changes(due, monkeypatch):
    """The same ratings, every third card Incorrect first: the same cards done, as often, and every card ends the same."""
    ratings = lambda card, nth: 1 if card % 3 == 0 and nth == 0 else 2 + card % 3  # noqa: E731
    (before, ends), (after, ends_after) = run(0, monkeypatch, ratings), run(5, monkeypatch, ratings)
    assert before != after and sorted(before) == sorted(after) and ends == ends_after


def test_a_small_session_neither_waits_nor_ends_early(due):
    with closing(db.connect()) as conn:
        conn.execute("UPDATE card SET suspended = 1 WHERE character_id IS NOT (SELECT id FROM character WHERE hanzi = '甲') OR kind NOT LIKE 'scene_%'")
        conn.commit()
    seen = drain(due, post(due, "/api/sessions", {"mode": "due"})["session_id"])
    assert sorted(c["kind"] for c in seen) == ["scene_read", "scene_write"]


def test_undo_a_reload_and_going_on_later_give_the_same_next_card(due):
    sid = post(due, "/api/sessions", {"mode": "due"})["session_id"]
    for _ in range(12):
        card = nxt(due, sid)["card"]["card_id"]
        assert nxt(due, sid)["card"]["card_id"] == card  # a reload
        post(due, f"/api/sessions/{sid}/answer", {"card_id": card, "rating": 3})
        after = nxt(due, sid)["card"]["card_id"]
        post(due, f"/api/sessions/{sid}/undo", {})
        assert nxt(due, sid)["card"]["card_id"] == card
        post(due, f"/api/sessions/{sid}/answer", {"card_id": card, "rating": 3})
        due.clock.t += timedelta(minutes=30)  # gone on with later
        assert nxt(due, sid)["card"]["card_id"] == after


def test_a_card_answered_incorrect_keeps_its_delay_and_gives_way_to_others_right_after_a_related_one(due):
    sid = post(due, "/api/sessions", {"mode": "due"})["session_id"]
    shares = related()
    while not (first := nxt(due, sid)["card"])["kind"].startswith("scene_"):
        post(due, f"/api/sessions/{sid}/answer", {"card_id": first["card_id"], "rating": 3})
    wrong = first["card_id"]
    post(due, f"/api/sessions/{sid}/answer", {"card_id": wrong, "rating": 1})
    seen = [wrong]
    while len(seen) == 1 or (seen[-1], wrong) not in shares:
        card = nxt(due, sid)["card"]["card_id"]
        assert card != wrong  # its five minutes are not over
        post(due, f"/api/sessions/{sid}/answer", {"card_id": card, "rating": 3})
        seen.append(card)
    due.clock.t += timedelta(minutes=6)  # over now, but a related card was the last one: five others first
    for _ in range(5):
        card = nxt(due, sid)["card"]["card_id"]
        assert (card, wrong) not in shares
        post(due, f"/api/sessions/{sid}/answer", {"card_id": card, "rating": 3})
    assert nxt(due, sid)["card"]["card_id"] == wrong


def test_new_cards_keep_the_order_that_teaches_the_parts_first(loaded):
    loaded.put("/api/settings", json={"new_per_day": 100})
    seen = drain(loaded, post(loaded, "/api/sessions", {"mode": "new"})["session_id"])
    assert [c["kind"] for c in seen][:6] == ["guest", "place", "object", "object", "scene_read", "scene_write"]
