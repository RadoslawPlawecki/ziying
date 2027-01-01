"""End-to-end tests of the core features through the HTTP API, with a fake clock and a temporary data folder:
import (dry run, idempotent), review sessions with the four ratings, undo, suspend, relearning,
export, backups, full restore, rebuild, scheduler settings, media upload."""

import io
from datetime import timedelta

from conftest import CARDS_IN_CONTENT, CONTENT, T0, drain, post, upload


def test_import_dry_run_then_apply_then_idempotent(client):
    rep = upload(client, CONTENT, dry_run=True)
    assert rep["dry_run"] and not rep["applied"] and not rep["errors"], rep
    assert rep["counts"]["characters"]["added"] == 3
    assert client.get("/api/dashboard").json()["items"]["characters"] == 0  # nothing written

    rep = upload(client, CONTENT, dry_run=False)
    assert rep["applied"] and rep["cards_created"] == CARDS_IN_CONTENT

    again = upload(client, CONTENT, dry_run=False)
    assert again["applied"] and again["cards_created"] == 0
    assert all(c["added"] == 0 and c["updated"] == 0 for c in again["counts"].values())


def test_import_never_erases_and_reports_changes(loaded):
    rep = upload(loaded, {"characters": [{"hanzi": "甲", "keyword": "Keyword edited", "scene": None}]}, dry_run=False)
    assert rep["applied"] and rep["counts"]["characters"]["updated"] == 1
    cid = loaded.get("/api/content/characters", params={"q": "甲"}).json()[0]["id"]
    full = loaded.get(f"/api/content/characters/{cid}").json()
    assert full["keyword"] == "Keyword edited" and full["scene"] == "Scene one."
    assert [o["glyph"] for o in full["objects"]] == ["乙", "冫"]


def test_csv_import_of_characters(loaded):
    csv_text = "hanzi,keyword,pinyin,tone,level,order,guest,place,objects,scene\n戊,Csv one,wù,4,14,3,f-,-ei,冫 口,Scene four.\n"
    rep = upload(loaded, csv_text, dry_run=False, name="characters.csv")
    assert rep["applied"], rep
    ch = loaded.get("/api/content/characters", params={"q": "戊"}).json()[0]
    assert ch["objects"] == "冫 口" and ch["spot"] == "Spot EI four"


def test_review_session_flow_with_rating_buttons_and_undo(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "due"})["session_id"]
    first = client.get(f"/api/sessions/{sid}/next").json()
    card = first["card"]
    # new cards in lesson order: level 14 first; guest -> place -> object -> scene read -> write
    assert card["kind"] == "guest" and card["prompt"] == {"initial": "f-"} and card["kind_label"] == "Guest review"
    assert [(b["seconds"], b["days"]) for b in card["buttons"]] == [(300, None), (None, 1), (None, 1), (None, 6)]
    assert [b["label"] for b in card["buttons"]] == ["Incorrect", "Too hard", "Good", "Too easy"]

    res = post(client, f"/api/sessions/{sid}/answer", {"card_id": card["card_id"], "rating": 3, "think_ms": 2100})
    assert res["state"]["state"] == "review"
    undo = post(client, f"/api/sessions/{sid}/undo", {})
    assert undo["card_id"] == card["card_id"]
    again = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert again["card_id"] == card["card_id"] and again["state"] == "new"

    seen = drain(client, sid)
    kinds = [c["kind"] for c in seen]
    assert set(kinds) == {"guest", "place", "object", "scene_read", "scene_write"}
    assert len(seen) == 10  # level 15 (丁) waits: level by level, and its guest/place are shared
    summary = post(client, f"/api/sessions/{sid}/end", {})
    assert summary["reviewed"] == 10 and summary["counts"]["3"] == 10

    # next day: all ten are due again; Good now gives 6 days
    client.clock.t = T0 + timedelta(days=1)
    assert client.get("/api/dashboard").json()["due_now"] == 10
    sid2 = post(client, "/api/sessions", {"kinds": ["scene_read", "scene_write"]})["session_id"]
    c = client.get(f"/api/sessions/{sid2}/next").json()["card"]
    assert c["kind"].startswith("scene")
    assert [b["days"] for b in c["buttons"]][2] == 6


def test_incorrect_relearns_within_session_and_counts(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"kinds": ["guest"]})["session_id"]
    c = client.get(f"/api/sessions/{sid}/next").json()["card"]
    post(client, f"/api/sessions/{sid}/answer", {"card_id": c["card_id"], "rating": 1, "typed_answer": "x"})
    # cards answered Incorrect stay in the queue: after the other waiting card, the same card comes back
    other = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert other["card_id"] != c["card_id"]
    post(client, f"/api/sessions/{sid}/answer", {"card_id": other["card_id"], "rating": 3})
    again = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert again["card_id"] == c["card_id"]
    client.clock.t = T0 + timedelta(minutes=6)
    post(client, f"/api/sessions/{sid}/answer", {"card_id": c["card_id"], "rating": 3})
    hist = client.get(f"/api/cards/{c['card_id']}/history").json()["history"]
    assert [h["rating"] for h in hist] == [1, 3]
    s = client.get(f"/api/sessions/{sid}/summary").json()
    assert s["counts"]["1"] == 1 and s["incorrect_cards"][0]["label"].startswith("f-")


def test_review_card_answered_incorrect_is_due_again_after_its_step_and_the_session_keeps_it(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"kinds": ["scene_read"]})["session_id"]
    first = client.get(f"/api/sessions/{sid}/next").json()["card"]
    post(client, f"/api/sessions/{sid}/answer", {"card_id": first["card_id"], "rating": 3})
    client.clock.t = T0 + timedelta(days=1)
    sid = post(client, "/api/sessions", {"kinds": ["scene_read"], "mode": "due"})["session_id"]
    nxt = client.get(f"/api/sessions/{sid}/next").json()
    assert nxt["card"]["card_id"] == first["card_id"] and nxt["card"]["state"] == "review"
    post(client, f"/api/sessions/{sid}/answer", {"card_id": first["card_id"], "rating": 1})
    # in relearning: not due until its step (5 minutes) has passed, then due everywhere
    assert client.get("/api/dashboard").json()["learning"] == 0
    client.clock.t += timedelta(minutes=5)
    dash = client.get("/api/dashboard").json()
    assert dash["learning"] == 1 and dash["due_now"] >= 1 and dash["by_kind"]["scene_read"]["due"] >= 1
    for _ in range(20):
        again = client.get(f"/api/sessions/{sid}/next").json()
        assert not again["done"], "session ended while a card answered Incorrect was still pending"
        if again["card"]["card_id"] == first["card_id"]:
            break
        post(client, f"/api/sessions/{sid}/answer", {"card_id": again["card"]["card_id"], "rating": 3})
    assert again["card"]["card_id"] == first["card_id"] and again["card"]["state"] == "relearning"


def test_suspend_new_limit_and_settings(loaded):
    client = loaded
    client.put("/api/settings", json={"new_per_day": 2})
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    first = client.get(f"/api/sessions/{sid}/next").json()
    assert first["counts"]["new"] == 2
    post(client, f"/api/cards/{first['card']['card_id']}/suspend", {"suspended": True})
    nxt = client.get(f"/api/sessions/{sid}/next").json()
    assert nxt["card"]["card_id"] != first["card"]["card_id"]
    assert client.get("/api/dashboard").json()["suspended"] == 1
    assert client.put("/api/settings", json={"nope": 1}).status_code == 400
    for retired in ("start_level", "hanzi_font"):
        assert client.put("/api/settings", json={retired: 1}).status_code == 400


def test_export_backup_and_full_restore(loaded, tmp_path, monkeypatch):
    client = loaded
    sid = post(client, "/api/sessions", {})["session_id"]
    c = client.get(f"/api/sessions/{sid}/next").json()["card"]
    post(client, f"/api/sessions/{sid}/answer", {"card_id": c["card_id"], "rating": 4, "quiz_mistakes": 2})
    export = client.get("/api/export").json()
    assert export["format"] == "ziying-full/1" and len(export["table_review_log"]) == 1
    assert export["table_review_log"][0]["quiz_mistakes"] == 2
    assert {"guests", "places", "objects", "characters"} <= set(export)
    assert export["places"][0]["spots"][0] == {"tone": 1, "name": "Spot EI one", "notes": None}
    name = post(client, "/api/backups", {})["name"]
    assert any(b["name"] == name for b in client.get("/api/backups").json()["backups"])

    fresh = tmp_path / "fresh"
    monkeypatch.setenv("ZIYING_HOME", str(fresh))
    from ziying import db, importer

    db.ensure_layout()
    conn = db.connect()
    db.init_db(conn)
    counts = importer.restore_full(conn, export)
    assert counts["review_log"] == 1 and counts["character"] == 3
    row = conn.execute("SELECT state, interval_days FROM card WHERE id = ?", (c["card_id"],)).fetchone()
    assert row["state"] == "review" and row["interval_days"] == 6
    # the export is also a content import file
    rep = importer.import_content(conn, export, dry_run=True)
    assert not rep["errors"], rep


def test_backup_restore_roundtrip(loaded):
    from ziying import backup, db

    path = backup.create_backup("manual")
    conn = db.connect()
    conn.execute("DELETE FROM character")
    conn.close()
    backup.restore_backup(path)
    conn = db.connect()
    assert conn.execute("SELECT COUNT(*) FROM character").fetchone()[0] == 3


def test_a_rebuild_needs_its_confirmation(loaded, monkeypatch):
    from ziying import reviews

    rebuilt = []
    monkeypatch.setattr(reviews, "rebuild", lambda conn: rebuilt.append(1) or {})
    backups = loaded.get("/api/backups").json()["backups"]
    for body in ({"confirm": False}, {}):
        assert loaded.post("/api/rebuild", json=body).status_code == 400
    assert not rebuilt and loaded.get("/api/backups").json()["backups"] == backups
    assert loaded.post("/api/rebuild", json={"confirm": True}).status_code == 200
    assert rebuilt and len(loaded.get("/api/backups").json()["backups"]) == len(backups) + 1


def test_rebuild_reproduces_state(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"kinds": ["scene_read"]})["session_id"]
    for rating in (3, 4):
        drain(client, sid, rating)
        client.clock.t = client.clock.t + timedelta(days=7)
    from ziying import db, reviews

    conn = db.connect()
    before = [dict(r) for r in conn.execute("SELECT id, state, interval_days, ease, due_at, reps FROM card ORDER BY id")]
    reviews.rebuild(conn)
    after = [dict(r) for r in conn.execute("SELECT id, state, interval_days, ease, due_at, reps FROM card ORDER BY id")]
    assert before == after


def test_bad_scheduler_params_are_rejected(loaded):
    client = loaded
    r = client.put("/api/settings", json={"scheduler": {"name": "sm2-steps", "params": {"starting_ease": None}}})
    assert r.status_code == 400
    r = client.put("/api/settings", json={"scheduler": {"name": "sm2-steps", "params": {"learning_steps_minutes": [1, 10], "fuzz": 0}}})
    assert r.status_code == 200
    assert r.json()["settings"]["scheduler"]["params"]["learning_steps_minutes"] == [1.0, 10.0]
    sid = post(client, "/api/sessions", {})["session_id"]
    c = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert [b["seconds"] for b in c["buttons"]][:3] == [60, 600, 600]


def test_stroke_gif_upload_shows_on_answer_and_can_be_removed(loaded):
    client = loaded
    ch = next(c for c in client.get("/api/content/characters").json() if c["hanzi"] == "甲")
    gif = b"GIF89a\x01\x00\x01\x00\x00\x00\x00;"
    bad = client.post("/api/media", files={"file": ("x.png", io.BytesIO(b"\x89PNG"))}, data={"kind": "stroke", "character_id": str(ch["id"])})
    assert bad.status_code == 400
    r = client.post("/api/media", files={"file": ("jia.gif", io.BytesIO(gif))}, data={"kind": "stroke", "character_id": str(ch["id"])})
    assert r.status_code == 200
    path = r.json()["stroke_gif_path"]
    assert path.startswith("strokes/") and (client.home / "media" / path).read_bytes() == gif
    assert client.get(f"/media/{path}").content == gif
    kept = client.put(f"/api/content/characters/{ch['id']}", json={"notes": "x"}).json()
    assert kept["stroke_gif_path"] == path
    gone = client.put(f"/api/content/characters/{ch['id']}", json={"stroke_gif_path": None}).json()
    assert gone["stroke_gif_path"] is None
    # objects get a stroke GIF too (no audio)
    obj = next(o for o in client.get("/api/content/objects").json() if o["glyph"] == "口")
    r = client.post("/api/media", files={"file": ("kou.gif", io.BytesIO(gif))}, data={"kind": "stroke", "object_id": str(obj["id"])})
    assert r.status_code == 200 and r.json()["stroke_gif_path"].startswith("strokes/")
    r = client.post("/api/media", files={"file": ("a.mp3", io.BytesIO(b"ID3"))}, data={"kind": "audio", "object_id": str(obj["id"])})
    assert r.status_code == 400


def test_media_paths_never_escape_their_folders(loaded):
    for url in (
        "/media/..%2Fziying.db",
        "/media/%2E%2E/ziying.db",
        "/resources/..%2F..%2Fziying.db",
        "/resources/cedict.db",
        "/resources/audio/..%2F..%2Fziying.db",
    ):
        r = loaded.get(url)
        assert not r.content.startswith(b"SQLite format"), url


def test_suspending_an_item_keeps_it_and_its_history(loaded):
    client = loaded
    ch = client.get("/api/content/characters").json()[0]
    cards = client.get(f"/api/content/characters/{ch['id']}").json()["cards"]
    sid = client.post("/api/sessions", json={}).json()["session_id"]
    nxt = client.get(f"/api/sessions/{sid}/next").json()["card"]
    client.post(f"/api/sessions/{sid}/answer", json={"card_id": nxt["card_id"], "rating": 3})
    r = client.post(f"/api/content/characters/{ch['id']}/suspend", json={"suspended": True}).json()
    # "changed": the cards this call suspended, for its Undo to unsuspend exactly those
    assert r == {"cards": len(cards), "changed": sorted(c["id"] for c in cards), "suspended": True}
    full = client.get(f"/api/content/characters/{ch['id']}").json()
    assert all(c["suspended"] for c in full["cards"])
    assert client.get(f"/api/cards/{nxt['card_id']}/history").json()["history"]  # the history stays
    guest = client.get("/api/content/guests").json()[0]
    client.post(f"/api/content/guests/{guest['id']}/suspend", json={"suspended": True})
    assert client.get("/api/content/guests").json()[0]["card_suspended"]
    client.post(f"/api/content/guests/{guest['id']}/suspend", json={"suspended": False})
    assert not client.get("/api/content/guests").json()[0]["card_suspended"]
    assert client.post("/api/content/levels/1/suspend", json={"suspended": True}).status_code == 404
    assert client.post("/api/content/guests/9999/suspend", json={"suspended": True}).status_code == 404


def test_index_html_is_not_cached(client):
    """A rebuilt front end must be picked up: the page itself is revalidated, the hashed assets may be cached."""
    r = client.get("/review")
    if r.status_code == 404:  # no built front end in this checkout
        return
    assert r.headers["cache-control"] == "no-cache"


def test_bundled_font_licences_are_listed(client):
    texts = client.get("/api/licenses").json()["texts"]
    fonts = sorted(k for k in texts if k.startswith("font-"))
    assert fonts == [
        "font-barlow-condensed-ofl",
        "font-ibm-plex-sans-ofl",
        "font-inter-ofl",
        "font-literata-ofl",
        "font-source-sans-3-ofl",
        "font-source-serif-4-ofl",
        "font-ziying-components-ofl",
    ]
    for key in fonts:
        assert "SIL Open Font License" in texts[key] or "SIL OPEN FONT LICENSE" in texts[key]
