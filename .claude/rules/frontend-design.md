---
paths:
  - "frontend/src/**"
---

# Frontend design rules

## Principles

- No purple or violet accents, gradients, glow or glassmorphism; a shadow blurs at most 8 px
- No coloured card stripes, emoji icons, eyebrow badges or ALL-CAPS labels
- No middle dot (U+00B7) as a separator: use a gap (`.parts`), a label and value, a comma or a new line
- No filler or explanatory microcopy. Copy is specific ("了 added to Level 9") and numbers are real
- Radii: 6 px tiles, 4 px controls, 999 px chips (`--r-tile`, `--r-control`, `--r-chip`); icons from `Icon.tsx`
- The terms guest, place, spot, object, scene and word can be renamed: get them and the rating names from `useLabels()`
- `tests/test_design_rules.py` checks gradients, blur, shadows, capitals, violet, emoji, middle dots, spacing, leading

## Spacing system

- Only the tokens: `--space-1` 4px, `--space-2` 8px, `--space-3` 12px, `--space-4` 16px, `--space-5` 24px,
  `--space-6` 32px, `--space-7` 48px. No raw pixel values for margin, padding or gap (0 and 1 px hairlines aside)
- Proximity: the closer two things belong together, the smaller the gap
  - label to field: 4px; a field to its helper or error: 8px; items in one component, and separate text blocks: 8px at least
  - fields in a group, rows in a list: 12px (rows split by a divider: `calc(var(--space-3) / 2)` on each side)
  - groups inside a card or dialog: 16–24px; sections and tiles on a page: 24–32px; page header to content: 24px
- Text under 15 px has a line-height of 1.4 or more; only single-line marks of a fixed height (chips, key caps) less
- Numbers that change or sit in a column (timer, counts, badges, table columns, chart labels): `tabular-nums`. Titles
  (page, tile, dialog) `text-wrap: balance`; descriptions and helper texts `pretty` (the end of `index.css`)
- Containers: padding equal on all sides (cards and dialogs 24px, popovers 12px); the inner gap never exceeds it
- Controls (buttons, inputs, chips, key caps) have a fixed height; only their horizontal padding is a token
- A fixed-size element's room is that size, named in `index.css` (`--peek-w`), not a gap; chart marks exempt (`BAR_GAP`)
- Alignment: one row shares a baseline or a centre line, repeated rows one column grid; same kind, same gap
- Layers: only the `--z-*` tokens (sticky, panel, overlay with its scrim, popover, toast, tooltip; `--z-base` inside a box),
  a step beside one with `calc()`; never a raw `z-index` (`test_design_rules.py`)
- Verify layout changes by measuring gaps in Playwright (bounding boxes, within 1px), not only by screenshots

## Themes

- `frontend/src/theme/themes.ts` is the only place for colours: components use `var(--token)` (`registry.test.ts`)
- To add a theme:
  - an entry in `THEMES`, light and dark variants defining every token in `TOKENS` (`extend()` fills in v0.6 ones)
  - its motif in `THEME_PATTERNS` (`patterns.ts`), its id in `THEMES` of `settings.py` and in `registry.test.ts`, `patterns.test.tsx`
  - `contrast.test.ts` must pass: 7:1 for text, 4.5:1 for secondary text, accent, category, rating and status
- The default is Sky after rain 雨过天青 (`sky`), by the mode (System): `bg` pale celadon (at night a deep green-black), `surface` cards,
  `surface-2` header rows and raised fills, `border` hairlines, `text` a green-black ink, `accent` celadon (`accent-soft` its tint)
- The other families are optional: Xuan, Focus, Ink and seal, Dunhuang, Blue and white, Classic. Xuan gives the same
  roles rice paper, ink and vermilion, names its dark variant Ink night, and sets its own rating colours
- Category colours mark guests, places and objects everywhere: `cat-guest` is rouge in every family, then `cat-place`
  and `cat-object`. `cat-guest` stays at least 20 ΔE00 from the other categories, the accent and the rating colours
- Rating tokens `rate-1` to `rate-4` (Incorrect to Too easy) carry `rate-text`
- Learning states have their own tokens, `state-new` to `state-mastered` with `on-state-*` for hanzi on them: an
  ordered ramp (grey, amber-ochre, mid green, a stronger green; In review and Mastered 15 L* apart, the most common
  state never the loudest). Every pair, and each against the accent and the category colours, ΔE00 17 apart
  (`contrast.test.ts`). Dots differ by shape too: New hollow, Learning half, In review filled, Mastered ringed, Due a
  diamond (`StatusChip`). Colour comes from data in small doses; the accent marks the primary action and the current page
- Background patterns are drawn only by `PatternSurface`, at 4 to 8 % in light and 5 to 10 % in dark. Allowed
  places: the sidebar, the Today tile, empty states, the session summary banner, a place's header

## Fonts

- Only `--font-ui`, `--font-scene`, `--font-hanzi`, `--font-display`, never a family name; hanzi with `lang="zh-CN"` too
- A bundled font needs every pinyin letter and its licence beside it (`tests/test_fonts.py`)

## Shared components: always use them, never rebuild them

- Dialog: `Modal` in `frontend/src/components/Pickers.tsx`, shown inside `<Presence>`
  - header with title and close button, a body that scrolls on its own, a footer; at most 85vh high, 720 or 480 px
  - footer: secondary and destructive actions, a spacer, Cancel, the primary action (create dialogs: Cancel first)
  - Esc closes, Ctrl/Cmd+Enter presses the primary button, Tab stays inside, focus returns to the opener: all in
    `DialogFrame.tsx`, also used by `CommandSearch.tsx`; nothing else sets `aria-modal`
- Full-page form (character, word, place): `useLeaveForm()` (`LeaveForm.tsx`): back link, "Discard changes?", keys
  - Esc and the back link go back to the page that led here (`entry.ts`), else the list; the link names where it leads
  - Save is Ctrl/Cmd+Enter, Save and add next adds Shift; caps on the buttons (`.form-save`). Saving goes where Esc does
  - fields filled in automatically are no change; a control closing on Esc calls `preventDefault()` (the page stays)
- Select: `Select.tsx`, a themed listbox, no native select (a test checks). Tooltip with layout: `Tip.tsx`; popover or
  menu box: `PopPanel` in `Presence.tsx`, on `<body>` (`anchor.ts`): it follows its control on scroll and resize, flips and
  shifts to stay 8 px inside the window, closes when the control scrolls out of view, gives the focus back; empty page: `EmptyState.tsx`
- Field: `Field.tsx`: label 4 px above, helper and error 8 px under; groups 16 px apart on pages, fields 12 in dialogs;
  "optional" alone beside a label; Level 80 px wide; a failed Create or Save shakes and focuses (`invalidFields()`)
- Toast: `showToast()` (`Toast.tsx`), 360 px; plain confirmations go in 4 s, with an action (Open) 5 s and a bar;
  errors stay; saves confirm in one. Undo for 8 s (Ctrl/Cmd+Z): suspending, a rating (`id`: one at a time). Delete: a dialog
- List: `GroupedList.tsx`, one column grid for header and rows; 40 px rows; group headers on `surface-2`; virtual over 300
- Peek panel: `Peek.tsx`, 420 px on `<body>` (a phone: full screen), in `<Presence>`, its header in at once (a skeleton
  until its data: 100 ms hover or press); first element on the 16 px body padding. Character, word and day share one
  panel, swapping its content (120 ms); the page never moves, the list keeps the focus (`usePeeked()`)

## Layout

- The shell is one grid, sidebar | main | panel (`.app`): `<main>` gets the rest; sidebar and panel lie fixed over their
  columns (`data-peek-room`, not a class React rewrites). From 760 px only `<main>` scrolls, a phone the window (`scroll.ts`)
- Every page header (`.edit-head`, `.page-band`, `.lib-head`, `.dash-head`): 32 px above it, 24 px to the content;
  8 px between a back link and the title, 12 px under a list's toolbar, 24 px between Dashboard tiles
- Library toolbar: search, Filter, Display, New (`N`; a dialog: Create, Create and add another), the ⋯ menu; a result
  count only while filtering; its state in the address (`useListView()`). Characters open their page, a word's is in ⋯
- A linked object (also a character): no mark in the list (a filter) or the peek panel; the character form shows the
  link, the object's dialogs "Also a character: 日" (`ObjectLink.tsx`; never link or unlink), its glyph read-only
- Dashboard tile: a title, an optional right side, link or ⋯ menu, then the content; no icon. Dividers between rows. Today's
  menu: 280 px at least, plain numbers under Due and New, a 0 muted
- One 12-column grid, rows on it (subgrid): Today 6 | Progress 6 (one height); Characters | Words 12 on their
  columns, the divider mid-gutter, the headings over Today's and Progress's (stacked under 1200 px); then
  6 | 6: Next N days, Activity; Hardest, New this week; This week, Milestones; Recent sessions 12. Under 760 px one
  tile per row. A hidden tile leaves its width to its row. Checked at 360, 768, 1024, 1440 and 1920 px: no overlap,
  wrapped label, horizontal scroll or empty tile bottom; a narrow Activity shows fewer weeks (8 at least)
- Characters | Words: 5 levels a page; footer: legend left, "Levels 6–10 of n" ‹ › right. Words: cells as wide as
  the longest word, "–" for none, no counts. Next N days: a day opens its due cards in the side panel
- Due: one number, `due_count()` (backend.md) for Today, the badges, a session, the forecast's today bar, Levels
- Today: the ring, "n due now", "n new today", "Review all due" ("Review" where it does not fit; under the ring in a
  narrow tile: a container query), "About n min", centred. Progress, per kind with items (`progress_by_kind()`): label,
  bar, total; rows spread over the height; the legend one row or 2 by 2; a segment's tooltip "Characters: 94 in review";
  no headline. Activity's header, right: "16-day streak" (600), muted "longest 21" while longer, else "Longest streak n days"
- No teasers, no flicker: a tile shows once it has something real and then stays (`dashboard_tiles()` in `reviews.py`,
  on all data so far): no characters, only Get started; 1 character: Today, Progress, Characters with Words; the
  first review: Activity and its streak, This week (zeros on a Monday); Next N days: a due date; Milestones: 1
  reached; Recent sessions: 1 with reviews. Hardest (2 misses in 30 days), New this week (7 days): their own windows
- Mosaic, word tiles, their legend and Progress: the state tokens, filled (New an outline), hanzi in `on-state-*`. The pager never moves: `tallestPage()`

## Phones (under 760 px, `PHONE` in `media.ts`) and touch

- Bottom bar (`BottomBar.tsx`): Dashboard, Levels, Review (raised, due badge; the only accent circle), Library (last list), More
  (`More.tsx`, `#/more`, the root of the settings: grouped rows, each opening its own page with "‹ More", sliding in; the mode in
  its Theme row; a dot while something needs attention; unsaved settings ask); none in a review; safe area kept
- Search: an icon at the top right of each page header, a full-screen sheet; it finds settings too (`settingsIndex.ts`)
- Tabs (the five lists with counts; `TabStrip`) stick and change with a sideways swipe (`useTabSwipe`).
  Lists: a sticky toolbar (search; Filter, Display as icons opening sheets), New and ⋯ plain icons by the title. Rows: the
  item column 48–96 px, line 1 text and Status, line 2 details (wrap, never cut), a chevron; tables over 2 columns stack
- Peek panel and edit dialogs fill the screen (dialogs over the keyboard: `viewport.ts`); back a 44 px chevron; the
  panel has a history entry (Back closes it), Status a block a card. Confirmations stay cards. No key caps; ratings 2 by 2
- 44 px targets (`--tap`); under 32 px a `::before` hit area (`--hit`), at most halfway to its neighbours. Sheets close
  with a swipe down (`useSwipeDismiss.ts`). Hover only in `@media (hover: hover)`; a 500 ms long press (`useLongPress.ts`)

## Sidebar

- Hover a 6 % tint (it fades), the current page a 10 % tint of the text colour, switched at once (no sliding mark).
  Import, Settings, the mode and Source code at the bottom. Collapsed, the logo 字 is the expand button

## Keyboard

- Every key is an entry of `SHORTCUTS` in `frontend/src/shortcuts.ts` (label, group); handlers test `matches(e, id)`,
  and the `?` sheet and the caps read it (`shortcuts.test.tsx` fails on an entry no handler uses). G keys: `nav.ts`
- Global keys (not in a review): G then a letter, `/` or Ctrl/Cmd+K for search and actions, `[`, `?`, in
  `installShortcuts()` (`keyboard.ts`). Lists: `J`, `K`, Enter, `N`; `P` on Characters; peek panel `E`, Esc
- A page's own key returns early on `e.defaultPrevented`, a modifier, `typing(e)` or `awaitingG()` (`useNewKey()`)
- Review has its own handler (`Review.tsx`); global keys are off there. Ratings wait 300 ms (`rateGuard.ts`), held keys do nothing. Caps: a `kbd` and `aria-keyshortcuts`; a close
  button has none, Esc is in its tooltip (`CLOSE_TITLE`). The palette shows its actions' keys, lists only available ones

## Accessibility

- Focus: a 2 px ring in `--focus-ring`, never removed without an equal one; colour never the only cue (a label, icon or shape)
- An action unavailable for a reason the user may not know: `aria-disabled`, the reason in `aria-describedby`, its
  content greyed (the Too easy button). Plain `disabled` where it is obvious (Save with a required field empty)
