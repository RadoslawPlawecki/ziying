"""Backups: a zip of a consistent copy of ziying.db plus the media folder."""

from __future__ import annotations

import shutil
import sqlite3
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

from . import db


def create_backup(prefix: str = "manual", keep_auto: int = 14) -> Path:
    db.ensure_layout()
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target = db.backups_dir() / f"ziying-{prefix}-{stamp}.zip"
    with tempfile.TemporaryDirectory() as tmp:
        copy = Path(tmp) / "ziying.db"
        src = sqlite3.connect(db.db_path())
        dst = sqlite3.connect(copy)
        with dst:
            src.backup(dst)  # online backup API: consistent even while the app runs
        src.close()
        dst.close()
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
            z.write(copy, "ziying.db")
            media = db.media_dir()
            for f in sorted(media.rglob("*")):
                if f.is_file():
                    z.write(f, Path("media") / f.relative_to(media))
    if prefix == "auto":
        autos = sorted(db.backups_dir().glob("ziying-auto-*.zip"))
        for old in autos[:-keep_auto]:
            old.unlink(missing_ok=True)
    return target


def list_backups() -> list[dict]:
    out = []
    # every zip in the folder
    for f in sorted(db.backups_dir().glob("*.zip"), key=lambda p: p.stat().st_mtime, reverse=True):
        st = f.stat()
        out.append({"name": f.name, "size": st.st_size, "modified": datetime.fromtimestamp(st.st_mtime).isoformat()})
    return out


def restore_backup(archive: Path) -> Path:
    """Replace ziying.db and media/ with the archive's. Run only while the app is stopped.

    The current database and media are moved aside first (…-before-restore-<stamp>),
    so a restore can itself be undone by hand.
    """
    archive = Path(archive)
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        dbs = [n for n in names if n.endswith(".db") and "/" not in n]
        db_name = "ziying.db" if "ziying.db" in dbs else (dbs[0] if len(dbs) == 1 else None)
        if db_name is None:
            raise ValueError(f"{archive.name} is not a Ziying backup (no single database inside)")
        for n in names:
            if n.startswith("/") or ".." in Path(n).parts:
                raise ValueError(f"Unsafe path in archive: {n}")
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        root = db.data_dir()
        for name in ("ziying.db", "ziying.db-wal", "ziying.db-shm"):
            p = root / name
            if p.exists():
                p.rename(root / f"{name}-before-restore-{stamp}")
        if db.media_dir().exists():
            db.media_dir().rename(root / f"media-before-restore-{stamp}")
        db.ensure_layout()
        for n in names:
            if n.endswith("/") or (n != db_name and n in dbs):
                continue
            dest = db.db_path() if n == db_name else root / n
            dest.parent.mkdir(parents=True, exist_ok=True)
            with z.open(n) as src, open(dest, "wb") as out:
                shutil.copyfileobj(src, out)
    return db.db_path()
