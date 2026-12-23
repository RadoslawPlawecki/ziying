// v0.6.1: the 字 logo, the plain ring, the sidebar's tints and footer toggle, the API cache and route data,
// the forecast (tooltips, summary line, label steps, weeks), tiles without icons, Levels not scrolled, aligned
// columns, the row audio button with P, the peek panel (J/K, Esc, E) and the Tab hint on single-field cards.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, clearApiCache, peek, type CharacterRow, type ForecastDay, type LevelRow } from './api'
import { routeData } from './nav'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'
import { faviconSvg, THEMES } from './theme/themes'

function char(id: number, hanzi: string, over: Partial<CharacterRow> = {}): CharacterRow {
  return {
    id, hanzi, keyword: `kw${id}`, pinyin: `pin${id}`, tone: 1, level: 1, lesson_order: id, missing: [], guest: null, place: null, spot: null,
    audio_count: 0, has_gif: 0, objects: null, object_ids: null, guest_id: null, place_id: null, guest_name: null, place_name: null, status: 'new', ...over,
  }
}

async function show(node: React.ReactNode) {
  render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
  await act(async () => { await tick() })
}

const played: string[] = []
beforeEach(() => {
  window.localStorage.clear()
  window.history.replaceState(null, '', '#/')
  played.length = 0
  window.HTMLMediaElement.prototype.play = vi.fn(function (this: HTMLMediaElement) { played.push(this.src); return Promise.resolve() })
  window.HTMLMediaElement.prototype.pause = vi.fn()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('the logo', () => {
  it('the favicon is the v0.5.0 one: an accent square with 字 in the on-accent colour', () => {
    const p = THEMES[0].light
    const svg = faviconSvg(p)
    expect(svg).toContain('>字</text>')
    expect(svg).toContain(`rx='12' fill='${p.accent}'`)
    expect(svg).toContain(`fill='${p['on-accent']}'`)
  })
})

describe('the sidebar', () => {
  it('expanded: 字影 and Zìyǐng, a link and not a button, with « at the right; no seal anywhere', async () => {
    mockFetch(() => ({ version: '0.6.1', repository_url: 'https://github.com/example/ziying' }))
    const { default: Sidebar } = await import('./components/Sidebar')
    await show(<Sidebar path="/" collapsed={false} onToggle={() => {}} counts={null} onSearch={() => {}} />)
    const brand = document.querySelector('.sidebar-head .brand')!
    expect(brand.tagName).toBe('A')
    expect(brand.querySelector('.brand-mark')!.textContent).toBe('字影')
    expect(brand.querySelector('.brand-name')!.textContent).toBe('Zìyǐng')
    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' })
    expect(toggle.getAttribute('title')).toBe('Collapse sidebar  [')
    expect(document.querySelector('.seal, svg rect[rx="4"]')).toBeNull()
    // the footer: four rows of one kind, Import and backup, Settings, the mode and Source code (a new tab)
    const foot = [...document.querySelectorAll('.sidebar-foot > *')]
    expect(foot.map((e) => e.textContent)).toEqual(['Import and backup', 'Settings', 'Dark', 'Source code'])
    expect(foot.every((e) => e.classList.contains('nav-item'))).toBe(true)
    expect(document.querySelector('.foot-row')).toBeNull()
    const gh = screen.getByRole('link', { name: 'Source code on GitHub (opens in a new tab)' })
    expect(gh.getAttribute('target')).toBe('_blank')
    expect(gh.querySelectorAll('svg')).toHaveLength(1) // the GitHub icon only, no external-link mark
  })

  it('collapsed: the logo is the expand button (字, » on hover), one control that keeps the focus; Library stays', async () => {
    mockFetch(() => ({ version: '0.6.1', repository_url: null }))
    const { default: Sidebar } = await import('./components/Sidebar')
    let collapsed = true
    const onToggle = vi.fn(() => { collapsed = !collapsed })
    const view = () => <SettingsProvider initial={testSettings()}><Sidebar path="/" collapsed={collapsed} onToggle={onToggle} counts={null} onSearch={() => {}} /></SettingsProvider>
    const { rerender } = render(view())
    await act(async () => { await tick() })
    const button = screen.getByRole('button', { name: 'Expand sidebar' })
    expect(button.getAttribute('title')).toBe('Expand sidebar  [')
    expect(button.querySelector('.tog-mark')!.textContent).toBe('字')
    expect(button.querySelector('.tog-chev svg')).not.toBeNull()
    // the expanded logo is hidden and out of the tab order
    const brand = document.querySelector('.sidebar-head .brand')!
    expect(brand.getAttribute('aria-hidden')).toBe('true')
    expect(brand.getAttribute('tabindex')).toBe('-1')
    act(() => button.focus())
    fireEvent.click(button)
    expect(onToggle).toHaveBeenCalled()
    rerender(view())
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBe(button)
    expect(document.activeElement).toBe(button)
    expect(document.querySelector('.side-section-head .nav-text')?.textContent).toBe('Library')
  })

  it('hovering a link for 100 ms loads its page data ahead', async () => {
    vi.useFakeTimers()
    try {
      const calls = mockFetch((url) => (url === '/api/about' ? { repository_url: null } : []))
      const { default: Sidebar } = await import('./components/Sidebar')
      render(<SettingsProvider initial={testSettings()}><Sidebar path="/" collapsed={false} onToggle={() => {}} counts={null} onSearch={() => {}} /></SettingsProvider>)
      const link = document.querySelector('a[href="#/library/guests"]')!
      fireEvent.mouseEnter(link)
      await act(async () => { vi.advanceTimersByTime(50) })
      expect(calls.some((c) => c.url === '/api/content/guests')).toBe(false)
      await act(async () => { vi.advanceTimersByTime(60) })
      expect(calls.some((c) => c.url === '/api/content/guests')).toBe(true)
    } finally { vi.useRealTimers() }
  })
})

describe('popovers', () => {
  const VIEW = { q: '', filters: {}, group: 'level', sort: 'order', dir: 'asc' as const, cols: null }
  async function toolbar(setView = vi.fn()) {
    const { default: ListToolbar } = await import('./components/ListToolbar')
    render(<ListToolbar view={VIEW} setView={setView} fields={[{ key: 'level', label: 'Level', values: [['1', 'Level 1']] }]}
                        groups={[{ id: 'level', label: 'Level' }, { id: 'none', label: 'None' }]} sorts={[{ id: 'order', label: 'Order' }, { id: 'hanzi', label: 'Hanzi' }]}
                        columns={[{ id: 'scene', label: 'Scene' }]} defaultCols={['scene']} shown={3} total={3} noun="row" nouns="rows"
                        placeholder="Search" onFold={() => {}} />)
    return setView
  }

  it('Display: labels and controls in a grid; the sort direction an icon button; Fold all and Unfold all below a line', async () => {
    const setView = await toolbar()
    fireEvent.click(screen.getByRole('button', { name: 'Display' }))
    const pop = screen.getByRole('dialog', { name: 'Display' })
    expect(pop.className).toContain('pop-anim')
    const grid = pop.querySelector('.pop-grid')!
    expect([...grid.querySelectorAll('.pop-label')].map((l) => l.textContent)).toEqual(['Group by', 'Sort', 'Columns'])
    expect(screen.getByLabelText('Group by').getAttribute('role')).toBe('combobox')
    const dir = screen.getByRole('button', { name: /^Ascending/ })
    expect(dir.getAttribute('title')).toBe('Ascending')
    expect(dir.textContent).toBe('')
    expect(dir.querySelector('svg')).not.toBeNull()
    expect(pop.textContent).not.toMatch(/A→Z|1→9/)
    fireEvent.click(dir)
    expect(setView).toHaveBeenCalledWith({ dir: 'desc' })
    expect(pop.querySelector('hr.pop-sep')).not.toBeNull()
    expect([...pop.querySelectorAll('.pop-actions .btn')].map((b) => b.textContent)).toEqual(['Fold all', 'Unfold all'])
  })

  it('Filter (v0.6.2): a command list, a search field over the fields, no label column', async () => {
    await toolbar()
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    const pop = screen.getByRole('dialog', { name: 'Filter' })
    expect(pop.querySelector('.pop-grid, .pop-label')).toBeNull()
    expect(pop.querySelector('.cmd > input.cmd-input + .cmd-list [role=option]')!.textContent).toBe('Level')
  })

  it('Filter with the mouse (v0.6.2 fix): a pressed field opens its values in place, a pressed value adds the filter and closes', async () => {
    const setView = await toolbar()
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    const field = screen.getByRole('option', { name: 'Level' })
    // the press as a browser sends it: mousedown (the popover re-renders under it), then click
    fireEvent.mouseDown(field)
    fireEvent.click(field)
    const values = screen.getByRole('dialog', { name: 'Filter by Level' })
    expect(values.querySelector('.cmd-head')!.textContent).toBe('Level')
    // the back arrow returns to the fields
    fireEvent.click(screen.getByRole('button', { name: 'Back to the filter fields' }))
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Level' }))
    fireEvent.click(screen.getByRole('option', { name: 'Level' }))
    const one = screen.getByRole('option', { name: 'Level 1' })
    fireEvent.mouseDown(one)
    fireEvent.click(one)
    expect(setView).toHaveBeenCalledWith({ filters: { level: '1' } })
  })

  it('a closing popover stays until its close animation ends, marked as leaving and inert', async () => {
    let finish = () => {}
    const finished = new Promise<void>((r) => { finish = r })
    const proto = Element.prototype as unknown as { getAnimations?: () => unknown[] }
    const before = proto.getAnimations
    proto.getAnimations = function (this: Element) {
      return this.classList.contains('is-leaving') ? [{ animationName: 'pop-out', finished }] : []
    }
    try {
      await toolbar()
      const trigger = screen.getByRole('button', { name: 'Display' })
      fireEvent.click(trigger)
      fireEvent.click(trigger)
      const pop = document.querySelector('.display-pop')!
      expect(pop.className).toContain('is-leaving')
      expect(pop.hasAttribute('inert')).toBe(true)
      await act(async () => { finish(); await finished; await tick() })
      expect(document.querySelector('.display-pop')).toBeNull()
    } finally {
      proto.getAnimations = before
    }
  })
})

describe('the API cache', () => {
  it('keeps GET answers for the next page to open with; a change drops them', async () => {
    let n = 0
    mockFetch((url, method) => (method === 'GET' ? { n: ++n, url } : {}))
    clearApiCache()
    expect(peek('/api/levels')).toBeNull()
    await api.get('/api/levels')
    expect(peek<{ n: number }>('/api/levels')?.n).toBe(1)
    await Promise.all([api.get('/api/content/words'), api.get('/api/content/words')]) // one request for both
    expect(n).toBe(2)
    await api.post('/api/sessions', {})
    expect(peek('/api/levels')).toBeNull()
  })
  it('each page names the data it opens with', () => {
    expect(routeData('/')).toEqual(['/api/dashboard', '/api/sessions'])
    expect(routeData('/library/characters?level=2')).toContain('/api/content/characters')
    expect(routeData('/levels')).toEqual(['/api/levels', '/api/content/characters', '/api/content/words'])
    expect(routeData('/review')).toEqual([])
  })
})

describe('the forecast', () => {
  const days = (n: number, f: (i: number) => number): ForecastDay[] =>
    Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2026, 11, 12 + i)).toISOString().slice(0, 10), count: f(i) }))

  it('labels: every day for 7, every 2nd for 14, weekly for 30, every 2nd week for 12 weeks', async () => {
    const { labelEvery } = await import('./pages/Dashboard')
    expect(labelEvery(7, false, 7)).toBe(1)
    expect(labelEvery(14, false, 14)).toBe(2)
    expect(labelEvery(30, false, 30)).toBe(7)
    expect(labelEvery(84, true, 12)).toBe(2)
  })

  it('no summary line and no numbers on the bars; a tooltip on focus', async () => {
    const { Forecast } = await import('./pages/Dashboard')
    const d = days(7, (i) => [5, 62, 20, 0, 40, 30, 54][i])
    await show(<Forecast initial={d} range={7} />)
    expect(document.querySelector('.fc-val')).toBeNull()
    expect(document.querySelector('.fc-summary')).toBeNull()
    const bars = document.querySelectorAll('.fc-bar')
    expect(bars).toHaveLength(7)
    fireEvent.focus(bars[1])
    expect(screen.getByRole('tooltip').textContent).toMatch(/13 December: 62 due$/)
    expect(bars[1].getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id)
  })

  it('with onDay, a day\'s whole column is a button that names the day and opens it; the tooltip stays on the bar', async () => {
    const { Forecast } = await import('./pages/Dashboard')
    const d = days(7, (i) => [5, 62, 20, 0, 40, 30, 54][i])
    const onDay = vi.fn()
    await show(<Forecast initial={d} range={7} onDay={onDay} />)
    const hits = document.querySelectorAll<HTMLButtonElement>('.fc-hit')
    expect(hits).toHaveLength(7)
    expect(hits[3].getAttribute('aria-label')).toMatch(/: 0 due: show the cards$/) // an empty day can be opened too
    fireEvent.focus(hits[1])
    expect(screen.getByRole('tooltip').textContent).toMatch(/13 December: 62 due$/)
    fireEvent.click(hits[1])
    expect(onDay).toHaveBeenCalledWith(1, d[1].date)
  })

  it('today\'s bar is the number due now, named Today', async () => {
    const { forecastBars } = await import('./pages/Dashboard')
    expect(forecastBars(days(7, (i) => [14, 5, 0, 0, 0, 0, 0][i]), false)[0].title).toBe('Today: 14 due')
    expect(forecastBars(days(7, () => 3), true)[0].title).toBe('This week: 21 due')
  })

  it('a range that does not fit the tile at 6 px a bar is shown per week, and says so', async () => {
    let fire: ((w: number) => void) | null = null
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: ResizeObserverCallback) { fire = (w) => cb([{ contentRect: { width: w } } as never], this as never) }
      observe() {}
      disconnect() {}
    })
    const { Forecast } = await import('./pages/Dashboard')
    await show(<Forecast initial={days(30, () => 1)} range={30} />)
    expect(document.querySelectorAll('.fc-bar')).toHaveLength(30)
    await act(async () => { fire!(150) }) // 30 × 6 + 29 × 2 = 238 px needed
    expect(document.querySelectorAll('.fc-bar')).toHaveLength(5)
    expect(document.querySelector('.fc-note')?.textContent).toBe('One bar per week: too many days for this width.')
  })
})

describe('Levels', () => {
  it('opens at the top: nothing scrolls, only levels with something due are open', async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const lv = (number: number, due: number): LevelRow => ({ number, characters: 1, mastered: 0, due_today: due, due_now: due, cards_total: 2, by_kind: {} } as unknown as LevelRow)
    mockFetch((url) => (url === '/api/levels' ? [lv(1, 0), lv(2, 3)] : url === '/api/content/characters' ? [char(1, '一'), char(2, '二', { level: 2 })] : []))
    const { default: LevelsPage } = await import('./pages/Levels')
    await show(<LevelsPage />)
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(scroll).not.toHaveBeenCalled()
    expect([...document.querySelectorAll('.glist-toggle')].map((t) => t.getAttribute('aria-expanded'))).toEqual(['false', 'true'])
  })

  it('"Review a range of levels" slides open like a group', async () => {
    const { Disclosure } = await import('./components/GroupedList')
    render(<Disclosure title="Review a range of levels"><p>inside</p></Disclosure>)
    const btn = screen.getByRole('button', { name: 'Review a range of levels' })
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('inside')).toBeNull()
    expect(document.querySelector('.fold-body')!.hasAttribute('inert')).toBe(true)
    fireEvent.click(btn)
    expect(screen.getByText('inside')).toBeTruthy()
    expect(document.querySelector('.fold-body')!.hasAttribute('inert')).toBe(false)
  })
})

describe('aligned columns', () => {
  it('the header and every row share one grid template, with a fixed status column', async () => {
    mockFetch((url) => (url === '/api/content/guests'
      ? [{ id: 1, initial: 'b-', name: 'Bo', category: 'male', notes: null, level: 2, missing: [], used_by: 3, card_state: 'review' },
         { id: 2, initial: 'p-', name: 'Pi', category: 'female', notes: null, level: 12, missing: [], used_by: 0, card_state: null }]
      : []))
    const { default: GuestsPage } = await import('./pages/Guests')
    await show(<GuestsPage params={new URLSearchParams('group=none')} />)
    const head = document.querySelector('.glist-colhead') as HTMLElement
    const rows = [...document.querySelectorAll('.glist-row')] as HTMLElement[]
    expect(rows).toHaveLength(2)
    expect(new Set([head, ...rows].map((e) => e.style.gridTemplateColumns))).toEqual(new Set([head.style.gridTemplateColumns]))
    expect(head.style.gridTemplateColumns).toContain('var(--col-status)')
    expect([...head.children].map((c) => c.textContent)).toEqual(['Initial', 'Name', 'Category', 'Level', 'Used', 'Due', 'Status'])
    // level, "n used" and the due date are cells of their own, so a wider chip cannot move them
    expect(rows.map((r) => r.children.length)).toEqual([7, 7])
    expect(rows[0].children[4].textContent).toBe('3 used')
  })
})

describe('characters: audio and the peek panel', () => {
  const rows = [char(1, '一', { audio_url: '/media/audio/yi1.mp3', audio_count: 1 }), char(2, '二'), char(3, '三')]
  const detail = (id: number) => ({
    id, hanzi: rows[id - 1].hanzi, keyword: `kw${id}`, pinyin: `pin${id}`, tone: 1, level: 1, scene: id === 1 ? 'A scene.' : null,
    guest: null, place: null, spot: null, objects: [], audio: id === 1 ? [{ id: 1, url: '/media/audio/yi1.mp3' }] : [], stroke_gif_url: null,
    cards: [{ id: 10 + id, kind: 'scene_read', state: 'review', suspended: 0, due_at: '2026-12-20T03:00:00Z', interval_days: 6, ease: 2.2, reps: 2, lapses: 0 }],
    words: id === 1 ? [{ id: 5, text: '一二', pinyin: 'yī èr', meaning: 'one two', level: 1, card_state: 'new', card_suspended: 0, card_due_at: null }] : [],
    missing: [], problems: [], notes: null, sketch_path: null, source_url: null,
  })
  const fetchAll = () => mockFetch((url) => {
    if (url === '/api/content/characters') return rows
    const m = /\/api\/content\/characters\/(\d+)$/.exec(url)
    if (m) return detail(Number(m[1]))
    if (url.startsWith('/resources/strokes/')) return new Response('', { status: 404 })
    return []
  })

  it('a row without audio has a disabled speaker with "No audio"; P plays the focused row, again stops it', async () => {
    fetchAll()
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams('group=none')} />)
    const none = screen.getByRole('button', { name: 'No audio for 二' }) as HTMLButtonElement
    expect(none.disabled).toBe(true)
    expect(none.parentElement!.getAttribute('title')).toBe('No audio')
    act(() => { (document.querySelector('.glist-row[data-key="r:1"]') as HTMLElement).focus() })
    fireEvent.keyDown(window, { key: 'p' })
    expect(played).toEqual([expect.stringContaining('/media/audio/yi1.mp3')])
    expect(screen.getByRole('button', { name: 'Stop the audio of 一' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.keyDown(window, { key: 'p' })
    expect(screen.getByRole('button', { name: /^Play the audio of 一/ }).getAttribute('aria-pressed')).toBe('false')
  })

  it('Enter opens the panel; J/K move it with the list focus; Esc closes it and focus is back on the row; E edits', async () => {
    fetchAll()
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams('group=none')} />)
    const row = (id: number) => document.querySelector(`.glist-row[data-key="r:${id}"]`) as HTMLElement
    row(1).focus()
    fireEvent.keyDown(row(1), { key: 'Enter' })
    await screen.findByText('A scene.')
    const panel = document.querySelector('aside.peek') as HTMLElement
    expect(panel.parentElement).toBe(document.body) // over the page: nothing on it moves (portal)
    expect(document.documentElement.classList.contains('peek-open')).toBe(false) // no room is made for it
    expect(panel.style.width).toBe('420px')
    expect(panel.textContent).toContain('一二')
    // Status: a table, the due date with a short month and always the year
    const cells = [...panel.querySelectorAll('.peek-table tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent))
    expect(cells).toEqual([['Scene (read)', 'In review', '20 Dec 2026', '6 days']])
    expect([...document.querySelectorAll('.peek-table thead th')].map((h) => h.textContent)).toEqual(['Card', 'State', 'Due', 'Interval'])
    expect(panel.querySelector('.peek-bar')!.textContent).toBe('EditE') // Edit with its E cap, and Close; no title text: the card names the item
    expect(panel.querySelector('.peek-edit')!.getAttribute('aria-keyshortcuts')).toBe('E')
    expect(panel.querySelector('.peek-edit kbd')!.textContent).toBe('E')
    expect(panel.querySelector('.peek-level-label')!.textContent).toBe('Level 1')
    expect(document.activeElement).toBe(row(1)) // the list keeps focus
    fireEvent.keyDown(window, { key: 'j' })
    expect(document.activeElement).toBe(row(2))
    await waitFor(() => expect(document.querySelector('aside.peek')!.getAttribute('aria-label')).toBe('二 kw2'))
    expect(row(2).getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('aside.peek')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(row(2)))
    fireEvent.keyDown(row(2), { key: 'Enter' })
    fireEvent.keyDown(window, { key: 'e' })
    expect(window.location.hash).toBe('#/characters/2')
  })
})

describe('the dashboard', () => {
  it('tile headers carry titles only', async () => {
    const { default: DashboardPage } = await import('./pages/Dashboard')
    const dash = {
      cards_total: 4, by_kind: {}, due_now: 2, new_today: 1, new_words_today: 0, overdue: 0, learning: 0, goal: { done: 1, left: 2 }, estimate_minutes: null, hardest: [], new_this_week: { total: 0, items: [] },
      hardest_total: 0, wall: { total: 0, learning_now: null, previous: null, characters: [] }, progress: [],
      streak: { current: 1, longest: 2 }, mastered: { total: 0, this_week: 0, per_level: [] }, items: { characters: 1, guests: 0, places: 0, objects: 0, words: 0 },
      heatmap: [], activity: null, forecast: [{ date: '2026-12-12', count: 2 }], levels: [1], week: { current: { reviews: 1, recall: null, median_think_ms: null, per_active_day: null, active_days: 1, mastered: 0 }, start: '2026-12-07', end: '2026-12-13' },
      words: { total: 0, learned: 0, ready: 0, locked: 0, next: [], words: [] }, tiles: ['today', 'streak', 'progress', 'characters', 'forecast', 'activity', 'week'], words_learned: 0, locked_words: 0, milestones: [], needs_attention: 0, suspended: 0,
    }
    mockFetch((url) => (url === '/api/dashboard' ? dash : []))
    await show(<DashboardPage />)
    const heads = [...document.querySelectorAll('.tile-head')]
    expect(heads.length).toBeGreaterThan(5)
    expect(heads.filter((h) => h.querySelector(':scope > svg'))).toEqual([])
    expect(document.querySelector('.progress-ring .ring-value')).toBeTruthy()
  })
})

describe('the Tab hint', () => {
  it('is not shown on a single-field card', async () => {
    const CARD = {
      card_id: 8, kind: 'scene_write', kind_label: 'Scene (write)', state: 'new', level: 1, prompt: { keyword: 'Soil' }, quiz: false,
      buttons: [1, 2, 3, 4].map((r) => ({ rating: r, label: '', interval: `${r} d`, days: r })), reps: 0, lapses: 0,
    }
    mockFetch((url, method) => {
      if (url === '/api/sessions' && method === 'POST') return { session_id: 1 }
      if (url === '/api/sessions/1/next') return { done: false, card: CARD, counts: { learning: 0, review: 0, new: 1 }, reviewed: 0 }
      return {}
    })
    // the writing pad draws on a canvas: a context that does nothing
    window.HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => {} })) as never
    const { default: ReviewPage } = await import('./pages/Review')
    await show(<ReviewPage params={new URLSearchParams('mode=due')} />)
    await screen.findByText('Soil')
    expect(screen.getByLabelText('Character')).toBeTruthy()
    expect(document.querySelector('.key-hint')).toBeNull()
    expect(screen.getByLabelText('Character').getAttribute('aria-describedby')).toBeNull()
  })
})
