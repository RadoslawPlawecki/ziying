"""The day panel of the Activity tile (/api/activity/day): one study day's answers, a row per card."""

from datetime import datetime, timedelta

from conftest import post

DAY = "2026-12-15"


def local(day, hour, minute=0):
    return datetime(2026, 12, day, hour, minute).astimezone()


def start(client):
    sid = post(client, "/api/sessions", {"mode": "new"})["session_id"]
    return sid, [client.get(f"/api/content/characters/{c['id']}").json()["cards"][0]["id"] for c in client.get("/api/content/characters").json()]


def rate(client, sid, card, rating, at):
    client.clock.t = at
    post(client, f"/api/sessions/{sid}/answer", {"card_id": card, "rating": rating})


def day(client, date=DAY):
    r = client.get("/api/activity/day", params={"date": date})
    assert r.status_code == 200, r.text
    return r.json()


def square(client, date=DAY):
    return next(d["count"] for d in client.get("/api/dashboard").json()["heatmap"] if d["date"] == date)


def test_a_row_per_card_the_most_incorrect_first(loaded):
    sid, (a, b, c) = start(loaded)
    at = local(15, 9)
    for i, (card, rating) in enumerate([(a, 3), (b, 1), (c, 1), (b, 1), (c, 3), (b, 3)]):
        rate(loaded, sid, card, rating, at + timedelta(minutes=20 * i))
    d = day(loaded)
    assert [(x["id"], x["first"], x["last"], x["answers"], x["incorrect"]) for x in d["cards"]] == [(b, 1, 3, 3, 2), (c, 1, 3, 2, 1), (a, 3, 3, 1, 0)]
    assert d["reviews"] == 6 == square(loaded) and d["recall"] == 0.5
    assert {"kind", "item_id", "item_key", "item_name"} <= set(d["cards"][0])
    # the same share as This week, where these are the only answers
    assert loaded.get("/api/dashboard").json()["week"]["current"]["recall"] == d["recall"]


def test_a_card_stands_under_incorrect_or_under_its_first_rating(loaded):
    sid, (a, b, c) = start(loaded)
    at = local(15, 9)
    for i, (card, rating) in enumerate([(a, 4), (b, 2), (c, 3), (c, 1), (b, 3)]):  # c was Good, then Incorrect
        rate(loaded, sid, card, rating, at + timedelta(minutes=20 * i))
    assert [(x["id"], x["group"], x["last"]) for x in day(loaded)["cards"]] == [(c, 1, 1), (b, 2, 3), (a, 4, 4)]


def test_the_day_is_the_study_day(loaded):
    sid, (a, b, c) = start(loaded)
    rate(loaded, sid, a, 3, local(15, 3, 59))  # still the 14th
    rate(loaded, sid, b, 3, local(15, 4, 0))
    rate(loaded, sid, c, 3, local(16, 3, 59))  # still the 15th
    loaded.clock.t = local(16, 12)
    assert [x["id"] for x in day(loaded)["cards"]] == [b, c]
    assert [x["id"] for x in day(loaded, "2026-12-14")["cards"]] == [a]
    assert day(loaded, "2026-12-16") == {"date": "2026-12-16", "reviews": 0, "recall": None, "cards": []}
    for d in ("2026-12-14", DAY, "2026-12-16"):
        assert day(loaded, d)["reviews"] == square(loaded, d)
    assert loaded.get("/api/activity/day", params={"date": "yesterday"}).status_code == 422


def test_a_changed_rating_counts_once_and_a_deleted_item_not_at_all(loaded):
    sid, (a, b, _) = start(loaded)
    rate(loaded, sid, a, 1, local(15, 9))
    rate(loaded, sid, b, 3, local(15, 10))
    post(loaded, f"/api/sessions/{sid}/end", {})
    answer = next(c for c in loaded.get(f"/api/sessions/{sid}/summary").json()["cards"] if c["card_id"] == a)["answers"][0]["id"]
    r = loaded.post(f"/api/sessions/{sid}/answers/{answer}/rating", json={"rating": 3})
    assert r.status_code == 200, r.text
    d = day(loaded)
    assert (d["reviews"], d["recall"], [x["first"] for x in d["cards"]]) == (2, 1.0, [3, 3])
    # deleting takes the answers out of the log, so the square, the count and the share all change together
    char = next(x for x in d["cards"] if x["id"] == b)["item_id"]
    assert loaded.delete(f"/api/content/characters/{char}").status_code == 200
    d = day(loaded)
    assert (d["reviews"], [x["id"] for x in d["cards"]]) == (1, [a]) and square(loaded) == 1
