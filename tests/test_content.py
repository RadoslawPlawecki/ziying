"""Vocabulary labels, pickers (lookup), guest categories, places and their spots, completeness."""

import sqlite3

import pytest

from conftest import CONTENT, post, upload


# ------------------------------------------------------------------ 2. labels
def test_custom_labels_change_only_the_labels_payload(loaded):
    client = loaded
    default = client.get("/api/labels").json()
    assert default["preset"] == "memory-palace"
    assert {k: default["labels"][k] for k in ("guest", "places", "spot", "object", "scene")} == {
        "guest": "Guest", "places": "Places", "spot": "Spot", "object": "Object", "scene": "Scene"}
    assert default["labels"]["review_scene_read"] == "Scene · read"
    export_before = client.get("/api/export").json()
    template_before = client.get("/api/import/templates/characters.csv").text

    r = client.put("/api/settings", json={"labels_preset": "custom", "labels": {
        "guest": "Visitor", "guests": "Visitors", "review_guest": "Visitor drill", "rating_2": "Hard"}})
    assert r.status_code == 200, r.text
    lab = client.get("/api/labels").json()["labels"]
    assert lab["guest"] == "Visitor" and lab["guests"] == "Visitors" and lab["place"] == "Place"
    assert client.get("/api/settings").json()["labels"]["labels"]["rating_2"] == "Hard"
    sid = post(client, "/api/sessions", {"kinds": ["guest"]})["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert card["kind"] == "guest" and card["kind_label"] == "Visitor drill"  # the kind id itself is unchanged
    assert card["buttons"][1]["label"] == "Hard"

    # data, field names and formats do not change
    export_after = client.get("/api/export").json()
    for key in ("guests", "places", "objects", "characters", "table_card"):
        assert export_after[key] == export_before[key]
    assert client.get("/api/import/templates/characters.csv").text == template_before
    assert set(client.get("/api/content/guests").json()[0]) >= {"initial", "name", "category"}
    assert client.put("/api/settings", json={"labels": {"actor": "x"}}).status_code == 400


def test_theatre_preset_applies_its_terms(client):
    client.put("/api/settings", json={"labels_preset": "theatre"})
    lab = client.get("/api/labels").json()["labels"]
    assert [lab[k] for k in ("guest", "place", "spot", "object", "scene")] == ["Performer", "Stage", "Mark", "Prop", "Scene"]
    assert lab["guests"] == "Performers" and lab["review_object"] == "Prop review"
    assert client.put("/api/settings", json={"labels_preset": "nope"}).status_code == 400


# ------------------------------------------------------------------ 3. object lookup
def test_object_lookup_resolves_meanings_and_never_creates(client):
    for glyph, meaning in (("冫", "Ice"), ("氵", "Water"), ("水", "Water"), ("口", "Mouth")):
        post(client, "/api/content/objects", {"glyph": glyph, "meaning": meaning})
    look = lambda t, q: client.get("/api/lookup", params={"type": t, "q": q}).json()  # noqa: E731

    assert [m["key"] for m in look("object", "Ice")] == ["冫"]  # meaning -> glyph
    assert look("object", "ice")[0]["key"] == "冫"  # case-insensitive
    assert look("object", "冫")[0]["key"] == "冫"
    water = look("object", "water")
    assert {m["key"] for m in water} == {"氵", "水"} and all(m["rank"] == 1 for m in water)  # ambiguous: several
    assert look("object", "Unknown thing") == []
    assert len(client.get("/api/content/objects").json()) == 4  # lookup never creates
    # an object needs a glyph: a meaning alone never creates one
    assert client.post("/api/content/objects", json={"meaning": "Fire"}).status_code == 400
    assert client.post("/api/content/objects", json={"glyph": "火"}).status_code == 400  # and a meaning
    assert len(client.get("/api/content/objects").json()) == 4

    post(client, "/api/content/guests", {"initial": "f-", "name": "Fopke", "category": "male"})
    post(client, "/api/content/guests", {"initial": "zh-", "name": "Fiona", "category": "female"})
    post(client, "/api/content/guests", {"initial": "sh-", "name": "Elf", "category": "fictional"})
    assert [m["key"] for m in look("guest", "f")] == ["f-", "zh-", "sh-"]  # exact key, prefix, substring
    assert look("guest", "f-")[0]["label"] == "f- Fopke (Male)"
    post(client, "/api/content/places", {"final": "-ei", "name": "Fēijī chǎng"})
    assert look("place", "feiji")[0]["key"] == "-ei"  # tone marks ignored
    assert look("place", "ei")[0]["key"] == "-ei"
    assert client.get("/api/lookup", params={"type": "prop", "q": "x"}).status_code == 400

    # saving a character with an unknown object is refused and creates nothing
    r = client.post("/api/content/characters", json={"hanzi": "甲", "level": 1, "objects": ["Unknown"]})
    assert r.status_code == 400
    assert len(client.get("/api/content/objects").json()) == 4 and client.get("/api/content/characters").json() == []


# ------------------------------------------------------------------ 4. guest categories
def test_guest_category_is_required_and_round_trips(client):
    assert client.post("/api/content/guests", json={"initial": "m-", "name": "Guest M"}).status_code == 400
    r = client.post("/api/content/guests", json={"initial": "m-", "name": "Guest M", "category": "robot"})
    assert r.status_code == 400
    g = post(client, "/api/content/guests", {"initial": "m-", "name": "Guest M", "category": "custom"})
    assert g["category"] == "custom" and g["category_label"] == "Custom"
    r = client.put("/api/settings", json={"guest_custom_category_label": "Animal"}).json()
    assert r["category_labels"]["custom"] == "Animal"
    assert client.get("/api/settings").json()["category_labels"] == {
        "male": "Male", "female": "Female", "fictional": "Fictional", "custom": "Animal"}
    assert client.get("/api/lookup", params={"type": "guest", "q": "m"}).json()[0]["label"] == "m- Guest M (Animal)"
    sid = post(client, "/api/sessions", {"kinds": ["guest"]})["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert client.get(f"/api/cards/{card['card_id']}/answer").json()["item"]["category_label"] == "Animal"
    client.put(f"/api/content/guests/{g['id']}", json={"category": "female"})
    assert client.put(f"/api/content/guests/{g['id']}", json={"category": None}).status_code == 400

    export = client.get("/api/export").json()
    assert {"initial": "m-", "name": "Guest M", "category": "female"}.items() <= export["guests"][0].items()

    rep = upload(client, {"guests": [{"initial": "n-", "name": "Guest N", "category": "fictional"}]}, dry_run=False)
    assert rep["applied"], rep
    rep = upload(client, {"guests": [{"initial": "p-", "name": "Guest P"}]}, dry_run=True)
    assert rep["errors"] == ["guest p-: category is missing"]
    assert upload(client, {"guests": [{"initial": "q-", "name": "Q", "category": "nope"}]}, dry_run=True)["errors"]

    assert client.get("/api/import/templates/guests.csv").text.splitlines()[0] == "initial,name,category,level,notes"
    rep = upload(client, "initial,name,category,level,notes\nb-,Guest B,male,,\n", dry_run=False, name="guests.csv")
    assert rep["applied"], rep
    cats = {x["initial"]: x["category"] for x in client.get("/api/content/guests").json()}
    assert cats == {"m-": "female", "n-": "fictional", "b-": "male"}
    rep = upload(client, "initial,name,category,level,notes\nd-,Guest D,,,\n", dry_run=True, name="guests.csv")
    assert rep["errors"] == ["guest d-: category is missing"]


# ------------------------------------------------------------------ 5. spots
def test_every_place_has_its_own_spots(client):
    a = post(client, "/api/content/places", {"final": "-ei", "name": "Place A"})
    b = post(client, "/api/content/places", {"final": "-ou", "name": "Place B"})
    assert [s["tone"] for s in a["spots"]] == [1, 2, 3, 4, 5] and all(s["name"] is None for s in a["spots"])
    post(client, "/api/content/guests", {"initial": "f-", "name": "Guest F", "category": "male"})
    post(client, "/api/content/objects", {"glyph": "口", "meaning": "Mouth"})
    assert client.put(f"/api/content/places/{a['id']}/spots/2", json={"name": "Kitchen", "notes": "by the window"}).json()["name"] == "Kitchen"
    client.put(f"/api/content/places/{b['id']}/spots/2", json={"name": "Attic"})
    assert client.put(f"/api/content/places/{a['id']}/spots/6", json={"name": "x"}).status_code == 400

    base = {"keyword": "K", "level": 1, "guest": "f-", "objects": ["口"], "scene": "S", "tone": 2}
    one = post(client, "/api/content/characters", {**base, "hanzi": "甲", "pinyin": "féi", "place_id": a["id"]})
    two = post(client, "/api/content/characters", {**base, "hanzi": "乙", "pinyin": "lóu", "place_id": b["id"]})
    assert one["spot"]["name"] == "Kitchen" and two["spot"]["name"] == "Attic"  # same tone, own place's spot
    assert "spot" not in {d[0] for d in sqlite3.connect(client.home / "ziying.db").execute("SELECT * FROM character").description}

    # the Places API: each place with its five spots and the characters at each
    places = {p["final"]: p for p in client.get("/api/content/places").json()}
    spot2 = places["-ei"]["spots"][1]
    assert spot2["name"] == "Kitchen" and [c["hanzi"] for c in spot2["characters"]] == ["甲"] and spot2["character_count"] == 1
    assert len(places["-ou"]["spots"]) == 5 and places["-ou"]["spots"][1]["characters"][0]["hanzi"] == "乙"
    detail = client.get(f"/api/content/places/{a['id']}").json()
    assert detail["spots"][1]["characters"][0]["hanzi"] == "甲" and detail["used_by"][0]["hanzi"] == "甲"

    # the scene card answer side shows place + spot; the live preview resolves place + tone
    sid = post(client, "/api/sessions", {"kinds": ["scene_read"]})["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    item = client.get(f"/api/cards/{card['card_id']}/answer").json()["item"]
    assert item["place"]["final"] in ("-ei", "-ou") and item["spot"]["name"] in ("Kitchen", "Attic")
    assert client.get("/api/spot", params={"place_id": a["id"], "tone": "2"}).json()["spot"]["name"] == "Kitchen"
    assert client.get("/api/spot", params={"place_id": a["id"], "tone": "3"}).json()["spot"]["named"] is False
    # a spot with characters keeps its name
    assert client.put(f"/api/content/places/{a['id']}/spots/2", json={"name": ""}).status_code == 400
    # moving a character to a tone whose spot has no name is refused
    r = client.put(f"/api/content/characters/{one['id']}", json={"tone": 3, "pinyin": "fěi"})
    assert r.status_code == 400 and r.json()["missing"] == ["spot"]

    # import: JSON spots and spots.csv
    rep = upload(client, {"places": [{"final": "-ei", "spots": [{"tone": 1, "name": "Hall"}, {"tone": 2, "name": None}]}]},
                 dry_run=False)
    assert rep["applied"], rep
    spots = client.get(f"/api/content/places/{a['id']}").json()["spots"]
    assert spots[0]["name"] == "Hall" and spots[1]["name"] == "Kitchen"  # empty never erases
    rep = upload(client, "final,tone,name,notes\n-ei,4,Cellar,\n", dry_run=False, name="spots.csv")
    assert rep["applied"], rep
    rep = upload(client, "final,tone,name,notes\n-an,1,Porch,\n", dry_run=True, name="spots.csv")
    assert any("-an" in e for e in rep["errors"])  # unknown place: an error, never a stub
    export = client.get("/api/export").json()
    ei = next(x for x in export["places"] if x["final"] == "-ei")
    assert {"tone": 4, "name": "Cellar", "notes": None} in ei["spots"]


# ------------------------------------------------------------------ 6. completeness
FULL = {"hanzi": "甲", "keyword": "Keyword one", "pinyin": "jiǎ", "tone": 3, "level": 14, "guest": "f-", "place": "-ei",
        "objects": ["乙"], "scene": "Scene."}


@pytest.mark.parametrize("field", ["keyword", "pinyin", "tone", "level", "guest", "place", "objects"])
def test_a_character_missing_any_field_is_rejected(loaded, field):
    body = {**FULL, "hanzi": "戊", field: [] if field == "objects" else None}
    r = loaded.post("/api/content/characters", json=body)
    assert r.status_code == 400, r.text
    assert field in r.json()["missing"]
    assert all(c["hanzi"] != "戊" for c in loaded.get("/api/content/characters").json())
    rep = upload(loaded, {"characters": [body]}, dry_run=True)
    assert rep["errors"] and "戊" in rep["errors"][0]


def test_completeness_rules(loaded):
    client = loaded
    # all missing fields are listed at once
    r = client.post("/api/content/characters", json={"hanzi": "戊", "level": 14})
    assert r.status_code == 400
    assert r.json()["missing"] == ["keyword", "pinyin", "tone", "guest", "place", "objects"]
    # the scene is optional
    r = client.post("/api/content/characters", json={**FULL, "hanzi": "戌", "scene": None})
    assert r.status_code == 200, r.text
    assert r.json()["missing"] == []
    # a named spot for place + tone is required
    r = client.post("/api/content/characters", json={**FULL, "hanzi": "戊", "pinyin": "wú", "tone": 2})
    assert r.status_code == 400 and r.json()["missing"] == ["spot"]
    # pinyin must carry the tone mark of the tone; no mark only for tone 5
    for pinyin, tone in (("jia", 3), ("jiā", 3), ("jiǎ jiǎ", 3)):
        r = client.post("/api/content/characters", json={**FULL, "hanzi": "戊", "pinyin": pinyin, "tone": tone})
        assert r.status_code == 400 and "pinyin" in r.json()["missing"], (pinyin, r.text)
    # a tone number is turned into a mark
    ok = post(client, "/api/content/characters", {**FULL, "hanzi": "戊", "pinyin": "jia3", "tone": 3})
    assert ok["pinyin"] == "jiǎ"
    # one character only
    r = client.post("/api/content/characters", json={**FULL, "hanzi": "你好"})
    assert r.status_code == 400 and "hanzi" in r.json()["missing"]
    # a complete one gets all its cards at once
    assert {c["kind"] for c in ok["cards"]} == {"scene_read", "scene_write"}
    g = post(client, "/api/content/guests", {"initial": "w-", "name": "Guest W", "category": "female"})
    assert next(x for x in client.get("/api/content/guests").json() if x["id"] == g["id"])["card_state"] == "new"
    p = post(client, "/api/content/places", {"final": "-u", "name": "Place U"})
    assert next(x for x in client.get("/api/content/places").json() if x["id"] == p["id"])["card_id"]
    # nothing is reference only: every item has its cards
    db = sqlite3.connect(client.home / "ziying.db")
    for table, kind in (("guest", "guest"), ("place", "place"), ("object", "object")):
        assert db.execute(f"SELECT COUNT(*) FROM {table} t WHERE NOT EXISTS "
                          f"(SELECT 1 FROM card c WHERE c.kind = '{kind}' AND c.{table}_id = t.id)").fetchone()[0] == 0
    assert db.execute("SELECT COUNT(*) FROM character").fetchone()[0] * 2 == db.execute(
        "SELECT COUNT(*) FROM card WHERE character_id IS NOT NULL").fetchone()[0]
    assert client.get("/api/needs-attention").json()["total"] == 0
    # an item a character uses cannot be deleted (it would leave the character incomplete)
    gid = next(x["id"] for x in client.get("/api/content/guests").json() if x["initial"] == "f-")
    assert client.delete(f"/api/content/guests/{gid}").status_code == 400
    assert client.delete(f"/api/content/guests/{g['id']}").status_code == 200


def test_import_lists_every_problem_and_writes_nothing(client):
    bad = {
        "guests": [{"initial": "f-", "name": "Guest F"}],  # no category
        "places": [{"final": "-ei"}],  # no name
        "objects": [{"glyph": "口"}],  # no meaning
        "characters": [{**FULL, "objects": ["口", "冫"], "guest": "x-"}],  # unknown guest and object
    }
    rep = upload(client, bad, dry_run=False)
    assert not rep["applied"]
    text = "\n".join(rep["errors"])
    for expected in ("guest f-: category is missing", "place -ei: name is missing", "object 口: meaning is missing",
                     "guest 'x-' does not exist", "object '冫' does not exist"):
        assert expected in text, text
    for entity in ("guests", "places", "objects", "characters"):
        assert client.get(f"/api/content/{entity}").json() == []  # nothing written, no stubs


def test_old_format_files_are_refused(client):
    import io

    r = client.post("/api/import", files={"file": ("old.json", io.BytesIO(b'{"format": "other-content/1", "actors": []}'))},
                    data={"dry_run": "true"})
    assert r.status_code == 400
    rep = upload(client, {"actors": [{"initial": "f-"}]}, dry_run=True)
    assert rep["errors"] and "earlier version" in rep["errors"][0]


def test_example_file_imports_cleanly(client):
    import json
    from pathlib import Path

    example = json.loads((Path(__file__).resolve().parents[1] / "examples" / "example-content.json").read_text(encoding="utf-8"))
    rep = upload(client, example, dry_run=False)
    assert rep["applied"] and not rep["errors"], rep
    assert client.get("/api/needs-attention").json()["total"] == 0


def test_quick_edit_keeps_items_complete(loaded):
    client = loaded
    o = next(x for x in client.get("/api/content/objects").json() if x["glyph"] == "口")
    assert client.put(f"/api/content/objects/{o['id']}", json={"meaning": ""}).status_code == 400
    assert client.put(f"/api/content/objects/{o['id']}", json={"meaning": "Big mouth"}).json()["meaning"] == "Big mouth"
    assert CONTENT["objects"][2]["meaning"] == "Mouth"


def test_characters_can_be_filtered(loaded):
    client = loaded
    every = client.get("/api/content/characters").json()
    assert every and {"status", "guest_id", "place_id"} <= set(every[0])
    first = every[0]
    by = lambda **kw: client.get("/api/content/characters", params=kw).json()  # noqa: E731
    assert all(r["level"] == first["level"] for r in by(level=first["level"]))
    assert all(r["tone"] == first["tone"] for r in by(tone=first["tone"]))
    assert all(r["guest_id"] == first["guest_id"] for r in by(guest_id=first["guest_id"]))
    assert all(r["place_id"] == first["place_id"] for r in by(place_id=first["place_id"]))
    obj = client.get("/api/content/objects").json()[0]
    with_obj = by(object_id=obj["id"])
    assert all(obj["glyph"] in (r["objects"] or "") for r in with_obj)
    assert len(by(audio=True)) + len(by(audio=False)) == len(every)
    assert len(by(gif=True)) + len(by(gif=False)) == len(every)
    assert sum(len(by(status=st)) for st in ("attention", "suspended", "mastered", "learning", "new", "review")) == len(every)
    assert {r["status"] for r in every} <= {"attention", "new"}  # nothing reviewed yet
    client.post(f"/api/content/characters/{first['id']}/suspend", json={"suspended": True})
    if not first["missing"]:
        assert [r["id"] for r in by(status="suspended")] == [first["id"]]
    assert client.get("/api/content/characters", params={"status": "nope"}).status_code == 400
    assert by(q="no such thing at all") == []


def test_item_lists_carry_the_level_their_card_is_reviewed_with(loaded):
    client = loaded
    chars = client.get("/api/content/characters").json()
    for entity, col in (("guests", "guest_id"), ("places", "place_id")):
        for row in client.get(f"/api/content/{entity}").json():
            lows = [c["level"] for c in chars if c[col] == row["id"]]
            assert row["level_from_characters"] == (min(lows) if lows else None)
            assert row["level_effective"] == (row["level"] if row["level"] is not None else row["level_from_characters"])
    objs = client.get("/api/content/objects").json()
    assert all(o["level_effective"] == (o["level"] if o["level"] is not None else o["level_from_characters"]) for o in objs)


def test_needs_attention_says_which_fields_to_fill_in(loaded):
    """Rows from older versions can be incomplete; the page asks for exactly the missing fields."""
    from ziying import db

    client = loaded
    conn = db.connect()
    try:
        g = conn.execute("SELECT id, initial FROM guest ORDER BY id LIMIT 1").fetchone()
        conn.execute("UPDATE guest SET category = NULL, missing = '[\"category\"]' WHERE id = ?", (g["id"],))
        ch = conn.execute("SELECT id, place_id, tone FROM character ORDER BY id LIMIT 1").fetchone()
        conn.execute("UPDATE spot SET name = NULL WHERE place_id = ? AND tone = ?", (ch["place_id"], ch["tone"]))
        conn.commit()
        from ziying import content
        content.refresh_missing(conn)
        conn.commit()
    finally:
        conn.close()
    d = client.get("/api/needs-attention").json()
    guest = next(r for r in d["guests"] if r["id"] == g["id"])
    assert guest["fields"] == ["category"] and guest["values"]["initial"] == g["initial"]
    char = next(r for r in d["characters"] if r["id"] == ch["id"])
    assert "spot" in char["fields"]
    assert char["spot"]["place_id"] == ch["place_id"] and char["spot"]["tone"] == ch["tone"]
    # filling them in clears the list
    assert client.put(f"/api/content/guests/{g['id']}", json={"category": "male"}).status_code == 200
    client.put(f"/api/content/places/{ch['place_id']}/spots/{ch['tone']}", json={"name": "Hall"})
    d = client.get("/api/needs-attention").json()
    assert all(r["id"] != g["id"] for r in d["guests"]) and all(r["id"] != ch["id"] for r in d["characters"])


def test_objects_say_whether_a_stroke_gif_can_be_made(loaded):
    from ziying import resources
    strokes = resources.root() / "strokes"
    strokes.mkdir(parents=True, exist_ok=True)
    rows = loaded.get("/api/content/objects").json()
    assert rows, "the loaded fixture has objects"
    glyph = rows[0]["glyph"]
    (strokes / f"{glyph}.json").write_text("{}", encoding="utf-8")
    by_glyph = {r["glyph"]: r for r in loaded.get("/api/content/objects").json()}
    assert by_glyph[glyph]["has_stroke_data"] is True
    others = [r for g, r in by_glyph.items() if g != glyph]
    assert all(r["has_stroke_data"] is False for r in others)
