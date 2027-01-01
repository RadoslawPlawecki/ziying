"""Broken input gets 400 with a sentence that says what is wrong, never 500, and nothing of it is stored: requests, settings, imports and
the full restore (checks.py). Also the cells of words.csv and the source link."""

import csv
import io
import json
from contextlib import closing

import pytest
from conftest import ask, post, rows, upload

from ziying import db, importer

HUGE = 2**63
OTHERS = [{"a": 1}, ["a"], True]  # where a text or a number belongs


def raw(client, method: str, path: str, body: str):
    status, _, answer = ask(client, method, path, {"Host": "127.0.0.1", "Content-Type": "application/json"}, body.encode())
    return status, json.loads(answer)


def refused(client, method: str, path: str, body: str) -> str:
    before = rows(client.home / "ziying.db")
    status, answer = raw(client, method, path, body)
    assert status == 400 and isinstance(answer["detail"], str) and answer["detail"], (path, body[:60], status, answer)
    assert rows(client.home / "ziying.db") == before
    return answer["detail"]


WRITES = [
    ("POST", "/api/content/characters"),
    ("PUT", "/api/content/characters/1"),
    ("POST", "/api/content/words"),
    ("POST", "/api/content/guests"),
    ("PUT", "/api/content/places/1"),
    ("PUT", "/api/content/places/1/spots"),
    ("PUT", "/api/content/places/1/spots/1"),
    ("POST", "/api/content/objects"),
    ("PUT", "/api/levels/14"),
    ("PUT", "/api/settings"),
    ("POST", "/api/sessions"),
    ("POST", "/api/sessions/1/answer"),
    ("POST", "/api/guest-categories"),
    ("POST", "/api/words/suggestions/hidden"),
    ("POST", "/api/progress/reset"),
]


@pytest.mark.parametrize("method, path", WRITES)
def test_a_body_that_is_no_object_or_has_unusable_values(loaded, method, path):
    deep = '{"name":' + "[" * 200 + "]" * 200 + "}"
    for body in ("[]", '"x"', "1", "{", "[" * 100_000, '{"a":' * 50_000):
        refused(loaded, method, path, body)
    if "sessions" not in path and "categories" not in path and "hidden" not in path:  # those take named fields only
        for body in (deep, '{"level": Infinity}', '{"level": NaN}', '{"level": 1e999}', f'{{"level": {HUGE}}}', '{"name": "\\ud800"}'):
            refused(loaded, method, path, body)


@pytest.mark.parametrize("value", OTHERS)
def test_a_field_that_is_no_text(loaded, value):
    loaded.post("/api/content/words", json={"text": "甲丙", "pinyin": "jiǎ bǐng", "meaning": "x", "level": 14}).raise_for_status()
    full = {
        "characters": (
            {"hanzi": "甲"},
            ("hanzi", "keyword", "pinyin", "tone", "level", "scene", "notes", "source_url", "guest_id", "place", "audio_auto", "object_name", "reading"),
        ),
        "words": ({"text": "甲丙"}, ("text", "pinyin", "meaning", "level", "notes")),
        "guests": ({}, ("initial", "name", "notes", "level", "category_id")),
        "places": ({}, ("final", "name", "notes", "level")),
        "objects": ({}, ("glyph", "meaning", "notes", "level", "character_id")),
    }
    for entity, (_, fields) in full.items():
        for field in fields:
            for method, path in (("PUT", f"/api/content/{entity}/1"), ("POST", f"/api/content/{entity}")):
                status, answer = raw(loaded, method, path, json.dumps({field: value}))
                assert status == 400 and answer["detail"], (method, entity, field)
                if method == "PUT":
                    assert field in answer["detail"], (entity, field, answer)
    for path, body in (
        ("/api/content/places/1/spots/1", {"name": value}),
        ("/api/content/places/1/spots", {"spots": [{"tone": 1, "name": value}]}),
        ("/api/content/places/1/spots", {"spots": [{"tone": [1], "name": "x"}]}),
        ("/api/content/places/1/spots", {"spots": [value]}),
        ("/api/content/places/1", {"spots": value}),
        ("/api/content/places/1", {"spots": [value]}),
        ("/api/levels/14", {"title": value}),
        ("/api/content/characters/1", {"object_ids": value if value != ["a"] else {"a": 1}}),
        ("/api/content/characters/1", {"object_ids": [value]}),
        ("/api/content/characters/1", {"objects": [value]}),
    ):
        refused(loaded, "PUT", path, json.dumps(body))


def test_numbers_outside_what_the_database_holds(loaded):
    for path in (f"/api/content/characters/{HUGE}", f"/api/content/guests/{HUGE}", f"/api/content/words/{HUGE}", f"/api/cards/{HUGE}/answer"):
        assert loaded.get(path).status_code == 400, path
    for path in (
        f"/api/content/characters?level={HUGE}",
        f"/api/content/characters?min_misses={-HUGE - 1}",
        f"/api/spot?place_id={HUGE}",
        f"/api/forecast/day?offset={HUGE}",
    ):
        assert loaded.get(path).status_code == 400, path
    assert loaded.get(f"/api/sessions/1/next?after={HUGE}").status_code == 400
    assert loaded.get(f"/api/sessions?limit={HUGE}").status_code == 400
    for path in (f"/api/content/characters/{HUGE}", f"/api/content/objects/{HUGE}", f"/api/content/audio/{HUGE}", f"/api/guest-categories/{HUGE}"):
        assert loaded.delete(path).status_code == 400, path
    refused(loaded, "PUT", f"/api/levels/{HUGE}", "{}")
    refused(loaded, "PUT", "/api/content/characters/1", json.dumps({"level": str(HUGE)}))
    refused(loaded, "PUT", "/api/content/characters/1", json.dumps({"guest_id": str(HUGE)}))
    refused(loaded, "PUT", "/api/content/characters/1", json.dumps({"level": 14.5}))
    refused(loaded, "POST", "/api/sessions", json.dumps({"level": HUGE}))
    refused(loaded, "POST", "/api/cards/suspend", json.dumps({"card_ids": [HUGE], "suspended": True}))
    refused(loaded, "POST", "/api/guest-categories/restore", json.dumps({"name": "x", "position": HUGE}))
    sid = post(loaded, "/api/sessions", {"mode": "due"})["session_id"]
    card = loaded.get(f"/api/sessions/{sid}/next").json()["card"]["card_id"]
    for more in ({"think_ms": HUGE}, {"quiz_mistakes": HUGE}, {"rating": HUGE}, {"card_id": HUGE}, {"typed_answer": ["x"]}):
        refused(loaded, "POST", f"/api/sessions/{sid}/answer", json.dumps({"card_id": card, "rating": 3, **more}))
    r = loaded.post("/api/media", data={"kind": "audio", "character_id": str(HUGE)}, files={"file": ("x.mp3", io.BytesIO(b"ID3"))})
    assert r.status_code == 400


@pytest.mark.parametrize("day", ["0001-01-01", "1000-01-01", "9999-12-31", "yesterday"])
def test_a_day_outside_the_calendar(loaded, day):
    assert loaded.get("/api/activity/day", params={"date": day}).status_code == 400


def test_the_message_names_the_field(loaded):
    sid = post(loaded, "/api/sessions", {"mode": "due"})["session_id"]
    assert refused(loaded, "POST", f"/api/sessions/{sid}/answer", '{"card_id": 1, "rating": "x"}') == "rating must be a whole number"
    assert refused(loaded, "POST", f"/api/sessions/{sid}/answer", '{"card_id": 1}') == "rating is missing"
    assert refused(loaded, "POST", "/api/guest-categories", '{"name": {"a": 1}}') == "name must be text"


@pytest.mark.parametrize(
    "patch",
    [
        {"new_per_day": "x"},
        {"new_per_day": [1]},
        {"new_per_day": 2.5},
        {"new_per_day": -1},
        {"mastered_interval_days": {"a": 1}},
        {"scheduler": []},
        {"scheduler": "sm2-steps"},
        {"scheduler": {"name": ["x"]}},
        {"scheduler": {"name": "sm2-steps", "params": [1]}},
        {"scheduler": {"name": "sm2-steps", "params": {"starting_ease": "2"}}},
        {"scheduler": {"name": "sm2-steps", "params": {"starting_ease": None}}},
        {"scheduler": {"name": "sm2-steps", "params": {"learning_steps_minutes": "5"}}},
        {"scheduler": {"name": "sm2-steps", "params": {"learning_steps_minutes": [1e300]}}},
        {"scheduler": {"name": "sm2-steps", "params": {"maximum_interval": 1e18}}},
        {"scheduler": {"name": "sm2-steps", "params": {"fuzz_min_interval": True}}},
        {"labels": []},
        {"labels": {"guest": {"a": 1}}},
        {"labels": {"guest": ["a"]}},
        {"ui_font": ["x"]},
        {"word_unlock": {}},
        {"labels_preset": []},
        {"theme": {"a": 1}, "nothing": 1},
    ],
)
def test_settings_of_the_wrong_kind(loaded, patch):
    refused(loaded, "PUT", "/api/settings", json.dumps(patch))
    assert loaded.get("/api/settings").status_code == loaded.get("/api/dashboard").status_code == 200


def test_settings_of_the_right_kind_still_save(loaded):
    params = {"starting_ease": 2.3, "learning_steps_minutes": [1, 10], "slow_answer_seconds": None}
    r = loaded.put("/api/settings", json={"new_per_day": 7.0, "labels": {"guest": "Person"}, "scheduler": {"name": "sm2-steps", "params": params}})
    s = r.json()["settings"]
    assert r.status_code == 200 and s["new_per_day"] == 7 and s["labels"] == {"guest": "Person"} and s["scheduler"]["params"]["starting_ease"] == 2.3


# ------------------------------------------------------------------ imports
def send(client, text: str | bytes, name: str = "content.json", entity: str | None = None, dry: bool = False):
    data = {"dry_run": str(dry).lower(), **({"entity": entity} if entity else {})}
    return client.post("/api/import", files={"file": (name, io.BytesIO(text.encode() if isinstance(text, str) else text))}, data=data)


@pytest.mark.parametrize("dry", [True, False])
def test_a_broken_file(loaded, dry):
    before = rows(loaded.home / "ziying.db")
    start = '{"format": "ziying-content/1", '
    for text in (
        "{",
        "[" * 100_000,
        start + '"guests": ' + "[" * 100_000,
        start + '"guests": ' + "[" * 200 + "]" * 200 + "}",
        start + '"levels": [{"number": Infinity}]}',
        start + '"levels": [{"number": NaN}]}',
        start + f'"levels": [{{"number": {HUGE}}}]}}',
        start + f'"levels": [{{"number": {"9" * 5000}}}]}}',
        start + '"guests": [{"initial": "\\ud800", "name": "x"}]}',
        "[]",
        "null",
    ):
        r = send(loaded, text, dry=dry)
        assert r.status_code == 400 and isinstance(r.json()["detail"], str), text[:70]
    assert send(loaded, b"\xff\xfe\x00", dry=dry).status_code == 400
    assert rows(loaded.home / "ziying.db") == before


ITEMS = {
    "levels": {"number": 3},
    "guests": {"initial": "f-", "name": "Guest F"},
    "places": {"final": "-ei", "name": "Place EI"},
    "spots": {"final": "-ei", "tone": 1, "name": "Door"},
    "objects": {"glyph": "口", "meaning": "Mouth"},
    "characters": {"hanzi": "甲", "keyword": "Shell"},
    "words": {"text": "甲丙", "pinyin": "jiǎ bǐng", "meaning": "x", "level": 14},
}


@pytest.mark.parametrize("entity", ITEMS)
def test_an_import_with_lists_and_objects_in_the_wrong_place(loaded, entity):
    """Each is a problem in the report or a 400 with a sentence; nothing is written."""
    before = rows(loaded.home / "ziying.db")
    good = ITEMS[entity]
    fields = {**good, "notes": "x", "level": 14}
    if entity == "characters":
        fields |= dict.fromkeys(("pinyin", "tone", "order", "guest", "place", "scene", "source_url"), "x")
    bad = [*([v] for v in ("x", 1, None, ["x"])), {"a": 1}, "text", 5, True]
    bad += [[{**good, k: v}] for k in fields for v in OTHERS]
    bad += {
        "characters": [
            [{**good, k: v}]
            for k, v in (("objects", 5), ("objects", [5, {"a": 1}]), ("objects", {"a": 1}), ("audio", 5), ("audio", {"path": "x"}), ("audio", [5]))
        ]
        + [[{**good, "audio": [{"path": "audio/x.mp3", "label": {"a": 1}}]}], [{**good, "audio": [{"path": "audio/x.mp3", "source": ["a"]}]}]],
        "places": [[{**good, "spots": v}] for v in (5, "x", {"a": 1}, [5], ["x"], [{"tone": {}}], [{"tone": 1, "name": {"a": 1}}])],
        "guests": [[{**good, "category": {"a": 1}}]],
        "objects": [[{**good, "character": {"a": 1}}]],
    }.get(entity, [])
    for value in bad:
        for dry in (True, False):
            r = send(loaded, json.dumps({"format": "ziying-content/1", entity: value}), dry=dry)
            assert r.status_code in (200, 400), (value, r.status_code)
            assert r.json()["errors"] if r.status_code == 200 else r.json()["detail"], value
    numbers = {"levels": ("number",), "spots": ("tone",), "characters": ("level", "tone", "order"), "words": ("level", "order")}
    for field in numbers.get(entity, ("level",)):
        for number in (str(HUGE), "1.5", "x", 1.5):
            r = send(loaded, json.dumps({"format": "ziying-content/1", entity: [{**good, field: number}]}))
            assert r.status_code == 200 and r.json()["errors"], (field, number)
    assert rows(loaded.home / "ziying.db") == before


def test_a_broken_setting_in_a_full_export_used_as_an_import(loaded):
    for setting in ("x", [5], [{"key": "guest_custom_category_label", "value_json": "{"}], [{"key": "guest_custom_category_label"}], [{"key": ["a"]}]):
        r = send(loaded, json.dumps({"format": "ziying-full/1", "table_setting": setting, "guests": [ITEMS["guests"]]}))
        assert r.status_code in (200, 400), setting


def test_a_broken_csv(loaded):
    before = rows(loaded.home / "ziying.db")
    long = "x" * (csv.field_size_limit() + 1)
    for text in (f"initial,name\nf-,{long}\n", f"{long},name\n", "", "\n\n", "name\nx\n"):
        r = send(loaded, text, name="guests.csv")
        assert r.status_code == 400 and isinstance(r.json()["detail"], str), text[:30]
    assert send(loaded, "initial,name\nq-,Guest Q,more,cells\n", name="guests.csv", dry=True).json()["errors"] == []
    assert send(loaded, "initial,name\nq-\n", name="guests.csv").json()["errors"]
    assert rows(loaded.home / "ziying.db") == before


# ------------------------------------------------------------------ full restore
@pytest.fixture()
def empty(tmp_path):
    with closing(db.connect(tmp_path / "other.db")) as c:
        db.init_db(c)
        yield c


def tables(conn) -> dict:
    return {t: conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in importer.FULL_TABLES}


def test_a_full_restore_takes_only_the_columns_there_are(loaded, empty):
    data = loaded.get("/api/export").json()
    nothing = tables(empty)
    for table, column in (("guest", "surprise"), ("character", 'x") VALUES (1); --'), ("setting", "KEY2"), ("review_log", "rowid"), ("card", "")):
        bad = json.loads(json.dumps(data))
        bad[f"table_{table}"] = [*(bad.get(f"table_{table}") or []), {column: 1}]
        with pytest.raises(ValueError, match="column"):
            importer.restore_full(empty, bad)
        assert tables(empty) == nothing
    importer.restore_full(empty, data)
    assert tables(empty)["character"] == len(data["table_character"]) > 0


@pytest.mark.parametrize("value", ["x", [5], [["a"]], {"a": 1}, [{"name": {"a": 1}}], [{"name": ["a"]}]])
def test_a_full_restore_of_the_wrong_kind(loaded, empty, value):
    data = loaded.get("/api/export").json()
    nothing = tables(empty)
    for table in ("guest", "setting", "word"):
        with pytest.raises(ValueError):
            importer.restore_full(empty, {**data, f"table_{table}": value})
    assert tables(empty) == nothing


def test_a_full_restore_whose_rows_do_not_fit_together(loaded, empty):
    data = loaded.get("/api/export").json()
    nothing = tables(empty)
    setting = {"key": "labels", "value_json": "{"}
    for more in ({"table_guest": []}, {"table_setting": [setting]}, {"table_guest": [data["table_guest"][0]] * 2}):
        with pytest.raises(ValueError):
            importer.restore_full(empty, {**data, **more})
    assert tables(empty) == nothing


def test_the_command_says_what_is_wrong(client, tmp_path):
    from ziying import cli

    (tmp_path / "bad.json").write_text("{", encoding="utf-8")
    with pytest.raises(SystemExit) as e:
        cli.main(["--data", str(client.home), "import", str(tmp_path / "bad.json")])
    assert "JSON" in str(e.value.code)


# ------------------------------------------------------------------ words.csv
CELLS = ["-ness", "=1+1", "+x", "@x", "'-x", "''=x", "'quoted'", "'", "-", "ordinary - text", "a\nb", 'say "x", twice']


def test_words_csv_opens_as_text_and_comes_back_unchanged(loaded, tmp_path, monkeypatch):
    for i, text in enumerate(CELLS):
        post(loaded, "/api/content/words", {"text": "甲" * (i + 2), "pinyin": "jiǎ" * (i + 2), "meaning": text, "level": 14 if i else -1, "notes": text})
    with closing(db.connect()) as c:  # as an earlier version may have stored them
        c.execute("UPDATE word SET notes = '\tx' WHERE meaning = '@x'")
        c.execute("UPDATE word SET notes = '\rx' WHERE meaning = '+x'")
    text = loaded.get("/api/export/words.csv").content.decode()
    cells = [c for row in csv.reader(io.StringIO(text, newline="")) for c in row]
    assert "'-ness" in cells and "ordinary - text" in cells and "'quoted'" in cells and "'-1" in cells
    assert not [c for c in cells if c[:1] in tuple("=+-@\t\r")]
    report = send(loaded, text, name="words.csv").json()
    assert report["applied"] and report["counts"]["words"]["unchanged"] == len(CELLS) - 2, report  # a tab at the start is trimmed, as everywhere
    with closing(db.connect()) as c:
        for i, r in enumerate(c.execute("SELECT meaning, level FROM word ORDER BY id")):
            assert r["meaning"] == CELLS[i] and r["level"] == (14 if i else -1)
        c.execute("DELETE FROM word")
    assert send(loaded, text, name="words.csv").json()["counts"]["words"]["added"] == len(CELLS)
    with closing(db.connect()) as c:
        assert [r["meaning"] for r in c.execute("SELECT meaning FROM word ORDER BY length(text)")] == CELLS


# ------------------------------------------------------------------ the source link
LINKS = ["javascript:1", "data:text/html,x", "ftp://example.com", "example.com", "//example.com", "file:///x", " javascript:1", "HTTPX://x"]


@pytest.mark.parametrize("link", LINKS)
def test_a_source_link_is_a_web_address(loaded, link):
    before = rows(loaded.home / "ziying.db")
    r = loaded.put("/api/content/characters/1", json={"source_url": link})
    assert r.status_code == 400 and r.json() == {"detail": "Start the link with http:// or https://", "field": "source_url"}
    report = upload(loaded, {"characters": [{"hanzi": "甲", "source_url": link}]}, dry_run=False)
    assert not report["applied"] and "http://" in report["errors"][0]
    assert rows(loaded.home / "ziying.db") == before


def test_good_links_save_and_an_old_one_stays_until_it_is_changed(loaded):
    for link in ("https://example.com/x", "http://example.com", "HTTPS://Example.com"):
        assert loaded.put("/api/content/characters/1", json={"source_url": link}).json()["source_url"] == link
    hanzi = loaded.get("/api/content/characters/1").json()["hanzi"]
    with closing(db.connect()) as c:
        c.execute("UPDATE character SET source_url = 'my old book, page 3' WHERE id = 1")
    saved = loaded.put("/api/content/characters/1", json={"source_url": "my old book, page 3", "keyword": "Changed"})
    assert saved.status_code == 200 and saved.json()["source_url"] == "my old book, page 3"
    assert upload(loaded, {"characters": [{"hanzi": hanzi, "source_url": "my old book, page 3", "notes": "More"}]}, dry_run=False)["applied"]
    assert loaded.put("/api/content/characters/1", json={"source_url": "my old book, page 4"}).status_code == 400
    assert loaded.put("/api/content/characters/1", json={"source_url": ""}).json()["source_url"] is None
