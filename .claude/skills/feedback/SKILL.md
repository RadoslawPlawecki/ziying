---
name: feedback
description: Process open app feedback from FEEDBACK.md. Checks items against the current code, groups them, proposes one plan, asks quiz-style questions where anything is unclear, implements after approval, then ticks the done items. Use when the user types /feedback or asks to process feedback.
---

# Process feedback

1. **Read** every unticked item (`- [ ]`) in `FEEDBACK.md`, from all batches; ignore ticked ones (`- [x]`) and everything inside HTML comments (the template at the top has an example item).
   - If the file is missing or has no open items, say so and stop.
   - Item format: `[where] what is wrong → desired result`.
   - Tags: `[bug]` (broken), `[?]` (needs a design decision).
   - Screenshots are referenced by file name in `feedback/`. Open one only when the text is not enough.

2. **Version check:** compare each batch heading's branch and commit with the current ones (`git branch --show-current`, `git rev-parse --short HEAD`).
   - If the code has moved on since that commit, check that each item still applies (`git log <commit>..HEAD` on the relevant files), and treat already-fixed items as "already done".
   - If the batch's commit is not in the history of the current branch (`git merge-base --is-ancestor <commit> HEAD` fails), say so and ask before continuing. A different branch name alone is fine: the batch's branch may have been merged.

3. **Locate the code** with grep or targeted reads. Do not explore the whole repository; CLAUDE.md and `.claude/rules/*` hold the conventions.

4. **Plan and questions:** group related items and present one short plan as a table (item, files, change). Then ask about:
   - items marked `[?]`;
   - items that need a design decision;
   - items that are ambiguous: unclear which element is meant, or several reasonable readings;
   - items that conflict with CLAUDE.md, the rules files or another item.

   Ask every question in quiz form: 2–4 concrete options, with your recommended one first and marked "(recommended)". Never guess silently. Do not ask about anything that is clear. Wait for approval and answers before implementing.

5. **Implement** after approval, following CLAUDE.md and `.claude/rules/*`.

6. **Verify:**
   - while working, run targeted tests for each change;
   - at the end, run once everything "Done means" in CLAUDE.md asks for: all backend and frontend tests, the TypeScript check, the build and the full Playwright walkthrough.
   - Screenshots are for your own check only; never save them.

7. **Changelog and report:** run the changelog skill to add the batch's user-visible changes to "Unreleased" (update only, never `release`). Then a table with each item marked done, already done, skipped (with the reason) or open question, the lines added to the changelog, and the proposed commits, split and worded as CLAUDE.md says.

8. **Update `FEEDBACK.md`:**
   - tick done items: `- [x]`;
   - tick already-done items and append "(already done)";
   - leave skipped items and open questions unticked, and append a short note: "→ skipped: <reason>" or "→ question: <what is needed>";
   - do not delete, reorder or reword items or batches, and do not delete screenshots.

9. **No commits or pushes** unless I ask. Stay on the current branch.
