"""Database schemas of earlier versions (v0.1 = user_version 1, and the last pre-0.2 shape = 5),
for the migration tests. The table of pinyin finals had different names over time; the migration
finds it by its `final` column, so the fixture uses one neutral name."""

OLD_FINALS = "sound_set"

V1_SCHEMA = f"""
CREATE TABLE actor (id INTEGER PRIMARY KEY, initial TEXT UNIQUE NOT NULL, name TEXT, notes TEXT, image_path TEXT, level INTEGER);
CREATE TABLE {OLD_FINALS} (id INTEGER PRIMARY KEY, final TEXT UNIQUE NOT NULL, name TEXT, notes TEXT, level INTEGER);
CREATE TABLE prop (id INTEGER PRIMARY KEY, glyph TEXT UNIQUE NOT NULL, name TEXT, notes TEXT, image_path TEXT, level INTEGER);
CREATE TABLE character (
  id INTEGER PRIMARY KEY, hanzi TEXT UNIQUE NOT NULL, keyword TEXT, pinyin TEXT,
  tone INTEGER CHECK (tone IS NULL OR tone BETWEEN 1 AND 5),
  actor_id INTEGER REFERENCES actor(id) ON DELETE SET NULL, set_id INTEGER REFERENCES {OLD_FINALS}(id) ON DELETE SET NULL,
  level INTEGER NOT NULL, lesson_order INTEGER, movie TEXT, notes TEXT, sketch_path TEXT, source_url TEXT);
CREATE TABLE character_prop (character_id INTEGER NOT NULL REFERENCES character(id) ON DELETE CASCADE,
  prop_id INTEGER NOT NULL REFERENCES prop(id) ON DELETE CASCADE, position INTEGER NOT NULL, PRIMARY KEY (character_id, prop_id));
CREATE TABLE audio (id INTEGER PRIMARY KEY, character_id INTEGER NOT NULL REFERENCES character(id) ON DELETE CASCADE,
  path TEXT NOT NULL, label TEXT);
CREATE TABLE card (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('actor','prop','movie_read','movie_write')),
  actor_id INTEGER REFERENCES actor(id) ON DELETE CASCADE, prop_id INTEGER REFERENCES prop(id) ON DELETE CASCADE,
  character_id INTEGER REFERENCES character(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'new', suspended INTEGER NOT NULL DEFAULT 0, due_at TEXT, interval_days REAL,
  prev_interval_days REAL, ease REAL, step INTEGER, reps INTEGER NOT NULL DEFAULT 0, successes INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0, consecutive_failures INTEGER NOT NULL DEFAULT 0, last_reviewed_at TEXT,
  introduced_at TEXT, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX card_unique_actor ON card(actor_id) WHERE kind = 'actor';
CREATE TABLE session (id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, ended_at TEXT, filter_json TEXT NOT NULL DEFAULT '{{}}');
CREATE TABLE review_log (
  id INTEGER PRIMARY KEY, card_id INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
  session_id INTEGER REFERENCES session(id) ON DELETE SET NULL, reviewed_at TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4), typed_answer TEXT, think_ms INTEGER,
  state_before_json TEXT NOT NULL, state_after_json TEXT NOT NULL,
  state_before TEXT, interval_before REAL, ease_before REAL, state_after TEXT, interval_after REAL, ease_after REAL, due_after TEXT,
  scheduler TEXT NOT NULL, scheduler_version TEXT NOT NULL, params_hash TEXT NOT NULL);
CREATE TABLE setting (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
"""

# the shape just before v0.2: categories, tone areas, levels, set cards, tone as text
V5_SCHEMA = (
    V1_SCHEMA.replace("level INTEGER);\nCREATE TABLE sound_set", "level INTEGER, category TEXT);\nCREATE TABLE sound_set")
    .replace("tone INTEGER CHECK (tone IS NULL OR tone BETWEEN 1 AND 5)", "tone TEXT")
    .replace("source_url TEXT);", "stroke_gif_path TEXT, source_url TEXT);")
    .replace("kind IN ('actor','prop','movie_read','movie_write')", "kind IN ('actor','set','prop','movie_read','movie_write')")
    .replace("actor_id INTEGER REFERENCES actor(id) ON DELETE CASCADE, prop_id",
             "actor_id INTEGER REFERENCES actor(id) ON DELETE CASCADE, set_id INTEGER REFERENCES sound_set(id) ON DELETE CASCADE, prop_id")
    + """
CREATE TABLE set_area (id INTEGER PRIMARY KEY, set_id INTEGER NOT NULL REFERENCES sound_set(id) ON DELETE CASCADE,
  tone INTEGER NOT NULL, name TEXT, notes TEXT, UNIQUE (set_id, tone));
CREATE TABLE level (number INTEGER PRIMARY KEY, title TEXT, notes TEXT);
"""
)
