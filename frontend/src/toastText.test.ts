// The texts of the toasts: what happened, then (when there is more) what follows or why; no full stop at the end of a line.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AppSettings } from './api'
import { DEFAULT_LABELS, makeLabels } from './settings'
import { testSettings } from './testUtils'
import * as T from './toastText'
import { callArguments } from './testSources'

/** With the strong parts between stars, as in the feedback, and the second line after a slash. */
const line = (l: T.ToastText['what']) => l.map((p) => (p.strong ? `**${p.text}**` : p.text)).join('')
const marked = (t: T.ToastText) => [t.what, ...(t.next ? [t.next] : [])].map(line).join(' / ')
const L = makeLabels(DEFAULT_LABELS)
const due = '2027-02-11T03:00:00+00:00'
const base = testSettings().settings
const change = (over: Partial<AppSettings>) => marked(T.settingsSaved(base, { ...base, ...over }, L))

describe('toast texts', () => {
  const texts: [string, T.ToastText][] = [
    ['**干 gān** rated **Too easy** / Next review in 46 days', T.rated('干 gān', 'Too easy', { days: 46, seconds: null, due_at: due })],
    ['**干 gān** rated **Too hard** / Next review tomorrow', T.rated('干 gān', 'Too hard', { days: 1, seconds: null, due_at: due })],
    ['**干 gān** rated **Incorrect** / Back in 5 minutes', T.rated('干 gān', 'Incorrect', { days: null, seconds: 300, due_at: due })],
    ['**Scene (read)** rated **Good** / Next review in 6 days', T.rated('Scene (read)', 'Good', { days: 6, seconds: null, due_at: due })],
    ['Rating of **干 gān** changed to **Good** / Next review in 6 days', T.ratingChanged('干 gān', 'Good', { days: 6, seconds: null, due_at: due })],
    ['Rating of **干 gān** undone', T.ratingUndone('干 gān')],
    ['**休息 xiūxi** added to level 13', T.added('休息 xiūxi', 13)],
    ['**f- Flora** added', T.added('f- Flora', null)],
    ['**干 gān** saved', T.saved('干 gān')],
    ['**休息 xiūxi** deleted', T.deleted('休息 xiūxi')],
    ['**年 nián** suspended', T.suspendedItem('年 nián', true)],
    ['**年 nián** resumed', T.suspendedItem('年 nián', false)],
    ['Scene (read) for **年 nián** suspended', T.suspendedCard('Scene (read)', '年 nián', true)],
    ['**Scene (read)** suspended', T.suspendedCard('Scene (read)', null, true)],
    ['Spots of **-ei Place** saved', T.spotsSaved('Spots', '-ei Place')],
    ['**口** and **Wooden Frame** unlinked', T.objectUnlinked('口', 'Wooden Frame')],
    ['Backup **ziying.zip** made', T.backupMade('ziying.zip')],
    ['Schedules of **120 cards** rebuilt from 1,300 reviews', T.schedulesRebuilt(120, 1300)],
    ['**The backup** was not made / Disk full', T.failed.backup('Disk full')],
    ['**冫 Ice** was not saved / The disk is full', T.failed.save('冫 Ice', 'The disk is full.')],
    ['The recording of **一 yī** was not saved / The disk is full', T.failed.file('The recording', '一 yī', 'The disk is full.')],
    ['**冫 Ice** was not deleted / It is in use', T.failed.delete('冫 Ice', 'It is in use.')],
    ['The rating was not saved / Ziying is not running', T.failed.rating(null, 'Ziying is not running')],
    ['**The schedules** were not rebuilt / The disk is full', T.failed.rebuild('The disk is full.')],
    ['**Work** was not renamed / The disk is full', T.failed.rename('Work', 'The disk is full.')],
    ['Ziying is not running', T.failed.other('Ziying is not running')],
  ]
  it.each(texts)('%s', (want, got) => {
    expect(marked(got)).toBe(want)
  })
  it('no line ends in a full stop', () => {
    for (const [, t] of texts) for (const l of [t.what, t.next ?? t.what]) expect(l.map((p) => p.text).join('')).not.toMatch(/[.,]$/)
  })
})

describe('what Save changed in Settings', () => {
  it('one setting by its name and value, several as a number, none', () => {
    expect(change({ new_per_day: 12 })).toBe('**Daily new cards** set to **12**')
    expect(change({ loop_gif: !base.loop_gif })).toBe(`**Looping of the GIF** turned **${base.loop_gif ? 'off' : 'on'}**`)
    expect(change({ drawing_mode: 'free' })).toBe('**Drawing mode** set to **Always free**')
    expect(change({ mastered_interval_days: 30 })).toBe('**Interval of a mastered character** set to **30 days**')
    expect(change({ day_start_hour: 5 })).toBe('**Start of the study day** set to **05:00**')
    expect(change({ scheduler: { name: 'sm2-steps', params: { starting_ease: 2.3 } } })).toBe('**Starting ease** set to **2.3**')
    expect(change({ new_per_day: 12, new_words_per_day: 3, loop_gif: !base.loop_gif })).toBe('**3 settings** saved')
    expect(change({})).toBe('No setting changed')
  })
  it('every setting saved together has a name of its own', () => {
    for (const k of T.SAVED_TOGETHER) {
      const v = base[k]
      const text = change({ [k]: typeof v === 'boolean' ? !v : typeof v === 'number' ? v + 1 : 'x' })
      expect(text, k).toMatch(/^\*\*[A-Z][^*_]+\*\* (set to \*\*.+\*\*|turned \*\*(on|off)\*\*)$/)
    }
  })
})

it('no toast text is written outside toastText.ts', () => {
  const files = readdirSync(__dirname, { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && !/test/.test(f))
  for (const f of files) {
    const src = readFileSync(join(__dirname, f), 'utf8')
    for (const args of callArguments(src, /show(?:Undo)?Toast/)) expect(args, f).not.toMatch(/text: ['"`]|^['"`]/)
  }
})
