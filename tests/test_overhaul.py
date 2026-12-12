"""v0.6 (UI overhaul): the about endpoint and the repository URL, the global search, the sidebar counts, the
dashboard's week stats with an honest previous week, the current level, the Levels chips, and the one-time
move of the old default themes to Xuan."""

import json
from contextlib import closing
from datetime import timedelta

from conftest import CARDS_IN_CONTENT, drain, post

from ziying import __version__, about, db
from ziying.settings import get_settings


# ------------------------------------------------------------------ about / repository URL
def test_about_reads_the_repository_url_from_pyproject(client):
    r = client.get("/api/about").json()
    assert r == {"version": __version__, "repository_url": "https://github.com/RadoslawPlawecki/ziying"}


def test_no_repository_url_when_pyproject_has_none(tmp_path):
    p = tmp_path / "pyproject.toml"
    p.write_text('[project]\nname = "ziying"\nversion = "0"\n', encoding="utf-8")
    assert about.repository_url(p) is None
    p.write_text('[project]\nname = "ziying"\n[project.urls]\nRepository = "  "\n', encoding="utf-8")
    assert about.repository_url(p) is None
    p.write_text('[project]\nname = "ziying"\n[project.urls]\nRepository = "https://example.org/x"\n', encoding="utf-8")
    assert about.repository_url(p) == "https://example.org/x"


# ------------------------------------------------------------------ search
def test_search_groups_by_kind_and_matches_pinyin_with_or_without_tones(loaded):
    def kinds(q):
        return {g["kind"]: [i["key"] for i in g["items"]] for g in loaded.get("/api/search", params={"q": q}).json()["groups"]}

    assert kinds("甲") == {"character": ["甲"]}
    assert kinds("jiǎ") == kinds("jia") == kinds("jia3") == {"character": ["甲"]}
    assert kinds("keyword")["character"] == ["丁", "丙", "甲"] or set(kinds("keyword")["character"]) == {"甲", "丙", "丁"}
    assert kinds("ice") == {"object": ["冫"]}
    assert kinds("guest f") == {"guest": ["f-"]}
    assert kinds("-ei") == {"place": ["-ei"]}
    assert kinds("") == {} and kinds("   ") == {}


def test_search_returns_at_most_five_per_kind_with_the_total(loaded):
    for i in range(7):
        assert post(loaded, "/api/content/objects", {"glyph": chr(0x4E00 + 0x200 + i), "meaning": f"Thing {i}"})
    g = next(g for g in loaded.get("/api/search", params={"q": "thing"}).json()["groups"] if g["kind"] == "object")
    assert len(g["items"]) == 5 and g["total"] == 7


def answer_once(client, sid, n, rating):
    """Answer the next `n` cards a session serves (Incorrect cards come back, so drain() would not end)."""
    for _ in range(n):
        nx = client.get(f"/api/sessions/{sid}/next").json()
        assert nx.get("card"), nx
        client.post(f"/api/sessions/{sid}/answer", json={"card_id": nx["card"]["card_id"], "rating": rating})


# ------------------------------------------------------------------ sidebar
def test_sidebar_counts(loaded):
    c = loaded.get("/api/sidebar").json()
    assert c == {"due": 0, "characters": 3, "words": 0, "guests": 2, "places": 1, "objects": 3, "attention": 0}
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    answer_once(loaded, sid, 5, rating=1)  # five new cards Incorrect: now in learning, so due
    due = loaded.get("/api/sidebar").json()["due"]
    assert due == 5 == loaded.get("/api/dashboard").json()["due_now"]


# ------------------------------------------------------------------ dashboard: week, current level
def test_week_has_no_previous_week_without_reviews_then_compares(loaded):
    w = loaded.get("/api/dashboard").json()["week"]
    assert w["current"]["reviews"] == 0 and w["previous"] is None
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    drain(loaded, sid, rating=3)
    w = loaded.get("/api/dashboard").json()["week"]
    assert w["current"]["reviews"] > 0 and w["current"]["recall"] == 1.0 and w["previous"] is None
    loaded.clock.t += timedelta(days=7)  # those reviews are now in the previous 7 days
    w = loaded.get("/api/dashboard").json()["week"]
    assert w["current"]["reviews"] == 0 and w["previous"]["reviews"] > 0
    assert w["previous"]["per_active_day"] == w["previous"]["reviews"]  # all on one day
    assert w["previous"]["points"] == 3 * w["previous"]["reviews"]


def test_current_level_is_the_lowest_one_not_fully_mastered(loaded):
    cl = loaded.get("/api/dashboard").json()["current_level"]
    assert cl == {"level": 14, "characters": 2, "mastered": 0}


def test_current_level_without_characters(client):
    assert client.get("/api/dashboard").json()["current_level"] is None


def test_levels_progress_chips_per_kind(loaded):
    def levels():
        return {lv["number"]: lv for lv in loaded.get("/api/levels").json()}

    assert levels()[14]["by_kind"]["scene_read"]["progress"] == {"new": 2, "learning": 0, "review": 0, "mastered": 0}
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    answer_once(loaded, sid, CARDS_IN_CONTENT, rating=1)
    p = levels()[14]["by_kind"]["scene_read"]["progress"]
    assert p == {"new": 0, "learning": 2, "review": 0, "mastered": 0}


# ------------------------------------------------------------------ settings: old defaults move to Xuan, once
def _db_at_v8(path, rows):
    with closing(db.connect(path)) as c:
        db.init_db(c)
        for k, v in rows.items():
            c.execute("INSERT OR REPLACE INTO setting(key, value_json) VALUES (?, ?)", (k, json.dumps(v)))
        c.execute("PRAGMA user_version = 8")
        c.commit()


def test_old_default_themes_count_as_unset_and_move_to_xuan(tmp_path):
    path = tmp_path / "v8.db"
    _db_at_v8(path, {"light_theme": "sky", "dark_theme": "dunhuang", "appearance_mode": "dark"})
    with closing(db.connect(path)) as c:
        db.init_db(c)
        s = get_settings(c)
        assert (s["light_theme"], s["dark_theme"], s["appearance_mode"]) == ("xuan", "xuan", "dark")
        assert db.schema_version(c) == 9


def test_explicit_theme_choices_stay(tmp_path):
    path = tmp_path / "v8.db"
    _db_at_v8(path, {"light_theme": "ink", "dark_theme": "focus"})
    with closing(db.connect(path)) as c:
        db.init_db(c)
        s = get_settings(c)
        assert (s["light_theme"], s["dark_theme"]) == ("ink", "focus")


def test_the_move_runs_once(tmp_path):
    """Choosing Sky after the upgrade is a real choice: the next start keeps it."""
    path = tmp_path / "v8.db"
    _db_at_v8(path, {"light_theme": "sky"})
    with closing(db.connect(path)) as c:
        db.init_db(c)
        c.execute("INSERT OR REPLACE INTO setting(key, value_json) VALUES ('light_theme', '\"sky\"')")
        c.commit()
    with closing(db.connect(path)) as c:
        db.init_db(c)
        assert get_settings(c)["light_theme"] == "sky"


def test_sidebar_library_setting(client):
    assert client.get("/api/settings").json()["settings"]["sidebar_library_open"] is True
    r = client.put("/api/settings", json={"sidebar_library_open": False})
    assert r.status_code == 200 and r.json()["settings"]["sidebar_library_open"] is False
    assert client.put("/api/settings", json={"sidebar_library_open": "no"}).status_code == 400
