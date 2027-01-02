"""Updating a database of every version that can exist, and what surrounds it: the backup before, a failure, a newer database.

The databases in fixtures/old_databases were written by the code of their own version from the made-up test content (v7 is app
0.4, the first public one; v16 is 0.9). The two shapes before that are built by hand in test_migration.py and test_words.py."""

import json
import sqlite3
import zipfile
from contextlib import closing
from datetime import datetime
from pathlib import Path

import pytest
from conftest import BASE_URL, FIXTURES, T0, Clock, post, rows
from fastapi.testclient import TestClient

OLD = {int(p.stem[1:]): p for p in sorted((FIXTURES / "old_databases").glob("v*.sql"))}


def old_database(version: int, path: Path) -> None:
    with closing(sqlite3.connect(path)) as c:
        c.executescript(OLD[version].read_text(encoding="utf-8"))


def test_there_is_a_database_of_every_public_version():
    from ziying import db

    assert sorted(OLD) == list(range(7, db.SCHEMA_VERSION)), "before raising SCHEMA_VERSION run scripts/old_database.py"


@pytest.mark.parametrize("version", OLD)
def test_an_update_keeps_every_row_after_a_backup(version, tmp_path, monkeypatch):
    from ziying import backup, cli, db
    from ziying.api import create_app

    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    path = tmp_path / "ziying.db"
    old_database(version, path)
    (tmp_path / "media" / "audio").mkdir(parents=True)
    (tmp_path / "media" / "audio" / "clip.mp3").write_bytes(b"ID3 mine")
    before = rows(path)
    assert before["review_log"][1] and before["word"][1] and before["mastery"][1]

    cli.prepare_database()

    # the backup was made first: the old database as it was, and the media
    (archive,) = (tmp_path / "backups").glob("*.zip")
    assert archive.name.startswith("ziying-pre-upgrade-")
    with zipfile.ZipFile(archive) as z:
        assert z.read("media/audio/clip.mp3") == b"ID3 mine"
        z.extract("ziying.db", tmp_path / "looked-at")
    assert rows(tmp_path / "looked-at" / "ziying.db") == before

    # every table has every old row, with the old value in every old column
    after = rows(path)
    for table, (cols, old) in before.items():
        new_cols, new = after[table]
        if table == "guest" and "category" in cols:  # the fixed categories became the user's own (v18), with their names, their order and their guests
            c, new_c = cols.index("category"), new_cols.index("category_id")
            shown = {"male": "Male", "female": "Female", "fictional": "Fictional", "custom": "Neighbours"}
            names = {r[0]: r[1] for r in after["guest_category"][1]}
            assert [names[r[new_c]] for r in new] == [shown[r[c]] for r in old]
            assert [r[1] for r in after["guest_category"][1]] == [n for k, n in shown.items() if k in {r[c] for r in old}]
            cols, old = cols[:c] + cols[c + 1 :], [r[:c] + r[c + 1 :] for r in old]
        at = [new_cols.index(c) for c in cols]
        kept = [tuple(r[i] for i in at) for r in new]
        if table == "setting":  # `free_drawing` became `drawing_mode` (v14)
            gone = {"free_drawing", "guest_custom_category_label"}  # and the last one is a category's name now (v18)
            if ("labels_preset", '"custom"') in kept:  # a preset that is gone (v18): test_migration.py
                old = [r for r in old if r[0] != "labels_preset"]
            old = [r for r in old if r[0] not in gone]
            assert set(old) <= set(kept) and not gone & {r[0] for r in kept}
        elif table == "object":  # an object with a character's glyph is linked to it (v15)
            if "character_id" in cols and version >= 15:
                assert kept == old
            else:
                strip = cols.index("character_id") if "character_id" in cols else len(cols)
                assert [r[:strip] + r[strip + 1 :] for r in kept] == [r[:strip] + r[strip + 1 :] for r in old]
            linked = {r[new_cols.index("glyph")] for r in new if r[new_cols.index("character_id")]}
            assert linked == {"丁"}
        elif table == "card":  # a due date in review moved to the start of its study day (v11), nothing else
            due, state = cols.index("due_at"), cols.index("state")
            assert [r[:due] + r[due + 1 :] for r in kept] == [r[:due] + r[due + 1 :] for r in old]
            if version >= 11:
                assert [r[due] for r in kept if r[state] == "review"] == [r[due] for r in old if r[state] == "review"]
            assert [r[due] for r in kept if r[state] != "review"] == [r[due] for r in old if r[state] != "review"]
        else:
            assert kept == old, table

    # the same tables and columns as a new database, whole
    with closing(db.connect(tmp_path / "new.db")) as c:
        db.init_db(c)
    fresh = rows(tmp_path / "new.db")
    assert {t: sorted(c) for t, (c, _) in after.items()} == {t: sorted(c) for t, (c, _) in fresh.items()}
    with closing(db.connect()) as c:
        assert db.schema_version(c) == db.SCHEMA_VERSION
        assert c.execute("PRAGMA foreign_key_check").fetchall() == [] and c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"

    # a second start changes nothing and needs no backup
    cli.prepare_database()
    assert rows(path) == after and len(list((tmp_path / "backups").glob("*.zip"))) == 1

    # the app goes on with it: an answer, and Undo gives the card back as it was
    clock = Clock(T0.replace(day=28))
    client = TestClient(create_app(clock), base_url=BASE_URL)
    sid = post(client, "/api/sessions", {"mode": "due"})["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    post(client, f"/api/sessions/{sid}/answer", {"card_id": card["card_id"], "rating": 3})
    assert len(rows(path)["review_log"][1]) == len(before["review_log"][1]) + 1
    post(client, f"/api/sessions/{sid}/undo", {})
    assert rows(path)["review_log"] == after["review_log"] and rows(path)["card"] == after["card"]

    # and the backup brings the old database back
    backup.restore_backup(archive)
    assert rows(path) == before and (tmp_path / "media" / "audio" / "clip.mp3").read_bytes() == b"ID3 mine"


def test_the_cards_of_a_character_have_an_index(tmp_path):
    """v19: the lists look them up for every row, which took seconds with many characters."""
    from ziying import db

    def found(c):
        return [r[3] for r in c.execute("EXPLAIN QUERY PLAN SELECT state FROM card WHERE character_id = 1")]

    old_database(18, tmp_path / "ziying.db")
    with closing(db.connect(tmp_path / "ziying.db")) as c:
        assert found(c) == ["SCAN card"]
        before = rows(tmp_path / "ziying.db")
        db.migrate_to_v19(c)
        db.migrate_to_v19(c)  # twice
        assert found(c) == ["SEARCH card USING INDEX card_character (character_id=?)"]
    assert rows(tmp_path / "ziying.db") == before
    with closing(db.connect(tmp_path / "new.db")) as c:
        db.init_db(c)
        assert found(c) == ["SEARCH card USING INDEX card_character (character_id=?)"]


# What 0.10.2 itself said about this database: what a session holds, and for each level what one of it would offer, how much of that is
# due, what one of it and every level below would offer, and its due cards by card type.
SAID_BY_0_10_2 = {
    "2026-12-28": ((5, 2, 1), {14: (7, 5, 7, {"guest": 2, "object": 1, "scene_read": 1, "scene_write": 1}), 15: (2, 0, 7, {})}),
    "2027-01-02": ((8, 2, 1), {14: (10, 8, 10, {"guest": 2, "object": 3, "scene_read": 2, "scene_write": 1}), 15: (2, 0, 10, {})}),
    "2027-02-20": ((9, 2, 1), {14: (11, 9, 11, {"guest": 2, "place": 1, "object": 3, "scene_read": 2, "scene_write": 1}), 15: (2, 0, 11, {})}),
}


def test_a_database_of_0_10_2_keeps_its_due_cards_and_its_levels(tmp_path, monkeypatch):
    """v19: the backup comes first, every row stays, and the same cards are due with the same numbers on Levels."""
    from ziying import cli, db, reviews
    from ziying.settings import get_settings

    def due_and_levels(c, now):
        settings = get_settings(c)
        due, args = reviews.due_now_sql(settings, now)
        ids = [r[0] for r in c.execute(f"SELECT c.id FROM card c WHERE c.suspended = 0 AND {due} ORDER BY c.id", args)]
        return ids, reviews.queue_counts(c, {"mode": "due"}, settings, now), reviews.levels_overview(c, now)

    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    path = tmp_path / "ziying.db"
    old_database(18, path)
    old_rows = rows(path)
    days = {d: datetime.fromisoformat(f"{d}T12:00:00+00:00") for d in SAID_BY_0_10_2}
    with closing(db.connect(path)) as c:  # not updated by this
        before = {d: due_and_levels(c, now) for d, now in days.items()}
        assert db.schema_version(c) == 18

    written = []
    migrate = db.migrate_to_v19
    monkeypatch.setattr(db, "migrate_to_v19", lambda c: (written.extend((tmp_path / "backups").glob("ziying-pre-upgrade-*.zip")), migrate(c)))
    cli.prepare_database()

    assert len(written) == 1  # it was there when the step began
    with zipfile.ZipFile(written[0]) as z:
        z.extract("ziying.db", tmp_path / "looked-at")
    assert rows(tmp_path / "looked-at" / "ziying.db") == old_rows
    assert rows(path) == old_rows
    with closing(db.connect(path)) as c:
        assert db.schema_version(c) == db.SCHEMA_VERSION
        for d, now in days.items():
            ids, counts, levels = due_and_levels(c, now)
            assert (ids, counts, levels) == before[d], d
            session, by_level = SAID_BY_0_10_2[d]
            assert (counts["review"], counts["new"], counts["new_words"]) == session and len(ids) == session[0], d
            shown = {
                lv["number"]: (lv["available"], lv["due_now"], lv["available_up_to"], {k: v["due_now"] for k, v in lv["by_kind"].items() if v["due_now"]})
                for lv in levels
            }
            assert shown == by_level, d


@pytest.mark.parametrize("version", (min(OLD), max(OLD)))
def test_an_update_that_fails_leaves_the_database_and_a_backup(version, tmp_path, monkeypatch):
    from ziying import cli, db

    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    old_database(version, tmp_path / "ziying.db")
    before = rows(tmp_path / "ziying.db")
    monkeypatch.setattr(db, "backfill", lambda conn: (_ for _ in ()).throw(RuntimeError("no space left")))
    with pytest.raises(RuntimeError, match="no space left"):
        cli.prepare_database()
    assert rows(tmp_path / "ziying.db") == before
    with closing(sqlite3.connect(tmp_path / "ziying.db")) as c:
        assert c.execute("PRAGMA user_version").fetchone()[0] == version
    assert len(list((tmp_path / "backups").glob("ziying-pre-upgrade-*.zip"))) == 1


def test_no_update_without_its_backup(tmp_path, monkeypatch):
    from ziying import backup, cli

    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    old_database(max(OLD), tmp_path / "ziying.db")
    before = rows(tmp_path / "ziying.db")
    monkeypatch.setattr(backup, "create_backup", lambda *a: (_ for _ in ()).throw(OSError("disk full")))
    with pytest.raises(OSError):
        cli.prepare_database()
    assert rows(tmp_path / "ziying.db") == before


def test_a_database_of_a_newer_version_is_refused_and_not_touched(tmp_path, monkeypatch):
    from ziying import cli, db

    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    cli.prepare_database()
    with closing(sqlite3.connect(tmp_path / "ziying.db")) as c:
        c.execute(f"PRAGMA user_version = {db.SCHEMA_VERSION + 1}")
    before = rows(tmp_path / "ziying.db")
    with pytest.raises(RuntimeError, match="newer version of Ziying"):
        cli.prepare_database()
    assert rows(tmp_path / "ziying.db") == before


def test_settings_of_an_older_version_mean_the_same_afterwards(tmp_path, monkeypatch):
    from ziying import cli, db

    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    old_database(13, tmp_path / "ziying.db")  # the last one with `free_drawing`, switched on
    cli.prepare_database()
    with closing(db.connect()) as c:
        stored = {k: json.loads(v) for k, v in c.execute("SELECT key, value_json FROM setting")}
    assert (stored["new_per_day"], stored["day_start_hour"], stored["drawing_mode"]) == (7, 3, "free")
