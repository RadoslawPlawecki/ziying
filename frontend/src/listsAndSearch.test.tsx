// Routes and titles, the address-kept list view, the toolbar, the grouped list (keys,
// folding, virtualisation), global search, shortcuts, the sidebar's source link, Levels and the brush ring.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CharacterRow, LevelRow } from './api'
import { installShortcuts } from './keyboard'
import { compare, matches, viewFromParams, viewToQuery } from './listState'
import { activeItem, documentTitle, redirectOf } from './nav'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

const t = (k: string) => ({ words: 'Words', guests: 'Guests', places: 'Places', objects: 'Objects' } as Record<string, string>)[k] ?? k

function char(id: number, hanzi: string, over: Partial<CharacterRow> = {}): CharacterRow {
  return {
    id,
    hanzi,
    keyword: `kw${id}`,
    pinyin: `pin${id}`,
    tone: 1,
    level: 1,
    lesson_order: id,
    missing: [],
    guest: null,
    place: null,
    spot: null,
    audio_count: 0,
    has_gif: 0,
    objects: null,
    object_ids: null,
    guest_id: null,
    place_id: null,
    guest_name: null,
    place_name: null,
    status: 'new',
    ...over,
  }
}

async function show(node: React.ReactNode) {
  render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
  await act(async () => {
    await tick()
  })
}

beforeEach(() => {
  window.localStorage.clear()
  window.history.replaceState(null, '', '#/')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('routes and titles', () => {
  it('old Cards addresses move to the library, with their query', () => {
    expect(redirectOf('/cards')).toBe('/library/characters')
    expect(redirectOf('/guests')).toBe('/library/guests')
    expect(redirectOf('/characters')).toBe('/library/characters')
    expect(redirectOf('/characters/3')).toBeNull() // editors keep their address
    expect(redirectOf('/library/words')).toBeNull()
  })
  it('editors belong to their library item; titles name the page', () => {
    expect(activeItem('/characters/5')).toBe('characters')
    expect(activeItem('/library/places')).toBe('places')
    expect(activeItem('/summary/3')).toBe('dashboard')
    expect(documentTitle('/', t)).toBe('Zìyǐng 字影')
    expect(documentTitle('/library/characters', t)).toBe('Characters – Zìyǐng')
    expect(documentTitle('/levels', t)).toBe('Levels – Zìyǐng')
  })
})

describe('the list view in the address', () => {
  const d = { group: 'level', sort: 'level' }
  it('round-trips, leaving defaults out', () => {
    const v = viewFromParams(new URLSearchParams('level=3&tone=2&sort=pinyin&dir=desc&cols=keyword,status&q=ma'), ['level', 'tone'], d)
    expect(v).toEqual({ q: 'ma', filters: { level: '3', tone: '2' }, group: 'level', sort: 'pinyin', dir: 'desc', cols: ['keyword', 'status'] })
    expect(viewToQuery(v, d)).toBe('q=ma&level=3&tone=2&sort=pinyin&dir=desc&cols=keyword%2Cstatus')
    expect(viewToQuery({ ...v, q: '', filters: {}, sort: 'level', dir: 'asc', cols: null }, d)).toBe('')
  })
  it('search ignores tone marks and tone digits; sorting keeps empty values last', () => {
    expect(matches('ma3', ['mǎ'])).toBe(true)
    expect(matches('ren xyz', ['rénkǒu population'])).toBe(false)
    expect(matches('ren pop', ['rénkǒu', 'population'])).toBe(true)
    expect([3, null, 1].sort((a, b) => compare(a, b, 'desc'))).toEqual([3, 1, null])
  })
})

describe('the characters list', () => {
  const rows = [char(1, '一', { tone: 1 }), char(2, '二', { tone: 4 }), char(3, '三', { tone: 1, level: 2, status: 'mastered' })]
  const fetchRows = () => mockFetch((url) => (url === '/api/content/characters' ? rows : url.startsWith('/api/content/') ? [] : {}))

  it('filters from the address become chips; the count says how many are shown (only while filtering)', async () => {
    fetchRows()
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams('level=1&tone=4')} />)
    const chips = [...document.querySelectorAll('.filter-chip-main')].map((c) => c.textContent)
    expect(chips).toEqual(['Level 1', 'Tone 4'])
    expect(document.querySelector('.toolbar-count')?.textContent).toBe('1 character')
    expect([...document.querySelectorAll('.glist-row .cell-hanzi')].map((e) => e.textContent)).toEqual(['二'])
    window.history.replaceState(null, '', '#/library/characters?level=1&tone=4')
    fireEvent.click(screen.getByRole('button', { name: 'Remove the Tone filter' }))
    expect(window.location.hash).toBe('#/library/characters?level=1')
    expect(document.querySelector('.toolbar-count')?.textContent).toBe('2 characters')
    // Backspace in the empty search removes the last chip; with no filter and no search there is no count
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search characters' }), { key: 'Backspace' })
    expect(document.querySelectorAll('.filter-chip')).toHaveLength(0)
    expect(document.querySelector('.toolbar-count')).toBeNull()
    expect(document.querySelector('.filter-row')!.classList.contains('is-empty')).toBe(true) // no row without a filter
    expect(document.querySelector('.filter-side')!.getAttribute('aria-live')).toBe('polite')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search characters' }), { target: { value: '三' } })
    expect(document.querySelector('.toolbar-count')?.textContent).toBe('1 character')
  })

  it('the Filter popover works from the keyboard: field, then value, then a chip', async () => {
    fetchRows()
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    const field = screen.getByRole('combobox', { name: 'Filter field' })
    expect(document.activeElement).toBe(field)
    fireEvent.change(field, { target: { value: 'ton' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    const value = screen.getByRole('combobox', { name: 'Tone' })
    fireEvent.keyDown(value, { key: 'ArrowDown' }) // 1 → 2
    fireEvent.keyDown(value, { key: 'ArrowDown' }) // → 3
    fireEvent.keyDown(value, { key: 'ArrowDown' }) // → 4
    fireEvent.keyDown(value, { key: 'Enter' })
    expect([...document.querySelectorAll('.filter-chip-main')].map((c) => c.textContent)).toEqual(['Tone 4'])
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Filter/ })).toBeNull()) // after its way out
  })

  it('no match: one line and Clear filters', async () => {
    fetchRows()
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams('q=nothing-like-this')} />)
    expect(screen.getByText('No characters match these filters.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(document.querySelectorAll('.glist-row')).toHaveLength(3)
  })

  it('groups fold and unfold, remembered per page; J and K move through headers and rows', async () => {
    fetchRows()
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams()} />)
    const heads = () => [...document.querySelectorAll('.glist-toggle')] as HTMLButtonElement[]
    expect(heads().map((h) => h.querySelector('.glist-label')?.textContent)).toEqual(['Level 1', 'Level 2'])
    fireEvent.click(heads()[0])
    expect(heads()[0].getAttribute('aria-expanded')).toBe('false')
    // the rows slide shut (180 ms), then they are gone
    await waitFor(() => expect(document.querySelectorAll('.glist-row')).toHaveLength(1))
    expect(JSON.parse(window.localStorage.getItem('ziying-fold-characters-level')!)).toEqual(['1'])
    ;(document.activeElement as HTMLElement | null)?.blur()
    fireEvent.keyDown(window, { key: 'j' })
    expect(document.activeElement).toBe(heads()[0])
    fireEvent.keyDown(window, { key: 'j' })
    expect(document.activeElement).toBe(heads()[1])
    fireEvent.keyDown(window, { key: 'j' })
    expect((document.activeElement as HTMLElement).dataset.key).toBe('r:3')
    fireEvent.keyDown(window, { key: 'k' })
    expect(document.activeElement).toBe(heads()[1])
  })

  it('over 300 rows only part of the list is rendered', async () => {
    vi.stubGlobal('scrollTo', vi.fn()) // jsdom has no scrolling
    const many = Array.from({ length: 400 }, (_, i) => char(i + 1, '字', { level: 1 }))
    mockFetch((url) => (url === '/api/content/characters' ? many : url.startsWith('/api/content/') ? [] : {}))
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams()} />)
    expect(document.querySelector('.glist.virtual')).not.toBeNull()
    expect(document.querySelectorAll('.glist-row').length).toBeLessThan(400)
  }, 20_000) // 400 rows in jsdom take about 5 s on a busy machine
})

describe('guests and objects', () => {
  it('a row opens the edit dialog; Save sends only what changed', async () => {
    const guest = {
      id: 4,
      initial: 'b-',
      name: 'Bernard',
      category: 'Neighbours',
      category_id: 1,
      notes: null,
      level: 1,
      level_effective: 1,
      missing: [],
      used_by: 2,
      card_state: 'review',
      card_suspended: 0,
    }
    const calls = mockFetch((url) => (url === '/api/content/guests' ? [guest] : {}))
    const { default: GuestsPage } = await import('./pages/Guests')
    await show(<GuestsPage params={new URLSearchParams()} />)
    const row = document.querySelector('.glist-row') as HTMLElement
    fireEvent.keyDown(row, { key: 'Enter' })
    const dialog = screen.getByRole('dialog', { name: 'Edit guest b-' })
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Billie' } })
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    })
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ url: '/api/content/guests/4', body: { name: 'Billie' } })
    expect(within(document.body).queryByRole('dialog')).toBeNull()
  })
})

describe('global search', () => {
  it('shows results grouped by kind; Enter opens the selected one', async () => {
    mockFetch((url) =>
      url.startsWith('/api/search')
        ? {
            q: 'ma',
            groups: [
              {
                kind: 'character',
                total: 7,
                items: [
                  { id: 5, key: '马', name: 'Horse', pinyin: 'mǎ', level: 2 },
                  { id: 6, key: '妈', name: 'Mum', pinyin: 'mā', level: 3 },
                ],
              },
              { kind: 'guest', total: 1, items: [{ id: 2, key: 'm-', name: 'Mo', pinyin: null, level: 1 }] },
            ],
          }
        : {},
    )
    const { default: CommandSearch } = await import('./components/CommandSearch')
    const onClose = vi.fn()
    await show(<CommandSearch onClose={onClose} />)
    const box = screen.getByRole('combobox', { name: 'Search' })
    expect(screen.getByText('Go to')).toBeTruthy() // the pages, before anything is typed
    fireEvent.change(box, { target: { value: 'ma' } })
    await act(async () => {
      await tick(200)
    })
    expect(screen.getByRole('group', { name: 'Characters' }).textContent).toContain('2 of 7')
    expect(screen.getAllByRole('option').map((o) => o.querySelector('.command-main')?.textContent)).toEqual(['马', '妈', 'm-'])
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(window.location.hash).toBe('#/library/guests?open=2')
    expect(onClose).toHaveBeenCalled()
  })

  it('is a dialog like the others: focus inside, Tab stays, Esc closes, the focus goes back', async () => {
    mockFetch(() => ({}))
    const { default: CommandSearch } = await import('./components/CommandSearch')
    const { Presence } = await import('./components/Presence')
    function Host() {
      const [on, setOn] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOn(true)}>
            Open search
          </button>
          <Presence>{on && <CommandSearch onClose={() => setOn(false)} />}</Presence>
        </>
      )
    }
    await show(<Host />)
    const opener = screen.getByRole('button', { name: 'Open search' })
    opener.focus()
    fireEvent.click(opener)
    const box = screen.getByRole('combobox', { name: 'Search' })
    expect(document.activeElement).toBe(box)
    const panel = screen.getByRole('dialog', { name: 'Search' })
    expect([panel.className, panel.parentElement!.className]).toEqual(['command pop-anim', 'modal-backdrop search-backdrop backdrop-anim'])
    for (const shiftKey of [false, true]) {
      expect(fireEvent.keyDown(box, { key: 'Tab', shiftKey })).toBe(false) // handled: it does not leave the dialog
      expect(document.activeElement).toBe(box)
    }
    fireEvent.keyDown(box, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(opener)) // an effect's cleanup: a moment after the dialog has gone
  })

  it('only the shared frame makes a modal dialog', () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        const p = join(dir, n)
        return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(n) && !/\.test\./.test(n) ? [p] : []
      })
    const own = files(join(process.cwd(), 'src')).filter((f) => /aria-modal=/.test(readFileSync(f, 'utf8')))
    expect(own.map((f) => basename(f))).toEqual(['DialogFrame.tsx'])
  })
})

describe('shortcuts', () => {
  it('G then a letter goes to a page; nothing happens while typing or during a review', () => {
    const go = vi.fn(() => true)
    const toggle = vi.fn()
    const open = vi.fn()
    let reviewing = false
    const off = installShortcuts({ go, toggleSidebar: toggle, openSearch: open, disabled: () => reviewing })
    fireEvent.keyDown(window, { key: 'g' })
    fireEvent.keyDown(window, { key: 'c' })
    expect(go).toHaveBeenCalledWith('c')
    fireEvent.keyDown(window, { key: '[' })
    expect(toggle).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(window, { key: '/' })
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(open).toHaveBeenCalledTimes(2)
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: 'g' })
    fireEvent.keyDown(input, { key: 'w' })
    fireEvent.keyDown(input, { key: '[' })
    expect(go).toHaveBeenCalledTimes(1)
    expect(toggle).toHaveBeenCalledTimes(1)
    reviewing = true
    fireEvent.keyDown(window, { key: '[' })
    expect(toggle).toHaveBeenCalledTimes(1)
    input.remove()
    off()
  })
})

describe('the source code link (More; also on What’s new)', () => {
  async function moreWith(url: string | null) {
    const { resetAboutCache } = await import('./components/Sidebar')
    const { default: MorePage } = await import('./pages/More')
    resetAboutCache()
    mockFetch((u) => (u === '/api/about' ? { version: '0.6.0', repository_url: url } : {}))
    await show(<MorePage counts={null} />)
  }
  it('opens the repository in a new tab', async () => {
    await moreWith('https://github.com/example/ziying')
    const a = screen.getByRole('link', { name: 'Source code on GitHub (opens in a new tab)' })
    expect(a.getAttribute('href')).toBe('https://github.com/example/ziying')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })
  it('is not shown without a repository URL', async () => {
    await moreWith(null)
    expect(screen.queryByRole('link', { name: 'Source code on GitHub (opens in a new tab)' })).toBeNull()
  })
})

describe('levels', () => {
  const kinds = {
    cards_total: 4,
    states: { new: 1, learning: 1, young: 1, mature: 1, suspended: 0, paused: 0 },
    due_today: 1,
    due_now: 1,
    available: 2,
    progress: { new: 1, learning: 1, review: 1, mastered: 1 },
  }
  const level = (n: number, chars: number, mastered: number, due: number): LevelRow => ({
    number: n,
    title: null,
    notes: null,
    characters: chars,
    mastered,
    words: 0,
    cards_total: chars * 2,
    cards: {},
    states: { new: 0, learning: 0, young: 0, mature: 0, suspended: 0, paused: 0 },
    due_today: due,
    due_now: due,
    available: due,
    available_up_to: due,
    by_kind: { scene_read: kinds, guest: { ...kinds, progress: { new: 0, learning: 0, review: 0, mastered: 2 } } },
  })
  it('no level is marked as the current one; levels with nothing due are folded; Review N or Up to date', async () => {
    mockFetch((url) =>
      url === '/api/levels'
        ? [level(1, 2, 2, 0), { ...level(2, 2, 1, 0), due_today: 3 }, level(3, 2, 0, 3)]
        : url === '/api/content/characters'
          ? [char(1, '一'), char(2, '二'), char(3, '三', { level: 2 }), char(4, '四', { level: 2 }), char(5, '五', { level: 3 }), char(6, '六', { level: 3 })]
          : url === '/api/content/words'
            ? [{ id: 9, text: '五六', pinyin: 'wǔ liù', meaning: 'five six', level: 3, lesson_order: null, status: 'locked' }]
            : url === '/api/content/guests'
              ? [
                  {
                    id: 1,
                    initial: 'x-',
                    name: 'Guest X',
                    category: 'Neighbours',
                    category_id: 1,
                    notes: null,
                    level: null,
                    level_effective: 3,
                    missing: [],
                    card_state: 'review',
                  },
                ]
              : url === '/api/content/places'
                ? [{ id: 2, final: '-a', name: 'Place A', notes: null, level: null, level_effective: 3, missing: [], spots: [] }]
                : url === '/api/content/objects'
                  ? [
                      { id: 3, glyph: '口', meaning: 'Mouth', notes: null, level: null, level_effective: 3, missing: [], stroke_gif_path: null },
                      { id: 4, glyph: '冫', meaning: 'Ice', notes: null, level: null, level_effective: null, missing: [], stroke_gif_path: null },
                    ]
                  : {},
    )
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { default: LevelsPage } = await import('./pages/Levels')
    await show(<LevelsPage />)
    expect(scroll).not.toHaveBeenCalled() // it opens at the top
    const heads = [...document.querySelectorAll('.glist-head')] as HTMLElement[]
    const open = heads.map((h) => h.querySelector('.glist-toggle')!.getAttribute('aria-expanded'))
    expect(open).toEqual(['false', 'false', 'true']) // only level 3 has due cards
    expect(document.body.textContent).not.toContain('current')
    expect(within(heads[0]).getByText('Up to date')).toBeTruthy()
    // level 2's reviews are due later today: a session started now would show none of them, so no Review button
    expect(within(heads[1]).getByText('Up to date')).toBeTruthy()
    expect(within(heads[1]).queryByRole('button', { name: /^Review/ })).toBeNull()
    expect(document.body.textContent).toContain('3 levels, 3 cards due.')
    expect(within(heads[2]).getByRole('button', { name: 'Review 3' })).toBeTruthy()
    // no summary row of card kinds; an open level lists, in learning order, its guests, places, objects, characters
    // and words (a part with no level yet is in none)
    expect(document.querySelector('.kind-chip')).toBeNull()
    const group = heads[2].closest('.glist-group') ?? document
    const rows = [...group.querySelectorAll('.glist-row')]
    expect(rows.map((r) => r.getAttribute('data-key')!.replace(/^r:/, ''))).toEqual(['g1', 'p2', 'o3', 'c5', 'c6', 'w9'])
    expect(rows[0].textContent).toContain('Guest X')
    expect(rows.slice(0, 3).map((r) => r.getAttribute('href'))).toEqual(['#/levels?open=guest-1', '#/places/2', '#/levels?open=object-3'])
    // the Review button does not fold the group; R on the focused header starts the review
    fireEvent.click(within(heads[2]).getByRole('button', { name: 'Review 3' }))
    expect(heads[2].querySelector('.glist-toggle')!.getAttribute('aria-expanded')).toBe('true')
    expect(window.location.hash).toBe('#/review?mode=due&level=3')
    window.location.hash = '#/levels'
    fireEvent.keyDown(heads[2].querySelector('.glist-toggle')!, { key: 'r' })
    expect(window.location.hash).toBe('#/review?mode=due&level=3')
  })
})

describe('the progress ring', () => {
  it('is a plain round-capped circle stroke, at its value at once when reduced motion is asked for', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    const { default: ProgressRing } = await import('./components/ProgressRing')
    render(<ProgressRing done={3} total={6} />)
    const value = document.querySelector('.ring-value')!
    const circ = 2 * Math.PI * 42
    expect(Number(value.getAttribute('stroke-dashoffset'))).toBeCloseTo(circ / 2, 3)
    expect(document.querySelector('.ring-track')).toBeTruthy()
    expect(document.querySelector('path')).toBeNull() // no brush outline any more
    expect(screen.getByRole('img', { name: '3 of 6 done today' })).toBeTruthy()
  })
})
