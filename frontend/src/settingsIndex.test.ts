// The global search finds every setting by its name (settingsIndex.ts), and each opens in its own section.
import { describe, expect, it } from 'vitest'
import { DEFAULT_LABELS, type Labels } from './settings'
import { BOOLS, NUMBERS, PARAM_KEYS, findSettings, sectionOf, settingsIndex, settingsSections } from './settingsIndex'

const t = (k: string) => DEFAULT_LABELS[k] ?? k
const L = { t, lc: (k: string) => t(k).toLowerCase(), kind: t, rating: t, all: {} } as unknown as Labels

describe('the settings index', () => {
  it('finds a setting by any word of its name, at the start of a word', () => {
    expect(findSettings('lapse', L).map((e) => e.id)).toEqual(['param-lapse_multiplier', 'param-minimum_lapse_interval'])
    expect(findSettings('lapse mult', L).map((e) => e.id)).toEqual(['param-lapse_multiplier'])
    expect(findSettings('apse', L)).toEqual([])
    expect(findSettings('dark', L).map((e) => e.id)).toContain('dark-theme')
    expect(findSettings('  ', L)).toEqual([])
    // on Import and backup, not on the Settings page
    for (const q of ['audio', 'recording', 'stroke animations'])
      expect(
        findSettings(q, L).map((e) => e.href),
        q,
      ).toContain('/import?field=media')
  })

  it('has every number, switch and scheduler parameter, once, in a section the page has', () => {
    const ids = settingsIndex(L).map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const [k] of [...NUMBERS, ...BOOLS]) expect(sectionOf(k, L)).toBe('review')
    for (const k of PARAM_KEYS) expect(sectionOf(`param-${k}`, L)).toBe('scheduler')
    const sections = new Set(settingsSections(L).map((x) => x.id))
    for (const e of settingsIndex(L)) expect(e.section ? sections.has(e.section) : !!e.href && !!e.page, e.id).toBe(true)
  })
})
