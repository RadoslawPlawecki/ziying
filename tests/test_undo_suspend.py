"""Suspend acts at once and offers Undo: an item's suspend says which cards it changed, and Undo puts back exactly
those through /api/cards/suspend. Suspension is not in review_log, so Undo leaves the log as it was."""
from contextlib import closing

from conftest import post

from ziying import db


def suspended(char_id):
    with closing(db.connect()) as c:
        return {r[0]: r[1] for r in c.execute("SELECT id, suspended FROM card WHERE character_id = ? ORDER BY id", (char_id,))}


def test_undo_of_an_items_suspend_restores_exactly_the_cards_it_changed(loaded):
    client = loaded
    ch = client.get("/api/content/characters").json()[0]
    cards = list(suspended(ch["id"]))
    assert len(cards) >= 2
    post(client, f"/api/cards/{cards[0]}/suspend", {"suspended": True})  # one card suspended on its own
    with closing(db.connect()) as c:
        log = c.execute("SELECT COUNT(*) FROM review_log").fetchone()[0]

    r = post(client, f"/api/content/characters/{ch['id']}/suspend", {"suspended": True})
    assert r["changed"] == cards[1:] and r["cards"] == len(cards)
    assert set(suspended(ch["id"]).values()) == {1}

    post(client, "/api/cards/suspend", {"card_ids": r["changed"], "suspended": False})  # Undo
    assert suspended(ch["id"]) == {cards[0]: 1, **{c: 0 for c in cards[1:]}}
    with closing(db.connect()) as c:
        assert c.execute("SELECT COUNT(*) FROM review_log").fetchone()[0] == log


def test_undo_of_unsuspend_suspends_again(loaded):
    client = loaded
    ch = client.get("/api/content/characters").json()[0]
    post(client, f"/api/content/characters/{ch['id']}/suspend", {"suspended": True})
    r = post(client, f"/api/content/characters/{ch['id']}/suspend", {"suspended": False})
    assert sorted(r["changed"]) == sorted(suspended(ch["id"]))
    post(client, "/api/cards/suspend", {"card_ids": r["changed"], "suspended": True})
    assert set(suspended(ch["id"]).values()) == {1}


def test_a_card_suspended_in_review_comes_back_after_undo(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    post(client, f"/api/cards/{card['card_id']}/suspend", {"suspended": True})  # Never show again
    assert client.get(f"/api/sessions/{sid}/next").json()["card"]["card_id"] != card["card_id"]
    post(client, f"/api/cards/{card['card_id']}/suspend", {"suspended": False})  # Undo
    served = set()
    for _ in range(40):
        nx = client.get(f"/api/sessions/{sid}/next").json()
        if nx["done"] or not nx.get("card"):
            break
        served.add(nx["card"]["card_id"])
        post(client, f"/api/sessions/{sid}/answer", {"card_id": nx["card"]["card_id"], "rating": 4})
    assert card["card_id"] in served
