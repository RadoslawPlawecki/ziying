"""The order new cards come in, and what a rebuild keeps."""

from contextlib import closing

from conftest import post, upload

from ziying import db


def _character(hanzi, level, order, guest, objects=("口",)):
    return {"hanzi": hanzi, "keyword": hanzi, "pinyin": "jiā", "tone": 1, "level": level, "order": order, "guest": guest,
            "place": "-a", "objects": list(objects)}


def test_new_cards_are_ordered_by_characters_of_their_own_level_only(client):
    """Level 1: 丙 (guest b-, object 口) comes before 甲 (guest a-, object 木). Level 2 uses a- and 木 in its first
    lesson position, which must not move them ahead within level 1."""
    content = {
        "guests": [{"initial": i, "name": i, "category": "male"} for i in ("a-", "b-")],
        "places": [{"final": "-a", "name": "Place", "spots": [{"tone": 1, "name": "Gate"}]}],
        "objects": [{"glyph": "木", "meaning": "Tree"}, {"glyph": "口", "meaning": "Mouth"}],
        "characters": [_character("甲", 1, 5, "a-", ["木"]), _character("丙", 1, 3, "b-", ["口"]), _character("丁", 2, 1, "a-", ["木"])],
    }
    report = upload(client, content, dry_run=False)
    assert report["applied"], report
    client.put("/api/settings", json={"new_per_day": 100})
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    seen = []
    while card := client.get(f"/api/sessions/{sid}/next").json().get("card"):
        post(client, f"/api/sessions/{sid}/answer", {"card_id": card["card_id"], "rating": 3})
        seen.append(card["card_id"])
    with closing(db.connect()) as c:
        key = {r["id"]: (r["kind"], r["k"]) for r in c.execute(
            "SELECT c.id, c.kind, COALESCE(g.initial, p.final, o.glyph, ch.hanzi) AS k FROM card c LEFT JOIN guest g ON g.id = c.guest_id "
            "LEFT JOIN place p ON p.id = c.place_id LEFT JOIN object o ON o.id = c.object_id LEFT JOIN character ch ON ch.id = c.character_id")}
    assert [key[i] for i in seen] == [
        ("guest", "b-"), ("place", "-a"), ("object", "口"), ("scene_read", "丙"), ("scene_write", "丙"),
        ("guest", "a-"), ("object", "木"), ("scene_read", "甲"), ("scene_write", "甲"),
        ("scene_read", "丁"), ("scene_write", "丁")]


def test_rebuild_keeps_suspension_and_the_introduction_date(loaded):
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    reviewed = [loaded.get(f"/api/sessions/{sid}/next").json()["card"]["card_id"]]
    post(loaded, f"/api/sessions/{sid}/answer", {"card_id": reviewed[0], "rating": 3})
    reviewed.append(loaded.get(f"/api/sessions/{sid}/next").json()["card"]["card_id"])
    post(loaded, f"/api/sessions/{sid}/answer", {"card_id": reviewed[1], "rating": 3})
    post(loaded, f"/api/cards/{reviewed[0]}/suspend", {"suspended": True})

    def kept():
        with closing(db.connect()) as c:
            return {r["id"]: (r["suspended"], r["introduced_at"], r["due_at"]) for r in c.execute("SELECT * FROM card")}

    with closing(db.connect()) as c:  # a suspended card that was never reviewed has no log to rebuild from
        new = c.execute("SELECT id FROM card WHERE state = 'new' ORDER BY id DESC LIMIT 1").fetchone()[0]
        c.execute("UPDATE card SET suspended = 1 WHERE id = ?", (new,))
    before = kept()
    assert before[reviewed[0]][0] == 1 and before[new] == (1, None, None) and all(before[i][1] for i in reviewed)
    post(loaded, "/api/rebuild", {"confirm": True})
    assert kept() == before

    # other scheduler settings move the due dates, but still not these two
    loaded.put("/api/settings", json={"scheduler": {"name": "sm2-steps", "params": {"graduating_interval_good": 3}}})
    post(loaded, "/api/rebuild", {"confirm": True})
    assert {i: v[:2] for i, v in kept().items()} == {i: v[:2] for i, v in before.items()}
    assert kept()[reviewed[1]][2] != before[reviewed[1]][2]
