"""A small made-up database as this version of the app writes it, for the tests of later updates (tests/test_updates.py).

Run it on the last commit before SCHEMA_VERSION goes up, and commit the file it writes:

    uv run python scripts/old_database.py

It imports the test content (tests/conftest.py), adds a word, reviews on three days and changes settings, all in a temporary
folder. The files up to v16 were made the same way with the code of their own version.
"""

import json
import os
import sqlite3
import sys
import tempfile
from contextlib import closing
from datetime import timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tests" / "fixtures" / "old_databases"


def main() -> None:
    sys.path[:0] = [str(ROOT / "src"), str(ROOT / "tests")]
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        os.environ["ZIYING_HOME"] = tmp
        import conftest as c
        from fastapi.testclient import TestClient

        from ziying.api import create_app

        c.install_fake_resources(Path(tmp))
        clock = c.Clock(c.T0)
        client = TestClient(create_app(clock), base_url=c.BASE_URL)
        content = json.loads(json.dumps(c.CONTENT))
        content["objects"].append({"glyph": "丁", "meaning": "Nail", "notes": "A note."})
        assert c.upload(client, content, dry_run=False)["applied"]
        c.post(client, "/api/content/words", {"text": "甲丙", "pinyin": "jiǎbǐng", "meaning": "one and three", "level": 14})

        def answer(ratings: list[int], most: int, **body) -> None:
            sid = c.post(client, "/api/sessions", body)["session_id"]
            for i in range(most):
                nxt = client.get(f"/api/sessions/{sid}/next").json()
                if not nxt.get("card"):
                    return
                body = {"card_id": nxt["card"]["card_id"], "rating": ratings[i % len(ratings)], "typed_answer": "typed", "think_ms": 1500}
                if client.post(f"/api/sessions/{sid}/answer", json=body).status_code != 200:  # Too easy after Incorrect
                    c.post(client, f"/api/sessions/{sid}/answer", {**body, "rating": 3})
                clock.t += timedelta(minutes=2)

        answer([3, 4, 3, 1, 3, 2], 9)
        clock.t = c.T0 + timedelta(days=2)
        answer([3, 1, 4, 3], 4)
        clock.t = c.T0 + timedelta(days=9)
        answer([4, 3], 8, mode="due")
        assert c.upload(
            client, {"guests": [{"initial": "b-", "name": "Guest B", "category": "Neighbours"}, {"initial": "d-", "name": "Guest D"}]}, dry_run=False
        )["applied"]
        for change in ({"mastered_interval_days": 6}, {"new_per_day": 7}, {"day_start_hour": 3}, {"drawing_mode": "free"}):
            assert client.put("/api/settings", json=change).status_code == 200
        with closing(sqlite3.connect(Path(tmp) / "ziying.db")) as db:
            db.execute("UPDATE card SET suspended = 1 WHERE id = (SELECT MAX(id) FROM card WHERE kind = 'object')")
            db.execute("INSERT INTO audio(character_id, path, label, source) VALUES (1, 'audio/clip.mp3', 'mine', 'user')")
            db.execute("DELETE FROM idempotency")
            db.commit()
            version = db.execute("PRAGMA user_version").fetchone()[0]
            text = "\n".join(db.iterdump())
    path = OUT / f"v{version:02}.sql"
    path.write_text(f"{text}\nPRAGMA user_version = {version};\n", encoding="utf-8", newline="\n")
    print(path.relative_to(ROOT).as_posix())


if __name__ == "__main__":
    main()
