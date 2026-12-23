---
paths:
  - "frontend/src/**"
---

# Frontend motion rules

- The Motion library on the tokens of `motion.ts` (`MOTION`, the eases, the `--t-*` variables), no other timings
  (`test_design_rules.py`). Popovers, menus, Select: 160 ms in from 0.95 at their trigger, 120 ms out; dialogs 200 and
  160 ms from 0.97; moves 200 ms on the move curve, no overshoot; exits 20–25 % shorter. Transform and opacity only,
  except layout moves. Everything can turn round midway; an entrance gives its start values (Motion reads the element)
- `Presence` and `usePopMotion` (in and out), `Swap` (a value, 120 ms crossfade), `IconSwap` (150 ms, the outgoing icon
  blurred 2 px: the only blur), `SlideMark` (segmented controls only), `FoldBody` (height with clipping, rows fade)
- Layout moves over 200 ms: the sidebar width, the peek panel's room at 1280 px and wider (`peekRoom.ts`: the tiles
  move to their new boxes; narrower, a light scrim). Parts laid out in code settle once (`layoutMove.ts`): narrower
  at the start, wider at the end. Page change: the old page until the new one is ready, then a 120 ms overlap, 4 px rise;
  on a phone, between More and the pages under it, both slide sideways over 200 ms (`slideOf()` in `App.tsx`)
- Dashboard, first view of a tab: tiles rise 8 px, 40 ms apart, then bars and the ring fill; values crossfade, never
  count up. Press 100 ms to 0.97; a success pulse 300 ms, once; a field failing a Create or Save shakes ±4 px over
  300 ms, once (`invalidFields.ts`); tooltips fade 100 ms; new list rows fade in (12)
- `prefers-reduced-motion`: one rule in `index.css` turns every transition off, each animation has its own reduced
  rule, scripts ask `prefersReducedMotion()`: 80 ms fades only, marks jump; stroke order then plays only when asked
- Checked frame by frame (Playwright's clock) in the walkthrough's `motionRound`
