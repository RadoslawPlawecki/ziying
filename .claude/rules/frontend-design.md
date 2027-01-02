---
paths:
  - "frontend/src/**"
---

# Frontend design rules

## Principles

- No purple or violet accents, gradients, glow, glassmorphism, emoji icons, eyebrow badges or ALL-CAPS labels; a shadow blurs at most 8 px
- No coloured stripe on one edge of a card, chip or highlight, no accent border as decoration. An even 1 px accent border only for
  focus and the chosen option of a group (`.is-chosen`), with a check or "Chosen" (`.chosen-mark`) and `aria-checked`
- No middle dot (U+00B7) as a separator: use a gap (`.parts`), a label and value, a comma or a new line. No filler or explanatory microcopy.
  Copy is specific ("了 added to level 9") and numbers are real. No sentence of two words ("No cards."; a test checks): an empty place stays empty, or a whole sentence says what can be done there. Not meant: buttons, labels, headings, tooltips, screen reader texts, the drawing's messages. No sentence that starts with "A" or "An": the plural, "Your …", "Each …", a verb, or turn it round, never longer or stiffer for it; after an "I" that starts a sentence a non-breaking space (server messages, README and new changelog lines too: `tests/test_texts.py`, with the exceptions). None that only repeats its heading
- Radii: 6 px tiles, 4 px controls, 999 px chips (`--r-tile`, `--r-control`, `--r-chip`); icons from `Icon.tsx`. The terms guest,
  place, spot, object, scene and word can be renamed: get them and the rating names from `useLabels()`
- The main button of a flow stays at the same place on every step; button labels stay on one line. Things that overlap fade as one group
- `tests/test_design_rules.py` checks gradients, blur, shadows, capitals, violet, emoji, middle dots, spacing, leading

## Spacing system

- Only the tokens: `--space-1` 4px, `--space-2` 8px, `--space-3` 12px, `--space-4` 16px, `--space-5` 24px,
  `--space-6` 32px, `--space-7` 48px. No raw pixel values for margin, padding or gap (0 and 1 px hairlines aside)
- Proximity: the closer two things belong together, the smaller the gap
  - label to field, a field to its helper or error: 8px; items in one component, and separate text blocks: 8px at least
  - fields: 24px, on pages and in dialogs, a checkbox row too; rows in a list: 12px (a straight divider: `calc(var(--space-3) / 2)` each side; a radius only on hover)
  - groups inside a card or dialog: 16–24px; sections and tiles on a page: 24–32px; page header to content: 24px
- Text under 15 px has a line-height of 1.4 or more; only single-line marks of a fixed height (chips, key caps) less
- Numbers that change or sit in a column (timer, counts, badges, table columns, chart labels): `tabular-nums`. Titles
  (page, tile, dialog) `text-wrap: balance`; descriptions and helper texts `pretty` (the end of `index.css`)
- Containers: padding equal on all sides (cards and dialogs 24px, popovers 12px; a toast 16px and 24px); the inner gap never exceeds it
- Controls (buttons, inputs, chips, key caps) have a fixed height; only their horizontal padding is a token
- A fixed-size element's room is that size, named in `index.css` (`--peek-w`), not a gap; chart marks exempt (`BAR_GAP`)
- Alignment: one row shares a baseline or a centre line, repeated rows one column grid; same kind, same gap. Measured in Playwright (within 1px)
- Layers: only the `--z-*` tokens (`--z-base` inside a box), a step beside one with `calc()`; never a raw `z-index` (a test checks)

## Themes

- `frontend/src/theme/themes.ts` is the only place for colours: components use `var(--token)` (`registry.test.ts`)
- To add a theme:
  - an entry in `THEMES`, light and dark with every token in `TOKENS` (`extend()` fills in v0.6 ones)
  - its motif in `THEME_PATTERNS` (`patterns.ts`), its id in `THEMES` of `settings.py` and in `registry.test.ts`, `patterns.test.tsx`
  - `contrast.test.ts` must pass: 7:1 for text, 4.5:1 for secondary text, accent, category, rating and status
- Light shadows take the theme's hue (`shadow`), as strong as black at 16 %; `theme-color` follows `bg` (`css.ts`)
- The default is Sky after rain 雨过天青 (`sky`), by the mode (System): `bg` pale celadon (at night a deep green-black), `surface` cards,
  `surface-2` header rows and raised fills, `border` hairlines, `text` a green-black ink, `accent` celadon (`accent-soft` its tint)
- The other families are optional: Xuan, Focus, Ink and seal, Dunhuang, Blue and white, Classic. Xuan gives the same roles rice paper, ink and vermilion, names its dark variant Ink night, and sets its own rating colours
- Category colours mark guests, places and objects everywhere: `cat-guest` is rouge in every family, then `cat-place` and `cat-object`. `cat-guest` stays at least 20 ΔE00 from the other categories, the accent and the rating colours
- Rating tokens `rate-1` to `rate-4` (Incorrect to Too easy) carry `rate-text`: red, orange, yellow-green, green in every family
- Learning states have their own tokens, `state-new` to `state-mastered`: an ordered ramp of each family's own (`STATES`; greens only in Sky and Dunhuang, sand for In review in Xuan, Focus and Ink at night; In review and Mastered
  15 L* apart). Neighbours ΔE00 17 apart, other pairs, the accent and the category colours 15 (`contrast.test.ts`). Dots differ by shape
  too: New hollow, Learning half, In review filled, Mastered ringed, Due a diamond (`StatusChip`). Colour comes from data in small doses; the accent marks the primary action and the current page. A stroke's number (`disc`, `disc-ring`, `disc-text`): filled with the accent, an outline where the accent is a red itself (`discOf()`), so a red one (`--wrong-ink`) is ΔE00 30 away
- Background patterns are drawn only by `PatternSurface`, at 4 to 8 % in light and 5 to 10 % in dark. Allowed places: the sidebar, the Today tile, empty states, the session summary banner, a place's header

## Fonts

- Only `--font-ui`, `--font-scene`, `--font-hanzi`, `--font-display`, never a family name; hanzi with `lang="zh-CN"` too
- A bundled font needs every pinyin letter and its licence beside it (`tests/test_fonts.py`); rare components: CLAUDE.md

## Shared components: always use them, never rebuild them

- Dialog: `Modal` in `frontend/src/components/Pickers.tsx`, shown inside `<Presence>`
  - header with title and close button, a body that scrolls on its own, a footer; at most 85svh high, 720 or 480 px
  - footer: secondary and destructive actions, a spacer, Cancel, the primary action (create dialogs: Cancel first)
  - Esc closes, Ctrl/Cmd+Enter presses the primary button, Tab stays inside, focus returns to the opener: all in `DialogFrame.tsx`, also used by `CommandSearch.tsx`; nothing else sets `aria-modal`
- Full-page form (character, word, place): `useLeaveForm()` (`LeaveForm.tsx`): back link, "Discard changes?" (every way out: frontend-forms.md), keys. A dialog asks in its footer (`DiscardFoot.tsx`), only when something really changed. Esc and the back link go back to the page that led here (`entry.ts`), else the list; the link names where it leads
  - Save is Ctrl/Cmd+Enter, Save and add next adds Shift; caps on the buttons (`.form-save`). Saving and deleting go where Esc does. The footer: `PageFoot`, a dialog's: `EditActions` (`EditFoot.tsx`)
  - fields filled in automatically are no change; a control closing on Esc calls `preventDefault()`
- No native form control where we have our own. Select: `Select.tsx`, a themed listbox (a test checks). Tooltip: `Tip.tsx`; a "?" after a label: `HelpTip.tsx`
  (Field's `help`). Every other one: frontend-forms.md; popover or menu box: `PopPanel` in `Presence.tsx`, on `<body>` (`anchor.ts`): it follows its control on scroll and resize, flips and
  shifts to stay 8 px inside the window, closes when the control scrolls out of view, gives the focus back; empty page: `EmptyState.tsx`
- Field: `Field.tsx`: label 8 px above, helper and error 8 px under; fields 24 px apart; `SceneField.tsx` for a scene;
  "optional" alone beside a label; Level, Initial and Glyph 96 px wide; a failed Create or Save shakes and focuses (`invalidFields()`)
  and says under every wrong field what to do ("Add a keyword"; a character's: `characterProblems.ts`). Running text is at most 72ch wide (`.measure`), inside a card or a column: a page has one right edge, for its cards, lists and buttons alike; only a short text under a page's title may end earlier (settings pages: a `.card-block` a section, no box in it; `.card-split`: text left, button right)
- Scene: read without a box (`.scene-read`: 18 px, about 75 characters a line, 24 px under guest, place and objects, no line between);
  `SceneEditor.tsx` the same text in a field. A highlight (`.scene-mark`): a 25 % tint, 4 px radius, cloned; one unit; the keyword's a soft grey (`--scene-keyword`), weight 600. An item's cards: `CardRows.tsx` (kind and state, one muted line (`cardLine()`), History and Suspend); `History.tsx` from every list's clock (H), its columns the same on every card ("Answer"); from a list it goes on to all its rows (`among`) and hangs from the top, elsewhere it is centred.
- Segmented control: `SegmentedControl.tsx`, the only one (a test checks); `compact` in toolbars and rows; no width changes with the choice, the mark slides behind every label. A row that opens (`<details>`, `Disclosure` in `GroupedList.tsx`): the visible arrow on the content's left line, 16 px to the title, what opens under the title (`--under-title`), turning around its own centre; not group headers
- Toast: `showToast()`, up to 480 px: line 1 what happened (item and result in 600, the rest muted), line 2 (13 px) only if something
  follows; no full stop at a line's end; 16 px over and under, 24 px at the sides, all centred; texts in `toastText.ts`; a rating's always says which card: the item, or the card's type where the name answers the next card; 4 s, an
  action 5 s and a bar, Undo 8 s (Ctrl/Cmd+Z), errors stay; as wide as the widest beside it; one an item (`toastOf()`). "Nothing to review": 4 s or the first scroll, key, click
- List: `GroupedList.tsx`, one column grid for header and rows, group headers on `surface-2` (one grid with bars); 40 px rows; virtual over 300
- Peek panel: `Peek.tsx` (a day or New this week: `DayPanel.tsx`), 420 px on `<body>` (a phone: full screen), in `<Presence>`; one
  header (56 px+, 12 px over and under, its buttons on the content's edges), in at once (a skeleton until its data: 100 ms hover or
  press); first element 16 px under it (a list edge to edge); one panel changes its content in place (frontend-motion.md), the page never moves, the list
  keeps the focus (`usePeeked()`). Its lists and labels stand on three lines: left; `--peek-col` (96 px) further, the same for every item (`RowHanzi.tsx`); the card's right edge. No line between sections

## Layout

- Full screens in `svh`; `dvh` only where something follows the keyboard (`--vvh`), never `vh` (a test checks)
- From 320 px up nothing is cut off or scrolls sideways, except strips made for it (the Library tabs)
- Side gaps are equal; the scrollbar counts as part of the gap (`--scrollbar-w`, measured in `scrollbar.ts`): 32 px beside a page, 24 in the panel (a phone: 16)
- The shell is one grid, sidebar | main | panel (`.app`): `<main>` gets the rest; sidebar and panel lie fixed over their columns (`data-peek-room`, not a class React rewrites). From 760 px only `<main>` scrolls, a phone the window (`scroll.ts`)
- Sidebar: hover a 6 % tint, the current page a 10 % tint of the text colour, switched at once. Collapsed, the logo 字 expands it
- Every page header (`.edit-head`, `.page-band`, `.lib-head`, `.dash-head`): 32 px above it, 24 px to the content;
  8 px between a back link and the title, 12 px under a list's toolbar, 24 px between Dashboard tiles
- Library toolbar: search, Filter, Display, New (`N`; a dialog: Create, Create and add another), the ⋯ menu; its state in the
  address (`useListView()`). New and N open the dialog, no other way. Under it, 12 px apart, only while filtering: the chips,
  at the right "12 characters", or with an HSK filter Added | Missing (Missing: tiles, the other filters greyed, Display gone but for its room: `HskMissing.tsx`, `ViewSwap.tsx`)
- A linked object (also a character): no mark in the list (a filter) or the peek panel; a row with an Unlink button in
  the character form and the object's dialog (`LinkRow` in `ObjectLink.tsx`): at once, with Undo; its glyph read-only there
- Dashboard tile: title, optional right side, link or ⋯ menu, content; no icon; row dividers. Today's menu 280 px+, a 0 muted
- One 12-column grid, rows on it (subgrid): Today 6 | Progress 6 (one height); Characters | Words 12 on their
  columns, the divider mid-gutter, the headings over Today's and Progress's (stacked under 1200 px); then
  6 | 6: Next N days, Activity; Hardest, New this week; This week, Milestones; Recent sessions 12. Under 760 px one
  tile per row. A hidden tile leaves its width to its row. Checked at 360, 768, 1024, 1440 and 1920 px: no overlap,
  wrapped label, horizontal scroll or empty tile bottom; a narrow Activity shows fewer weeks and never scrolls
- HSK characters | Words you can read already (`HskTile.tsx`): 7 rows, the bar against the whole level with New as a segment, so
  its filled part is "64 of 246"; 5 rows (3 on a phone) share that height, 48 px at least, 64 (56)
  with two lines; whole meanings that fit. All words by HSK level, ✕ to hide (Undo), "3 hidden" to the hidden ones: the panel (`SuggestedWords.tsx`)
- Due: one number, `due_count()` (backend.md) for Today, the badges, a session, the forecast's today bar, Levels
- Today: the ring, "n due now", "n new today", "Review all due" ("Review" where it does not fit; under the ring in a
  narrow tile: a container query), "About n min", centred. Progress, per kind with items (`progress_by_kind()`): label, bar, total,
  over the height. Activity's header, right: "16-day streak" (600), muted "longest 21" while longer, else "Longest streak n days"
- No teasers, no flicker: a tile shows once it has something real and then stays (`dashboard_tiles()` in `reviews.py`,
  on all data so far): no characters, only Get started; 1 character: Today, Progress, HSK characters with words; the
  first review: Activity and its streak, This week (zeros on a Monday); Next N days: a due date; Milestones: 1
  reached; Recent sessions: 1 with reviews. Hardest (2 misses in 30 days), New this week (7 days; `newWeekFit()`): their own windows
- Learning states always appear in the order New, Learning, In review, Mastered, through StateBar and StateLegend; never write them
  by hand. Bars: Learning, In review, Mastered, then New outlined, the track faint; a tooltip a segment ("In review: 94"), all of them
  on focus or a tap (in a link the tap is the link's). Legend: 32 px between, else 2 by 2, 12 px between rows. Months: `monthAxis.ts`

## Phones (under 760 px, `PHONE` in `media.ts`) and touch

- Bottom bar (`BottomBar.tsx`): Dashboard, Levels, Review (raised, due badge; the only accent circle), Library (last list), More
  (`More.tsx`, `#/more`, the root of the settings: grouped rows, each opening its own page with "‹ More", sliding in; the mode in
  its Theme row; a dot while something needs attention; unsaved settings ask); none in a review; safe area kept
- Search: an icon at the top right of each page header, a full-screen sheet; it finds settings too (`settingsIndex.ts`)
- Tabs (the five lists with counts; `TabStrip`) stick and change with a sideways swipe (`useTabSwipe`).
  Lists: a sticky toolbar (search; Filter, Display as icons opening sheets), New and ⋯ plain icons by the title. Rows: the
  item column 48–96 px, line 1 text and Status, line 2 details (wrap, never cut), a chevron; tables over 2 columns stack
- Peek panel and edit dialogs fill the screen (dialogs over the keyboard: `viewport.ts`); back a 44 px chevron; the
  panel has a history entry (Back closes it). Confirmations stay cards. No key caps; ratings 2 by 2
- 44 px targets (`--tap`); under 32 px a `::before` hit area (`--hit`), at most halfway to its neighbours. Sheets close
  with a swipe down (`useSwipeDismiss.ts`). Hover only in `@media (hover: hover)`, `byTouch()` in code; no long press

## Keyboard

- Every key is an entry of `SHORTCUTS` in `frontend/src/shortcuts.ts` (label, group); handlers test `matches(e, id)`,
  and the `?` sheet and the caps read it (`shortcuts.test.tsx` fails on an entry no handler uses). G keys: `nav.ts`
- Global keys (not in a review): G then a letter, `/` or Ctrl/Cmd+K for search and actions, `[`, `?`, in
  `installShortcuts()` (`keyboard.ts`). Lists: `J`, `K`, Enter, `N`; `P` on Characters; peek panel `E`, Esc
- A page's own key returns early on `e.defaultPrevented`, a modifier, `typing(e)` or `awaitingG()` (`useNewKey()`)
- Review has its own handler (`Review.tsx`); global keys are off there. Ratings wait 300 ms (`rateGuard.ts`), held keys do nothing. Caps: a `kbd` after a `.key-label` (one centre line) and `aria-keyshortcuts`; a close
  button has none, Esc is in its tooltip (`CLOSE_TITLE`). The palette shows its actions' keys, lists only available ones

## Accessibility

- Focus: a 2 px ring in `--focus-ring`, never removed without an equal one; colour never the only cue (a label, icon or shape)
- A form's Create or Save is never off for a missing field: pressed, each field says what to do (`useTried.ts`). Anything else unavailable:
  `aria-disabled`, greyed, the reason in a short muted line beside it (`aria-describedby`; a tooltip for an icon)
