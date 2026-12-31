BEGIN TRANSACTION;
CREATE TABLE audio (
  id INTEGER PRIMARY KEY,
  character_id INTEGER NOT NULL REFERENCES character(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  label TEXT,
  source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('auto','user'))  -- auto = attached syllable recording
);
INSERT INTO "audio" VALUES(1,1,'audio/syllables/jia3.mp3','jia3','auto');
INSERT INTO "audio" VALUES(2,2,'audio/syllables/bing3.mp3','bing3','auto');
INSERT INTO "audio" VALUES(3,3,'audio/syllables/ding1.mp3','ding1','auto');
INSERT INTO "audio" VALUES(4,1,'audio/clip.mp3','mine','user');
CREATE TABLE card (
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
);
INSERT INTO "card" VALUES(1,'guest',1,NULL,NULL,NULL,NULL,'review',0,'2026-12-17T02:00:00+00:00',2.0,1.0,2.0,NULL,3,2,1,0,'2026-12-15T10:00:00+00:00','2026-12-06T10:00:00+00:00','2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(2,'guest',2,NULL,NULL,NULL,NULL,'review',0,'2026-12-16T02:00:00+00:00',8.0,1.0,2.35,NULL,2,2,0,0,'2026-12-08T10:04:00+00:00','2026-12-06T10:12:00+00:00','2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(3,'place',NULL,1,NULL,NULL,NULL,'review',0,'2027-01-06T02:00:00+00:00',22.0,6.0,2.5,NULL,2,2,0,0,'2026-12-15T10:04:00+00:00','2026-12-06T10:02:00+00:00','2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(4,'object',NULL,NULL,1,NULL,NULL,'review',0,'2026-12-29T02:00:00+00:00',14.0,6.0,2.2,NULL,3,3,0,0,'2026-12-15T10:02:00+00:00','2026-12-06T10:04:00+00:00','2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(5,'object',NULL,NULL,2,NULL,NULL,'review',0,'2026-12-27T02:00:00+00:00',12.0,1.0,2.35,NULL,3,2,0,0,'2026-12-15T10:08:00+00:00','2026-12-06T10:06:00+00:00','2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(6,'object',NULL,NULL,3,NULL,NULL,'review',0,'2027-01-01T02:00:00+00:00',17.0,6.0,2.35,NULL,2,2,0,0,'2026-12-15T10:06:00+00:00','2026-12-06T10:14:00+00:00','2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(7,'object',NULL,NULL,4,NULL,NULL,'new',1,NULL,NULL,NULL,NULL,NULL,0,0,0,0,NULL,NULL,'2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(8,'scene_read',NULL,NULL,NULL,3,NULL,'new',0,NULL,NULL,NULL,NULL,NULL,0,0,0,0,NULL,NULL,'2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(9,'scene_read',NULL,NULL,NULL,2,NULL,'review',0,'2026-12-27T02:00:00+00:00',12.0,1.0,2.2,NULL,2,2,0,0,'2026-12-15T10:10:00+00:00','2026-12-06T10:16:00+00:00','2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(10,'scene_read',NULL,NULL,NULL,1,NULL,'review',0,'2026-12-30T02:00:00+00:00',15.0,1.0,2.35,NULL,2,2,0,0,'2026-12-15T10:12:00+00:00','2026-12-06T10:08:00+00:00','2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(11,'scene_write',NULL,NULL,NULL,3,NULL,'new',0,NULL,NULL,NULL,NULL,NULL,0,0,0,0,NULL,NULL,'2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(12,'scene_write',NULL,NULL,NULL,2,NULL,'new',0,NULL,NULL,NULL,NULL,NULL,0,0,0,0,NULL,NULL,'2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(13,'scene_write',NULL,NULL,NULL,1,NULL,'review',0,'2026-12-26T02:00:00+00:00',11.0,1.0,2.05,NULL,2,2,0,0,'2026-12-15T10:14:00+00:00','2026-12-06T10:10:00+00:00','2026-12-31T16:11:23.092698+00:00');
INSERT INTO "card" VALUES(14,'word_read',NULL,NULL,NULL,NULL,1,'new',0,NULL,NULL,NULL,NULL,NULL,0,0,0,0,NULL,NULL,'2026-12-31T16:11:23.193549+00:00');
INSERT INTO "card" VALUES(15,'guest',3,NULL,NULL,NULL,NULL,'new',0,NULL,NULL,NULL,NULL,NULL,0,0,0,0,NULL,NULL,'2026-12-31T16:11:25.938462+00:00');
INSERT INTO "card" VALUES(16,'guest',4,NULL,NULL,NULL,NULL,'new',0,NULL,NULL,NULL,NULL,NULL,0,0,0,0,NULL,NULL,'2026-12-31T16:11:25.938462+00:00');
INSERT INTO "card" VALUES(17,'guest',5,NULL,NULL,NULL,NULL,'new',0,NULL,NULL,NULL,NULL,NULL,0,0,0,0,NULL,NULL,'2026-12-31T16:11:25.938462+00:00');
CREATE TABLE character (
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
);
INSERT INTO "character" VALUES(1,'甲','Keyword one','jiǎ',3,NULL,1,1,14,1,'Scene one.',NULL,NULL,NULL,NULL,NULL);
INSERT INTO "character" VALUES(2,'丙','Keyword two','bǐng',3,NULL,2,1,14,2,'Scene two.',NULL,NULL,NULL,NULL,NULL);
INSERT INTO "character" VALUES(3,'丁','Keyword three','dīng',1,NULL,1,1,15,1,'Scene three.',NULL,NULL,NULL,NULL,NULL);
CREATE TABLE character_object ( -- many-to-many, ordered = position in the scene
  character_id INTEGER NOT NULL REFERENCES character(id) ON DELETE CASCADE,
  object_id INTEGER NOT NULL REFERENCES object(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY (character_id, object_id)
);
INSERT INTO "character_object" VALUES(1,2,0);
INSERT INTO "character_object" VALUES(1,1,1);
INSERT INTO "character_object" VALUES(2,3,0);
INSERT INTO "character_object" VALUES(3,3,0);
CREATE TABLE guest (            -- one per pinyin initial
  id INTEGER PRIMARY KEY,
  initial TEXT UNIQUE NOT NULL,               -- 'f-'
  name TEXT,
  category TEXT CHECK (category IS NULL OR category IN ('male','female','fictional','custom')),
  notes TEXT,
  image_path TEXT,
  level INTEGER,                              -- optional; else the lowest level of a character using it
  missing TEXT
);
INSERT INTO "guest" VALUES(1,'f-','Guest F','male',NULL,NULL,14,NULL);
INSERT INTO "guest" VALUES(2,'zh-','Guest ZH','female',NULL,NULL,NULL,NULL);
INSERT INTO "guest" VALUES(3,'b-','Guest B','fictional',NULL,NULL,NULL,NULL);
INSERT INTO "guest" VALUES(4,'d-','Guest D','custom',NULL,NULL,NULL,NULL);
INSERT INTO "guest" VALUES(5,'g-','Guest G','custom',NULL,NULL,NULL,NULL);
CREATE TABLE hidden_word (       -- words the Dashboard must not suggest again (reviews.suggested_words)
  text TEXT PRIMARY KEY,
  hidden_at TEXT NOT NULL
);
CREATE TABLE idempotency (
  key TEXT PRIMARY KEY,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  media_type TEXT,
  body BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE level (            -- open-ended; rows appear as numbers are used
  number INTEGER PRIMARY KEY,
  title TEXT,
  notes TEXT
);
INSERT INTO "level" VALUES(14,'Level fourteen',NULL);
INSERT INTO "level" VALUES(15,NULL,NULL);
CREATE TABLE mastery (          -- characters currently mastered, and since when
  character_id INTEGER PRIMARY KEY REFERENCES character(id) ON DELETE CASCADE,
  mastered_at TEXT NOT NULL
);
INSERT INTO "mastery" VALUES(1,'2026-12-15T10:14:00+00:00');
CREATE TABLE milestone (        -- each milestone is reached (and stored) once
  key TEXT PRIMARY KEY,                       -- 'mastered-100', 'streak-7', 'level-14'
  reached_at TEXT NOT NULL,
  dismissed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE object (           -- one per component
  id INTEGER PRIMARY KEY,
  glyph TEXT UNIQUE NOT NULL,                 -- '冫'
  meaning TEXT,                               -- 'Ice'
  notes TEXT,
  image_path TEXT,
  level INTEGER,
  stroke_gif_path TEXT,
  missing TEXT,
  character_id INTEGER REFERENCES character(id) ON DELETE SET NULL, -- linked: the character this object also is
  unlinked INTEGER NOT NULL DEFAULT 0         -- 1: unlinked by hand, so it is never linked by itself again
);
INSERT INTO "object" VALUES(1,'冫','Ice',NULL,NULL,NULL,NULL,NULL,NULL,0);
INSERT INTO "object" VALUES(2,'乙','Second',NULL,NULL,NULL,NULL,NULL,NULL,0);
INSERT INTO "object" VALUES(3,'口','Mouth',NULL,NULL,NULL,NULL,NULL,NULL,0);
INSERT INTO "object" VALUES(4,'丁','Nail','A note.',NULL,NULL,NULL,NULL,3,0);
CREATE TABLE place (            -- one per pinyin final
  id INTEGER PRIMARY KEY,
  final TEXT UNIQUE NOT NULL,                 -- '-ei'
  name TEXT,
  notes TEXT,
  level INTEGER,
  missing TEXT
);
INSERT INTO "place" VALUES(1,'-ei','Place EI',NULL,NULL,NULL);
CREATE TABLE review_log (       -- append-only; the source of truth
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
  drawing TEXT,                               -- a writing card's mode at Show answer: guided | free (NULL: another card, or before v17)
  session_phase TEXT,                         -- the session phase it was given in: reviews | new (NULL before v0.5)
  source TEXT,                                -- how the rating was given: click | tap | key:<KeyboardEvent.code> (NULL before v13)
  replaces INTEGER REFERENCES review_log(id), -- a rating changed afterwards: the row this one stands for (reviews.ANSWERS)
  changed_at TEXT                             -- ...and when it was changed (reviewed_at stays the time of the answer)
);
INSERT INTO "review_log" VALUES(1,1,1,'2026-12-06T10:00:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "new", "due_at": null, "interval_days": null, "prev_interval_days": null, "ease": null, "step": null, "reps": 0, "successes": 0, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": null}','{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:00:00+00:00"}','new',NULL,NULL,'review',1.0,2.2,'2026-12-07T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'new',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(2,3,1,'2026-12-06T10:02:00+00:00',4,'typed',NULL,NULL,1500,'{"state": "new", "due_at": null, "interval_days": null, "prev_interval_days": null, "ease": null, "step": null, "reps": 0, "successes": 0, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": null}','{"state": "review", "due_at": "2026-12-12T03:00:00+00:00", "interval_days": 6.0, "prev_interval_days": null, "ease": 2.35, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:02:00+00:00"}','new',NULL,NULL,'review',6.0,2.35,'2026-12-12T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'new',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(3,4,1,'2026-12-06T10:04:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "new", "due_at": null, "interval_days": null, "prev_interval_days": null, "ease": null, "step": null, "reps": 0, "successes": 0, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": null}','{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:04:00+00:00"}','new',NULL,NULL,'review',1.0,2.2,'2026-12-07T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'new',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(4,5,1,'2026-12-06T10:06:00+00:00',1,'typed',NULL,NULL,1500,'{"state": "new", "due_at": null, "interval_days": null, "prev_interval_days": null, "ease": null, "step": null, "reps": 0, "successes": 0, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": null}','{"state": "learning", "due_at": "2026-12-06T10:11:00+00:00", "interval_days": null, "prev_interval_days": null, "ease": null, "step": 0, "reps": 1, "successes": 0, "lapses": 0, "consecutive_failures": 1, "last_reviewed_at": "2026-12-06T10:06:00+00:00"}','new',NULL,NULL,'learning',NULL,NULL,'2026-12-06T10:11:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'new',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(5,10,1,'2026-12-06T10:08:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "new", "due_at": null, "interval_days": null, "prev_interval_days": null, "ease": null, "step": null, "reps": 0, "successes": 0, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": null}','{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:08:00+00:00"}','new',NULL,NULL,'review',1.0,2.2,'2026-12-07T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'new',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(6,13,1,'2026-12-06T10:10:00+00:00',2,'typed',NULL,NULL,1500,'{"state": "new", "due_at": null, "interval_days": null, "prev_interval_days": null, "ease": null, "step": null, "reps": 0, "successes": 0, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": null}','{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.05, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:10:00+00:00"}','new',NULL,NULL,'review',1.0,2.05,'2026-12-07T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'new',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(7,2,1,'2026-12-06T10:12:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "new", "due_at": null, "interval_days": null, "prev_interval_days": null, "ease": null, "step": null, "reps": 0, "successes": 0, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": null}','{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:12:00+00:00"}','new',NULL,NULL,'review',1.0,2.2,'2026-12-07T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'new',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(8,6,1,'2026-12-06T10:14:00+00:00',4,'typed',NULL,NULL,1500,'{"state": "new", "due_at": null, "interval_days": null, "prev_interval_days": null, "ease": null, "step": null, "reps": 0, "successes": 0, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": null}','{"state": "review", "due_at": "2026-12-12T03:00:00+00:00", "interval_days": 6.0, "prev_interval_days": null, "ease": 2.35, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:14:00+00:00"}','new',NULL,NULL,'review',6.0,2.35,'2026-12-12T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'new',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(9,9,1,'2026-12-06T10:16:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "new", "due_at": null, "interval_days": null, "prev_interval_days": null, "ease": null, "step": null, "reps": 0, "successes": 0, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": null}','{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:16:00+00:00"}','new',NULL,NULL,'review',1.0,2.2,'2026-12-07T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'new',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(10,5,2,'2026-12-08T10:00:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "learning", "due_at": "2026-12-06T10:11:00+00:00", "interval_days": null, "prev_interval_days": null, "ease": null, "step": 0, "reps": 1, "successes": 0, "lapses": 0, "consecutive_failures": 1, "last_reviewed_at": "2026-12-06T10:06:00+00:00"}','{"state": "review", "due_at": "2026-12-09T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 2, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-08T10:00:00+00:00"}','learning',NULL,NULL,'review',1.0,2.2,'2026-12-09T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(11,1,2,'2026-12-08T10:02:00+00:00',1,'typed',NULL,NULL,1500,'{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:00:00+00:00"}','{"state": "relearning", "due_at": "2026-12-08T10:07:00+00:00", "interval_days": 1.0, "prev_interval_days": 1.0, "ease": 2.0, "step": 0, "reps": 2, "successes": 1, "lapses": 1, "consecutive_failures": 1, "last_reviewed_at": "2026-12-08T10:02:00+00:00"}','review',1.0,2.2,'relearning',1.0,2.0,'2026-12-08T10:07:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(12,2,2,'2026-12-08T10:04:00+00:00',4,'typed',NULL,NULL,1500,'{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:12:00+00:00"}','{"state": "review", "due_at": "2026-12-16T03:00:00+00:00", "interval_days": 8.0, "prev_interval_days": 1.0, "ease": 2.35, "step": null, "reps": 2, "successes": 2, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-08T10:04:00+00:00"}','review',1.0,2.2,'review',8.0,2.35,'2026-12-16T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(13,4,2,'2026-12-08T10:06:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:04:00+00:00"}','{"state": "review", "due_at": "2026-12-14T03:00:00+00:00", "interval_days": 6.0, "prev_interval_days": 1.0, "ease": 2.2, "step": null, "reps": 2, "successes": 2, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-08T10:06:00+00:00"}','review',1.0,2.2,'review',6.0,2.2,'2026-12-14T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(14,1,3,'2026-12-15T10:00:00+00:00',4,'typed',NULL,NULL,1500,'{"state": "relearning", "due_at": "2026-12-08T10:07:00+00:00", "interval_days": 1.0, "prev_interval_days": 1.0, "ease": 2.0, "step": 0, "reps": 2, "successes": 1, "lapses": 1, "consecutive_failures": 1, "last_reviewed_at": "2026-12-08T10:02:00+00:00"}','{"state": "review", "due_at": "2026-12-17T03:00:00+00:00", "interval_days": 2.0, "prev_interval_days": 1.0, "ease": 2.0, "step": null, "reps": 3, "successes": 2, "lapses": 1, "consecutive_failures": 0, "last_reviewed_at": "2026-12-15T10:00:00+00:00"}','relearning',1.0,2.0,'review',2.0,2.0,'2026-12-17T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(15,4,3,'2026-12-15T10:02:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "review", "due_at": "2026-12-14T03:00:00+00:00", "interval_days": 6.0, "prev_interval_days": 1.0, "ease": 2.2, "step": null, "reps": 2, "successes": 2, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-08T10:06:00+00:00"}','{"state": "review", "due_at": "2026-12-29T03:00:00+00:00", "interval_days": 14.0, "prev_interval_days": 6.0, "ease": 2.2, "step": null, "reps": 3, "successes": 3, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-15T10:02:00+00:00"}','review',6.0,2.2,'review',14.0,2.2,'2026-12-29T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(16,3,3,'2026-12-15T10:04:00+00:00',4,'typed',NULL,NULL,1500,'{"state": "review", "due_at": "2026-12-12T03:00:00+00:00", "interval_days": 6.0, "prev_interval_days": null, "ease": 2.35, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:02:00+00:00"}','{"state": "review", "due_at": "2027-01-06T03:00:00+00:00", "interval_days": 22.0, "prev_interval_days": 6.0, "ease": 2.5, "step": null, "reps": 2, "successes": 2, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-15T10:04:00+00:00"}','review',6.0,2.35,'review',22.0,2.5,'2027-01-06T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(17,6,3,'2026-12-15T10:06:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "review", "due_at": "2026-12-12T03:00:00+00:00", "interval_days": 6.0, "prev_interval_days": null, "ease": 2.35, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:14:00+00:00"}','{"state": "review", "due_at": "2027-01-01T03:00:00+00:00", "interval_days": 17.0, "prev_interval_days": 6.0, "ease": 2.35, "step": null, "reps": 2, "successes": 2, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-15T10:06:00+00:00"}','review',6.0,2.35,'review',17.0,2.35,'2027-01-01T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(18,5,3,'2026-12-15T10:08:00+00:00',4,'typed',NULL,NULL,1500,'{"state": "review", "due_at": "2026-12-09T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 2, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-08T10:00:00+00:00"}','{"state": "review", "due_at": "2026-12-27T03:00:00+00:00", "interval_days": 12.0, "prev_interval_days": 1.0, "ease": 2.35, "step": null, "reps": 3, "successes": 2, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-15T10:08:00+00:00"}','review',1.0,2.2,'review',12.0,2.35,'2026-12-27T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(19,9,3,'2026-12-15T10:10:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:16:00+00:00"}','{"state": "review", "due_at": "2026-12-27T03:00:00+00:00", "interval_days": 12.0, "prev_interval_days": 1.0, "ease": 2.2, "step": null, "reps": 2, "successes": 2, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-15T10:10:00+00:00"}','review',1.0,2.2,'review',12.0,2.2,'2026-12-27T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(20,10,3,'2026-12-15T10:12:00+00:00',4,'typed',NULL,NULL,1500,'{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.2, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:08:00+00:00"}','{"state": "review", "due_at": "2026-12-30T03:00:00+00:00", "interval_days": 15.0, "prev_interval_days": 1.0, "ease": 2.35, "step": null, "reps": 2, "successes": 2, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-15T10:12:00+00:00"}','review',1.0,2.2,'review',15.0,2.35,'2026-12-30T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
INSERT INTO "review_log" VALUES(21,13,3,'2026-12-15T10:14:00+00:00',3,'typed',NULL,NULL,1500,'{"state": "review", "due_at": "2026-12-07T03:00:00+00:00", "interval_days": 1.0, "prev_interval_days": null, "ease": 2.05, "step": null, "reps": 1, "successes": 1, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-06T10:10:00+00:00"}','{"state": "review", "due_at": "2026-12-26T03:00:00+00:00", "interval_days": 11.0, "prev_interval_days": 1.0, "ease": 2.05, "step": null, "reps": 2, "successes": 2, "lapses": 0, "consecutive_failures": 0, "last_reviewed_at": "2026-12-15T10:14:00+00:00"}','review',1.0,2.05,'review',11.0,2.05,'2026-12-26T03:00:00+00:00','sm2-steps','1','adec64c4d107',NULL,NULL,'reviews',NULL,NULL,NULL);
CREATE TABLE session (
  id INTEGER PRIMARY KEY,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  filter_json TEXT NOT NULL DEFAULT '{}',
  phase TEXT NOT NULL DEFAULT 'reviews',     -- reviews (learning + due cards) | new (new cards); see reviews.py
  new_phase_at TEXT                          -- when the New cards phase started (NULL: not reached)
);
INSERT INTO "session" VALUES(1,'2026-12-06T10:00:00+00:00',NULL,'{"mode": "due"}','new','2026-12-06T10:00:00+00:00');
INSERT INTO "session" VALUES(2,'2026-12-08T10:00:00+00:00',NULL,'{"mode": "due"}','reviews',NULL);
INSERT INTO "session" VALUES(3,'2026-12-15T10:00:00+00:00',NULL,'{"mode": "due"}','reviews',NULL);
CREATE TABLE setting (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);
INSERT INTO "setting" VALUES('mastered_interval_days','6');
INSERT INTO "setting" VALUES('new_per_day','7');
INSERT INTO "setting" VALUES('day_start_hour','3');
INSERT INTO "setting" VALUES('drawing_mode','"free"');
INSERT INTO "setting" VALUES('guest_custom_category_label','"Neighbours"');
INSERT INTO "setting" VALUES('labels_preset','"theatre"');
CREATE TABLE spot (             -- one spot per tone inside each place; every place has its own
  id INTEGER PRIMARY KEY,
  place_id INTEGER NOT NULL REFERENCES place(id) ON DELETE CASCADE,
  tone INTEGER NOT NULL CHECK (tone BETWEEN 1 AND 5),  -- 5 = neutral
  name TEXT,
  notes TEXT,
  UNIQUE (place_id, tone)
);
INSERT INTO "spot" VALUES(1,1,1,'Spot EI one',NULL);
INSERT INTO "spot" VALUES(2,1,2,NULL,NULL);
INSERT INTO "spot" VALUES(3,1,3,'Spot EI three',NULL);
INSERT INTO "spot" VALUES(4,1,4,'Spot EI four',NULL);
INSERT INTO "spot" VALUES(5,1,5,NULL,NULL);
CREATE TABLE word (             -- a multi-character word: '人口'
  id INTEGER PRIMARY KEY,
  text TEXT UNIQUE NOT NULL,                  -- two or more hanzi
  pinyin TEXT NOT NULL,                       -- with tone marks: 'rénkǒu'
  meaning TEXT NOT NULL,
  level INTEGER NOT NULL,
  lesson_order INTEGER,
  notes TEXT,
  created_at TEXT NOT NULL
);
INSERT INTO "word" VALUES(1,'甲丙','jiǎbǐng','one and three',14,NULL,NULL,'2026-12-31T16:11:23.193549+00:00');
CREATE TABLE word_char (        -- the characters of a word, in order; no link to character rows:
  word_id INTEGER NOT NULL REFERENCES word(id) ON DELETE CASCADE,  -- they are matched by hanzi when needed
  position INTEGER NOT NULL,
  hanzi TEXT NOT NULL,
  PRIMARY KEY (word_id, position)
);
INSERT INTO "word_char" VALUES(1,0,'甲');
INSERT INTO "word_char" VALUES(1,1,'丙');
CREATE INDEX idempotency_created ON idempotency(created_at);
CREATE UNIQUE INDEX object_character ON object(character_id);
CREATE INDEX word_char_hanzi ON word_char(hanzi);
CREATE UNIQUE INDEX card_unique_guest ON card(guest_id) WHERE kind = 'guest';
CREATE UNIQUE INDEX card_unique_place ON card(place_id) WHERE kind = 'place';
CREATE UNIQUE INDEX card_unique_object ON card(object_id) WHERE kind = 'object';
CREATE UNIQUE INDEX card_unique_scene ON card(kind, character_id)
  WHERE kind IN ('scene_read','scene_write');
CREATE UNIQUE INDEX card_unique_word ON card(word_id) WHERE kind = 'word_read';
CREATE INDEX card_due ON card(suspended, state, due_at);
CREATE INDEX log_card ON review_log(card_id, reviewed_at);
CREATE INDEX log_time ON review_log(reviewed_at);
CREATE INDEX log_replaces ON review_log(card_id) WHERE replaces IS NOT NULL;
COMMIT;
PRAGMA user_version = 17;
