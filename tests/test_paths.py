"""Every path from outside goes through paths.relative() before the disk is asked anything: where files are served, where a path is stored,
and in a backup. The refused ones are the same everywhere, on Windows and on Linux."""

import io
import json
import os
import sqlite3
import sys
import zipfile
from contextlib import closing
from pathlib import Path
from urllib.parse import quote

import pytest
from conftest import CONTENT, ask, post, rows, upload

from ziying import db, paths

NETWORK = ["\\\\server\\share\\x", "//server/share/x", "\\\\server\\share"]
REFUSED = [
    *NETWORK,
    "C:\\x",
    "C:x",
    "C:/x",
    "../x",
    "audio/../../x",
    "..",
    ".",
    "a/./b",
    "",
    "/x",
    "\\x",
    "a\\b",
    "a//b",
    "a/",
    "x:stream",
    "NUL",
    "nul",
    "audio/NUL",
    "NUL.txt",
    "NUL .txt",
    "con",
    "AUX.mp3",
    "COM1",
    "lpt9.gif",
    "COM\u00b9",
    "CONIN$",
    "a.",
    "a ",
    "a./b",
    "... ",
    "a\0b",
    "a\nb",
    "a\x7fb",
    "a\x85b",
    "a\ud800b",
    "a" * 256,
    "字" * 86,
    "a/" * 600 + "b",
]
FINE = ["audio/x.mp3", "x", "字影/坐.json", ".hidden", "a b/c-d_e.gif", "console.log", "nullable", "com10.txt", "a..b", "a" * 255, "syllables/lü4.webm"]


@pytest.fixture()
def no_disk(monkeypatch):
    """Resolving a path that should have been refused fails the test, whatever comes of it."""
    asked = []
    real, resolve = os.path.realpath, Path.resolve

    def looked_at(path) -> None:
        text = os.fspath(path)
        text = text.decode() if isinstance(text, bytes) else text
        if (
            any(x in text.replace("/", "\\").lower() for x in ("server\\share", "..\\x", "\\nul", "c:x"))
            or text in ("C:\\x", "C:/x")
            or text.endswith("x:stream")
        ):
            asked.append(text)
            raise AssertionError(f"the disk was asked about {text!r}")

    def realpath(path, *a, **k):
        looked_at(path)
        return real(path, *a, **k)

    def resolved(self, *a, **k):
        looked_at(self)
        return resolve(self, *a, **k)

    monkeypatch.setattr(os.path, "realpath", realpath)
    monkeypatch.setattr(Path, "resolve", resolved)
    yield asked
    assert asked == []


@pytest.mark.parametrize("path", REFUSED)
def test_a_path_that_leads_elsewhere_is_refused(path, no_disk, tmp_path):
    with pytest.raises(paths.BadPath):
        paths.relative(path)
    assert paths.inside(tmp_path, path) is None


@pytest.mark.parametrize("path", FINE)
def test_an_ordinary_path_passes_as_it_is(path):
    assert paths.relative(path) == path


def test_the_second_check_stays(tmp_path):
    """A link in the folder leads out of it: the text is fine, the file is not inside."""
    (tmp_path / "media").mkdir()
    (tmp_path / "outside").mkdir()
    (tmp_path / "outside" / "secret.mp3").write_bytes(b"x")
    (tmp_path / "media" / "own.mp3").write_bytes(b"x")
    assert paths.inside(tmp_path / "media", "own.mp3") and paths.inside(tmp_path / "media", "gone.mp3") is None
    if sys.platform == "win32":  # a junction needs no more rights, a symbolic link does
        import _winapi

        _winapi.CreateJunction(str(tmp_path / "outside"), str(tmp_path / "media" / "link"))
    else:
        (tmp_path / "media" / "link").symlink_to(tmp_path / "outside", target_is_directory=True)
    assert (tmp_path / "media" / "link" / "secret.mp3").is_file()
    assert paths.inside(tmp_path / "media", "link/secret.mp3") is None


ASKED = ["\\\\server\\share\\x", "//server/share/x", "%5c%5cserver%5cshare", "C:\\x", "C:x", "../x", "NUL"]


@pytest.mark.parametrize("where", ["/media/", "/resources/", "/resources/audio/", "/api/backups/", "/", "/assets/"])
@pytest.mark.parametrize("path", ASKED)
def test_no_address_makes_the_app_look_at_such_a_path(client, where, path, no_disk):
    """Exactly as it stands and with every sign encoded: a browser would tidy it up, another program does not."""
    for sent in {path, path if "%" in path else quote(path, safe="")}:
        assert ask(client, "GET", where + sent, {"Host": "127.0.0.1"})[0] == 404, sent


def test_the_files_of_the_app_are_still_there(client):
    (client.home / "media" / "audio" / "x.mp3").write_bytes(b"ID3")
    assert client.get("/media/audio/x.mp3").content == b"ID3"
    page = client.get("/").text
    asset = page.split('src="/assets/', 1)[1].split('"', 1)[0]
    assert client.get(f"/assets/{asset}").status_code == 200 and client.get("/assets/no.js").status_code == 404
    assert client.get("/libraries.json").status_code == 200
    assert client.get("/some/page").text == page  # an address of the app itself
    name = post(client, "/api/backups", {})["name"]
    assert client.get(f"/api/backups/{name}").content[:2] == b"PK"


def test_only_backups_come_out_of_the_backups_folder(client):
    """And nothing beside it: the database is one folder up."""
    for name in ("..%2Fziying.db", "..%5Cziying.db", "%2e%2e%2fziying.db"):
        assert client.get(f"/api/backups/{name}").status_code == 404


def test_only_the_interface_comes_out_of_its_folder(client):
    for path in ("..%2Fapi.py", "..%5Capi.py", "assets%2F..%2F..%2Fapi.py", "..%2F..%2Fziying%2Fapi.py"):
        r = client.get(f"/{path}")
        assert r.status_code == 404 and "create_app" not in r.text, path


def test_resources_gives_recordings_and_strokes_only(client):
    res = client.home / "resources"
    for file in ("audio/tu3.mp3", "strokes/坐.json", "manifest.json", "cedict.db", "licenses/x.txt", "audio.part/x.mp3"):
        (res / file).parent.mkdir(parents=True, exist_ok=True)
        (res / file).write_bytes(b"{}")
    assert client.get("/resources/audio/tu3.mp3").status_code == client.get("/resources/strokes/坐.json").status_code == 200
    for file in ("manifest.json", "cedict.db", "licenses/x.txt", "audio.part/x.mp3", "audio%2F..%2Fmanifest.json", "audio"):
        assert client.get(f"/resources/{file}").status_code == 404, file


# ------------------------------------------------------------------ where a path is stored
STORED = ["\\\\server\\share\\x.gif", "//server/share/x.gif", "C:\\x.gif", "../x.gif", "audio\\x.gif", "NUL"]


@pytest.mark.parametrize("path", STORED)
def test_no_import_stores_such_a_path(client, path, no_disk):
    assert upload(client, CONTENT, dry_run=False)["applied"]
    before = rows(client.home / "ziying.db")
    for entity, item, field in (
        ("characters", {"hanzi": "甲", "sketch_path": path}, "sketch_path"),
        ("characters", {"hanzi": "甲", "stroke_gif_path": path}, "stroke_gif_path"),
        ("characters", {"hanzi": "甲", "audio": [{"path": path}]}, "audio"),
        ("characters", {"hanzi": "甲", "audio": path}, "audio"),
        ("guests", {"initial": "f-", "image_path": path}, "image_path"),
        ("objects", {"glyph": "口", "stroke_gif_path": path}, "stroke_gif_path"),
        ("objects", {"glyph": "口", "image_path": path}, "image_path"),
    ):
        report = upload(client, {entity: [item]}, dry_run=False)
        assert not report["applied"] and field in report["errors"][0] and "media folder" in report["errors"][0], (entity, field)
    assert rows(client.home / "ziying.db") == before


@pytest.mark.parametrize("path", STORED)
def test_no_save_stores_such_a_path(loaded, path, no_disk):
    ids = {e: loaded.get(f"/api/content/{e}").json()[0]["id"] for e in ("characters", "guests", "objects")}
    before = rows(loaded.home / "ziying.db")
    for entity, field in (
        ("characters", "sketch_path"),
        ("characters", "stroke_gif_path"),
        ("guests", "image_path"),
        ("objects", "image_path"),
        ("objects", "stroke_gif_path"),
    ):
        r = loaded.put(f"/api/content/{entity}/{ids[entity]}", json={field: path})
        assert r.status_code == 400 and r.json()["field"] == field and "media folder" in r.json()["detail"], (entity, field)
    char_id, object_id = post(loaded, "/api/content/objects", {"glyph": "甲", "meaning": "Shell"}), None
    object_id, char_id = char_id["id"], char_id["character_id"]
    was = post(loaded, f"/api/content/objects/{object_id}/unlink", {})
    r = loaded.post(f"/api/content/objects/{object_id}/relink", json={"character_id": char_id, "stroke_gif_path": path})
    assert r.status_code == 400 and "media folder" in r.json()["detail"] and was["character_id"] == char_id
    after = rows(loaded.home / "ziying.db")
    assert all(after[t] == before[t] for t in ("character", "guest", "audio"))


@pytest.mark.parametrize("path", STORED)
def test_no_full_restore_stores_such_a_path(loaded, path, tmp_path, monkeypatch, no_disk):
    from ziying import importer

    data = loaded.get("/api/export").json()
    for table, field in (
        ("character", "sketch_path"),
        ("character", "stroke_gif_path"),
        ("guest", "image_path"),
        ("object", "image_path"),
        ("object", "stroke_gif_path"),
        ("audio", "path"),
    ):
        bad = json.loads(json.dumps(data))
        if table == "audio":
            bad["table_audio"] = [{"id": 1, "character_id": 1, "path": path, "label": None, "source": "user"}]
        else:
            bad[f"table_{table}"][0][field] = path
        with closing(db.connect(tmp_path / f"{table}-{field}.db")) as c:
            db.init_db(c)
            with pytest.raises(ValueError, match="media folder"):
                importer.restore_full(c, bad)
            assert c.execute("SELECT COUNT(*) FROM guest").fetchone()[0] == 0


@pytest.mark.parametrize("name", ["media/..\\x", "media\\x", "media/NUL", "media/a:b", "/media/x", "media/../../x", "media//x", "//server/share/x"])
def test_a_backup_with_such_a_file_changes_nothing(loaded, name):
    from ziying import backup

    good = backup.create_backup("manual")
    bad = loaded.home / "bad.zip"
    with zipfile.ZipFile(good) as z, zipfile.ZipFile(bad, "w") as out:
        for n in z.namelist():
            out.writestr(n, z.read(n))
        info = zipfile.ZipInfo("x")
        info.filename = name  # as it stands in the file: ZipInfo would tidy it up on Windows
        out.writestr(info, b"x")
    before = rows(loaded.home / "ziying.db")
    with pytest.raises(backup.RestoreError, match="outside the data folder"):
        backup.restore_backup(bad)
    assert rows(loaded.home / "ziying.db") == before and not list(loaded.home.glob("restoring-*"))


# ------------------------------------------------------------------ uploads
WAV, WEBP = b"RIFF\x24\0\0\0WAVEfmt ", b"RIFF\x24\0\0\0WEBPVP8 "
SOUNDS = {
    "mp3": b"ID3\x04\0\0",
    "wav": WAV,
    "ogg": b"OggS\0\x02",
    "oga": b"OggS\0\x02",
    "opus": b"OggS\0\x02",
    "m4a": b"\0\0\0\x20ftypM4A ",
    "aac": b"\xff\xf1\x50\x80",
    "flac": b"fLaC\0\0",
    "webm": b"\x1aE\xdf\xa3\x01",
}
PICTURES = {"png": b"\x89PNG\r\n\x1a\n", "jpg": b"\xff\xd8\xff\xe0", "jpeg": b"\xff\xd8\xff\xe1", "gif": b"GIF89a\x01", "webp": WEBP}
PAGE = b"<!doctype html><script>1</script>"


def send(client, kind: str, name: str, raw: bytes, **owner):
    return client.post("/api/media", files={"file": (name, io.BytesIO(raw))}, data={"kind": kind, **(owner or {"character_id": "1"})})


def files(client) -> list[Path]:
    return [p for p in (client.home / "media").rglob("*") if p.is_file()]


@pytest.mark.parametrize(
    "kind, ext, raw", [*(("audio", e, r) for e, r in SOUNDS.items()), *(("sketch", e, r) for e, r in PICTURES.items()), ("stroke", "gif", b"GIF87a")]
)
def test_recordings_and_pictures_can_be_uploaded(loaded, kind, ext, raw):
    for name in (f"mine.{ext}", f"MINE.{ext.upper()}"):
        assert send(loaded, kind, name, raw).status_code == 200
    (one, two) = files(loaded)
    assert one.suffix == two.suffix == f".{ext}"  # the file is found by it later
    r = loaded.get(f"/media/{one.relative_to(loaded.home / 'media').as_posix()}")
    assert r.content == raw and r.headers["content-type"].split("/")[0] == ("audio" if kind == "audio" else "image")
    assert "content-disposition" not in r.headers


@pytest.mark.parametrize(
    "kind, name, raw",
    [
        ("audio", "x.html", PAGE),
        ("audio", "x.mp3", PAGE),
        ("audio", "x.html", SOUNDS["mp3"]),
        ("audio", "x", SOUNDS["mp3"]),
        ("audio", "x.mp3.html", SOUNDS["mp3"]),
        ("audio", "x.mp3", b""),
        ("audio", "x.wav", WEBP),
        ("audio", "x.png", PICTURES["png"]),
        ("audio", "x.aac", b"\xff\xfb\x90\x00"),
        ("audio", "x.mp3", b"\xff\xf1\x50\x80"),
        ("sketch", "x.svg", b"<svg xmlns='http://www.w3.org/2000/svg'/>"),
        ("sketch", "x.png", b"<svg xmlns='http://www.w3.org/2000/svg'/>"),
        ("sketch", "x.webp", WAV),
        ("sketch", "x.pdf", b"%PDF-1.7"),
        ("sketch", "x.mp3", SOUNDS["mp3"]),
        ("stroke", "x.gif", PAGE),
        ("stroke", "x.png", PICTURES["png"]),
        ("stroke", "x.html", PICTURES["gif"]),
    ],
)
def test_anything_else_gets_400_and_nothing_is_written(loaded, kind, name, raw):
    before = rows(loaded.home / "ziying.db")
    r = send(loaded, kind, name, raw)
    assert r.status_code == 400 and r.json()["detail"]
    assert files(loaded) == [] and rows(loaded.home / "ziying.db") == before


def test_the_name_of_an_uploaded_file_is_cleaned(loaded):
    folder = loaded.home / "media" / "audio"
    for given in ("../../out.mp3", "..\\..\\out.mp3", "C:\\x\\out.mp3", "a/b/out.mp3", "o;u\"t' & 字.mp3", "x" * 300 + ".mp3", "NUL.mp3"):
        r = send(loaded, "audio", given, SOUNDS["mp3"])
        assert r.status_code == 200, given
        (clip,) = r.json()["audio"]
        assert paths.relative(clip["path"]) and len(clip["path"]) < 110
        assert (loaded.home / "media" / clip["path"]).parent == folder
        assert set(Path(clip["path"]).name) <= set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-"), given
    assert all(p.parent == folder for p in files(loaded)) and not list(loaded.home.glob("*.mp3"))


@pytest.mark.parametrize("where", ["media", "resources/audio"])
@pytest.mark.parametrize("name", ["page.html", "drawing.svg", "x.js", "x.xml", "x", "x.mp3.htm"])
def test_a_file_of_another_kind_is_only_ever_downloaded(client, where, name):
    """One that lies there already, from an earlier version or put there by hand."""
    (client.home / where).mkdir(parents=True, exist_ok=True)
    (client.home / where / name).write_bytes(PAGE)
    r = client.get(f"/{where}/{name}")
    assert r.content == PAGE and r.headers["content-type"] == "application/octet-stream"
    assert r.headers["content-disposition"].startswith("attachment")


def test_the_strokes_are_still_read_as_data(client):
    (client.home / "resources" / "strokes").mkdir(parents=True)
    (client.home / "resources" / "strokes" / "坐.json").write_text("{}", encoding="utf-8")
    assert client.get("/resources/strokes/坐.json").headers["content-type"] == "application/json"


def test_the_database_keeps_the_paths_it_has(loaded):
    """A path of another kind stored by an earlier version: the character can still be saved, and the file is not served."""
    with closing(sqlite3.connect(loaded.home / "ziying.db")) as c:
        c.execute("UPDATE character SET sketch_path = 'sketches\\old.png' WHERE id = 1")
        c.commit()
    assert loaded.put("/api/content/characters/1", json={"keyword": "Changed"}).json()["sketch_path"] == "sketches\\old.png"
    assert loaded.get("/media/sketches%5Cold.png").status_code == 404
