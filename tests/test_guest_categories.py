"""The user's own guest categories: none to begin with, made in Settings, in a guest's form or by an import, optional everywhere."""

import io
import json
import sqlite3
from contextlib import closing

import pytest
from conftest import BASE_URL, FIXTURES, post, rows, upload

URL = "/api/guest-categories"


def named(client) -> list[tuple[str, int]]:
    return [(c["name"], c["guests"]) for c in client.get("/api/settings").json()["guest_categories"]]


def guests(client) -> dict[str, str | None]:
    return {g["initial"]: g["category"] for g in client.get("/api/content/guests").json()}


def test_a_new_folder_has_none_and_a_guest_needs_none(client):
    assert named(client) == []
    g = post(client, "/api/content/guests", {"initial": "m-", "name": "Martin"})
    assert g["category"] is None and g["category_id"] is None and g["missing"] == []
    assert client.get("/api/needs-attention").json()["guests"] == []


def test_a_category_is_made_chosen_renamed_and_taken_away(client):
    work = post(client, URL, {"name": "  Work "})["id"]
    post(client, URL, {"name": "Neighbours"})
    g = post(client, "/api/content/guests", {"initial": "m-", "name": "Martin", "category_id": work})
    assert g["category"] == "Work" and named(client) == [("Work", 1), ("Neighbours", 0)]
    # a new name is everywhere at once: lists, pickers, the card's answer
    client.put(f"{URL}/{work}", json={"name": "School"})
    assert guests(client) == {"m-": "School"}
    assert client.get("/api/lookup", params={"type": "guest", "q": "m"}).json()[0]["label"] == "m- Martin (School)"
    assert client.get("/api/existing", params={"entity": "guests", "key": "m-"}).json()["item"]["category"] == "School"
    sid = post(client, "/api/sessions", {"kinds": ["guest"]})["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert client.get(f"/api/cards/{card['card_id']}/answer").json()["item"]["category"] == "School"
    # out of it, and into none
    assert client.put(f"/api/content/guests/{g['id']}", json={"category_id": None}).json()["category"] is None
    r = client.put(f"/api/content/guests/{g['id']}", json={"category_id": 99})
    assert r.status_code == 400 and r.json()["field"] == "category_id"


@pytest.mark.parametrize(
    "name,said", [("", "Type a name"), ("   ", "Type a name"), ("x" * 31, "at most 30 characters"), ("wORK", "already have"), ("ÉCOLE", "already have")]
)
def test_a_name_that_cannot_be_used_says_why(client, name, said):
    first = post(client, URL, {"name": "Work"})["id"]
    second = post(client, URL, {"name": "École"})["id"]
    other = post(client, URL, {"name": "Other"})["id"]
    for r in (client.post(URL, json={"name": name}), client.put(f"{URL}/{other}", json={"name": name})):
        assert r.status_code == 400 and said in r.json()["detail"] and r.json()["field"] == "name"
    # its own name in other letters is fine
    assert client.put(f"{URL}/{first}", json={"name": "WORK"}).status_code == 200
    assert client.put(f"{URL}/{second}", json={"name": "école"}).status_code == 200


def test_twelve_at_most(client):
    for i in range(12):
        post(client, URL, {"name": f"Category {i}"})
    assert "at most 12" in client.post(URL, json={"name": "One more"}).json()["detail"]
    rep = upload(client, {"guests": [{"initial": "m-", "name": "Martin", "category": "One more"}]}, dry_run=True)
    assert rep["errors"] == ["guest m-: You can have at most 12 categories"]


def test_deleting_keeps_the_guests_and_undo_brings_it_back_to_its_place(client):
    ids = [post(client, URL, {"name": n})["id"] for n in ("Neighbours", "Work", "From films")]
    made = [post(client, "/api/content/guests", {"initial": f"{x}-", "name": x, "category_id": ids[1]})["id"] for x in "bdg"]
    gone = client.delete(f"{URL}/{ids[1]}").json()["deleted"]
    assert gone["name"] == "Work" and gone["guest_ids"] == made
    assert guests(client) == {"b-": None, "d-": None, "g-": None} and named(client) == [("Neighbours", 0), ("From films", 0)]
    client.put(f"/api/content/guests/{made[2]}", json={"category_id": ids[0]})  # chosen since: this one stays
    post(client, f"{URL}/restore", {k: gone[k] for k in ("name", "position", "guest_ids")})
    assert named(client) == [("Neighbours", 1), ("Work", 2), ("From films", 0)]
    assert guests(client) == {"b-": "Work", "d-": "Work", "g-": "Neighbours"}
    assert client.delete(f"{URL}/99").status_code == client.put(f"{URL}/99", json={"name": "x"}).status_code == 404


def test_an_import_makes_the_categories_it_names_and_the_preview_says_so(client):
    post(client, URL, {"name": "Work"})
    text = "initial,name,category,level,notes\nb-,Bernard,work,,\nd-,Daniel,Neighbours,,\nm-,Martin,,,\nn-,Nora,neighbours,,\n"
    rep = upload(client, text, dry_run=True, name="guests.csv")
    assert rep["errors"] == [] and rep["new_categories"] == ["Neighbours"] and named(client) == [("Work", 0)]
    assert upload(client, text, dry_run=False, name="guests.csv")["applied"]
    assert guests(client) == {"b-": "Work", "d-": "Neighbours", "m-": None, "n-": "Neighbours"}
    again = upload(client, text, dry_run=False, name="guests.csv")
    assert again["counts"]["guests"] == {"added": 0, "updated": 0, "unchanged": 4} and again["new_categories"] == []
    # another category is an update, said by its name; an empty one takes nothing away
    rep = upload(client, "initial,name,category\nb-,Bernard,Neighbours\nd-,Daniel,\n", dry_run=False, name="guests.csv")
    assert rep["changes"] == ["~ guest b-: category 'Work' -> 'Neighbours'"] and guests(client)["d-"] == "Neighbours"
    assert "characters" in upload(client, {"guests": [{"initial": "z-", "name": "Zoe", "category": "x" * 31}]}, dry_run=True)["errors"][0]


def test_an_older_file_with_the_fixed_categories_works_the_same_way(client):
    old = {
        "guests": [
            {"initial": f"{x}-", "name": x, "category": c} for x, c in (("b", "male"), ("d", "female"), ("g", "fictional"), ("h", "custom"), ("k", "male"))
        ]
    }
    assert upload(client, old, dry_run=True)["new_categories"] == ["Male", "Female", "Fictional", "Custom"]
    assert upload(client, old, dry_run=False)["applied"]
    assert guests(client) == {"b-": "Male", "d-": "Female", "g-": "Fictional", "h-": "Custom", "k-": "Male"}


def restored(tmp_path, monkeypatch, name: str, data: dict):
    from fastapi.testclient import TestClient

    from ziying import cli
    from ziying.api import create_app

    (tmp_path / name).mkdir()
    (tmp_path / f"{name}.json").write_text(json.dumps(data), encoding="utf-8")
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path / name))
    cli.main(["--data", str(tmp_path / name), "import", str(tmp_path / f"{name}.json"), "--full"])
    return TestClient(create_app(), base_url=BASE_URL)


def test_a_full_export_keeps_everything_and_doubles_as_an_import(client, tmp_path, monkeypatch):
    for n in ("Work", "Neighbours", "From films"):
        post(client, URL, {"name": n})
    ids = {c["name"]: c["id"] for c in client.get("/api/settings").json()["guest_categories"]}
    client.delete(f"{URL}/{ids['Work']}")
    post(client, "/api/content/guests", {"initial": "m-", "name": "Martin", "category_id": ids["From films"]})
    post(client, "/api/content/guests", {"initial": "n-", "name": "Nora"})
    data = client.get("/api/export").json()
    assert [g["category"] for g in data["guests"]] == ["From films", None]
    other = restored(tmp_path, monkeypatch, "whole", data)
    assert named(other) == [("Neighbours", 0), ("From films", 1)] and guests(other) == {"m-": "From films", "n-": None}
    # as an ordinary import into another folder: the guests and the categories they name
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path / "part"))
    from fastapi.testclient import TestClient

    from ziying import cli
    from ziying.api import create_app

    cli.prepare_database()
    part = TestClient(create_app(), base_url=BASE_URL)
    r = part.post("/api/import", files={"file": ("full.json", io.BytesIO(json.dumps(data).encode()))}, data={"dry_run": "false"}).json()
    assert r["applied"] and r["new_categories"] == ["From films"] and guests(part) == {"m-": "From films", "n-": None}


def old_export() -> dict:
    """A full export as 0.9 wrote it, with all four categories in use and the fourth one renamed."""
    with closing(sqlite3.connect(":memory:")) as c:
        c.row_factory = sqlite3.Row
        c.executescript((FIXTURES / "old_databases" / "v17.sql").read_text(encoding="utf-8"))
        tables = [t for (t,) in c.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('idempotency') AND name NOT LIKE 'sqlite_%'")]
        out = {"format": "ziying-full/1", **{f"table_{t}": [dict(r) for r in c.execute(f"SELECT * FROM {t} ORDER BY rowid")] for t in tables}}
    out["guests"] = [{k: g[k] for k in ("initial", "name", "category", "notes", "image_path", "level")} for g in out["table_guest"]]
    return out


def test_a_full_export_of_an_older_version_brings_its_categories(client, tmp_path, monkeypatch):
    want = {"f-": "Male", "zh-": "Female", "b-": "Fictional", "d-": "Neighbours", "g-": "Neighbours"}
    data = old_export()
    # its readable part, imported into data that is there already
    rep = upload(client, data | {"format": "ziying-full/1"}, dry_run=False)
    assert rep["applied"] and rep["new_categories"] == ["Male", "Female", "Fictional", "Neighbours"] and guests(client) == want
    whole = restored(tmp_path, monkeypatch, "whole", data)
    assert guests(whole) == want and named(whole) == [("Male", 1), ("Female", 1), ("Fictional", 1), ("Neighbours", 2)]


def updated(tmp_path, monkeypatch, sql: str = ""):
    from ziying import cli

    monkeypatch.setenv("ZIYING_HOME", str(tmp_path))
    with closing(sqlite3.connect(tmp_path / "ziying.db")) as c:
        c.executescript((FIXTURES / "old_databases" / "v17.sql").read_text(encoding="utf-8") + sql)
    before = rows(tmp_path / "ziying.db")
    cli.prepare_database()
    return before, rows(tmp_path / "ziying.db")


def test_an_update_makes_only_the_categories_with_guests(tmp_path, monkeypatch):
    _, after = updated(tmp_path, monkeypatch, "UPDATE guest SET category = NULL, missing = '[\"category is missing\"]' WHERE category = 'female';")
    assert [r[1] for r in after["guest_category"][1]] == ["Male", "Fictional", "Neighbours"]
    cols, all_guests = after["guest"]
    without = [r for r in all_guests if r[cols.index("category_id")] is None]
    assert [r[cols.index("initial")] for r in without] == ["zh-"] and without[0][cols.index("missing")] is None  # complete now


def test_a_fourth_category_with_the_name_of_another_joins_it(tmp_path, monkeypatch):
    _, after = updated(tmp_path, monkeypatch, "UPDATE setting SET value_json = '\"female\"' WHERE key = 'guest_custom_category_label';")
    assert [r[1] for r in after["guest_category"][1]] == ["Male", "Female", "Fictional"]
    assert [r[after["guest"][0].index("category_id")] for r in after["guest"][1]] == [1, 2, 3, 2, 2]


def test_an_update_that_fails_in_the_middle_of_the_categories_changes_nothing(tmp_path, monkeypatch):
    from ziying import db

    real = db.Tx.__enter__

    def enter(self):  # everything up to the moment the old guest table goes
        conn = real(self)
        conn.set_authorizer(lambda action, a, b, *_: sqlite3.SQLITE_DENY if action == sqlite3.SQLITE_DROP_TABLE and a == "guest" else sqlite3.SQLITE_OK)
        return conn

    monkeypatch.setattr(db.Tx, "__enter__", enter)
    with pytest.raises(sqlite3.DatabaseError):
        updated(tmp_path, monkeypatch)
    with closing(sqlite3.connect(tmp_path / "ziying.db")) as c:
        assert c.execute("PRAGMA user_version").fetchone()[0] == 17
        assert [r[0] for r in c.execute("SELECT category FROM guest ORDER BY id")] == ["male", "female", "fictional", "custom", "custom"]
    assert "guest_category" not in rows(tmp_path / "ziying.db") and list((tmp_path / "backups").glob("*pre-upgrade*"))
