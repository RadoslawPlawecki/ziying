"""Levels and level-scoped sessions; today's goal (every due card), streaks, mastery, heatmap and milestones."""

from contextlib import closing
from datetime import UTC, datetime

import pytest
from conftest import drain, post, upload

GUESTS = [{"initial": "x-", "name": "Guest X"}]
PLACES = [{"final": "-a", "name": "Place A", "spots": [{"tone": 1, "name": "Spot one"}]}]
OBJECTS = [{"glyph": "口", "meaning": "Mouth"}]
LEVELLED = {
    "guests": GUESTS,
    "places": PLACES,
    "objects": OBJECTS,
    "characters": [
        {
            "hanzi": h,
            "keyword": f"Keyword {h}",
            "pinyin": "ā",
            "tone": 1,
            "level": lvl,
            "order": i,
            "guest": "x-",
            "place": "-a",
            "objects": ["口"],
            "scene": "S",
        }
        for i, (h, lvl) in enumerate([("一", 1), ("二", 1), ("三", 2), ("四", 2), ("五", 3), ("六", 4)])
    ],
}


def scene_levels(client, scope, mode="new"):
    sid = post(client, "/api/sessions", {"mode": mode, "kinds": ["scene_read"], **scope})["session_id"]
    return [c["level"] for c in drain(client, sid)]


# ------------------------------------------------------------------ 9. levels
def test_sessions_scoped_to_a_level_a_range_and_up_to_n(client):
    assert upload(client, LEVELLED, dry_run=False)["applied"]
    client.put("/api/settings", json={"introduce_lowest_level_first": False, "new_per_day": 100})
    assert set(scene_levels(client, {"level": 2})) == {2}
    assert set(scene_levels(client, {"level_from": 3, "level_to": 4})) == {3, 4}
    assert set(scene_levels(client, {"up_to": 1})) == {1}
    levels = {lv["number"]: lv for lv in client.get("/api/levels").json()}
    assert sorted(levels) == [1, 2, 3, 4] and levels[2]["characters"] == 2
    assert levels[2]["cards"] == {"scene_read": 2, "scene_write": 2}
    assert levels[2]["states"]["young"] == 2 and levels[2]["states"]["new"] == 2
    assert levels[1]["cards"]["guest"] == 1  # the shared guest belongs to the lowest level that uses it
    lv = client.put("/api/levels/2", json={"title": "Second"}).json()
    assert lv["title"] == "Second"
    # the dashboard knows the levels for its pickers
    assert client.get("/api/dashboard").json()["levels"] == [1, 2, 3, 4]


def test_a_finished_level_offers_nothing_to_review(client):
    """The Levels page switches its review buttons off when a session would have no card to show."""
    assert upload(client, LEVELLED, dry_run=False)["applied"]
    client.put("/api/settings", json={"introduce_lowest_level_first": False, "new_per_day": 100})
    levels = {lv["number"]: lv for lv in client.get("/api/levels").json()}
    assert levels[1]["available"] == levels[1]["cards_total"] == 7  # all new, within today's limit
    assert levels[2]["available_up_to"] == levels[1]["available"] + levels[2]["available"]
    sid = post(client, "/api/sessions", {"mode": "due", "level": 1})["session_id"]
    drain(client, sid, rating=4)  # Too easy: every card goes to review, due in days
    levels = {lv["number"]: lv for lv in client.get("/api/levels").json()}
    assert levels[1]["available"] == 0 and levels[1]["due_today"] == 0
    assert all(k["available"] == 0 for k in levels[1]["by_kind"].values())
    assert levels[2]["available"] > 0 and levels[2]["available_up_to"] == levels[2]["available"]
    # and a session for it really is empty
    sid = post(client, "/api/sessions", {"mode": "due", "level": 1})["session_id"]
    assert client.get(f"/api/sessions/{sid}/next").json()["done"]
    # the daily limit counts too: no new cards left today means nothing to start
    client.put("/api/settings", json={"new_per_day": 0})
    assert client.get("/api/levels").json()[1]["available"] == 0


def test_new_cards_come_level_by_level_and_in_lesson_order(client):
    assert upload(client, LEVELLED, dry_run=False)["applied"]
    client.put("/api/settings", json={"new_per_day": 100})
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    first = client.get(f"/api/sessions/{sid}/next").json()
    assert first["counts"]["new"] == 7  # only level 1: guest, place, object, 2 x read + write
    order = [(c["level"], c["kind"]) for c in drain(client, sid)]
    assert [lvl for lvl, _ in order] == sorted(lvl for lvl, _ in order)  # level N+1 waits until N has no new cards
    assert [k for _, k in order[:4]] == ["guest", "place", "object", "scene_read"]
    assert client.get("/api/levels").json()[0]["states"]["new"] == 0


def test_level_by_level_applies_within_the_session_scope(client):
    assert upload(client, LEVELLED, dry_run=False)["applied"]
    sid = post(client, "/api/sessions", {"mode": "new", "kinds": ["scene_read"], "level_from": 2, "level_to": 3})["session_id"]
    assert client.get(f"/api/sessions/{sid}/next").json()["counts"]["new"] == 2  # level 2 first, not level 1
    client.put("/api/settings", json={"introduce_lowest_level_first": False})
    assert client.get(f"/api/sessions/{sid}/next").json()["counts"]["new"] == 3  # off: any level in scope


# ------------------------------------------------------------------ 10. progress
def local(y, m, d, h, mi=0):
    return datetime(y, m, d, h, mi).astimezone()


def add_reviews(client, times, card_id=1):
    from ziying import db

    conn = db.connect()
    for t in times:
        conn.execute(
            "INSERT INTO review_log(card_id, reviewed_at, rating, state_before_json, state_after_json, scheduler, "
            "scheduler_version, params_hash) VALUES (?, ?, 3, '{}', '{}', 'sm2-steps', '1', 'h')",
            (card_id, t.astimezone(UTC).isoformat()),
        )
    conn.close()


def test_streak_counts_across_study_day_boundaries_and_breaks_on_a_missed_day(loaded):
    client = loaded
    client.put("/api/settings", json={"day_start_hour": 4})
    add_reviews(
        client,
        [
            local(2026, 12, 1, 10),
            local(2026, 12, 3, 2),  # 02:00 still belongs to the study day of 2 December
            local(2026, 12, 3, 12),
        ],
    )
    client.clock.t = local(2026, 12, 3, 15)
    d = client.get("/api/dashboard").json()
    assert d["streak"] == {"current": 3, "longest": 3}
    client.clock.t = local(2026, 12, 4, 13)  # nothing reviewed today yet: the streak still stands on yesterday
    assert client.get("/api/dashboard").json()["streak"]["current"] == 3
    client.clock.t = local(2026, 12, 5, 13)  # 4 December was missed
    assert client.get("/api/dashboard").json()["streak"] == {"current": 0, "longest": 3}
    add_reviews(client, [local(2026, 12, 5, 9), local(2026, 12, 5, 10)])  # one review is enough for a day
    d = client.get("/api/dashboard").json()
    assert d["streak"] == {"current": 1, "longest": 3}
    assert d["goal"]["done"] == 2


def test_heatmap_matches_the_review_log(loaded):
    client = loaded
    client.put("/api/settings", json={"day_start_hour": 4})
    add_reviews(client, [local(2026, 12, 1, 10)] * 3 + [local(2026, 11, 20, 8)] + [local(2026, 7, 1, 8)])
    client.clock.t = local(2026, 12, 6, 12)
    heat = client.get("/api/dashboard").json()["heatmap"]
    assert len(heat) == 16 * 7 and heat[-1]["date"] == "2026-12-06"
    days = {h["date"]: h["count"] for h in heat}
    assert days["2026-12-01"] == 3 and days["2026-11-20"] == 1 and sum(days.values()) == 4  # July is outside 16 weeks


def set_cards(client, hanzi, interval, state="review"):
    from ziying import db

    conn = db.connect()
    conn.execute(
        "UPDATE card SET state = ?, interval_days = ?, last_reviewed_at = ? WHERE character_id = (SELECT id FROM character WHERE hanzi = ?)",
        (state, interval, client.clock.t.isoformat(), hanzi),
    )
    conn.close()


def end_session(client):
    sid = post(client, "/api/sessions", {})["session_id"]
    return post(client, f"/api/sessions/{sid}/end", {})


def test_mastered_count_follows_the_definition(loaded):
    client = loaded
    set_cards(client, "甲", 25)
    set_cards(client, "丙", 20)
    end_session(client)
    m = client.get("/api/dashboard").json()["mastered"]
    assert m["total"] == 1 and m["this_week"] == 1
    assert {"level": 14, "mastered": 1, "characters": 2} in m["per_level"]
    client.put("/api/settings", json={"mastered_interval_days": 14})
    assert client.get("/api/dashboard").json()["mastered"]["total"] == 2
    set_cards(client, "甲", 25, state="relearning")  # every card must be in review
    end_session(client)
    assert client.get("/api/dashboard").json()["mastered"]["total"] == 1
    levels = {lv["number"]: lv for lv in client.get("/api/levels").json()}
    assert levels[14]["mastered"] == 1 and levels[14]["characters"] == 2


def test_each_milestone_fires_exactly_once(loaded):
    client = loaded
    add_reviews(client, [local(2026, 11, 29 + i, 10) if i < 2 else local(2026, 12, i - 1, 10) for i in range(7)])
    client.clock.t = local(2026, 12, 5, 12)
    set_cards(client, "丁", 30)  # level 15 has one character: fully mastered
    first = end_session(client)["new_milestones"]
    assert {m["key"] for m in first} == {"streak-7", "level-15"}
    assert {m["title"] for m in first} == {"7-day streak", "Level 15 fully mastered"}
    assert end_session(client)["new_milestones"] == []  # never twice
    listed = client.get("/api/dashboard").json()["milestones"]
    assert {m["key"] for m in listed} == {"streak-7", "level-15"} and not any(m["dismissed"] for m in listed)
    client.post("/api/milestones/streak-7/dismiss")
    assert {m["key"]: m["dismissed"] for m in client.get("/api/dashboard").json()["milestones"]}["streak-7"] is True
    # a 100-mastered milestone needs 100 characters: not reached here
    assert all(not m["key"].startswith("mastered-") for m in listed)


def test_dashboard_has_goal_and_new_cards_today(loaded):
    client = loaded
    d = client.get("/api/dashboard").json()
    left = lambda d: d["due_review"] + d["learning"] + d["new_today"] + d["new_words_today"]  # noqa: E731
    assert d["goal"] == {"done": 0, "left": left(d)} and d["goal"]["left"] > 0
    assert d["new_today"] == 10 and d["needs_attention"] == 0 and d["paused"] == 0
    sid = post(client, "/api/sessions", {})["session_id"]
    c = client.get(f"/api/sessions/{sid}/next").json()["card"]
    post(client, f"/api/sessions/{sid}/answer", {"card_id": c["card_id"], "rating": 3})
    d = client.get("/api/dashboard").json()
    assert d["goal"] == {"done": 1, "left": left(d)} and d["new_introduced_today"] == 1
    assert sum(h["count"] for h in d["heatmap"]) == 1


def test_points_follow_the_ratings(loaded):
    client = loaded
    """Each review earns 1-4 points by its rating: they shade the heatmap's days (no number shows them)."""
    from ziying import reviews

    assert reviews.POINTS == {1: 1, 2: 2, 3: 3, 4: 4}
    sid = client.post("/api/sessions", json={}).json()["session_id"]
    ratings = [1, 3, 4]
    for rating in ratings:
        card = client.get(f"/api/sessions/{sid}/next").json()["card"]
        if card is None:
            break
        client.post(f"/api/sessions/{sid}/answer", json={"card_id": card["card_id"], "rating": rating})
    done = client.get(f"/api/sessions/{sid}/summary").json()
    expected = sum(int(r) for r, n in done["counts"].items() for _ in range(n))
    assert done["reviewed"] > 0 and done["points"] == expected
    d = client.get("/api/dashboard").json()
    assert "points_today" not in d and "points_total" not in d
    assert d["heatmap"][-1]["points"] == expected and d["heatmap"][-1]["count"] == done["reviewed"]
    assert all(day["points"] == 0 for day in d["heatmap"][:-1])


def test_reset_progress_keeps_content(loaded):
    client = loaded
    from ziying import db, reviews

    sid = client.post("/api/sessions", json={}).json()["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    client.post(f"/api/sessions/{sid}/answer", json={"card_id": card["card_id"], "rating": 3})
    conn = db.connect()
    try:
        before = conn.execute("SELECT COUNT(*) FROM character").fetchone()[0]
        r = reviews.reset_progress(conn)
        assert r["reviews"] == 1
        assert conn.execute("SELECT COUNT(*) FROM review_log").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM session").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM card WHERE state != 'new' OR reps != 0").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM character").fetchone()[0] == before
    finally:
        conn.close()


def test_reset_progress_in_the_app_needs_the_phrase_and_makes_a_backup(loaded):
    client = loaded
    sid = client.post("/api/sessions", json={}).json()["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    client.post(f"/api/sessions/{sid}/answer", json={"card_id": card["card_id"], "rating": 3})
    before = client.get("/api/progress").json()
    assert before["reviews"] == 1 and before["cards_started"] == 1 and before["phrase"] == "reset progress"
    for wrong in ({}, {"phrase": ""}, {"phrase": "reset"}, {"confirm": True}):
        assert client.post("/api/progress/reset", json=wrong).status_code == 400
    assert client.get("/api/progress").json()["reviews"] == 1  # nothing was cleared
    r = client.post("/api/progress/reset", json={"phrase": "Reset progress "}).json()
    assert r["reviews"] == 1 and r["backup"].startswith("ziying-before-reset-progress-")
    assert any(b["name"] == r["backup"] for b in client.get("/api/backups").json()["backups"])
    after = client.get("/api/progress").json()
    assert (after["reviews"], after["sessions"], after["cards_started"]) == (0, 0, 0)
    assert after["cards"] == before["cards"]


def test_levels_break_cards_down_by_type(loaded):
    rows = loaded.get("/api/levels").json()
    assert rows
    for lvl in rows:
        assert lvl["cards_total"] == sum(lvl["cards"].values()) == sum(k["cards_total"] for k in lvl["by_kind"].values())
        assert lvl["due_today"] == sum(k["due_today"] for k in lvl["by_kind"].values())
        for kind, k in lvl["by_kind"].items():
            assert k["cards_total"] == lvl["cards"][kind] == sum(k["states"].values())


@pytest.mark.parametrize("settings", ({}, {"introduce_lowest_level_first": False}, {"new_per_day": 1, "new_words_per_day": 1}, {"new_per_day": 0}))
def test_levels_say_what_a_session_of_them_would_give(client, settings):
    """One scan of the cards gives the numbers of every level, "up to" and card type: each is the one queue_counts() has for it."""
    from ziying import db, reviews
    from ziying.settings import get_settings

    words = [{"text": t, "pinyin": "ā ā", "meaning": f"Meaning {t}", "level": n} for t, n in (("一二", 1), ("三四", 3))]
    assert upload(client, {**LEVELLED, "words": words}, dry_run=False)["applied"]
    client.put("/api/settings", json={"word_unlock": "introduced", **settings})
    for answers in (0, 4):
        sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
        for _ in range(answers):  # some of today's new cards are used up, and a few are in learning
            card = client.get(f"/api/sessions/{sid}/next").json().get("card")
            if card:
                post(client, f"/api/sessions/{sid}/answer", {"card_id": card["card_id"], "rating": 3})
        with closing(db.connect()) as c:
            # due, learning with a step ahead, paused, and new ones left in several levels
            c.execute("UPDATE card SET state = 'review', interval_days = 5, due_at = '2000-01-01T00:00:00+00:00' WHERE id % 5 = 0")
            c.execute("UPDATE card SET suspended = 1 WHERE id % 7 = 0")
            stored, now = get_settings(c), client.clock()

            def session(**scope):
                n = reviews.queue_counts(c, {"mode": "due", **scope}, stored, now)
                return n["learning"] + n["review"] + n["new"], n["learning"] + n["review"]

            levels = reviews.levels_overview(c, now)
            assert len(levels) == 4 and any(lv["due_now"] for lv in levels)
            if not answers:  # new ones are among them, unless there are none a day
                assert any(lv["available"] > lv["due_now"] for lv in levels) == (settings.get("new_per_day") != 0)
            for lv in levels:
                n = lv["number"]
                assert (lv["available"], lv["due_now"]) == session(level=n), n
                assert lv["available_up_to"] == session(up_to=n)[0], n
                for kind, k in lv["by_kind"].items():
                    assert (k["available"], k["due_now"]) == session(level=n, kinds=[kind]), (n, kind)


def test_no_daily_review_cap_and_old_goal_settings_are_ignored(loaded):
    """Every due card is the goal: there is no reviews-per-day cap and no daily goal setting any more.
    An older client sending them is not refused; the values are not stored."""
    client = loaded
    r = client.put("/api/settings", json={"reviews_per_day": 1, "daily_goal": 3, "new_per_day": 10})
    assert r.status_code == 200
    s = client.get("/api/settings").json()["settings"]
    assert "reviews_per_day" not in s and "daily_goal" not in s
    from ziying import db

    conn = db.connect()
    conn.execute("UPDATE card SET state = 'review', interval_days = 5, due_at = '2000-01-01T00:00:00+00:00'")
    conn.close()
    sid = post(client, "/api/sessions", {"mode": "overdue"})["session_id"]
    counts = client.get(f"/api/sessions/{sid}/next").json()["counts"]
    assert counts["review"] > 1


def test_forecast_range_is_chosen_by_the_user(loaded):
    client = loaded
    assert len(client.get("/api/dashboard").json()["forecast"]) == 14
    for n in (7, 30, 84):
        days = client.get(f"/api/forecast?days={n}").json()
        assert len(days) == n and days[0]["count"] >= 0
        assert days == sorted(days, key=lambda d: d["date"])
    assert client.get("/api/forecast?days=0").status_code == 400
    assert client.get("/api/forecast?days=400").status_code == 400


def test_a_forecast_day_lists_the_cards_it_counts(loaded):
    """Clicking a day of Next N days lists the review cards forecast() counts for it, with what they are about."""
    from ziying import db

    client = loaded
    conn = db.connect()
    conn.execute("UPDATE card SET state = 'review', interval_days = 5, due_at = '2000-01-01T00:00:00+00:00' WHERE kind IN ('scene_read', 'guest')")
    conn.close()
    days = client.get("/api/forecast?days=7").json()
    today = client.get("/api/forecast/day?offset=0").json()
    assert today["date"] == days[0]["date"] and len(today["cards"]) == days[0]["count"] > 0
    kinds = {c["kind"] for c in today["cards"]}
    assert kinds == {"scene_read", "guest"}
    assert all(c["item_id"] and c["item_key"] for c in today["cards"])
    later = client.get("/api/forecast/day?offset=3").json()
    assert later["date"] == days[3]["date"] and later["cards"] == []


def test_activity_stats_recall_and_median_answer_time(loaded):
    client = loaded
    assert client.get("/api/dashboard").json()["activity"] == {"days": 30, "answers": 0, "recall": None, "median_think_ms": None}
    sid = post(client, "/api/sessions", {})["session_id"]
    for rating, think in ((1, 9000), (3, 2000), (4, 1000), (2, 4000)):
        c = client.get(f"/api/sessions/{sid}/next").json()["card"]
        post(client, f"/api/sessions/{sid}/answer", {"card_id": c["card_id"], "rating": rating, "think_ms": think})
    a = client.get("/api/dashboard").json()["activity"]
    assert a["answers"] == 4 and a["recall"] == 0.75  # everything but Incorrect counts as recalled
    assert a["median_think_ms"] == 3000  # (2000 + 4000) / 2: the 9 s pause does not pull it up


def test_mastered_characters_stay_in_review(loaded):
    """Mastery is a statistic only: a mastered character's cards still come up when they are due."""
    from ziying import db

    client = loaded
    set_cards(client, "甲", 30)
    end_session(client)
    assert client.get("/api/dashboard").json()["mastered"]["total"] >= 1
    conn = db.connect()
    ids = {
        r[0]
        for r in conn.execute(
            "UPDATE card SET due_at = '2000-01-01T00:00:00+00:00' WHERE character_id = (SELECT id FROM character WHERE hanzi = '甲') RETURNING id"
        )
    }
    conn.close()
    sid = post(client, "/api/sessions", {"mode": "overdue"})["session_id"]
    seen = set()
    for _ in range(len(ids) + 5):
        n = client.get(f"/api/sessions/{sid}/next").json()
        if n["done"]:
            break
        seen.add(n["card"]["card_id"])
        post(client, f"/api/sessions/{sid}/answer", {"card_id": n["card"]["card_id"], "rating": 3})
    assert ids and ids <= seen


def test_progress_has_a_row_per_kind_matching_the_sidebar(loaded):
    """Progress: characters, words, guests, places and objects, each as many as the sidebar counts, split into
    learning, in review and mastered (a single card mastered at mastered_interval_days, as a character's cards) and
    new for the rest."""
    from contextlib import closing

    from ziying import db

    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    for rating in (1, 4, 4):
        nx = client.get(f"/api/sessions/{sid}/next").json()["card"]
        post(client, f"/api/sessions/{sid}/answer", {"card_id": nx["card_id"], "rating": rating})
    with closing(db.connect()) as conn:
        cid = conn.execute("SELECT id FROM card WHERE state = 'review' ORDER BY id LIMIT 1").fetchone()[0]
        conn.execute("UPDATE card SET interval_days = 21 WHERE id = ?", (cid,))
        cards = {
            k: conn.execute("SELECT state, interval_days, suspended FROM card WHERE kind = ?", (k,)).fetchall()
            for k in ("guest", "place", "object", "word_read")
        }
    side = client.get("/api/sidebar").json()
    rows = {r["kind"]: r for r in client.get("/api/dashboard").json()["progress"]}
    assert list(rows) == ["characters", "words", "guests", "places", "objects"]
    for kind, r in rows.items():
        assert r["total"] == side[kind] and r["new"] + r["learning"] + r["review"] + r["mastered"] == r["total"] and r["new"] >= 0
    for kind, card_kind in (("guests", "guest"), ("places", "place"), ("objects", "object"), ("words", "word_read")):
        active = [c for c in cards[card_kind] if not c[2]]
        assert rows[kind]["learning"] == sum(c[0] in ("learning", "relearning") for c in active)
        assert rows[kind]["review"] == sum(c[0] == "review" and (c[1] or 0) < 21 for c in active)
        assert rows[kind]["mastered"] == sum(c[0] == "review" and (c[1] or 0) >= 21 for c in active)
    assert sum(r["learning"] + r["review"] + r["mastered"] for r in rows.values()) >= 2


# ------------------------------------------------------------------ one status for Progress and the lists
def test_progress_counts_per_state_equal_the_list_statuses_per_kind(loaded):
    """A guest, place, object or word is mastered by a character's rule: its card in review at
    mastered_interval_days (21) or more. Progress counts exactly the statuses the lists show and filter."""
    from contextlib import closing

    from ziying import db

    with closing(db.connect(loaded.home / "ziying.db")) as c:
        guests = [r[0] for r in c.execute("SELECT id FROM card WHERE kind = 'guest' ORDER BY id")]
        objects = [r[0] for r in c.execute("SELECT id FROM card WHERE kind = 'object' ORDER BY id")]
        words = [r[0] for r in c.execute("SELECT id FROM card WHERE kind = 'word_read' ORDER BY id")]
        places = [r[0] for r in c.execute("SELECT id FROM card WHERE kind = 'place' ORDER BY id")]
        assert len(guests) >= 2 and len(objects) >= 2 and places
        set_card = "UPDATE card SET state = ?, interval_days = ?, introduced_at = '2026-01-01T00:00:00+00:00' WHERE id = ?"
        c.execute(set_card, ("review", 30, guests[0]))  # mastered
        c.execute(set_card, ("review", 21, guests[1]))  # mastered, at the threshold
        c.execute(set_card, ("review", 5, places[0]))  # in review
        c.execute(set_card, ("learning", 0, objects[0]))
        c.execute(set_card, ("review", 25, objects[1]))
        c.execute("UPDATE card SET suspended = 1 WHERE id = ?", (objects[1],))  # suspended: not mastered
        if words:
            c.execute(set_card, ("review", 40, words[0]))
    progress = {p["kind"]: p for p in loaded.get("/api/dashboard").json()["progress"]}
    lists = {k: [r["status"] for r in loaded.get(f"/api/content/{k}").json()] for k in ("characters", "words", "guests", "places", "objects")}
    for kind, statuses in lists.items():
        p = progress[kind]
        assert [p["learning"], p["review"], p["mastered"], p["total"]] == [
            statuses.count("learning"),
            statuses.count("review"),
            statuses.count("mastered"),
            len(statuses),
        ], kind
    assert progress["guests"]["mastered"] == 2 and progress["places"]["review"] >= 1
    assert progress["objects"]["mastered"] == 0 and "suspended" in lists["objects"]
    # one item's own route says the same
    g = loaded.get("/api/content/guests").json()
    mastered = [r for r in g if r["status"] == "mastered"]
    assert loaded.get(f"/api/content/guests/{mastered[0]['id']}").json()["status"] == "mastered"
