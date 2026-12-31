---
name: update-packages
description: Update the npm and Python packages within their major versions, list the new major versions, rebuild the app, change the notices and run every test, as one commit. Use when the user asks to update the packages, about once a month.
---

# Update the packages

Dependabot only updates the GitHub Actions. npm and Python are updated here, because the built app and the notices change with them.

1. **Start clean**: `git status` is empty and the tests pass before anything is changed. Work in a copy while the user's app runs.
2. **Python**: `uv lock --upgrade`, then compare the versions in `git diff uv.lock`. A package whose first number changed goes back below it:
   `uv lock --upgrade-package "name<2"`. `uv sync`.
3. **npm**, in `frontend/`, with a current Node (`node --version`): npm on Node 21 leaves out the parts of oxlint and rolldown that are made for one system.
   `npm outdated`, `npm update`, `npm ci`. A version written without `^` stays: say that there is a newer one.
4. **Hooks**: `uv run pre-commit autoupdate --freeze` (commit hashes, the version in a comment), the same major versions.
5. **Major versions**: change none. List them for the user: package, version now, newest one, whether it ships in the app, what its release notes
   say breaks. With 0.x the second number counts as major too: update it, but read its notes and name it.
6. **Rebuild**: `npm run fonts` when a `@fontsource` package changed, then `npm run build`. Look at the fonts and licence texts that changed.
7. **Notices**: the versions in `THIRD_PARTY_NOTICES.md` (libraries, "Fontsource x.y.z"), and new or gone packages there and on the Licences page.
   `uv run pytest tests/test_third_party.py` says what is missing. Licence that is not in its list: stop and ask.
8. **Known holes**: the two audit commands of `.github/workflows/nightly.yml`, for what ships.
9. **All tests**: backend, frontend, `npm run lint`, `tsc`, `scripts/check_package.py`, the short run and the full walkthrough. Look at exit codes, not only at the text.
   Something breaks because of one package: keep its old version and say so.
10. **One commit**, when the user says so: `build(deps): update npm and Python packages`, with both lock files, the built app and the notices. In the changelog only
    what is different when using the app.

Report: what was updated from which version to which, what stayed and why, the list of major versions, the test results.
