---
paths:
  - "frontend/src/**"
---

# Errors, and the review page

## Errors

- Never raw error text, never a page in red, no 403 page. A status nobody expected shows as a 500
- A page that cannot be shown: `ErrorPage` (`frontend/src/components/ErrorPage.tsx`) inside the layout, the sidebar stays; a title,
  one sentence, one main action. `OfflineError`: "Ziying is not running" and the start command; a 404 with `gone`: "This word no
  longer exists", a button to its list; else "Something went wrong", the text under Details, "Your reviews are saved." only when no
  answer is kept. An unknown address: `NotFoundPage`. A crash: `ErrorBoundary` around each page
- One tile, panel or dialog: `PartError` in its place. Data on screen stays when a refresh fails
- `useKeepTrying()` (`frontend/src/connection.ts`) asks every 3 s, only while the tab is visible and at once when it is shown again;
  the event `BACK` tells parts without an error of their own (the sidebar's counts) to load again
- Before anything changes the page after an `await` (`navigate()`, `history.back()`, `leave()`, closing a dialog with an address), ask `useStillOpen()`
  (`entry.ts`): the user may have gone on. Opened again, also by Back, a page is another opening. A form left meanwhile says what was not saved or
  deleted in a toast, an open one says it itself. `setLeaveGuard()` answers how to take that guard away: never clear another page's
- A write that fails: a toast (`failed` in `toastText.ts`), the reason on line 2. In Settings the open page says it, and a toast only once it was left
  (`useSayFailed.ts`). Undo says "nothing to undo" only for a 404

## An answer the server did not take

- No queue: one answer (`frontend/src/keptAnswer.ts`, in `sessionStorage`, in memory where that is blocked). The card stays, the
  given rating has a dashed ring, the others are off, the timer stands still; no error page takes the place of a card
- In storage before it is sent, so a reload on its way loses nothing; End waits for the answer on its way
- Sent again with the same idempotency key and its own `answered_at`; the server limits that time, never refuses it (backend.md)
- `isUp()` is asked before sending: no answer from it means never sent ("not saved yet"), a lost reply means "may not be saved"
- Every way out asks (`setLeaveGuard()`); Leave without saving drops the answer for good

## The drawing toolbar (`DrawingArea.tsx`)

- Scene (write) and Object cards are only drawn: no field, the canvas in the middle, nothing takes the focus, so D, C and Enter act at once
- Over the canvas and exactly as wide, the same in Guided and Free: the control at its left edge with D's cap in the mode it leads to, Clear
  at its right edge, off while the canvas is empty (Guided: until a stroke is accepted); 12 px to the canvas (`--draw-gap`, under "Yours" and "Correct" too). From 220 px (200 without caps)
  up everything fits, 12 px or more between the two; D and C: 17 px square, 11 px letter, 6 px after the word, none on touch screens
- No text under the canvas: the card is as high in Guided as in Free. A mistake (2 s, `SAY_MS`), then the result ("Finished with 1
  correction") take the place of the sentence under the keyword (`PromptLine.tsx`, the room of the longest text kept) and colour the frame,
  2 px over the border, until the answer (`--wrong-ink`, `--right-ink`: the rating colours by night, darker by day); 150 ms fades
- The canvas takes the focus while it is drawn on, its ring shows for Tab alone (`tabFocus.ts`)
- A suggested rating: only from a guided drawing finished on this showing of the card (`workKeyOf()` in `Review.tsx`: a canvas that
  goes reports once more); muted beside the question, a 3 px ring in the accent, 2 px off the button. The focus on a rating is in the text colour, a line inside a button that has a ring
- After Show answer its room stays, "Yours" and "Correct" stand in it, both with `StrokeNumbers.tsx`: where each stroke began, in the order drawn.
  A red disc (`--wrong-ink`, its number `--on-wrong`): in "Yours" out of order, backwards or not in the character, in "Correct" not drawn. `strokeCheck.ts`, once, in
  the browser; not sure: nothing red. The strokes keep their colour, only screen readers get a sentence; no rating is suggested, nothing is kept or sent
- Two answer fields: the Tab cap stands after the label of the field Tab goes to (`.key-hint`), the head as high without it; none on phones and touch screens
- The canvas gives way to the button (`canvasSize.ts`): from its size (300 px, an object's 260; on a phone the card's content)
  down to 220 px, then the card's gaps (`is-tight`); phones and touch: the gaps first, then down to 200 px. Measured once a card, kept from the first touch on and on the answer side. A new card starts at the page's top

## A review's header on phones (`ReviewTop.tsx`; computers have their own in `Review.tsx`)

- The type left, the phase and its counter, End (filled, 40 px, 44 px to the touch) at the right edge; under it what is left and the time;
  the bar; the filter left, the level right. 16 px between parts, 12 px between rows, 15 px text; one height for a card, at any time shown
- No room for the counter at its widest: phase and counter go to a row of their own, End stays, and the order in the page follows

## Show answer and the rating panel

- "Show answer" (`.reveal-row`) is part of the page, never fixed or sticky, so it never lies over the card. Phones: full width at the
  foot of the screen, over the keyboard (`--kb`, `viewport.ts`), 12 px or more under the card, the rating panel at the same foot.
  Computers: 24 px under the card. Where both do not fit (320 × 568, a phone on its side) it follows the card and the page scrolls
- "Never show again": muted and underlined at the panel's top right, its key in the tooltip. `rateGuard.ts` (300 ms) covers it too
