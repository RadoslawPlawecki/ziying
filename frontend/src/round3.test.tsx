// v0.6.1 rounds 3 and 4: the dashboard's tiles (which ones show, Progress, the Characters mosaic with Words, hardest with
// "All n", new this week, estimate, this calendar week, sessions table), tiles hidden
// without data, no points as numbers and no change chips, month ticks, tooltips kept in view, the misses filter.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CharacterRow, Dashboard, DashTile } from './api'
import { formatDayRange } from './format'
import { placeTip } from './components/Tip'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

async function show(node: React.ReactNode) {
  render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
  await act(async () => { await tick() })
}

const wallChar = (id: number, hanzi: string, level: number, status: Dashboard['wall']['characters'][number]['status']) =>
  ({ id, hanzi, keyword: `kw${id}`, pinyin: `pin${id}`, level, status })

const ALL_TILES: DashTile[] = ['today', 'streak', 'progress', 'characters', 'forecast', 'activity', 'hardest', 'new_this_week', 'week', 'milestones', 'sessions']

function dashboard(over: Partial<Dashboard> = {}): Dashboard {
  return {
    items: { characters: 4, guests: 1, places: 1, objects: 1, words: 2 }, cards_total: 10, due_now: 3, due_review: 3, overdue: 0, learning: 0,
    new_available: 2, new_today: 2, new_introduced_today: 0, new_words_available: 0, new_words_today: 0, locked_words: 0, words_learned: 0,
    paused: 0, needs_attention: 0, suspended: 0, reviews_today: 4,
    goal: { done: 4, left: 5 }, estimate_minutes: 3,
    hardest: [{ ...wallChar(2, '二', 1, 'learning'), misses: 4 }], hardest_total: 3,
    new_this_week: { total: 14, items: Array.from({ length: 12 }, (_, i) => wallChar(10 + i, String.fromCharCode(0x4e00 + i), 1, 'learning')) },
    wall: { total: 5, learning_now: 2, previous: 1, characters: [wallChar(1, '一', 1, 'mastered'), wallChar(2, '二', 1, 'learning'),
      wallChar(3, '三', 2, 'review'), wallChar(4, '四', 2, 'new'), wallChar(5, '五', 3, 'new')] },
    words: { total: 4, learned: 1, ready: 1, locked: 2, next: [
      { id: 21, text: '上海', meaning: 'Shanghai', missing: [{ hanzi: '上', id: null, keyword: null }] },
      { id: 22, text: '四五', meaning: 'four or five', missing: [{ hanzi: '四', id: 4, keyword: 'kw4' }, { hanzi: '五', id: 5, keyword: 'kw5' }] },
    ] },
    tiles: ALL_TILES,
    streak: { current: 2, longest: 5 }, mastered: { total: 1, this_week: 1, per_level: [] },
    heatmap: [{ date: '2026-12-13', count: 4, points: 12 }], milestones: [{ key: 'streak-7', title: '7-day streak', reached_at: '2026-12-01T10:00:00Z', dismissed: false }],
    forecast: [{ date: '2026-12-13', count: 3 }], activity: { days: 30, answers: 40, recall: 0.85, median_think_ms: 3000 },
    by_kind: {}, levels: [1, 2],
    week: { current: { reviews: 20, recall: 0.8, median_think_ms: 3000, per_active_day: 10, active_days: 2, mastered: 1 }, start: '2026-11-30', end: '2026-12-06' },
    ...over,
  }
}

const SESSIONS = [{ id: 7, started_at: '2026-12-13T09:00:00Z', ended_at: '2026-12-13T09:12:30Z', filter_json: '{"mode": "due"}', reviewed: 20, recalled: 15, last_review: '2026-12-13T09:12:00Z' }]
const DETAIL = (id: number) => ({
  id, hanzi: '二', keyword: `kw${id}`, pinyin: `pin${id}`, tone: 1, level: 1, scene: 'A scene.', guest: null, place: null, spot: null, objects: [],
  audio: [], stroke_gif_url: null, cards: [], words: [], missing: [], problems: [], notes: null, sketch_path: null, source_url: null,
})

function serve(d: Dashboard) {
  return mockFetch((url) => {
    if (url === '/api/dashboard') return d
    if (url.startsWith('/api/sessions')) return SESSIONS
    const m = /\/api\/content\/characters\/(\d+)$/.exec(url)
    if (m) return DETAIL(Number(m[1]))
    if (url === '/api/content/words/21') return { id: 21, text: '上海', pinyin: 'shànghǎi', meaning: 'WORD PANEL', level: 1, chars: [], locked: true, reason: null, hint: null, status: 'locked', card: null }
    if (url.startsWith('/resources/strokes/')) return new Response('', { status: 404 })
    return []
  })
}

async function showDashboard(d = dashboard()) {
  serve(d)
  const { default: DashboardPage } = await import('./pages/Dashboard')
  await show(<DashboardPage />)
}

const tile = (name: string) => screen.queryByRole('region', { name })

beforeEach(() => { window.localStorage.clear(); window.history.replaceState(null, '', '#/') })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('the dashboard, round 3', () => {
  it('rows in order: Today with Streak and Progress, Characters with Words, forecast and activity, hardest and new, week and milestones, sessions', async () => {
    await showDashboard()
    const titles = [...document.querySelectorAll('.dash-row')].map((r) => [...r.querySelectorAll('.tile-title')].map((t) => t.textContent))
    expect(titles).toEqual([
      ['Today', 'Streak', 'Progress'], ['Characters', 'Words'], ['Next 7 days', 'Activity'],
      ['Hardest characters', 'New this week'], ['This week, 30 November – 6 December', 'Milestones'], ['Recent sessions'],
    ])
    expect(screen.queryByText(/current level/i)).toBeNull()
    expect([tile('This week, 30 November – 6 December')!, tile('Milestones')!].map((t) => t.style.getPropertyValue('--span'))).toEqual(['6', '6'])
    expect(tile('Recall, 30 days')).toBeNull()
  })

  it('Progress: the number in review, a bar whose segments match the counts, labelled counts, the bar named for screen readers', async () => {
    await showDashboard()
    const p = tile('Progress')!
    expect(p.textContent).toBe('Progress1 in reviewLearning 1In review 1Mastered 1New 2')
    expect([...p.querySelectorAll<HTMLElement>('.state-bar > span')].map((x) => [x.className, x.style.width])).toEqual([['w-learning', '20%'], ['w-review', '20%'], ['w-mastered', '20%']])
    expect(within(p).getByRole('img').getAttribute('aria-label')).toBe('5 characters: 1 learning, 1 in review, 1 mastered, 2 new')
    cleanup()
    const { ProgressBar } = await import('./pages/Dashboard')
    const of = (n: number, st: Parameters<typeof wallChar>[3]) => Array.from({ length: n }, (_, i) => wallChar(i, '一', 1, st))
    render(<ProgressBar characters={[...of(9, 'learning'), ...of(64, 'review')]} />)
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('73 characters: 9 learning, 64 in review, 0 mastered, 0 new')
    const widths = [...document.querySelectorAll<HTMLElement>('.state-bar > span')].map((x) => parseFloat(x.style.width))
    expect(widths.map((w) => Math.round((w * 73) / 100))).toEqual([9, 64]) // nothing mastered: no segment
    cleanup()
    render(<ProgressBar characters={[...of(1, 'new'), ...of(2, 'suspended')]} />)
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('3 characters: 0 learning, 0 in review, 0 mastered, 1 new, 2 suspended')
  })

  it('Streak: the longest one only while it is longer than the current one', async () => {
    const text = async (current: number, longest: number) => {
      cleanup()
      await showDashboard(dashboard({ streak: { current, longest } }))
      return tile('Streak')!.textContent
    }
    expect(await text(11, 11)).toBe('Streak11 days')
    expect([...tile('Streak')!.querySelectorAll('.big-row > *')].map((x) => [x.className, x.textContent])).toEqual([['big-number', '11'], ['muted', 'days']])
    expect(await text(1, 1)).toBe('Streak1 day')
    expect(await text(3, 11)).toBe('Streak3 daysLongest 11 days')
    expect(await text(0, 11)).toBe('Streak0 daysLongest 11 days')
    expect(await text(0, 0)).toBe('Streak0 days')
  })

  it('no change chips; this week', async () => {
    await showDashboard()
    expect(document.querySelector('.delta')).toBeNull()
    expect([...document.querySelectorAll('.week-list dd')].map((d) => d.textContent)).toEqual(['20', '80%', '3.0 s', '10', '2 of 7'])
  })

  it('no points as numbers and no middle dots anywhere', async () => {
    await showDashboard()
    expect(document.body.textContent).not.toMatch(/point/i)
    expect(document.body.textContent).not.toContain('·')
  })

  it('Today: about N min and the reviews done; the estimate is left out without one', async () => {
    await showDashboard()
    expect(document.querySelector('.today-line')?.textContent).toBe('About 3 min4 reviews done')
    cleanup()
    await showDashboard(dashboard({ estimate_minutes: null }))
    expect(document.querySelector('.today-line')?.textContent).toBe('4 reviews done')
  })

  it('the mosaic: one line of squares per level, the state as a class; hover and focus show the character; click opens the peek; arrows move', async () => {
    await showDashboard()
    expect([...document.querySelectorAll('.mosaic-num')].map((l) => l.textContent)).toEqual(['1', '2', '3'])
    const squares = [...document.querySelectorAll<HTMLButtonElement>('.mq')]
    expect(squares.map((c) => c.className.split(' ')[1])).toEqual(['w-mastered', 'w-learning', 'w-review', 'w-new', 'w-new'])
    expect(squares.map((c) => c.tabIndex)).toEqual([0, -1, -1, -1, -1]) // one tab stop
    // hover and focus magnify the square (round 9): the hanzi on its state colour, keyword and pinyin under it
    fireEvent.mouseOver(squares[2])
    expect(document.querySelector('.mq-mag-tile')!.textContent).toBe('三')
    expect(document.querySelector('.mq-mag-tile')!.className).toContain('w-review')
    expect(document.querySelector('.mq-mag-label')!.textContent).toBe('kw3pin3')
    act(() => squares[0].focus())
    expect(document.querySelector('.mq-mag-tile')!.textContent).toBe('一')
    expect([...document.querySelectorAll('.mosaic-progress')].map((p) => p.textContent)).toEqual(['1/2', '1/2', '0/1']) // mastered or in review / all
    fireEvent.keyDown(squares[0], { key: 'ArrowRight' })
    expect(document.activeElement).toBe(squares[1])
    fireEvent.keyDown(squares[1], { key: 'End' })
    expect(document.activeElement).toBe(squares[4])
    fireEvent.click(squares[1])
    await screen.findByText('A scene.')
    expect(document.querySelector('aside.peek')?.getAttribute('aria-label')).toBe('二 kw2')
  })

  it('the level in progress (v0.6.2): its row on a band, aria-current and "Level 2, in progress"; no text label; no column of big cells; Open goes to Characters', async () => {
    await showDashboard()
    expect([...document.querySelectorAll('.mosaic-level.is-now')].map((l) => l.getAttribute('data-level'))).toEqual(['2'])
    const now = document.querySelector('.mosaic-level.is-now')!
    expect(now.querySelector('.mosaic-label')!.textContent).toBe('21/2')
    expect(now.getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('group', { name: 'Level 2, in progress' })).toBe(now)
    expect(document.body.textContent).not.toContain('learning now')
    expect([...document.querySelectorAll('.mq')].map((c) => c.textContent)).toEqual(['一', '二', '三', '四', '五'])
    expect(document.querySelector('.wall-split, .wall-level-label')).toBeNull()
    expect(document.querySelector('.mosaic-scroll')!.className).toBe('mosaic-scroll') // 3 levels: no scroll box
    expect(within(tile('Characters')!).getByRole('link', { name: 'Open Characters' }).getAttribute('href')).toBe('#/library/characters')
    expect(tile('Characters')!.querySelector('.wall-legend')?.textContent).toBe('NewLearningIn reviewMastered')
  })

  it('Words beside Characters: three counts, the words nearest to unlocking, a word and a missing character open the panel', async () => {
    await showDashboard()
    const w = tile('Words')!
    expect(w.closest('.t-wall')).toBe(tile('Characters')!.closest('.t-wall'))
    expect(within(w).getByRole('link', { name: 'Open Words' }).getAttribute('href')).toBe('#/library/words')
    expect([...w.querySelectorAll('.word-counts > div')].map((x) => [x.querySelector('dt')!.textContent, x.querySelector('dd')!.textContent])).toEqual([['Learned', '1'], ['Ready', '1'], ['Locked', '2']])
    expect([...w.querySelectorAll('.next-words li')].map((x) => x.textContent)).toEqual(['上海Shanghaineeds上', '四五four or fiveneeds四五'])
    fireEvent.click(within(w).getByRole('button', { name: '四 kw4' }))
    await screen.findByText('A scene.')
    const chip = within(w).getByRole('button', { name: '上 Not added yet' })
    chip.focus()
    fireEvent.click(chip)
    const panel = document.querySelector('aside.peek')!
    expect(panel.textContent).toContain('Not added yet')
    expect(panel.querySelector('.peek-edit')!.getAttribute('href')).toBe(`#/characters/new?hanzi=${encodeURIComponent('上')}`)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('aside.peek')).toBeNull()
    expect(document.activeElement).toBe(chip)
    fireEvent.click(within(w).getByRole('button', { name: '上海 Shanghai' }))
    await waitFor(() => expect(document.querySelector('aside.peek')!.textContent).toContain('WORD PANEL'))
  })

  it('Words: "All words unlocked" without locked ones; "No words yet" and New word without any', async () => {
    await showDashboard(dashboard({ words: { total: 2, learned: 1, ready: 1, locked: 0, next: [] } }))
    expect(tile('Words')!.textContent).toContain('All words unlocked')
    expect(tile('Words')!.textContent).not.toContain('Next to unlock')
    cleanup()
    await showDashboard(dashboard({ words: { total: 0, learned: 0, ready: 0, locked: 0, next: [] } }))
    expect(tile('Words')!.querySelector('.word-counts')).toBeNull()
    expect(tile('Words')!.textContent).toContain('No words yet')
    expect(within(tile('Words')!).getByRole('link', { name: 'New word' }).getAttribute('href')).toBe('#/words/new')
  })

  it('only the tiles the API names are there; hidden ones leave their width to the row, an empty row collapses', async () => {
    const titles = () => [...document.querySelectorAll('.dash-row')].map((r) => [...r.querySelectorAll('.tile-title')].map((t) => t.textContent))
    await showDashboard(dashboard({ tiles: ['today', 'progress', 'characters'] }))
    expect(titles()).toEqual([['Today', 'Progress'], ['Characters', 'Words']])
    cleanup()
    await showDashboard(dashboard({ tiles: ALL_TILES.filter((t) => t !== 'milestones') }))
    expect(tile('This week, 30 November – 6 December')!.closest('.dash-row')!.children).toHaveLength(1)
  })

  it('first run: one Get started tile with New character and Import, nothing else', async () => {
    await showDashboard(dashboard({ tiles: ['start'], needs_attention: 1 }))
    expect([...document.querySelectorAll('.dtile')]).toEqual([tile('Get started')])
    expect(within(tile('Get started')!).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['New character', '#/characters/new'], ['Import', '#/import']])
    expect(document.querySelector('.page.dash')!.textContent).not.toMatch(/\b0\b|attention/)
  })

  it('hardest: hanzi, keyword and misses, opening the peek, and "All n" to the list; new this week: 12 and "+2 more"', async () => {
    await showDashboard()
    const hard = tile('Hardest characters')!
    expect(hard.querySelector('.char-pick')?.textContent).toBe('二kw24 misses')
    expect(hard.querySelector('.char-pick-key')?.getAttribute('title')).toBe('kw2') // the whole keyword when it is cut off
    expect(within(hard).getByRole('link', { name: 'All 3' }).getAttribute('href')).toBe('#/library/characters?misses=2&group=none&sort=misses&dir=desc')
    expect(tile('New this week')!.querySelectorAll('.wall-cell')).toHaveLength(12)
    expect(tile('New this week')!.textContent).toContain('+2 more')
    fireEvent.click(hard.querySelector('.char-pick')!)
    await screen.findByText('A scene.')
  })

  it('tiles without data are hidden: no hardest, nothing new; one of the two takes the whole row', async () => {
    await showDashboard(dashboard({ tiles: ALL_TILES.filter((t) => t !== 'hardest' && t !== 'new_this_week') }))
    expect(tile('Hardest characters')).toBeNull()
    expect(tile('New this week')).toBeNull()
    expect(document.querySelectorAll('.dash-row')).toHaveLength(5) // the empty row is gone
    cleanup()
    await showDashboard(dashboard({ tiles: ALL_TILES.filter((t) => t !== 'hardest') }))
    const row = tile('New this week')!.closest('.dash-row')!
    expect(row.children).toHaveLength(1)
  })

  it('nothing follows the last row of tiles: no line of totals', async () => {
    await showDashboard()
    expect(document.querySelector('.page.dash')!.lastElementChild!.className).toBe('dash-rows')
  })

  it('this week has no points row; recent sessions are a table', async () => {
    await showDashboard()
    expect([...tile('This week, 30 November – 6 December')!.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['Reviews', 'Recalled', 'Typical answer', 'Per active day', 'Active days'])
    const table = tile('Recent sessions')!.querySelector('table')!
    expect([...table.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['Date', 'Time', 'Reviews', 'Recalled', 'Duration', 'Card types'])
    const cells = [...table.querySelectorAll('tbody td')].map((td) => td.textContent)
    expect(cells.slice(2)).toEqual(['20', '75%', '12:30', 'All types'])
  })
})

describe('tooltips stay in view', () => {
  const rect = (left: number, top: number, width = 10, height = 40) =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect

  it('above the anchor, centred', () => {
    expect(placeTip(rect(500, 300), 100, 30, { left: 0, right: 1000 }, 800)).toEqual({ left: 455, top: 264, below: false })
  })

  it('shifted inside the limits (a chart, right of the sidebar) at both ends', () => {
    expect(placeTip(rect(300, 300), 200, 30, { left: 280, right: 900 }, 800).left).toBe(280)
    expect(placeTip(rect(895, 300), 200, 30, { left: 280, right: 900 }, 800).left).toBe(700)
  })

  it('below the anchor when there is no room above', () => {
    expect(placeTip(rect(500, 10), 100, 30, { left: 0, right: 1000 }, 800)).toEqual({ left: 455, top: 56, below: true })
  })
})

describe('round 4 helpers', () => {
  it('the week range: one month, across months, across years', () => {
    expect(formatDayRange('2026-12-07', '2026-12-13')).toBe('7–13 December')
    expect(formatDayRange('2026-11-30', '2026-12-06')).toBe('30 November – 6 December')
    expect(formatDayRange('2026-12-28', '2027-01-03')).toBe('28 December 2026 – 3 January 2027')
  })

  it('every month is named under its first labelled tick', async () => {
    const { monthTicks } = await import('./pages/Dashboard')
    const dates = Array.from({ length: 30 }, (_, i) => { const d = new Date(2026, 11, 13 + i, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })
    const ticks = monthTicks(dates, 7)
    expect(ticks.map((m, i) => (m ? `${dates[i]} ${m}` : null)).filter(Boolean)).toEqual(['2026-12-13 December', '2027-01-03 January'])
    expect(monthTicks(dates.slice(0, 7), 1).filter(Boolean)).toEqual(['December'])
  })
})

describe('the misses filter on Characters', () => {
  const row = (id: number, hanzi: string, misses: number): CharacterRow => ({
    id, hanzi, keyword: `kw${id}`, pinyin: `pin${id}`, tone: 1, level: 1, lesson_order: id, missing: [], guest: null, place: null, spot: null,
    audio_count: 0, has_gif: 0, objects: null, object_ids: null, guest_id: null, place_id: null, guest_name: null, place_name: null, status: 'learning', misses,
  })

  it('a removable chip "2+ misses, 30 days", sorted by misses, most first', async () => {
    mockFetch((url) => (url === '/api/content/characters' ? [row(1, '一', 2), row(2, '二', 0), row(3, '三', 5)] : []))
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams('misses=2&group=none&sort=misses&dir=desc')} />)
    const chip = document.querySelector('.filter-chip-main')!
    expect(chip.textContent).toBe('2+ misses, 30 days')
    expect([...document.querySelectorAll('.glist-row .cell-hanzi, .glist-row [lang="zh-CN"]')].map((e) => e.textContent).filter(Boolean).slice(0, 2)).toEqual(['三', '一'])
    expect(document.body.textContent).not.toContain('二')
    fireEvent.click(screen.getByRole('button', { name: 'Remove the Misses filter' }))
    await act(async () => { await tick() })
    expect(document.querySelector('.filter-chip')).toBeNull()
    expect(document.body.textContent).toContain('二')
  })
})
