"""Backups: a zip of a consistent copy of ziying.db plus the media folder."""

from __future__ import annotations

import errno
import json
import shutil
import sqlite3
import tempfile
import zipfile
import zlib
from contextlib import closing
from datetime import datetime
from pathlib import Path

from . import db, paths

KEEP = {"auto": 14, "before-import": 14}  # how many of the newest; every other kind stays until the user deletes it


def create_backup(prefix: str = "manual") -> Path:
    db.ensure_layout()
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target = db.backups_dir() / f"ziying-{prefix}-{stamp}.zip"
    with tempfile.TemporaryDirectory() as tmp:
        copy = Path(tmp) / "ziying.db"
        # written anew from what is there, so nothing deleted comes along; consistent even while the app runs
        with closing(sqlite3.connect(db.db_path())) as src:
            src.execute("VACUUM INTO ?", (str(copy),))
        with closing(sqlite3.connect(copy, isolation_level=None)) as dst:
            if "idempotency" in db.tables(dst):  # kept answers may hold an item that is gone
                dst.execute("DELETE FROM idempotency")
                dst.execute("VACUUM")
        part = target.with_suffix(".part")  # a backup that breaks off (a full disk) never looks like a whole one
        try:
            with zipfile.ZipFile(part, "w", zipfile.ZIP_DEFLATED) as z:
                z.write(copy, "ziying.db")
                media = db.media_dir()
                for f in sorted(media.rglob("*")):
                    if f.is_file():
                        z.write(f, Path("media") / f.relative_to(media))
            part.replace(target)
        finally:
            part.unlink(missing_ok=True)
    if prefix in KEEP:
        for old in sorted(db.backups_dir().glob(f"ziying-{prefix}-*.zip"))[: -KEEP[prefix]]:
            old.unlink(missing_ok=True)
    return target


def list_backups() -> list[dict]:
    out = []
    # every zip in the folder
    for f in sorted(db.backups_dir().glob("*.zip"), key=lambda p: p.stat().st_mtime, reverse=True):
        st = f.stat()
        out.append({"name": f.name, "size": st.st_size, "modified": datetime.fromtimestamp(st.st_mtime).isoformat()})
    return out


MOVES = "restore-in-progress.json"  # in the data folder while a restore swaps the files: what is moved where
UNCHANGED = "Your data was not changed."


class RestoreError(ValueError):
    """Why a backup was not restored, for the user. What was there is in its place, as it was."""


def restore_backup(archive: Path) -> Path:
    """Replace ziying.db and media/ with the archive's. Run only while the app is stopped.

    Everything is unpacked beside the current data and checked first. Only then the current database and media are moved aside
    (…-before-restore-<stamp>, so a restore can itself be undone by hand) and the new ones into their place. Whatever goes wrong,
    the current data is back in its place: at once, or at the next start after the computer went off (`undo_broken_restore()`).
    """
    archive, root = Path(archive), db.data_dir()
    undo_broken_restore()
    db.ensure_layout()
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    new = root / f"restoring-{stamp}"
    try:
        _unpack(archive, new)
        _check_database(archive, new / "ziying.db")
        moves = [(root / n, root / f"{n}-before-restore-{stamp}") for n in ("ziying.db", "ziying.db-wal", "ziying.db-shm", "media")]
        moves = [m for m in moves if m[0].exists()] + [(new / n, root / n) for n in ("ziying.db", "media")]
        (root / MOVES).write_text(json.dumps([[a.relative_to(root).as_posix(), b.relative_to(root).as_posix()] for a, b in moves]), encoding="utf-8")
        for a, b in moves:
            a.rename(b)
        (root / MOVES).unlink()  # from here on the restored data counts
    except BaseException as e:
        undo_broken_restore()
        if isinstance(e, PermissionError):
            raise RestoreError(f"The data is in use: stop the app, then restore again. {UNCHANGED}") from e
        if isinstance(e, OSError) and e.errno in (errno.ENOSPC, errno.EDQUOT):
            raise RestoreError(f"There is not enough room on the disk to unpack {archive.name}. {UNCHANGED}") from e
        raise
    finally:
        shutil.rmtree(new, ignore_errors=True)
    db.ensure_layout()
    return db.db_path()


def undo_broken_restore() -> bool:
    """After a restore that broke off while it moved files: everything back to where it was. True when there was one."""
    root = db.data_dir()
    if not (root / MOVES).is_file():
        return False
    try:
        moves = json.loads((root / MOVES).read_text(encoding="utf-8"))
    except ValueError:
        moves = []  # it broke off while writing the list: nothing was moved yet
    for a, b in reversed(moves):
        if (root / b).exists() and not (root / a).exists():
            (root / a).parent.mkdir(parents=True, exist_ok=True)
            (root / b).rename(root / a)
    (root / MOVES).unlink()
    for left in root.glob("restoring-*"):
        shutil.rmtree(left, ignore_errors=True)
    return True


def _stays_inside(name: str) -> bool:
    try:
        return bool(paths.relative(name))
    except paths.BadPath:
        return False


def _unpack(archive: Path, new: Path) -> None:
    """The archive's database (as ziying.db) and media/ in the folder `new`, or a RestoreError."""
    if not archive.is_file():
        raise RestoreError(f"There is no file {archive}. {UNCHANGED}")
    no_backup = f"{archive.name} is not a backup of Ziying"
    try:
        with zipfile.ZipFile(archive) as z:
            files = [i for i in z.infolist() if not i.is_dir()]
            dbs = [i.filename for i in files if i.filename.endswith(".db") and "/" not in i.filename]
            db_name = "ziying.db" if "ziying.db" in dbs else (dbs[0] if len(dbs) == 1 else None)
            if db_name is None:
                raise RestoreError(f"{no_backup}: there is no database in it. {UNCHANGED}")
            if not all(_stays_inside(i.orig_filename) for i in files):
                raise RestoreError(f"{no_backup}: it would write outside the data folder. {UNCHANGED}")
            files = [i for i in files if i.filename == db_name or i.filename.startswith("media/")]
            if sum(i.file_size for i in files) > shutil.disk_usage(db.data_dir()).free:
                raise OSError(errno.ENOSPC, "not enough room")
            (new / "media").mkdir(parents=True)
            for i in files:
                dest = new / ("ziying.db" if i.filename == db_name else i.filename)
                dest.parent.mkdir(parents=True, exist_ok=True)
                with z.open(i) as src, open(dest, "wb") as out:
                    shutil.copyfileobj(src, out)  # checks each file's sum at its end
    except (zipfile.BadZipFile, zlib.error, EOFError, NotImplementedError) as e:
        with open(archive, "rb") as f:
            cut = f.read(2) == b"PK"
        raise RestoreError(f"{archive.name} is damaged or cut off and cannot be read. {UNCHANGED}" if cut else f"{no_backup}. {UNCHANGED}") from e


def _check_database(archive: Path, path: Path) -> None:
    try:
        with closing(sqlite3.connect(path)) as c:
            whole = c.execute("PRAGMA quick_check").fetchone()[0] == "ok"
            ours, version = db.has_content_tables(c), db.schema_version(c)
    except sqlite3.DatabaseError:
        whole = ours = False
        version = 0
    if not whole:
        raise RestoreError(f"The database in {archive.name} is damaged. {UNCHANGED}")
    if not ours:
        raise RestoreError(f"{archive.name} is not a backup of Ziying: its database holds something else. {UNCHANGED}")
    if version > db.SCHEMA_VERSION:
        raise RestoreError(f"{archive.name} was made by a newer version of Ziying. Update the app, then restore it. {UNCHANGED}")
    if version < db.OLDEST_SCHEMA_VERSION:
        raise RestoreError(f"{archive.name} is from a very old version of Ziying and can't be opened. {UNCHANGED}")
