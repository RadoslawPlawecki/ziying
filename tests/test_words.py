"""v0.3: words. Saving and validation, unlocking, limits and order, payloads, dictionary suggestions,
'Used in words', import/export, the v0.2 -> v0.3 migration and word statistics."""

import json
import sqlite3
from contextlib import closing
from datetime import timedelta

from conftest import BASE_URL, CONTENT, T0, drain, install_fake_resources, post, upload

# 甲 丙 (level 14) and 丁 (level 15) are characters of the fixture; 口 is only an object there.
WORD = {"text": "甲丙", "pinyin": "jiǎbǐng", "meaning": "First and third", "level": 14, "lesson_order": 2}


def word_cards(client):
    return [c for c in client.get("/api/dashboard").json()["by_kind"].get("word_read", {}).values()]


def card_of(client, word_id):
    return client.get(f"/api/content/words/{word_id}").json()["card"]


def introduce(client, kinds=("guest", "place", "object", "scene_read", "scene_write"), rating=3, **flt):
    """Answer each new card of the scope once (Incorrect keeps a card in the session, so stop on a repeat)."""
    sid = post(client, "/api/sessions", {"mode": "new", "kinds": list(kinds), **flt})["session_id"]
    seen = []
    for _ in range(80):
        n = client.get(f"/api/sessions/{sid}/next").json()
        if n["done"] or n["card"]["card_id"] in {c["card_id"] for c in seen}:
            break
        seen.append(n["card"])
        client.post(f"/api/sessions/{sid}/answer", json={"card_id": n["card"]["card_id"], "rating": rating})
    post(client, f"/api/sessions/{sid}/end", {})
    return seen


# --------------------------------------------------------------------------- 1. saving and validation
def test_a_complete_word_is_saved_with_one_card(loaded):
    w = post(loaded, "/api/content/words", WORD)
    assert w["text"] == "甲丙" and w["pinyin"] == "jiǎbǐng" and w["card"]["state"] == "new"
    with closing(sqlite3.connect(loaded.home / "ziying.db")) as c:
        assert c.execute("SELECT COUNT(*) FROM card WHERE kind = 'word_read'").fetchone()[0] == 1
        assert c.execute("SELECT hanzi FROM word_char WHERE word_id = ? ORDER BY position", (w["id"],)).fetchall() == [("甲",), ("丙",)]
    # tone numbers are stored as tone marks
    w2 = post(loaded, "/api/content/words", {**WORD, "text": "丙丁", "pinyin": "bing3 ding1"})
    assert w2["pinyin"] == "bǐngdīng"


def test_incomplete_words_are_refused_with_the_missing_fields(loaded):
    r = loaded.post("/api/content/words", json={"text": "甲丙"})
    assert r.status_code == 400
    assert set(r.json()["missing"]) == {"pinyin", "meaning", "level"}
    r = loaded.post("/api/content/words", json={**WORD, "text": "甲"})
    assert r.status_code == 400 and r.json()["missing"] == ["text"]
    r = loaded.post("/api/content/words", json={**WORD, "text": "甲a"})
    assert r.status_code == 400 and r.json()["missing"] == ["text"]
    r = loaded.post("/api/content/words", json={**WORD, "pinyin": "jiabing"})
    assert r.status_code == 400 and r.json()["missing"] == ["pinyin"]
    with closing(sqlite3.connect(loaded.home / "ziying.db")) as c:
        assert c.execute("SELECT COUNT(*) FROM word").fetchone()[0] == 0


# --------------------------------------------------------------------------- 2. missing characters
def test_a_word_with_a_missing_character_is_saved_locked_and_unlocks_by_itself(loaded):
    w = post(loaded, "/api/content/words", {"text": "人口", "pinyin": "rénkǒu", "meaning": "Population", "level": 14})
    chips = {c["hanzi"]: c for c in w["chars"]}
    assert chips["人"]["missing"] and chips["口"]["missing"]
    assert w["locked"] and w["status"] == "locked" and "You have no character card for" in w["reason"]
    # 口 and 人 are added later as characters (口 is already an object in the fixture)
    loaded.put("/api/content/places/1/spots/2", json={"name": "Spot EI two"})
    for hz, kw, py, order in (("口", "Mouth", "kǒu", 3), ("人", "Person", "rén", 4)):
        post(
            loaded,
            "/api/content/characters",
            {
                "hanzi": hz,
                "keyword": kw,
                "pinyin": py,
                "tone": 3 if hz == "口" else 2,
                "level": 14,
                "order": order,
                "guest_id": 1,
                "place_id": 1,
                "object_ids": [3],
            },
        )
    w = loaded.get(f"/api/content/words/{w['id']}").json()
    assert not any(c["missing"] for c in w["chars"]) and w["locked"] and "You have not reviewed" in w["reason"]
    loaded.put("/api/settings", json={"new_per_day": 100})
    introduce(loaded, level=14)  # introduces every card of level 14
    w = loaded.get(f"/api/content/words/{w['id']}").json()
    assert not w["locked"] and w["status"] == "new"


# --------------------------------------------------------------------------- 3. unlock settings
def test_each_unlock_rule_locks_and_unlocks_at_the_right_moment(loaded):
    client = loaded
    w = post(client, "/api/content/words", WORD)
    by_rule = {}
    for rule in ("introduced", "review", "mastered"):
        client.put("/api/settings", json={"word_unlock": rule})
        by_rule[rule] = client.get(f"/api/content/words/{w['id']}").json()["locked"]
    assert by_rule == {"introduced": True, "review": True, "mastered": True}

    # learning: answered Incorrect, so the scene · read cards are introduced but not in review
    client.put("/api/settings", json={"word_unlock": "introduced"})
    introduce(client, kinds=["scene_read"], rating=1, level=14)
    locked = {}
    for rule in ("introduced", "review", "mastered"):
        client.put("/api/settings", json={"word_unlock": rule})
        locked[rule] = client.get(f"/api/content/words/{w['id']}").json()["locked"]
    assert locked == {"introduced": False, "review": True, "mastered": True}

    # graduate them (Good from learning) -> in review, not yet mastered
    client.put("/api/settings", json={"word_unlock": "introduced"})
    sid = post(client, "/api/sessions", {"mode": "due", "kinds": ["scene_read"]})["session_id"]
    drain(client, sid, rating=3)
    for rule, expect in (("introduced", False), ("review", False), ("mastered", True)):
        client.put("/api/settings", json={"word_unlock": rule})
        assert client.get(f"/api/content/words/{w['id']}").json()["locked"] is expect, rule

    # mastered: every card of both characters in review at >= the threshold (set it low here)
    client.put("/api/settings", json={"word_unlock": "mastered", "mastered_interval_days": 1})
    introduce(client, kinds=["scene_write"], level=14)
    sid = post(client, "/api/sessions", {"mode": "due", "kinds": ["scene_write"]})["session_id"]
    drain(client, sid, rating=3)
    client.clock.t = T0 + timedelta(days=2)
    sid = post(client, "/api/sessions", {"mode": "due", "kinds": ["scene_read", "scene_write"]})["session_id"]
    drain(client, sid, rating=3)
    assert client.get(f"/api/content/words/{w['id']}").json()["locked"] is False


def test_locked_words_are_never_served_counted_or_held_against_the_limit(loaded):
    client = loaded
    client.put("/api/settings", json={"new_words_per_day": 1})
    post(client, "/api/content/words", WORD)
    d = client.get("/api/dashboard").json()
    assert d["by_kind"]["word_read"]["new"] == 0 and d["new_words_today"] == 0 and d["locked_words"] == 1
    sid = post(client, "/api/sessions", {"mode": "due", "kinds": ["word_read"]})["session_id"]
    nxt = client.get(f"/api/sessions/{sid}/next").json()
    assert nxt["done"] and nxt["counts"]["new_words"] == 0
    # it unlocks as soon as its characters are introduced, with the whole daily word limit still free
    introduce(client, level=14)
    sid = post(client, "/api/sessions", {"mode": "due", "kinds": ["word_read"]})["session_id"]
    nxt = client.get(f"/api/sessions/{sid}/next").json()
    assert nxt["counts"]["new_words"] == 1 and nxt["card"]["kind"] == "word_read"


def test_suspending_a_character_does_not_lock_its_words(loaded):
    client = loaded
    w = post(client, "/api/content/words", WORD)
    introduce(client, level=14)
    assert not client.get(f"/api/content/words/{w['id']}").json()["locked"]
    post(client, "/api/content/characters/1/suspend", {"suspended": True})
    assert not client.get(f"/api/content/words/{w['id']}").json()["locked"]


# --------------------------------------------------------------------------- 4. limits and order
def test_new_words_have_their_own_daily_limit_and_come_last(loaded):
    client = loaded
    client.put("/api/settings", json={"new_words_per_day": 1, "new_per_day": 100})
    introduce(client, level=14)  # all character-side cards of level 14 introduced
    post(client, "/api/content/words", WORD)
    post(client, "/api/content/words", {**WORD, "text": "丙甲", "pinyin": "bǐngjiǎ", "lesson_order": 1})
    sid = post(client, "/api/sessions", {"mode": "new", "level": 14})["session_id"]
    seen = drain(client, sid)
    assert [c["kind"] for c in seen] == ["word_read"]  # only one: the word limit, not the card limit
    # v0.6.2: words within a level come in the order they were added; a stored lesson position is kept, not used
    assert seen[0]["prompt"] == {"word": WORD["text"]}


def test_word_cards_follow_character_cards_at_the_same_position(loaded):
    client = loaded
    client.put("/api/settings", json={"word_unlock": "introduced", "new_per_day": 100})
    post(client, "/api/content/words", {**WORD, "lesson_order": 2})  # the position of 丙
    sid = post(client, "/api/sessions", {"mode": "new", "level": 14})["session_id"]
    kinds = [c["kind"] for c in drain(client, sid)]
    # the word unlocks during the session (its characters get introduced) and comes after them
    assert kinds[-1] == "word_read" and kinds.count("word_read") == 1
    assert kinds.index("word_read") > max(i for i, k in enumerate(kinds) if k.startswith("scene"))


# --------------------------------------------------------------------------- 5. answer payload
def test_word_answer_has_meaning_pinyin_and_chips_and_no_audio(loaded):
    client = loaded
    w = post(client, "/api/content/words", {"text": "甲口", "pinyin": "jiǎkǒu", "meaning": "Test word", "level": 14, "notes": "A note."})
    ans = client.get(f"/api/cards/{w['card']['id']}/answer").json()
    assert ans["kind"] == "word_read" and "media" not in ans and "audio" not in json.dumps(ans)
    item = ans["item"]
    assert item["meaning"] == "Test word" and item["pinyin"] == "jiǎkǒu" and item["notes"] == "A note."
    assert [(c["hanzi"], c["keyword"], c["missing"]) for c in item["chars"]] == [("甲", "Keyword one", False), ("口", None, True)]


# --------------------------------------------------------------------------- 6. dictionary suggestions
def test_dictionary_returns_every_entry_with_tone_marks_and_saves_nothing(client):
    install_fake_resources(client.home)
    r = client.get("/api/words/dictionary", params={"text": "人口"}).json()
    assert r["available"]
    assert [(e["marked"], e["short_gloss"], e["readable"]) for e in r["entries"]] == [("rénkǒu", "population", "population")]
    many = client.get("/api/words/dictionary", params={"text": "干净"}).json()["entries"]
    assert [e["marked"] for e in many] == ["gānjìng", "gānjing"]
    assert client.get("/api/words/dictionary", params={"text": "没有"}).json() == {"available": True, "entries": []}
    assert client.get("/api/content/words").json() == []


def test_cross_references_read_as_pinyin():
    from ziying.cedict import readable_gloss

    assert readable_gloss(["see 過來|过来[guo4 lai2]"]) == "See guòlái"
    assert readable_gloss(["to walk over here", "variant of 個|个[ge4]", "also pr. [shang4 mian5]"]) == ("to walk over here; variant of gè; also pr. shàngmian")
    assert readable_gloss(["population"]) == "population"
    assert readable_gloss(["thing", "stuff", "CL:個|个[ge4],件[jian4]"]) == "thing; stuff"  # a classifier note is no meaning
    assert readable_gloss(["see also 個|个[ge4],件[jian4]"]) == "See also gè,jiàn"


def test_an_old_dictionary_without_words_says_so(client, tmp_path):
    from ziying import cedict

    install_fake_resources(client.home)
    db_file = client.home / "resources" / "cedict.db"
    with closing(sqlite3.connect(db_file)) as c:
        c.execute("DROP TABLE word_entry")
        c.commit()
    assert cedict.lookup_word(db_file, "人口") == {"available": False, "entries": []}


# --------------------------------------------------------------------------- 7. used in words
def test_character_answer_lists_at_most_eight_words_using_it(loaded):
    client = loaded
    others = "丙丁乙冫口人大小天"
    for i, ch in enumerate(others):
        post(client, "/api/content/words", {"text": "甲" + ch, "pinyin": "jiǎa", "meaning": f"Word {i}", "level": 14, "lesson_order": i})
    card_id = next(c["id"] for c in client.get("/api/content/characters/1").json()["cards"] if c["kind"] == "scene_read")
    used = client.get(f"/api/cards/{card_id}/answer").json()["used_in_words"]
    assert len(used) == 8 and used[0] == {"id": used[0]["id"], "text": "甲丙", "meaning": "Word 0"}


# --------------------------------------------------------------------------- 8. import
WORDS_FILE = {
    "words": [
        {"text": "甲丙", "pinyin": "jia3 bing3", "meaning": "First and third", "level": 14, "order": 1},
        {"text": "人口", "pinyin": "rénkǒu", "meaning": "Population", "level": 15, "notes": "Two missing characters."},
    ]
}


def test_words_import_dry_run_apply_idempotent_and_warnings(loaded):
    client = loaded
    dry = upload(client, WORDS_FILE, dry_run=True)
    assert not dry["errors"] and dry["counts"]["words"]["added"] == 2
    assert any("1 word(s)" in w and "人 口" in w for w in dry["warnings"])
    assert client.get("/api/content/words").json() == []
    done = upload(client, WORDS_FILE, dry_run=False)
    assert done["applied"] and done["cards_created"] == 2
    again = upload(client, WORDS_FILE, dry_run=False)
    assert again["counts"]["words"] == {"added": 0, "updated": 0, "unchanged": 2} and again["cards_created"] == 0
    stored = {w["text"]: w for w in client.get("/api/content/words").json()}
    assert stored["甲丙"]["pinyin"] == "jiǎbǐng" and stored["甲丙"]["lesson_order"] == 1


def test_incomplete_word_rows_fail_the_dry_run(loaded):
    bad = {"words": [{"text": "甲丙", "pinyin": "jiǎbǐng", "level": 14}, {"text": "甲", "pinyin": "jiǎ", "meaning": "x", "level": 1}]}
    rep = upload(loaded, bad, dry_run=True)
    assert len(rep["errors"]) == 2 and "meaning is missing" in rep["errors"][0] and "at least 2 hanzi" in rep["errors"][1]
    assert not upload(loaded, bad, dry_run=False)["applied"]


def test_words_round_trip_through_json_and_csv(loaded, tmp_path, monkeypatch):
    client = loaded
    upload(client, WORDS_FILE, dry_run=False)
    exported = client.get("/api/export").json()
    assert {w["text"] for w in exported["words"]} == {"甲丙", "人口"}
    csv_text = client.get("/api/export/words.csv").text
    assert csv_text.splitlines()[0] == "word,pinyin,meaning,level,order,notes"

    # a fresh database: CSV import, then the JSON content section
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path / "fresh"))
    from fastapi.testclient import TestClient

    from ziying.api import create_app

    fresh = TestClient(create_app(lambda: T0), base_url=BASE_URL)
    upload(fresh, CONTENT, dry_run=False)
    rep = upload(fresh, csv_text, dry_run=False, name="words.csv")
    assert rep["applied"] and rep["counts"]["words"]["added"] == 2
    assert fresh.get("/api/export/words.csv").text == csv_text
    rep = upload(fresh, {"words": exported["words"]}, dry_run=False)
    assert rep["counts"]["words"] == {"added": 0, "updated": 0, "unchanged": 2}


def test_full_export_and_restore_keep_words_cards_and_history(loaded, tmp_path, monkeypatch):
    client = loaded
    post(client, "/api/content/words", WORD)
    introduce(client, level=14)
    sid = post(client, "/api/sessions", {"mode": "new", "kinds": ["word_read"]})["session_id"]
    assert len(drain(client, sid)) == 1
    data = client.get("/api/export").json()
    assert data["table_word"] and data["table_word_char"]
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path / "restored"))
    from fastapi.testclient import TestClient

    from ziying import db, importer
    from ziying.api import create_app

    TestClient(create_app(lambda: T0))
    with closing(db.connect()) as c:
        importer.restore_full(c, data)
        row = c.execute("SELECT state FROM card WHERE kind = 'word_read'").fetchone()
        logs = c.execute("SELECT COUNT(*) FROM review_log r JOIN card k ON k.id = r.card_id WHERE k.kind = 'word_read'").fetchone()[0]
    assert row["state"] != "new" and logs == 1


# --------------------------------------------------------------------------- 9. migration
V6_CARD = """CREATE TABLE card (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('guest','place','object','scene_read','scene_write')),
  guest_id INTEGER REFERENCES guest(id) ON DELETE CASCADE,
  place_id INTEGER REFERENCES place(id) ON DELETE CASCADE,
  object_id INTEGER REFERENCES object(id) ON DELETE CASCADE,
  character_id INTEGER REFERENCES character(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new','learning','review','relearning')),
  suspended INTEGER NOT NULL DEFAULT 0, due_at TEXT, interval_days REAL, prev_interval_days REAL, ease REAL,
  step INTEGER, reps INTEGER NOT NULL DEFAULT 0, successes INTEGER NOT NULL DEFAULT 0, lapses INTEGER NOT NULL DEFAULT 0,
  consecutive_failures INTEGER NOT NULL DEFAULT 0, last_reviewed_at TEXT, introduced_at TEXT, created_at TEXT NOT NULL
)"""
CARD_STATE = (
    "id, kind, guest_id, place_id, object_id, character_id, state, suspended, due_at, interval_days, "
    "prev_interval_days, ease, step, reps, successes, lapses, consecutive_failures, last_reviewed_at, "
    "introduced_at, created_at"
)


def test_a_v02_database_with_history_migrates_without_changing_anything(loaded):
    client = loaded
    introduce(client)
    client.clock.t = T0 + timedelta(days=1)
    sid = post(client, "/api/sessions", {"mode": "due"})["session_id"]
    drain(client, sid, rating=2)
    path = client.home / "ziying.db"
    # turn the database back into a v0.2 one: the old card table, no word tables, user_version 6
    with closing(sqlite3.connect(path)) as c:
        c.execute("PRAGMA foreign_keys = OFF")
        c.executescript(
            "BEGIN; DROP TABLE word_char; DROP TABLE word;"
            f"{V6_CARD.replace('CREATE TABLE card', 'CREATE TABLE card_old')};"
            f"INSERT INTO card_old({CARD_STATE}) SELECT {CARD_STATE} FROM card;"
            "DROP TABLE card; ALTER TABLE card_old RENAME TO card; PRAGMA user_version = 6; COMMIT;"
        )
        before_cards = c.execute(f"SELECT {CARD_STATE} FROM card ORDER BY id").fetchall()
        before_logs = c.execute("SELECT * FROM review_log ORDER BY id").fetchall()
    assert before_logs

    from ziying import cli, db

    cli.prepare_database()
    assert list((client.home / "backups").glob("*pre-upgrade*"))
    with closing(sqlite3.connect(path)) as c:
        assert c.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION
        assert c.execute(f"SELECT {CARD_STATE} FROM card ORDER BY id").fetchall() == before_cards
        assert c.execute("SELECT * FROM review_log ORDER BY id").fetchall() == before_logs
        assert {"word", "word_char"} <= {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        assert c.execute("PRAGMA foreign_key_check").fetchall() == []
    # and words work on the migrated database
    post(client, "/api/content/words", WORD)


# --------------------------------------------------------------------------- 10. statistics
def test_words_learned_milestones_and_level_statistics(loaded, monkeypatch):
    from ziying import reviews

    client = loaded
    monkeypatch.setattr(reviews, "WORD_MILESTONES", (1, 2))
    client.put("/api/settings", json={"mastered_interval_days": 1})
    w = post(client, "/api/content/words", WORD)
    post(client, "/api/content/words", {**WORD, "text": "甲口", "pinyin": "jiǎkǒu"})  # 口 missing: stays locked
    lvl = next(x for x in client.get("/api/levels").json() if x["number"] == 14)
    assert lvl["words"] == 2 and lvl["by_kind"]["word_read"]["states"]["locked"] == 2

    introduce(client, level=14)
    sid = post(client, "/api/sessions", {"mode": "new", "kinds": ["word_read"]})["session_id"]
    drain(client, sid, rating=4)  # Too easy: straight to review
    post(client, f"/api/sessions/{sid}/end", {})
    lvl = next(x for x in client.get("/api/levels").json() if x["number"] == 14)
    states = lvl["by_kind"]["word_read"]["states"]
    assert states["locked"] == 1 and states["new"] == 0 and states["young"] + states["mature"] == 1
    d = client.get("/api/dashboard").json()
    assert d["words_learned"] == 1 and d["items"]["words"] == 2
    keys = [m["key"] for m in d["milestones"]]
    assert keys.count("words-1") == 1 and "words-2" not in keys
    # milestones fire once: another review does not add it again
    client.clock.t = T0 + timedelta(days=30)
    sid = post(client, "/api/sessions", {"mode": "due", "kinds": ["word_read"]})["session_id"]
    drain(client, sid, rating=3)
    post(client, f"/api/sessions/{sid}/end", {})
    keys = [m["key"] for m in client.get("/api/dashboard").json()["milestones"]]
    assert keys.count("words-1") == 1
    assert card_of(client, w["id"])["state"] == "review"


def test_every_label_preset_names_words(client):
    labels = client.get("/api/labels").json()
    for name, preset in labels["presets"].items():
        assert preset["word"] and preset["words"] and preset["review_word_read"], name
    assert labels["labels"]["review_word_read"] == "Word review"
    assert {"word", "words", "review_word_read"} <= set(labels["keys"])


def test_words_keep_their_stored_order_but_list_in_the_order_they_were_added(loaded):
    """v0.6.2: the word form has no "Order in level"; a stored value stays (export unchanged), saving without it
    keeps it, and words within a level are listed in the order they were added."""
    client = loaded
    first = post(client, "/api/content/words", {**WORD, "lesson_order": 5})
    second = post(client, "/api/content/words", {**WORD, "text": "丙甲", "pinyin": "bǐngjiǎ", "lesson_order": 1})
    r = client.put(
        f"/api/content/words/{first['id']}", json={"text": WORD["text"], "pinyin": WORD["pinyin"], "meaning": "Changed", "level": WORD["level"], "notes": None}
    )
    assert r.status_code == 200 and r.json()["lesson_order"] == 5
    ids = [w["id"] for w in client.get("/api/content/words").json() if w["level"] == WORD["level"]]
    assert ids.index(first["id"]) < ids.index(second["id"])


# ------------------------------------------------------------------ the level a new word gets
def test_a_new_word_takes_the_highest_level_of_its_characters(loaded):
    level = lambda text: loaded.get(f"/api/words/level?text={text}").json()  # noqa: E731
    assert level("甲丁") == {"level": 15, "from": "丁", "missing": []}  # 丁 (15) over 甲 (14): the latest one wins
    assert level("丁甲") == {"level": 15, "from": "丁", "missing": []}
    assert level("甲丙") == {"level": 14, "from": "丙", "missing": []}  # a tie: the last of them in the word
    assert level("甲口") == {"level": 14, "from": "甲", "missing": ["口"]}  # 口 is not added: the others decide
    assert level("口口") == {"level": None, "from": None, "missing": ["口"]}  # none added: no level


def test_an_imported_word_without_a_level_gets_one_and_a_stored_word_keeps_its_own(loaded):
    rep = upload(loaded, {"words": [{"text": "甲丁", "pinyin": "jiǎdīng", "meaning": "One and four"}]}, dry_run=False)
    assert rep["applied"] and not rep["errors"]
    stored = {w["text"]: w for w in loaded.get("/api/content/words").json()}
    assert stored["甲丁"]["level"] == 15
    post(loaded, "/api/content/words", {**WORD, "level": 3})
    upload(loaded, {"words": [{"text": "甲丙", "pinyin": "jiǎbǐng", "meaning": "First and third"}]}, dry_run=False)
    assert {w["text"]: w for w in loaded.get("/api/content/words").json()}["甲丙"]["level"] == 3
    rep = upload(loaded, {"words": [{"text": "口口", "pinyin": "kǒukǒu", "meaning": "Mouths"}]}, dry_run=True)
    assert any("level is missing" in e for e in rep["errors"])  # none of its characters added: as before
