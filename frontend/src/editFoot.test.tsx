// The footer of the pages that edit a word, a character or a place: the dialogs' one, no ⋯ menu; deleting goes back to
// where the page was opened from. And the word page's one line about a word that has to wait.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { mockFetch, testSettings, tick, type Call } from './testUtils'
import { readCss } from './testSources'

const chip = (hanzi: string, over: object = {}) => ({ hanzi, character_id: 1, keyword: hanzi, missing: false, unlocks: true, status: 'review', ...over })
const absent = (hanzi: string) => chip(hanzi, { character_id: null, keyword: null, missing: true, unlocks: false, status: null })
const word = (text: string, chars: object[]) => ({
  id: 1,
  text,
  pinyin: 'yī èr',
  meaning: 'm',
  level: 1,
  lesson_order: null,
  notes: null,
  created_at: '',
  chars,
  hsk: null,
  locked: chars.some((c) => !(c as { unlocks: boolean }).unlocks),
  reason: 'r',
  hint: 'h',
  status: 'new',
  card: { id: 9, state: 'new', suspended: 0, due_at: null, interval_days: null, reviewed: false },
})
const place = {
  id: 1,
  final: '-ei',
  name: 'Town hall',
  notes: null,
  level: 1,
  level_effective: 1,
  missing: [],
  used_by: [],
  spots: [1, 2, 3, 4, 5].map((tone) => ({ tone, name: `s${tone}`, notes: null, characters: [], character_count: 0 })),
  card_id: 5,
  card_state: 'new',
  card_suspended: 0,
  card_due_at: null,
  status: 'new',
  reviewed: false,
}
const character = {
  id: 1,
  hanzi: '一',
  keyword: 'one',
  pinyin: 'yī',
  tone: 1,
  reading: 'yi',
  level: 1,
  lesson_order: 1,
  scene: null,
  notes: null,
  sketch_path: null,
  stroke_gif_path: null,
  stroke_gif_url: null,
  source_url: null,
  guest: null,
  place: null,
  spot: null,
  level_title: null,
  objects: [],
  linked_object: null,
  audio: [],
  cards: [],
  words: [],
  missing: [],
  problems: [],
  status: 'new',
}

let calls: Call[], chars: object[]
beforeEach(() => {
  vi.resetModules()
  clearApiCache()
  window.localStorage.clear()
  chars = [chip('中'), chip('国')]
  calls = mockFetch((url, method) => {
    if (method === 'DELETE') return {}
    if (/words\/1$/.test(url)) return word('中国', chars)
    if (url.startsWith('/api/words/preview')) return { ...word('中国', chars), existing_id: 1 }
    if (url.startsWith('/api/words/dictionary')) return { available: true, entries: [{ marked: 'yī èr', gloss: 'x', short_gloss: 'x' }] }
    if (/places\/1$/.test(url)) return place
    if (/characters\/1$/.test(url)) return character
    if (url.startsWith('/api/dictionary/')) return { readings: [], dictionary_installed: true, strokes_installed: true }
    if (url.startsWith('/api/glyph')) return { character: null, object: null }
    return []
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const settle = () =>
  act(async () => {
    await tick(250)
  })
/** a page opened from Levels */
const open = async (at: string) => {
  window.history.replaceState(null, '', '#/levels')
  window.history.pushState({ key: 'k', n: 1, from: '/levels' }, '', `#${at}`)
  const { SettingsProvider } = await import('./settings')
  const node = at.startsWith('/words')
    ? (await import('./pages/Words')).WordEditor
    : at.startsWith('/places')
      ? (await import('./pages/Places')).PlaceDetail
      : (await import('./pages/CharacterEditor')).default
  const Page = node as React.ComponentType<Record<string, unknown>>
  render(
    <SettingsProvider initial={testSettings()}>
      <Page id={1} params={new URLSearchParams()} />
    </SettingsProvider>,
  )
  await waitFor(() => expect(document.querySelector('.page-foot')).not.toBeNull())
  await settle()
}
const foot = () => [...document.querySelector('.page-foot')!.children].map((e) => e.textContent)

describe('the footer of an edit page', () => {
  it.each([
    ['/words/1', ['Delete…', '', 'SaveCtrl+Enter'], '中国', '/api/content/words/1'],
    ['/characters/1', ['Delete…', '', 'Save and add nextCtrl+Shift+Enter', 'SaveCtrl+Enter'], '一', '/api/content/characters/1?with_object=false'],
    ['/places/1', ['Delete…', ''], '-ei', '/api/content/places/1'],
  ])('%s: Delete… on the left, Save on the right, no menu; deleted after the question, then back to where it was opened from', async (at, shown, key, url) => {
    await open(at)
    expect(foot()).toEqual(shown)
    expect(document.querySelector('.page-foot [aria-haspopup]')).toBeNull()
    expect(screen.queryByRole('button', { name: /^More actions/ })).toBeNull()
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    const del = screen.getByRole('button', { name: 'Delete…' })
    expect(del.className).toBe('btn ghost danger-text')
    fireEvent.click(del)
    fireEvent.change(document.querySelector('[role="dialog"] input')!, { target: { value: key } })
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.url).toBe(url))
    await settle()
    expect(back).toHaveBeenCalledTimes(1)
    back.mockRestore()
  })
  it('the pages and the dialogs have one footer, so neither writes its own Delete…', () => {
    const src = (f: string) => readFileSync(join(__dirname, f), 'utf8')
    for (const f of ['pages/Words.tsx', 'pages/CharacterEditor.tsx', 'pages/Places.tsx', 'components/ItemDialog.tsx']) {
      expect(src(f), f).toMatch(/<(PageFoot|EditActions) /)
      expect(src(f), f).not.toMatch(/>\s*Delete…\s*</)
    }
    expect(readCss()).toMatch(/\.page-foot \{[^}]*padding: var\(--space-4\) 0; border-top: 1px solid var\(--border\)/)
    expect(readCss()).toMatch(/\.word-row input \{ height: 44px;/) // the word and its level
  })
})

describe('a word that has to wait', () => {
  const line = () => document.querySelector('.lock-line')?.textContent ?? null
  it('every character known: no line at all, the dictionary without a colon', async () => {
    await open('/words/1')
    expect(line()).toBeNull()
    expect(document.body.textContent).not.toMatch(/Unlocked|Locked\./)
    expect(document.querySelector('.dict-box')!.textContent).toMatch(/^Dictionary \(CC-CEDICT\)(?!:)/)
    expect(document.querySelector('.word-preview')!.nextElementSibling!.className).toBe('dict-box')
  })
  it.each([
    ['one missing', [chip('中'), absent('几')], 'Waiting for 几'],
    ['two missing', [absent('几'), absent('何')], 'Waiting for 几 and 何'],
    ['one missing twice', [absent('几'), absent('几')], 'Waiting for 几'],
    ['one still to be reviewed', [chip('中', { unlocks: false }), chip('国')], 'Waiting for 中'],
  ])('%s: named in the muted colour under the chips', async (_name, list, text) => {
    chars = list
    await open('/words/1')
    await waitFor(() => expect(line()).toBe(text))
    expect(document.querySelector('.lock-line')!.className).toBe('lock-line muted')
    expect(document.querySelector('.lock-line')!.previousElementSibling!.className).toBe('word-chips')
  })
})
