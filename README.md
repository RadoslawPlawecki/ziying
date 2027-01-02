# Ziying 字影

Ziying is a local, private app for learning hanzi with a **memory palace** and spaced repetition. Each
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
| Syllable recordings, nearly every syllable in every tone (about 30 MiB) | Audio on cards | github.com/davinfifield/mp3-chinese-pinyin-sound | Public domain (Unlicense) |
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
| `backups/` | Zips made automatically at every start and before every import (the last 14 of each are kept) |

Use another folder with `uv run ziying --data D:\Chinese\Ziying` or the `ZIYING_HOME` variable.

**Upgrading from an earlier version.** Starting the app upgrades a database of version 0.2 or later automatically,
after a backup, in one transaction. Anything older is refused and stays as it is. To bring over a data folder from somewhere else:
`uv run ziying migrate --from <old folder or .db file>`. The source is never changed; if the data folder
already has content, add `--replace` (it is backed up first). Items from earlier versions that are not
complete are listed under **Needs attention**; their cards are paused (history kept) until you complete them.

## Vocabulary and labels

The app's terms are guest, place, spot, object and scene. **Settings → Vocabulary** renames every
visible term (singular and plural), the five review types and the four ratings. Choose *Memory
palace* (default) or *Custom* for words of your own. Labels change only
what is displayed: never your data, the API or the file formats.

**Settings → Guest categories** is for groups of your own, such as where you know a guest from: up to twelve, or none.
You can also make one in a guest's form. Deleting a category keeps its guests.

## What you enter

Every item is complete and every item is reviewed: the editor disables Save and lists what is missing,
and an import with any incomplete row writes nothing.

| Item | Required | Cards |
| --- | --- | --- |
| **Guest** | initial (`f-`), name, and if you like a category of your own | Guest review |
| **Place** | final (`-ei`), name; it always has five spots, one per tone (5 = neutral) | Place review |
| **Spot** | a name per tone, set on the place's page; each place has its own spots | – |
| **Object** | glyph and meaning | Object review |
| **Character** | hanzi (one), keyword, pinyin with the tone mark of its tone (no mark only for tone 5), tone 1–5, level, guest, place, a named spot for that place and tone, at least one object; the scene is optional | Scene · read and Scene · write |

Guests, places and objects are picked with searchable fields: type an initial, a final, a glyph or a
meaning; nothing is ever created without a small form you confirm. In the character editor the cards come in
pairs that line up (Character beside Audio, Memory palace beside Stroke GIF); below 1100 px the right-hand
ones go underneath. The tone follows the tone mark you type in the pinyin, and can still be changed by hand.
In the Audio card each reading is one row: its play button, pinyin, meaning and *Use*, or *✓ Chosen* for the reading in
your scene. The chosen reading is the character's recording. *Use my own file…* plays your file in that row instead (its
name stands under the meaning, *Remove my file* brings the recording back), and *Remove the recording* leaves the
character without one. Fields filled in for you are named under the title in plain words: *Level and pinyin were
filled in automatically. Check them before saving.*

Another hanzi starts again from its own readings: the pinyin, tone, keyword, guest, place, recording and stroke GIF that
were filled in follow it, in a saved character too. What you chose yourself stays, and a line above the fields names it:
*Objects were chosen for 吐. Check them before saving.*, with *Clear* beside it. Going back to the saved hanzi brings all
its values back, and nothing is stored before *Save*.

Characters, words, guests, places and objects you already have are shown as soon as you type them, on a card under that field
with *Open*. The other fields are dimmed until you type something else, and keep what is in them. In a dialog opened from
a picker the button puts the existing one into the picker instead: *Use Wooden Frame*.

The New and Edit pages (character, word, place) share the
header spacing of every other page: the back link, the title 8 px under it, the first card 24 px below.

Every form uses one field layout: the label (*optional* beside it when it is), the field, then any helper
text 6 px under it; fields are 16 px apart.

The spot of a character is not stored on it: it is always its place's spot for its tone, shown live in the editor.

Guests, places and objects have their own cards and an optional level. Created from the character
editor, they get the character's level, which you can change in the same form; left empty, an item
takes the lowest level of the characters that use it.

The sidebar has Dashboard, Review (with the number of cards due), Levels and a foldable **Library** section:
Characters, Words, Guests, Places and Objects, each with its count. Old `#/cards`, `#/characters`, `#/guests`…
addresses lead to `#/library/…`. Guest and object rows open an edit dialog (`Enter` or a click). Every dialog
has the same frame: the title and a close button on top, a body that scrolls on its own, and a footer with
secondary and destructive actions on the left and Cancel and the main action on the right; `Esc` closes,
`Ctrl+Enter` saves, `Tab` stays inside, and closing returns the focus to what opened it. With something changed, closing
(or going back in the browser) asks *Discard changes?* first. Edit dialogs are
720 px wide, confirmations 480 px. In an object's dialog, Glyph (large, in the Chinese fonts) and Meaning
share the first row, Level has the level it gets from its characters beside it, and Notes grow with the text
up to 8 lines; the stroke order (160 px, Replay in its corner) sits on the right. Below, across the dialog,
*Used by N characters* and up to two rows of hanzi: hover one for its keyword and pinyin, click it (or `Enter`;
the arrow keys move) for its peek panel. When they do not all fit, the heading is a link to the Characters list
filtered by the item, and so is the last cell, *+n*. For a guest, the dialog is the same without the stroke order. Delete of a
guest, place or object that characters still use says so and offers to suspend it instead; nothing is deleted.
Places open their page, where each spot shows its characters as the same hanzi cells.

**Characters that are also objects** (日 is a character, and a component of 明) can be one linked pair. The glyph and
the stroke order are then the character's, for both; the recording belongs to the character alone. The object keeps its own name (日: the character *day*, the
object *Sun*), notes and review card. Characters and objects with the same glyph are linked by themselves when either
is saved or imported (existing pairs once, when a new version first opens the database); to make an object of a character,
tick **Also use as an object** in its form.

The character's page shows *Also an object: Sun* and the object's dialog *Also a character: 日*, and the Objects list has a
filter for linked objects. **Unlink** in the row separates them at once (*Undo* brings the link back as it was), and they are not
linked again unless you tick the box: the object keeps its glyph, strokes and card, the recording stays with the character. Deleting the character asks whether the object goes too; deleting the
object leaves the character. The object's new card comes right before the first character that uses it or right after its
own character's cards, whichever is first.

Notifications appear at the bottom right, up to three: a short sentence that names the item and the result (*了 le added to
level 9.*), an action such as *Open* or *Undo*, and a close button. They go after 5 seconds,
but not while the pointer or the focus is on them; errors stay until closed.

**Formatting a scene:** the Scene field shows the text as it will be read. Its toolbar makes the selection bold (`Ctrl+B`),
italic (`Ctrl+I`) or a list, or highlights it as a guest, a place, an object or the keyword; with nothing selected, *Guest*, *Place*,
*Object* and *Keyword* put in the name or keyword from the form (a keyword with several meanings asks which). The scene is stored as plain text with marks, `**bold**`, `*italic*`, `- item`,
`{guest:Linda}`, `{place:…}`, `{object:…}`, `{keyword:…}`, which you can also type. Pasted text comes in without its formatting.
Each highlight is one piece: `Backspace` removes it whole; to edit its text, click it and press its button again.

Character and word rows open a **peek panel** on the right (420 px; the list narrows and hides its least
important columns), with Edit on the left and Close on the right of its bar, and the level under it, above the
card (for a character its HSK level too, at the right). Characters show their stroke order
(160 px) and beside it the keyword, the pinyin and, level with the box's bottom, *Audio* and *Replay*, then **Memory** (guest, place and spot,
objects), the scene, **Status** (each card's state, due date and interval, its history and *Suspend* or *Resume*) and **Words** (each
opens that word in the panel). For a word, the word is in a box of the same size (56 px for two characters,
smaller for three or four), its meaning and pinyin, then **Characters** (each
opens that character; a missing one says *Not added yet*) and **Status**. The list keeps the focus, so
`J`/`K` move and the panel follows: it stays in place and only its content changes, and the rows around the
selected one are loaded ahead, so it never waits. `Esc` closes it and returns to the row; `E` or **Edit**
opens the editor. In **Memory** the labels have their category colours (guest, place, object), the same as
on the answer side of a review. The speaker button of a character row (or `P` on the focused row) plays its
recording and stops on a second press; rows without one show a disabled speaker, "No audio".

The sidebar folds to its icons with the **«** button at the right of the logo or `[`: the sidebar and the page
move together in 200 ms (folding, the labels fade first; unfolding, they fade in last) and the icons keep their
place; the page's layout keeps its width while it moves and then takes the space it was given under a short
crossfade (content up to 1600 px wide, centred beyond that). Folded, the header
shows 字 alone, and that is the button to unfold it: hovering or focusing it turns 字 into ». At the bottom,
rows like the others: Import and backup, Settings, the mode (*Light*, *Dark* or *System*; a click moves to the
next) and **What's new** with the installed version, a dot before it while you have not seen the latest changes. That
page is one table of every version, grouped by series (0.8, 0.9), with links to the changelog and the source code on
GitHub: a click on a row opens or closes it, and the rows you are in stay at the top. Folded, only the labels go;
tooltips name them.

**History.** The clock at the end of a row (or `H` on the focused row) shows the answers of its card, the newest first,
eight a page, and when it comes next; a character's two cards have a switch. `Page Up` and `Page Down` turn
the pages. Opened from a list, two arrows at the top (or `←` `→`) go on to its other rows, from group to group.
Answers without typed text say *Nothing typed*; on Scene (write) and object cards, which are only drawn, *Guided* or *Free*.

**Nothing to review.** When nothing is due, Review in the sidebar, `G` `R` and *Review all due* (or `Enter`)
on the dashboard stay on the page and show a short message beside the control: *Nothing to review*, and under
it *Next card due at 14:20* (or *tomorrow at 06:00*, or *on 16 December*; the time and the date never break
across lines). It closes on the first scroll, key or click
elsewhere, or after 4 seconds (not while the pointer is on it). Cards answered Incorrect never count as nothing: a session gives them early when nothing else is
left. *All done for now* shows only at the end of a session that had cards. The hovered row gets a faint rounded tint of the text colour (fading in quickly and out
slowly), the current one a stronger tint and bold text; list rows hover the same way, and a group header shows
its count in a small chip. The tab icon is 字 on a rounded square in the theme's accent colour. Moving between pages keeps the shell: the old page stays until the new one has its data (hovering an
item loads it ahead; a placeholder shows only after 300 ms), every page starts at the top and Back returns
to where you were.
Guests, places, objects and words are added in a **dialog** with the same fields as their edit dialog: **New …**
at the right end of the toolbar, or `N`. *Create* (`Ctrl+Enter`) saves and closes, and the new row is
highlighted and scrolled into view; *Create and add another* (`Ctrl+Shift+Enter`) saves and leaves the dialog
open and empty, keeping the level (and a guest's category; a word's level is worked out again). The message offers **Undo** for 5 seconds. Each problem
is shown under the field that caused it, and what you typed stays; `Esc` asks first when something has been
typed. Places can be given their five spots at once, and an object shows its strokes as soon as its glyph is
typed. If *Level* is empty (*Auto*), it follows the lowest level of the item's characters. Each new word gets the
highest level among its characters (the *?* beside *Level* says whose it is), until you type
another; an imported word without a level gets it the same way.
Every drop-down is the same themed list: arrows, `Home`/`End` or a typed letter move, `Enter` picks, `Esc` closes
the list and leaves the dialog open.
To stop reviewing a card, use *Suspend* (the pause icon) in its row under **Status** (the card and its history stay;
*Resume* brings it back). Deleting asks you to type the item's hanzi, initial, final or glyph.

**Audio and stroke GIF are attached automatically.** As soon as you type a hanzi, the editor looks it up
in CC-CEDICT. One reading (土 → tǔ) fills pinyin and tone as a suggestion and attaches the recording `tu3`;
several readings (吐, 肚, 干) are listed with their meanings, and the main one is chosen when it is known (characters in the HSK lists).
Changing pinyin or tone by hand attaches the matching recording; you can use your own file or remove it.
The stroke-order GIF is made in the browser from the stroke data and previewed; both are stored on Save.
Objects get a GIF the same way, imported items get both, and what older items lack is filled in once in the background
after the app starts. **Import and backup → Audio and stroke animations** lists only what could not be completed (a few
syllables, such as *xiū*, have no recording) with **Add file…** for one of your own. Audio and GIF are never required.

**Typing a hanzi fills in what it can**: the keyword (the dictionary's first meaning), pinyin and tone
(when there is one reading), the guest and place its initial and final point to (only ones you already
created), and the level of the last character you saved. Filled-in fields are marked until you change them.
**Save** (`Ctrl+Enter`, also `Ctrl+S`) saves and goes back to where you opened the page from; **Save and add next**
(`Ctrl+Shift+Enter`) saves and opens an empty form for the next character. The message at the bottom confirms the
save, with a link to the character. **Delete…** is at the bottom left of the page of a character, a word or a place; it asks
first, and then goes back the same way.

**Leaving a form page.** `Esc`, or the link above the title, leaves the page of a character, a word or a place and goes
back to where you came from: the list with its filters and scroll position, the preview panel you opened *Edit* from,
the Dashboard. If something has changed, it asks *Discard changes?* first; `Esc` there keeps editing. Any open select,
picker or menu takes the `Esc` for itself.

**Lists.** Every library list has a search field, **Filter** (pick a field, then a value; it becomes a chip
you can change or remove; works from the keyboard) and **Display** (group by, sort field and direction,
visible columns, fold or unfold every group; labels on the left and controls on the right, the sort direction
an arrow button). Popovers, ⋯ menus, search and dialogs open with a short fade and grow from the control that
opened them, and close the same way (a fade only when the system asks for reduced motion, which also turns off every other animation; stroke order then
plays only with Space, a click or Replay). Characters filter by level, HSK level, tone, guest, place, object, status
(new, learning, in review, mastered, suspended, needs attention) and audio or GIF; guests, places and objects
by level, status and "used by characters" (and their own extras). The search, filters, grouping and sort are
kept in the address, so a reload or a shared link shows the same list. Groups have sticky headers, slide
open and shut (groups of over 100 rows fade instead) and remember whether they are folded. The header row and
the rows share one set of columns over the full width; **Status** stands at the same place in Characters, Words,
Objects and Guests, while Places has a column for each of its five spots. Words, guests, places and objects have a
**Due** column before the status (*27 December 2026*, or *—* while new; *27 Dec* on a phone). The level is not a column
while the list is grouped by level. Characters show their **HSK** level (*1*, *7–9*, *–* outside the lists) and can be
filtered, grouped and sorted by it. The toolbar holds the search, **Filter** (a command list: type to narrow the fields, a
field's values replace the list, a back arrow returns; `Backspace` in an empty search removes the last
filter), **Display**, and at its right end the page's **New …** button (`N`) and its ⋯ menu. While a search
or filter is active it says how many rows are shown, e.g. *12 of 65 characters*. Words within a level are listed in the order they were
added (the word form has no position field; a position stored earlier is kept and exported). Narrower windows hide the objects column first, then the spot.
`J`/`K` (or `↓`/`↑`) move through the rows, `Enter` opens one. Lists over 300 rows draw only what is on screen.

**Keyboard everywhere:** `G` then `D` Dashboard, `R` Review, `L` Levels, `C` Characters, `W` Words, `U` Guests,
`P` Places, `O` Objects, `S` Settings; `[` folds the sidebar; `/` or `Ctrl+K` opens **search** across characters,
words, guests, places and objects (at most five of each). None of them act while you type or during a review.

**The spots of a place** are shown read-only. Spots without a name say **Add a name**: that opens the field for the name,
which `Enter` saves and `Esc` closes. **Edit spots** turns all five into fields; **Save spots** (`Ctrl+Enter`) stores
them together, **Cancel** drops the changes, and `Esc` ends the editing, asking first if something changed. There
nothing is saved on its own: while there are unsaved changes the page says so and asks before you leave it.

**Needs attention** lists incomplete items with a small form for exactly what each one misses (a name,
a meaning, a spot name…), so they can be completed in place; their cards come back at once.

## Words

**Words** are two or more hanzi, e.g. 人口. They live in **Cards → Words**: a list (word, pinyin, meaning,
level, characters, status, due date) with search and filters for level, status and "has missing characters",
and a dialog for a new one (**New word** or `N`) that fills pinyin and meaning from the dictionary when the
word has one entry, and offers the entries when it has several; an HSK word with several pinyin gets the usual one
(看好 kànhǎo), chosen by hand in `src/ziying/word_pinyin.tsv`. The page of a saved word has every field, its notes too.
Each word has one card, **Word review**, with its own schedule.

**Required:** the word (2+ hanzi, hanzi only), pinyin with tone marks (tone numbers are accepted and stored as
marks: `ren2 kou3` → `rénkǒu`), meaning and level. The editor keeps Save disabled and lists what is missing.
As you type the word it shows one chip per character: known characters with their keyword (click to open
them), missing ones greyed with **Create character card**, which opens the character editor with that hanzi.
Characters missing from the database never block saving a word.

**Dictionary suggestions** come from CC-CEDICT, as in the character editor: when the word has one entry,
its pinyin (in tone marks) and gloss are filled in at once and marked *Filled in automatically* until you
change them; when it has several, they are listed and you choose one. Choosing an entry never overwrites a
meaning you typed yourself, and typing another word replaces only the fields that were still suggestions. (Dictionaries installed before v0.3 hold single characters only:
reinstall CC-CEDICT in Settings → Resources to get words.)

**Unlocking.** Word cards are **locked** until every character in them exists and has been *introduced* (its
scene (read) card is no longer new). Settings → *Words unlock when their characters are…*: introduced
(default), in review (graduated from learning) or mastered. Locked words are never shown, are not counted as
new or due and do not use the new-words limit; the queue checks locks every time, so a word unlocks as soon as
its last character qualifies. Suspending a character does not lock its words. The editor names
the characters a locked word is *waiting for*; the list says why in the tooltip of *Locked*.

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
| Scene (read) | the hanzi | keyword, pinyin, audio, stroke GIF, guest, place and spot, objects, scene |
| Scene (write) | the keyword; you draw the character | the same |
| Word review | the word | meaning, pinyin, its characters (hanzi + keyword, or "Create character card"), notes |

**Scene (read) and word cards** have two fields, *Keyword* (for a word: *Meaning*) and *Pinyin*; `Tab` and
`Shift+Tab` move between them, `Enter` reveals, and tone numbers turn into marks as you type (`ming2` → `míng`,
`lv4` → `lǜ`). The answer side has a row per field: the correct value, then what you typed, plain and muted
under one *You typed* heading (*—* when the field was empty). Nothing is marked right or wrong: you judge your
own answer and rate it. The review log keeps both typed fields. Below it, a scene card shows its **guest**,
**place & spot** and **objects** in three columns (one under another below 900 px).

Prompts never contain audio or the GIF. **Revealing the answer** plays the audio and starts the stroke GIF
next to the hanzi (Settings: *Play audio when the answer is shown*, *Play stroke GIF when the answer is
shown*, *Loop the GIF*, on by default). Rating stops them.

**Drawing.** Scene (write) and object cards are drawn, there is nothing to type. With stroke data they have two drawing modes. New and learning cards start
*Guided*, cards in review and mastered ones *Free*; Settings (*Drawing mode*) can fix one of them for every card, and the
control above the canvas or `D` switches the shown card only. *Free* is an empty canvas without hints, checks or a suggested
rating; after the answer your drawing (*Yours*) stands beside the character (*Correct*), the strokes of both numbered, and
`Space` replays them. Wrong strokes in your drawing and missing ones in the character have a red number, only where the app is
sure: it is a hint, not a rating. `C` clears the canvas. Drawings are not stored, the mode is. In a low window the canvas gets smaller;
the caps of `D` and `C` stand above it at every size, except on touch screens.

*Guided* is a Hanzi Writer quiz that checks stroke order and direction. It never rates the card: once the
character is finished it suggests a rating (default: 0 mistakes → Good, 1–2 → Too hard, more → Incorrect;
thresholds in Settings), says why (*Suggested from your drawing: Too hard, 2 mistakes*) and stores the number of mistakes
in the review log. With the answer shown early it suggests nothing. Each mistake says what it was
in the sentence under the keyword for two seconds, with a red frame around the canvas: *Wrong direction* (the stroke was drawn backwards; the expected stroke flashes with a
dot at its start and an arrow), *Not this stroke yet* (it is a later stroke) or *Wrong stroke*. At the end the
same place says *Finished with 1 correction*, with a green frame, until the answer. The suggestion
names direction mistakes too, e.g. *2 mistakes, 1 in the wrong direction*.

**Two phases.** Each session shows the cards that are due first (**Reviews**, 12 of 31), then the new ones
(**New cards**, 3 of 10). Between them a short screen says how many cards and minutes the reviews took:
`Enter` starts the new cards, `Esc` finishes the session. With nothing due a session starts with the new
cards; with no new cards it ends after the reviews. Cards that fall due during the new cards wait for the next
session. The summary shows the ratings of the whole session, a small table with each phase's ratings, cards,
recall and time, and lists every card rated **Incorrect**
(most often missed first), with links to edit it and to see its history. Ratings can be changed on the summary
right after the session; once you leave it, or open a session from the dashboard, they are only shown.

**Too easy after Incorrect.** Cards rated Incorrect cannot be rated Too easy again in the same session:
the button stays in its place with its interval, greyed out, and its tooltip (mouse or keyboard focus) says why.
Pressing it or `4` shakes it briefly, says why above the buttons and saves nothing; the server refuses it too.
Undoing the Incorrect lifts this.

**Rating sounds.** Each rating plays a short, quiet tone made in the browser (no sound files): a low falling
pair for Incorrect, then low, middle and high for Too hard, Good and Too easy. The character's audio stops
first, and nothing plays while the window is hidden. Settings → Sound: *Rating sounds* On/Off (on by default)
and the volume (40% by default).

**Keyboard:** type → `Enter` reveals → `1` Incorrect, `2` Too hard, `3` Good, `4` Too easy (`Enter` = Good).
Also `P` replays the audio, `Space` restarts the stroke GIF, `E` edits in place, `Ctrl+Z` undoes the last
rating, `C` clears the drawing, `D` switches *Guided* and *Free*, `Ctrl+S` = never show again, `Esc` ends the session. On the dashboard, `Enter` starts reviewing.

## Levels

Levels are your own numbers, without an upper limit; a level appears as soon as an item uses it and can
be given a title. The **Levels** page lists each level with its items, a bar of their states and a **Review N**
button (N = cards due; "Up to date" when none; `R` on a focused level header does the same). Inside an open
level, a first row shows each card kind's new / learning / in review / mastered counts, then its characters
and words. Guests and objects open their edit dialog over the page (`#/levels?open=guest-6`), so *Back* closes it; places,
characters and words open their page, and *Back* leads to the same levels, open as they were, and the same row. Levels with
nothing due start folded; the page opens at its top. Sessions can cover one level, a range, "up to level N" or all, combined with card types
and modes (due, overdue, new). Cards due come most recently due first, with at least five other cards between two that are about the same
item or share a hanzi (干 read and 干 write, 日 and the word 日子), so an answer you have just seen does not help with the next one. When only
related cards are left, the one whose related card was shown the longest ago comes next: a session never waits. New cards come in order: level, position in the level (a new character goes to the end of its level), then guest → place →
object → scene read → scene write → word; by default only from the lowest level that still has new cards
(separately for words and for the other cards). Each level also shows its words: locked, new, learning and mature.

## Progress

Nothing distracts during a review except the progress bar. On a card with two answers, the focused Keyword
field shows a small `Tab` key cap in its top-right corner. The dashboard is rows of tiles. Without
characters it shows only **Get started** (*New character* and *Import*); then each tile appears once it has
something to show, and stays. The other tiles in a row share the width of one that is not there yet:

1. **Today**: a ring of today's reviews, cards due now, new today, *About N min* (the cards still to do times
   the median answer time of the last 14 days; shown from 20 answers), the reviews done and *Review all due*;
   its ⋯ menu starts sessions by card type or level. Beside it **Streak** (with the longest one while
   that is longer) and **Progress**: how many characters are in review, and a bar of those in learning, in review
   and mastered, the new ones its empty part, with the four counts under it.
2. **HSK characters**: for each HSK level how many of its characters you have added (*64 of 246*) and in which state,
   as one bar with a legend under it; a click on a level opens the Characters list filtered to it. There *Added | Missing*
   switches to the characters not added yet, as tiles with the main reading and its meaning, those that unlock the most HSK
   words first; a tile opens all its readings, the words it unlocks and *Add character*, which starts with that reading. Beside it **Words you can read already**: HSK words made only of
   characters you have started and that are not in Words yet, by HSK level, then in the order you started their characters,
   with as many whole meanings as fit. *Add* opens **New word** filled in from the dictionary; *All n* lists every one in the
   side panel by HSK level, where ✕ stops suggesting a word (with *Undo*) and *Show 3 hidden* lists those, each with *Suggest
   again*. Below 1200 px the words go under the levels.
3. **Next 7 days** (⋯: 14 or 30 days, 12 weeks; hover or focus a bar for its count; each month is named under
   its first day; when the tile is too narrow for daily bars it shows one bar per week and says so) and
   **Activity**.
4. **Hardest characters** (up to 6 with the most Incorrect answers in 30 days, at least 2 each; *All n* opens
   Characters filtered to *2+ misses, 30 days*, most misses first) and **New this week** (characters first
   reviewed in the last 7 days, as many as fit; *+N more* lists them all in the side panel).
5. **This week, 7–13 December** (the calendar week, Monday to Sunday, by study day: reviews, recall, typical
   answer time, per active day, active days) and **Milestones**.
6. **Recent sessions**: date, time, reviews, share recalled, duration and card types.

Tooltips stay inside the window and never cover the sidebar; a chart's tooltips stay inside the chart.
Today's goal is every due card. The **streak** counts study
days; a character is **mastered** when every card of it is in review with an interval of at least 21 days.
The 16-week **activity heatmap** shades each day by the points its reviews earned (one column per week, Monday
to Sunday; hover a day for its reviews, click it, or press `Enter` on it, for the cards reviewed that day, grouped by rating). **Milestones** (100/250/500/1000 mastered, 7/30/100-day streaks, a level fully mastered, 100/250/500 words
learned) are shown once after a session and listed on the dashboard.
**Words learned** counts word cards in review with an interval of at least the mastered threshold; word
reviews count towards the daily goal like any other review.

**Points.** Every review earns points by its rating: Incorrect 1, Too hard 2, Good 3, Too easy 4. They
are counted from the review log (never stored separately) and only shade the heatmap: no number shows them.

**Reset progress** (Settings, at the end) starts over with the same content: every card becomes new and
the review history, streak, mastery and milestones are cleared. It asks you to type *reset progress*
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
  switches live; the page says which mode it is in now. The button at the bottom of the sidebar cycles
  Light → Dark → System.
- **Light theme:** the theme used whenever the app is light (default: Sky after rain 雨过天青).
- **Dark theme:** the theme used whenever the app is dark (default: Sky after rain, dark).

So with System, Ink and seal as the light theme and Dunhuang as the dark one, you get paper and ink by day
and the Dunhuang cave at night. Each theme has a light and a dark version:

| Theme | Character |
| --- | --- |
| Sky after rain 雨过天青 | the pale celadon of Song dynasty Ru ware; calm and airy |
| Xuan 宣纸 / 墨夜 | rice paper and vermilion by day, ink by night; titles in Barlow Condensed |
| Focus | neutral: warm paper by day, graphite at night |
| Ink and seal 墨与朱 | a scholar's desk: paper, black ink, a cinnabar seal; an ink stone at night |
| Dunhuang 敦煌 | mineral mural colours (malachite, ochre, cinnabar, rouge) on sand; warm |
| Blue and white 青花 | cobalt on white porcelain; the highest contrast |
| Classic | the original navy theme |

Themes change colours only: layout, sizes and keyboard behaviour are the same in all of them. The rating
buttons keep their four meanings in every theme (red, orange, yellow-green, green), as strong as the theme's own colours;
each theme has its own ramp of state colours, from New to Mastered. Guest, place and object labels have
their own colours. The logo is 字影 in the theme's accent beside the name in the sidebar, and 字 alone in the folded sidebar and the
browser tab.
Upgrading from 0.5 moves the old default themes (Sky after rain, Dunhuang) to the current default, Sky after rain; a theme you chose yourself stays. Every colour comes from one file, `frontend/src/theme/themes.ts`. Tests check the
contrast of every theme and version: body text at least 7:1, secondary text, links, category colours and
button text at least 4.5:1, focus ring at least 3:1. The page never flashes the wrong theme on start: a small
script in `index.html` applies your last choice before anything is drawn.

**Fonts:** the **UI font** is Source Sans 3 (default), Inter, IBM Plex Sans or the system font. The
**scene font** (the story text of a scene, on the answer side) is the same as the UI font, Literata or Source Serif 4. Each option on the page is written in
its own font, and a preview below shows a review card with your choices (with a switch to see the other
mode). Chinese characters always use your system's Chinese font (PingFang SC, Microsoft YaHei, Noto Sans CJK
SC or Source Han Sans SC); no Chinese font is bundled, except a 3 KB subset for 38 rare components (𤴓, 𠂉) that
those fonts often lack.
`uv run python scripts/rare_glyphs.py check` lists the glyphs of your data that no font has. The bundled fonts are Latin and Latin Extended subsets
that include every pinyin tone letter (ā á ǎ à … ǖ ǘ ǚ ǜ ü; a test reads the font files to check). They work
offline and are downloaded only when used. Atkinson Hyperlegible Next and Lexend were left out because they
lack some of these letters.

**Background patterns:** each theme has a quiet, tone-on-tone motif in its accent colour, drawn from simple
lines: Sky after rain 冰裂纹 crackle, Ink and seal 回纹 meander, Dunhuang 祥云 cloud scrolls, Blue and white 缠枝 scrolling
vines, a faint 米字格 grid in Focus and Classic, and paper grain (ink speckle at night) in Xuan. It appears only
in the sidebar, the dashboard's Today tile, empty states, the session-summary banner and a place's header. It never appears behind review cards, ratings, inputs, tables, lists or text you read.
Settings → Appearance → Background patterns: **On** (default), **Subtle** (half as strong) or **Off**. Patterns
are switched off when your system asks for more contrast. Tests check the contrast of text over the pattern at
its strongest.

Dates and numbers are always written in English (en-GB), whatever the browser's language.

## Import and export

Import from **Import and backup** (choose a file: its preview loads by itself, then **Apply**) or with
`uv run ziying import FILE [--apply]`. Every problem is listed, and a file with one writes nothing. The page reads the
file once, so Apply saves what the preview showed; choose a file again after a fix. Items are matched by key (hanzi, glyph, initial, final), so
importing a file twice changes nothing; empty values never erase existing ones; referenced guests, places
and objects must exist or be in the same file (nothing is created as a stub). Review history is never touched.

**JSON** (`format: "ziying-content/1"`; see `examples/example-content.json`) has `levels`, `guests`,
`places` (each with `spots: [{tone, name, notes}]`), `objects`, `characters` and
`words: [{text, pinyin, meaning, level, order, notes}]`. Objects with `"character": "日"` are linked to that character;
their glyph must be the same, or the import is refused.

**CSV**, one file per kind, with these columns (templates and the rules under **File format** on the Import page; a name like `my-words.csv` says the kind, else it asks):

- `guests.csv`: initial, name, category (optional, any name: one you don't have yet is added), level, notes
- `places.csv`: final, name, level, notes
- `spots.csv`: final, tone, name, notes
- `objects.csv`: glyph, meaning, level, notes, character (optional: the character it is linked to, the same glyph)
- `characters.csv`: hanzi, keyword, pinyin, tone, level, order, guest, place, objects (space-separated glyphs in scene order), scene, notes, audio (`|`-separated), sketch_path, stroke_gif_path, source_url
- `words.csv`: word, pinyin, meaning, level, order, notes (pinyin with tone marks or tone numbers)

Words are matched by their text. Incomplete word rows fail the preview; words containing characters that are
not in your database yet are a warning (they are imported and stay locked). `/api/export/words.csv` (**Export** on
the Import page) exports every word in the same columns. The full export and restore include words, their
cards and review history.

Media paths are relative to `media/`. Only files in the `ziying-*` formats are accepted.

## Backup, restore, export

- **Automatic backup** at every start and before every import (the last 14 of each are kept); **Back up now** on the Import
  and backup page; or `uv run ziying backup`.
- **Restore:** stop the app, then `uv run ziying restore <backup>.zip`. The current data is kept next to it.
- **Export:** one JSON file with all content, cards, history and settings (`uv run ziying export out.json`);
  `uv run ziying import out.json --full` restores it into an empty data folder.
- **Who can read it:** the database, the backups and the exports are not encrypted, so other programs on the same computer
  can read them. Encrypt the disk to protect them when the computer is lost (BitLocker on Windows, FileVault on macOS, LUKS
  on Linux).
- **Deleted items:** what you delete is overwritten in the database and is in no later backup. Backups and exports made before
  that still have it: delete them by hand when it has to be gone.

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

## Background

Linking pinyin initials to people, finals to places and tones to spots in those places was described by Serge Gorodish in 2012
as the [Marilyn Method](https://countryoftheblind.blogspot.com/2012/01/mnemonics-for-pronouncing-chinese.html).
It builds on the memory palace, a technique known since antiquity. Ziying contains none of his text or examples.

Ziying is not affiliated with or endorsed by any course or author of a method, or by the organisers of the HSK exam.
HSK levels are only used to describe the words and characters.

## Sources and licences

[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists the data, fonts, icons and libraries of others: source, version,
licence, and whether Ziying changed them. **Settings → Sources and licences** shows every text in full: CC-CEDICT (CC BY-SA 4.0, attribution to
MDBG and the CC-CEDICT contributors), the Arphic Public License of the stroke data, MIT for React, Tiptap, ProseMirror, Hanzi Writer, Motion,
gifenc, gifuct-js, TanStack Virtual, Rolldown and Vite, the Octicons GitHub mark and the HSK lists (HSK 3.0, November 2025, by the Center for Language Education and Cooperation, from hsk30), the public-domain status of
the recordings, the SIL Open Font License 1.1 of the bundled fonts (Source Sans 3, Inter, IBM Plex Sans, Literata,
Source Serif 4 and Barlow Condensed, the last used only for titles and big numbers in Xuan, and Ziying Components, a renamed subset of
[Plangothic](https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project) 遍黑体 by Fitzgerald P. Köeingsegg; each licence also sits next to its
files in `frontend/src/assets/fonts/`), and Ziying's own MIT licence (`LICENSE.md`).
The readings and meanings in `main_readings.tsv`, `other_readings.tsv` and `word_pinyin.tsv` (in `src/ziying/`) are changed CC-CEDICT data and stay under CC BY-SA 4.0,
separately from the code.
Downloaded data is never committed to the repository.

## Development

```
uv run python scripts/guard.py install   # once: the checks before every commit and push (pre-commit)
uv run pytest                    # backend: scheduler, API, import, migration, progress, resources
cd frontend && npm install
npm test                         # frontend: formatting, GIF encoder, quiz suggestion, review playback
npm run dev                      # UI with hot reload on :5173 (proxying to `uv run ziying --no-browser`)
npm run build                    # rebuilds src/ziying/static/ (needs Node 20.19+ or 22.12+)
uv run python scripts/rare_glyphs.py build      # makes the font for rare components again, after a change of its list
npm run fonts                    # copies the bundled fonts from their @fontsource packages
npm run screenshots -- <url> [dir] [font ...]   # every theme and version, against a scratch copy
npm run screenshots:patterns -- <url> [dir]    # patterns On/Off in every variant + contrast check (empty scratch folder)
npm run screenshots:sessions -- <url> [dir]         # sessions, summaries, the create dialog, spots, heatmap (empty scratch folder)
node tools/walkthrough.mjs <resources folder>  # drives the whole interface in 4 parts side by side, each against a scratch app of its own
```

The screenshot scripts write to a folder outside the repository (the system temp folder when none is given)
and refuse one inside it: screenshots are for checking the work and are never kept in the repo.

`tests/test_design_rules.py` checks the design rules a machine can: no gradients, no backdrop filters, no blurred
shadows over 8 px, no purple theme tokens and no emoji in navigation. The sidebar's GitHub
link comes from `[project.urls] Repository` in `pyproject.toml` (`GET /api/about`) and is hidden without it.

Font files are allowed only in `frontend/src/assets/fonts/`, each with its licence; the repository scan
(`tests/test_names.py`, `tests/test_fonts.py`) checks this and that no CJK font is present but the subset of rare components.

On Node 21, use `npm run build:node21` and `npm run test:node21` instead: they load
`frontend/tools/node21-compat.mjs`, a small shim for one function that Vite and Vitest need. It can be
deleted once Node is upgraded.

### What runs when, and what to do when it is red

GitHub runs these checks by itself (`.github/workflows/`). They only look: nothing is changed, and none of them knows your data.

| When | What | How long |
| --- | --- | --- |
| every push to `master` (`ci.yml`) | the tests on Linux and Windows, layout and linters, the build, the package in an empty environment, private data and licences, spelling, a short run in a browser, with another website that must reach nothing | about 5 minutes |
| at night, if `master` has changed, or by hand (`nightly.yml`) | the full walkthrough, known security holes in the packages (those for development too), a table of speeds with a large collection | about 20 minutes |
| a tag like `v0.10.0` (`release.yml`) | all of CI and the full walkthrough; then the release, with its text from `CHANGELOG.md` | about 20 minutes |
| once a month (`dependabot.yml`) | one pull request with newer GitHub Actions. npm and Python packages are updated by hand (`.claude/skills/update-packages/`), security alerts only warn | |

When one is red, open it under **Actions**, click the job with the red cross and read the end of the step that is open:

- **Backend, Frontend**: the name of the test that failed is there. Run it here, mend it, push again.
- **The committed interface is the one these sources make**: run `npm run build` in `frontend/` and commit `src/ziying/static/`.
- **Package**: a file is missing in the package, or the app does not start from it. `uv run python scripts/check_package.py` does the same here.
- **Nothing private, nothing without a licence**: it says which file and line. If a real key or something private was pushed, it is public:
  make the key invalid first, then take it out.
- **Frontend, at `format:check` or `lint`**: `npm run format` in `frontend/` writes the layout; what `npm run lint` says is mended by hand.
- **Spelling, Python style, workflow files**: `uv run pre-commit run --all-files` shows the same here, and writes the layout of the Python files.
- **Short run in a real browser**: a screenshot and a trace are at the bottom of the run's page for 7 days (`npx playwright show-trace trace.zip`).
- **Walkthrough**: the lines with FAIL say what was expected and what was there.
- **Known security holes**: update the package it names (`.claude/skills/update-packages/`).
- **Release**: nothing was published. If the tag, the version and the changelog do not agree, it says which.

GitHub stops the nightly run after 60 days without a commit; **Actions → Nightly → Enable workflow** starts it again.

Layout: `src/ziying/` has `db.py` (schema and migrations), `scheduler/`, `reviews.py` (queue, answers,
undo, rebuild, progress), `content.py` (items, completeness, lookup), `pinyin.py`, `cedict.py`,
`resources.py` (setup), `pronounce.py`, `labels.py`, `importer.py`, `backup.py`, `request_layer.py` (what may ask the server for
something), `paths.py`, `media.py` and `checks.py` (everything that comes from outside), `api.py`, `routes/` and `cli.py`.
`frontend/src/` holds the React + TypeScript interface.
