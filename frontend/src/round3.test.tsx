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
    ], words: [
      { id: 23, text: '一二', pinyin: 'yī èr', meaning: 'one two', level: 1, status: 'review' as const },
      { id: 24, text: '二三', pinyin: 'èr sān', meaning: 'two three', level: 2, status: 'new' as const },
      { id: 21, text: '上海', pinyin: 'Shànghǎi', meaning: 'Shanghai', level: 2, status: 'locked' as const },
      { id: 22, text: '四五', pinyin: 'sì wǔ', meaning: 'four or five', level: 3, status: 'locked' as const },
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
    if (url.startsWith('/api/forecast?')) return Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(13 + i).padStart(2, '0')}`, count: i }))
    if (url.startsWith('/api/forecast/day')) return { date: '2026-12-14', offset: 1, cards: [
      { id: 91, kind: 'scene_read', due_at: '2026-12-14T08:00:00Z', item_id: 2, item_key: '二', item_name: 'kw2' },
      { id: 92, kind: 'guest', due_at: '2026-12-14T09:00:00Z', item_id: 1, item_key: 'x-', item_name: 'Guest X' },
    ] }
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
    expect(p.textContent).toBe('Progress1 in reviewNew 2Learning 1In review 1Mastered 1')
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
      return tile('Streak')!.querySelector('.streak-row')!.textContent
    }
    expect(await text(11, 11)).toBe('11 days')
    expect([...tile('Streak')!.querySelectorAll('.big-row > *')].map((x) => [x.className, x.textContent])).toEqual([['big-number', '11'], ['muted', 'days']])
    expect(await text(1, 1)).toBe('1 day')
    expect(await text(3, 11)).toBe('3 daysLongest 11 days')
    expect(await text(0, 11)).toBe('0 daysLongest 11 days')
    expect(await text(0, 0)).toBe('0 days')
  })

  it('Streak: the last 7 days under it, today last and ringed, a day with reviews filled, the weekday initial under each', async () => {
    const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']
    await showDashboard(dashboard({ heatmap: days.map((date, i) => ({ date, count: i % 3 === 0 ? 0 : i, points: i })) }))
    const week = tile('Streak')!.querySelector('.streak-week')!
    const items = [...week.querySelectorAll('li')]
    expect(items.map((d) => d.querySelector('.streak-wd')!.textContent).join('')).toBe('TWTFSSM') // 8 to 14 December
    expect(items.map((d) => d.classList.contains('on'))).toEqual([true, true, false, true, true, false, true])
    expect(items.map((d) => d.classList.contains('today'))).toEqual([false, false, false, false, false, false, true])
    expect(items[2].getAttribute('aria-label')).toBe('Thursday: no reviews')
    expect(items[6].getAttribute('aria-label')).toBe('Today: 7 reviews')
    expect(week.getAttribute('aria-label')).toBe('The last 7 days')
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

  it('Today: the ring holds the reviews done, the line about N min (none without an estimate); overdue muted under due now', async () => {
    await showDashboard()
    expect(document.querySelector('.progress-ring-inside')?.textContent).toBe('4done')
    expect(document.querySelector('.today-line')?.textContent).toBe('About 3 min')
    expect(document.body.textContent).not.toMatch(/reviews done|No reviews yet today/)
    expect(document.querySelector('.today-overdue')).toBeNull() // none overdue
    cleanup()
    await showDashboard(dashboard({ estimate_minutes: null, overdue: 2 }))
    expect(document.querySelector('.today-line')).toBeNull()
    const overdue = document.querySelector('.today-figures > div:first-child .today-overdue')!
    expect(overdue.textContent).toBe('2 overdue')
    expect(overdue.className).toBe('muted tiny today-overdue')
    expect(document.querySelector('.warn-text')).toBeNull()
  })

  it('the mosaic: one line of squares per level, the state as a class; hover and focus show the character; click opens the peek; arrows move', async () => {
    await showDashboard()
    expect([...document.querySelectorAll('.mosaic .mosaic-num')].map((l) => l.textContent)).toEqual(['1', '2', '3'])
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
    expect(document.querySelector('.mosaic-progress')).toBeNull() // no counts beside the level numbers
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
    expect(now.querySelector('.mosaic-label')!.textContent).toBe('2')
    expect(now.getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('group', { name: 'Level 2, in progress' })).toBe(now)
    expect(document.body.textContent).not.toContain('learning now')
    expect([...document.querySelectorAll('.mq')].map((c) => c.textContent)).toEqual(['一', '二', '三', '四', '五'])
    expect(document.querySelector('.wall-split, .wall-level-label')).toBeNull()
    expect(document.querySelector('.mosaic-scroll')!.className).toBe('mosaic-scroll') // 3 levels: no scroll box
    expect(within(tile('Characters')!).getByRole('link', { name: 'Open Characters' }).getAttribute('href')).toBe('#/library/characters')
    // the legend under both columns, in the tile's footer; Locked too while a word is locked
    expect(tile('Characters')!.querySelector('.wall-legend')).toBeNull()
    expect(document.querySelector('.t-wall > .wall-foot > .wall-legend')?.textContent).toBe('NewLearningIn reviewMasteredLocked')
  })

  it('Words beside Characters: the words by the levels of the mosaic, the words nearest to unlocking, a word and a missing character open the panel', async () => {
    await showDashboard()
    const w = tile('Words')!
    expect(w.closest('.t-wall')).toBe(tile('Characters')!.closest('.t-wall'))
    expect(within(w).getByRole('link', { name: 'Open Words' }).getAttribute('href')).toBe('#/library/words')
    // no counts; a row per level of the mosaic's page, a cell per word on its status (locked ones dashed: w-locked)
    expect(w.textContent).not.toMatch(/Learned|Ready|Locked \d/)
    const rows = [...w.querySelectorAll<HTMLElement>('.word-level')]
    expect(rows.map((r) => r.dataset.level)).toEqual([...document.querySelectorAll<HTMLElement>('.mosaic-level')].map((r) => r.dataset.level))
    const cells = [...w.querySelectorAll<HTMLButtonElement>('.wcell')]
    expect(cells.map((c) => [c.textContent, c.className])).toEqual([['一二', 'wcell w-review'], ['二三', 'wcell w-new'], ['上海', 'wcell w-locked'], ['四五', 'wcell w-locked']])
    expect(cells[0].getAttribute('aria-label')).toMatch(/: In review$/) // the legend's names
    expect((w.querySelector('.word-rows') as HTMLElement).style.getPropertyValue('--wl')).toBe('2') // the longest word: 2 hanzi
    // hover magnifies the word with its meaning and pinyin
    fireEvent.mouseOver(cells[0])
    expect(document.querySelector('.mq-mag-tile')!.textContent).toBe('一二')
    expect(document.querySelector('.mq-mag-label')!.textContent).toBe('one twoyī èr') // no state word
    fireEvent.mouseLeave(w.querySelector('.word-rows')!)
    expect(cells.map((c) => c.tabIndex)).toEqual([0, -1, -1, -1])
    act(() => cells[0].focus())
    fireEvent.keyDown(cells[0], { key: 'ArrowRight' })
    expect(document.activeElement).toBe(cells[1])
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

  it('Words: nothing more without locked ones; "No words yet" and New word without any', async () => {
    await showDashboard(dashboard({ words: { total: 2, learned: 1, ready: 1, locked: 0, next: [], words: [] } }))
    expect(tile('Words')!.textContent).not.toContain('unlocked')
    expect(tile('Words')!.textContent).not.toContain('Next to unlock')
    cleanup()
    await showDashboard(dashboard({ words: { total: 0, learned: 0, ready: 0, locked: 0, next: [], words: [] } }))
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

describe('the dashboard, feedback of 16 December', () => {
  beforeEach(() => { vi.resetModules() })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('the mosaic in pages of 5 levels, opening on the page of the level in progress; arrows past the end turn the page', async () => {
    const { mosaicPage } = await import('./pages/Dashboard')
    const g = (n: number) => Array.from({ length: n }, (_, i) => ({ level: i + 1 }))
    expect([mosaicPage(g(12), 1), mosaicPage(g(12), 5), mosaicPage(g(12), 6), mosaicPage(g(12), 12), mosaicPage(g(12), null)]).toEqual([0, 0, 1, 2, 0])
    const chars = Array.from({ length: 12 }, (_, i) => wallChar(i + 1, String.fromCharCode(0x4e00 + i), i + 1, 'new'))
    await showDashboard(dashboard({ wall: { total: 12, learning_now: 7, previous: 6, characters: chars } }))
    const head = document.querySelector('.t-wall > .wall-foot')! // the page of levels: in the footer under both columns
    expect(tile('Characters')!.querySelector('.mosaic-pager')).toBeNull()
    const nums = () => [...document.querySelectorAll('.mosaic .mosaic-num')].map((l) => l.textContent)
    expect(nums()).toEqual(['6', '7', '8', '9', '10'])
    expect(head.querySelector('.mosaic-range')!.textContent).toBe('Levels 6–10 of 12')
    expect(screen.queryByRole('button', { name: /^Show/ })).toBeNull()
    expect(document.querySelector('.mq')!.getAttribute('tabindex')).toBe('0') // the tab stop is on a shown cell
    // the Words column shows the same levels, "–" where a level has no words
    const wordRows = () => [...document.querySelectorAll<HTMLElement>('.word-level')].map((r) => [r.dataset.level, r.querySelector('.word-none')?.textContent ?? 'words'])
    expect(wordRows()).toEqual(['6', '7', '8', '9', '10'].map((l) => [l, '–']))
    fireEvent.click(within(head as HTMLElement).getByRole('button', { name: 'Next levels' }))
    expect(nums()).toEqual(['11', '12'])
    expect(wordRows().map(([l]) => l)).toEqual(['11', '12'])
    expect((within(head as HTMLElement).getByRole('button', { name: 'Next levels' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(head as HTMLElement).getByRole('button', { name: 'Previous levels' }))
    fireEvent.click(within(head as HTMLElement).getByRole('button', { name: 'Previous levels' }))
    expect(nums()).toEqual(['1', '2', '3', '4', '5'])
    // the arrow keys: past the last cell to the next page, its first cell focused; back again to the last
    const last = [...document.querySelectorAll<HTMLButtonElement>('.mosaic .mq')].at(-1)!
    act(() => last.focus())
    fireEvent.keyDown(last, { key: 'ArrowRight' })
    expect(nums()).toEqual(['6', '7', '8', '9', '10'])
    expect(document.activeElement?.textContent).toBe(chars[5].hanzi)
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
    expect(nums()).toEqual(['1', '2', '3', '4', '5'])
    expect(document.activeElement?.textContent).toBe(chars[4].hanzi)
  })

  it('a last page of one level says "Level 11 of 11"; in review is shaded by the way to mastered and says it', async () => {
    const chars = Array.from({ length: 11 }, (_, i) => ({ ...wallChar(i + 1, String.fromCharCode(0x4e00 + i), i + 1, i === 10 ? 'review' : 'new'), interval: 7 }))
    await showDashboard(dashboard({ wall: { total: 11, learning_now: 11, previous: 10, characters: chars, mastered_days: 21 } }))
    expect(document.querySelector('.t-wall .mosaic-range')!.textContent).toBe('Level 11 of 11')
    const cell = document.querySelector<HTMLElement>('.mosaic .mq')!
    expect(cell.style.getPropertyValue('--p')).toBe('0.333')
    expect(cell.getAttribute('aria-label')).toMatch(/: In review, 7 of 21 days$/)
    fireEvent.mouseOver(cell)
    expect(document.querySelector('.mq-mag-label')!.textContent).toContain('7 of 21 days')
  })

  it('one page of levels: no pager', async () => {
    await showDashboard()
    expect(document.querySelector('.t-wall .mosaic-pager')).toBeNull()
  })

  it('a clicked square opens the peek without a magnifier; a scroll takes a hovered one away', async () => {
    await showDashboard()
    const squares = [...document.querySelectorAll<HTMLButtonElement>('.mq')]
    fireEvent.mouseOver(squares[2])
    expect(document.querySelector('.mq-mag-tile')).not.toBeNull()
    act(() => { window.dispatchEvent(new Event('scroll')) })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(document.querySelector('.mq-mag-tile')).toBeNull()
    fireEvent.click(squares[1])
    await screen.findByText('A scene.')
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(document.querySelector('.mq-mag-tile')).toBeNull()
  })

  it('Streak is only as tall as its content; Recent sessions has fixed number columns', async () => {
    await showDashboard()
    expect(tile('Streak')!.classList.contains('t-streak')).toBe(true)
    const t = tile('Recent sessions')!.querySelector('table')!
    expect(t.classList.contains('data-table')).toBe(false)
    expect([...t.querySelectorAll('col')].map((c) => c.className)).toEqual(['sc-date', 'sc-time', 'sc-num', 'sc-num', 'sc-num', ''])
  })

  it('a day of Next N days opens its cards in the side panel; a character\'s row opens its peek; Esc closes', async () => {
    await showDashboard()
    fireEvent.click(document.querySelector('.fc-hit')!)
    const panel = await waitFor(() => { const p = document.querySelector('aside.peek'); expect(p).not.toBeNull(); return p as HTMLElement })
    await waitFor(() => expect(panel.querySelectorAll('.peek-rows li')).toHaveLength(2))
    expect(panel.querySelector('.peek-title')!.textContent).toMatch(/^Due today /)
    expect(panel.querySelector('.peek-edit')).toBeNull()
    expect([...panel.querySelectorAll('.peek-row')].map((r) => r.tagName)).toEqual(['BUTTON', 'DIV']) // a guest has no peek
    fireEvent.click(panel.querySelector('button.peek-row')!)
    await screen.findByText('A scene.')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('aside.peek')).toBeNull()
  })
})
