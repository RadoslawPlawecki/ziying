---
paths:
  - "frontend/src/**"
---

# Forms and tooltips

## What is typed exists already

- Asked while typing: `useExisting()` in `existing.ts`, `GET /api/existing`. The item itself does not count
- `ExistingCard` right under the field, at once; the field and its ring red (`-taken` in its `aria-describedby`), the cursor stays; the rest
  is `is-dimmed` and inert, its values kept, nothing is filled in. Save sends nothing and goes back to the field
- The button is Open; in a dialog opened from a picker "Use X" (Enter does the same, Create is off), chosen as by hand; an object already in
  the list: Close. Open asks before leaving only when something besides the key was typed

## What the app fills in

- Belongs to the hanzi or word it was filled in for (`autoFill.ts`; words: `useWordFill.tsx`) and follows another one, in a saved item too when it is
  what the old one gives by itself. Save waits for it; a late answer for an earlier hanzi is dropped
- The user's own never changes: `StayedNote` names it ("Objects were chosen for 吐. Check them before saving."), with Clear. The saved hanzi
  typed again brings all the saved values back
- Readings (Audio, New word): `ReadingRows.tsx`, one row each; the chosen one is the character's recording, there is no row for that

## Tooltips (`TipButton.tsx`)

- `TipButton`, `Tipped` on any element, `TipInput` on a field, `useTipWithin()` for parts of a text; never the browser's `title` (a test checks)
- Either it says more than what shows (a time, a reason, a key): always, with `describe` for screen readers
- Or it repeats a text: `whenCut()`, only while that is cut off, measured on hover, never for each row; a text that wraps has none
- On keyboard focus where the element takes it; none on touch screens: a text cut off there and readable nowhere else wraps instead
