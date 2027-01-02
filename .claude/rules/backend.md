---
paths:
  - "src/ziying/**/*.py"
  - "tests/**"
---

# Backend rules

## Database access

- A route takes `conn=Depends(get_conn)`: one connection per request, closed afterwards
- Connections are in autocommit mode (`isolation_level=None`): a single statement commits by itself
- Wrap several writes that belong together in `with db.Tx(conn):` (`BEGIN IMMEDIATE`, all or nothing). A nested
  `Tx` joins the outer one
- `import_content()` and `restore_full()` start their own transaction: never call them inside a `Tx`
- Content writes go through `save_character`, `save_word`, `save_simple` and `save_spots` in
  `src/ziying/content.py`. They refuse incomplete items; the first three also call `sync_cards()`
- `sync_cards()` creates missing cards and never deletes any
- A new word's level is `word_level()` (`content.py`): the highest of its characters', those not added left out, none when no
  character is added. New word fills it in (`GET /api/words/level`), an imported new word without one gets it; stored words keep theirs
- What counts as Chinese: `CHARACTER` (a character or a word) and `GLYPH` (an object's glyph, the hanzi font) in `src/ziying/hanzi.py`, the same two
  in `frontend/src/hanzi.ts` (`tests/test_hanzi.py`); no third set anywhere. Only a new character has to match, in the form, here and in a content
  file: what is saved already is never refused or changed, also not by a restore or the import of a full export (`FULL_FORMAT`)
- A list looks the cards of each row up by `character_id`, which has an index (`card_character`); `levels_overview()` reads all cards once,
  with the numbers `queue_counts()` would give (a test compares them): never a query for each level or card type
- Timestamps are UTC ISO strings made by `content.iso()`. Review code takes `now` as an argument; a route passes
  `now()`, the app's clock, which tests replace

## Adding a migration

- Change `SCHEMA` in `src/ziying/db.py`, so new databases have the final shape
- Raise `SCHEMA_VERSION` by one and add `migrate_to_vN()`, called from `init_db()` under `version < N`
- Make it safe to run twice: look at `columns()` or `tables()` before altering
- `init_db()` runs every step in one transaction with foreign keys off, then checks them
- `ADD COLUMN` cannot be UNIQUE: add the column in the migration and its unique index in `SCHEMA`, which runs after
  (`migrate_to_v10()`)
- A changed CHECK constraint needs a table rebuild that keeps every id (`migrate_to_v7()`)
- Add a new table to `FULL_TABLES` in `src/ziying/importer.py`, or exports lose it. A full restore inserts in that order
  with foreign keys on, so a table comes after those it points at (`character` before `object`)
- Before raising `SCHEMA_VERSION`, on the last commit of the old one: `uv run python scripts/old_database.py` writes a made-up database of it to
  `tests/fixtures/old_databases/`. `tests/test_updates.py` updates every one of them, compares all rows and restores the backup
- What the step itself changes gets a test of its own beside the feature
- Update the tests that compare the schema version with a literal number

## Adding a setting

- Add the key and its default to `DEFAULTS` in `src/ziying/settings.py`
- Validate it in `update_settings()`: list it in `BOOL_SETTINGS`, `INT_SETTINGS` or `CHOICES`, or write a check that
  raises `ValueError` with a readable message
- Add it to `AppSettings` in `frontend/src/api.ts`
- Put a retired key in `REMOVED`, so an old backup or front end does not fail
- Theme and font ids are listed in both `src/ziying/settings.py` and `frontend/src/theme/`; a test compares them

## Adding an API route

- Routes live in `src/ziying/routes/`, a module with its own `APIRouter` for each part, listed in `ROUTERS` (`src/ziying/api.py`); the catch-all `spa` route
  (`pages.py`) stays last. A route that needs the time takes `now=Depends(clock)` and calls it
- A GET changes nothing: another page can make the browser ask
- Request models are module-level classes; item payloads are plain dicts (`Data`) that `content.py` validates; whole numbers are `Int`, in SQLite's range
- Raise `ValueError` for bad input (400), `FieldError` to name the field, `Incomplete` for missing fields
- An `IntegrityError` becomes a 409 by itself; catch `KeyError` and raise a 404
- A destructive route makes a backup first and needs an explicit confirmation (`/api/rebuild`)
- Every write may carry an `Idempotency-Key` (the client sends one with each): `install_idempotency()` in `api.py`
  answers a repeat with the stored response (`Idempotent-Replay: true`), keeps no 5xx and drops keys after 24 hours.
  Its `idempotency` table is not in `FULL_TABLES`: replays are not data and stay out of backups
- An answer may carry `answered_at` (one kept while the server was down): `answer_time()` moves it to the nearest allowed time,
  `stored_answer()` finds one stored before, also after its key was dropped
- Test it with the `client` or `loaded` fixture of `tests/conftest.py` (temporary folder, fake clock)
- A fixed number for a day must hold in every time zone (a card is due at the local start of a study day): check it in UTC too, as CI runs there (`TZ=UTC0`)

## What comes from outside

- Every write goes through the request layer (`src/ziying/request_layer.py`), the outermost: Host, Origin, sizes, and the headers of every answer. Nothing goes
  around it; the dev server adapts to it (`frontend/vite.config.ts`), never the other way round. A test client needs `base_url="http://127.0.0.1"`
- Every path from a request or a file goes through `paths.relative()`, before anything touches the disk, then `paths.inside()` for the folder
- A new type of upload needs its extension and its first bytes (`UPLOADS`), and its content type (`TYPES`), in `src/ziying/media.py`
- A new source of scripts, pictures or sounds in the page needs a place in `content_security_policy()`; the walkthrough's round `policy` has to show it
- Types and ranges are checked where the data comes in (`src/ziying/checks.py`), with a readable `ValueError`. Never a general `except TypeError`
- A cell of a CSV export that a spreadsheet would take for a formula gets an apostrophe (`csv_cell()`), which the import takes off again

## Scheduler

- Parameters and their defaults live only in `Sm2StepsParams` (`src/ziying/scheduler/sm2_steps.py`), their
  descriptions in `PARAM_DOCS` beside it
- `tests/test_scheduler.py` holds the expected intervals: they must keep passing unchanged
- `preview()` must equal `apply()`: the fuzz is seeded by card id and review count
- Register another algorithm in `_FACTORIES` (`src/ziying/scheduler/__init__.py`)
- A review card's `due_at` is a day start: the study day of its last review plus its interval in days. Due is
  compared by study day (`due_now_sql()` in `reviews.py`, the only definition); learning steps keep exact minutes.
  A change of `day_start_hour` moves every review due date to the new hour (`reanchor_review_due()` in `db.py`, also
  run by `migrate_to_v11()`); `rebuild()` gives the same dates
- Intervals leave the server as numbers (`interval_of()`); `formatInterval()` in `format.ts` words them

## Recordings and stroke GIFs

- Added without asking (`src/ziying/pronounce.py`): a recording on saving and importing a character (`fill_recording()` in
  `content.py`), older gaps once by `FILL` in a thread after the start. Its marker is written at the end, so a stopped run goes on at
  the next start. GIFs are made in the browser (`frontend/src/mediaFill.ts`, in the worker `strokeWorker.ts`)
- `GET /api/missing-media` lists only what cannot be completed, characters only: a word has no recording and is never missing one

## Import

- The dry run does the real import inside a transaction and rolls it back, so it reports exactly what would happen
- One problem in any row writes nothing; importing the same file twice changes nothing
- Links between objects and characters are made last, when both exist (`import_links()`): the given ones, then the same glyphs,
  except pairs marked `"unlinked": true` (unlinked by hand; exports keep the mark); different glyphs are an error
- An empty value never erases a stored one, and never unlinks. New items get their cards; existing cards and the review log do not change

## What a form asks

- `GET /api/existing?entity=&key=` (`existing_item()`): the item with that key as saving would compare it, or null
- `suggest_palace()`: only the user's guests and places; -u and -ü are two places (dù, nǚ), jū takes -ü before -u
- An object's stroke GIF made by the app goes when its glyph changes (`save_simple()`); an uploaded one stays

## Readings (`readings.py`)

- A character's other reading counts when an HSK word or a word of the user's reads it that way: `other_readings()`, used by the
  `scene_read` prompt, the panels and the pages. The neutral tone of the same syllable (友 you) and the r of 儿 are no other
  readings, another syllable is (和 huo). Every reading of the dictionary stays in the character form
- An HSK word with several pinyin in the dictionary has one chosen by hand in `word_pinyin.tsv` (`word_choices.py`), with its source, for
  every place that suggests a word or fills in its pinyin. It proves no reading, unless its row says `yes`; saved words never change
- `other_readings.tsv`: a meaning that fits the example word, where the dictionary's first misleads; only from CC-CEDICT, shortened
  at most. A reading with none of its own (提 dī) has the word's
- The prompt of a review names only the other readings, never the right one

## The next card (`next_card()` in `reviews.py`)

- Cards due: at least `SPACING` (5) other cards between two that `shares_hanzi()`; the first in the old order that is far enough, with none the one
  whose related card was answered the longest ago. Only the order: never a date, a count or a card left out (`tests/test_spacing.py`)
- Worked out from the session's own answers in the log, nothing stored: Undo, a reload and a session gone on with give the same card.
  A card suspended with Never show again leaves no answer, so it does not count as shown
- New cards keep the lesson order (guest, place, object, read, write): it teaches the parts first. A card back after Incorrect keeps its delay
