"""What was deleted is gone: from the database, from the next backups, and with the tidying at every start from the file itself."""

import sqlite3
import zipfile
from contextlib import closing
from datetime import timedelta

import pytest
from conftest import CONTENT, T0, post, rows, upload
from test_updates import OLD, old_database

from ziying import backup, cli, content, db

NAME, NOTE = "Guest Forgotten", "This note was written and then deleted again."


def write_and_delete(client, headers=None) -> None:
    item = client.post("/api/content/guests", json={"initial": "q-", "name": NAME, "notes": NOTE}, headers=headers or {}).json()
    assert item["notes"] == NOTE
    assert client.delete(f"/api/content/guests/{item['id']}", headers={}).status_code == 200


def in_backup(path) -> bytes:
    with zipfile.ZipFile(path) as z:
        return z.read("ziying.db")


@pytest.mark.parametrize("headers", [{}, {"Idempotency-Key": "k1"}], ids=["", "with its kept answer"])
def test_a_deleted_guest_is_in_no_later_backup(loaded, headers):
    write_and_delete(loaded, headers)
    data = in_backup(backup.create_backup("manual"))
    assert NAME.encode() not in data and NOTE.encode() not in data
    assert b"Level fourteen" in data  # what is there, is


@pytest.mark.parametrize("old", [False, True], ids=["this version", "one without kept answers"])
def test_text_from_before_this_version_is_in_no_later_backup(loaded, old):
    """It was deleted while the database still left the bytes where they were."""
    with closing(sqlite3.connect(loaded.home / "ziying.db")) as c:
        c.execute("PRAGMA secure_delete = OFF")
        if old:
            c.execute("DROP TABLE idempotency")
        c.execute("INSERT INTO guest(initial, name, notes) VALUES ('q-', ?, ?)", (NAME, NOTE * 400))
        c.commit()
        c.execute("DELETE FROM guest WHERE initial = 'q-'")
        c.commit()
        c.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    assert NOTE.encode() in (loaded.home / "ziying.db").read_bytes()
    assert NOTE.encode() not in in_backup(backup.create_backup("manual"))


def test_every_connection_overwrites_what_it_deletes(client):
    with closing(db.connect()) as c:
        assert c.execute("PRAGMA secure_delete").fetchone()[0] == 1


def test_a_backup_has_the_version_and_every_row_but_no_kept_answers(loaded):
    post_with_key = loaded.post("/api/content/objects", json={"glyph": "土", "meaning": "Earth"}, headers={"Idempotency-Key": "k2"})
    assert post_with_key.status_code == 200
    now = rows(loaded.home / "ziying.db")
    assert now["idempotency"][1]
    archive = backup.create_backup("manual")
    assert rows(loaded.home / "ziying.db") == now  # only the copy is emptied
    backup.restore_backup(archive)
    after = rows(loaded.home / "ziying.db")
    assert after.pop("idempotency")[1] == []
    now.pop("idempotency")
    assert after == now
    with closing(db.connect()) as c:
        assert db.schema_version(c) == db.SCHEMA_VERSION


def test_a_backup_in_the_old_form_still_restores(loaded, tmp_path):
    """Made with SQLite's backup API, page by page, as up to 0.10."""
    before = rows(loaded.home / "ziying.db")
    with closing(sqlite3.connect(loaded.home / "ziying.db")) as src, closing(sqlite3.connect(tmp_path / "ziying.db")) as copy:
        src.backup(copy)
    with zipfile.ZipFile(tmp_path / "old.zip", "w") as z:
        z.write(tmp_path / "ziying.db", "ziying.db")
    post(loaded, "/api/content/objects", {"glyph": "土", "meaning": "Earth"})
    backup.restore_backup(tmp_path / "old.zip")
    assert rows(loaded.home / "ziying.db") == before


@pytest.mark.parametrize("version", OLD)
def test_the_backup_before_a_migration_restores_in_its_old_form(tmp_path, monkeypatch, version):
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    old_database(version, tmp_path / "ziying.db")
    before = rows(tmp_path / "ziying.db")
    cli.prepare_database()
    (archive,) = (tmp_path / "backups").glob("ziying-pre-upgrade-*.zip")
    backup.restore_backup(archive)
    with closing(sqlite3.connect(tmp_path / "ziying.db")) as c:
        assert db.schema_version(c) == version
    after = rows(tmp_path / "ziying.db")
    for t in before:
        assert after[t] == (before[t] if t != "idempotency" else (before[t][0], [])), t
    cli.prepare_database()  # and the app goes on with it
    with closing(db.connect()) as c:
        assert db.schema_version(c) == db.SCHEMA_VERSION


# ------------------------------------------------------------------ at start
def start(monkeypatch, client, *more: str) -> dict:
    """`ziying run` up to the point where the server would listen."""
    import uvicorn

    from ziying import pronounce

    seen = {}
    monkeypatch.setattr(uvicorn, "run", lambda app, **kw: seen.update(kw))
    monkeypatch.setattr(pronounce.FILL, "start", lambda: None)
    cli.main(["--data", str(client.home), "run", "--no-browser", *more])
    return seen


def test_the_app_listens_on_this_computer_only(client, monkeypatch):
    assert start(monkeypatch, client, "--port", "8799") | {"host": "127.0.0.1", "port": 8799} == start(monkeypatch, client, "--port", "8799")
    assert start(monkeypatch, client)["host"] == "127.0.0.1"


@pytest.mark.parametrize("more", [(), ("--no-backup",)])
def test_a_start_drops_old_answers_and_the_empty_pages(loaded, monkeypatch, more):
    now = content.utcnow()
    with closing(sqlite3.connect(loaded.home / "ziying.db")) as c:
        c.execute("PRAGMA secure_delete = OFF")
        for key, age in (("old", 25), ("new", 23)):
            at = content.iso(now - timedelta(hours=age))
            c.execute("INSERT INTO idempotency VALUES (?, 'POST', '/x', 200, 'x', ?, ?)", (key, f"{key} {NOTE}" * 400, at))
        c.execute("INSERT INTO guest(initial, name, notes) VALUES ('q-', ?, ?)", (NAME, NOTE * 400))
        c.commit()
        c.execute("DELETE FROM guest WHERE initial = 'q-'")
        c.commit()
    before = rows(loaded.home / "ziying.db")
    start(monkeypatch, loaded, *more)
    after = rows(loaded.home / "ziying.db")
    assert [r[0] for r in after.pop("idempotency")[1]] == ["new"]
    before.pop("idempotency")
    assert after == before
    with closing(db.connect()) as c:
        assert c.execute("PRAGMA freelist_count").fetchone()[0] == 0
    left = b"".join(p.read_bytes() for p in loaded.home.glob("ziying.db*"))
    assert NAME.encode() not in left and b"old " + NOTE.encode() not in left and b"new " + NOTE.encode() in left
    archives = list((loaded.home / "backups").glob("ziying-auto-*.zip"))
    assert len(archives) == (0 if more else 1)  # the backup came first


@pytest.mark.parametrize("fails", ["VACUUM", "DELETE", "PRAGMA wal_checkpoint"])
def test_tidying_that_fails_stops_nothing(loaded, caplog, fails):
    class Full:
        def __init__(self, conn):
            self.conn = conn

        def execute(self, sql, *args):
            if sql.startswith(fails):
                raise sqlite3.OperationalError("database or disk is full")
            return self.conn.execute(sql, *args)

    upload(loaded, CONTENT, dry_run=False)
    with closing(sqlite3.connect(loaded.home / "ziying.db")) as c:
        c.execute("CREATE TABLE x AS SELECT zeroblob(50000) AS b")
        c.execute("DROP TABLE x")
        assert c.execute("PRAGMA freelist_count").fetchone()[0]
    before = rows(loaded.home / "ziying.db")
    with closing(db.connect()) as c:
        db.tidy(Full(c), T0)
    assert rows(loaded.home / "ziying.db") == before and "disk is full" in caplog.text
    assert loaded.get("/api/dashboard").status_code == 200
