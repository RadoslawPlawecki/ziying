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
  - label to field, or text to its own helper: 4px; items in one component, and separate text blocks: 8px at least
  - fields in a group, rows in a list: 12px (rows split by a divider: `calc(var(--space-3) / 2)` on each side)
  - groups inside a card or dialog: 16–24px; sections and tiles on a page: 24–32px; page header to content: 24px
- Text under 15 px has a line-height of 1.4 or more; only single-line marks of a fixed height (chips, key caps) less
- Numbers that change or sit in a column (timer, counts, badges, table columns, chart labels): `tabular-nums`. Titles
  (page, tile, dialog) `text-wrap: balance`; descriptions and helper texts `pretty` (the end of `index.css`)
- Containers: padding equal on all sides (cards and dialogs 24px, popovers 12px); the inner gap never exceeds it
- Controls (buttons, inputs, chips, key caps) have a fixed height; only their horizontal padding is a token
- Room for an element of fixed size is that size, named in `index.css` (`--peek-w`), not a gap. Chart marks are not
  layout: the forecast's 2 px bar gap stays (`BAR_GAP`)
- Alignment: one row shares a baseline or a centre line, repeated rows one column grid; same kind, same gap
- Verify layout changes by measuring gaps in Playwright (bounding boxes, within 1px), not only by screenshots

## Themes

- `frontend/src/theme/themes.ts` is the only place for colours. Components use `var(--token)`; a hex, `rgb()` or
  `hsl()` value anywhere else fails `frontend/src/theme/registry.test.ts`
- To add a theme:
  - an entry in `THEMES`, light and dark variants defining every token in `TOKENS` (`extend()` fills in v0.6 ones)
  - its motif in `THEME_PATTERNS` (`frontend/src/theme/patterns.ts`)
  - its id in `THEMES` of `src/ziying/settings.py`, and in the lists of `registry.test.ts` and `patterns.test.tsx`
  - `contrast.test.ts` must pass: 7:1 for text, 4.5:1 for secondary text, accent, category, rating and status
- The default theme is Sky after rain 雨过天青 (`sky`): its light variant in light mode, its dark one in dark mode. The
  default mode is System
- Sky after rain roles: `bg` is pale celadon (a deep green-black at night), `surface` the cards, `surface-raised` and
  `surface-2` header rows and raised fills, `border` hairlines, `text` a green-black ink, `accent` celadon green for
  links, focus and primary buttons (`accent-fill`), `accent-soft` its tint
- The other families are optional: Xuan, Focus, Ink and seal, Dunhuang, Blue and white, Classic. Xuan gives the same
  roles rice paper, ink and vermilion, names its dark variant Ink night, and sets its own rating colours
- Category colours mark guests, places and objects everywhere: `cat-guest` is rouge in every family, then `cat-place`
  and `cat-object`. `cat-guest` stays at least 20 ΔE00 from the other categories, the accent and the rating colours
- Rating tokens `rate-1` to `rate-4` (Incorrect to Too easy) carry `rate-text`
- Status dots reuse them: due 1, learning 2, mastered 3, in review 4; new is an empty dot (`StatusChip`)
- Background patterns are drawn only by `PatternSurface`, at 4 to 8 % in light and 5 to 10 % in dark. Allowed
  places: the sidebar, the Today tile, empty states, the session summary banner, a place's header

## Fonts

- Only `--font-ui`, `--font-scene`, `--font-hanzi` and `--font-display`, never a family name
- Hanzi use `--font-hanzi` and `lang="zh-CN"`, also inside titles and toasts
- A bundled font needs every pinyin letter and its licence beside it (`tests/test_fonts.py`)

## Shared components: always use them, never rebuild them

- Dialog: `Modal` in `frontend/src/components/Pickers.tsx`, shown inside `<Presence>`
  - header with title and close button, a body that scrolls on its own, a footer; at most 85vh high, 720 or 480 px
  - footer: secondary and destructive actions, a spacer, Cancel, the primary action (create dialogs: Cancel first)
  - Esc closes, Ctrl/Cmd+Enter presses the primary button, Tab stays inside, focus returns to the opener: all in
    `DialogFrame.tsx`, also used by `CommandSearch.tsx`; nothing else sets `aria-modal`
- Full-page form (a character, a word, a place): `useLeaveForm()` in `frontend/src/components/LeaveForm.tsx` gives the back
  link with its Esc cap, the "Discard changes?" dialog and the keys
  - Esc and the back link go back to the page that led here (`entry.ts`), else the list; the link names where it leads
  - Save is Ctrl/Cmd+Enter, Save and add next adds Shift; caps on the buttons (`.form-save`). Saving goes where Esc does
  - fields filled in automatically are no change; a control closing on Esc calls `preventDefault()` (the page stays)
- Select: `frontend/src/components/Select.tsx`, a themed listbox. No native select element (a test checks)
- List: `frontend/src/components/GroupedList.tsx`
  - header and rows share one column grid, so fixed meta columns (Status, Due) line up
  - 40 px rows; group headers on `surface-2` with the count in a small chip
  - hover is a rounded tint 4 px in from the sides; over 300 rows the list is virtualised
- Field: `Field.tsx`: label, control, helper, error 4 px apart; groups 16 px apart on pages, fields 12 in dialogs
  - "optional" is the only text beside a label; help goes under the control; a Level field is 80 px wide
- Toast: `showToast()` from `frontend/src/components/Toast.tsx`; confirmations go after 5 s, errors stay. Suspend,
  Unsuspend and Never show again act at once with `showUndoToast()` (8 s, Ctrl/Cmd+Z); Delete keeps its dialog
- Peek panel: `Peek.tsx`, 420 px at the right (a bottom sheet under 760 px), in `<Presence>`. The list keeps the
  focus; another row changes only the content. `usePeeked()` and `useListPeek()` keep it open on going back
- Tooltip with layout: `Tip.tsx`. Popover or menu box: `PopPanel` in `Presence.tsx`. Empty page: `EmptyState.tsx`

## Layout

- Every page header (`.edit-head`, `.page-band`, `.lib-head`, `.dash-head`): 32 px above it, 24 px to the content;
  8 px between a back link and the title, 12 px under a list's toolbar, 24 px between Dashboard tiles
- Library toolbar: search, Filter, Display, New (`N`; a dialog: Create, Create and add another), the ⋯ menu; a result
  count only while filtering. Characters open their full page, a word's is in the ⋯ menu
- A linked object (also a character): no mark in the list (there is a filter), "Also an object" in the peek panel,
  "Also a character: 日" (`ObjectLink.tsx`) in its dialogs, which never link or unlink; its glyph read-only while linked
- Dashboard tile: a title, an optional right side, link or ⋯ menu, then the content; no icon. Dividers between rows
- Rows on 12 shares: Today 6 | Progress 6 (one height); Characters | Words 12 (5 | 7, stacked under 1200 px); then
  6 | 6: Next N days, Activity; Hardest, New this week; This week, Milestones; Recent sessions 12. Under 760 px one
  tile per row. A hidden tile leaves its width to its row. Checked at 360, 768, 1024, 1440 and 1920 px: no overlap,
  wrapped label, horizontal scroll or empty tile bottom; a narrow Activity shows fewer weeks (8 at least)
- Characters | Words: 5 levels a page; footer: legend left, "Levels 6–10 of n" ‹ › right. Words: cells as wide as
  the longest word, "–" for none, no counts. Next N days: a day opens its due cards in the side panel
- Due: one number, `due_count()` (backend.md) for Today, the badges, a session, the forecast's today bar, Levels
- Today: the ring, "n due now", "n new today", "Review all due" ("Review" where it does not fit), "About n min",
  centred in its height. Progress, per kind with items (`progress_by_kind()`): label, bar, total; rows spread over
  the height, one legend row, a segment's tooltip "Characters: 94 in review"; no headline. Activity's header, right:
  "16-day streak" (the number 600), muted "longest 21" while longer; none going: "Longest streak n days"
- No teasers, no flicker: a tile shows once it has something real and then stays (`dashboard_tiles()` in `reviews.py`,
  on all data so far): no characters, only Get started; 1 character: Today, Progress, Characters with Words; the
  first review: Activity and its streak, This week (zeros on a Monday); Next N days: a due date; Milestones: 1
  reached; Recent sessions: 1 with reviews. Hardest (2 misses in 30 days), New this week (7 days): their own windows
- Mosaic states, legend and Progress too: one `accent-fill` ramp (new outline, learning 24 %, in review 34–48 % by
  `masteryShare`, mastered full with `on-accent`); neighbours ΔE00 10 apart, others 15 (`contrast.test.ts`)
- List state (search, filters, grouping, sort, columns) lives in the address through `useListView()`

## Motion

- What can reverse is a CSS transition (`@starting-style` for the way in), never keyframes: reversed midway it goes
  on from where it is. Popovers, menus, dialogs: 140 ms in, 100 ms out, scale 0.97, transform and opacity only
  (`.pop-anim`); the peek panel and the magnified square the same way. Sidebar width 200 ms, icons never move
  sideways, the page keeps its width until the end. Group fold 180 ms (over 100 rows a fade). Page change: 120 ms fade
- Touch: a control under 32 px gets an invisible `::before` hit area of `--hit` (32 px, 44 on touch screens), no
  wider than halfway to its neighbours. Sheets close with a swipe down on handle or header (`useSwipeDismiss.ts`)
- `prefers-reduced-motion` (`tests/test_design_rules.py`): one rule in `index.css` turns every transition off, each
  animation has its own reduced rule, scripts ask `prefersReducedMotion()`; stroke order then plays only when asked

## Sidebar

- Hover a 6 %, the current page a 10 % tint of the text colour. Import, Settings, the mode and Source code at the
  bottom. Collapsed, the logo 字 is the expand button
- Under 760 px (`PHONE` in `BottomBar.tsx`) a bottom bar: Dashboard, Levels, Review (raised, due badge), Library
  (sheet of the five lists), More (Needs attention with a dot on More, Search, Import, Settings, mode, Source code).
  Sheets on `DialogFrame`, 44 px targets (`--tap`), safe area kept, none in a review, the peek panel above it

## Keyboard

- Every key is an entry of `SHORTCUTS` in `frontend/src/shortcuts.ts` (label, group); handlers test `matches(e, id)`,
  and the `?` sheet and the caps read it (`shortcuts.test.tsx` fails on an entry no handler uses). G keys: `nav.ts`
- Global keys (not in a review): G then a letter, `/` or Ctrl/Cmd+K for search and actions, `[`, `?`, in
  `installShortcuts()` (`keyboard.ts`). Lists: `J`, `K`, Enter, `N`; `P` on Characters; peek panel `E`, Esc
- A page's own key returns early on `e.defaultPrevented`, a modifier, `typing(e)` or `awaitingG()`, as `useNewKey()` does
- Review has its own handler in `frontend/src/pages/Review.tsx`; global keys are off there. Caps: a `kbd` and
  `aria-keyshortcuts`. The palette's actions (`paletteActions()`) show their keys; unavailable ones are not listed

## Accessibility

- Keyboard focus is a 2 px ring in `--focus-ring`; never remove it without an equal replacement
- Colour is never the only cue: add a label, an icon or a shape
- An action unavailable for a reason the user may not know: `aria-disabled`, the reason in `aria-describedby`, its
  content greyed (the Too easy button). Plain `disabled` where it is obvious (Save with a required field empty)
