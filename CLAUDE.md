# Zìyǐng 字影

## What this is

- A local-first spaced-repetition app for Chinese characters, with memory-palace mnemonics. In beta.
- Backend: Python, FastAPI and SQLite in `src/ziying/`.
- Frontend: React, TypeScript and Vite in `frontend/`, built into `src/ziying/static/`, which is committed.

## Commands

From the repository root:

- Start the app: `uv run ziying` (port 8714; `--no-browser`, `--port N`)
- Work on throwaway data: `uv run ziying --data <folder> run --port N` (`--data` goes before the command)
- Download recordings, dictionary and stroke data, once: `uv run ziying setup` (asks first)
- All backend tests: `uv run pytest`
- One test file: `uv run pytest tests/test_scheduler.py`
- Back up: `uv run ziying backup`
- Restore, with the app stopped: `uv run ziying restore <zip>`
- Replay the review log through the current scheduler settings: `uv run ziying rebuild`

From `frontend/`, with Node 20.19+ or 22.12+:

- Dev server: `npm run dev` (port 5173, proxies `/api` and `/media` to an app running on port 8714)
- Build into the package: `npm run build`
- TypeScript check alone: `npx tsc -b`
- All tests: `npm test`; one file: `npm test -- src/format.test.ts`
- On Node 21: `npm run build:node21`, `npm run test:node21`, and for the dev server
  `node --import ./tools/node21-compat.mjs node_modules/vite/bin/vite.js`

Playwright walkthrough, against a scratch app (never the user's):

- Make an empty scratch folder and copy into it the `resources` folder of a data folder where `setup` has run
- From the root: `uv run ziying --data <scratch folder> run --no-browser --port 8716`
- From `frontend/` (`WALK_ONLY=layers,ux`: some rounds, one scratch app a part): `node tools/ui-walkthrough.mjs http://127.0.0.1:8716 [output folder outside the repository]`

## Where things live

- `src/ziying/db.py`: data folder, connections, schema, migrations, `Tx`
- `src/ziying/scheduler/`: the `Scheduler` protocol (`base.py`) and the algorithm (`sm2_steps.py`)
- `src/ziying/settings.py`: defaults and validation; `src/ziying/labels.py`: the renameable terms
- `src/ziying/content.py`: items, completeness, card sync, levels, word unlocking
- `src/ziying/reviews.py`: queue, sessions, answering, undo, rebuild, statistics
- `src/ziying/importer.py`: import, export, full restore; `src/ziying/backup.py`: backup zips
- `src/ziying/api.py`: every route; `src/ziying/cli.py`: every command
- `src/ziying/resources.py`: what `setup` downloads; `src/ziying/licenses/`: licence texts
- `frontend/src/pages/`: one file per page, routed in `frontend/src/App.tsx`
- `frontend/src/components/`: shared parts. Dialogs: `Modal` in `Pickers.tsx` on `DialogFrame.tsx`; `CreateDialog.tsx`,
  `ItemDialog.tsx`, `Select.tsx`, `Field.tsx`, `Toast.tsx`, `GroupedList.tsx`, `Peek.tsx`
- `frontend/src/components/anchor.ts`: popovers on `<body>` beside the control that opened them
- `frontend/src/theme/`: colours (`themes.ts`), fonts (`fonts.ts`), background patterns (`patterns.ts`)
- `frontend/src/entry.ts`: history entries (where a page was opened from);
  `frontend/src/components/LeaveForm.tsx`: Esc and saving on form pages
- `frontend/src/format.ts`: every date, time and number shown
- `frontend/src/scroll.ts`: where the page scrolls (`<main>` from 760 px up, the window on a phone)
- `frontend/src/viewport.ts`: what a phone's keyboard leaves of the screen (`--vvh`), for full-screen dialogs
- `frontend/src/settingsIndex.ts`: every setting by name, for the global search and Settings' pages on a phone (`More.tsx`)
- `frontend/src/motion.ts`: the motion tokens (rules: `.claude/rules/frontend-motion.md`); `frontend/src/layoutMove.ts` and
  `frontend/src/peekRoom.ts`: the sidebar's and the peek panel's layout moves
- `frontend/src/api.ts`: typed API client. GET cache: a page whose data is fresh (60 s) and untouched by a write
  since (`affects()`) opens at once, never with old numbers; every write carries an idempotency key
- `frontend/src/shortcuts.ts`: every keyboard shortcut; `frontend/src/nav.ts`: pages and their G keys
- `tests/`: backend tests and repository scans; frontend tests sit in `frontend/src/` as `*.test.ts(x)`

## Domain vocabulary

- Guest: a person for a pinyin initial (`f-`). Place: a location for a pinyin final (`-ei`)
- Spot: one of the five areas of a place, one per tone (5 is the neutral tone)
- Object: a component of a character (`冫`). Scene: the optional story that links guest, spot and objects
- Linked object: an object that is also a character (`日`), one to one through `object.character_id`
  - Shared, always the character's: the glyph, the stroke GIF and the recording. The object's own: name, notes, card
  - Linked and unlinked only by the user (`link_object()`, `unlink_object()` in `content.py`), never automatically: in the
    character form ("Also use as an object") or Import and backup's finder; an object's dialogs only show the link
  - Its card has no sound, and asks meaning to glyph like every object
- Card kinds, prompt to answer:
  - `guest`: initial to name; `place`: final to name; `object`: meaning to glyph
  - `scene_read`: hanzi to keyword and pinyin; `scene_write`: keyword to hanzi
  - `word_read`: word to meaning and pinyin
- Level: an open-ended number. A guest, place or object without its own level uses the lowest level of the
  characters that use it (`LEVEL_SQL`); for a linked object, its own character counts too
- A word card is locked until the `scene_read` card of each of its characters qualifies; the `word_unlock`
  setting says when (`introduced`, `review` or `mastered`)
- Mastered: every card of the character is in state `review` with an interval of at least
  `mastered_interval_days` (21 by default), kept in the `mastery` table; a guest, place, object or word when its card
  is. One status per item (`CHARACTER_STATUS_SQL`, `item_status()` in `content.py`) for lists, panels and Progress
- Level in progress: the level of the next new card that is not a word; when none is left, the highest level with a
  reviewed card (`learning_now()` in `reviews.py`). Internal: it only picks the row the Characters mosaic highlights.
  Levels group characters, they do not measure progress: never show anyone a "current level"

## Hard rules

- `review_log` is append-only except for undo (`undo_last()` deletes the last row), `replay()` (rewrites computed columns, for
  rebuild and a changed rating) and `reset_progress()` in `reviews.py`, and item deletion in `content.py` (the log rows go too)
- A rating changed in the summary (`change_rating()`) is a new row that `replaces` the answer and the card's later ones in that
  session. Count and replay answers from `ANSWERS` (`reviews.py`), never from `review_log` itself
- A card's state is always reproducible from `review_log`. `rebuild()` uses the current scheduler settings, so results
  change after a settings change, by design; suspension and the introduction date survive it
- The scheduler is pure: `preview()` and `apply()` behind the `Scheduler` protocol, no database, no clock
- Schema changes are numbered, idempotent migrations (`PRAGMA user_version`), each with a test
- Never invent learning data, and never show placeholder numbers in the UI
- Local-first: no CDN and no network calls at runtime, except the setup the user confirms. Fonts, icons and
  libraries are bundled
- Every bundled asset is listed with its licence on the Licences page (`frontend/src/pages/Licences.tsx`)
- No references to third-party courses, their products or method names (`tests/test_names.py`)
- A whole review works from the keyboard alone
- The app never judges typed answers: it shows the correct answer next to what was typed, and the user rates
- Dates are en-GB, always through `frontend/src/format.ts`. An item's date (due dates in lists, panels and tables)
  always includes the year; a short message about the next few days ("Next card due on 16 December") may omit the
  current year; the Dashboard header keeps its full date
- Hanzi always use the system CJK stack (`--font-hanzi`); no CJK font is bundled

## Known pitfalls

- `~/Ziying` is the user's real data and the default of every command. Pass `--data` or set `ZIYING_HOME`
- On Windows a running app locks `ziying.exe`: after a version change `uv run` fails until the app is stopped.
  `uv run --no-sync <command>` works meanwhile. Never stop the user's app
- SQLite connections need `check_same_thread=False`, and each request gets its own (`get_conn` in `api.py`)
- `with db.connect() as c` does not close the connection: use `contextlib.closing`
- Pydantic request models live at module level in `api.py`; inside a function FastAPI reads the body as a query
  parameter and answers 422
- CLI commands open the database through `_open()` or `prepare_database()`: `connect()` alone fails when the data
  folder is missing, and skips the backup before a migration
- New cards are ordered by the lesson position of characters of the item's own level only: a character of another
  level that uses the same guest, place or object must not move it (`ORDER_SQL` in `reviews.py`)
- A linked object's new card comes at whichever is first: right before the first character that uses it, or right after
  its own character's scene cards (`KIND_RANK_SQL` in `reviews.py`)
- `DialogFrame` and other code check `selectOpen()` before acting on Esc: the first Esc belongs to an open `Select`
- `ItemDialog.tsx`, `App.tsx` and the pages form an import cycle: constants a page reads while loading go into a
  file of their own, as `frontend/src/components/dialogFields.ts` does
- The dev server does not proxy `/resources`, so recordings and stroke data do not load there; check them in a build
- Do not rebuild the frontend while a walkthrough runs: the app serves the same static files
- `tests/test_names.py` scans every file, this one too, for forbidden words; write MiB for megabytes

## Workflow

- For non-trivial changes, present a plan and wait for approval
- Done means: backend and frontend tests pass, the TypeScript check and the build pass, and the walkthrough has no
  failed step and no console error
- Commits follow Conventional Commits, in English: `<type>(<scope>): <description>`
  - types: `feat`, `fix`, `refactor`, `style`, `docs`, `test`, `perf`, `chore`, `build`, `ci`
  - the title is short and says what changed; never "update", "changes" or "various fixes". A larger change gets a body
    with the reasons and the technical decisions
  - one logical change per commit: unrelated changes go into separate ones
  - read `git status` and the whole diff before writing the message, and describe only what is in it
  - after a change, propose the message or the split into commits; commit and push only when the user says so
- Commit the rebuilt `src/ziying/static/` together with the source change
- Beta: no changelog file and no version bumps until v1.0.0, unless the user asks; the changelog starts with v1.0.0
- Screenshots are for checking your own work: never save or commit them, and delete any you create
- Visual checks use Sky after rain, light and dark, plus one other theme family
- When you change a convention, update this file or the matching file in `.claude/rules/` in the same change
