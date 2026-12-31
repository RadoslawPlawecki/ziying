"""GET /api/existing: what the user already has under a key that must be unique, while it is typed in a form."""

import pytest


def existing(client, entity, key):
    r = client.get("/api/existing", params={"entity": entity, "key": key})
    assert r.status_code == 200, r.text
    return r.json()["item"]


def test_each_kind_by_its_key_with_the_level_it_is_reviewed_with(loaded):
    word = loaded.post("/api/content/words", json={"text": "甲丙", "pinyin": "jiǎ bǐng", "meaning": "both", "level": 3}).json()
    found = {e: existing(loaded, e, k) for e, k in (("characters", "甲"), ("words", "甲丙"), ("guests", "f-"), ("places", "-ei"), ("objects", "口"))}
    assert {e: (x["key"], x["name"], x["level"]) for e, x in found.items()} == {
        "characters": ("甲", "Keyword one", 14),
        "words": ("甲丙", "both", 3),
        "guests": ("f-", "Guest F", 14),
        "places": ("-ei", "Place EI", 14),
        "objects": ("口", "Mouth", 14),
    }  # no level of their own: the lowest that uses them
    assert found["characters"]["pinyin"] == "jiǎ" and found["words"]["id"] == word["id"]
    assert found["guests"]["category"] == "Neighbours"


@pytest.mark.parametrize("entity,key", [("characters", " 甲 "), ("words", " 甲 丙 "), ("guests", " f- "), ("objects", " 口")])
def test_read_as_saving_would_read_it(loaded, entity, key):
    loaded.post("/api/content/words", json={"text": "甲丙", "pinyin": "jiǎ bǐng", "meaning": "both", "level": 3})
    assert existing(loaded, entity, key)["key"] == "".join(key.split())


@pytest.mark.parametrize("entity,key", [("characters", "乙"), ("guests", "f"), ("guests", ""), ("places", "ei"), ("objects", "甲"), ("words", "甲")])
def test_only_the_same_key_of_the_same_kind(loaded, entity, key):
    assert existing(loaded, entity, key) is None


def test_an_unknown_kind_is_refused(loaded):
    assert loaded.get("/api/existing", params={"entity": "levels", "key": "1"}).status_code == 400


def test_another_glyph_does_not_keep_the_strokes_of_the_old_one(loaded):
    """The GIF made by the app goes with the glyph and is made again; one the user uploaded stays."""
    gif = b"GIF89a" + b"\x00" * 20
    o = existing(loaded, "objects", "乙")["id"]

    def upload(name):
        r = loaded.post("/api/media", data={"kind": "stroke", "object_id": o}, files={"file": (name, gif, "image/gif")})
        assert r.status_code == 200, r.text

    upload(f"{ord('乙'):x}.gif")
    kept = loaded.put(f"/api/content/objects/{o}", json={"meaning": "Second one"}).json()
    assert kept["stroke_gif_path"]
    assert loaded.put(f"/api/content/objects/{o}", json={"glyph": "己"}).json()["stroke_gif_path"] is None
    upload("mine.gif")
    assert loaded.put(f"/api/content/objects/{o}", json={"glyph": "乙"}).json()["stroke_gif_path"].endswith("mine.gif")


def test_a_new_file_of_mine_takes_the_place_of_the_old_one(loaded):
    c = existing(loaded, "characters", "甲")["id"]
    for name in ("one.mp3", "głos.mp3"):
        r = loaded.post("/api/media", data={"kind": "audio", "character_id": c, "label": name}, files={"file": (name, b"ID3x", "audio/mpeg")})
        assert r.status_code == 200, r.text
    assert [(a["label"], a["source"]) for a in r.json()["audio"]] == [("głos.mp3", "user")]
