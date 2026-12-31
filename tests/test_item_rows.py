"""The guest, place and object lists carry their own card's due date (the Due column and the places'
status popover)."""

from contextlib import closing

from ziying import db


def test_item_rows_carry_their_cards_due_date(loaded):
    for entity, col in (("guests", "guest_id"), ("places", "place_id"), ("objects", "object_id")):
        rows = loaded.get(f"/api/content/{entity}").json()
        assert rows and all("card_due_at" in r for r in rows), entity
        item = next(r for r in rows if r["card_id"])
        with closing(db.connect(loaded.home / "ziying.db")) as c:
            c.execute("UPDATE card SET state = 'review', due_at = '2026-12-20T08:00:00+00:00' WHERE id = ?", (item["card_id"],))
            c.commit()
        again = next(r for r in loaded.get(f"/api/content/{entity}").json() if r["id"] == item["id"])
        assert again["card_due_at"] == "2026-12-20T08:00:00+00:00" and again["card_state"] == "review"
        one = loaded.get(f"/api/content/{entity}/{item['id']}").json()
        assert one["card_due_at"] == "2026-12-20T08:00:00+00:00", col


def test_a_place_is_created_with_its_spots_in_one_request(client):
    spots = [{"tone": t, "name": {1: "Welcome desk", 5: "Balcony"}.get(t)} for t in range(1, 6)]
    made = client.post("/api/content/places", json={"final": "-ei", "name": "Place EI", "level": 1, "notes": None, "spots": spots})
    assert made.status_code in (200, 201), made.text
    assert [s["name"] for s in made.json()["spots"]] == ["Welcome desk", None, None, None, "Balcony"]
    # a place that cannot be saved leaves nothing behind
    assert client.post("/api/content/places", json={"final": "-ei", "name": "Again", "spots": spots}).status_code == 409
    assert len(client.get("/api/content/places").json()) == 1
