"""v0.1 / pre-0.2 databases -> the v0.2 schema; `ziying migrate --from`; restoring old backups."""

import json
import sqlite3
from datetime import datetime, timezone
import zipfile
from contextlib import closing

import pytest
from fastapi.testclient import TestClient

from conftest import T0, Clock, drain, post
from old_schemas import OLD_FINALS, V1_SCHEMA, V5_SCHEMA


def make_v1_database(path):
    conn = sqlite3.connect(path)
    conn.executescript(V1_SCHEMA)
    conn.executescript(f"""
        INSERT INTO actor(id, initial, name, level) VALUES (1, 'f-', 'Actor F', 14);
        INSERT INTO actor(id, initial, name, level) VALUES (2, 'b-', 'Reference only', NULL);
        INSERT INTO {OLD_FINALS}(id, final, name, level) VALUES (1, '-ei', 'Set EI', 2);
        INSERT INTO prop(id, glyph, name, level) VALUES (1, '冫', 'Ice', 14);
        INSERT INTO prop(id, glyph, name, level) VALUES (2, '月', NULL, NULL);
        INSERT INTO character(id, hanzi, keyword, pinyin, tone, actor_id, set_id, level, lesson_order, movie)
          VALUES (1, '甲', 'Keyword one', 'jiǎ', 3, 1, 1, 14, 1, 'Your scene here.');
        INSERT INTO character(id, hanzi, keyword, pinyin, tone, actor_id, set_id, level, lesson_order, movie)
          VALUES (2, '乙', 'Keyword two', 'yǐ', NULL, 1, 1, 3, 1, NULL);
        INSERT INTO character_prop VALUES (1, 1, 0);
        INSERT INTO audio(id, character_id, path, label) VALUES (1, 1, 'audio/clip.mp3', 'mine');
        INSERT INTO card(id, kind, actor_id, state, due_at, interval_days, ease, reps, successes, created_at)
          VALUES (1, 'actor', 1, 'review', '2026-12-10T10:00:00+00:00', 6, 2.2, 2, 2, '2026-12-01');
        INSERT INTO card(id, kind, character_id, state, due_at, interval_days, ease, step, reps, lapses, created_at)
          VALUES (2, 'movie_read', 1, 'relearning', '2026-12-06T10:05:00+00:00', 1, 2.0, 0, 3, 1, '2026-12-01');
        INSERT INTO card(id, kind, prop_id, state, created_at) VALUES (3, 'prop', 1, 'new', '2026-12-01');
        INSERT INTO session(id, started_at, filter_json) VALUES (1, '2026-12-01T09:00:00+00:00', '{{"kinds": ["movie_read"]}}');
        INSERT INTO setting(key, value_json) VALUES ('scheduler', '{{"name": "an-old-name", "params": {{"fuzz": 0}}}}');
        INSERT INTO setting(key, value_json) VALUES ('start_level', '14');
        INSERT INTO setting(key, value_json) VALUES ('new_per_day', '7');
    """)
    for i, (card, rating) in enumerate([(1, 3), (1, 3), (2, 3), (2, 3), (2, 1)]):
        conn.execute(
            "INSERT INTO review_log(card_id, session_id, reviewed_at, rating, typed_answer, think_ms, state_before_json, "
            "state_after_json, state_before, state_after, scheduler, scheduler_version, params_hash) "
            "VALUES (?, 1, ?, ?, 'typed', 1500, '{}', '{\"n\": 1}', 'new', 'review', 'an-old-name', '1', 'abc')",
            (card, f"2026-12-0{i + 1}T10:00:00+00:00", rating),
        )
    conn.execute("PRAGMA user_version = 1")
    conn.commit()
    conn.close()


CARD_COLS = "id, state, due_at, interval_days, ease, step, reps, successes, lapses, created_at"
LOG_COLS = "id, card_id, session_id, reviewed_at, rating, typed_answer, think_ms, state_before_json, state_after_json, params_hash"


def test_v1_database_migrates_without_losing_anything(tmp_path, monkeypatch):
    from ziying import cli, db

    path = tmp_path / "ziying.db"
    make_v1_database(path)
    with closing(sqlite3.connect(path)) as old:
        cards_before = old.execute(f"SELECT {CARD_COLS} FROM card ORDER BY id").fetchall()
        logs_before = old.execute(f"SELECT {LOG_COLS} FROM review_log ORDER BY id").fetchall()

    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    cli.prepare_database()  # what `ziying run` does: back up, then migrate
    assert [p.name.split("-")[1] for p in (tmp_path / "backups").glob("*.zip")] == ["pre"]

    with closing(db.connect(path)) as c:
        assert db.schema_version(c) == db.SCHEMA_VERSION
        # every card state and every review-log row kept; kinds renamed
        after = [tuple(r) for r in c.execute(f"SELECT {CARD_COLS} FROM card WHERE id <= 3 ORDER BY id")]
        # everything kept; a review card's due date moved to the start of its study day (v11: 04:00 local, that date)
        assert [r[:2] + r[3:] for r in after] == [tuple(r)[:2] + tuple(r)[3:] for r in cards_before]
        for new, old in zip(after, cards_before):
            if old[1] == "review":
                local = datetime.fromisoformat(old[2]).astimezone()
                assert new[2] == local.replace(hour=4, minute=0, second=0, microsecond=0).astimezone(timezone.utc).isoformat()
            else:
                assert new[2] == old[2]
        assert [r[0] for r in c.execute("SELECT kind FROM card WHERE id <= 3 ORDER BY id")] == ["guest", "scene_read", "object"]
        assert [tuple(r) for r in c.execute(f"SELECT {LOG_COLS} FROM review_log ORDER BY id")] == logs_before
        assert {r[0] for r in c.execute("SELECT DISTINCT scheduler FROM review_log")} == {"sm2-steps"}
        assert json.loads(c.execute("SELECT value_json FROM setting WHERE key = 'scheduler'").fetchone()[0]) == {
            "name": "sm2-steps", "params": {"fuzz": 0}}
        assert {r[0] for r in c.execute("SELECT key FROM setting")} == {"scheduler", "new_per_day"}  # retired ones gone
        assert json.loads(c.execute("SELECT filter_json FROM session").fetchone()[0]) == {"kinds": ["scene_read"]}
        tables = db.tables(c)
        assert {"guest", "place", "spot", "object", "character_object", "level", "mastery", "milestone"} <= tables
        assert not {"actor", "prop", OLD_FINALS, "character_prop"} & tables
        assert tuple(c.execute("SELECT tone, typeof(tone), place_id, guest_id, scene FROM character WHERE id = 1").fetchone()) == (
            3, "integer", 1, 1, "Your scene here.")
        assert c.execute("SELECT tone FROM character WHERE id = 2").fetchone()[0] == 3  # from the pinyin's tone mark
        assert c.execute("SELECT meaning FROM object WHERE id = 1").fetchone()[0] == "Ice"
        assert tuple(c.execute("SELECT COUNT(*), COUNT(name) FROM spot").fetchone()) == (5, 0)  # no invented names
        assert dict(c.execute("SELECT path, source FROM audio").fetchone()) == {"path": "audio/clip.mp3", "source": "user"}
        # former reference items (no level, or below the old start level) now have cards
        kinds = {(r[0], r[1]) for r in c.execute("SELECT kind, COALESCE(guest_id, place_id, object_id, character_id) FROM card")}
        assert {("guest", 2), ("place", 1), ("object", 2), ("scene_read", 2), ("scene_write", 2)} <= kinds
        assert c.execute("PRAGMA foreign_key_check").fetchall() == []
        assert c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"

    from ziying.api import create_app

    client = TestClient(create_app(Clock(T0)))
    # incomplete rows are listed in Needs attention; their cards are paused
    att = client.get("/api/needs-attention").json()
    assert {g["key"] for g in att["guests"]} == {"f-", "b-"}  # no category yet
    assert [o["key"] for o in att["objects"]] == ["月"]
    chars = {x["key"]: x["problems"] for x in att["characters"]}
    assert set(chars) == {"甲", "乙"} and any("no named spot" in p for p in chars["甲"])
    assert client.get("/api/dashboard").json()["needs_attention"] == 5  # 2 guests, 1 object, 2 characters
    full = client.get("/api/content/characters/1").json()
    assert full["place"]["final"] == "-ei" and [o["glyph"] for o in full["objects"]] == ["冫"]
    history = client.get("/api/cards/2/history").json()["history"]
    assert [h["rating"] for h in history] == [3, 3, 1]
    sid = post(client, "/api/sessions", {})["session_id"]
    served = {(c["kind"], c["card_id"]) for c in drain(client, sid)}
    assert ("scene_read", 2) not in served and ("guest", 1) not in served  # paused
    assert ("object", 3) in served  # 冫 Ice is complete

    # completing the rows brings their cards back, and the view empties
    client.put("/api/content/guests/1", json={"category": "male"})
    client.put("/api/content/guests/2", json={"category": "female"})
    client.put("/api/content/objects/2", json={"meaning": "Moon"})
    client.put("/api/content/places/1/spots/3", json={"name": "Spot three"})
    r = client.put("/api/content/characters/2", json={"scene": "A scene.", "object_ids": [2]})
    assert r.status_code == 200, r.text
    assert client.get("/api/needs-attention").json()["total"] == 0
    sid = post(client, "/api/sessions", {"kinds": ["scene_read"], "mode": "due"})["session_id"]
    counts = client.get(f"/api/sessions/{sid}/next").json()["counts"]
    assert counts["learning"] + counts["waiting"] == 1  # card 2, relearning, is back (due once its step has passed)


def test_v5_database_migrates_its_areas_set_cards_and_categories(tmp_path):
    from ziying import content, db

    path = tmp_path / "v5.db"
    conn = sqlite3.connect(path)
    conn.executescript(V5_SCHEMA)
    conn.executescript("""
        INSERT INTO actor(id, initial, name, category) VALUES (1, 'f-', 'Actor F', 'custom');
        INSERT INTO sound_set(id, final, name) VALUES (4, '-ei', 'Set EI');
        INSERT INTO set_area(set_id, tone, name) VALUES (4, 1, 'Front door'), (4, 2, 'Kitchen');
        INSERT INTO prop(id, glyph, name) VALUES (1, '冫', 'Ice');
        INSERT INTO character(id, hanzi, keyword, pinyin, tone, actor_id, set_id, level, movie, stroke_gif_path)
          VALUES (1, '飞', 'To fly', 'fēi', '1', 1, 4, 1, 'Scene.', 'strokes/fei.gif'),
                 (2, '你好', 'Hello', 'nǐ hǎo', '3 3', 1, 4, 1, 'Scene.', NULL);
        INSERT INTO character_prop VALUES (1, 1, 0);
        INSERT INTO card(id, kind, set_id, state, reps, created_at) VALUES (9, 'set', 4, 'review', 2, 'x');
        INSERT INTO level(number, title) VALUES (1, 'One');
        INSERT INTO setting(key, value_json) VALUES ('actor_custom_category_label', '"Animal"'), ('hanzi_font', '"system"');
        PRAGMA user_version = 5;
    """)
    conn.close()
    with closing(db.connect(path)) as c:
        db.init_db(c)
        with db.Tx(c):
            content.sync_cards(c)
        assert dict(c.execute("SELECT kind, place_id, state, reps FROM card WHERE id = 9").fetchone()) == {
            "kind": "place", "place_id": 4, "state": "review", "reps": 2}
        assert [tuple(r) for r in c.execute("SELECT tone, name FROM spot WHERE place_id = 4 ORDER BY tone")][:2] == [
            (1, "Front door"), (2, "Kitchen")]
        assert c.execute("SELECT category FROM guest").fetchone()[0] == "custom"
        assert c.execute("SELECT value_json FROM setting WHERE key = 'guest_custom_category_label'").fetchone()[0] == '"Animal"'
        assert c.execute("SELECT 1 FROM setting WHERE key = 'hanzi_font'").fetchone() is None
        assert c.execute("SELECT stroke_gif_path, missing FROM character WHERE id = 1").fetchone()[:] == ("strokes/fei.gif", None)
        # a word from the old word support: kept, tone cleared, listed in Needs attention
        row = c.execute("SELECT tone, missing FROM character WHERE id = 2").fetchone()
        assert row["tone"] is None and {"hanzi", "tone"} <= set(json.loads(row["missing"]))
        assert c.execute("SELECT title FROM level WHERE number = 1").fetchone()[0] == "One"


def test_a_failed_migration_changes_nothing(tmp_path, monkeypatch):
    from ziying import db

    path = tmp_path / "ziying.db"
    make_v1_database(path)
    monkeypatch.setattr(db, "backfill", lambda conn: (_ for _ in ()).throw(RuntimeError("boom")))
    with closing(db.connect(path)) as c:
        with pytest.raises(RuntimeError):
            db.init_db(c)
        assert db.schema_version(c) == 1
        assert {"actor", OLD_FINALS, "prop"} <= db.tables(c) and "guest" not in db.tables(c)
        assert c.execute("SELECT COUNT(*) FROM review_log").fetchone()[0] == 5


def test_migrate_command_copies_a_folder_and_never_touches_the_source(tmp_path, monkeypatch):
    from ziying import cli, db

    old = tmp_path / "old-version"
    (old / "media" / "audio").mkdir(parents=True)
    (old / "media" / "audio" / "clip.mp3").write_bytes(b"ID3")
    make_v1_database(old / "whatever-it-was-called.db")
    before = {p.name: p.read_bytes() for p in old.rglob("*") if p.is_file()}
    home = tmp_path / "home"
    monkeypatch.setenv("ZIYING_HOME", str(home))
    cli.main(["migrate", "--from", str(old)])
    assert {p.name: p.read_bytes() for p in old.rglob("*") if p.is_file()} == before  # source unchanged
    assert (home / "media" / "audio" / "clip.mp3").read_bytes() == b"ID3"
    with closing(db.connect()) as c:
        assert db.schema_version(c) == db.SCHEMA_VERSION and c.execute("SELECT COUNT(*) FROM review_log").fetchone()[0] == 5
    # a folder that already has content is not replaced unless asked, and then only after a backup
    with pytest.raises(SystemExit, match="--replace"):
        cli.main(["migrate", "--from", str(old)])
    cli.main(["migrate", "--from", str(old / "whatever-it-was-called.db"), "--replace"])
    assert any(p.name.startswith("ziying-before-migrate-") for p in (home / "backups").iterdir())


def test_backup_from_an_older_version_can_be_restored(tmp_path, monkeypatch):
    from ziying import backup, cli, db

    make_v1_database(tmp_path / "old.db")
    archive = tmp_path / "old-backup.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.write(tmp_path / "old.db", "old.db")
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path / "home"))
    cli.prepare_database()
    backup.restore_backup(archive)
    cli.prepare_database()
    with closing(db.connect()) as c:
        assert db.schema_version(c) == db.SCHEMA_VERSION
        assert c.execute("SELECT COUNT(*) FROM review_log").fetchone()[0] == 5
