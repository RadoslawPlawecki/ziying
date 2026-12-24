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
- Test it: build the older database, set its `user_version`, run `init_db()`, compare rows
  (`tests/test_migration.py`; `tests/test_sessions.py` for added columns)
- Update the tests that compare the schema version with a literal number

## Adding a setting

- Add the key and its default to `DEFAULTS` in `src/ziying/settings.py`
- Validate it in `update_settings()`: list it in `BOOL_SETTINGS`, `INT_SETTINGS` or `CHOICES`, or write a check that
  raises `ValueError` with a readable message
- Add it to `AppSettings` in `frontend/src/api.ts`
- Put a retired key in `REMOVED`, so an old backup or front end does not fail
- Theme and font ids are listed in both `src/ziying/settings.py` and `frontend/src/theme/`; a test compares them

## Adding an API route

- Routes live inside `create_app()` in `src/ziying/api.py`, before the catch-all `spa` route
- Request models are module-level classes; item payloads are plain dicts that `content.py` validates
- Raise `ValueError` for bad input (400), `FieldError` to name the field, `Incomplete` for missing fields
- An `IntegrityError` becomes a 409 by itself; catch `KeyError` and raise a 404
- A destructive route makes a backup first and needs an explicit confirmation (`/api/rebuild`)
- Every write may carry an `Idempotency-Key` (the client sends one with each): `install_idempotency()` in `api.py`
  answers a repeat with the stored response (`Idempotent-Replay: true`), keeps no 5xx and drops keys after 24 hours.
  Its `idempotency` table is not in `FULL_TABLES`: replays are not data and stay out of backups
- Test it with the `client` or `loaded` fixture of `tests/conftest.py` (temporary folder, fake clock)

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

## Import

- The dry run does the real import inside a transaction and rolls it back, so it reports exactly what would happen
- One problem in any row writes nothing; importing the same file twice changes nothing
- Links between objects and characters are made last, when both exist (`import_links()`); different glyphs are an error
- An empty value never erases a stored one, and never unlinks. New items get their cards; existing cards and the review log do not change
