# Ziying 字影

A local, private app for learning hanzi with a **memory palace** and spaced repetition. Each
character becomes a short scene: a **guest** (the pinyin initial) meets you in a **place** (the
final), at one of its five **spots** (the tone), using **objects** (the components). Everything runs
on your computer: no accounts, no cloud, and your data is one folder you can copy.

Ziying is an independent app by Radosław Pławecki, released under the MIT licence. It contains no
course material: every guest, place, spot, object, keyword and scene is something you enter or import.

## Quick start

1. Install [uv](https://docs.astral.sh/uv/getting-started/installation/) once. On Windows, in
   PowerShell: `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"`.
   On macOS or Linux: `curl -LsSf https://astral.sh/uv/install.sh | sh`.
2. Start it: double-click `start.bat` (Windows), run `./start.sh` (macOS / Linux), or run
   `uv run ziying` inside the folder.
3. Optional but recommended, once: `uv run ziying setup` (see *Resources* below).

The app opens <http://127.0.0.1:8714> in your browser. Stop it with Ctrl+C in the terminal. You don't
need Node.js: the interface is already built into `src/ziying/static/`.

## Resources: `ziying setup`

The app never uses the network while it runs. Pronunciation, the dictionary and stroke data are
downloaded once, after you confirm, with `uv run ziying setup` (or **Settings → Resources**). Setup
shows the sizes, verifies checksums and records versions in `resources/manifest.json`.

| Resource | Used for | Source | Licence |
| --- | --- | --- | --- |
| Syllable recordings, every syllable in every tone (about 30 MiB) | Audio on cards | github.com/davinfifield/mp3-chinese-pinyin-sound | Public domain (Unlicense) |
| CC-CEDICT (about 4 MiB) | Suggested readings and glosses for characters and words | mdbg.net | CC BY-SA 4.0 |
| hanzi-writer-data 2.x (about 13 MiB) | Stroke GIFs and the writing quiz | npm | Arphic Public License |

If `ffmpeg` is installed, the recordings are converted to Opus/WebM to save space; otherwise they
stay MP3. Without any resource the app still works: each feature just says what is missing.
`uv run python scripts/audio_coverage.py` reports how many dictionary syllables have no recording.

## Where your data lives

Everything is in one data folder, by default `~/Ziying` (on Windows `C:\Users\<you>\Ziying`):

| Path | What |
| --- | --- |
| `ziying.db` | SQLite database: content, cards, review history, settings |
| `media/` | Audio, sketches and stroke-order GIFs attached to your items |
| `resources/` | What `ziying setup` downloaded |
| `backups/` | A zip made automatically at every start (the last 14 are kept) |

Use another folder with `uv run ziying --data D:\Chinese\Ziying` or the `ZIYING_HOME` variable.

**Upgrading from an earlier version.** Starting the app upgrades the database automatically, after a
backup, in one transaction. To bring over a data folder from somewhere else:
`uv run ziying migrate --from <old folder or .db file>`. The source is never changed; if the data folder
already has content, add `--replace` (it is backed up first). Items from earlier versions that are not
complete are listed under **Needs attention**; their cards are paused (history kept) until you complete them.

## Vocabulary and labels

The app's terms are guest, place, spot, object and scene. **Settings → Vocabulary** renames every
visible term (singular and plural), the five review types and the four ratings. Presets: *Memory
palace* (default), *Theatre* (Performer, Stage, Mark, Prop, Scene) and *Custom*. Labels change only
what is displayed: never your data, the API or the file formats.

## What you enter

Every item is complete and every item is reviewed: the editor disables Save and lists what is missing,
and an import with any incomplete row writes nothing.

| Item | Required | Cards |
| --- | --- | --- |
| **Guest** | initial (`f-`), name, category: male, female, fictional or custom (its name is a setting, e.g. *Animal*) | Guest review |
| **Place** | final (`-ei`), name; it always has five spots, one per tone (5 = neutral) | Place review |
| **Spot** | a name per tone, set on the place's page; each place has its own spots | – |
| **Object** | glyph and meaning | Object review |
| **Character** | hanzi (one), keyword, pinyin with the tone mark of its tone (no mark only for tone 5), tone 1–5, level, guest, place, a named spot for that place and tone, at least one object; the scene is optional | Scene · read and Scene · write |

Guests, places and objects are picked with searchable fields: type an initial, a final, a glyph or a
meaning; nothing is ever created without a small form you confirm. A character's spot is not stored on it:
it is always its place's spot for its tone, shown live in the editor.

Guests, places and objects have their own cards and an optional level. Created from the character
editor, they get the character's level, which you can change in the same form; left empty, an item
takes the lowest level of the characters that use it.

The sidebar has Dashboard, Review (with the number of cards due), Levels and a foldable **Library** section:
Characters, Words, Guests, Places and Objects, each with its count. Old `#/cards`, `#/characters`, `#/guests`…
addresses lead to `#/library/…`. Guest and object rows open a small edit dialog (`Enter` or a click);
characters, words and places open their page.
Guests, places, objects and words can also be added from the **add row** under their toolbar: `Enter` adds,
the row empties (level included) and the cursor goes back to its first field, the new row is highlighted
and scrolled into view, and a message offers **Undo** for 5 seconds (for a place also **Open**). A problem
is shown under the field that caused it, and what you typed stays.
To stop reviewing an item, use **Suspend from review** (its cards and history stay; *Unsuspend* brings it
back). Deleting is in the ⋯ menu and asks you to type the item's hanzi, initial, final or glyph.

**Audio and stroke GIF are attached automatically.** As soon as you type a hanzi, the editor looks it up
in CC-CEDICT. One reading (土 → tǔ) fills pinyin and tone as a suggestion and attaches the recording `tu3`;
several readings (多音字: 吐, 肚, 干) are listed with their glosses and nothing is attached until you choose.
Changing pinyin or tone by hand re-attaches the matching recording; you can use your own file or remove it.
The stroke-order GIF is made in the browser from the stroke data and previewed; both are stored on Save.
Objects get a GIF the same way. **Characters → Generate missing audio and GIFs** fills in older items
and lists the 多音字 that need your choice (it is in the ⋯ menu of the Characters page). Audio and GIF are never required.

**Typing a hanzi fills in what it can**: the keyword (the dictionary's first meaning), pinyin and tone
(when there is one reading), the guest and place its initial and final point to (only ones you already
created), and the level of the last character you saved. Filled-in fields are marked until you change them.
**Save and add next** (`Ctrl+Enter`) saves and opens an empty form for the next character; **Save and close**
(`Ctrl+S`) returns to the list. A short message at the bottom confirms the save, with a link to the character.

**Lists.** Every library list has a search field, **Filter** (pick a field, then a value; it becomes a chip
you can change or remove; works from the keyboard) and **Display** (group by, sort field and direction,
visible columns, fold or unfold every group). Characters filter by level, tone, guest, place, object, status
(new, learning, in review, mastered, suspended, needs attention) and audio or GIF; guests, places and objects
by level, status and "used by characters" (and their own extras). The search, filters, grouping and sort are
kept in the address, so a reload or a shared link shows the same list. Groups have sticky headers and remember
whether they are folded. `J`/`K` (or `↓`/`↑`) move through the rows, `Enter` opens one. Lists over 300 rows
draw only what is on screen.

**Keyboard everywhere:** `G` then `D` Dashboard, `R` Review, `L` Levels, `C` Characters, `W` Words, `U` Guests,
`P` Places, `O` Objects, `S` Settings; `[` folds the sidebar; `/` or `Ctrl+K` opens **search** across characters,
words, guests, places and objects (at most five of each). None of them act while you type or during a review.

**A place's spots** are shown read-only. **Edit spots** turns all five into fields; **Save spots** (`Ctrl+Enter`)
stores them together, **Cancel** (`Esc`) drops the changes. Nothing is saved on its own: while there are
unsaved changes the page says so and asks before you leave it.

**Needs attention** lists incomplete items with a small form for exactly what each one misses (a category,
a meaning, a spot name…), so they can be completed in place; their cards come back at once.

## Words

A **word** is two or more hanzi, e.g. 人口. Words live in **Cards → Words**: a list (word, pinyin, meaning,
level, characters, status, due date) with search and filters for level, status and "has missing characters",
and an add row (word, pinyin, meaning, level) that fills pinyin and meaning from the dictionary when the word
has one entry. **New word** opens the full editor.
Each word has one card, **Word review**, with its own schedule.

**Required:** the word (2+ hanzi, hanzi only), pinyin with tone marks (tone numbers are accepted and stored as
marks: `ren2 kou3` → `rénkǒu`), meaning and level. The editor keeps Save disabled and lists what is missing.
As you type the word it shows one chip per character: known characters with their keyword (click to open
them), missing ones greyed with **Create character card**, which opens the character editor with that hanzi.
A character missing from the database never blocks saving a word.

**Dictionary suggestions** come from CC-CEDICT, as in the character editor: when the word has one entry,
its pinyin (in tone marks) and gloss are filled in at once and marked *Filled in automatically* until you
change them; when it has several, they are listed and you choose one. Choosing an entry never overwrites a
meaning you typed yourself, and typing another word replaces only the fields that were still suggestions. (Dictionaries installed before v0.3 hold single characters only:
reinstall CC-CEDICT in Settings → Resources to get words.)

**Unlocking.** A word card is **locked** until every character in it exists and has been *introduced* (its
scene · read card is no longer new). Settings → *A word unlocks when its characters are…*: introduced
(default), in review (graduated from learning) or mastered. Locked words are never shown, are not counted as
new or due and do not use the new-words limit; the queue checks locks every time, so a word unlocks as soon as
its last character qualifies. Suspending a character does not lock its words. The editor and the list say
why a word is locked ("Locked. You have not reviewed 一 and 半 yet. The word unlocks by itself once each of its
characters has had its first review.").

**New words per day** (default 5) is a limit of its own, counted apart from new character cards. In the new-card
order a word follows its level and position, after guest → object → scene read → scene write at that position.

Words have **no audio**: no recordings, no TTS, and `P` does nothing on a word card. The answer side of a
character card lists up to 8 words that contain it (**Used in words**).

## Reviewing

Each card has its **own schedule**, even within one character.

| Card | Prompt | Answer |
| --- | --- | --- |
| Guest review | "Who is your guest for f-?" | name, category, characters using it |
| Place review | "Which place is -ei?" | name, its five spots |
| Object review | "Which component is the object *Ice*?" | glyph, meaning, stroke GIF |
| Scene · read | the hanzi | keyword, pinyin, audio, stroke GIF, guest, place · spot, objects, scene |
| Scene · write | the keyword | the same |
| Word review | the word | meaning, pinyin, its characters (hanzi + keyword, or "Create character card"), notes |

**Scene · read and word cards** have two fields, *Keyword* (for a word: *Meaning*) and *Pinyin*; `Tab` and
`Shift+Tab` move between them, `Enter` reveals, and tone numbers turn into marks as you type (`ming2` → `míng`,
`lv4` → `lǜ`). The answer side shows each correct value with what you typed beside it, and the review log keeps
both typed fields.

Prompts never contain audio or the GIF. **Revealing the answer** plays the audio and starts the stroke GIF
next to the hanzi (Settings: *Play audio when the answer is shown*, *Play stroke GIF when the answer is
shown*, *Loop the GIF*, on by default). Rating stops them.

**Writing quiz.** When stroke data exists, scene · write and object cards replace the drawing pad with a
Hanzi Writer quiz that checks stroke order and direction. It never rates the card: it highlights a
suggested rating (default: 0 corrections → Good, 1–2 → Too hard, more or answer shown early → Incorrect;
thresholds in Settings) and stores the number of corrections in the review log.

**Two phases.** A session shows the cards that are due first (**Reviews · 12 of 31**), then the new ones
(**New cards · 3 of 10**). Between them a short screen says how many cards and minutes the reviews took:
`Enter` starts the new cards, `Esc` finishes the session. With nothing due a session starts with the new
cards; with no new cards it ends after the reviews. Cards that fall due during the new cards wait for the next
session. The summary shows the ratings of the whole session, a small table with each phase's ratings, cards,
recall, time and points, and lists every card rated **Incorrect**
(most often missed first), with links to edit it and to see its history.

**Too easy after Incorrect.** A card rated Incorrect cannot be rated Too easy again in the same session:
the button is greyed out, `4` does nothing, and the server refuses it. Undoing the Incorrect lifts this.

**Rating sounds.** Each rating plays a short, quiet tone made in the browser (no sound files): a low falling
pair for Incorrect, then low, middle and high for Too hard, Good and Too easy. The character's audio stops
first, and nothing plays while the window is hidden. Settings → Sound: *Rating sounds* On/Off (on by default)
and the volume (40% by default).

**Keyboard:** type → `Enter` reveals → `1` Incorrect, `2` Too hard, `3` Good, `4` Too easy (`Enter` = Good).
Also `P` replays the audio, `Space` restarts the stroke GIF, `E` edits in place, `Ctrl+Z` undoes the last
rating, `Ctrl+S` = never show again, `Esc` ends the session. On the dashboard, `Enter` starts reviewing.

## Levels

Levels are your own numbers, without an upper limit; a level appears as soon as an item uses it and can
be given a title. The **Levels** page lists each level with its characters, mastered bar and a **Review N**
button (N = cards due; "Up to date" when none; `R` on a focused level header does the same). Inside an open
level, a first row shows each card kind's new / learning / in review / mastered counts, then its characters
and words. Levels with nothing due start folded; the current level (the lowest one not fully mastered) starts
open. Sessions can cover one level, a range, "up to level N" or all, combined with card types
and modes (due, overdue, new). New cards come in order: level, position in the level, then guest → place →
object → scene read → scene write → word; by default only from the lowest level that still has new cards
(separately for words and for the other cards). Each level also shows its words: locked, new, learning and mature.

## Progress

Nothing distracts during a review except the progress bar. The dashboard is a grid of tiles: **Today** (a
brush ring of today's reviews, cards due now, new today and *Review all due*; its ⋯ menu starts sessions by
card type or level), **Streak**, **Characters mastered**, the **Activity** heatmap, **This week** (reviews,
recall, typical answer time, per active day, active days, points; with the change against the 7 days before
once there are two weeks of reviews), **Next 7 days** (⋯: 14 or 30 days, 12 weeks), **Current level**,
**Words**, **Milestones** and **Recent sessions**. Today's goal is every due card. The **streak** counts study
days; a character is **mastered** when every card of it is in review with an interval of at least 21 days.
The 16-week **activity heatmap** shows points per day (one column per week, Monday to Sunday; hover or click a
day). **Milestones** (100/250/500/1000 mastered, 7/30/100-day streaks, a level fully mastered, 100/250/500 words
learned) are shown once after a session and listed on the dashboard.
**Words learned** counts word cards in review with an interval of at least the mastered threshold; word
reviews count towards the daily goal like any other review.

**Points.** Every review earns points by its rating: Incorrect 1, Too hard 2, Good 3, Too easy 4. They
are counted from the review log (never stored separately) and shown per day, for today and in total, and
for each session in its summary.

**Reset progress** (Settings, at the end) starts over with the same content: every card becomes new and
the review history, streak, points, mastery and milestones are cleared. It asks you to type *reset progress*
and makes a backup first (`ziying restore` undoes it). The same from the command line: `ziying reset-progress`.

## The scheduler

The default algorithm, `sm2-steps` (`src/ziying/scheduler/sm2_steps.py`), is an SM-2 variant with
learning steps, a per-card ease factor and credit for late reviews. With the defaults a new card
offers **5 minutes / a day / a day / 6 days**, and pressing Good every time gives **1, 6, 13, 29, 64… days**.

| Rating | New card | Review card (13 days, ease 2.2, on time) | Ease |
| --- | --- | --- | --- |
| Incorrect | again in 5 min | relearn in 5 min, then 3 days (13 × 0.2) | −0.20 |
| Too hard | 1 day | 16 days (13 × 1.2) | −0.15 |
| Good | 1 day | 29 days (13 × 2.2) | — |
| Too easy | 6 days | 37 days (Good × 1.3) | +0.15 |

Cards answered Incorrect come back in the same session. Intervals of 3 days or more get ±5% spread.
Every parameter is in **Settings**; **Rebuild** replays the review log through the current settings. To
add another algorithm, implement `scheduler/base.py`'s `Scheduler` protocol and register it.

## Appearance

**Settings → Appearance** has three separate choices and two fonts. Every change applies at once and is saved.

- **Mode:** Light, Dark or System (the default). System follows your computer's light or dark setting and
  switches live; the page says which mode it is in now. A button at the bottom of the sidebar cycles
  Light → Dark → System.
- **Light theme:** the theme used whenever the app is light (default: Xuan paper 宣纸).
- **Dark theme:** the theme used whenever the app is dark (default: Ink night 墨夜).

So with System, Ink and seal as the light theme and Dunhuang as the dark one, you get paper and ink by day
and the Dunhuang cave at night. Each theme has a light and a dark version:

| Theme | Character |
| --- | --- |
| Xuan 宣纸 / 墨夜 | rice paper and vermilion by day, ink by night; brush marks and a seal; titles in Barlow Condensed |
| Focus | neutral: warm paper by day, graphite at night |
| Sky after rain 雨过天青 | the pale celadon of Song dynasty Ru ware; calm and airy |
| Ink and seal 墨与朱 | a scholar's desk: paper, black ink, a cinnabar seal; an ink stone at night |
| Dunhuang 敦煌 | mineral mural colours (malachite, azurite, ochre, cinnabar) on sand; warm |
| Blue and white 青花 | cobalt on white porcelain; the highest contrast |
| Classic | the original navy theme |

Themes change colours only: layout, sizes and keyboard behaviour are the same in all of them. The rating
buttons look the same in every theme, so their meaning never changes. Guest, place and object labels have
their own colours. The logo is a seal 印章 (字影 on the theme's accent) in the sidebar and in the browser tab.
Upgrading from 0.5 moves the old default themes (Sky after rain, Dunhuang) to Xuan; a theme you chose yourself stays. Every colour comes from one file, `frontend/src/theme/themes.ts`. A test checks the
contrast of every theme and version: body text at least 7:1, secondary text, links, category colours and
button text at least 4.5:1, focus ring at least 3:1. The page never flashes the wrong theme on start: a small
script in `index.html` applies your last choice before anything is drawn.

**Fonts:** the **UI font** is Source Sans 3 (default), Inter, IBM Plex Sans or the system font. The
**scene font** (the story text of a scene, on the answer side) is the same as the UI font, Literata or Source Serif 4. Each option on the page is written in
its own font, and a preview below shows a review card with your choices (with a switch to see the other
mode). Chinese characters always use your system's Chinese font (PingFang SC, Microsoft YaHei, Noto Sans CJK
SC or Source Han Sans SC); no Chinese font is bundled. The bundled fonts are Latin and Latin Extended subsets
that include every pinyin tone letter (ā á ǎ à … ǖ ǘ ǚ ǜ ü; a test reads the font files to check). They work
offline and are downloaded only when used. Atkinson Hyperlegible Next and Lexend were left out because they
lack some of these letters.

**Background patterns:** each theme has a quiet, tone-on-tone motif in its accent colour, drawn from simple
lines: Sky after rain 冰裂纹 crackle, Ink and seal 回纹 meander, Dunhuang 祥云 cloud scrolls, Blue and white 缠枝 scrolling
vines, a faint 米字格 grid in Focus and Classic, and paper grain (ink speckle at night) in Xuan. It appears only
in the sidebar, the dashboard's Today tile, empty states, the session-summary banner and a place's header. It never appears behind review cards, ratings, inputs, tables, lists or text you read.
Settings → Appearance → Background patterns: **On** (default), **Subtle** (half as strong) or **Off**. Patterns
are switched off when your system asks for more contrast. A test checks the contrast of text over the pattern at
its strongest.

Dates and numbers are always written in English (en-GB), whatever the browser's language.

## Import and export

Import from **Import and backup** or `uv run ziying import FILE [--apply]`. A preview always comes first;
any problem is listed and nothing is written. Items are matched by key (hanzi, glyph, initial, final), so
importing a file twice changes nothing; empty values never erase existing ones; referenced guests, places
and objects must exist or be in the same file (nothing is created as a stub). Review history is never touched.

**JSON** (`format: "ziying-content/1"`; see `examples/example-content.json`) has `levels`, `guests`,
`places` (each with `spots: [{tone, name, notes}]`), `objects`, `characters` and
`words: [{text, pinyin, meaning, level, order, notes}]`.

**CSV**, one file per kind, with these columns (templates on the Import page):

- `guests.csv`: initial, name, category, level, notes
- `places.csv`: final, name, level, notes
- `spots.csv`: final, tone, name, notes
- `objects.csv`: glyph, meaning, level, notes
- `characters.csv`: hanzi, keyword, pinyin, tone, level, order, guest, place, objects (space-separated glyphs in scene order), scene, notes, audio (`|`-separated), sketch_path, stroke_gif_path, source_url
- `words.csv`: word, pinyin, meaning, level, order, notes (pinyin with tone marks or tone numbers)

Words are matched by their text. Incomplete word rows fail the preview; words containing characters that are
not in your database yet are a warning (they are imported and stay locked). `/api/export/words.csv` (link on
the Import page) exports every word in the same columns. The full export and restore include words, their
cards and review history.

Media paths are relative to `media/`. Only files in the `ziying-*` formats are accepted.

## Backup, restore, export

- **Automatic backup** at every start; **Back up now** on the Import and backup page; or `uv run ziying backup`.
- **Restore:** stop the app, then `uv run ziying restore <backup>.zip`. The current data is kept next to it.
- **Export:** one JSON file with all content, cards, history and settings (`uv run ziying export out.json`);
  `uv run ziying import out.json --full` restores it into an empty data folder.

## Commands

```
uv run ziying [--data DIR] [run] [--port 8714] [--no-browser] [--no-backup]
uv run ziying setup [--yes]
uv run ziying migrate --from OLD_FOLDER_OR_DB [--replace]
uv run ziying backup
uv run ziying restore ARCHIVE.zip
uv run ziying reset-progress [--yes]   # every card new again, review history cleared; content kept (backup first)
uv run ziying import FILE [--entity guests|places|spots|objects|characters] [--apply] [--full]
uv run ziying export FILE.json
uv run ziying rebuild
```

## Sources and licences

**Settings → Sources and licences** shows every text in full: CC-CEDICT (CC BY-SA 4.0, attribution to
MDBG and the CC-CEDICT contributors), the Arphic Public License of the stroke data, MIT for Hanzi Writer,
gifenc, gifuct-js, perfect-freehand, TanStack Virtual and the Octicons GitHub mark, the public-domain status of
the recordings, the SIL Open Font License 1.1 of the bundled fonts (Source Sans 3, Inter, IBM Plex Sans, Literata,
Source Serif 4 and Barlow Condensed, the last used only for titles and big numbers in Xuan; each licence also sits next to its
files in `frontend/src/assets/fonts/`), and Ziying's own MIT licence (`LICENSE.md`).
Downloaded data is never committed to the repository.

## Development

```
uv run pytest                    # backend: scheduler, API, import, migration, progress, resources
cd frontend && npm install
npm test                         # frontend: formatting, GIF encoder, quiz suggestion, review playback
npm run dev                      # UI with hot reload on :5173 (proxying to `uv run ziying --no-browser`)
npm run build                    # rebuilds src/ziying/static/ (needs Node 20.19+ or 22.12+)
npm run fonts                    # copies the bundled fonts from their @fontsource packages
npm run screenshots -- <url> <dir> [font ...]   # every theme and version, against a scratch copy
npm run screenshots:patterns -- <url> <dir>    # patterns On/Off in every variant + contrast check (empty scratch folder)
npm run screenshots:v05 -- <url> <dir>         # sessions, summaries, add rows, spots, heatmap (empty scratch folder)
node tools/ui-walkthrough.mjs <url> ../artifacts/ui-overhaul   # v0.6 walkthrough + screenshots (empty scratch folder)
```

`tests/test_design_rules.py` checks the design rules a machine can: no gradients, no backdrop filters, no blurred
shadows over 8 px, no purple theme tokens and no emoji in navigation. The sidebar's GitHub
link comes from `[project.urls] Repository` in `pyproject.toml` (`GET /api/about`) and is hidden without it.

Font files are allowed only in `frontend/src/assets/fonts/`, each with its licence; the repository scan
(`tests/test_names.py`, `tests/test_fonts.py`) checks this and that no CJK font is present.

On Node 21, use `npm run build:node21` and `npm run test:node21` instead: they load
`frontend/tools/node21-compat.mjs`, a small shim for one function that Vite and Vitest need. It can be
deleted once Node is upgraded.

Layout: `src/ziying/` has `db.py` (schema and migrations), `scheduler/`, `reviews.py` (queue, answers,
undo, rebuild, progress), `content.py` (items, completeness, lookup), `pinyin.py`, `cedict.py`,
`resources.py` (setup), `pronounce.py`, `labels.py`, `importer.py`, `backup.py`, `api.py` and `cli.py`.
`frontend/src/` holds the React + TypeScript interface. The API is documented at
<http://127.0.0.1:8714/api/docs> while the app runs.
