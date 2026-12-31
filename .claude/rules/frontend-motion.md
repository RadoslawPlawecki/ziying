---
paths:
  - "frontend/src/**"
---

# Frontend motion rules

- The Motion library on the tokens of `motion.ts` (`MOTION`, the eases, the `--t-*` variables), no other timings
  (`test_design_rules.py`). Popovers, menus, Select: 160 ms in from 0.95 at their trigger, 120 ms out; dialogs 200 and
  160 ms from 0.97; moves 200 ms on the move curve, no overshoot; exits 20–25 % shorter. Transform and opacity only,
  except layout moves. Everything can turn round midway; an entrance gives its start values (Motion reads the element)
- `Presence` and `usePopMotion` (in and out), `Swap` (a value, 120 ms crossfade), the sentence and the canvas's frame in Guided (150 ms), `IconSwap` (150 ms, the outgoing icon
  blurred 2 px: the only blur), `SlideMark` (only in `SegmentedControl.tsx`), `FoldBody` (height with clipping, rows fade)
- Layout moves over 200 ms: the sidebar width, the peek panel's room at 1280 px and wider (`peekRoom.ts`: the tiles
  move to their new boxes; narrower, a light scrim). Parts laid out in code settle once (`layoutMove.ts`): narrower
  at the start, wider at the end. Page change: the old page until the new one is ready, then a 120 ms overlap, 4 px rise;
  on a phone, between More and the pages under it, both slide sideways over 200 ms (`slideOf()` in `App.tsx`)
- Dashboard, first view of a tab: tiles rise 8 px, 40 ms apart, then bars and the ring fill; values crossfade, never
  count up. Press 100 ms to 0.97; a success pulse 300 ms, once; a field failing a Create or Save shakes ±4 px over
  300 ms, once (`invalidFields.ts`); tooltips fade 100 ms; new list rows fade in (12)
- A note opening under a field (`ReadingNote`): its space and the card's padding in one 240 ms move on `EASE_SETTLE`, the text 80 ms
  later, one ring of the accent around the field (600 ms)
- Two views in one place (`ViewSwap.tsx`: Added | Missing) fade as wholes, 120 ms out and 180 ms in from the same moment, the new one rising
  4 px in 220 ms: no row-by-row entrance there, no skeleton; the old view stays until the new one's data is here
- The side panel, another item (`useDrawn` in `Peek.tsx`): the old one stays whole, its level row, buttons and Edit too, until the new
  one's data is here; then the old texts fade out (80 ms) and the new ones in (120 ms), never both. The card's frame, the stroke box and
  the headings both have never fade; of quick clicks only the last one is drawn. What follows a fade waits for its end (`afterFades()`:
  the animations' own), never for a timer beside it: on a busy computer the fade starts later
- `prefers-reduced-motion`: one rule in `index.css` turns every transition off, each animation has its own reduced
  rule, scripts ask `prefersReducedMotion()`: 80 ms fades only, marks jump; stroke order then plays only when asked
- Checked frame by frame (Playwright's clock) in the walkthrough's `motionRound`
