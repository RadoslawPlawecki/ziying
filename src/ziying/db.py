"""SQLite storage: schema, migration, connections and the data folder layout.

Everything lives in one data folder (default ~/Ziying, override with the ZIYING_HOME
environment variable or `--data`):

    ziying.db   content, cards, review log, settings
    media/      audio clips, sketches and stroke-order GIFs, referenced by relative path
    backups/    timestamped zip archives
    resources/  downloaded by `ziying setup`: recordings, dictionary, stroke data (optional)
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
from pathlib import Path

# user_version of the v0.5 schema. Databases of v0.1 (user_version 1-5) are upgraded by migrate_to_v6(),
# v0.2 databases (6) by migrate_to_v7(), which adds words, and v0.3/v0.4 ones (7) by migrate_to_v8(), which adds
# the session phases and the typed keyword / pinyin of the review log. v0.5 databases (8) only get their
# settings migrated to v9: the old default themes count as unset, so they move to the default, Sky after rain.
# migrate_to_v10() adds object.character_id, the link between an object and the character it also is.
# migrate_to_v11() puts the due date of every card in review on the start of its study day (reanchor_review_due()).
SCHEMA_VERSION = 13

CARD_KINDS = ("guest", "place", "object", "scene_read", "scene_write", "word_read")
GUEST_CATEGORIES = ("male", "female", "fictional", "custom")
TONES = (1, 2, 3, 4, 5)  # 5 = neutral

CARD_COLUMNS = """
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('guest','place','object','scene_read','scene_write','word_read')),
  guest_id INTEGER REFERENCES guest(id) ON DELETE CASCADE,
  place_id INTEGER REFERENCES place(id) ON DELETE CASCADE,
  object_id INTEGER REFERENCES object(id) ON DELETE CASCADE,
  character_id INTEGER REFERENCES character(id) ON DELETE CASCADE,
  word_id INTEGER REFERENCES word(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'new'
    CHECK (state IN ('new','learning','review','relearning')),
  suspended INTEGER NOT NULL DEFAULT 0,       -- 'Never show again'
  due_at TEXT,                                -- UTC ISO timestamp; NULL while new
  interval_days REAL,
  prev_interval_days REAL,
  ease REAL,
  step INTEGER,
  reps INTEGER NOT NULL DEFAULT 0,
  successes INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_reviewed_at TEXT,
  introduced_at TEXT,
  created_at TEXT NOT NULL,
  CHECK ((kind = 'guest' AND guest_id IS NOT NULL AND place_id IS NULL AND object_id IS NULL AND character_id IS NULL
          AND word_id IS NULL)
      OR (kind = 'place' AND place_id IS NOT NULL AND guest_id IS NULL AND object_id IS NULL AND character_id IS NULL
          AND word_id IS NULL)
      OR (kind = 'object' AND object_id IS NOT NULL AND guest_id IS NULL AND place_id IS NULL AND character_id IS NULL
          AND word_id IS NULL)
      OR (kind IN ('scene_read','scene_write') AND character_id IS NOT NULL
          AND guest_id IS NULL AND place_id IS NULL AND object_id IS NULL AND word_id IS NULL)
      OR (kind = 'word_read' AND word_id IS NOT NULL
          AND guest_id IS NULL AND place_id IS NULL AND object_id IS NULL AND character_id IS NULL))
"""

CHARACTER_COLUMNS = """
  id INTEGER PRIMARY KEY,
  hanzi TEXT UNIQUE NOT NULL,                 -- one character: '飞'
  keyword TEXT,
  pinyin TEXT,                                -- with tone mark: 'fēi'
  tone INTEGER CHECK (tone IS NULL OR tone BETWEEN 1 AND 5),  -- 5 = neutral
  reading TEXT,                               -- the dictionary reading chosen in the editor: 'fei1'
  guest_id INTEGER REFERENCES guest(id) ON DELETE SET NULL,
  place_id INTEGER REFERENCES place(id) ON DELETE SET NULL,
  level INTEGER NOT NULL,
  lesson_order INTEGER,                       -- order within the level
  scene TEXT,
  notes TEXT,
  sketch_path TEXT,
  stroke_gif_path TEXT,                       -- animated stroke order (media/strokes/…)
  source_url TEXT,
  missing TEXT                                -- JSON list of missing required fields; NULL = complete
"""

AUDIO_COLUMNS = """
  id INTEGER PRIMARY KEY,
  character_id INTEGER NOT NULL REFERENCES character(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  label TEXT,
  source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('auto','user'))  -- auto = attached syllable recording
"""

CATEGORY_CHECK = "CHECK (category IS NULL OR category IN ('male','female','fictional','custom'))"

# The answers to recent writes, by the key the client sent with them (`Idempotency-Key`): a repeated request gets the
# stored answer instead of writing twice. Not data: never exported, emptied of keys older than a day (api.py).
IDEMPOTENCY_TABLE = """
CREATE TABLE IF NOT EXISTS idempotency (
  key TEXT PRIMARY KEY,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  media_type TEXT,
  body BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idempotency_created ON idempotency(created_at);
"""

SCHEMA = """
-- CONTENT -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS guest (            -- one per pinyin initial
  id INTEGER PRIMARY KEY,
  initial TEXT UNIQUE NOT NULL,               -- 'f-'
  name TEXT,
  category TEXT {CATEGORY_CHECK},
  notes TEXT,
  image_path TEXT,
  level INTEGER,                              -- optional; else the lowest level of a character using it
  missing TEXT
);

CREATE TABLE IF NOT EXISTS place (            -- one per pinyin final
  id INTEGER PRIMARY KEY,
  final TEXT UNIQUE NOT NULL,                 -- '-ei'
  name TEXT,
  notes TEXT,
  level INTEGER,
  missing TEXT
);

CREATE TABLE IF NOT EXISTS spot (             -- one spot per tone inside each place; every place has its own
  id INTEGER PRIMARY KEY,
  place_id INTEGER NOT NULL REFERENCES place(id) ON DELETE CASCADE,
  tone INTEGER NOT NULL CHECK (tone BETWEEN 1 AND 5),  -- 5 = neutral
  name TEXT,
  notes TEXT,
  UNIQUE (place_id, tone)
);

CREATE TABLE IF NOT EXISTS object (           -- one per component
  id INTEGER PRIMARY KEY,
  glyph TEXT UNIQUE NOT NULL,                 -- '冫'
  meaning TEXT,                               -- 'Ice'
  notes TEXT,
  image_path TEXT,
  level INTEGER,
  stroke_gif_path TEXT,
  missing TEXT,
  character_id INTEGER REFERENCES character(id) ON DELETE SET NULL  -- linked: the character this object also is
);
CREATE UNIQUE INDEX IF NOT EXISTS object_character ON object(character_id);  -- at most one object per character

CREATE TABLE IF NOT EXISTS level (            -- open-ended; rows appear as numbers are used
  number INTEGER PRIMARY KEY,
  title TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS character ({CHARACTER_COLUMNS});

CREATE TABLE IF NOT EXISTS character_object ( -- many-to-many, ordered = position in the scene
  character_id INTEGER NOT NULL REFERENCES character(id) ON DELETE CASCADE,
  object_id INTEGER NOT NULL REFERENCES object(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY (character_id, object_id)
);

CREATE TABLE IF NOT EXISTS audio ({AUDIO_COLUMNS});

CREATE TABLE IF NOT EXISTS word (             -- a multi-character word: '人口'
  id INTEGER PRIMARY KEY,
  text TEXT UNIQUE NOT NULL,                  -- two or more hanzi
  pinyin TEXT NOT NULL,                       -- with tone marks: 'rénkǒu'
  meaning TEXT NOT NULL,
  level INTEGER NOT NULL,
  lesson_order INTEGER,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS word_char (        -- the characters of a word, in order; no link to character rows:
  word_id INTEGER NOT NULL REFERENCES word(id) ON DELETE CASCADE,  -- they are matched by hanzi when needed
  position INTEGER NOT NULL,
  hanzi TEXT NOT NULL,
  PRIMARY KEY (word_id, position)
);
CREATE INDEX IF NOT EXISTS word_char_hanzi ON word_char(hanzi);

-- SCHEDULING ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS card ({CARD_COLUMNS});
CREATE UNIQUE INDEX IF NOT EXISTS card_unique_guest ON card(guest_id) WHERE kind = 'guest';
CREATE UNIQUE INDEX IF NOT EXISTS card_unique_place ON card(place_id) WHERE kind = 'place';
CREATE UNIQUE INDEX IF NOT EXISTS card_unique_object ON card(object_id) WHERE kind = 'object';
CREATE UNIQUE INDEX IF NOT EXISTS card_unique_scene ON card(kind, character_id)
  WHERE kind IN ('scene_read','scene_write');
CREATE UNIQUE INDEX IF NOT EXISTS card_unique_word ON card(word_id) WHERE kind = 'word_read';
CREATE INDEX IF NOT EXISTS card_due ON card(suspended, state, due_at);

CREATE TABLE IF NOT EXISTS session (
  id INTEGER PRIMARY KEY,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  filter_json TEXT NOT NULL DEFAULT '{}',
  phase TEXT NOT NULL DEFAULT 'reviews',     -- reviews (learning + due cards) | new (new cards); see reviews.py
  new_phase_at TEXT                          -- when the New cards phase started (NULL: not reached)
);

CREATE TABLE IF NOT EXISTS review_log (       -- append-only; the source of truth
  id INTEGER PRIMARY KEY,
  card_id INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
  session_id INTEGER REFERENCES session(id) ON DELETE SET NULL,
  reviewed_at TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),  -- 1 Incorrect .. 4 Too easy
  typed_answer TEXT,                          -- what was typed, for one-field cards
  typed_keyword TEXT,                         -- scene · read and word · read: the keyword (or meaning) typed
  typed_pinyin TEXT,                          -- ...and the pinyin typed
  think_ms INTEGER,                           -- prompt shown -> reveal
  state_before_json TEXT NOT NULL,            -- full card state, for undo and audits
  state_after_json TEXT NOT NULL,
  state_before TEXT, interval_before REAL, ease_before REAL,
  state_after TEXT, interval_after REAL, ease_after REAL, due_after TEXT,
  scheduler TEXT NOT NULL,
  scheduler_version TEXT NOT NULL,
  params_hash TEXT NOT NULL,
  quiz_mistakes INTEGER,                      -- writing quiz: corrected strokes (NULL = no quiz)
  session_phase TEXT,                         -- the session phase it was given in: reviews | new (NULL before v0.5)
  source TEXT,                                -- how the rating was given: click | tap | key:<KeyboardEvent.code> (NULL before v13)
  replaces INTEGER REFERENCES review_log(id), -- a rating changed afterwards: the row this one stands for (reviews.ANSWERS)
  changed_at TEXT                             -- ...and when it was changed (reviewed_at stays the time of the answer)
);
CREATE INDEX IF NOT EXISTS log_card ON review_log(card_id, reviewed_at);
CREATE INDEX IF NOT EXISTS log_time ON review_log(reviewed_at);
CREATE INDEX IF NOT EXISTS log_replaces ON review_log(card_id) WHERE replaces IS NOT NULL;

CREATE TABLE IF NOT EXISTS setting (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);

-- PROGRESS ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mastery (          -- characters currently mastered, and since when
  character_id INTEGER PRIMARY KEY REFERENCES character(id) ON DELETE CASCADE,
  mastered_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS milestone (        -- each milestone is reached (and stored) once
  key TEXT PRIMARY KEY,                       -- 'mastered-100', 'streak-7', 'level-14'
  reached_at TEXT NOT NULL,
  dismissed INTEGER NOT NULL DEFAULT 0
);
{IDEMPOTENCY_TABLE}""".replace("{CHARACTER_COLUMNS}", CHARACTER_COLUMNS).replace("{CARD_COLUMNS}", CARD_COLUMNS).replace(
    "{AUDIO_COLUMNS}", AUDIO_COLUMNS).replace("{CATEGORY_CHECK}", CATEGORY_CHECK).replace(
    "{IDEMPOTENCY_TABLE}", IDEMPOTENCY_TABLE)


# --------------------------------------------------------------------------- data folder
def default_data_dir() -> Path:
    return Path.home() / "Ziying"


def data_dir() -> Path:
    env = os.environ.get("ZIYING_HOME")
    return Path(env).expanduser() if env else default_data_dir()


def db_path() -> Path:
    return data_dir() / "ziying.db"


def media_dir() -> Path:
    return data_dir() / "media"


def backups_dir() -> Path:
    return data_dir() / "backups"


def resources_dir() -> Path:
    return data_dir() / "resources"


def ensure_layout() -> None:
    for p in (data_dir(), media_dir(), media_dir() / "audio", media_dir() / "sketches", media_dir() / "strokes", backups_dir()):
        p.mkdir(parents=True, exist_ok=True)


def connect(path: Path | None = None) -> sqlite3.Connection:
    # one connection per request; FastAPI may open it in one worker thread and use it in another.
    # Close it when done: `with connect() as c` only commits, it does not close the file.
    conn = sqlite3.connect(path or db_path(), timeout=10, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


# --------------------------------------------------------------------------- schema and migrations
def schema_version(conn: sqlite3.Connection) -> int:
    return conn.execute("PRAGMA user_version").fetchone()[0]


def tables(conn: sqlite3.Connection) -> set[str]:
    return {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}


def has_content_tables(conn: sqlite3.Connection) -> bool:
    return "character" in tables(conn)


def needs_migration(conn: sqlite3.Connection) -> bool:
    """True for a database made by an older version (an empty, new database needs no migration)."""
    return has_content_tables(conn) and schema_version(conn) < SCHEMA_VERSION


def init_db(conn: sqlite3.Connection) -> None:
    """Create or upgrade the schema. An upgrade runs in ONE transaction: it fully applies or not at all.

    Callers that open the user's database make a backup first when `needs_migration()` is true
    (see `cli.prepare_database`).
    """
    version = schema_version(conn)
    if version > SCHEMA_VERSION:
        raise RuntimeError(f"Database schema v{version} is newer than this app (v{SCHEMA_VERSION}). Update the app.")
    conn.execute("PRAGMA foreign_keys = OFF")  # table rebuilds need this; it cannot change inside a transaction
    try:
        with Tx(conn):
            if has_content_tables(conn) and version < 6:
                migrate_to_v6(conn)
            if has_content_tables(conn) and version < 7:
                migrate_to_v7(conn)
            if has_content_tables(conn) and version < SCHEMA_VERSION:
                migrate_to_v8(conn)
                migrate_to_v10(conn)
            if has_content_tables(conn) and version < 11:
                migrate_to_v11(conn)
            if version < 12:
                migrate_to_v12(conn)
            if version < 13:
                migrate_to_v13(conn)
            _run_script(conn, SCHEMA)
            backfill(conn)
            from .settings import migrate_appearance

            migrate_appearance(conn)  # the theme and fonts of earlier versions, once
            if has_content_tables(conn) and version < 9:
                from .settings import migrate_default_themes

                migrate_default_themes(conn)
            bad = conn.execute("PRAGMA foreign_key_check").fetchall()
            if bad:
                raise RuntimeError(f"Upgrade would break {len(bad)} references; nothing was changed")
            if version != SCHEMA_VERSION:
                conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
    finally:
        conn.execute("PRAGMA foreign_keys = ON")


def _run_script(conn: sqlite3.Connection, script: str) -> None:
    """Like executescript, but inside the caller's transaction (executescript would COMMIT first)."""
    buf = ""
    for line in script.splitlines(keepends=True):
        buf += line
        if sqlite3.complete_statement(buf):
            if buf.strip():
                conn.execute(buf)
            buf = ""


def columns(conn: sqlite3.Connection, table: str) -> list[str]:
    return [r[1] for r in conn.execute(f"PRAGMA table_info({table})")]


def _old_final_table(conn: sqlite3.Connection) -> str | None:
    """The table of earlier versions that held one row per pinyin final (it had several names)."""
    for t in sorted(tables(conn)):
        if t not in ("place", "spot") and "final" in columns(conn, t):
            return t
    return None


def _old_tone_table(conn: sqlite3.Connection, final_table: str | None) -> str | None:
    """The table of tone areas per final (versions 4-5), if any."""
    for t in sorted(tables(conn)):
        cols = columns(conn, t)
        if t != "spot" and "tone" in cols and "set_id" in cols and "hanzi" not in cols:
            return t
    return None


KIND_MAP = {"actor": "guest", "set": "place", "prop": "object", "movie_read": "scene_read", "movie_write": "scene_write"}
RETIRED_SETTINGS = (
    "start_level", "hanzi_font", "area_name_template", "movie_read_enabled", "movie_write_enabled",
    "old_data_offer_dismissed", "learn_ahead_minutes",
)


def tone_from_old(tone, pinyin) -> int | None:
    """An old tone value ('3', 3, '3 3' or NULL) as one tone 1-5. Takes it from the pinyin's tone mark
    when the old row had none. Several syllables give None (the row then needs attention)."""
    from .pinyin import split_tone

    if tone is not None and str(tone).strip():
        t = str(tone).strip()
        return int(t) if re.fullmatch(r"[1-5]", t) else None
    if pinyin and str(pinyin).strip() and not re.search(r"\s", str(pinyin).strip()):
        try:
            _, t = split_tone(str(pinyin))
        except ValueError:
            return None
        return t if t is not None and not re.search(r"\d", str(pinyin)) else None
    return None


def migrate_to_v6(conn: sqlite3.Connection) -> None:
    """Any earlier database (user_version 1-5) -> the v0.2 schema. Runs inside init_db's transaction
    with foreign keys off. Keeps every id, card state and review-log row; renames tables, columns and
    card kinds to the memory-palace vocabulary."""
    from .scheduler import available

    have = tables(conn)
    final_t = _old_final_table(conn)
    tone_t = _old_tone_table(conn, final_t)

    def col(table: str, name: str, default: str = "NULL") -> str:
        return name if name in columns(conn, table) else default

    # 1. new tables under their final names, plus temporary names where the old table has the same name
    _run_script(conn, SCHEMA.split("-- SCHEDULING")[0].replace("CREATE TABLE IF NOT EXISTS character (", "CREATE TABLE character_v6 (")
                .replace("CREATE TABLE IF NOT EXISTS audio (", "CREATE TABLE audio_v6 ("))
    conn.execute(f"CREATE TABLE card_v6 ({CARD_COLUMNS})")

    # 2. copy
    if "actor" in have:
        conn.execute(
            f"INSERT INTO guest(id, initial, name, category, notes, image_path, level) "
            f"SELECT id, initial, name, {col('actor', 'category')}, notes, image_path, level FROM actor"
        )
    if final_t:
        conn.execute(f"INSERT INTO place(id, final, name, notes, level) SELECT id, final, name, notes, level FROM {final_t}")
    if tone_t:
        conn.execute(f"INSERT INTO spot(id, place_id, tone, name, notes) SELECT id, set_id, tone, name, notes FROM {tone_t}")
    if "prop" in have:
        conn.execute(
            "INSERT INTO object(id, glyph, meaning, notes, image_path, level) SELECT id, glyph, name, notes, image_path, level FROM prop"
        )
    rows = conn.execute(
        f"SELECT id, hanzi, keyword, pinyin, tone, {col('character', 'actor_id')} AS guest_id, "
        f"{col('character', 'set_id')} AS place_id, level, lesson_order, {col('character', 'movie')} AS scene, notes, "
        f"{col('character', 'sketch_path')} AS sketch_path, {col('character', 'stroke_gif_path')} AS stroke_gif_path, "
        f"{col('character', 'source_url')} AS source_url FROM character"
    ).fetchall()
    for r in rows:
        conn.execute(
            "INSERT INTO character_v6(id, hanzi, keyword, pinyin, tone, guest_id, place_id, level, lesson_order, scene, notes, "
            "sketch_path, stroke_gif_path, source_url) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (r["id"], r["hanzi"], r["keyword"], r["pinyin"], tone_from_old(r["tone"], r["pinyin"]), r["guest_id"],
             r["place_id"], r["level"], r["lesson_order"], r["scene"], r["notes"], r["sketch_path"],
             r["stroke_gif_path"], r["source_url"]),
        )
    if "character_prop" in have:
        conn.execute("INSERT INTO character_object(character_id, object_id, position) "
                     "SELECT character_id, prop_id, position FROM character_prop")
    if "audio" in have:
        conn.execute("INSERT INTO audio_v6(id, character_id, path, label, source) SELECT id, character_id, path, label, 'user' FROM audio")
    card_cols = columns(conn, "card")
    kind_sql = "CASE kind " + " ".join(f"WHEN '{o}' THEN '{n}'" for o, n in KIND_MAP.items()) + " ELSE kind END"
    shared = ("state, suspended, due_at, interval_days, prev_interval_days, ease, step, reps, successes, lapses, "
              "consecutive_failures, last_reviewed_at, introduced_at, created_at")
    conn.execute(
        f"INSERT INTO card_v6(id, kind, guest_id, place_id, object_id, character_id, {shared}) "
        f"SELECT id, {kind_sql}, {'actor_id' if 'actor_id' in card_cols else 'NULL'}, "
        f"{'set_id' if 'set_id' in card_cols else 'NULL'}, {'prop_id' if 'prop_id' in card_cols else 'NULL'}, "
        f"character_id, {shared} FROM card"
    )

    # 3. drop the old tables, move the new ones into place (the documented SQLite table-rebuild procedure)
    for t in ("character_prop", "audio", "card", "character", tone_t, final_t, "prop", "actor"):
        if t and t in tables(conn):
            conn.execute(f"DROP TABLE {t}")
    for t in ("character", "audio", "card"):
        conn.execute(f"ALTER TABLE {t}_v6 RENAME TO {t}")
    if "quiz_mistakes" not in columns(conn, "review_log"):
        conn.execute("ALTER TABLE review_log ADD COLUMN quiz_mistakes INTEGER")

    # 4. settings and logs: retired settings out, renamed ones over, unknown scheduler names -> the default
    known = set(available())
    conn.execute("UPDATE review_log SET scheduler = 'sm2-steps' WHERE scheduler NOT IN (%s)" % ",".join("?" * len(known)), tuple(known))
    row = conn.execute("SELECT value_json FROM setting WHERE key = 'scheduler'").fetchone()
    if row:
        v = json.loads(row[0])
        if isinstance(v, dict) and v.get("name") not in known:
            v["name"] = "sm2-steps"
            conn.execute("UPDATE setting SET value_json = ? WHERE key = 'scheduler'", (json.dumps(v),))
    conn.execute("UPDATE setting SET key = 'guest_custom_category_label' WHERE key = 'actor_custom_category_label'")
    conn.execute(f"DELETE FROM setting WHERE key IN ({','.join('?' * len(RETIRED_SETTINGS))})", RETIRED_SETTINGS)
    for sid, fj in conn.execute("SELECT id, filter_json FROM session").fetchall():
        try:
            f = json.loads(fj or "{}")
        except ValueError:
            continue
        if isinstance(f.get("kinds"), list):
            f["kinds"] = [KIND_MAP.get(k, k) for k in f["kinds"]]
            conn.execute("UPDATE session SET filter_json = ? WHERE id = ?", (json.dumps(f), sid))


def migrate_to_v7(conn: sqlite3.Connection) -> None:
    """v0.2 -> v0.3: words. The word tables come from SCHEMA (CREATE IF NOT EXISTS). The card table gets a
    word_id column and the word_read kind; SQLite cannot change a CHECK constraint, so the table is rebuilt
    with every row copied as it is (same ids, so review_log keeps pointing at the same cards)."""
    sql = conn.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'card'").fetchone()
    if sql is None or "word_read" in sql[0]:
        return
    old = columns(conn, "card")
    conn.execute(f"CREATE TABLE card_v7 ({CARD_COLUMNS})")
    cols = ", ".join(old)
    conn.execute(f"INSERT INTO card_v7({cols}) SELECT {cols} FROM card")
    conn.execute("DROP TABLE card")
    conn.execute("ALTER TABLE card_v7 RENAME TO card")


# columns added in v0.5: (table, column, definition). Old rows keep NULL (old review rows keep their typed_answer).
V8_COLUMNS = (
    ("session", "phase", "TEXT NOT NULL DEFAULT 'reviews'"),
    ("session", "new_phase_at", "TEXT"),
    ("review_log", "typed_keyword", "TEXT"),
    ("review_log", "typed_pinyin", "TEXT"),
    ("review_log", "session_phase", "TEXT"),
)


def migrate_to_v8(conn: sqlite3.Connection) -> None:
    """v0.3/v0.4 -> v0.5: new columns only, no rows are rewritten. Sessions of earlier versions end up in
    the 'reviews' phase, which does not matter once they are over."""
    for table, column, definition in V8_COLUMNS:
        if table in tables(conn) and column not in columns(conn, table):
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def migrate_to_v10(conn: sqlite3.Connection) -> None:
    """v0.6 -> v0.7: objects can be linked to the character they also are. Only the column is added here (its unique
    index comes from SCHEMA, because ADD COLUMN cannot be UNIQUE). Nothing is linked: that is the user's choice."""
    if "object" in tables(conn) and "character_id" not in columns(conn, "object"):
        conn.execute("ALTER TABLE object ADD COLUMN character_id INTEGER REFERENCES character(id) ON DELETE SET NULL")


def migrate_to_v11(conn: sqlite3.Connection) -> None:
    """v0.7 -> v0.7.2: due dates of cards in review were written at the start of the study day under the day start
    of the time (an earlier hour left some at 02:00 or 03:00), so a card due at 03:00 tomorrow counted as today's in
    one place and as later in another. Puts them on today's day start. Safe to run twice."""
    if "card" not in tables(conn) or "setting" not in tables(conn):
        return
    row = conn.execute("SELECT value_json FROM setting WHERE key = 'day_start_hour'").fetchone()
    reanchor_review_due(conn, int(json.loads(row[0])) if row else 4)


def migrate_to_v12(conn: sqlite3.Connection) -> None:
    """v0.7.2 -> v0.7.3: the idempotency table, the stored answers to repeated writes. Safe to run twice."""
    _run_script(conn, IDEMPOTENCY_TABLE)


# columns added in v0.8.2: how a rating was given, and a rating changed afterwards. Old rows keep NULL.
V13_COLUMNS = (
    ("review_log", "source", "TEXT"),
    ("review_log", "replaces", "INTEGER REFERENCES review_log(id)"),
    ("review_log", "changed_at", "TEXT"),
)


def migrate_to_v13(conn: sqlite3.Connection) -> None:
    """v0.8.1 -> v0.8.2: new columns of the review log only, no rows are rewritten. Safe to run twice."""
    for table, column, definition in V13_COLUMNS:
        if table in tables(conn) and column not in columns(conn, table):
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def reanchor_review_due(conn: sqlite3.Connection, day_start_hour: int) -> int:
    """Put the due date of every card in review where the scheduler puts it (sm2_steps `_to_review()`): the start of
    the study day of its last review (local `day_start_hour`) plus its interval in days. rebuild() gives the same date
    for an unchanged interval. Without a last review, the day start of the local date it is due on. The review log
    is not touched. Returns how many due dates changed. Runs in the migration and when day_start_hour changes."""
    from datetime import datetime, timedelta, timezone

    from .scheduler.base import ReviewContext

    changed = 0
    rows = conn.execute("SELECT id, due_at, interval_days, last_reviewed_at FROM card "
                        "WHERE state = 'review' AND due_at IS NOT NULL").fetchall()
    for card_id, due, interval, last in rows:
        if last and interval is not None:
            ref = datetime.fromisoformat(last)
            new = ReviewContext(now=ref, day_start_hour=day_start_hour).day_start(ref) + timedelta(days=float(interval))
        else:
            local = datetime.fromisoformat(due).astimezone()
            new = local.replace(hour=day_start_hour, minute=0, second=0, microsecond=0)
        value = new.astimezone(timezone.utc).isoformat()
        if value != due:
            conn.execute("UPDATE card SET due_at = ? WHERE id = ?", (value, card_id))
            changed += 1
    return changed


def backfill(conn: sqlite3.Connection) -> None:
    """Rows that must exist for every place and every level number in use. Never invents names."""
    conn.execute(
        "INSERT OR IGNORE INTO spot(place_id, tone) "
        "SELECT p.id, t.tone FROM place p CROSS JOIN (SELECT 1 AS tone UNION SELECT 2 UNION SELECT 3 "
        "UNION SELECT 4 UNION SELECT 5) t"
    )
    sync_levels(conn)


def sync_levels(conn: sqlite3.Connection) -> None:
    conn.execute(
        "INSERT OR IGNORE INTO level(number) SELECT level FROM ("
        "SELECT level FROM character UNION SELECT level FROM guest UNION SELECT level FROM place "
        "UNION SELECT level FROM object UNION SELECT level FROM word) WHERE level IS NOT NULL"
    )


class Tx:
    """`with Tx(conn):` runs the block in one IMMEDIATE transaction (or joins the one already open)."""

    def __init__(self, conn: sqlite3.Connection):
        self.conn = conn
        self.outer = False

    def __enter__(self):
        if self.conn.in_transaction:
            self.outer = True  # nested use: the caller's transaction decides
            return self.conn
        self.conn.execute("BEGIN IMMEDIATE")
        return self.conn

    def __exit__(self, exc_type, exc, tb):
        if self.outer:
            return False
        if exc_type is None:
            self.conn.execute("COMMIT")
        else:
            self.conn.execute("ROLLBACK")
        return False
