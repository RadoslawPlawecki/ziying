---
paths:
  - ".github/**"
  - "scripts/**"
  - "frontend/tools/**"
---

# CI

- `ci.yml`: every push, at most about 5 minutes. `nightly.yml` and `release.yml` (a tag) both use `walkthrough.yml`; `release.yml` runs `ci.yml` first
- No second set of checks: a workflow starts what also runs here. `scripts/guard.py history`, `scripts/check_package.py`, `scripts/speed.py`,
  `scripts/release_text.py`, `frontend/tools/smoke.mjs`, and the hooks of `.pre-commit-config.yaml` (`gitleaks-all` only by hand and in CI)
- Layout: `ruff format` for Python, `oxfmt` for TypeScript, CSS and the tools, 160 characters; never by hand, never a second formatter. A space at the
  end of a line of JSX goes into the string (`{'Open '}`), so the built files stay as they are
- Linters: `ruff` (`pyproject.toml`), `oxlint` (`frontend/.oxlintrc.json`: hooks, accessibility, real mistakes; matters of taste are off), `actionlint`, `zizmor`
  (`.github/zizmor.yml`). No warnings, only errors: a finding is fixed, or gets `oxlint-disable-next-line rule -- why`. Look at the exit code, not at the text
- The hook writes the layout into the files and stops the commit once: `git add`, commit again. It needs `frontend/node_modules` (`npm ci`)
- Every action by its full commit SHA, the version in a comment, the hooks' repositories too. Read only, except the job that publishes the release. No secrets, no reruns
- `smoke.mjs` downloads nothing: the one answer it lets fail is the missing stroke data. It waits for what the page or the server says, never a fixed time.
  Its last paths are another website, which must reach nothing, and the app under another name
- `watchPolicy()` (`scratch-app.mjs`) makes anything the page's Content-Security-Policy refuses an error: every new browser context gets it
- jsdom stays at 26 with a newer `parse5` (`overrides` in `package.json`) as long as Node 21 is in use: newer ones don't load there
- `walkthrough.mjs <resources folder>` with 2/4 as the number of parts runs the second of four alone; both start their app with `scratch-app.mjs`
- Dependabot updates the actions alone; npm and Python: the skill `update-packages`. Its signature is the one address a commit message may have (`guard.py`)
- CI does not know the user's data: `private_data.py` runs only in the hooks here
- README, "What runs when": a job added or renamed is changed there too
