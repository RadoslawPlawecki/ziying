---
name: changelog
description: Maintain CHANGELOG.md. Use after implementing user-visible changes, or when the user asks to update the changelog or prepare a release.
argument-hint: "[release]"
---

# Changelog

CHANGELOG.md is the only source of the "What's new" page. It is written for the person using the app.

## Writing rules
- Keep a Changelog format: "Unreleased" on top, then versions with dates, newest first. Groups in this order: Added, Changed, Fixed, Removed. No empty groups.
- One item per change: what is different when using the app, in one short sentence, two if that reads better.
- Impersonal, in every version: no "you", "your", "we" or "Ziying tells you" (`tests/test_texts.py`). The subject is the thing that changed, or what the app does now ("Word reviews show how each character is read in that word"). The texts in the app itself keep "you".
- Present tense, short lines, one change each, an active verb ("shows", not "is being shown"). Never vague or stiff; contractions are fine.
- No sentence starts with "A" or "An" (`tests/test_texts.py`).
- Name the concrete thing, not an abstract one.
- No "X, Y, and Z" sentences just for rhythm.
- Read it aloud. If nobody would say it, rewrite it.
- Leave out refactors, tests, tooling, file names and commit messages.
- Merge small related fixes into one item. A bug that was introduced and fixed within "Unreleased" is not listed.
- If a later change replaces an earlier one in "Unreleased", keep only the final state.
- Never rewrite released versions, except typos.

## Sentences of the series
- The introduction, above "Unreleased", has a plain list without a heading, newest first: `- **0.8**: …`. `1.0` is the sentence of the band "Version 1", `2.0` that of "Version 2", and so on; `Before 1.0` is the one for all 0.x versions and is added together with 1.0.
- One plain sentence, at most about 80 characters, not a copy of the sentence of a single version.
- It names what still exists at the end of the series, not things that were removed again.
- x.y.0 has no sentence of its own under its heading, however many changes it has: the series' sentence stands above them.
- A major version (x.0.0) lists only its main changes, at most 5 in total.

## Default: update "Unreleased"
1. Find the changes since the last entry: the work just done, or `git log` and `git diff` since the last version, plus the ticked items in FEEDBACK.md.
2. Check each change against the code. Do not list anything that is not implemented.
3. Add the items without duplicating existing ones.
4. Show the added lines. Do not change the version, do not commit.

## `release`: only when the user asks for it
1. Run the update steps above. If "Unreleased" is empty, say so and stop.
2. Propose the number: only Fixed → 0.x.Y; anything Added, Changed or Removed → 0.X.0. 1.0.0 only if the user asks for it. Wait for confirmation.
3. Move "Unreleased" under the new number with today's date. A patch version (x.y.z) with more than 3 changes gets a one-sentence summary that does not repeat the first change. A release that starts a new series (x.y.0): propose the series' sentence and add it to the list in the introduction. Otherwise change the sentence of the current series only if it no longer fits.
4. Update the version in its single source, `version` in `pyproject.toml`; no other file holds it. Then run `uv lock` and `uv sync`, so `uv.lock` and the installed package follow. On Windows `uv sync` fails while the app runs: ask the user to stop it, never stop it yourself.
5. Run the changelog tests (`uv run pytest tests/test_changelog.py`, and `npm test -- src/whatsNew.test.tsx` from `frontend/`) and the build. A running app shows the new number after a restart.
6. Propose the commit message and the tag. Commit and tag only after approval. Never push.
