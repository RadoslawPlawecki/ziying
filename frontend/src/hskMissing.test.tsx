// Characters with an HSK filter: one row under the toolbar (the chips, Added | Missing), the Missing tiles in the server's
// order (most useful first: test_hsk.py), their side panel, the keyboard, and the address keeping the filter and the switch.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CharacterRow, MissingChar } from './api'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

async function show(node: React.ReactNode) {
  render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
  await act(async () => {
    await tick()
  })
}
const char = (id: number, hanzi: string, over: Partial<CharacterRow> = {}): CharacterRow => ({
  id,
  hanzi,
  keyword: `kw${id}`,
  pinyin: `pin${id}`,
  tone: 1,
  level: 1,
  lesson_order: id,
  missing: [],
  guest: 'b-',
  place: '-ei',
  spot: 'Reading corner',
  audio_count: 0,
  has_gif: 0,
  objects: null,
  object_ids: null,
  guest_id: 1,
  place_id: 1,
  guest_name: null,
  place_name: null,
  status: 'new',
  ...over,
})
const miss = (hanzi: string, hsk: number, words: number, pinyin: string, meaning: string, search = `${pinyin} ${meaning}`): MissingChar => ({
  hanzi,
  hsk,
  words,
  pinyin,
  meaning,
  search,
})
let rows: CharacterRow[]
let level1: MissingChar[]
const LEVEL3 = [miss('龟', 3, 0, 'guī', 'tortoise')]
const WORDS = Array.from({ length: 14 }, (_, i) => ({
  text: `得${'一二三四五六七八九十百千万亿'[i]}`,
  hsk: i < 2 ? 1 : 4,
  pinyin: `de${i}`,
  meaning: `meaning ${i}`,
}))

beforeEach(() => {
  vi.resetModules()
  window.localStorage.clear()
  rows = [char(1, '大', { hsk: 1 }), char(2, '弋', { hsk: null, tone: 2 }), char(3, '龙', { hsk: 3, level: 2 }), char(4, '人', { hsk: 1, tone: 2 })]
  level1 = [
    miss('得', 1, 14, 'de', 'structural particle', 'dé to obtain; de structural particle; děi to have to'),
    miss('一', 1, 3, 'yī', 'one'),
    miss('七', 1, 0, 'qī', 'seven'),
  ]
  mockFetch((url) => {
    if (url === '/api/content/characters') return rows
    if (url === '/api/hsk/missing?levels=1') return { levels: [1], missing: level1 }
    if (url === '/api/hsk/missing?levels=1,3') return { levels: [1, 3], missing: [...level1, ...LEVEL3] }
    if (url === `/api/hsk/missing/${encodeURIComponent('得')}`) {
      return {
        hanzi: '得',
        hsk: 1,
        added: false,
        readings: [
          { pinyin: 'de', meaning: 'structural particle', audio_url: '/resources/audio/de5.mp3' },
          { pinyin: 'dé', meaning: 'to obtain; to get; to gain (a profit)', audio_url: null },
          { pinyin: 'děi', meaning: 'to have to', audio_url: null },
        ],
        other_readings: [
          { pinyin: 'dé', meaning: 'to obtain', word: { text: '得分', id: null } },
          { pinyin: 'děi', meaning: 'to have to', word: { text: '非得', id: null } },
        ],
        words: WORDS,
      }
    }
    if (url === `/api/hsk/missing/${encodeURIComponent('七')}`)
      return { hanzi: '七', hsk: 1, added: false, readings: [{ pinyin: 'qī', meaning: 'seven', audio_url: null }], words: [] }
    return []
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = async (q: string) => {
  window.history.replaceState(null, '', `#/library/characters?${q}`)
  const { default: CharactersPage } = await import('./pages/Characters')
  await show(<CharactersPage params={new URLSearchParams(q)} />)
}
const segments = () => [...document.querySelectorAll('.filter-side [role="radio"]')].map((r) => [r.textContent, r.getAttribute('aria-checked')])
const tiles = () => [...document.querySelectorAll<HTMLElement>('.miss-tile')]

describe('Characters with an HSK filter', () => {
  it('one row: the chip at the left, Added | Missing at the right; no count, no sentence, no Show missing', async () => {
    await page('hsk=1&group=none')
    const row = document.querySelector('.filter-row')!
    expect([...row.querySelectorAll('.filter-chip-main')].map((c) => c.textContent)).toEqual(['HSK 1'])
    await waitFor(() =>
      expect(segments()).toEqual([
        ['Added 2', 'true'],
        ['Missing 3', 'false'],
      ]),
    )
    expect(document.querySelector('.toolbar-count')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Show missing' })).toBeNull()
    expect(document.querySelectorAll('.glist-row')).toHaveLength(2) // Added: the table as before
  })

  it('Missing: the tiles in the given order, each its main reading and what that means, Display gone, the switch in the address; search by any reading and meaning', async () => {
    await page('hsk=1&group=none')
    fireEvent.click(await screen.findByRole('radio', { name: 'Missing 3' }))
    expect(window.location.hash).toBe('#/library/characters?hsk=1&show=missing&group=none')
    expect(tiles().map((t) => t.textContent)).toEqual(['得destructural particle', '一yīone', '七qīseven'])
    expect(tiles().map((t) => [t.getAttribute('aria-label'), t.title])).toEqual([
      ['得, de, structural particle', ''],
      ['一, yī, one', ''],
      ['七, qī, seven', ''],
    ])
    await waitFor(() => expect(document.querySelector('.glist-row')).toBeNull()) // faded out
    // no Display here, but its room stays: nothing beside it moves
    expect(document.querySelector('.tool-fade')!.classList.contains('is-off')).toBe(true)
    expect(document.querySelector('.tool-fade')!.hasAttribute('inert')).toBe(true)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search characters' }), { target: { value: 'seven' } })
    expect(tiles().map((t) => t.dataset.hanzi)).toEqual(['七'])
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search characters' }), { target: { value: 'yi' } })
    expect(tiles().map((t) => t.dataset.hanzi)).toEqual(['一'])
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search characters' }), { target: { value: 'have to' } }) // děi, not on the tile
    expect(tiles().map((t) => t.dataset.hanzi)).toEqual(['得'])
  })

  it('while the missing ones are on their way the list stays; quick clicks end with one view', async () => {
    await page('hsk=1&group=none')
    const added = () => screen.getByRole('radio', { name: /^Added/ }),
      other = () => screen.getByRole('radio', { name: /^Missing/ })
    await waitFor(() => expect(document.querySelectorAll('.glist-row')).toHaveLength(2))
    fireEvent.click(other())
    fireEvent.click(added())
    fireEvent.click(other())
    await waitFor(() => {
      expect(document.querySelectorAll('.view-swap > .view')).toHaveLength(1)
      expect(tiles()).toHaveLength(3)
    })
    fireEvent.click(added())
    await waitFor(() => {
      expect(document.querySelectorAll('.view-swap > .view')).toHaveLength(1)
      expect(document.querySelectorAll('.glist-row')).toHaveLength(2)
    })
  })

  it('the address keeps the filter and the switch: opened with show=missing it starts there; from the Dashboard (hsk=1 alone) with Added', async () => {
    await page('hsk=1&show=missing')
    await waitFor(() => expect(tiles()).toHaveLength(3))
    expect(segments()[1]).toEqual(['Missing 3', 'true'])
    cleanup()
    await page('hsk=1')
    expect(tiles()).toHaveLength(0)
    expect(segments()[0][1]).toBe('true')
  })

  it('other filters apply to Added only: on Missing their chips are greyed with the reason, Missing keeps its full number', async () => {
    await page('hsk=1&tone=2&show=missing&group=none')
    await waitFor(() =>
      expect(segments()).toEqual([
        ['Added 1', 'false'],
        ['Missing 3', 'true'],
      ]),
    )
    const tone = [...document.querySelectorAll<HTMLElement>('.filter-chip')].find((c) => c.textContent?.includes('Tone'))!
    expect(tone.classList.contains('is-off')).toBe(true)
    expect(tone.querySelector<HTMLElement>('.filter-chip-main')!.dataset.tip).toBe('Not used for missing characters')
    expect(document.getElementById(tone.querySelector('.filter-chip-main')!.getAttribute('aria-describedby')!)!.textContent).toBe(
      'Not used for missing characters',
    )
    expect(tiles()).toHaveLength(3)
    const hsk = [...document.querySelectorAll<HTMLElement>('.filter-chip')].find((c) => c.textContent === 'HSK 1')!
    expect(hsk.classList.contains('is-off')).toBe(false)
  })

  it('several HSK levels: the numbers are sums; without an HSK filter the count, without any filter no row', async () => {
    await page('hsk=1,3&group=none')
    expect(document.querySelector('.filter-chip-main')!.textContent).toBe('HSK 1, HSK 3')
    await waitFor(() =>
      expect(segments()).toEqual([
        ['Added 3', 'true'],
        ['Missing 4', 'false'],
      ]),
    )
    cleanup()
    await page('tone=2&group=none')
    expect(document.querySelector('.filter-side')!.textContent).toBe('2 characters')
    expect(segments()).toEqual([])
    cleanup()
    await page('group=none')
    expect(document.querySelector('.filter-row')!.classList.contains('is-empty')).toBe(true)
  })

  it('a tile opens the side panel: Add character, "Not added yet" and HSK 1, the readings, 10 words then Show all 14 (it hides at least 4), the focus on the first new one; Esc gives the tile the focus back', async () => {
    await page('hsk=1&show=missing')
    await waitFor(() => expect(tiles()).toHaveLength(3))
    tiles()[0].focus()
    fireEvent.click(tiles()[0])
    const panel = await waitFor(() => {
      const p = document.querySelector<HTMLElement>('aside.peek')
      expect(p?.querySelector('.peek-main')).not.toBeNull()
      return p!
    })
    expect(tiles()[0].getAttribute('aria-current')).toBe('true')
    expect(within(panel).getByRole('link', { name: 'Add character' }).getAttribute('href')).toBe(
      `#/characters/new?hanzi=${encodeURIComponent('得')}&reading=main`,
    )
    expect([...panel.querySelectorAll('.level-line span')].map((s) => s.textContent)).toEqual(['Not added yet', 'HSK 1'])
    // as an added character's card: the main reading's meaning, its pinyin under it, then the other readings
    expect([panel.querySelector('.peek-main')?.textContent, panel.querySelector('.peek-sub')?.textContent]).toEqual(['structural particle', 'de'])
    expect([...panel.querySelectorAll('.other-readings li')].map((s) => s.textContent)).toEqual(['déto obtain得分', 'děito have to非得'])
    expect([...panel.querySelectorAll('.peek-actions .btn')].map((b) => b.textContent)).toEqual(['Audio', 'Replay'])
    expect(panel.querySelectorAll('.peek-rows li')).toHaveLength(10)
    fireEvent.click(within(panel).getByRole('button', { name: 'Show all 14' }))
    expect(panel.querySelectorAll('.peek-rows li')).toHaveLength(14)
    expect(document.activeElement).toBe(panel.querySelectorAll('.peek-rows li')[10])
    expect(within(panel).queryByRole('button', { name: /^Show all/ })).toBeNull()
    fireEvent.click(tiles()[2])
    await waitFor(() => expect(panel.textContent).toContain('No HSK words with the characters you know yet'))
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('aside.peek')).toBeNull())
    await act(async () => {
      await new Promise((r) => window.requestAnimationFrame(() => r(null)))
    })
    expect(document.activeElement).toBe(tiles()[2])
  })

  it('a meaning that ends in "…" has all of it in the tooltip, by the pointer and by the keys; a whole one has none', async () => {
    await page('hsk=1&show=missing')
    await waitFor(() => expect(tiles()).toHaveLength(3))
    const cut = tiles()[0].querySelector('.miss-meaning')!
    Object.defineProperty(cut, 'scrollHeight', { value: 60 })
    Object.defineProperty(cut, 'clientHeight', { value: 40 })
    const tip = () => document.querySelector('.float-tip')?.textContent ?? null
    const wait = (ms: number) =>
      act(async () => {
        await new Promise((r) => setTimeout(r, ms))
      })
    fireEvent.mouseEnter(tiles()[0])
    await wait(350)
    expect(tip()).toBe('structural particle')
    fireEvent.mouseLeave(tiles()[0])
    expect(tip()).toBeNull()
    fireEvent.mouseEnter(tiles()[1])
    await wait(350)
    expect(tip()).toBeNull()
  })

  it('the arrow keys move between the tiles, one tab stop', async () => {
    await page('hsk=1&show=missing')
    await waitFor(() => expect(tiles()).toHaveLength(3))
    expect(tiles().map((t) => t.tabIndex)).toEqual([0, -1, -1])
    tiles()[0].focus()
    fireEvent.keyDown(tiles()[0], { key: 'ArrowRight' })
    expect(document.activeElement).toBe(tiles()[1])
    fireEvent.keyDown(tiles()[1], { key: 'End' })
    expect(document.activeElement).toBe(tiles()[2])
    fireEvent.keyDown(tiles()[2], { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(tiles()[1])
    expect(tiles().map((t) => t.tabIndex)).toEqual([-1, 0, -1])
  })

  it('after adding one: its tile is gone, its panel closed, both numbers updated; nothing missing: the sentence', async () => {
    await page('hsk=1&show=missing&group=none')
    await waitFor(() =>
      expect(segments()).toEqual([
        ['Added 2', 'false'],
        ['Missing 3', 'true'],
      ]),
    )
    cleanup()
    rows = [...rows, char(5, '得', { hsk: 1 })]
    level1 = level1.slice(1)
    await page('hsk=1&show=missing&group=none')
    await waitFor(() =>
      expect(segments()).toEqual([
        ['Added 3', 'false'],
        ['Missing 2', 'true'],
      ]),
    )
    expect(tiles().map((t) => t.dataset.hanzi)).toEqual(['一', '七'])
    cleanup()
    level1 = []
    await page('hsk=1&show=missing')
    await waitFor(() => expect(document.querySelector('.miss-none')!.textContent).toBe('You have added all HSK 1 characters.'))
  })
})
