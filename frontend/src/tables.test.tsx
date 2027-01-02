// The Library's tables and HSK: one column grid for four tabs, columns that hide with the grouping, a place's spots
// in columns of their own, HSK as a filter, a grouping and a column, the characters of a level still to add, the level line.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CharacterRow, Place } from './api'
import LevelLine from './components/LevelLine'
import { hskLabel, hskNumber } from './hsk'
import { viewFromParams, viewToQuery } from './listState'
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
const CHARS = [char(1, '大', { hsk: 1 }), char(2, '弋', { hsk: null }), char(3, '龙', { hsk: 3, level: 2 })]
const spot = (tone: number, name: string | null) => ({ tone, name, notes: null }) as unknown as Place['spots'][number]
const PLACES = [
  {
    id: 1,
    final: '-ei',
    name: 'Bakery',
    notes: null,
    level: 1,
    missing: [],
    used_by: 3,
    card_state: 'review',
    card_due_at: '2026-12-30T08:00:00',
    spots: [spot(2, 'Reading corner'), spot(1, 'Doorstep'), spot(3, null), spot(5, 'Balcony')],
  },
  {
    id: 2,
    final: '-ou',
    name: 'Harbour',
    notes: null,
    level: 2,
    missing: [],
    used_by: 0,
    card_state: null,
    spots: [1, 2, 3, 4, 5].map((t) => spot(t, `s${t}`)),
  },
] as unknown as Place[]
const OBJECTS = [
  {
    id: 1,
    glyph: '木',
    meaning: 'tree',
    notes: null,
    level: 1,
    missing: [],
    used_by: 2,
    card_state: 'review',
    card_due_at: '2026-09-30T08:00:00',
    linked: null,
  },
]
const GUESTS = [
  { id: 1, initial: 'b-', name: 'Bernard', category: 'Neighbours', category_id: 1, notes: null, level: 2, missing: [], used_by: 3, card_state: 'review' },
]

const heads = () => [...document.querySelectorAll('.glist-colhead > *')].map((h) => h.textContent)
const grid = () => (document.querySelector('.glist-colhead') as HTMLElement).style.gridTemplateColumns

beforeEach(() => {
  vi.resetModules()
  window.localStorage.clear()
  mockFetch((url) =>
    url === '/api/content/characters'
      ? CHARS
      : url === '/api/content/places'
        ? PLACES
        : url === '/api/content/guests'
          ? GUESTS
          : url === '/api/content/objects'
            ? OBJECTS
            : [],
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the tables', () => {
  it('Characters, Guests and Objects end in the same two columns, so Status starts at one place', async () => {
    const ends = []
    for (const [page, q] of [
      ['Characters', 'group=none'],
      ['Guests', 'group=none'],
      ['Objects', 'group=none'],
    ] as const) {
      const { default: Page } = await import(`./pages/${page}.tsx`)
      await show(<Page params={new URLSearchParams(q)} />)
      ends.push(grid().split(' max(').slice(-2).join(' max('))
      cleanup()
    }
    expect(new Set(ends)).toEqual(new Set(['14%, 8.75rem) max(8%, 6.5rem)']))
  })

  it.each(['Characters', 'Guests', 'Objects', 'Places', 'Words'])('%s: an address with a sort that does not exist opens in the normal order', async (page) => {
    // two of each, the later one first
    const word = (id: number, text: string) => ({
      id,
      text,
      pinyin: 'yī',
      meaning: 'one',
      level: id,
      notes: null,
      chars: [],
      locked: false,
      status: 'new',
      card: null,
    })
    const two: Record<string, unknown[]> = {
      characters: [...CHARS].reverse(),
      guests: [{ ...GUESTS[0], id: 2, initial: 'd-' }, GUESTS[0]],
      objects: [{ ...OBJECTS[0], id: 2, glyph: '冫', level: 2 }, OBJECTS[0]],
      places: [...PLACES].reverse(),
      words: [word(2, '一二'), word(1, '一')],
    }
    mockFetch((url) => two[url.replace('/api/content/', '')] ?? [])
    const { default: Page } = await import(`./pages/${page}.tsx`)
    const rows = async (q: string) => {
      await show(<Page params={new URLSearchParams(`group=none${q}`)} />)
      const keys = [...document.querySelectorAll<HTMLElement>('.glist-row')].map((r) => r.dataset.key)
      cleanup()
      return keys
    }
    const normal = await rows('')
    expect(normal).toEqual([...normal].sort())
    expect(normal.length).toBeGreaterThan(1)
    for (const sort of ['__proto__', 'constructor']) expect(await rows(`&sort=${sort}`)).toEqual(normal)
  })

  it('Level goes when the list is grouped by level, Category when it is grouped by category; "Used in" is only the number', async () => {
    const { default: GuestsPage } = await import('./pages/Guests')
    const { SettingsProvider } = await import('./settings')
    const at = async (group: string) => {
      await show(
        <SettingsProvider initial={testSettings()}>
          <GuestsPage params={new URLSearchParams(`group=${group}`)} />
        </SettingsProvider>,
      )
      const h = heads()
      const used = document.querySelector('.glist-row .cell-num:last-of-type, .glist-row')!.textContent
      cleanup()
      return { h, used }
    }
    expect((await at('none')).h).toEqual(['Initial', 'Name', 'Category', 'Level', 'Used in', 'Due', 'Status', ''])
    expect((await at('level')).h).toEqual(['Initial', 'Name', 'Category', 'Used in', 'Due', 'Status', ''])
    const byCategory = await at('category')
    expect(byCategory.h).toEqual(['Initial', 'Name', 'Level', 'Used in', 'Due', 'Status', ''])
    expect(byCategory.used).not.toContain('used')
  })
})

describe('Places', () => {
  it('has its own columns: the five spots in tone order, no Level or Used in; no Spots option in Display; the due date with its year', async () => {
    const { default: PlacesPage } = await import('./pages/Places')
    await show(<PlacesPage params={new URLSearchParams('group=none')} />)
    expect(heads()).toEqual(['Final', 'Name', 'Spot 1', 'Spot 2', 'Spot 3', 'Spot 4', 'Spot 5', 'Due', 'Status', ''])
    // a sixth of the rest; in a narrow list what is over beside the name's least width and the clock, so nothing is cut off
    const rest = '100% - 3.5rem - var(--col-due) - var(--col-status)'
    const spot = `max(3.5rem, min(calc((${rest} - 8 * var(--space-3)) / 6), calc((${rest} - 7rem - 1.5rem - 9 * var(--space-3)) / 5)))`
    expect(grid()).toBe(`3.5rem minmax(7rem, 1fr) ${Array(5).fill(spot).join(' ')} var(--col-due) var(--col-status) 1.5rem`)
    expect([...document.querySelector('.glist-row')!.querySelectorAll('.cell-spot')].map((x) => x.textContent)).toEqual([
      'Doorstep',
      'Reading corner',
      '—',
      '—',
      'Balcony',
    ])
    expect(document.querySelector('.glist-row .cell-due')!.textContent).toBe('30 December 2026')
    fireEvent.click(screen.getByRole('button', { name: /Display/ }))
    expect(screen.queryByRole('checkbox', { name: 'Spots' })).toBeNull()
  })
  it('a search finds a place by the name of a spot', async () => {
    const { default: PlacesPage } = await import('./pages/Places')
    await show(<PlacesPage params={new URLSearchParams('group=none&q=doorst')} />)
    expect([...document.querySelectorAll('.glist-row .cell-key')].map((x) => x.textContent)).toEqual(['-ei'])
  })
})

describe('HSK', () => {
  it('always "HSK n", the band as "HSK 7–9", outside the lists "Not in HSK"', () => {
    expect([1, 6, 7, null].map(hskLabel)).toEqual(['HSK 1', 'HSK 6', 'HSK 7–9', 'Not in HSK'])
    render(
      <>
        <LevelLine level={5} hsk={1} />
        <LevelLine level={5} hsk={null} />
        <LevelLine level={5} />
      </>,
    )
    expect([...document.querySelectorAll('.level-line')].map((l) => [...l.children].map((c) => c.textContent))).toEqual([
      ['Level 5', 'HSK 1'],
      ['Level 5', 'Not in HSK'],
      ['Level 5'],
    ])
  })
  it('a grouping, those outside the lists last; the column goes in that grouping', async () => {
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams('group=hsk')} />)
    expect([...document.querySelectorAll('.glist-head .glist-title, .glist-head')].map((h) => h.textContent).join()).toMatch(/HSK 1.*HSK 3.*Not in HSK/)
    expect(heads()).not.toContain('HSK')
  })
  it('a column by default, between Pinyin and Guest & Place: only the number, "–" with a tooltip outside the lists; hidden in Display it stays hidden', async () => {
    expect([1, 7, null].map(hskNumber)).toEqual(['1', '7–9', '–'])
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams('group=none&sort=hsk')} />)
    expect(heads()).toEqual(['', 'Keyword', 'Pinyin', 'HSK', 'Guest & Place', 'Objects', 'Status', ''])
    expect(grid()).toBe('max(8%, 5.75rem) minmax(0, 1fr) max(10%, 5.5rem) max(8%, 3.5rem) 21% 13% max(14%, 8.75rem) max(8%, 6.5rem)')
    const cells = [...document.querySelectorAll('.glist-row')].map((r) => r.children[3])
    expect(cells.map((c) => [c.textContent, c.getAttribute('data-tip')])).toEqual([
      ['1', null],
      ['3', null],
      ['–', 'Not in HSK'],
    ])
    fireEvent.click(screen.getByRole('button', { name: /Display/ }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'HSK' }))
    await waitFor(() => expect(heads()).not.toContain('HSK'))
    expect(decodeURIComponent(window.location.hash)).toContain('-hsk')
  })
  it('an address saved before the column was a default shows it too; one that hides it does not', () => {
    const d = { group: 'level', sort: 'level', added: ['hsk'] }
    const cols = (c: string) => viewFromParams(new URLSearchParams({ cols: c }), [], d)
    expect(cols('keyword,status').cols).toEqual(['keyword', 'status', 'hsk'])
    expect(cols('keyword,status,-hsk').cols).toEqual(['keyword', 'status'])
    expect(decodeURIComponent(viewToQuery(cols('keyword,-hsk'), d))).toBe('cols=keyword,-hsk')
    expect(viewFromParams(new URLSearchParams(), [], d).cols).toBeNull()
  })
})
