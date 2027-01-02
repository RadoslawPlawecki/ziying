"""What reaches the app at all (request_layer.py): only this computer's own page may write, other sites can't read, a body has a limit,
and every answer carries the same headers. Tried on the whole app, as a browser would send it."""

import base64
import hashlib
import io
import json
import re
from contextlib import closing

import pytest
from conftest import BASE_URL, CONTENT, ask, rows, upload
from fastapi.testclient import TestClient

from ziying import db

OWN = "http://127.0.0.1"
SITES = ("cross-site", "same-site")
EVERYWHERE = ("/", "/api/about", "/media/audio/x.mp3", "/resources/audio/x.mp3", "/assets/x.js", "/libraries.json")
HEADERS = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "same-origin",
}


# ------------------------------------------------------------------ the host
@pytest.mark.parametrize("host", ["127.0.0.1", "127.0.0.1:8714", "localhost", "localhost:5173"])
def test_the_app_answers_under_its_own_address(client, host):
    assert ask(client, "GET", "/api/about", {"Host": host})[0] == 200


@pytest.mark.parametrize(
    "host",
    [
        "example.com",
        "example.com:8714",
        "127.0.0.1.example.com",
        "localhost.example.com",
        "127.0.0.1:x",
        "127.0.0.1:",
        "127.0.0.1:80:80",
        "",
        "0.0.0.0",
        "[::1]",
    ]
    + ["127.0.0.2", "LOCALHOST", "127.0.0.1 ", "me@127.0.0.1", "127.0.0.1:８７１４".encode().decode("latin-1")],
)
def test_any_other_name_gets_400_on_every_path(client, host):
    for path in EVERYWHERE:
        status, _, body = ask(client, "GET", path, {"Host": host})
        assert status == 400 and "127.0.0.1" in json.loads(body)["detail"], path


def test_a_missing_or_repeated_host_gets_400(client):
    for headers in ([], [("Host", "127.0.0.1"), ("Host", "127.0.0.1")], [("Host", "127.0.0.1"), ("Host", "example.com")]):
        assert ask(client, "GET", "/", headers)[0] == 400


# ------------------------------------------------------------------ writes
WRITE = ("POST", "/api/content/objects", b'{"glyph": "\\u51ab", "meaning": "Ice"}')


@pytest.mark.parametrize(
    "more",
    [
        {"Origin": "http://example.com"},
        {"Origin": "null"},
        {"Origin": ""},
        {"Origin": "https://127.0.0.1:8714"},
        {"Origin": "http://127.0.0.1"},
        {"Origin": "http://127.0.0.1:5173"},
        {"Origin": "http://localhost:8714"},
        {"Origin": "http://127.0.0.1:8714", "Sec-Fetch-Site": "cross-site"},
        {"Sec-Fetch-Site": "cross-site"},
        {"Sec-Fetch-Site": "same-site"},
        {"Sec-Fetch-Site": "none"},
    ],
)
def test_a_write_from_elsewhere_gets_403_before_its_body_is_read(client, more):
    method, path, body = WRITE
    before = rows(client.home / "ziying.db")
    for m, p in ((method, path), ("PUT", "/api/settings"), ("DELETE", "/api/content/objects/1"), ("PATCH", "/api/settings"), ("POST", "/api/import")):
        status, headers, _ = ask(client, m, p, {"Host": "127.0.0.1:8714", "Content-Type": "application/json", **more}, body)
        assert status == 403 and headers["body-was-read"] == "0", (m, p)
    assert rows(client.home / "ziying.db") == before


def test_a_repeated_origin_gets_403(client):
    method, path, body = WRITE
    assert ask(client, method, path, [("Host", "127.0.0.1"), ("Origin", OWN), ("Origin", OWN)], body)[0] == 403


@pytest.mark.parametrize(
    "more",
    [
        {},
        {"Origin": "http://127.0.0.1:8714"},
        {"Sec-Fetch-Site": "same-origin"},
        {"Origin": "http://127.0.0.1:8714", "Sec-Fetch-Site": "same-origin"},
    ],
)
def test_the_apps_own_page_and_a_command_line_may_write(client, more):
    method, path, body = WRITE
    assert ask(client, method, path, {"Host": "127.0.0.1:8714", "Content-Type": "application/json", **more}, body)[0] == 200


def routes(client):
    """Those of each part of the API, and those of the app itself."""
    from ziying.api import ROUTERS

    return [r for part in ROUTERS for r in part.router.routes] + list(client.app.routes)


def test_every_writing_route_is_behind_the_same_rule(client):
    """Not only those of today: whatever is not GET, HEAD or OPTIONS."""
    writing = [(m, r.path) for r in routes(client) for m in getattr(r, "methods", None) or () if m not in ("GET", "HEAD", "OPTIONS")]
    assert len(writing) > 30
    for method, path in writing:
        assert ask(client, method, re.sub(r"\{[^}]*\}", "1", path), {"Host": "127.0.0.1", "Sec-Fetch-Site": "cross-site"})[0] == 403, (method, path)


# ------------------------------------------------------------------ reads
@pytest.mark.parametrize("site", SITES)
def test_another_site_cannot_read_but_may_link_to_the_page(client, site):
    own = {"Host": "127.0.0.1", "Sec-Fetch-Site": site}
    for method in ("GET", "HEAD"):
        for path in ("/api/about", "/api/export", "/media/audio/x.mp3", "/resources/audio/x.mp3"):
            assert ask(client, method, path, own)[0] == 403, path
    status, _, body = ask(client, "GET", "/", own)
    assert status == 200 and b"<div id=" in body
    for fine in ("same-origin", "none"):  # the page itself; typed into the address bar
        assert ask(client, "GET", "/api/about", {"Host": "127.0.0.1", "Sec-Fetch-Site": fine})[0] == 200


def test_reading_changes_nothing(loaded):
    """Every GET route, asked with what is there: the database is the same before and after."""
    sid = loaded.post("/api/sessions", json={"mode": "due"}).json()["session_id"]
    before = rows(loaded.home / "ziying.db")
    values = {"sid": sid, "entity": "characters", "hanzi": "甲", "name": "x.zip", "path": "audio/x.mp3", "full_path": "x"}
    query = {"date": "2026-12-06", "glyph": "甲", "levels": "1", "entity": "characters", "type": "guest", "pinyin": "jiǎ"}
    asked = 0
    for route in routes(loaded):
        if "GET" in (getattr(route, "methods", None) or ()):
            loaded.get(re.sub(r"\{(\w+)[^}]*\}", lambda m: str(values.get(m[1], 1)), route.path), params=query)
            asked += 1
    assert asked > 50 and rows(loaded.home / "ziying.db") == before


# ------------------------------------------------------------------ headers
def test_every_answer_has_the_headers(client, monkeypatch):
    from ziying import reviews

    def broken(*a, **k):
        raise RuntimeError("a fault of our own")

    monkeypatch.setattr(reviews, "sidebar_counts", broken)
    quiet = TestClient(client.app, base_url=BASE_URL, raise_server_exceptions=False)
    answers = {
        200: quiet.get("/"),
        404: quiet.get("/api/nothing"),
        405: quiet.put("/api/about"),
        400: quiet.get("/api/about", headers={"Host": "example.com"}),
        403: quiet.get("/api/about", headers={"Sec-Fetch-Site": "cross-site"}),
        413: quiet.put("/api/settings", content=b"x", headers={"Content-Length": str(3 << 20)}),
        500: quiet.get("/api/sidebar"),  # Starlette's own answer, made outside every middleware
    }
    for status, r in answers.items():
        assert r.status_code == status
        assert {k: r.headers.get(k) for k in HEADERS} == HEADERS, status
        assert "default-src 'none'" in r.headers["content-security-policy"], status


def test_the_policy_allows_the_apps_own_parts_and_nothing_else(client):
    page = client.get("/")
    policy = dict(p.strip().split(" ", 1) for p in page.headers["content-security-policy"].split(";"))
    assert page.text.count("<script>") == 1
    script = page.text.split("<script>")[1].split("</script>")[0]
    own = f"'sha256-{base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()}'"
    assert policy == {
        "default-src": "'none'",
        "script-src": f"'self' {own}",
        "style-src": "'self' 'unsafe-inline'",
        "img-src": "'self' data: blob:",
        "media-src": "'self' blob:",
        "font-src": "'self' data:",
        "connect-src": "'self'",
        "worker-src": "'self'",
        "base-uri": "'none'",
        "form-action": "'none'",
        "frame-ancestors": "'none'",
    }


# ------------------------------------------------------------------ size
def chunks(total: int):
    for _ in range(total >> 16):
        yield b" " * (1 << 16)
    yield b" " * (total & 0xFFFF)


@pytest.mark.parametrize("how", ["said first", "counted"])
@pytest.mark.parametrize("path, limit", [("/api/media", 20), ("/api/import", 50), ("/api/settings", 2)])
def test_a_body_over_the_limit_gets_413(loaded, how, path, limit, monkeypatch):
    import tempfile

    monkeypatch.setattr(tempfile, "SpooledTemporaryFile", lambda *a, **k: pytest.fail("the form was unpacked"))
    before = rows(loaded.home / "ziying.db")
    too_much = (limit << 20) + 1
    method = "PUT" if path == "/api/settings" else "POST"
    kind = {"Content-Type": "application/json" if method == "PUT" else "multipart/form-data; boundary=x"}
    if how == "said first":
        r = loaded.request(method, path, content=b"{}", headers={**kind, "Content-Length": str(too_much)})
    else:
        r = loaded.request(method, path, content=chunks(too_much), headers=kind)
    assert r.status_code == 413 and f"{limit} MiB" in r.json()["detail"]
    assert rows(loaded.home / "ziying.db") == before
    assert [p for p in (loaded.home / "media").rglob("*") if p.is_file()] == []


def test_a_body_at_the_limit_passes(loaded):
    data = b'{"new_per_day": 7}'.ljust(2 << 20)
    r = loaded.put("/api/settings", content=data, headers={"Content-Type": "application/json"})
    assert r.status_code == 200 and r.json()["settings"]["new_per_day"] == 7


def test_a_wrong_length_gets_400(client):
    for length in ("-1", "x", "1e9"):
        status, _, _ = ask(client, "PUT", "/api/settings", {"Host": "127.0.0.1", "Content-Type": "application/json", "Content-Length": length}, b"{}")
        assert status == 400, length


# ------------------------------------------------------------------ the rest
def test_there_are_no_pages_that_load_scripts_from_elsewhere(client):
    for path in ("/api/docs", "/api/redoc", "/api/openapi.json", "/docs", "/redoc", "/openapi.json"):
        r = client.get(path)
        assert r.status_code == 404 or "swagger" not in r.text.lower() and "redoc" not in r.text.lower() and '"openapi"' not in r.text, path
    assert client.get("/api/docs").status_code == client.get("/api/openapi.json").status_code == 404


def backups(client, kind: str) -> list[str]:
    return sorted(p.name for p in (client.home / "backups").glob(f"ziying-{kind}-*.zip"))


def test_an_import_makes_a_backup_first_once_its_file_has_passed(client):
    from ziying import backup

    assert upload(client, CONTENT, dry_run=True)["errors"] == []
    bad = {"guests": [{"initial": "f-"}]}
    assert upload(client, bad, dry_run=False)["applied"] is False
    assert client.post("/api/import", files={"file": ("x.json", io.BytesIO(b"{"))}, data={"dry_run": "false"}).status_code == 400
    assert backups(client, "before-import") == []  # nothing was going to be written
    assert upload(client, CONTENT, dry_run=False)["applied"]
    (name,) = backups(client, "before-import")
    backup.restore_backup(client.home / "backups" / name)
    with closing(db.connect()) as c:
        assert c.execute("SELECT COUNT(*) FROM character").fetchone()[0] == 0  # as it was before


def test_the_newest_14_backups_before_an_import_are_kept_and_no_other_kind_goes(client):
    folder = client.home / "backups"
    others = [f"ziying-{kind}-20260101-0000{n:02}.zip" for kind in ("manual", "pre-rebuild", "before-reset-progress", "auto") for n in range(20)]
    for name in [*others, *(f"ziying-before-import-20260101-0000{n:02}.zip" for n in range(20))]:
        (folder / name).write_bytes(b"old")
    assert upload(client, CONTENT, dry_run=False)["applied"]
    kept = backups(client, "before-import")
    assert len(kept) == 14 and kept[:2] == ["ziying-before-import-20260101-000007.zip", "ziying-before-import-20260101-000008.zip"]
    assert all((folder / name).is_file() for name in others)
