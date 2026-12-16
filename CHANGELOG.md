# Changelog

## 0.6.2 (2026-12-14)

### Fixed

- Choosing a filter value with the mouse did nothing on every Library page: the popover closed as soon as the field list was replaced by the values. Keyboard selection worked.

### Changed

- **Dashboard, Characters tile:**
  - every level is a row of 32 px cells showing the hanzi on its state colour; new characters have an outline only;
  - a narrow left column shows the level number and its count. The level in progress has its number in the accent colour and its row on a faint band (announced as "Level 9, in progress");
  - the cells are 32 px, or 24 px across the whole mosaic when the longest level would otherwise take more than two lines;
  - the column of big hanzi on the right is gone, so the mosaic uses the full width;
  - with more than 10 levels the mosaic stays 10 rows high and scrolls inside the tile, opening with the level in progress near the bottom. A soft fade marks the edge that has more;
  - hovering or focusing a cell magnifies it, a click or Enter opens the preview, and the arrow keys move between cells.
- **Preview panels:**
  - Edit is on the left and Close on the right;
  - the Status table shows State, Due and Interval, with room for every date. Ease is no longer shown; it is still stored and used for scheduling;
  - the level sits under the divider, above the card;
  - the word card uses the same 160 px box as the stroke box, with the hanzi sized to fit.
- **Audio card:**
  - every reading row is 56 px high, in one grid: play, pinyin, meaning (up to two lines), action;
  - "Use" and the chosen reading's "✓ Chosen" are boxes of the same size in the same place. Chosen is marked by an accent border and tint, not by the row;
  - the recording row reads "Recording" with "Added when you save" or "Attached" under it.
- **New and Edit pages** (character, word, place):
  - the same header spacing as every other page;
  - the note on automatically filled fields now names them in plain words, for example "Level was filled in automatically. Check it before saving."
- **Word form:**
  - "Order in level" is gone, and words within a level are listed in the order they were added;
  - stored positions are kept, and import and export are unchanged;
  - the Level field is 80 px wide, like every other Level field.
- **Lists:**
  - every list shows due dates the same way, with the year ("27 December 2026", or "—" for new items). Guests, Places and Objects have a Due column, as Words did;
  - Places has Status and Due columns at the right; the five spot columns are narrower and equal, and spots 4 and 5 hide first in a narrow window;
  - the "New …" button is at the right end of the toolbar, with its N key shown inside it and the ⋯ menu next to it;
  - the "12 of 65 characters" count shows only while a search or filter is active.
- **Adding words, guests, places and objects:**
  - the add row under the toolbar is gone. New (or N) opens a dialog with the same fields as the edit dialog;
  - Create (Ctrl+Enter) saves, closes and highlights the new row. "Create and add another" (Ctrl+Shift+Enter) saves and leaves the dialog empty for the next one, keeping the level and a guest's category. Both show their keys;
  - what is missing is named under its field, and closing asks first when something has been typed;
  - a new place can be given its five spots at once. A new word gets its pinyin and meaning from the dictionary, with a choice when there are several entries;
  - the full page for a new word is in the ⋯ menu on Words. Characters keep their own page.
- **Guest, place and object dialogs:**
  - Level and Notes share a row. Notes starts as tall as Level and grows with its text, up to 6 lines;
  - an empty Level shows "Auto" (its tooltip says it uses the lowest level of its characters), instead of a line of help beside it;
  - the Object dialog shows the strokes beside its fields. While you type a glyph, its strokes are drawn at once, or the box says there is no stroke data for it;
  - a guest in the Custom category has a field for the category's name right there. It is the same name as in Settings, for every guest in that category.
- **Selects:** every drop-down in the app is now the same themed list instead of the browser's own: arrows, Home and End, typing a letter to jump, Enter to pick, and Esc to close the list without closing the dialog around it.
- **Filters:**
  - the Filter popover is a command list: a search field over the fields, and a field's values replace the list, with a back arrow;
  - Backspace in an empty search field removes the last filter.
- **Dashboard tiles:** Hardest characters has no dividers, only spacing; list tiles have no divider under their last row.
- **Review:**
  - more room on the answer side: what you typed starts 40 px after the correct answers, and guest, place and objects are three equal columns on shared lines;
  - guest, place and object cards no longer say how many characters use them;
  - the answer comparison no longer judges your answer. It shows the correct answer and what you typed, plain, under one "You typed" heading, with "—" for an empty field;
  - a disabled rating button shows its interval like the others, greyed out. Its tooltip says why, and the line above the buttons appears only after you try to choose it.
