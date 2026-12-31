// The dashboard's tiles (which ones show, Progress, HSK characters with words to add, hardest with
// "All n", new this week, estimate, this calendar week, sessions table), tiles hidden
// without data, no points as numbers and no change chips, month ticks, tooltips kept in view, the misses filter.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CharacterRow, Dashboard, DashTile, WallChar } from './api'
import { formatDateRange, formatDayRange } from './format'
import { placeTip } from './components/Tip'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

async function show(node: React.ReactNode) {
  render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
  await act(async () => {
    await tick()
  })
}

const wallChar = (id: number, hanzi: string, level: number, status: WallChar['status']) => ({
  id,
  hanzi,
  keyword: `kw${id}`,
  pinyin: `pin${id}`,
  level,
  status,
})

const ALL_TILES: DashTile[] = ['today', 'streak', 'progress', 'hsk', 'forecast', 'activity', 'hardest', 'new_this_week', 'week', 'milestones', 'sessions']

const HSK = [246, 125, 284, 441, 431, 413, 1148].map((total, i) =>
  i === 0
    ? { level: 1, total, added: 64, new: 10, learning: 12, review: 30, mastered: 12 }
    : { level: i + 1, total, added: 0, new: 0, learning: 0, review: 0, mastered: 0 },
)
const WORDS = [
  ['大学', 1, 'dàxué', 'university'],
  ['中国', 1, 'Zhōngguó', 'China'],
  ['学生', 1, 'xuésheng', 'student'],
  ['大人', 2, 'dàren', 'adult'],
  ['国家', 3, 'guójiā', 'country'],
  ['人生', 7, 'rénshēng', 'life'],
].map(([text, hsk, pinyin, meaning]) => ({ text, hsk, pinyin, meaning }) as { text: string; hsk: number; pinyin: string; meaning: string })

function dashboard(over: Partial<Dashboard> = {}): Dashboard {
  return {
    items: { characters: 4, guests: 1, places: 1, objects: 1, words: 2 },
    cards_total: 10,
    due_now: 3,
    due_review: 3,
    overdue: 0,
    learning: 0,
    new_available: 2,
    new_today: 2,
    new_introduced_today: 0,
    new_words_available: 0,
    new_words_today: 0,
    locked_words: 0,
    words_learned: 0,
    paused: 0,
    needs_attention: 0,
    suspended: 0,
    reviews_today: 4,
    goal: { done: 4, left: 5 },
    estimate_minutes: 3,
    hardest: [{ ...wallChar(2, '二', 1, 'learning'), misses: 4 }],
    hardest_total: 3,
    new_this_week: { total: 14, items: Array.from({ length: 14 }, (_, i) => wallChar(10 + i, String.fromCharCode(0x4e00 + i), 1, 'learning')) },
    progress: [
      { kind: 'characters', total: 5, new: 2, learning: 1, review: 1, mastered: 1 },
      { kind: 'words', total: 4, new: 3, learning: 0, review: 1, mastered: 0 },
      { kind: 'guests', total: 1, new: 0, learning: 0, review: 0, mastered: 1 },
      { kind: 'places', total: 0, new: 0, learning: 0, review: 0, mastered: 0 },
      { kind: 'objects', total: 1, new: 1, learning: 0, review: 0, mastered: 0 },
    ],
    hsk: HSK,
    suggestions: { total: 98, words: WORDS.slice(0, 5), hidden: [], hidden_total: 0 },
    tiles: ALL_TILES,
    streak: { current: 2, longest: 5 },
    mastered: { total: 1, this_week: 1, per_level: [] },
    heatmap: [{ date: '2026-12-13', count: 4, points: 12 }],
    milestones: [{ key: 'streak-7', title: '7-day streak', reached_at: '2026-12-01T10:00:00Z', dismissed: false }],
    forecast: [{ date: '2026-12-13', count: 3 }],
    activity: { days: 30, answers: 40, recall: 0.85, median_think_ms: 3000 },
    by_kind: {},
    levels: [1, 2],
    week: {
      current: { reviews: 20, recall: 0.8, median_think_ms: 3000, per_active_day: 10, active_days: 2, mastered: 1 },
      start: '2026-11-30',
      end: '2026-12-06',
    },
    ...over,
  }
}

const SESSIONS = [
  {
    id: 7,
    started_at: '2026-12-13T09:00:00Z',
    ended_at: '2026-12-13T09:12:30Z',
    filter_json: '{"mode": "due"}',
    reviewed: 20,
    recalled: 15,
    last_review: '2026-12-13T09:12:00Z',
  },
]
const DETAIL = (id: number) => ({
  id,
  hanzi: '二',
  keyword: `kw${id}`,
  pinyin: `pin${id}`,
  tone: 1,
  level: 1,
  scene: 'A scene.',
  guest: null,
  place: null,
  spot: null,
  objects: [],
  audio: [],
  stroke_gif_url: null,
  cards: [],
  words: [],
  missing: [],
  problems: [],
  notes: null,
  sketch_path: null,
  source_url: null,
})

function serve(d: Dashboard) {
  return mockFetch((url) => {
    if (url === '/api/dashboard') return d
    if (url.startsWith('/api/sessions')) return SESSIONS
    const m = /\/api\/content\/characters\/(\d+)$/.exec(url)
    if (m) return DETAIL(Number(m[1]))
    if (url === '/api/content/words/21')
      return {
        id: 21,
        text: '上海',
        pinyin: 'shànghǎi',
        meaning: 'WORD PANEL',
        level: 1,
        chars: [],
        locked: true,
        reason: null,
        hint: null,
        status: 'locked',
        card: null,
      }
    if (url.startsWith('/resources/strokes/')) return new Response('', { status: 404 })
    if (url.startsWith('/api/forecast?')) return Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(13 + i).padStart(2, '0')}`, count: i }))
    if (url.startsWith('/api/forecast/day'))
      return {
        date: '2026-12-14',
        offset: 1,
        cards: [
          { id: 91, kind: 'scene_read', due_at: '2026-12-14T08:00:00Z', item_id: 2, item_key: '二', item_name: 'kw2' },
          { id: 92, kind: 'guest', due_at: '2026-12-14T09:00:00Z', item_id: 1, item_key: 'x-', item_name: 'Guest X' },
        ],
      }
    return []
  })
}

async function showDashboard(d = dashboard()) {
  serve(d)
  const { default: DashboardPage } = await import('./pages/Dashboard')
  await show(<DashboardPage />)
}

const tile = (name: string) => screen.queryByRole('region', { name })

beforeEach(() => {
  window.localStorage.clear()
  window.history.replaceState(null, '', '#/')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the dashboard', () => {
  it('rows in order: Today with Progress, HSK characters with words to add, forecast and activity, hardest and new, week and milestones, sessions', async () => {
    await showDashboard()
    const titles = [...document.querySelectorAll('.dash-row')].map((r) => [...r.querySelectorAll('.tile-title')].map((t) => t.textContent))
    expect(titles).toEqual([
      ['Today', 'Progress'],
      ['HSK characters', 'Words you can read already'],
      ['Next 7 days', 'Activity'],
      ['Hardest characters', 'New this week'],
      ['This week, 30 November – 6 December', 'Milestones'],
      ['Recent sessions'],
    ])
    expect(screen.queryByText(/current level/i)).toBeNull()
    expect([tile('This week, 30 November – 6 December')!, tile('Milestones')!].map((t) => t.style.getPropertyValue('--span'))).toEqual(['6', '6'])
    expect(tile('Recall, 30 days')).toBeNull()
  })

  it('Progress: a row per kind with items (label, bar, total), segments as wide as the counts, one legend, a tooltip per segment', async () => {
    await showDashboard()
    const p = tile('Progress')!
    expect(p.querySelector('.big-number')).toBeNull()
    const rows = [...p.querySelectorAll('.progress-row')]
    // places has none: no row
    expect(rows.map((r) => [r.querySelector('.progress-label')!.textContent, r.querySelector('.progress-total')!.textContent])).toEqual([
      ['Characters', '5'],
      ['Words', '4'],
      ['Guests', '1'],
      ['Objects', '1'],
    ])
    const segs = (i: number) => [...rows[i].querySelectorAll<HTMLElement>('.state-bar > span')].map((x) => [x.className, x.style.width])
    expect(segs(0)).toEqual([
      ['w-learning', '20%'],
      ['w-review', '20%'],
      ['w-mastered', '20%'],
      ['w-new', '40%'],
    ])
    expect(segs(1)).toEqual([
      ['w-review', '25%'],
      ['w-new', '75%'],
    ])
    expect(
      within(rows[0] as HTMLElement)
        .getByRole('img')
        .getAttribute('aria-label'),
    ).toBe('Characters: 2 new, 1 learning, 1 in review, 1 mastered')
    expect(p.querySelector('.state-legend')!.textContent).toBe('NewLearningIn reviewMastered')
    expect([...rows[0].querySelectorAll<HTMLElement>('.state-bar > span')].map((x) => x.dataset.tip)).toEqual([
      'Learning: 1',
      'In review: 1',
      'Mastered: 1',
      'New: 2',
    ])
  })

  it('no Streak tile: the streak at the right of the Activity header, "longest n" only while longer; Today 6, Progress 6', async () => {
    const line = async (current: number, longest: number) => {
      cleanup()
      await showDashboard(dashboard({ streak: { current, longest } }))
      const head = tile('Activity')!.querySelector('.tile-head')!
      return head.querySelector('.streak-line')?.textContent ?? null
    }
    expect(await line(16, 21)).toBe('16-day streaklongest 21')
    expect(tile('Streak')).toBeNull()
    expect(tile('Activity')!.querySelector('.streak-line b')!.textContent).toBe('16')
    expect([tile('Today')!, tile('Progress')!].map((t) => t.style.getPropertyValue('--span'))).toEqual(['6', '6'])
    expect(await line(11, 11)).toBe('11-day streak')
    expect(await line(1, 1)).toBe('1-day streak')
    expect(await line(0, 11)).toBe('Longest streak 11 days')
    expect(await line(0, 0)).toBeNull()
  })

  it('Today: the ring holds the reviews done, the line about N min (none without an estimate); one due number, no overdue or later today', async () => {
    await showDashboard()
    expect(document.querySelector('.progress-ring-inside')?.textContent).toBe('4done')
    expect(document.querySelector('.today-line')?.textContent).toBe('About 3 min')
    expect(document.body.textContent).not.toMatch(/reviews done|No reviews yet today/)
    cleanup()
    await showDashboard(dashboard({ estimate_minutes: null, overdue: 2 }))
    expect(document.querySelector('.today-line')).toBeNull()
    expect(document.querySelector('.warn-text')).toBeNull()
    expect(document.querySelector('.today-figures > div:first-child')!.textContent).toBe('3due now') // one number, nothing under it
    expect(tile('Today')!.querySelector('.today-body')!.textContent).not.toMatch(/overdue|later today/)
  })

  it('Today: the button says Review all due, with a short label for narrow tiles and the Enter cap', async () => {
    await showDashboard()
    const b = document.querySelector('.review-all')!
    expect(b.getAttribute('aria-label')).toBe('Review all due')
    expect([...b.children].map((c) => [c.className || c.tagName, c.textContent])).toEqual([
      ['review-all-label key-label review-all-long', 'Review all due'],
      ['review-all-label key-label review-all-short is-off', 'Review'],
      ['KBD', 'Enter'],
    ])
  })

  it('HSK characters: a row per level that opens its characters, the bar as wide as "64 of 246" with New as a segment, one legend', async () => {
    await showDashboard()
    const t = tile('HSK characters')!
    const rows = [...t.querySelectorAll<HTMLAnchorElement>('.hsk-row')]
    expect(rows.map((r) => [r.querySelector('.hsk-label')!.textContent, r.querySelector('.hsk-count')!.textContent])).toEqual([
      ['HSK 1', '64 of 246'],
      ['HSK 2', '0 of 125'],
      ['HSK 3', '0 of 284'],
      ['HSK 4', '0 of 441'],
      ['HSK 5', '0 of 431'],
      ['HSK 6', '0 of 413'],
      ['HSK 7–9', '0 of 1,148'],
    ])
    expect(rows.map((r) => r.getAttribute('href'))).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `#/library/characters?hsk=${n}`))
    const parts = [...rows[0].querySelectorAll<HTMLElement>('.state-bar > span')]
    expect(parts.map((p) => p.className)).toEqual(['w-learning', 'w-review', 'w-mastered', 'w-new', 'w-rest'])
    expect(parts[4].dataset.tip).toBe('Not added yet: 182')
    expect(rows[0].getAttribute('aria-label')).toMatch(/^HSK 1, 64 of 246 added: \d+ new, /)
    expect(rows[1].getAttribute('aria-label')).toBe('HSK 2, 0 of 125 added')
    expect(parts.slice(0, 4).reduce((n, p) => n + parseFloat(p.style.width), 0)).toBeCloseTo((100 * 64) / 246, 5)
    expect([...rows[1].querySelectorAll<HTMLElement>('.state-bar > span')].map((x) => x.dataset.tip)).toEqual(['Not added yet: 125'])
    expect(t.querySelectorAll('.hsk-legend')).toHaveLength(1)
    expect(t.querySelector('.hsk-legend')!.textContent).toBe('NewLearningIn reviewMastered')
    expect(document.querySelector('.mosaic, .t-wall, .next-rows')).toBeNull()
  })

  it('Words you can read already: five words, "All 98", Add opens New word filled in, the next word takes the place', async () => {
    await showDashboard()
    const t = tile('Words you can read already')!
    expect([...t.querySelectorAll('.sug-row')].map((r) => r.textContent)).toEqual([
      '大学universityHSK 1Add',
      '中国ChinaHSK 1Add',
      '学生studentHSK 1Add',
      '大人adultHSK 2Add',
      '国家countryHSK 3Add',
    ])
    expect(within(t).getByRole('button', { name: 'All 98' })).not.toBeNull()
    fireEvent.click(within(t).getByRole('button', { name: 'Add 大学' }))
    const dialog = await screen.findByRole('dialog')
    const value = (name: RegExp) => (within(dialog).getByRole('textbox', { name }) as HTMLInputElement).value
    expect([value(/^Word/), value(/^Pinyin/), value(/^Meaning/), value(/^Level/)]).toEqual(['大学', 'dàxué', 'university', ''])
    expect(document.activeElement).toBe(within(dialog).getByRole('textbox', { name: /^Level/ })) // the only thing left to fill in
  })

  it("the words' part keeps its rows with few words or none", async () => {
    await showDashboard(dashboard({ suggestions: { total: 1, words: WORDS.slice(0, 1), hidden: [], hidden_total: 0 } }))
    const list = () => tile('Words you can read already')!.querySelector<HTMLElement>('.sug-list')!
    expect([list().querySelectorAll('.sug-row').length, list().style.getPropertyValue('--sug-rows')]).toEqual([1, '5'])
    cleanup()
    await showDashboard(dashboard({ suggestions: { total: 0, words: [], hidden: [], hidden_total: 2 } }))
    expect(list().textContent).toBe('You’ve hidden all the words you can read.Show 2 hidden')
    expect(list().style.getPropertyValue('--sug-rows')).toBe('5')
    expect(within(tile('Words you can read already')!).getByRole('button', { name: 'Show 2 hidden' })).not.toBeNull() // the way back to them
    cleanup()
    await showDashboard(dashboard({ suggestions: { total: 0, words: [], hidden: [], hidden_total: 0 } }))
    expect(list().textContent).toBe('No new words yet. Learn a few more characters.')
  })

  function panelFetch(hidden: Set<string>, added = new Set<string>()) {
    const list = () => {
      const left = WORDS.filter((w) => !added.has(w.text))
      return {
        total: left.length - [...hidden].filter((t) => !added.has(t)).length,
        words: left.filter((w) => !hidden.has(w.text)),
        hidden: left.filter((w) => hidden.has(w.text)),
        hidden_total: left.filter((w) => hidden.has(w.text)).length,
      }
    }
    mockFetch((url, method, body: { text: string; hidden: boolean }) => {
      if (url === '/api/dashboard') return dashboard({ suggestions: { ...list(), words: list().words.slice(0, 5), hidden: [] } })
      if (url === '/api/words/suggestions') return list()
      if (url === '/api/words/suggestions/hidden') {
        if (body.hidden) hidden.add(body.text)
        else hidden.delete(body.text)
        return { ok: true }
      }
      if (url === '/api/content/words' && method === 'POST') {
        added.add(body.text)
        hidden.delete(body.text)
        return { id: 9 }
      }
      return []
    })
  }
  const panelWords = (p: HTMLElement) => [...p.querySelectorAll('.sug-panel .sug-hanzi')].map((x) => x.textContent)
  const toastText = () => [...document.querySelectorAll('.toast-box')].map((t) => t.textContent).join(' | ')

  it('the side panel: words by HSK level, ✕ hides one with an Undo toast, "Show 1 hidden" leads to them, Suggest again', async () => {
    const hidden = new Set<string>()
    panelFetch(hidden)
    const { default: DashboardPage } = await import('./pages/Dashboard')
    const { default: ToastHost } = await import('./components/Toast')
    await show(
      <>
        <DashboardPage />
        <ToastHost />
      </>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'All 6' }))
    const panel = await waitFor(() => {
      const p = document.querySelector<HTMLElement>('aside.peek')
      expect(p?.querySelectorAll('.sug-row')).toHaveLength(6)
      return p!
    })
    expect(panel.querySelector('.peek-title')!.textContent).toBe('Words you can read already')
    expect(panel.querySelector('.peek-summary')!.textContent).toBe('6 words')
    // grouped by HSK level, with counts; no HSK column in the rows
    expect([...panel.querySelectorAll('.sug-head')].map((h) => h.textContent)).toEqual(['HSK 13', 'HSK 21', 'HSK 31', 'HSK 7–91'])
    expect(panel.querySelector('.sug-panel .sug-hsk')).toBeNull()
    expect(panel.querySelector('.sug-hidden-link')).toBeNull() // no "Show 0 hidden"
    const x = within(panel).getByRole('button', { name: 'Don’t suggest 中国' })
    expect([x.dataset.tip, x.title, x.className]).toEqual(['Don’t suggest 中国', '', 'tool-btn sug-x'])
    fireEvent.click(x)
    await waitFor(() => expect(panelWords(panel)).not.toContain('中国'))
    expect([...hidden]).toEqual(['中国'])
    expect(toastText()).toContain('中国 won’t be suggested again')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(panelWords(panel)).toContain('中国'))
    expect(hidden.size).toBe(0)
    fireEvent.click(within(panel).getByRole('button', { name: 'Don’t suggest 中国' }))
    await waitFor(() => expect(panel.querySelector('.peek-summary')!.textContent).toBe('5 words Show 1 hidden'))
    expect(panel.textContent).not.toContain('Hidden words') // no group of them at the end of the list
    fireEvent.click(within(panel).getByRole('button', { name: 'Show 1 hidden' }))
    await waitFor(() => expect(panel.querySelector('.peek-title')!.textContent).toBe('Hidden words'))
    expect(panelWords(panel)).toEqual(['中国'])
    fireEvent.click(within(panel).getByRole('button', { name: 'Suggest 中国 again' }))
    // the last one: back to the list, the word in its place again
    await waitFor(() => expect(panel.querySelector('.peek-title')!.textContent).toBe('Words you can read already'))
    await waitFor(() => expect(panelWords(panel)).toEqual(['大学', '中国', '学生', '大人', '国家', '人生']))
    expect([...document.querySelectorAll('.toast-text')].map((t) => t.textContent)).toEqual(['中国 is suggested again']) // in the place of the older one
  })

  it('every word hidden: the tile says so, with "Show 6 hidden" under it, the link opens them; a hidden word added with New word leaves the list', async () => {
    const hidden = new Set(WORDS.map((w) => w.text)),
      added = new Set<string>()
    panelFetch(hidden, added)
    const { default: DashboardPage } = await import('./pages/Dashboard')
    await show(<DashboardPage />)
    const t = await waitFor(() => tile('Words you can read already')!)
    await waitFor(() => expect(t.querySelector('.sug-none')!.textContent).toBe('You’ve hidden all the words you can read.Show 6 hidden'))
    expect(within(t).queryByRole('button', { name: /^All/ })).toBeNull()
    fireEvent.click(within(t).getByRole('button', { name: 'Show 6 hidden' }))
    const panel = await waitFor(() => {
      const p = document.querySelector<HTMLElement>('aside.peek')
      expect(p?.querySelector('.peek-title')!.textContent).toBe('Hidden words')
      return p!
    })
    await waitFor(() => expect(panelWords(panel)).toHaveLength(6))
    expect(panel.querySelector('.peek-summary')!.textContent).toBe('6 words')
    expect(within(panel).getByRole('button', { name: 'Back to Words you can read already' })).not.toBeNull()
    // added after all: no longer hidden (the server deletes it from the hidden words: test_hsk.py)
    added.add('大学')
    hidden.delete('大学')
    fireEvent.click(within(panel).getByRole('button', { name: 'Suggest 中国 again' }))
    await waitFor(() => expect(panelWords(panel)).toEqual(['学生', '大人', '国家', '人生']))
  })

  it('a meaning: whole meanings without brackets in the tile, the full text in its tooltip; none: "No meaning in the dictionary"', async () => {
    const { meaningParts } = await import('./components/SuggestedWords')
    expect(meaningParts('to work (colloquial); to be employed; to work')).toEqual(['to work', 'to be employed'])
    await showDashboard(
      dashboard({
        suggestions: {
          total: 2,
          words: [
            { text: '干活儿', hsk: 4, pinyin: 'gànhuór', meaning: 'to work (colloquial); to be employed' },
            { text: '精彩纷呈', hsk: 7, pinyin: 'jīngcǎi fēnchéng', meaning: '' },
          ],
          hidden: [],
          hidden_total: 0,
        },
      }),
    )
    const rows = [...tile('Words you can read already')!.querySelectorAll<HTMLElement>('.sug-meaning')]
    expect(rows.map((r) => r.textContent)).toEqual(['to work; to be employed', 'No meaning in the dictionary'])
    expect(rows[0].dataset.tip).toBe('gànhuór to work (colloquial); to be employed')
  })

  it('only the tiles the API names are there; hidden ones leave their width to the row, an empty row collapses', async () => {
    const titles = () => [...document.querySelectorAll('.dash-row')].map((r) => [...r.querySelectorAll('.tile-title')].map((t) => t.textContent))
    await showDashboard(dashboard({ tiles: ['today', 'progress', 'hsk'] }))
    expect(titles()).toEqual([
      ['Today', 'Progress'],
      ['HSK characters', 'Words you can read already'],
    ])
    cleanup()
    await showDashboard(dashboard({ tiles: ALL_TILES.filter((t) => t !== 'milestones') }))
    expect(tile('This week, 30 November – 6 December')!.closest('.dash-row')!.children).toHaveLength(1)
  })

  it('first run: one Get started tile with New character and Import, nothing else', async () => {
    await showDashboard(dashboard({ tiles: ['start'], needs_attention: 1 }))
    expect([...document.querySelectorAll('.dtile')]).toEqual([tile('Get started')])
    expect(
      within(tile('Get started')!)
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['New character', '#/characters/new'],
      ['Import', '#/import'],
    ])
    expect(document.querySelector('.page.dash')!.textContent).not.toMatch(/\b0\b|attention/)
  })

  it('hardest: hanzi, keyword and misses, opening the peek, and "All n" to the list; new this week: two rows, and "+2 more" for the rest', async () => {
    await showDashboard()
    const hard = tile('Hardest characters')!
    expect(hard.querySelector('.char-pick')?.textContent).toBe('二kw24 misses')
    expect(hard.querySelector('.char-pick-key')!.textContent).toBe('kw2')
    expect(within(hard).getByRole('link', { name: 'All 3' }).getAttribute('href')).toBe('#/library/characters?misses=2&group=none&sort=misses&dir=desc')
    expect(tile('New this week')!.querySelectorAll('.wall-cell')).toHaveLength(12)
    const more = within(tile('New this week')!).getByRole('button', { name: 'Show all 14 new characters' })
    expect(more.textContent).toBe('+2 more')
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

  it('this week has no points row; recent sessions are a table', async () => {
    await showDashboard()
    expect([...tile('This week, 30 November – 6 December')!.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['20', '80%', '3.0 s', '10', '2 of 7'])
    expect([...tile('This week, 30 November – 6 December')!.querySelectorAll('dt')].map((d) => d.textContent)).toEqual([
      'Reviews',
      'Recalled',
      'Typical answer',
      'Per active day',
      'Active days',
    ])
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

describe('the parts of a tile', () => {
  it('the week range: one month, across months, across years', () => {
    expect(formatDayRange('2026-12-07', '2026-12-13')).toBe('7–13 December')
    expect(formatDayRange('2026-11-30', '2026-12-06')).toBe('30 November – 6 December')
    expect(formatDayRange('2026-12-28', '2027-01-03')).toBe('28 December 2026 – 3 January 2027')
    // always with the year (What's new)
    expect(formatDateRange('2026-12-23', '2026-12-28')).toBe('23–28 December 2026')
    expect(formatDateRange('2026-11-28', '2026-12-04')).toBe('28 November – 4 December 2026')
    expect(formatDateRange('2026-12-28', '2027-01-04')).toBe('28 December 2026 – 4 January 2027')
    expect(formatDateRange('2026-12-23', '2026-12-23')).toBe('23 December 2026')
  })

  it('every month is named under its first labelled tick', async () => {
    const { monthTicks } = await import('./pages/Dashboard')
    const dates = Array.from({ length: 30 }, (_, i) => {
      const d = new Date(2026, 11, 13 + i, 12)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    })
    const ticks = monthTicks(dates, 7)
    expect(ticks.map((m, i) => (m ? `${dates[i]} ${m}` : null)).filter(Boolean)).toEqual(['2026-12-13 December', '2027-01-03 January'])
    expect(monthTicks(dates.slice(0, 7), 1).filter(Boolean)).toEqual(['December'])
  })
})

describe('the misses filter on Characters', () => {
  const row = (id: number, hanzi: string, misses: number): CharacterRow => ({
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
    status: 'learning',
    misses,
  })

  it('a removable chip "2+ misses, 30 days", sorted by misses, most first', async () => {
    mockFetch((url) => (url === '/api/content/characters' ? [row(1, '一', 2), row(2, '二', 0), row(3, '三', 5)] : []))
    const { default: CharactersPage } = await import('./pages/Characters')
    await show(<CharactersPage params={new URLSearchParams('misses=2&group=none&sort=misses&dir=desc')} />)
    const chip = document.querySelector('.filter-chip-main')!
    expect(chip.textContent).toBe('2+ misses, 30 days')
    expect(
      [...document.querySelectorAll('.glist-row .cell-hanzi, .glist-row [lang="zh-CN"]')]
        .map((e) => e.textContent)
        .filter(Boolean)
        .slice(0, 2),
    ).toEqual(['三', '一'])
    expect(document.body.textContent).not.toContain('二')
    fireEvent.click(screen.getByRole('button', { name: 'Remove the Misses filter' }))
    await act(async () => {
      await tick()
    })
    expect(document.querySelector('.filter-chip')).toBeNull()
    expect(document.body.textContent).toContain('二')
  })
})

describe('Today, the words and the hidden tiles', () => {
  beforeEach(() => {
    vi.resetModules()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("a day of Next N days opens its cards in the side panel; a character's row opens its peek; Esc closes", async () => {
    await showDashboard()
    fireEvent.click(document.querySelector('.fc-hit')!)
    const panel = await waitFor(() => {
      const p = document.querySelector('aside.peek')
      expect(p).not.toBeNull()
      return p as HTMLElement
    })
    await waitFor(() => expect(panel.querySelectorAll('.glist-row')).toHaveLength(2))
    expect(panel.querySelector('.peek-title')!.textContent).toMatch(/^Due today, \d+ \w+ \d{4}$/)
    expect(panel.querySelector('.peek-summary')!.textContent).toBe('2 cards')
    expect(panel.querySelector('.peek-edit')).toBeNull()
    expect(panel.querySelector('.glist-head')).toBeNull() // no groups
    fireEvent.click(panel.querySelector('.glist-row')!)
    await screen.findByText('A scene.')
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('aside.peek')).toBeNull())
  })
})
