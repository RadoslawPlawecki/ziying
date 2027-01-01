"""Backups, restoring, a full export, and an import that fails: the whole database is compared, every table and row."""

import json
import sqlite3
import zipfile
from contextlib import closing

import pytest
from conftest import CONTENT, T0, drain, post, rows, upload


@pytest.fixture()
def used(loaded):
    """A database with something in every table: reviews, a changed and an undone rating, a word, a hidden word, settings, media."""
    from datetime import timedelta

    client = loaded
    post(client, "/api/content/words", {"text": "甲丙", "pinyin": "jiǎbǐng", "meaning": "one and three", "level": 14})
    sid = post(client, "/api/sessions", {})["session_id"]
    drain(client, sid)
    last = rows(client.home / "ziying.db")["review_log"]
    log_id = last[1][-1][last[0].index("id")]
    post(client, f"/api/sessions/{sid}/answers/{log_id}/rating", {"rating": 2, "source": "click"})
    client.clock.t = T0 + timedelta(days=30)
    sid = post(client, "/api/sessions", {"mode": "due"})["session_id"]
    for rating in (4, 1):
        card = client.get(f"/api/sessions/{sid}/next").json()["card"]
        post(client, f"/api/sessions/{sid}/answer", {"card_id": card["card_id"], "rating": rating, "typed_answer": "typed"})
    post(client, f"/api/sessions/{sid}/undo", {})
    assert client.put("/api/settings", json={"new_per_day": 7, "day_start_hour": 3}).status_code == 200
    (client.home / "media" / "audio").mkdir(parents=True, exist_ok=True)
    (client.home / "media" / "audio" / "clip.mp3").write_bytes(b"ID3 mine")
    with closing(sqlite3.connect(client.home / "ziying.db")) as c:
        c.execute("INSERT INTO audio(character_id, path, label, source) VALUES (1, 'audio/clip.mp3', 'mine', 'user')")
        c.execute("INSERT OR IGNORE INTO hidden_word(text, hidden_at) VALUES ('大', '2026-12-06')")
        c.execute("INSERT OR IGNORE INTO mastery(character_id, mastered_at) VALUES (1, '2026-12-20')")
        c.execute("INSERT OR IGNORE INTO milestone(key, reached_at) VALUES ('made-up', '2026-12-20')")
        c.execute("UPDATE card SET suspended = 1 WHERE id = 1")
        c.commit()
    from ziying import importer

    have = rows(client.home / "ziying.db")
    assert all(have[t][1] for t in importer.FULL_TABLES), [t for t in importer.FULL_TABLES if not have[t][1]]
    return client


def test_restoring_a_backup_brings_every_row_and_file_back(used):
    from ziying import backup

    path = used.home / "ziying.db"
    before = rows(path)
    archive = backup.create_backup("manual")
    with closing(sqlite3.connect(path)) as c:
        c.execute("PRAGMA foreign_keys = ON")
        c.execute("DELETE FROM character WHERE id = 1")
        c.execute("DELETE FROM review_log")
        c.execute("UPDATE guest SET name = 'Changed'")
        c.commit()
    changed = rows(path)
    (used.home / "media" / "audio" / "clip.mp3").write_bytes(b"another one")
    (used.home / "media" / "audio" / "later.mp3").write_bytes(b"added after the backup")

    backup.restore_backup(archive)

    assert rows(path) == before
    assert (used.home / "media" / "audio" / "clip.mp3").read_bytes() == b"ID3 mine"
    assert not (used.home / "media" / "audio" / "later.mp3").exists()
    # what was there is moved aside, not lost
    (aside,) = used.home.glob("ziying.db-before-restore-*")
    assert rows(aside) == changed
    (media,) = used.home.glob("media-before-restore-*")
    assert (media / "audio" / "later.mp3").read_bytes() == b"added after the backup"


def test_a_backup_has_what_was_written_a_moment_ago(used):
    """The newest rows are still in the write-ahead log while the app runs."""
    from ziying import backup, db

    with closing(db.connect()) as c:
        c.execute("UPDATE guest SET notes = 'just now' WHERE id = 1")
        archive = backup.create_backup("manual")
    with zipfile.ZipFile(archive) as z:
        z.extract("ziying.db", used.home / "looked-at")
    assert rows(used.home / "looked-at" / "ziying.db") == rows(used.home / "ziying.db")


def test_a_restore_leaves_nothing_of_the_old_database_behind(used):
    """After a crash the last changes still stand in a file beside the database (-wal). SQLite would write them into the
    restored one."""
    from ziying import backup, db

    path = used.home / "ziying.db"
    before = rows(path)
    archive = backup.create_backup("manual")
    with closing(db.connect()) as c:
        c.execute("PRAGMA wal_autocheckpoint = 0")
        c.execute("UPDATE guest SET name = 'Changed'")
        c.execute("DELETE FROM review_log")
        left = (used.home / "ziying.db-wal").read_bytes()
    (used.home / "ziying.db-wal").write_bytes(left)  # closing the database tidied up; a crash does not
    assert left

    backup.restore_backup(archive)

    assert rows(path) == before
    assert len(list(used.home.glob("ziying.db-wal-before-restore-*"))) == 1


def everything(home):
    """The database's rows and every other file of the data folder."""
    return rows(home / "ziying.db"), {
        p.relative_to(home).as_posix(): p.read_bytes()
        for p in home.rglob("*")
        if p.is_file() and not p.name.startswith("ziying.db") and "backups" not in p.parts and p.name not in ("bad.zip", "bad.db")
    }


def with_database(good, bad, change):
    """The good backup with a changed database."""
    with zipfile.ZipFile(good) as z, zipfile.ZipFile(bad, "w") as out:
        for name in z.namelist():
            raw = z.read(name)
            if name == "ziying.db":
                raw = change(raw)
            out.writestr(name, raw)


def newer(raw):
    return raw[:60] + (999).to_bytes(4, "big") + raw[64:]  # its user_version


BAD = {
    "damaged": "bad.zip is damaged or cut off and cannot be read",  # a broken download: the list of files is whole, the database is not
    "cut off": "bad.zip is damaged or cut off and cannot be read",
    "not a zip": "bad.zip is not a backup of Ziying",
    "empty": "bad.zip is not a backup of Ziying",
    "not there": "There is no file",
    "no database": "there is no database in it",
    "unsafe path": "it would write outside the data folder",
    "a broken database": "The database in bad.zip is damaged",
    "another program's database": "its database holds something else",
    "a newer version": "bad.zip was made by a newer version of Ziying. Update the app, then restore it",
}


@pytest.mark.parametrize("what", BAD)
def test_a_file_that_is_no_good_backup_changes_nothing(used, what, tmp_path, capsys):
    from ziying import backup, cli

    good = backup.create_backup("manual")
    bad = used.home / "bad.zip"
    raw = bytearray(good.read_bytes())
    if what == "damaged":
        with zipfile.ZipFile(good) as z:
            info = z.getinfo("ziying.db")
        middle = info.header_offset + 200 + info.compress_size // 2
        raw[middle : middle + 40] = b"\0" * 40
        bad.write_bytes(bytes(raw))
    elif what == "cut off":
        bad.write_bytes(bytes(raw[: len(raw) * 2 // 3]))
    elif what in ("not a zip", "empty"):
        bad.write_bytes(b"" if what == "empty" else b"no zip at all")
    elif what == "a broken database":
        with_database(good, bad, lambda db: db[:5000] + b"\xff" * 9000 + db[14000:])
    elif what == "a newer version":
        with_database(good, bad, newer)
    elif what == "another program's database":
        with closing(sqlite3.connect(used.home / "bad.db")) as c:
            c.execute("CREATE TABLE something(id)")
        with_database(good, bad, lambda db: (used.home / "bad.db").read_bytes())
    elif what != "not there":
        with zipfile.ZipFile(bad, "w") as z:
            z.writestr("notes.txt" if what == "no database" else "ziying.db", b"x")
            if what == "unsafe path":
                z.writestr("../outside.txt", b"x")
    before = everything(used.home)
    with pytest.raises(SystemExit) as said:
        cli.main(["--data", str(used.home), "restore", str(bad)])
    assert BAD[what] in str(said.value) and str(said.value).endswith("Your data was not changed.")
    assert everything(used.home) == before
    assert not list(used.home.glob("*-before-restore-*")) and not list(used.home.glob("restoring-*"))
    assert used.get("/api/content/guests").status_code == 200  # and the app goes on with it


@pytest.mark.parametrize("when", ("seen before it starts", "while unpacking"))
def test_a_full_disk_changes_nothing(used, monkeypatch, when):
    import errno
    import shutil

    from ziying import backup

    archive = backup.create_backup("manual")
    before = everything(used.home)
    if when == "while unpacking":
        real, left = shutil.copyfileobj, [1]

        def copy(src, out, *a):
            if not left:
                out.write(src.read(100))
                raise OSError(errno.ENOSPC, "No space left on device")
            left.pop()
            real(src, out, *a)

        monkeypatch.setattr(backup.shutil, "copyfileobj", copy)
    else:
        monkeypatch.setattr(backup.shutil, "disk_usage", lambda p: type("Usage", (), {"free": 1000}))
    with pytest.raises(backup.RestoreError, match="not enough room on the disk.*Your data was not changed"):
        backup.restore_backup(archive)
    assert everything(used.home) == before and not list(used.home.glob("restoring-*"))


def test_a_backup_on_a_full_disk_leaves_no_half_backup(used, monkeypatch):
    import errno

    from ziying import backup, db

    def full(self, name, arc=None, **more):
        self.writestr("part", b"x" * 1000)
        raise OSError(errno.ENOSPC, "No space left on device")

    had = sorted(db.backups_dir().iterdir())
    monkeypatch.setattr(zipfile.ZipFile, "write", full)
    with pytest.raises(OSError):
        backup.create_backup("manual")
    assert sorted(db.backups_dir().iterdir()) == had


@pytest.mark.parametrize("moved", range(6))
@pytest.mark.parametrize("how", ("an error", "the computer went off"))
def test_a_restore_that_breaks_off_between_any_two_moves_is_undone(used, monkeypatch, capsys, moved, how):
    from pathlib import Path

    from ziying import backup, cli, db

    archive = backup.create_backup("manual")
    with closing(db.connect()) as c:
        c.execute("UPDATE guest SET name = 'Changed'")
        c.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    for left in ("ziying.db-wal", "ziying.db-shm"):
        (used.home / left).unlink(missing_ok=True)
    (used.home / "media" / "audio" / "later.mp3").write_bytes(b"added after the backup")
    before = everything(used.home)
    real, done, broken = Path.rename, [], []

    class Off(BaseException):
        pass

    def rename(self, to):
        if len(done) == moved and not broken:
            broken.append(1)
            raise Off() if how != "an error" else OSError("the disk was taken out")
        done.append(self)
        return real(self, to)

    monkeypatch.setattr(Path, "rename", rename)
    if how != "an error":  # nothing of the program runs any more: it can't tidy up either
        monkeypatch.setattr(backup, "undo_broken_restore", lambda: False)
        monkeypatch.setattr(backup.shutil, "rmtree", lambda *a, **k: None)
    broke = False
    try:
        backup.restore_backup(archive)
    except (OSError, Off):
        broke = True
    monkeypatch.undo()
    monkeypatch.setenv("ZIYING_HOME", str(used.home))
    if moved >= 4:  # four moves: the database and the media aside, then the new ones
        assert not broke
        return
    assert broke
    cli.prepare_database()  # the next start
    assert ("The last restore broke off" in capsys.readouterr().out) == (how != "an error")
    assert everything(used.home) == before
    assert not list(used.home.glob("*-before-restore-*")) and not list(used.home.glob("restoring-*")) and not (used.home / backup.MOVES).exists()


def test_only_automatic_backups_are_ever_deleted(client):
    from ziying import backup, db

    names = [f"ziying-auto-202612{d:02}-080000.zip" for d in range(1, 17)]
    others = ["ziying-manual-20261101-080000.zip", "ziying-pre-upgrade-20261101-080000.zip", "ziying-before-reset-progress-20261101-080000.zip"]
    for n in names + others:
        (db.backups_dir() / n).write_bytes(b"x")
    made = backup.create_backup("auto").name
    left = {p.name for p in db.backups_dir().glob("*.zip")}
    assert set(others) <= left and made in left
    assert sorted(n for n in left if "-auto-" in n) == sorted([*names, made])[-14:]


def test_a_full_export_restores_the_same_database(used, tmp_path, monkeypatch, capsys):
    from ziying import cli, importer

    data = used.get("/api/export").json()
    before = rows(used.home / "ziying.db")
    file = used.home / "export.json"
    file.write_text(json.dumps(data), encoding="utf-8")
    other = tmp_path / "another-computer"
    monkeypatch.setenv("ZIYING_HOME", str(other))
    cli.main(["import", str(file), "--full"])
    after = rows(other / "ziying.db")
    for t in importer.FULL_TABLES:
        assert after[t] == before[t], t
    assert set(before) - set(importer.FULL_TABLES) <= {"idempotency"}  # a table outside the export would be lost
    from ziying import db

    with closing(db.connect()) as c:
        again = importer.export_full(c)
    assert {k: v for k, v in again.items() if k != "exported_at"} == {k: v for k, v in data.items() if k != "exported_at"}


def test_a_full_restore_is_all_or_nothing(used, tmp_path, monkeypatch):
    from ziying import cli, db, importer

    data = used.get("/api/export").json()
    with closing(db.connect()) as c, pytest.raises(ValueError, match="empty database"):
        importer.restore_full(c, data)  # never over what is there
    data["table_review_log"][-1]["card_id"] = 999_999  # an answer to a card that is not in the file
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path / "another-computer"))
    cli.prepare_database()
    before = rows(db.db_path())
    with closing(db.connect()) as c, pytest.raises(ValueError, match="do not fit together"):
        importer.restore_full(c, data)
    assert rows(db.db_path()) == before


GOOD = {"guests": [{"initial": "l-", "name": "Linda"}], "objects": [{"glyph": "日", "meaning": "Sun"}]}
MISTAKES = {
    "a missing field": {**GOOD, "places": [{"final": "-a"}]},
    "an unknown guest": {**GOOD, "characters": [{**CONTENT["characters"][0], "keyword": "Changed", "guest": "x-"}]},
    "a wrong tone": {**GOOD, "characters": [{**CONTENT["characters"][0], "keyword": "Changed", "tone": 9}]},
    "a word without its meaning": {**GOOD, "words": [{"text": "甲丁", "pinyin": "jiǎdīng"}]},
}


@pytest.mark.parametrize("mistake", MISTAKES)
def test_an_import_with_one_mistake_changes_nothing_at_all(used, mistake):
    path = used.home / "ziying.db"
    before, files = rows(path), sorted((used.home / "media").rglob("*"))
    for dry_run in (True, False):
        rep = upload(used, MISTAKES[mistake], dry_run=dry_run)
        assert rep["errors"] and not rep["applied"], rep
        after = rows(path)
        assert {t: r for t, r in after.items() if t != "idempotency"} == {t: r for t, r in before.items() if t != "idempotency"}
    assert sorted((used.home / "media").rglob("*")) == files


def test_an_import_that_breaks_off_changes_nothing(used, monkeypatch):
    from ziying import db, importer

    before = rows(used.home / "ziying.db")
    monkeypatch.setattr(importer, "sync_cards", lambda conn: (_ for _ in ()).throw(RuntimeError("no space left")))
    with closing(db.connect()) as c, pytest.raises(RuntimeError):
        importer.import_content(c, {"format": "ziying-content/1", **GOOD}, dry_run=False)
    assert rows(used.home / "ziying.db") == before
