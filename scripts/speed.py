"""How fast is the app with a large collection? A made-up one of 1,000 characters, 500 words and 20,000 answers in a temporary folder, and
the median of 5 runs of what a page waits for. A report for the nightly run, no limits yet.

    uv run python scripts/speed.py [--characters 1000] [--words 500] [--answers 20000]
"""

from __future__ import annotations

import argparse
import os
import random
import statistics
import sys
import tempfile
import time
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
RUNS = 5


def hsk(name: str) -> list[str]:
    rows = (ROOT / "src/ziying/hsk2025" / name).read_text(encoding="utf-8").splitlines()
    return [x.split("\t")[0] for x in rows if x and not x.startswith("#")][1:]


def fill(client, characters: int, words: int, answers: int) -> None:
    """The collection through the import and the API, its answers over the last half year, replayed by the app's own scheduler."""
    from ziying import db, reviews

    chosen = [h for h in hsk("characters.tsv") if len(h) == 1][:characters]
    guests, places, glyphs = ["b-", "d-", "l-", "zh-"], ["-a", "-ang", "-ei", "-u"], ["口", "木", "日", "月", "人"]
    content = {
        "format": "ziying-content/1",
        "guests": [{"initial": g, "name": f"Guest {i + 1}"} for i, g in enumerate(guests)],
        "places": [{"final": p, "name": f"Place {i + 1}", "spots": [{"tone": t, "name": f"Spot {t}"} for t in range(1, 6)]} for i, p in enumerate(places)],
        "objects": [{"glyph": g, "meaning": f"Object {i + 1}"} for i, g in enumerate(glyphs)],
        "characters": [
            {
                "hanzi": h,
                "keyword": f"Keyword {i + 1}",
                "pinyin": "bā",
                "tone": 1,
                "level": i // 25 + 1,
                "order": i + 1,
                "guest": guests[i % 4],
                "place": places[i % 4],
                "objects": [glyphs[i % 5]],
                "scene": f"Scene {i + 1}.",
            }
            for i, h in enumerate(chosen)
        ],
    }
    import json

    done = client.post("/api/import", files={"file": ("speed.json", json.dumps(content))}, data={"dry_run": "false"}).json()
    if not done.get("applied"):
        raise SystemExit(f"Stopped: the import failed: {str(done.get('errors'))[:300]}")
    have, added = set(chosen), 0
    for w in hsk("words.tsv"):
        if added == words:
            break
        if len(w) > 1 and set(w) <= have:
            r = client.post("/api/content/words", json={"text": w, "pinyin": "bābā", "meaning": f"Meaning {added + 1}", "level": added // 25 + 1})
            added += r.status_code < 300
    pick, now = random.Random(1), datetime.now(UTC)
    with closing(db.connect()) as conn:
        cards = [r[0] for r in conn.execute("SELECT id FROM card WHERE kind <> 'word_read' ORDER BY id")]
        rows, first, gaps = [], {}, [0, 1, 3, 8, 20, 45, 75, 110, 140, 160]
        for n in range(answers):
            card, turn = cards[n % len(cards)], n // len(cards)
            start = first.setdefault(card, now - timedelta(days=175 - 165 * (n % len(cards)) / len(cards), minutes=n % 60))
            at = start + timedelta(days=gaps[turn] if turn < len(gaps) else 160 + turn)
            rows.append(
                (min(at, now - timedelta(minutes=pick.randint(1, 600))), card, pick.choices([1, 2, 3, 4], [10, 15, 60, 15])[0], pick.randint(1500, 15000))
            )
        rows.sort()
        with db.Tx(conn):
            sessions = {}
            for at, *_ in rows:
                if at.date() not in sessions:
                    sessions[at.date()] = conn.execute("INSERT INTO session(started_at, ended_at) VALUES (?, ?)", (at.isoformat(), at.isoformat())).lastrowid
            conn.executemany(
                "INSERT INTO review_log(session_id, reviewed_at, card_id, rating, think_ms, state_before_json, state_after_json, scheduler, scheduler_version, params_hash)"
                " VALUES (?, ?, ?, ?, ?, '{}', '{}', '', '', '')",
                [(sessions[at.date()], at.isoformat(), c, r, ms) for at, c, r, ms in rows],
            )
        reviews.rebuild(conn)
        got = conn.execute("SELECT (SELECT COUNT(*) FROM character), (SELECT COUNT(*) FROM word), (SELECT COUNT(*) FROM review_log)").fetchone()
        if tuple(got) != (characters, words, answers):
            raise SystemExit(f"Stopped: made {tuple(got)} instead of {(characters, words, answers)}.")


def measure(client) -> list[tuple[str, float]]:
    char = client.get("/api/content/characters").json()[0]["id"]

    def ok(r):
        if r.status_code >= 300:
            raise SystemExit(f"Stopped: {r.request.url.path} answered {r.status_code}.")
        return r

    def answer():
        """The next card and a rating, then taken back, so that every run finds the same."""
        sid = ok(client.post("/api/sessions", json={"mode": "due"})).json()["session_id"]
        card = ok(client.get(f"/api/sessions/{sid}/next")).json()["card"]

        def run():
            ok(client.post(f"/api/sessions/{sid}/answer", json={"card_id": card["card_id"], "rating": 3, "think_ms": 2000}))
            ok(client.get(f"/api/sessions/{sid}/next"))

        return run, lambda: ok(client.post(f"/api/sessions/{sid}/undo", json={}))

    rate, undo = answer()
    todo = [
        ("Dashboard", lambda: ok(client.get("/api/dashboard")), None),
        ("Characters", lambda: ok(client.get("/api/content/characters")), None),
        ("Words", lambda: ok(client.get("/api/content/words")), None),
        ("Levels", lambda: ok(client.get("/api/levels")), None),
        ("One character", lambda: ok(client.get(f"/api/content/characters/{char}")), None),
        ("Search", lambda: ok(client.get("/api/search", params={"q": "keyword 9"})), None),
        ("Start a review", lambda: ok(client.post("/api/sessions", json={"mode": "due"})), None),
        ("Rate a card, get the next", rate, undo),
        ("Export everything", lambda: ok(client.get("/api/export")), None),
    ]
    out = []
    for name, run, after in todo:
        times = []
        for _ in range(RUNS):
            t = time.perf_counter()
            run()
            times.append((time.perf_counter() - t) * 1000)
            if after:
                after()
        out.append((name, statistics.median(times)))
    return out


def main() -> None:
    p = argparse.ArgumentParser()
    for name, n in (("characters", 1000), ("words", 500), ("answers", 20000)):
        p.add_argument(f"--{name}", type=int, default=n)
    a = p.parse_args()
    with tempfile.TemporaryDirectory(prefix="ziying-speed-", ignore_cleanup_errors=True) as t:
        os.environ["ZIYING_HOME"] = t  # never ~/Ziying
        from fastapi.testclient import TestClient

        from ziying.api import create_app
        from ziying.cli import prepare_database

        prepare_database()
        with TestClient(create_app(), base_url="http://127.0.0.1") as client:
            fill(client, a.characters, a.words, a.answers)
            rows = measure(client)
    print(f"{a.characters:,} characters, {a.words:,} words, {a.answers:,} answers. Median of {RUNS} runs.\n\n| What | ms |\n| --- | ---: |")
    for name, ms in rows:
        print(f"| {name} | {ms:.0f} |")


if __name__ == "__main__":
    main()
