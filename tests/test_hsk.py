"""The HSK 3.0 lists (November 2025): the lookup, the Dashboard's bars and word suggestions, and the hidden words (schema v16)."""

import sqlite3
from collections import Counter
from contextlib import closing

import pytest
from conftest import CONTENT, drain, post, upload

from ziying import cedict, cli, db, hsk, importer, resources

SIZES = {1: 246, 2: 125, 3: 284, 4: 441, 5: 431, 6: 413, 7: 1148}
CEDICT = """# CC-CEDICT
學生 学生 [xue2 sheng5] /student/schoolchild/
大人 大人 [da4 ren5] /adult/grownup/title of respect toward superiors/
大學 大学 [da4 xue2] /university/college/
大大 大大 [da4 da4] /see 大學|大学[da4 xue2]/
人人 人人 [ren2 ren2] /surname and given name; everyone/
學學 学学 [xue2 xue2] /spring 春[chun1], summer 夏[xia4]/
學人 学人 [xue2 ren2] /erhua form of 學生|学生[xue2 sheng5]/
"""


def _character(hanzi, order, level=1):
    return {
        "hanzi": hanzi,
        "keyword": f"Keyword {hanzi}",
        "pinyin": "jiǎ",
        "tone": 3,
        "level": level,
        "order": order,
        "guest": "f-",
        "place": "-ei",
        "objects": ["口"],
        "scene": "A scene.",
    }


@pytest.fixture()
def started(client):
    """大, 学 and 人 started in this order, 生 added but not started; a small dictionary."""
    chars = [_character(h, i) for i, h in enumerate("大学人", 1)] + [_character("生", 1, level=2)]
    assert upload(client, {**CONTENT, "characters": chars}, dry_run=False)["applied"]
    drain(client, post(client, "/api/sessions", {"mode": "new", "level": 1})["session_id"], rating=3)
    path = resources.cedict_db()
    path.parent.mkdir(parents=True, exist_ok=True)
    source = path.with_suffix(".u8")
    source.write_text(CEDICT, encoding="utf-8")
    cedict.build_db(source, path)
    return client


# ------------------------------------------------------------------ the lists
def test_every_level_has_the_characters_of_the_syllabus():
    assert Counter(hsk.characters().values()) == SIZES
    assert set(hsk.words().values()) == set(hsk.LEVELS) and len(hsk.words()) == 10896
    assert {h for w in hsk.words() for h in w} <= set(hsk.characters())


def test_a_character_of_each_level(client):
    for hanzi in ("一", *(next(h for h, n in hsk.characters().items() if n == level) for level in hsk.LEVELS)):
        assert client.get(f"/api/hsk/characters/{hanzi}").json() == {"hsk": hsk.characters()[hanzi]}, hanzi


def test_a_character_outside_the_lists(client):
    assert hsk.character_level("弋") is None and hsk.character_level(None) is None
    assert client.get("/api/hsk/characters/弋").json() == {"hsk": None}
    assert client.get("/api/hsk/missing?levels=8").status_code == 404
    assert client.get("/api/hsk/missing?levels=x").status_code == 404 and client.get("/api/hsk/missing/弋").status_code == 404


def test_characters_carry_their_level_without_storing_it(client):
    assert upload(client, {**CONTENT, "characters": [_character("大", 1), _character("弋", 2)]}, dry_run=False)["applied"]
    rows = client.get("/api/content/characters").json()
    assert {r["hanzi"]: r["hsk"] for r in rows} == {"大": 1, "弋": None}
    assert client.get(f"/api/content/characters/{rows[0]['id']}").json()["hsk"] == 1
    with closing(db.connect()) as c:
        assert "hsk" not in db.columns(c, "character")


# ------------------------------------------------------------------ the Dashboard's bars
def test_the_bars_add_up_to_what_the_list_shows(started):
    bars = started.get("/api/dashboard").json()["hsk"]
    assert {b["level"]: b["total"] for b in bars} == SIZES
    rows = started.get("/api/content/characters").json()
    for b in bars:
        mine = [r["status"] for r in rows if r["hsk"] == b["level"]]
        assert b["added"] == len(mine) == b["new"] + b["learning"] + b["review"] + b["mastered"]
        assert [b[k] for k in ("learning", "review", "mastered")] == [mine.count(k) for k in ("learning", "review", "mastered")]
        missing = [m["hanzi"] for m in started.get(f"/api/hsk/missing?levels={b['level']}").json()["missing"]]
        assert len(missing) == b["total"] - b["added"] and not {r["hanzi"] for r in rows} & set(missing)
    assert bars[0]["added"] == 4 and bars[0]["new"] == 1  # 生 is added, not started: New


# ------------------------------------------------------------------ the missing characters of a level
def test_missing_characters_come_most_useful_first(started):
    """大, 学, 人 started, 生 added: a missing character counts the HSK words it makes readable with the started ones."""
    level1 = [h for h, n in hsk.characters().items() if n == 1]
    unlocks = {h: [t for t in hsk.words() if len(t) > 1 and h in t and set(t) - set("大学人") == {h}] for h in level1 if h not in "大学人生"}
    got = started.get("/api/hsk/missing?levels=1").json()
    assert got["levels"] == [1]
    order = [m["hanzi"] for m in got["missing"]]
    want = sorted(unlocks, key=lambda h: (-len(unlocks[h]), level1.index(h)))
    assert order == want and [m["words"] for m in got["missing"]] == [len(unlocks[h]) for h in want]
    assert order[0] in unlocks and unlocks[order[0]]  # something it unlocks
    both = started.get("/api/hsk/missing?levels=2,1").json()
    assert both["levels"] == [1, 2] and len(both["missing"]) == len(got["missing"]) + sum(1 for h, n in hsk.characters().items() if n == 2 and h != "生")
    # adding one takes it away; a word added to Words is no longer counted
    first = order[0]
    upload(started, {**CONTENT, "characters": [_character(first, 9)]}, dry_run=False)
    assert first not in [m["hanzi"] for m in started.get("/api/hsk/missing?levels=1").json()["missing"]]


def test_a_missing_character_for_the_side_panel(started):
    d = started.get("/api/hsk/missing/生").json()  # added, not started
    assert d["hanzi"] == "生" and d["added"] is True and d["hsk"] == hsk.characters()["生"]
    assert all(set(r) == {"pinyin", "meaning", "audio_url"} for r in d["readings"])  # no recordings in a test: None
    assert [w["text"] for w in d["words"]][:1] and all("生" in w["text"] for w in d["words"])
    assert "学生" in [w["text"] for w in d["words"]] and next(w for w in d["words"] if w["text"] == "学生")["meaning"] == "student; schoolchild"
    assert [w["hsk"] for w in d["words"]] == sorted(w["hsk"] for w in d["words"])
    post(started, "/api/content/words", {"text": "学生", "pinyin": "xuésheng", "meaning": "student", "level": 1})
    assert "学生" not in [w["text"] for w in started.get("/api/hsk/missing/生").json()["words"]]


def test_common_readings_leave_out_the_ones_that_only_point_elsewhere(tmp_path):
    src, path = tmp_path / "c.u8", tmp_path / "c.db"
    src.write_text(
        "得 得 [de2] /to obtain/\n得 得 [de4] /used in 得瑟[de4 se5]/\n得 得 [de5] /structural particle/\n得 得 [dei3] /to have to/\n"
        "瞭 了 [liao4] /unofficial variant of 瞭[liao4]/\n",
        encoding="utf-8",
    )
    cedict.build_db(src, path)
    r = cedict.common_readings(path, ["得", "了", "弋"])
    assert [x["pinyin"] for x in r["得"]] == ["dé", "de", "děi"] and r["得"][0]["meaning"] == "to obtain"
    assert r["了"] == [{"pinyin": "liào", "numbered": "liao4", "meaning": ""}] and "弋" not in r


# ------------------------------------------------------------------ words to add
def suggestions(client):
    return client.get("/api/words/suggestions").json()


def test_suggestions_are_words_of_started_characters_that_are_not_added(started):
    s = suggestions(started)
    texts = [w["text"] for w in s["words"]]
    assert s["total"] == len(texts) and {"大学", "大人"} <= set(texts) and "学生" not in texts  # 生 is not started
    assert all(len(t) > 1 and set(t) <= set("大学人") for t in texts)
    assert [w["hsk"] for w in s["words"]] == sorted(w["hsk"] for w in s["words"])
    first = next(w for w in s["words"] if w["text"] == "大学")
    assert first == {"text": "大学", "hsk": hsk.words()["大学"], "pinyin": "dàxué", "meaning": "university; college"}
    d = started.get("/api/dashboard").json()["suggestions"]
    assert d["total"] == s["total"] and d["words"] == s["words"][:5]
    post(started, "/api/content/words", {"text": "大学", "pinyin": "dàxué", "meaning": "university", "level": 1})
    assert "大学" not in [w["text"] for w in suggestions(started)["words"]] and suggestions(started)["total"] == s["total"] - 1


def test_a_meaning_for_every_word_the_dictionary_has():
    import tempfile
    from pathlib import Path

    with tempfile.TemporaryDirectory() as d:
        src, path = Path(d, "c.u8"), Path(d, "c.db")
        src.write_text(
            CEDICT
            + "口哨 口哨 [kou3 shao4] /whistle/\n幹活兒 干活儿 [gan4 huo2 r5] /erhua variant of 幹活|干活[gan4 huo2]/\n幹活 干活 [gan4 huo2] /to work/\n",
            encoding="utf-8",
        )
        cedict.build_db(src, path)
        h = cedict.word_hints(path, ["大大", "人人", "学学", "学人", "干活儿", "口哨儿", "精彩纷呈"])
    assert h["大大"]["meaning"] == "university; college"  # a pointer: the meaning of the word it points to
    assert h["干活儿"] == {"pinyin": "gànhuór", "meaning": "to work"}
    assert h["人人"]["meaning"] == "surname and given name; everyone"  # not a "surname …" entry
    assert h["学学"]["meaning"] == "spring, summer"  # only references: taken out
    assert h["学人"]["meaning"] == "student; schoolchild"
    assert h["口哨儿"] == {"pinyin": "kǒushàor", "meaning": "whistle"}  # not in the dictionary: the word without 儿
    assert "精彩纷呈" not in h


def test_a_hidden_word_added_after_all_is_no_longer_hidden(started):
    started.post("/api/words/suggestions/hidden", json={"text": "大人", "hidden": True})
    post(started, "/api/content/words", {"text": "大人", "pinyin": "dàren", "meaning": "adult", "level": 1})
    assert suggestions(started)["hidden_total"] == 0
    with closing(db.connect()) as c:
        assert c.execute("SELECT COUNT(*) FROM hidden_word").fetchone()[0] == 0


def test_a_hidden_word_stays_hidden_until_it_is_shown_again(started):
    total = suggestions(started)["total"]
    hide = lambda hidden, text="大人": started.post("/api/words/suggestions/hidden", json={"text": text, "hidden": hidden})  # noqa: E731
    assert hide(True).status_code == hide(True).status_code == 200
    s = suggestions(started)
    assert s["total"] == total - 1 and [w["text"] for w in s["hidden"]] == ["大人"] and "大人" not in [w["text"] for w in s["words"]]
    assert started.get("/api/dashboard").json()["suggestions"]["total"] == total - 1
    assert hide(False).status_code == 200 and suggestions(started)["total"] == total and suggestions(started)["hidden"] == []
    assert hide(True, "not a word").status_code == 400


def test_without_a_dictionary_the_words_are_there_without_a_meaning(started):
    resources.cedict_db().unlink()
    words = suggestions(started)["words"]
    assert words and all(w["pinyin"] == w["meaning"] == "" for w in words)


# ------------------------------------------------------------------ schema v16
def test_the_migration_backs_up_first_adds_the_table_and_changes_nothing_else(started):
    path = db.db_path()
    with closing(sqlite3.connect(path)) as c:
        c.executescript("DROP TABLE hidden_word; PRAGMA user_version = 15;")
        others = [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
        before = {t: c.execute(f"SELECT * FROM {t} ORDER BY rowid").fetchall() for t in others}
    cli.prepare_database()
    assert len(list((started.home / "backups").glob("ziying-pre-upgrade-*.zip"))) == 1
    for _ in range(2):  # the step again on a database that has the table
        with closing(db.connect(path)) as c:
            assert db.schema_version(c) == db.SCHEMA_VERSION and c.execute("SELECT COUNT(*) FROM hidden_word").fetchone()[0] == 0
            assert {t: [tuple(r) for r in c.execute(f"SELECT * FROM {t} ORDER BY rowid")] for t in others} == before
            db.migrate_to_v16(c)


def test_hidden_words_are_in_a_full_export_and_restore(started, tmp_path):
    started.post("/api/words/suggestions/hidden", json={"text": "大人", "hidden": True})
    with closing(db.connect()) as c:
        data = importer.export_full(c)
    with closing(db.connect(tmp_path / "restored.db")) as c:
        db.init_db(c)
        importer.restore_full(c, data)
        assert [r[0] for r in c.execute("SELECT text FROM hidden_word")] == ["大人"]
