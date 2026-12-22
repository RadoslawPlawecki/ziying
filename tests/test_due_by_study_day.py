"""A card in review is due from the start of its due study day (day_start_hour), compared by study day; a learning
step keeps its exact time. One due count everywhere (reviews.due_count). Due dates written under another day start
move to the current one: migrate_to_v11() for existing cards, and a change of day_start_hour."""
from contextlib import closing
from datetime import datetime, timedelta, timezone

from conftest import post

from ziying import db, reviews
from ziying.content import iso
from ziying.scheduler import CardState, Rating, ReviewContext, make_scheduler

CET = timezone(timedelta(hours=1))


def answer(client, sid, rating):
    nx = client.get(f"/api/sessions/{sid}/next").json()
    assert nx.get("card"), nx
    post(client, f"/api/sessions/{sid}/answer", {"card_id": nx["card"]["card_id"], "rating": rating})
    return nx["card"]


def due_dates(conn):
    return {r[0]: r[1] for r in conn.execute("SELECT id, due_at FROM card WHERE state = 'review' ORDER BY id")}


# ------------------------------------------------------------------ the scheduler
def test_a_card_reviewed_yesterday_at_14_with_a_one_day_interval_is_due_today_at_04():
    s = make_scheduler("sm2-steps", {"fuzz": 0})
    yesterday = datetime(2026, 12, 21, 14, 0, tzinfo=CET)
    learning = CardState(state="learning", step=0, due_at=yesterday)
    after = s.apply(learning, Rating.GOOD, ReviewContext(now=yesterday, card_id=1, day_start_hour=4, tz=CET))
    assert (after.state, after.interval_days) == ("review", 1)
    assert after.due_at == datetime(2026, 12, 22, 4, 0, tzinfo=CET)


def test_a_learning_step_of_5_minutes_is_due_exactly_5_minutes_later():
    s = make_scheduler("sm2-steps", {"learning_steps_minutes": [5], "fuzz": 0})
    now = datetime(2026, 12, 22, 14, 7, 31, tzinfo=CET)
    after = s.apply(CardState(), Rating.INCORRECT, ReviewContext(now=now, card_id=1, day_start_hour=4, tz=CET))
    assert after.state == "learning" and after.due_at == now + timedelta(minutes=5)


# ------------------------------------------------------------------ the boundary and the shared count
def test_a_card_due_tomorrow_is_not_due_at_0359_and_is_due_at_0400(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    for _ in range(3):
        answer(client, sid, 4)  # Too easy: in review at once
    settings = {"day_start_hour": 4}
    tomorrow = reviews.study_day_start(settings, client.clock.t) + timedelta(days=1)
    with closing(db.connect()) as conn:
        n = conn.execute("UPDATE card SET due_at = ? WHERE state = 'review'", (iso(tomorrow),)).rowcount
    assert n == 3

    def seen():
        dash = client.get("/api/dashboard").json()
        sid = post(client, "/api/sessions", {"mode": "due", "kinds": ["guest", "place", "object", "scene_read", "scene_write"]})["session_id"]
        counts = client.get(f"/api/sessions/{sid}/next").json()["counts"]
        return client.get("/api/sidebar").json()["due"], dash["due_now"], dash["forecast"][0]["count"], counts["review"]

    client.clock.t = tomorrow - timedelta(minutes=1)
    assert seen() == (0, 0, 0, 0)
    client.clock.t = tomorrow
    assert seen() == (3, 3, 3, 3)


def test_one_due_count_everywhere(loaded):
    """The sidebar and bottom bar badge, Today, the forecast's today bar and its day panel, a review session and
    Levels show one number: reviews due by study day and learning cards whose step has passed."""
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    answer(client, sid, 1)  # Incorrect: in learning, its 5-minute step not passed yet
    t = client.clock.t
    today = reviews.study_day_start({"day_start_hour": 4}, t)
    with closing(db.connect()) as conn:
        ids = [r[0] for r in conn.execute("SELECT id FROM card WHERE state = 'new' ORDER BY id LIMIT 4")]
        # overdue, due today (from its day start), due today at a stale earlier anchor, due tomorrow
        for cid, at in zip(ids, [today - timedelta(days=2), today, today + timedelta(hours=22), today + timedelta(days=1)]):
            conn.execute("UPDATE card SET state = 'review', interval_days = 3, due_at = ? WHERE id = ?", (iso(at), cid))

    def everywhere():
        dash = client.get("/api/dashboard").json()
        sid = post(client, "/api/sessions", {"mode": "due"})["session_id"]
        counts = client.get(f"/api/sessions/{sid}/next").json()["counts"]
        return {
            "sidebar": client.get("/api/sidebar").json()["due"],
            "today": dash["due_now"],
            "by_kind": sum(k["due"] for k in dash["by_kind"].values()),
            "chart": client.get("/api/forecast?days=7").json()[0]["count"],
            "day panel": len(client.get("/api/forecast/day?offset=0").json()["cards"]),
            "session": counts["learning"] + counts["review"],
            "levels": sum(lv["due_now"] for lv in client.get("/api/levels").json()),
        }

    assert set(everywhere().values()) == {3}  # the learning card waits; the card due tomorrow is not due
    assert "due_today" not in client.get("/api/dashboard").json() and "now" not in client.get("/api/forecast?days=7").json()[0]
    client.clock.t = t + timedelta(minutes=5)
    assert set(everywhere().values()) == {4}  # its step has passed


# ------------------------------------------------------------------ existing cards
def _reviewed_under_day_start_3(client):
    """Cards reviewed while the day started at 03:00: their due dates sit at 03:00, an hour before today's 04:00."""
    client.put("/api/settings", json={"day_start_hour": 3})
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    for rating in (4, 4, 3, 4):
        answer(client, sid, rating)
    with closing(db.connect()) as conn:
        conn.execute("UPDATE setting SET value_json = '4' WHERE key = 'day_start_hour'")  # changed behind the app's back
        conn.execute("PRAGMA user_version = 10")
        stale = due_dates(conn)
        log = [tuple(r) for r in conn.execute("SELECT * FROM review_log ORDER BY id")]
    assert stale and all(datetime.fromisoformat(d).astimezone().hour == 3 for d in stale.values())
    return stale, log


def test_the_migration_moves_due_dates_to_the_day_start_and_rebuild_agrees(loaded):
    stale, log = _reviewed_under_day_start_3(loaded)
    for version in (10, 10, None):  # the upgrade, the same step again, and a plain start
        with closing(db.connect()) as conn:
            if version:
                conn.execute(f"PRAGMA user_version = {version}")
            db.init_db(conn)
            assert db.schema_version(conn) == db.SCHEMA_VERSION == 12
            moved = due_dates(conn)
            assert moved.keys() == stale.keys()
            assert all(datetime.fromisoformat(d).astimezone().hour == 4 for d in moved.values())
            assert all(datetime.fromisoformat(moved[k]) - datetime.fromisoformat(stale[k]) == timedelta(hours=1) for k in stale)
            assert [tuple(r) for r in conn.execute("SELECT * FROM review_log ORDER BY id")] == log  # untouched
    with closing(db.connect()) as conn:
        reviews.rebuild(conn)
        assert due_dates(conn) == moved


def test_changing_the_day_start_moves_the_due_dates(loaded):
    client = loaded
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    for _ in range(2):
        answer(client, sid, 4)
    with closing(db.connect()) as conn:
        before = due_dates(conn)
    assert all(datetime.fromisoformat(d).astimezone().hour == 4 for d in before.values())
    client.put("/api/settings", json={"day_start_hour": 6})
    with closing(db.connect()) as conn:
        after = due_dates(conn)
        assert all(datetime.fromisoformat(after[k]) - datetime.fromisoformat(before[k]) == timedelta(hours=2) for k in before)
        reviews.rebuild(conn)
        assert due_dates(conn) == after
