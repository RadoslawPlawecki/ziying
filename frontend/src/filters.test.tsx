/* Every filter of every list keeps the right rows: one value of each field, from the address, against three rows made for it.
   The Filter popover itself, its chips and the keyboard: listsAndSearch.test.tsx, and one list in the browser (the walkthrough). */
import { act, cleanup, render } from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '#/')
})

const character = (id: number, hanzi: string, more: object) => ({
  id,
  hanzi,
  keyword: `word ${id}`,
  pinyin: 'yī',
  tone: 1,
  level: 1,
  lesson_order: null,
  hsk: 1,
  guest_id: 1,
  place_id: 1,
  guest_initial: 'l-',
  place_final: '-a',
  object_ids: '1',
  status: 'new',
  missing: [],
  misses: 0,
  audio_count: 1,
  has_gif: 0,
  ...more,
})
const word = (id: number, text: string, more: object) => ({
  id,
  text,
  pinyin: 'yī',
  meaning: `word ${id}`,
  level: 1,
  lesson_order: null,
  status: 'new',
  chars: [{ hanzi: text, id: 1, missing: false }],
  card: null,
  ...more,
})
const item = (id: number, more: object) => ({
  id,
  notes: null,
  level: 1,
  level_effective: 1,
  missing: [],
  used_by: 2,
  status: 'new',
  card_state: 'new',
  ...more,
})
const spots = (names: (string | null)[]) => names.map((name, i) => ({ id: i + 1, tone: i + 1, name, notes: null, character_count: 1 }))

const LISTS: {
  page: () => Promise<{ default: ComponentType<{ params: URLSearchParams }> }>
  url: string
  cell: string
  rows: object[]
  keeps: Record<string, string[]>
}[] = [
  {
    page: () => import('./pages/Characters'),
    url: 'characters',
    cell: '.cell-hanzi',
    rows: [
      character(1, '一', {}),
      character(2, '二', { tone: 4, level: 2, hsk: 3, guest_id: 2, place_id: 2, object_ids: '2,3', status: 'mastered', misses: 1, audio_count: 0, has_gif: 1 }),
      character(3, '三', { tone: null, level: 5, hsk: null, guest_id: null, place_id: null, object_ids: null, status: 'attention', misses: 4 }),
    ],
    keeps: {
      'level=2': ['二'],
      'hsk=1,3': ['一', '二'],
      'hsk=none': ['三'],
      'tone=4': ['二'],
      'guest_id=2': ['二'],
      'place_id=1': ['一'],
      'object_id=3': ['二'],
      'status=mastered': ['二'],
      'misses=2': ['三'],
      'misses=1': ['二', '三'],
      'media=audio': ['一', '三'],
      'media=no-audio': ['二'],
      'media=gif': ['二'],
      'media=no-gif': ['一', '三'],
      'tone=1&level=2': [],
    },
  },
  {
    page: () => import('./pages/Words'),
    url: 'words',
    cell: '.cell-hanzi',
    rows: [
      word(1, '一', {}),
      word(2, '二', { level: 2, status: 'locked' }),
      word(3, '三', { level: 5, status: 'review', chars: [{ hanzi: '三', missing: true }] }),
    ],
    keeps: { 'level=5': ['三'], 'status=locked': ['二'], 'missing=yes': ['三'], 'missing=no': ['一', '二'] },
  },
  {
    page: () => import('./pages/Guests'),
    url: 'guests',
    cell: '.cell-initial, .cell-hanzi, .cell-key',
    rows: [
      item(1, { initial: 'l-', name: 'Linda', category: 'Work', category_id: 2 }),
      item(2, { initial: 'h-', name: 'Henry', category: 'Neighbours', category_id: 1, level_effective: 2, status: 'learning', used_by: 0 }),
      item(3, { initial: 'x-', name: null, category: null, category_id: null, level_effective: null, status: 'attention' }),
    ],
    keeps: { 'level=2': ['h-'], 'category=2': ['l-'], 'category=none': ['x-'], 'status=learning': ['h-'], 'used=used': ['l-', 'x-'], 'used=unused': ['h-'] },
  },
  {
    page: () => import('./pages/Places'),
    url: 'places',
    cell: '.cell-initial, .cell-hanzi, .cell-key',
    rows: [
      item(1, { final: '-a', name: 'Harbour', spots: spots(['One', 'Two', 'Three', 'Four', 'Five']) }),
      item(2, { final: '-ei', name: 'Market', level_effective: 2, status: 'review', used_by: 0, spots: spots(['One', null, 'Three', 'Four', 'Five']) }),
    ],
    keeps: { 'level=1': ['-a'], 'status=review': ['-ei'], 'used=used': ['-a'], 'used=unused': ['-ei'], 'spots=all-named': ['-a'], 'spots=unnamed': ['-ei'] },
  },
  {
    page: () => import('./pages/Objects'),
    url: 'objects',
    cell: '.cell-hanzi',
    rows: [
      item(1, { glyph: '冫', meaning: 'Ice', stroke_gif_path: 'gif/a.gif', character: null }),
      item(2, { glyph: '日', meaning: 'Sun', level_effective: 2, status: 'suspended', used_by: 0, stroke_gif_path: null, character: { id: 1, hanzi: '日' } }),
    ],
    keeps: {
      'level=2': ['日'],
      'status=suspended': ['日'],
      'used=used': ['冫'],
      'used=unused': ['日'],
      'gif=yes': ['冫'],
      'linked=yes': ['日'],
      'linked=no': ['冫'],
    },
  },
]

describe.each(LISTS)('the filters of $url', ({ page, url, cell, rows, keeps }) => {
  it.each(Object.entries(keeps))('%s', async (query, want) => {
    mockFetch((u) =>
      u.startsWith(`/api/content/${url}`) ? rows : u.startsWith('/api/content/') ? [] : u.startsWith('/api/hsk/missing') ? { levels: [1, 3], missing: [] } : {},
    )
    const { default: Page } = await page()
    window.history.replaceState(null, '', `#/library/${url}?group=none&${query}`)
    render(
      <SettingsProvider initial={testSettings()}>
        <Page params={new URLSearchParams(`group=none&${query}`)} />
      </SettingsProvider>,
    )
    await act(async () => {
      await tick()
    })
    const shown = [...document.querySelectorAll('.glist-row')].map((r) => r.querySelector(cell)?.textContent)
    expect(shown.sort()).toEqual([...want].sort())
    expect(document.querySelectorAll('.filter-chip')).toHaveLength(query.split('&').length)
  })

  it('every field has a value checked here', async () => {
    const src = (await import(`./pages/${url[0].toUpperCase()}${url.slice(1)}.tsx?raw`)).default.replace(/\s+/g, ' ') as string
    const fields = [...src.matchAll(/\{ key: '(\w+)', label: [^{}]*?, values: /g)].map((m) => m[1])
    expect(fields.length).toBeGreaterThan(1)
    const checked = Object.keys(keeps).join('&')
    expect(['level', ...fields].filter((k) => !checked.includes(`${k}=`))).toEqual([])
  })
})
