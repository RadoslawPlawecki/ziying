"""Command line: `ziying` (start the app) and maintenance commands."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sqlite3
import sys
import threading
import webbrowser
from contextlib import closing
from pathlib import Path


def _set_data(path: str | None) -> None:
    if path:
        os.environ["ZIYING_HOME"] = str(Path(path).expanduser().resolve())


def prepare_database(auto_backup: bool = False) -> None:
    """Create the data folder, back up, then create or upgrade the schema and sync the cards.
    A schema upgrade always gets a backup first, even with auto_backup off."""
    from . import backup, content, db

    if backup.undo_broken_restore():
        print("The last restore broke off. Your data from before it is back in place.")
    first_start = not db.db_path().exists()
    db.ensure_layout()
    if not first_start:
        with closing(db.connect()) as c:
            db.check_opens(c)
            migrate = db.needs_migration(c)
        if migrate or auto_backup:
            path = backup.create_backup("pre-upgrade" if migrate else "auto")
            print(f"Backup: {path}")
    with closing(db.connect()) as c:
        db.init_db(c)
        with db.Tx(c):
            content.sync_cards(c)


def _open():
    from . import db

    prepare_database()
    return db.connect()


def _ask(question: str) -> bool:
    if not sys.stdin or not sys.stdin.isatty():
        return False
    try:
        return input(question).strip().lower() in ("y", "yes")
    except EOFError:
        return False


def cmd_run(args) -> None:
    import uvicorn

    from . import content, db, pronounce
    from .api import create_app

    prepare_database(auto_backup=not args.no_backup)
    with closing(db.connect()) as c:
        db.tidy(c, content.utcnow())
    url = f"http://127.0.0.1:{args.port}/"
    print(f"Data folder: {db.data_dir()}")
    print(f"Ziying 字影 running at {url}  (Ctrl+C to stop)")
    if not args.no_browser:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    app = create_app()
    pronounce.FILL.start()  # in the background: the app does not wait for it
    uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="warning")


def cmd_backup(args) -> None:
    from . import backup

    _open().close()
    print(backup.create_backup("manual"))


def cmd_restore(args) -> None:
    from . import backup

    try:
        path = backup.restore_backup(Path(args.archive))
    except backup.RestoreError as e:
        sys.exit(str(e))
    print(f"Restored {args.archive} -> {path}. The previous data was kept next to it (*-before-restore-*).")


def cmd_import(args) -> None:
    from . import importer

    with closing(_open()) as c:
        raw = Path(args.file).read_bytes()
        try:
            data = importer.parse_upload(args.file, raw, args.entity)
            if data.get("format") == importer.FULL_FORMAT and args.full:
                print(json.dumps(importer.restore_full(c, data), indent=1))
                return
            report = importer.import_content(c, data, dry_run=not args.apply)
        except ValueError as e:  # the file is not one that can be imported
            sys.exit(str(e))
        print(json.dumps(report, indent=1, ensure_ascii=False))
        if report["errors"]:
            print(f"\n{len(report['errors'])} problem(s): nothing was written. Fix them and try again.")
        elif not args.apply:
            print("\nDry run only. Re-run with --apply to write these changes.")


def cmd_export(args) -> None:
    from . import importer

    with closing(_open()) as c:
        data = importer.export_full(c)
    Path(args.file).write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Exported to {args.file}")


def cmd_rebuild(args) -> None:
    from . import backup, reviews

    with closing(_open()) as c:
        print(backup.create_backup("pre-rebuild"))
        print(reviews.rebuild(c))


def cmd_reset_progress(args) -> None:
    from . import backup, reviews

    with closing(_open()) as c:
        if not args.yes and not _ask("Make every card new again and clear the review history? Content is kept. [y/N] "):
            print("Nothing was changed.")
            return
        print(f"Backup: {backup.create_backup('before-reset-progress')}")
        r = reviews.reset_progress(c)
    print(f"Progress reset: {r['cards']} cards are new again, {r['reviews']} reviews cleared.")


def _mb(n: int) -> str:
    return f"{n / 1048576:.1f} MiB"


def cmd_setup(args) -> None:
    from . import db, resources

    db.ensure_layout()
    print("Ziying setup downloads these resources once; afterwards everything works offline.\n")
    total = 0
    for r in resources.RESOURCES:
        approx = " (about)" if r.sha256 is None else ""
        print(f"  {r.title}\n    {_mb(r.size)}{approx} from {r.url}\n    Licence: {r.license}\n")
        total += r.size
    print(f"Total download: about {_mb(total)}. Into: {resources.root()}")
    if not resources.status()["ffmpeg"]:
        print("ffmpeg was not found: the recordings will stay MP3 files (about 32 MiB on disk).")
    if not args.yes and not _ask("Download now? [y/N] "):
        print("Nothing was downloaded.")
        return

    def progress(key: str, got: int, total_bytes: int) -> None:
        if total_bytes:
            print(f"\r  {key}: {got * 100 // total_bytes}%", end="", flush=True)

    resources.setup(log=lambda m: print(f"\n{m}" if not m.startswith("Downloading") else m), progress=progress)
    print("\nDone. Resources installed; the app now works offline with audio, stroke data and the dictionary.")


def find_database(folder: Path) -> Path:
    """The database of a data folder: ziying.db, or the only *.db file in it, or the file itself."""
    if folder.is_file():
        return folder
    if (folder / "ziying.db").is_file():
        return folder / "ziying.db"
    dbs = sorted(p for p in folder.glob("*.db") if p.is_file())
    if len(dbs) == 1:
        return dbs[0]
    if not dbs:
        raise SystemExit(f"No database (*.db) found in {folder}")
    raise SystemExit(f"Several databases in {folder}: {', '.join(p.name for p in dbs)}. Pass the file itself.")


def cmd_migrate(args) -> None:
    """Copy an earlier version's data folder (database + media) here and upgrade it. The source is never changed."""
    from . import backup, db

    src = Path(args.source).expanduser().resolve()
    if not src.exists():
        raise SystemExit(f"{src} does not exist")
    src_db = find_database(src)
    src_folder = src_db.parent
    with closing(sqlite3.connect(f"file:{src_db.as_posix()}?mode=ro", uri=True)) as c:
        db.check_opens(c)  # before anything here is touched
    db.ensure_layout()
    if db.db_path().exists():
        with closing(db.connect()) as c:
            has_content = db.has_content_tables(c) and any(
                c.execute(f"SELECT 1 FROM {t} LIMIT 1").fetchone() for t in db.tables(c) if t in ("character", "review_log", "card")
            )
        if has_content and not args.replace:
            raise SystemExit(f"{db.data_dir()} already has content. Re-run with --replace to back it up and replace it.")
        if has_content or db.db_path().exists():
            print(f"Backup of the current data: {backup.create_backup('before-migrate')}")
    for name in ("ziying.db", "ziying.db-wal", "ziying.db-shm"):
        (db.data_dir() / name).unlink(missing_ok=True)
    source = sqlite3.connect(f"file:{src_db.as_posix()}?mode=ro", uri=True)
    target = sqlite3.connect(db.db_path())
    try:
        source.backup(target)  # consistent copy, including a pending WAL
    finally:
        source.close()
        target.close()
    copied = 0
    if (src_folder / "media").is_dir():
        for f in (src_folder / "media").rglob("*"):
            if f.is_file():
                out = db.media_dir() / f.relative_to(src_folder / "media")
                out.parent.mkdir(parents=True, exist_ok=True)
                if not out.exists():
                    shutil.copy2(f, out)
                    copied += 1
    print(f"Copied {src_db} and {copied} media files (the source folder was not changed).")
    prepare_database()
    from . import content

    with closing(db.connect()) as c:
        att = content.needs_attention(c)
    print(f"Upgraded to the current schema. Needs attention: {att['total']} item(s); complete them in the app.")


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="ziying", description="Ziying 字影: the reflection of every character in your memory palace")
    p.add_argument("--data", help="data folder (default: ~/Ziying, or $ZIYING_HOME)")
    sub = p.add_subparsers(dest="cmd")

    r = sub.add_parser("run", help="start the app (default)")
    r.add_argument("--port", type=int, default=8714)
    r.add_argument("--no-browser", action="store_true")
    r.add_argument("--no-backup", action="store_true", help="skip the automatic startup backup")

    sub.add_parser("backup", help="create a backup zip now")
    rs = sub.add_parser("restore", help="restore a backup zip (stop the app first)")
    rs.add_argument("archive")
    im = sub.add_parser("import", help="import content from .json or .csv (dry run unless --apply)")
    im.add_argument("file")
    im.add_argument("--entity", choices=["guests", "places", "spots", "objects", "characters"], help="for CSV files")
    im.add_argument("--apply", action="store_true")
    im.add_argument("--full", action="store_true", help="restore a full export into an empty database")
    ex = sub.add_parser("export", help="export everything to one JSON file")
    ex.add_argument("file")
    sub.add_parser("rebuild", help="replay the review log through the current scheduler settings")
    st = sub.add_parser("setup", help="download the recordings, dictionary and stroke data (asks first)")
    st.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    rp = sub.add_parser("reset-progress", help="make every card new again and clear the review history (keeps content)")
    rp.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    mg = sub.add_parser("migrate", help="copy an earlier version's data folder here and upgrade it")
    mg.add_argument("--from", dest="source", required=True, help="the old data folder (or its .db file)")
    mg.add_argument("--replace", action="store_true", help="replace content already here (after a backup)")

    for stream in (sys.stdout, sys.stderr):  # Chinese text in reports on Windows consoles
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    argv = sys.argv[1:] if argv is None else argv
    # allow `ziying --port 9000` without the explicit `run`
    if not argv or argv[0].startswith("-") and argv[0] not in ("-h", "--help", "--data"):
        argv = ["run", *argv]
    if argv[:1] == ["--data"] and len(argv) >= 2 and (len(argv) == 2 or argv[2].startswith("-")):
        argv = [argv[0], argv[1], "run", *argv[2:]]
    args = p.parse_args(argv)
    _set_data(args.data)
    if args.cmd is None:
        args = p.parse_args([*argv, "run"])
        _set_data(args.data)
    from . import db

    commands = {
        "run": cmd_run,
        "backup": cmd_backup,
        "restore": cmd_restore,
        "import": cmd_import,
        "export": cmd_export,
        "rebuild": cmd_rebuild,
        "setup": cmd_setup,
        "migrate": cmd_migrate,
        "reset-progress": cmd_reset_progress,
    }
    try:
        commands[args.cmd](args)
    except db.CannotOpen as e:
        sys.exit(str(e))


if __name__ == "__main__":
    main()
