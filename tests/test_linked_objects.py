"""A character that is also an object: the link, what is shared, the queue order, deleting, import and export."""

import io
import json
from contextlib import closing

import pytest

from conftest import CONTENT, drain, install_fake_resources, post, upload
from ziying import content, db, importer

GIF = b"GIF89a" + b"\0" * 20


def obj(client, glyph):
    return next(o for o in client.get("/api/content/objects").json() if o["glyph"] == glyph)


def char(client, hanzi):
    cid = next(c["id"] for c in client.get("/api/content/characters").json() if c["hanzi"] == hanzi)
    return client.get(f"/api/content/characters/{cid}").json()


def conn_of(client):
    return closing(db.connect(client.home / "ziying.db"))


def character(hanzi, level, objects, order=None, keyword=None):
    return {"hanzi": hanzi, "keyword": keyword or f"Keyword {hanzi}", "pinyin": "fēi", "tone": 1, "level": level, "order": order,
            "guest": "f-", "place": "-ei", "objects": objects}


def load(client, characters, objects=()):
    """The shared content without its characters, and these characters."""
    rep = upload(client, {**CONTENT, "objects": [*CONTENT["objects"], *objects], "characters": characters}, dry_run=False)
    assert rep["applied"], rep


def new_cards(client, scope=None):
    """(kind, glyph) of every new card, in the order a session introduces them."""
    sid = post(client, "/api/sessions", {"mode": "new", **(scope or {})})["session_id"]
    seen = drain(client, sid, rating=3, limit=200)
    out = []
    with conn_of(client) as c:
        for card in dict.fromkeys(x["card_id"] for x in seen):
            row = c.execute("SELECT * FROM card WHERE id = ?", (card,)).fetchone()
            out.append((row["kind"], content.card_parts(c, row)[0]))
    return out


@pytest.fixture()
def linked(loaded):
    """乙 is an object of the shared content; here it is also a character, and the two are linked."""
    body = {"hanzi": "乙", "keyword": "second", "pinyin": "ēi", "tone": 1, "level": 20, "guest": "f-", "place": "-ei", "objects": ["冫"]}
    post(loaded, "/api/content/characters", {**body, "as_object": True})
    return loaded


# ------------------------------------------------------------------ migration
def test_migration_adds_the_link_and_can_run_again(tmp_path):
    path = tmp_path / "v9.db"
    with closing(db.connect(path)) as c:
        db.init_db(c)
        assert importer.import_content(c, {**CONTENT, "objects": [*CONTENT["objects"], {"glyph": "甲", "meaning": "Shell"}]}, dry_run=False)["applied"]
        # back to the v9 shape
        c.execute("DROP INDEX object_character")
        c.execute("ALTER TABLE object DROP COLUMN character_id")
        c.execute("PRAGMA user_version = 9")
        before = [tuple(r) for r in c.execute("SELECT * FROM object ORDER BY id")]
        cards = [tuple(r) for r in c.execute("SELECT * FROM card ORDER BY id")]
    for version in (9, 9, None):  # the upgrade, the same step on a database that has the column, and a plain start
        with closing(db.connect(path)) as c:
            if version:
                c.execute(f"PRAGMA user_version = {version}")
            db.init_db(c)
            assert db.schema_version(c) == db.SCHEMA_VERSION == 12
            rows = [tuple(r) for r in c.execute("SELECT * FROM object ORDER BY id")]
            assert [r[:-1] for r in rows] == before and all(r[-1] is None for r in rows)  # 甲 is both, and is not linked
            assert [tuple(r) for r in c.execute("SELECT * FROM card ORDER BY id")] == cards
            fk = [tuple(r)[2:7] for r in c.execute("PRAGMA foreign_key_list(object)")]
            assert fk == [("character", "character_id", "id", "NO ACTION", "SET NULL")]
            assert any(r["name"] == "object_character" and r["unique"] for r in c.execute("PRAGMA index_list(object)"))


# ------------------------------------------------------------------ creating and linking
def test_the_character_form_creates_the_object_once(loaded):
    ch = char(loaded, "甲")
    saved = loaded.put(f"/api/content/characters/{ch['id']}", json={"as_object": True, "object_name": "Shell"}).json()
    assert (saved["linked_object"]["glyph"], saved["linked_object"]["meaning"]) == ("甲", "Shell")
    o = obj(loaded, "甲")
    assert o["character"]["hanzi"] == "甲" and o["character"]["keyword"] == "Keyword one"
    assert (o["level"], o["level_effective"], o["card_state"]) == (None, 14, "new")
    # a keyword change leaves the name alone; saving with another name changes it, and never adds a second object
    loaded.put(f"/api/content/characters/{ch['id']}", json={"keyword": "Other"})
    assert obj(loaded, "甲")["meaning"] == "Shell"
    loaded.put(f"/api/content/characters/{ch['id']}", json={"as_object": True, "object_name": "Armour"})
    assert obj(loaded, "甲")["id"] == o["id"] and obj(loaded, "甲")["meaning"] == "Armour"


def test_unticking_in_the_character_form_unlinks_and_keeps_the_object(loaded):
    """The character form is the only place that links and unlinks: as_object false unlinks, absent changes nothing."""
    ch = char(loaded, "甲")
    loaded.put(f"/api/content/characters/{ch['id']}", json={"as_object": True, "object_name": "Shell"})
    o = obj(loaded, "甲")
    loaded.put(f"/api/content/characters/{ch['id']}", json={"keyword": "Still linked"})
    assert obj(loaded, "甲")["character"]["hanzi"] == "甲"
    saved = loaded.put(f"/api/content/characters/{ch['id']}", json={"as_object": False}).json()
    assert saved["linked_object"] is None
    after = obj(loaded, "甲")
    assert (after["id"], after["meaning"], after["card_id"]) == (o["id"], "Shell", o["card_id"])
    assert not after.get("character")


def test_the_name_defaults_to_the_keyword_and_an_existing_object_keeps_its_own(loaded):
    loaded.put(f"/api/content/characters/{char(loaded, '甲')['id']}", json={"as_object": True, "object_name": " "})
    assert obj(loaded, "甲")["meaning"] == "Keyword one"
    before = obj(loaded, "乙")
    post(loaded, "/api/content/characters", {"hanzi": "乙", "keyword": "second", "pinyin": "ēi", "tone": 1, "level": 20,
                                             "guest": "f-", "place": "-ei", "objects": ["冫"], "as_object": True})
    after = obj(loaded, "乙")
    assert (after["id"], after["meaning"], after["card_id"]) == (before["id"], "Second", before["card_id"])
    assert after["character"]["hanzi"] == "乙"


def test_an_object_links_to_the_character_with_its_glyph(loaded):
    ch = char(loaded, "甲")
    m = loaded.get("/api/glyph", params={"glyph": "甲"}).json()
    assert m["character"] == {"id": ch["id"], "hanzi": "甲", "keyword": "Keyword one", "audio_url": None} and m["object"] is None
    o = post(loaded, "/api/content/objects", {"glyph": "甲", "meaning": None, "character_id": ch["id"]})
    assert o["meaning"] == "Keyword one" and o["character"]["id"] == ch["id"]
    # its glyph is the character's now
    r = loaded.put(f"/api/content/objects/{o['id']}", json={"glyph": "丙"})
    assert r.status_code == 400 and r.json()["field"] == "glyph"
    # another glyph cannot be linked, and nothing is saved then
    r = loaded.post("/api/content/objects", json={"glyph": "人", "meaning": "Person", "character_id": ch["id"]})
    assert r.status_code == 400 and "glyphs differ" in r.json()["detail"]
    assert all(x["glyph"] != "人" for x in loaded.get("/api/content/objects").json())


def test_the_glyph_follows_the_character(linked):
    ch = char(linked, "乙")
    linked.put(f"/api/content/characters/{ch['id']}", json={"hanzi": "己"})
    assert obj(linked, "己")["character"]["hanzi"] == "己"
    r = linked.put(f"/api/content/characters/{ch['id']}", json={"hanzi": "口"})  # there is an object 口
    assert r.status_code == 400 and r.json()["field"] == "hanzi"
    assert char(linked, "己")["linked_object"]["glyph"] == "己"


def test_the_stroke_gif_and_the_recording_are_the_characters(linked):
    install_fake_resources(linked.home)
    ch, o = char(linked, "乙"), obj(linked, "乙")
    files = lambda n: {"file": (n, io.BytesIO(GIF), "image/gif")}  # noqa: E731
    sent = linked.post("/api/media", files=files("a.gif"), data={"kind": "stroke", "object_id": str(o["id"])}).json()
    path = char(linked, "乙")["stroke_gif_path"]
    assert path and sent["id"] == o["id"] and sent["stroke_gif_path"] == path == obj(linked, "乙")["stroke_gif_path"]
    linked.post("/api/media", files=files("b.gif"), data={"kind": "stroke", "character_id": str(ch["id"])})
    newest = char(linked, "乙")["stroke_gif_path"]
    assert newest != path and obj(linked, "乙")["stroke_gif_path"] == newest
    linked.put(f"/api/content/characters/{ch['id']}", json={"audio_auto": "tu3"})
    assert obj(linked, "乙")["character"]["audio_url"].endswith("tu3.mp3")
    # the object's card has no sound
    assert linked.get(f"/api/cards/{o['card_id']}/answer").json()["media"] == {"audio": None, "gif": f"/media/{newest}"}

    card = obj(linked, "乙")["card_id"]
    o = linked.put(f"/api/content/objects/{o['id']}", json={"character_id": None}).json()
    assert o["character"] is None and (o["glyph"], o["stroke_gif_path"]) == ("乙", newest)
    assert obj(linked, "乙")["card_id"] == card and char(linked, "乙")["linked_object"] is None


def test_linking_keeps_the_schedule_and_the_review_log(loaded):
    sid = post(loaded, "/api/sessions", {"mode": "new", "kinds": ["object"]})["session_id"]
    drain(loaded, sid, rating=3)
    with conn_of(loaded) as c:
        state = lambda: ([tuple(r) for r in c.execute("SELECT * FROM card WHERE kind = 'object' ORDER BY id")],  # noqa: E731
                         [tuple(r) for r in c.execute("SELECT * FROM review_log ORDER BY id")])
        before = state()
        post(loaded, "/api/content/characters", {"hanzi": "乙", "keyword": "second", "pinyin": "ēi", "tone": 1, "level": 20,
                                                 "guest": "f-", "place": "-ei", "objects": ["冫"], "as_object": True})
        assert state() == before
        loaded.put(f"/api/content/objects/{obj(loaded, '乙')['id']}", json={"character_id": None})
        assert state() == before


def test_finding_objects_that_are_characters_links_only_the_chosen(loaded):
    for g in "甲丙":
        post(loaded, "/api/content/objects", {"glyph": g, "meaning": f"Object {g}"})
    found = loaded.get("/api/object-links").json()
    assert [(x["glyph"], x["meaning"], x["keyword"]) for x in found] == [("甲", "Object 甲", "Keyword one"), ("丙", "Object 丙", "Keyword two")]
    assert post(loaded, "/api/object-links", {"object_ids": [found[0]["id"]]}) == {"linked": 1}
    assert obj(loaded, "甲")["character"] and obj(loaded, "丙")["character"] is None
    assert [x["glyph"] for x in loaded.get("/api/object-links").json()] == ["丙"]
    # all or nothing
    r = loaded.post("/api/object-links", json={"object_ids": [found[1]["id"], obj(loaded, "口")["id"]]})
    assert r.status_code == 400 and obj(loaded, "丙")["character"] is None


def test_search_finds_both(linked):
    groups = {g["kind"]: [i["key"] for i in g["items"]] for g in linked.get("/api/search", params={"q": "乙"}).json()["groups"]}
    assert groups == {"character": ["乙"], "object": ["乙"]}


# ------------------------------------------------------------------ level and queue order
def test_the_level_is_the_lowest_of_its_character_and_its_users(linked):
    assert obj(linked, "乙")["level_effective"] == 14  # 甲 on level 14 uses it, the character is on 20
    o = obj(linked, "乙")
    linked.put(f"/api/content/objects/{o['id']}", json={"level": 17})
    assert obj(linked, "乙")["level_effective"] == 17


def test_the_object_card_comes_right_after_its_characters_scene_cards(client):
    load(client, [character("日", 5, ["冫"], 1), character("人", 5, ["冫"], 2)], [{"glyph": "日", "meaning": "Sun", "character": "日"}])
    order = new_cards(client, {"level": 5})
    i = order.index(("scene_read", "日"))
    assert order[i:i + 5] == [("scene_read", "日"), ("scene_write", "日"), ("object", "日"), ("scene_read", "人"), ("scene_write", "人")]


def test_the_object_card_comes_after_its_character_without_lesson_positions(client):
    load(client, [character("日", 5, ["冫"]), character("人", 5, ["冫"])], [{"glyph": "日", "meaning": "Sun", "character": "日"}])
    order = new_cards(client, {"level": 5})
    assert order.index(("object", "日")) > max(order.index(("scene_read", "日")), order.index(("scene_write", "日")))


def test_an_object_used_earlier_is_introduced_before_the_character_that_uses_it(client):
    """日 is a character on level 5 and a component of 明 on level 3: the object comes right before 明, and the
    character 日 later, on its own level."""
    load(client, [character("明", 3, ["日"], 2), character("人", 3, ["冫"], 1), character("日", 5, ["冫"], 1)],
         [{"glyph": "日", "meaning": "Sun", "character": "日"}])
    order = new_cards(client)
    i = order.index(("object", "日"))
    assert order[i - 1] == ("scene_write", "人") and order[i + 1:i + 3] == [("scene_read", "明"), ("scene_write", "明")]
    assert order.index(("scene_read", "日")) > i + 2


def test_a_character_made_of_itself_gets_the_object_first(client):
    load(client, [character("日", 5, ["日"], 1)], [{"glyph": "日", "meaning": "Sun", "character": "日"}])
    order = new_cards(client, {"level": 5})
    assert order.index(("object", "日")) < order.index(("scene_read", "日"))


def test_an_object_used_later_on_the_same_level_follows_its_character(client):
    load(client, [character("日", 5, ["冫"], 1), character("人", 5, ["冫"], 2), character("明", 5, ["日"], 3)],
         [{"glyph": "日", "meaning": "Sun", "character": "日"}])
    order = new_cards(client, {"level": 5})
    assert order[order.index(("object", "日")) - 1] == ("scene_write", "日")


# ------------------------------------------------------------------ deleting
@pytest.mark.parametrize("with_object", [False, True])
def test_deleting_a_linked_character(loaded, with_object):
    ch = char(loaded, "甲")
    loaded.put(f"/api/content/characters/{ch['id']}", json={"as_object": True, "object_name": "Shell"})
    card = obj(loaded, "甲")["card_id"]
    loaded.delete(f"/api/content/characters/{ch['id']}", params={"with_object": with_object})
    assert all(c["hanzi"] != "甲" for c in loaded.get("/api/content/characters").json())
    if with_object:
        assert all(o["glyph"] != "甲" for o in loaded.get("/api/content/objects").json())
        with conn_of(loaded) as c:
            assert c.execute("SELECT COUNT(*) FROM card WHERE id = ?", (card,)).fetchone()[0] == 0
    else:
        o = obj(loaded, "甲")
        assert (o["meaning"], o["card_id"], o["character"]) == ("Shell", card, None)


def test_the_object_cannot_go_with_the_character_while_others_use_it(linked):
    ch = char(linked, "乙")
    assert ch["linked_object"]["used_by_others"] == 1
    r = linked.delete(f"/api/content/characters/{ch['id']}", params={"with_object": True})
    assert r.status_code == 400 and char(linked, "乙")["linked_object"]  # nothing changed
    linked.delete(f"/api/content/characters/{ch['id']}")
    assert obj(linked, "乙")["character"] is None


def test_deleting_a_linked_object_leaves_the_character(loaded):
    ch = char(loaded, "甲")
    loaded.put(f"/api/content/characters/{ch['id']}", json={"as_object": True})
    assert loaded.delete(f"/api/content/objects/{obj(loaded, '甲')['id']}").status_code == 200
    after = char(loaded, "甲")
    assert after["linked_object"] is None and [c["id"] for c in after["cards"]] == [c["id"] for c in ch["cards"]]


# ------------------------------------------------------------------ import and export
def test_export_and_both_imports_keep_the_link(linked, tmp_path):
    full = json.loads(linked.get("/api/export").text)
    assert {o["glyph"]: o["character"] for o in full["objects"]} == {"冫": None, "乙": "乙", "口": None}
    for name, run in (("restored", importer.restore_full), ("imported", lambda c, d: importer.import_content(c, d, dry_run=False))):
        with closing(db.connect(tmp_path / f"{name}.db")) as c:
            db.init_db(c)
            run(c, full)
            assert [tuple(r) for r in c.execute("SELECT o.glyph, ch.hanzi FROM object o JOIN character ch ON ch.id = o.character_id")] == [("乙", "乙")]
    again = upload(linked, full, dry_run=False)
    assert again["applied"] and again["changes"] == [] and again["counts"]["objects"] == {"added": 0, "updated": 0, "unchanged": 3}


def test_import_rejects_a_link_between_different_glyphs(loaded):
    rep = upload(loaded, {"objects": [{"glyph": "冫", "meaning": "Frost", "character": "甲"}]}, dry_run=False)
    assert not rep["applied"] and any("glyphs differ" in e for e in rep["errors"])
    assert obj(loaded, "冫")["meaning"] == "Ice"
    rep = upload(loaded, {"objects": [{"glyph": "冫", "character": "冫"}]}, dry_run=False)
    assert not rep["applied"] and any("does not exist" in e for e in rep["errors"])


def test_csv_links_and_an_empty_value_never_unlinks(loaded):
    csv = "glyph,meaning,level,notes,character\n甲,Shell,,,甲\n"
    assert upload(loaded, csv, dry_run=False, name="objects.csv")["applied"]
    assert obj(loaded, "甲")["character"]["hanzi"] == "甲"
    assert upload(loaded, csv.replace(",甲\n", ",\n"), dry_run=False, name="objects.csv")["applied"]
    assert obj(loaded, "甲")["character"]["hanzi"] == "甲"
