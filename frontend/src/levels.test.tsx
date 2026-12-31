// Levels: the header's count and bar have one base, the rows of the level (guests, places, objects, characters, words),
// each once with the state its pill shows.
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { affects, clearApiCache } from './api'
import LevelsPage from './pages/Levels'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

afterEach(() => {
  cleanup()
  clearApiCache()
  vi.unstubAllGlobals()
})

const part = (id: number, status: string) => ({ id, name: `n${id}`, notes: null, level: null, level_effective: 2, missing: [], status, spots: [] })
/** One level with these statuses: a guest, a place, an object, then characters, then a word. */
async function level(st: { guest: string; place: string; object: string; characters: string[]; word: string }, phone = false) {
  if (phone) vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), addEventListener() {}, removeEventListener() {} }))
  mockFetch(
    (url) =>
      (
        {
          // the server's own figures: characters only, not used for the header any more
          '/api/levels': [{ number: 2, characters: st.characters.length, mastered: 0, due_now: 1, by_kind: {} }],
          '/api/content/guests': [{ ...part(1, st.guest), initial: 'f-' }],
          '/api/content/places': [{ ...part(1, st.place), final: '-ei' }],
          '/api/content/objects': [{ ...part(1, st.object), glyph: '冫', meaning: 'Ice' }],
          '/api/content/characters': st.characters.map((status, i) => ({ id: i + 1, hanzi: '一', keyword: 'k', pinyin: 'yī', level: 2, status, missing: [] })),
          '/api/content/words': [{ id: 1, text: '一一', pinyin: 'yī yī', meaning: 'm', level: 2, status: st.word }],
        } as Record<string, unknown>
      )[url] ?? [],
  )
  render(
    <SettingsProvider initial={testSettings()}>
      <LevelsPage />
    </SettingsProvider>,
  )
  await act(async () => {
    await tick(30)
  })
  const bar = document.querySelector<HTMLElement>('.glist-head .state-bar')!
  return {
    count: Number(document.querySelector('.glist-count')!.textContent),
    rows: document.querySelectorAll('.glist-row').length,
    label: bar.getAttribute('aria-label'),
    rest: bar.querySelector<HTMLElement>('.w-rest')?.dataset.tip?.split('\n') ?? [],
    segments: [...bar.children].map((s) => [s.className, Math.round(parseFloat((s as HTMLElement).style.width) * 100) / 100]),
  }
}
const all = (s: string, word = s) => ({ guest: s, place: s, object: s, characters: [s, s], word })

describe('a level header', () => {
  it('all new: one outlined segment', async () => {
    const l = await level(all('new'))
    expect([l.count, l.rows, l.segments]).toEqual([6, 6, [['w-new', 100]]])
    expect(l.label).toBe('6 new, 0 learning, 0 in review, 0 mastered')
  })
  it('all mastered: full', async () => {
    const l = await level(all('mastered'))
    expect(l.segments).toEqual([['w-mastered', 100]])
    expect(l.label).toBe('0 new, 0 learning, 0 in review, 6 mastered')
  })
  it('mixed: Learning, In review, Mastered, New, as wide as their counts', async () => {
    const l = await level({ guest: 'mastered', place: 'mastered', object: 'review', characters: ['mastered', 'learning', 'review', 'new'], word: 'new' })
    expect([l.count, l.rows]).toEqual([8, 8])
    expect(l.segments).toEqual([
      ['w-learning', 12.5],
      ['w-review', 25],
      ['w-mastered', 37.5],
      ['w-new', 25],
    ])
    expect(l.label).toBe('2 new, 1 learning, 2 in review, 3 mastered')
    expect(l.rest).toEqual([])
  })
  it('a locked, a suspended and an incomplete item stay on the track and are named', async () => {
    const l = await level({ guest: 'suspended', place: 'attention', object: 'review', characters: ['review'], word: 'locked' })
    expect(l.segments).toEqual([
      ['w-review', 40],
      ['w-rest', NaN],
    ])
    expect(l.rest).toEqual(['Locked: 1', 'Suspended: 1', 'To complete: 1'])
    expect(l.label).toBe('0 new, 0 learning, 2 in review, 0 mastered, 1 locked, 1 suspended, 1 to complete')
  })
  it('a phone: the same bar', async () => {
    const l = await level(all('review'), true)
    expect([l.count, l.segments]).toEqual([6, [['w-review', 100]]])
  })

  it('after an answer the page loads everything the bar counts again', () => {
    const hit = affects('/api/sessions/1/answer')
    for (const u of ['/api/levels', '/api/content/characters', '/api/content/words', '/api/content/guests', '/api/content/places', '/api/content/objects'])
      expect(hit(u), u).toBe(true)
  })
})
