---
paths:
  - "tests/**"
  - "examples/**"
  - "frontend/src/**/*.test.ts*"
  - "frontend/tools/**"
---

# Test data

- One made-up set: `examples/example-content.json` (guests, places, spots, objects and characters with scenes). The walkthrough and the
  screenshots read it through `frontend/tools/content.mjs`; tests take their names from it
- A test that needs another name adds it to `tests/names.json`; "Guest F", "Place EI" and the like are fine without.
  `tests/test_test_data.py` fails on any other guest, place or spot
- Names are ordinary and neutral: first names, "Library", "Reading corner". No real people, no characters from films, books or games, no
  brands, addresses, schools, companies or cities
- Scenes and notes are short everyday sentences: nothing about politics, religion, violence, sex, illness, drugs or alcohol, no
  stereotypes, no jokes about anyone
- Examples given in feedback come from the user's own data: describe the case, use a name of the set
- Hanzi, pinyin and dictionary meanings are not private
- An ordinary word that is also one of the user's names or keywords is theirs all the same: in test data, comments, examples and commit
  messages another word takes its place. Only code and running text may use it in its plain sense
- `scripts/private_data.py` compares the repository and the commits not pushed yet with the user's database; the hooks (`scripts/guard.py`) run it at
  every commit and push. It prints where a match is and of what kind, never the text, and runs only on the user's computer. A name of the set that turns
  out to be one of the user's is replaced. A match is mended before the commit, never noted down here or left "because it is common"
- An ordinary word the user has allowed stands in a list in their data folder (`APPROVED` in `private_data.py`), never here: only the user adds one, or says so
- `guard.py` has every table and column of the database in a list (`TEXTS`, `HARMLESS` in `private_data.py`): a new one is added there in the same change,
  and so is a new setting (`SETTINGS`) once it is clear that it holds no text of the user's
- `guard.py` reads every changed file whole; one that is no text (except the fonts) or a table (`.csv`, `.tsv`, except the five in `src/ziying/`) stops it
- Something of the user's that did get out is a reason to stop and say so at once
