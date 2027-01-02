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
- All backend tests, side by side: `uv run pytest`; one file: `uv run pytest -n 0 tests/test_scheduler.py`
- The hooks, once per clone: `uv run python scripts/guard.py install` (pre-commit: the formatters, the linters, gitleaks, typos and `guard.py`)
- Back up: `uv run ziying backup`; restore, with the app stopped: `uv run ziying restore <zip>`
- Replay the review log through the current scheduler settings: `uv run ziying rebuild`

From `frontend/`, with Node 20.19+ or 22.12+:

- Dev server: `npm run dev` (port 5173, proxies `/api` and `/media` to an app running on port 8714)
- Build into the package: `npm run build`; TypeScript check alone: `npx tsc -b`
- All tests: `npm test`; one file: `npm test -- src/format.test.ts`. `npm run lint` has 0 findings, `npm run format` writes the layout (`.claude/rules/ci.md`)
- On Node 21: `npm run build:node21`, `npm run test:node21`, and for the dev server `node --import ./tools/node21-compat.mjs node_modules/vite/bin/vite.js`

Playwright walkthrough, against a scratch app (never the user's):

- From `frontend/`: `node tools/walkthrough.mjs <resources folder> [parts] [round,round]`, the `resources` folder of a data folder where `setup` has run (copied, never changed).
  It starts a scratch app for each part (4 by default, 1 for one long run) and deletes everything at the end
- The rounds are in `ui-walkthrough.mjs`; `asSetUp()` gives each the setup's progress and settings, `go()` waits for the page itself: no fixed pauses for loading

## Where things live

- `src/ziying/db.py`: data folder, connections, schema, migrations, `Tx`
- `src/ziying/scheduler/`: the `Scheduler` protocol (`base.py`) and the algorithm (`sm2_steps.py`)
- `src/ziying/settings.py`: defaults and validation; `src/ziying/labels.py`: the renameable terms
- `src/ziying/content.py`: items, completeness, card sync, levels, word unlocking
- `src/ziying/reviews.py`: queue, sessions, answering, undo, rebuild, statistics
- `src/ziying/importer.py`: import, export, full restore; `src/ziying/backup.py`: backup zips
- `src/ziying/api.py`: the app, error answers, idempotency; `src/ziying/routes/`: every route, a module a part, `pages.py` last; `src/ziying/cli.py`: every command
- From outside: `src/ziying/request_layer.py` (who may ask, sizes, headers), `src/ziying/paths.py`, `src/ziying/media.py` (file types), `src/ziying/checks.py` (types, ranges), `src/ziying/hanzi.py` (what counts as Chinese)
- `src/ziying/resources.py`: what `setup` downloads; `src/ziying/licenses/`: licence texts; `src/ziying/pronounce.py`: recordings
- `frontend/src/pages/`: one file per page, routed in `frontend/src/App.tsx`
- `frontend/src/components/`: shared parts. Dialogs: `Modal` in `Pickers.tsx` on `DialogFrame.tsx`; `CreateDialog.tsx`,
  `ItemDialog.tsx`, `Select.tsx`, `Field.tsx`, `Toast.tsx`, `GroupedList.tsx`, `CardRows.tsx`, `StateBar.tsx`, `Peek.tsx`, `History.tsx`, `Pager.tsx`, `TipButton.tsx` (every tooltip: `Tipped`, `TipButton`); the tables' columns: `tableColumns.ts` (Places has its own)
- `frontend/src/autoFill.ts`: values filled in for a hanzi, `ExistingCard.tsx`: "You already have this"; `frontend/src/components/anchor.ts`: popovers on `<body>`; `DayPanel.tsx` beside it: a day's cards in the panel
- `frontend/src/entry.ts`: where a page was opened from, and whether that very opening is still shown (`useStillOpen()`); `frontend/src/components/LeaveForm.tsx`: Esc, leaving and saving on form pages (`useDialogGuard.ts` for dialogs, `useWaitingSave.ts`); `frontend/src/motion.ts`: the motion tokens;
  `frontend/src/layoutMove.ts`, `frontend/src/peekRoom.ts`: the layout moves
- `frontend/src/format.ts`: every date, time and number shown; `frontend/src/toastText.ts`: every toast's text
- `frontend/src/sceneMarks.ts`: a scene's formatting, plain text (`**bold**`, `{guest:Linda}`), drawn by `SceneText.tsx`, never as HTML;
  written in `SceneEditor.tsx` (Tiptap, loaded on its own; `sceneDoc.ts`: a highlight is one node); an unchanged line stays as it was
- `frontend/src/scroll.ts`: where the page scrolls (`<main>` from 760 px up); `frontend/src/viewport.ts`: what a phone's keyboard leaves (`--vvh`)
- `frontend/src/settingsIndex.ts`: every setting by name, for the global search and Settings' pages on a phone (`More.tsx`); `frontend/src/importFile.ts`: a file to import, read once
- `CHANGELOG.md`: the text of What's new (`WhatsNew.tsx`), a sentence a series in its introduction (`frontend/src/changelog.ts`); `pyproject.toml` alone holds the version (`about.py`)
- `frontend/src/api.ts`: typed API client. GET cache: a page whose data is fresh (60 s) and untouched by a write
  since (`affects()`) opens at once, never with old numbers; every write carries an idempotency key
- `frontend/src/connection.ts`: asking a stopped server again; `frontend/src/keptAnswer.ts`: the one answer it did not take; `frontend/src/shortcuts.ts`: every keyboard shortcut;
  `frontend/src/nav.ts`: pages and their G keys; `frontend/src/webAddress.ts`: source links; `frontend/src/hanzi.ts`: what counts as Chinese, as on the server
- `frontend/src/theme/`: colours, fonts, patterns; `tests/`: backend tests and repository scans; `frontend/src/*.test.ts(x)`; CI: `.github/workflows/`, `.claude/rules/ci.md`

## Domain vocabulary

- Guest: a person for a pinyin initial (`f-`), in one of the user's own categories or in none (`guest_categories.py`; no fixed ones, never needed). Place: a location for a pinyin final (`-ei`). Spot: one of its five areas, one per tone (5: neutral)
- Object: a component of a character (`冫`). Scene: the optional story that links guest, spot and objects
- Linked object: an object that is also a character (`日`), one to one through `object.character_id`
  - Shared, always the character's: glyph, stroke GIF. The recording is the character's alone. The object's own: name, notes, card (no sound)
  - The same glyph links by itself on saving and importing (`link_same_glyph()` in `content.py`), except a pair unlinked by
    hand (`object.unlinked`): Unlink, with Undo (`relink_object()`), in the link's row (`LinkRow`), on the character's page and in the object's dialog
- Card kinds, prompt to answer:
  - `guest`: initial to name; `place`: final to name; `object`: meaning to glyph
  - `scene_read`: hanzi to keyword and pinyin; `scene_write`: keyword to hanzi
  - `word_read`: word to meaning and pinyin
- Level: an open-ended number. A guest, place or object without its own uses the lowest level of the characters that use it, a linked object's own character too (`LEVEL_SQL`)
- A word card is locked until the `scene_read` card of each of its characters qualifies; the `word_unlock` setting says when (`introduced`, `review` or `mastered`)
- Mastered: every card of the character is in state `review` with an interval of at least
  `mastered_interval_days` (21 by default), kept in the `mastery` table; a guest, place, object or word when its card
  is. One status per item (`CHARACTER_STATUS_SQL`, `item_status()` in `content.py`) for lists, panels and Progress
- Levels group characters, they do not measure progress: never show a "current level"
- HSK level: 1 to 6, or 7 for the band "HSK 7–9", of a character or word, from the lists of November 2025 (`src/ziying/hsk.py`), never stored; always "HSK 1"
  (`frontend/src/hsk.ts`), never "Level 1". Main reading: as most HSK words read it, exceptions in `main_readings.tsv` (`readings.py`).
  Other readings are learned through words: `other_readings()`, the one rule (backend.md)

## Hard rules

- `review_log` is append-only except for undo (`undo_last()` deletes the last row), `replay()` (rewrites computed columns, for
  rebuild and a changed rating) and `reset_progress()` in `reviews.py`, and item deletion in `content.py` (the log rows go too)
- A rating changed in the summary (`change_rating()`) is a new row that `replaces` the answer and the card's later ones in that
  session. Count and replay answers from `ANSWERS` (`reviews.py`), never from `review_log` itself. Only in the latest session, for
  a card without a later answer (`check_rating_open()`, 409), and only on the summary right after it (`justEnded.ts`)
- No queue of answers: a review keeps the one the server did not take and sends it again (`.claude/rules/frontend-errors.md`)
- A card's state is always reproducible from `review_log`. `rebuild()` uses the current scheduler settings, so results
  change after a settings change, by design; suspension and the introduction date survive it
- The scheduler is pure: `preview()` and `apply()` behind the `Scheduler` protocol, no database, no clock
- Schema changes are numbered, idempotent migrations (`PRAGMA user_version`), each with a test
- Never invent learning data, and never show placeholder numbers in the UI
- Local-first: no CDN and no network calls at runtime, except the setup the user confirms; everything is bundled
- Every bundled asset is listed with its licence on the Licences page (`frontend/src/pages/Licences.tsx`) and in `THIRD_PARTY_NOTICES.md`. A licence that `tests/test_third_party.py` doesn't allow: ask first
- Nothing of the user's own may ever become public: in no file, built file, commit message, tag or release text. No names of guests, places, spots or objects, keywords,
  scenes, notes, names of recordings, **also when it is an ordinary word**: "by accident" is no excuse, take another word. An example in feedback is the user's own data: never
  copy it. Tests, the walkthrough and screenshots use the one made-up set, `examples/example-content.json` (`.claude/rules/test-data.md`). No copy of a database, screenshot or
  recording as a test file. The hooks check every commit, its message and every push with `scripts/private_data.py` (it only reads `~/Ziying`; never in CI) and stop at a match, or when they can't run
- Never `--no-verify`, `SKIP=` or a forced push. Never push, tag or publish a release without my OK in that conversation; the text of a release, an issue or a
  pull request goes through `uv run python scripts/guard.py text FILE` first. Copies of my data for a test: one temporary folder, deleted at the end, after an error too; the report says so
- No references to third-party courses, their products or method names, commit messages too (`tests/test_names.py`; a credited source only where it is credited)
- A whole review works from the keyboard alone
- The app never judges typed answers: it shows the correct answer next to what was typed, and the user rates. Only another reading of the character typed on a
  `scene_read` card is said, once, before the answer (`ReadingNote`). Drawing: Guided (stroke checks, a suggested rating once finished) while new or learning, Free
  after (neither; after Show answer red numbers for wrong and missing strokes, only when sure: `strokeCheck.ts`); `drawing_mode`, D for one card. Writing cards have no field
- Dates are en-GB, always through `frontend/src/format.ts`: the full date with the year everywhere; "30 Dec" only on phones, without
  the current year. A time only for a learning card due today, never the study day's 04:00
- Hanzi always use the system CJK stack (`--font-hanzi`); no CJK font is bundled, except the small subset for rare components
  missing from system fonts (`uv run python scripts/rare_glyphs.py check` lists glyphs in neither, `build` makes it)

## Known pitfalls

- `~/Ziying` is the user's real data and the default of every command. Pass `--data` or set `ZIYING_HOME`
- On Windows a running app locks `ziying.exe`: after a version change `uv run` fails until the app is stopped. `uv run --no-sync <command>` works meanwhile. Never stop the user's app
- SQLite connections need `check_same_thread=False`, and each request gets its own (`get_conn` in `src/ziying/routes/common.py`)
- `with db.connect() as c` does not close the connection: use `contextlib.closing`
- Pydantic request models live at module level in `src/ziying/routes/`; inside a function FastAPI reads the body as a query parameter and answers 400
- CLI commands open the database through `_open()` or `prepare_database()`: `connect()` alone fails when the data folder is missing, and skips the backup before a migration
- New cards are ordered by the lesson position of characters of the item's own level only: a character of another
  level that uses the same guest, place or object must not move it (`ORDER_SQL` in `reviews.py`). Without a stored position
  (no form sets one) a character comes after those with one, as added (`lesson_sql()` in `content.py`)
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
- Done means: backend and frontend tests pass, the TypeScript check and the build pass, and the walkthrough has no failed step and no console error
- Commits follow Conventional Commits, in English: `<type>(<scope>): <description>`
  - types: `feat`, `fix`, `refactor`, `style`, `docs`, `test`, `perf`, `chore`, `build`, `ci`
  - the title is short and says what changed, never "update" or "various fixes"; a larger change gets a body with the reasons
  - one logical change per commit: unrelated changes go into separate ones
  - read `git status` and the whole diff before writing the message, and describe only what is in it
  - after a change, propose the message or the split into commits; commit and push only when the user says so
- Commit the rebuilt `src/ziying/static/` together with the source change
- User-visible changes go to CHANGELOG.md through the changelog skill; versions change only when I ask for a release.
- Screenshots are for checking your own work: never save or commit them, and delete any you create
- Visual checks use Sky after rain, light and dark, plus one other theme family
- When you change a convention, update this file or the matching file in `.claude/rules/` in the same change
