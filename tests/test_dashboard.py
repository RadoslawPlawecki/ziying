"""The about endpoint and the repository URL, the global search, the sidebar counts, the
dashboard's week stats with an honest previous week, which tiles show, the Words column, the Levels chips, and the one-time
move of the old default themes to Sky after rain."""

import json
from contextlib import closing
from datetime import timedelta

import pytest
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
    answer_once(loaded, sid, 5, rating=1)  # five new cards Incorrect: in learning, due once their step has passed
    assert loaded.get("/api/sidebar").json()["due"] == 0
    loaded.clock.t += timedelta(minutes=5)
    due = loaded.get("/api/sidebar").json()["due"]
    assert due == 5 == loaded.get("/api/dashboard").json()["due_now"]


# ------------------------------------------------------------------ dashboard: week
def test_this_week_is_monday_to_sunday_by_study_day(loaded):
    w = loaded.get("/api/dashboard").json()["week"]
    assert w["current"]["reviews"] == 0 and "previous" not in w and "points" not in w["current"]
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    drain(loaded, sid, rating=3)
    w = loaded.get("/api/dashboard").json()["week"]
    assert w["current"]["reviews"] > 0 and w["current"]["recall"] == 1.0
    loaded.clock.t += timedelta(days=7)  # those reviews were last week
    assert loaded.get("/api/dashboard").json()["week"]["current"]["reviews"] == 0


def _local(y, m, d, h, mi):
    from datetime import datetime

    return datetime(y, m, d, h, mi).astimezone()  # the machine's time zone, as study days use it


def test_week_bounds_monday_sunday_0359_and_across_months():
    from ziying.reviews import week_bounds

    s = {"day_start_hour": 4}
    span = lambda t: tuple(d.isoformat() for d in week_bounds(s, t)[2:])  # noqa: E731
    assert span(_local(2026, 12, 7, 10, 0)) == ("2026-12-07", "2026-12-13")  # a Monday
    assert span(_local(2026, 12, 13, 3, 59)) == ("2026-12-07", "2026-12-13")  # Sunday 03:59 is still Saturday
    assert span(_local(2026, 12, 14, 3, 59)) == ("2026-12-07", "2026-12-13")  # Monday 03:59 is still Sunday
    assert span(_local(2026, 12, 14, 4, 0)) == ("2026-12-14", "2026-12-20")
    assert span(_local(2026, 12, 2, 12, 0)) == ("2026-11-30", "2026-12-06")  # across months
    start, end, _, _ = week_bounds(s, _local(2026, 12, 9, 12, 0))
    assert start == _local(2026, 12, 7, 4, 0) and end == _local(2026, 12, 14, 4, 0)


def test_the_dashboard_week_follows_the_clock(client):
    client.clock.t = _local(2026, 12, 13, 3, 59)
    w = client.get("/api/dashboard").json()["week"]
    assert (w["start"], w["end"]) == ("2026-12-07", "2026-12-13")
    client.clock.t = _local(2026, 12, 2, 9, 0)
    w = client.get("/api/dashboard").json()["week"]
    assert (w["start"], w["end"]) == ("2026-11-30", "2026-12-06")


def test_no_current_level_is_reported(loaded):
    """Levels group characters, they do not measure progress."""
    d = loaded.get("/api/dashboard").json()
    assert not {"current_level", "wall", "words"} & set(d)
    assert all("current" not in lv for lv in loaded.get("/api/levels").json())


# ------------------------------------------------------------------ dashboard: which tiles show
def tiles(client):
    return client.get("/api/dashboard").json()["tiles"]


def test_first_run_shows_only_get_started(client):
    assert tiles(client) == ["start"]


def test_characters_without_reviews(loaded):
    assert tiles(loaded) == ["today", "progress", "hsk"]


def test_a_day_of_reviews_adds_its_tiles_and_they_stay(loaded):
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    answer_once(loaded, sid, 4, rating=3)  # guests and places: no character is new this week yet
    stay = ["today", "streak", "progress", "hsk", "forecast", "activity", "week", "sessions"]
    assert [t for t in tiles(loaded) if t not in ("new_this_week", "milestones")] == stay
    loaded.clock.t += timedelta(days=400)  # every due date, the heatmap and the week are long past
    assert [t for t in tiles(loaded) if t != "milestones"] == stay


def test_a_monday_with_reviews_only_last_week_keeps_this_week_with_zeros(loaded):
    loaded.clock.t = _local(2026, 12, 13, 12, 0)  # Sunday
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    answer_once(loaded, sid, 4, rating=3)
    loaded.clock.t = _local(2026, 12, 14, 9, 0)
    d = loaded.get("/api/dashboard").json()
    assert "week" in d["tiles"] and d["week"]["start"] == "2026-12-14"
    assert d["week"]["current"]["reviews"] == 0 and d["week"]["current"]["active_days"] == 0


def test_hardest_new_this_week_and_milestones_follow_their_data(loaded, monkeypatch):
    from ziying import reviews

    monkeypatch.setattr(reviews, "STREAK_MILESTONES", (1,))
    loaded.put("/api/settings", json={"new_per_day": 100})
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    answer_once(loaded, sid, CARDS_IN_CONTENT, rating=1)  # both scene cards of a character wrong: 2 misses
    post(loaded, f"/api/sessions/{sid}/end", {})
    assert {"hardest", "new_this_week", "milestones"} <= set(tiles(loaded))


def test_a_rating_names_its_item_unless_that_answers_the_next_card(loaded):
    """The message about a rating stays over the next card: 甲 jiǎ must not show while the next one asks to write 甲."""
    c = loaded
    c.put("/api/settings", json={"new_per_day": 100})
    sid = post(c, "/api/sessions", {"mode": "new", "kinds": ["guest", "scene_read", "scene_write"]})["session_id"]
    seen, spoiler = [], []
    for _ in range(20):
        n = c.get(f"/api/sessions/{sid}/next").json()
        if n["done"]:
            break
        spoiler.append(n["spoiler"])
        a = post(c, f"/api/sessions/{sid}/answer", {"card_id": n["card"]["card_id"], "rating": 3})
        assert a["due_at"] == a["state"]["due_at"] and (a["days"] is None) != (a["seconds"] is None)
        seen.append((n["card"]["kind"], a["title"]))
    assert [t for k, t in seen if k == "scene_read"] == ["甲 jiǎ", "丙 bǐng", "丁 dīng"] and seen[0][1].startswith("f- ")
    # after each scene_read comes the same character's scene_write; nothing else is about the item before it
    assert spoiler == [i > 0 and seen[i][1] == seen[i - 1][1] for i in range(len(seen))] and sum(spoiler) == 3
    cards = c.get(f"/api/sessions/{sid}/summary").json()["cards"]
    assert [x["title"] for x in cards] == [t for _, t in seen] and all(x["answers"][0]["due_at"] for x in cards)


@pytest.mark.parametrize("kind,spoiler", [("scene_read", True), ("guest", False)])
def test_the_transition_knows_whether_the_name_before_it_answers_the_first_new_card(loaded, kind, spoiler):
    """The message about the last review may still be there when the first new card comes."""
    c = loaded
    sid = post(c, "/api/sessions", {"mode": "new", "kinds": [kind]})["session_id"]
    first = c.get(f"/api/sessions/{sid}/next").json()["card"]["card_id"]
    post(c, f"/api/sessions/{sid}/answer", {"card_id": first, "rating": 4})
    with closing(db.connect()) as conn:
        conn.execute("UPDATE card SET due_at = '2020-01-01T00:00:00+00:00' WHERE id = ?", (first,))
        conn.commit()
    sid = post(c, "/api/sessions", {"mode": "due", "kinds": [kind, "scene_write"]})["session_id"]
    assert c.get(f"/api/sessions/{sid}/next").json()["card"]["card_id"] == first
    post(c, f"/api/sessions/{sid}/answer", {"card_id": first, "rating": 3})
    between = c.get(f"/api/sessions/{sid}/next").json()
    assert between["transition"] and between["spoiler"] is spoiler
    post(c, f"/api/sessions/{sid}/phase", {"phase": "new"})
    n = c.get(f"/api/sessions/{sid}/next").json()
    assert n["card"]["kind"] == "scene_write" and n["spoiler"] is spoiler


def test_a_word_shares_its_hanzi_with_its_characters_and_objects(loaded):
    from ziying import content

    post(loaded, "/api/content/words", {"text": "甲丙", "pinyin": "jiǎ", "meaning": "Both", "level": 14})
    with closing(db.connect()) as conn:
        cards = {(r["kind"], content.card_parts(conn, r)[0]): r for r in conn.execute("SELECT * FROM card").fetchall()}
        word, shares = cards["word_read", "甲丙"], lambda a, b: content.shares_hanzi(conn, a, b)
        assert content.card_title(conn, word) == "甲丙 jiǎ"
        assert shares(cards["scene_read", "甲"], word) and shares(word, cards["scene_write", "丙"])
        assert not shares(cards["scene_read", "丁"], word) and not shares(cards["guest", "f-"], cards["scene_read", "甲"])
        assert shares(cards["guest", "f-"], cards["guest", "f-"])


def test_levels_progress_chips_per_kind(loaded):
    def levels():
        return {lv["number"]: lv for lv in loaded.get("/api/levels").json()}

    assert levels()[14]["by_kind"]["scene_read"]["progress"] == {"new": 2, "learning": 0, "review": 0, "mastered": 0}
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    answer_once(loaded, sid, CARDS_IN_CONTENT, rating=1)
    p = levels()[14]["by_kind"]["scene_read"]["progress"]
    assert p == {"new": 0, "learning": 2, "review": 0, "mastered": 0}


# ------------------------------------------------------------------ dashboard, round 3: new tiles
def answer_all(client, sid, rating, think_ms=None, limit=60):
    for _ in range(limit):
        nx = client.get(f"/api/sessions/{sid}/next").json()
        if not nx.get("card"):
            return
        client.post(f"/api/sessions/{sid}/answer", json={"card_id": nx["card"]["card_id"], "rating": rating, "think_ms": think_ms})


def test_hardest_characters_need_two_misses_and_new_this_week_ages_out(loaded):
    d = loaded.get("/api/dashboard").json()
    assert d["hardest"] == [] and d["new_this_week"] == {"total": 0, "items": []}
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    answer_once(loaded, sid, CARDS_IN_CONTENT, rating=1)  # one miss on each of a character's two cards
    loaded.clock.t += timedelta(minutes=15)
    answer_all(loaded, sid, rating=1)
    d = loaded.get("/api/dashboard").json()
    assert {h["hanzi"] for h in d["hardest"]} == {"甲", "丙"} and all(h["misses"] >= 2 for h in d["hardest"])
    assert d["new_this_week"]["total"] == 2 and {c["hanzi"] for c in d["new_this_week"]["items"]} == {"甲", "丙"}
    # its panel: all of them, as the tile has them, each with its pinyin, level and state
    panel = loaded.get("/api/activity/new-this-week").json()
    assert panel == d["new_this_week"] and all({"keyword", "pinyin", "level", "status"} <= set(c) for c in panel["items"])
    loaded.clock.t += timedelta(days=8)
    d = loaded.get("/api/dashboard").json()
    assert d["new_this_week"]["total"] == 0
    loaded.clock.t += timedelta(days=30)
    assert loaded.get("/api/dashboard").json()["hardest"] == []


def test_estimate_needs_twenty_timed_answers(loaded):
    assert loaded.get("/api/dashboard").json()["estimate_minutes"] is None
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    answer_once(loaded, sid, CARDS_IN_CONTENT, rating=1)  # no times sent
    assert loaded.get("/api/dashboard").json()["estimate_minutes"] is None
    loaded.clock.t += timedelta(minutes=15)
    answer_all(loaded, sid, rating=1, think_ms=4000, limit=20)
    loaded.clock.t += timedelta(minutes=15)
    d = loaded.get("/api/dashboard").json()
    left = d["goal"]["left"]
    assert left > 0 and d["estimate_minutes"] == max(1, round(left * 4000 / 60000))


def test_hardest_total_and_the_misses_filter_of_the_characters_list(loaded):
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    answer_once(loaded, sid, CARDS_IN_CONTENT, rating=1)
    d = loaded.get("/api/dashboard").json()
    assert d["hardest_total"] == 2
    rows = loaded.get("/api/content/characters").json()
    assert {r["hanzi"]: r["misses"] for r in rows} == {"甲": 2, "丙": 2, "丁": 0}
    assert [r["hanzi"] for r in loaded.get("/api/content/characters?min_misses=2").json()] == ["甲", "丙"]
    loaded.clock.t += timedelta(days=31)
    assert loaded.get("/api/dashboard").json()["hardest_total"] == 0
    assert all(r["misses"] == 0 for r in loaded.get("/api/content/characters").json())


def test_recent_sessions_carry_recalled_and_the_last_review(loaded):
    sid = post(loaded, "/api/sessions", {"mode": "new"})["session_id"]
    answer_once(loaded, sid, 4, rating=3)
    answer_once(loaded, sid, 2, rating=1)
    s = loaded.get("/api/sessions").json()[0]
    assert s["reviewed"] == 6 and s["recalled"] == 4 and s["last_review"]


# ------------------------------------------------------------------ settings: old defaults move to Sky after rain, once
def test_a_new_install_starts_on_sky_after_rain_and_follows_the_system(client):
    s = client.get("/api/settings").json()["settings"]
    assert (s["appearance_mode"], s["light_theme"], s["dark_theme"]) == ("system", "sky", "sky")


def _db_at_v8(path, rows):
    with closing(db.connect(path)) as c:
        db.init_db(c)
        for k, v in rows.items():
            c.execute("INSERT OR REPLACE INTO setting(key, value_json) VALUES (?, ?)", (k, json.dumps(v)))
        c.execute("PRAGMA user_version = 8")
        c.commit()


def test_old_default_themes_count_as_unset_and_follow_the_default(tmp_path):
    path = tmp_path / "v8.db"
    _db_at_v8(path, {"light_theme": "sky", "dark_theme": "dunhuang", "appearance_mode": "dark"})
    with closing(db.connect(path)) as c:
        db.init_db(c)
        s = get_settings(c)
        assert (s["light_theme"], s["dark_theme"], s["appearance_mode"]) == ("sky", "sky", "dark")
        assert db.schema_version(c) == db.SCHEMA_VERSION


def test_explicit_theme_choices_stay(tmp_path):
    path = tmp_path / "v8.db"
    _db_at_v8(path, {"light_theme": "ink", "dark_theme": "focus"})
    with closing(db.connect(path)) as c:
        db.init_db(c)
        s = get_settings(c)
        assert (s["light_theme"], s["dark_theme"]) == ("ink", "focus")


def test_a_database_from_v060_follows_the_default_or_keeps_its_choice(tmp_path):
    """v0.6.0 (schema 9 already) had another default, but stored only what was chosen: without a stored theme it is
    on Sky after rain, and a stored Xuan was a choice."""
    for rows, expected in (({}, ("sky", "sky")), ({"dark_theme": "xuan"}, ("sky", "xuan"))):
        path = tmp_path / f"v9-{len(rows)}.db"
        _db_at_v8(path, rows)
        with closing(db.connect(path)) as c:
            c.execute("PRAGMA user_version = 9")
            db.init_db(c)
            s = get_settings(c)
            assert (s["light_theme"], s["dark_theme"]) == expected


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


# ------------------------------------------------------------------ v0.6.1: row audio and the peek panel
def test_character_rows_carry_the_first_recording_for_the_play_button(loaded):
    rows = {r["hanzi"]: r for r in loaded.get("/api/content/characters").json()}
    cid = rows["甲"]["id"]
    assert rows["甲"]["audio_url"] is None  # no recording: the row's button is disabled
    with closing(db.connect()) as conn:
        conn.execute("INSERT INTO audio(character_id, path, label, source) VALUES (?, 'audio/b.mp3', 'b', 'user')", (cid,))
        conn.execute("INSERT INTO audio(character_id, path, label, source) VALUES (?, 'audio/c.mp3', 'c', 'user')", (cid,))
        conn.commit()
    rows = {r["hanzi"]: r for r in loaded.get("/api/content/characters").json()}
    assert rows["甲"]["audio_url"] == "/media/audio/b.mp3" and rows["甲"]["audio_count"] == 2
    assert "audio_path" not in rows["甲"]


def test_character_detail_has_ease_per_card_and_the_words_that_use_it(loaded):
    cid = next(r["id"] for r in loaded.get("/api/content/characters").json() if r["hanzi"] == "甲")
    assert post(loaded, "/api/content/words", {"text": "甲丙", "pinyin": "jiǎbǐng", "meaning": "First and third", "level": 14})
    ch = loaded.get(f"/api/content/characters/{cid}").json()
    assert all("ease" in c for c in ch["cards"])
    assert [(w["text"], w["meaning"]) for w in ch["words"]] == [("甲丙", "First and third")]
    assert set(ch["words"][0]) >= {"id", "pinyin", "level", "card_state", "card_suspended", "card_due_at"}


def test_suspending_the_card_in_review_names_it_and_the_next_card_counts_it_as_shown(loaded):
    """No answer was given for a card suspended in a review: the client says which card was on screen (`after`)."""
    c = loaded
    c.put("/api/settings", json={"new_per_day": 100})
    sid = post(c, "/api/sessions", {"mode": "new", "kinds": ["scene_read", "scene_write"]})["session_id"]
    post(c, f"/api/sessions/{sid}/answer", {"card_id": c.get(f"/api/sessions/{sid}/next").json()["card"]["card_id"], "rating": 4})
    write = c.get(f"/api/sessions/{sid}/next").json()
    assert write["card"]["kind"] == "scene_write" and write["spoiler"]
    res = post(c, f"/api/cards/{write['card']['card_id']}/suspend", {"suspended": True})
    assert res["title"] == "甲 jiǎ"
    after = c.get(f"/api/sessions/{sid}/next?after={write['card']['card_id']}").json()
    assert after["card"]["card_id"] != write["card"]["card_id"] and not after["spoiler"]
