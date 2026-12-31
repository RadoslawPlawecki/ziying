# Third-party notices

Zìyǐng's own code is released under the MIT licence ([LICENSE.md](LICENSE.md)). The data, fonts, icons and libraries
below are other people's work and stay under their own licences. The full licence texts are in
[`src/ziying/licenses/`](src/ziying/licenses/) and in the app, under Settings → Sources and licences.

## Data shipped with the app

### HSK character and word lists

- Files: `src/ziying/hsk2025/characters.tsv` (3,088 characters) and `src/ziying/hsk2025/words.tsv` (10,896 words)
- Original source: the HSK Examination Syllabus, 新版HSK考试大纲, published in November 2025 by the
  Center for Language Education and Cooperation (中外语言交流合作中心), <https://www.chinesetest.cn>
- Taken from: hsk30 0.3.0 by Alvaro Serrano, <https://github.com/harukicoder/hsk30>
  (`src/hsk30/data/hsk2025_chars.tsv` and `hsk2025_words.tsv`)
- Licence of hsk30: MIT, text below
- Changed: no, only renamed

hsk30 extracted the lists from the official syllabus. It claims no ownership of the syllabus itself, and neither does
Zìyǐng: the files hold only which character or word belongs to which level.

```text
MIT License

Copyright (c) 2026 Alvaro Serrano

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Readings and meanings, from CC-CEDICT

- Files: `src/ziying/main_readings.tsv` (224 characters: a reading for each, a meaning for 153 of them),
  `src/ziying/other_readings.tsv` (47 other readings of characters, a meaning for each) and `src/ziying/word_pinyin.tsv`
  (the pinyin of 93 words, and a meaning for 2 of them)
- Source: CC-CEDICT, published by MDBG, <https://www.mdbg.net/chinese/dictionary?page=cc-cedict>
- Version: the release of 6 December 2026 (`date=2026-12-06T07:40:29Z` in its header)
- Licence: Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0),
  <https://creativecommons.org/licenses/by-sa/4.0/>, as the header of the dictionary file states
- Referenced works: CEDICT, Copyright (C) 1997, 1998 Paul Andrew Denisowski
- Changed: yes. It is a selection: one reading was chosen for each character or word, and one meaning was taken out of its
  dictionary entry, some of them shortened
- Not from the dictionary: the columns `proves` and `source` of `word_pinyin.tsv` are Zìyǐng's own. The words are those of the
  HSK list above. Where a word can be read in two ways, the reading was looked up, word by word, in the vocabulary list of
  the standard GF 0025-2021 as published in <https://github.com/ivankra/hsk30> (MIT). That list is not in Zìyǐng

**These files are modified dictionary data. They stay under CC BY-SA 4.0, separately from the app's code, which is MIT.**
Whoever shares them, changed or not, must credit CC-CEDICT and keep the same licence.

`tests/fixtures/cedict_sample.u8` holds a few entries in the dictionary's format, for the tests, under the same
licence. It is in the repository only, not in the app.

## Data downloaded by `ziying setup`

These are not in the repository or in the app. `ziying setup` downloads them from their sources, after asking, to the
user's own computer.

| Data | Source | Version | Licence | Changed |
|---|---|---|---|---|
| CC-CEDICT dictionary | <https://www.mdbg.net/chinese/dictionary?page=cc-cedict> | the latest release on the day of the download | CC BY-SA 4.0 | Yes: converted to a database, grouped by reading |
| Stroke data, hanzi-writer-data | <https://github.com/chanind/hanzi-writer-data>, from Make Me a Hanzi and the fonts Arphic PL KaitiM GB and Arphic PL UKai | 2.0.1 | Arphic Public License, Copyright (C) 1999 Arphic Technology Co., Ltd. | No: one file per character, as published |
| Syllable recordings | <https://github.com/davinfifield/mp3-chinese-pinyin-sound> | commit aa25ecc (11 April 2014) | The Unlicense (public domain) | No, unless the user converts them to WebM |

The suggested readings and meanings in the app come from the downloaded CC-CEDICT. Where a character has a row in
`main_readings.tsv` or `other_readings.tsv`, its reading and meaning come from that file. No sounds are shipped with the app.

## Fonts

All are under the SIL Open Font License 1.1. The files are WOFF2 subsets (Latin and Latin Extended) from
[Fontsource](https://github.com/fontsource/font-files), used as published there, except Ziying Components.

| Font | Source | Version | Copyright | Changed |
|---|---|---|---|---|
| Source Sans 3 | <https://github.com/adobe-fonts/source-sans> | 3.052 (Fontsource 5.3.2) | Copyright 2010-2022 Adobe (<http://www.adobe.com/>), with Reserved Font Name 'Source'. | No |
| Source Serif 4 | <https://github.com/adobe-fonts/source-serif> | 4.004 (Fontsource 5.3.2) | Copyright 2014-2021 Adobe (<http://www.adobe.com/>), with Reserved Font Name 'Source'. | No |
| Inter | <https://github.com/rsms/inter> | 4.001 (Fontsource 5.3.1) | Copyright 2016 The Inter Project Authors | No |
| IBM Plex Sans | <https://github.com/IBM/plex> | 3.201 (Fontsource 5.3.1) | Copyright 2019 IBM Corp. | No |
| Literata | <https://github.com/googlefonts/literata> | 3.103 (Fontsource 5.3.1) | Copyright 2017 The Literata Project Authors | No |
| Barlow Condensed | <https://github.com/jpt/barlow> | 1.408 (Fontsource 5.3.1) | Copyright 2017 The Barlow Project Authors | No |
| Ziying Components | <https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project> | Plangothic P1 V2.9.5795 | Copyright (c) 2024 Fitzgerald P. Köeingsegg, with Reserved Font Names "Plangothic", "Tanshic", "遍黑" and "唐什" | Yes: a subset of 38 components under another name |

## Icons

| Icon | Source | Version | Licence | Changed |
|---|---|---|---|---|
| The GitHub mark (`mark-github-16`) | Primer Octicons, <https://github.com/primer/octicons> | 19.44.0 | MIT, Copyright (c) 2026 GitHub Inc. | No |

The GitHub mark is a trademark of GitHub and only marks the link to the repository. Every other icon, the logo and the
background patterns were drawn for Zìyǐng.

## Libraries built into the app

All are under the MIT licence and unchanged. The build writes the packages that are really in the app to
`src/ziying/static/libraries.json`; a test compares that list with this table.

| Library | Source | Packages and versions |
|---|---|---|
| React | <https://github.com/react/react> | `react` 19.3.1, `react-dom` 19.3.1, `scheduler` 0.28.0 |
| Hanzi Writer | <https://github.com/chanind/hanzi-writer> | `hanzi-writer` 3.7.3 |
| Motion | <https://github.com/motiondivision/motion> | `framer-motion` 15.0.3, `motion-dom` 15.0.3, `motion-utils` 15.0.0 |
| Tiptap | <https://github.com/ueberdosis/tiptap> | `@tiptap/core` 3.35.3 |
| ProseMirror | <https://prosemirror.net> | `prosemirror-commands` 1.7.3, `prosemirror-history` 1.5.3, `prosemirror-keymap` 1.2.3, `prosemirror-model` 1.26.0, `prosemirror-schema-list` 1.6.1, `prosemirror-state` 1.4.4, `prosemirror-transform` 1.13.1, `prosemirror-view` 1.45.0 |
| ProseMirror's helpers | <https://github.com/marijnh> | `orderedmap` 2.1.1, `rope-sequence` 1.3.4, `w3c-keyname` 2.2.8 |
| TanStack Virtual | <https://github.com/TanStack/virtual> | `@tanstack/react-virtual` 3.14.34, `@tanstack/virtual-core` 3.20.0 |
| gifenc | <https://github.com/mattdesl/gifenc> | `gifenc` 1.0.3 |
| gifuct-js | <https://github.com/matt-way/gifuct-js> | `gifuct-js` 2.1.2 |
| js-binary-schema-parser | <https://github.com/matt-way/jsBinarySchemaParser> | `js-binary-schema-parser` 2.0.3 |
| Rolldown and Vite (a few lines the build adds) | <https://github.com/rolldown/rolldown>, <https://github.com/vitejs/vite> | `rolldown` 1.3.4, `vite` 8.4.1 |

The Python packages the server needs (FastAPI, Uvicorn, python-multipart and what they depend on) are not shipped: `uv`
installs them from PyPI, each with its own licence.
