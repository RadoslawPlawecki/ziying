# Changelog

The public repository starts with 0.10.0. Earlier versions were development versions.

What is different in Ziying, version by version.

- **0.10**: Other readings of characters, and more comfortable reviews on phones.
- **0.9**: Progress by HSK level, and the words that can already be read.
- **0.8**: Formatted scenes, drawing with or without help, and Undo for a wrong rating.
- **0.7**: Characters that are objects too, and the same spacing on every page.
- **0.6**: One Library with search, the same filters in every list, and a side panel.
- **0.5**: Reviews first and new cards after them, with a sound for each rating.
- **0.4**: Themes and fonts to choose from, for light and dark mode.
- **0.3**: Words, which unlock once their characters are known.
- **0.2**: Five spots for each place, recordings, stroke animations and the Dashboard.
- **0.1**: The first version: characters, their scenes, and reviews spaced over time.

## [Unreleased]

## [0.10.3] - 2027-01-02

Pages open much faster, and more forms ask before changes are lost.

### Changed
- New characters have to be one Chinese character, in the form and in an import. Everything saved earlier stays as it is.
- In Settings, the hints for the scene font, the ease, the maximum interval and Fuzz say more.

### Fixed
- Characters, Words, Levels and the Dashboard open much faster with a large collection.
- Settings, Needs attention and New category ask before unsaved changes are lost.
- If saving in Needs attention fails after the page was left, a message says so.
- Saving the settings keeps labels that were typed but not saved yet.
- Leaving a review and starting another one right away no longer shows the old one.
- Kana and single Korean letters no longer count as Chinese characters, and 〇 now does.
- In What's new, the type of a change no longer touches its bullet in a narrow window.
- Screen readers read out the weekly bars of Reviews due.

## [0.10.2] - 2027-01-02

Unsaved changes are safer, and drawings show their mistakes.

### Changed
- After a free drawing, "Yours" shows where each stroke began, numbered as in "Correct". Wrong and missing strokes have a red number.
- The Tab hint stands next to the field that Tab goes to.

### Fixed
- Leaving a form with unsaved changes asks first, also by a link, Back or closing the tab.
- Save no longer gets lost when a form is left while its values are still being filled in.
- If a setting can't be saved after Settings was left, a message says so.
- In What's new, long dates no longer run under the text.
- More even spacing above the drawing area and next to the number of words.
- Korean syllables no longer count as Chinese characters.

## [0.10.1] - 2027-01-01

Imports, uploads and backups are safer.

### Fixed
- Only the app's own page can read or change the data. Other websites in the same browser can't.
- Before an import changes anything, the app makes a backup. The newest 14 of these are kept.
- Deleted items are gone from the database and from every new backup. Older backups may still hold them.
- Uploads take only real recordings and pictures, up to 20 MiB. Files to import can have up to 50 MiB.
- Broken import files and numbers that are too large get a message that says what is wrong.
- Imports and restores accept only files inside the data folder.
- Source links have to be web addresses. Anything else saved earlier shows as plain text.
- In a spreadsheet, every cell of words.csv opens as text, never as a formula.
- Leaving a form while it saves no longer leads back to the list.
- If saving fails after the form was left, a message says so.

## [0.10.0] - 2026-12-31

### Added
- Characters with more than one reading list the others, each with its meaning and a word that uses it.
- Word reviews show how each character is read in that word and what it means there.
- Forms show at once that a character, word, guest, place or object already exists.
- Another reading of a character, typed in a review, gives one more try.
- On a place's page, "Add a name" names a spot right there.
- Sources and licences says where the idea behind guests, places and spots comes from.

### Changed
- Guest categories are free to choose: up to 12, or none.
- Cards of the same character no longer come one after another. At least five others come in between, when there are enough.
- Scene (write) has no field to type in any more, only the drawing area.
- New hanzi in a form update everything that was filled in automatically. Values chosen by hand stay.
- When something is missing or wrong in a form, each field says what to do.
- Show answer is in view without scrolling, except on very small screens.
- In Guided, the messages are above the drawing area.
- In Guided, the frame of the drawing area turns red or green.
- The suggested rating has a coloured ring around its button.
- After each rating, the message always says which card it was.
- In the Audio card, each reading is one row with its recording and meaning.
- Import and backup has a card for each section.
- The preview of a file to import loads by itself.
- The rules for import files are in a table under File format.
- On phones, the review header is tidier, with a real End button at the top right.
- Never show again is at the top right of the ratings, away from the buttons.
- The lists in the side panel line up.
- Words in the side panel show their meaning first.
- Tooltips look the same everywhere.
- Tooltips no longer repeat a text that is fully visible.
- Long texts in Settings and What's new are easier to read on a wide screen.
- Shadows in the light themes take the colour of the theme.
- On phones, the browser's bar takes the colour of the theme.

### Fixed
- Restoring a damaged backup leaves the current data in place and says why it failed.
- HSK words that can be read in two ways now show the right one: 看好 is kànhǎo, not kānhǎo. Words added earlier stay as they are.
- When the side panel is open, the Activity chart always shows today.
- Pinyin like dù no longer suggests the place for -ü.
- When the glyph of an object changes, its stroke GIF changes with it.
- Text typed right after Keep editing no longer ends up in another field.
- Ctrl+Z works as soon as a message with Undo shows up.
- The side panel no longer jumps when it changes from one item to another.
- On phones and tablets, the browser's address bar no longer hides the bottom of a page.
- The gaps on the left and the right of a page are equal, and in the side panel too.
- In a narrow window, the rows in Places and Levels show their clock too.
- On phones, the tab of the current list is always in view.

### Removed
- The second set of ready-made words under Vocabulary is gone. Where it was in use, the same words stay, now under Custom.

## [0.9.0] - 2026-12-29

### Added
- The Dashboard shows how many characters of each HSK level are in the app, and how well they are known.
- The Dashboard suggests HSK words that can already be read. Each can be added, or hidden with ✕ and brought back later.
- Every character shows its HSK level, and the list can be grouped, sorted and filtered by it.
- With a filter by HSK level, Missing shows the characters that are not added yet. Those that unlock the most words come first.
- Every row in the lists has a clock. It opens the history of that card, as H does: the dates and ratings of its reviews. The arrows lead to the next card.
- What's new lists every change by version. It's the last row of the sidebar, and the link to the source code is there too.
- In the scene editor, the Keyword button highlights the keyword, or adds it if it isn't there.

### Changed
- In a review, the scene uses the full width of the card and is easier to read.
- The suggested rating only shows once a guided drawing is finished.
- The history of a card shows when the next review is, and eight answers at a time. For a character, a switch changes between its two cards.
- One click suspends or resumes a card, next to its due date.
- Guests and objects opened in Levels stay in Levels, so the position in the list isn't lost.
- Closing a guest or an object with unsaved changes asks first.
- Delete is now at the bottom left of every word, character and place.
- Linked characters and objects now have an Unlink button, with Undo.
- New words get the highest level among their characters. The "?" next to Level says which character that is.
- Words that can't be reviewed yet say which characters they're waiting for.
- Characters, Words, Guests and Objects use the full width of the page. Filtered lists show how many items are left.
- Due dates include the year. On phones they stay short.
- Each part of a progress bar shows on hover how many cards or characters it stands for. On a phone, a tap on a bar in Progress does the same.
- The preview in Settings shows a review card as it looks now, in dark or light mode.

### Fixed
- Cards no longer suggest Incorrect because of the drawing before them.
- Going back to Levels keeps the levels open as they were.
- Pointing at a day in Activity no longer moves the rest of the Dashboard.
- The history of a card says Drawn or Nothing typed instead of leaving the answer empty.
- Recent sessions on the Dashboard shows all its columns next to an open side panel.

### Removed
- The Dashboard tile with all characters and words by level, along with Next to learn and Next to unlock.

## [0.8.7] - 2026-12-28

The last answer is kept when the app stops mid-review, and messages are easier to read.

### Added
- If Ziying isn't running, a page says so. It reconnects on its own once the app is back.
- Answers that can't be saved are kept and sent later.
- Wrong addresses, deleted items and unexpected errors each have their own page with a way back.

### Changed
- Guided, Free and Clear are now in one toolbar above the drawing canvas.
- Messages have more room: what happened on the first line, what comes next on the second.
- Switches like Guided and Free all look the same, and the arrow keys work on them.

### Fixed
- If one part of a page can't load, the rest still works.
- On phones, messages no longer cover the bottom bar.

## [0.8.6] - 2026-12-27

Recordings and stroke animations now come by themselves.

### Added
- Past days in Activity open on a click and show the cards reviewed that day, with their ratings.
- Characters get their recording and stroke animation automatically.
- Characters and objects that look the same are linked automatically, and can be unlinked.

### Changed
- Themes have their own colours for learning states and ratings.
- The history of a card is now a short table: date, rating, what was typed, time and next interval.
- One Backspace deletes a whole highlighted name in a scene.
- On the Dashboard, the characters and words of a level are on the same row.
- New this week shows as many characters as fit, and opens the full list.
- The Levels page says how many days Mastered means, and leads to the setting.

### Fixed
- Month names under the Dashboard charts no longer overlap.
- Progress bars on the Levels page line up.
- Rare components no longer show up in a thin font on Windows.
- "Nothing to review" goes away on scrolling.
- There is more space next to words in the side panel, font samples and Hardest characters.

### Removed
- The separate page for adding a word. The New word dialog replaces it.
- The buttons for finding missing audio and for linking characters with objects. Both now happen on their own.

## [0.8.5] - 2026-12-27

Scenes look finished while they are written, and drawing comes with or without help.

### Added
- Characters still being learned are drawn with help, known ones freely. D switches for one card.
- After free drawing, the drawn character stands next to the correct one.

### Changed
- Bold text and highlights show while a scene is written, so the separate preview is gone.
- Cards look the same in the form and in the side panel, with History and Suspend in a menu.
- Messages are short sentences. Deleting something and undoing a rating show one too.
- "Unsuspend" is now called "Resume".
- The chosen reading and the chosen theme have a check mark.

### Fixed
- Progress bars on the Levels page count everything in a level, not just mastered characters.

## [0.8.4] - 2026-12-26

Cards show exactly when they come back, and the Dashboard shows which characters are next.

### Added
- Scenes can have bold, italics and lists, and highlighted guests, places and objects.
- The Dashboard shows which characters come next and how many words each one unlocks.

### Changed
- New characters come up in the order they were added, so there is no position to set any more.
- Intervals are in whole days: "33 days" instead of "1.1 months".
- Messages say which card or word they are about.
- Ratings can only be changed right after a session, in its summary.

### Fixed
- Form fields are evenly spaced.

## [0.8.3] - 2026-12-24

### Fixed
- The arrows for changing levels on the Dashboard no longer move around.

## [0.8.2] - 2026-12-24

Rating a card by mistake is harder, and fixing it is easier.

### Added
- After each answer, a message shows the rating and when the card comes back, with 8 seconds to undo it.
- Ratings can be changed in the summary after a session.
- C clears the drawing.

### Changed
- On phones, More is now a page with all the settings.

### Fixed
- Pressing a key twice or holding it down no longer rates a card by accident.
- Enter now gives the selected rating, not always Good.
- Menus, lists and tooltips no longer hide behind other tiles.
- One month is now "1 month", not "1 months".

## [0.8.1] - 2026-12-23

### Fixed
- Folding the sidebar no longer pushes the Dashboard under the side panel.
- The Progress legend no longer leaves one item alone in a second row.
- The spacing at the top of side panels and next to the play buttons is even.

## [0.8.0] - 2026-12-23

### Added
- On phones, the menu is a bar at the bottom, and panels close with a swipe.
- Writing reviews can use free drawing, without stroke checks.
- The ? key opens a list of all keyboard shortcuts.
- Suspend and Never show again can be undone.
- Guests, places, objects and words can be Mastered too, not only characters.

### Changed
- The Dashboard shows Today and Progress side by side, with a bar for each kind of item.

## [0.7.1] - 2026-12-21

### Changed
- Spacing is the same on every page.

## [0.7.0] - 2026-12-16

### Added
- Characters can also be objects. Both share the glyph, strokes and recording, but the object has its own name, notes and card.
- Esc leaves the page of a character, word or place and goes back to the same position in the list.

### Changed
- On the Dashboard, Characters and Words share a tile that shows which words unlock next.
- Progress on the Dashboard counts new, learning, in review and mastered characters.
- Every animation follows the system's setting for reduced motion.

### Removed
- The Dashboard tile with the current level.

## [0.6.2] - 2026-12-16

Adding something new takes one dialog, and the lists agree on dates.

### Changed
- On the Dashboard, each level is a row of its characters, coloured by how well they are known.
- New, or the N key, opens a dialog for words, guests, places and objects. It can add several in a row.
- All drop-down lists follow the theme and work from the keyboard.
- Reviews no longer judge a typed answer. It simply stands under the correct one.
- Every list shows due dates the same way, with the year.

### Fixed
- Choosing a filter with the mouse works.

## [0.6.1] - 2026-12-13

Characters and words open right beside their list.

### Added
- The side panel shows a character or word without leaving the list.
- The Dashboard shows all characters by level, and the hardest ones.

### Changed
- In the Audio card, each reading has its own row and a Use button.
- Sky after rain is the default theme.

## [0.6.0] - 2026-12-12

### Added
- Search finds everything in the Library, with / or Ctrl+K.
- G and a letter opens a page.

### Changed
- Characters, words, guests, places and objects are together under Library in the sidebar.
- Every list has the same Filter and Display menus.
- The Dashboard is a grid of tiles.
- Levels list their characters and words, and their Review button says how many cards are due.

## [0.5.0] - 2026-12-12

### Added
- Sessions start with the reviews that are due. New cards come after them.
- Each rating has a short sound, with its own volume. It can be turned off.
- The summary of a session lists the cards rated Incorrect.

### Changed
- What was typed stands next to the correct answer.
- Cards rated Incorrect can't be rated Too easy in the same session.

## [0.4.0] - 2026-12-12

### Added
- Light and dark mode each have their own theme, and can follow the system.
- The font of the app and the font of the scenes can be chosen.
- Meaning and pinyin have separate fields in reviews, and tone numbers turn into tone marks.

### Fixed
- Cards without stroke data no longer stop a review.

### Removed
- The daily goal and the limit of reviews a day.

## [0.3.0] - 2026-12-06

### Added
- Words have their own reading card, which unlocks once their characters have been introduced.
- The dictionary suggests the pinyin and meaning of a word.
- Typing a hanzi fills in its keyword, pinyin and tone, and the guest and place when they are known.
- Lists can be filtered and grouped by level.
- Items can be suspended instead of deleted.

## [0.2.0] - 2026-12-06

### Added
- Every place has five spots, one for each tone, and its own review card.
- Typing a hanzi adds its recording and stroke animation, once these have been downloaded.
- Writing reviews can check the order and direction of strokes.
- The Dashboard shows the streak, a chart of activity and milestones.

### Changed
- The names used in the app follow the memory palace. They can be changed in Settings.

## [0.1.0] - 2026-12-06

### Added
- Characters have a keyword, pinyin, level, scene and notes, with a drawing and recordings.
- Guests, places and objects are linked to the characters that use them.
- Review cards come back at longer and longer intervals, depending on four ratings.
- Undo, import, export and backups.
