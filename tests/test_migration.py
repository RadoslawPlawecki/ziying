"""Data of earlier versions from elsewhere: `ziying migrate --from`, restoring an old backup, and what is too old to be opened.
The update of every older database itself: test_updates.py."""

import json
import sqlite3
import zipfile
from contextlib import closing

import pytest
from conftest import BASE_URL, T0, Clock
from fastapi.testclient import TestClient
from test_updates import OLD, old_database

TOO_OLD = "This data is from a very old version of Ziying and can't be opened. Nothing was changed."


def files(folder) -> dict[str, bytes]:
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in folder.rglob("*") if p.is_file() and not p.name.endswith(("-wal", "-shm"))}


def answers(path=None) -> tuple[int, int]:
    from ziying import db

    with closing(db.connect(path)) as c:
        return db.schema_version(c), c.execute("SELECT COUNT(*) FROM review_log").fetchone()[0]


def too_old(path) -> None:
    """A database as before 0.2: a table of characters, an early version, the rest does not matter."""
    with closing(sqlite3.connect(path)) as c:
        c.executescript("CREATE TABLE character (id INTEGER PRIMARY KEY, hanzi TEXT); INSERT INTO character VALUES (1, '好'); PRAGMA user_version = 5;")


def test_migrate_command_copies_a_folder_and_never_touches_the_source(tmp_path, monkeypatch):
    from ziying import cli, db

    old = tmp_path / "old-version"
    (old / "media" / "audio").mkdir(parents=True)
    (old / "media" / "audio" / "clip.mp3").write_bytes(b"ID3")
    old_database(min(OLD), old / "whatever-it-was-called.db")
    before = files(old)
    with closing(sqlite3.connect(old / "whatever-it-was-called.db")) as c:
        count = c.execute("SELECT COUNT(*) FROM review_log").fetchone()[0]
    home = tmp_path / "home"
    monkeypatch.setenv("ZIYING_HOME", str(home))
    cli.main(["migrate", "--from", str(old)])
    assert files(old) == before  # source unchanged
    assert (home / "media" / "audio" / "clip.mp3").read_bytes() == b"ID3"
    assert count and answers() == (db.SCHEMA_VERSION, count)
    # a folder that already has content is not replaced unless asked, and then only after a backup
    with pytest.raises(SystemExit, match="--replace"):
        cli.main(["migrate", "--from", str(old)])
    cli.main(["migrate", "--from", str(old / "whatever-it-was-called.db"), "--replace"])
    assert any(p.name.startswith("ziying-before-migrate-") for p in (home / "backups").iterdir())


def test_backup_from_an_older_version_can_be_restored(tmp_path, monkeypatch):
    from ziying import backup, cli, db

    old_database(min(OLD), tmp_path / "old.db")
    archive = tmp_path / "old-backup.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.write(tmp_path / "old.db", "old.db")
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path / "home"))
    cli.prepare_database()
    backup.restore_backup(archive)
    cli.prepare_database()
    version, count = answers()
    assert version == db.SCHEMA_VERSION and count


def test_data_from_before_0_2_is_refused_everywhere_and_nothing_changes(tmp_path_factory, monkeypatch, loaded):
    tmp_path = tmp_path_factory.mktemp("elsewhere")
    from ziying import cli, db
    # `loaded` is the user's own data folder

    mine = files(db.data_dir())
    too_old(tmp_path / "old.db")
    archive = tmp_path / "old-backup.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.write(tmp_path / "old.db", "ziying.db")
    for args, said in (
        (["migrate", "--from", str(tmp_path / "old.db"), "--replace"], TOO_OLD),
        (["restore", str(archive)], "old-backup.zip is from a very old version of Ziying and can't be opened. Your data was not changed."),
    ):
        with pytest.raises(SystemExit) as e:
            cli.main(args)
        assert str(e.value) == said
        assert files(db.data_dir()) == mine

    # and a data folder that holds one: no backup is made of it, and the file stays as it was
    home = tmp_path / "home"
    home.mkdir()
    too_old(home / "ziying.db")
    monkeypatch.setenv("ZIYING_HOME", str(home))
    with pytest.raises(SystemExit) as e:
        cli.main(["rebuild"])
    assert str(e.value) == TOO_OLD
    with closing(sqlite3.connect(home / "ziying.db")) as c:
        assert db.tables(c) == {"character"} and db.schema_version(c) == 5 and c.execute("SELECT hanzi FROM character").fetchall() == [("好",)]
    assert not list((home / "backups").glob("*"))


def test_a_preset_that_is_gone_keeps_its_words_under_custom(tmp_path, monkeypatch):
    from ziying import cli
    from ziying.api import create_app
    from ziying.labels import PRESETS, RETIRED

    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    old_database(17, tmp_path / "ziying.db")
    with closing(sqlite3.connect(tmp_path / "ziying.db")) as c:
        (gone,) = (json.loads(c.execute("SELECT value_json FROM setting WHERE key = 'labels_preset'").fetchone()[0]),)
        assert gone not in PRESETS
    cli.prepare_database()
    client = TestClient(create_app(Clock(T0)), base_url=BASE_URL)
    got = client.get("/api/labels").json()
    assert (got["preset"], got["labels"]) == ("custom", RETIRED[gone]) and gone not in got["preset_titles"]
    assert client.put("/api/settings", json={"labels_preset": gone}).status_code == 400
