/* v0.5 feedback round: rating sounds, the two session phases, Too easy after Incorrect, the summary tiles,
   add rows with Undo, spot editing, the heatmap grid, level sorting, category chips and long names. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HeatDay, IncorrectCard } from './api'
import { canLeave } from './App'
import { heatGrid, Heatmap } from './pages/Dashboard'
import { SettingsProvider } from './settings'
import { MAX_GAIN, playRatingSound, RATING_TONES, resetAudioContext } from './sounds'
import { errorResponse, mockFetch, testSettings, tick, type Call } from './testUtils'

const readCss = () => readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); window.localStorage.clear(); window.location.hash = '' })

// --------------------------------------------------------------------------- Web Audio stand-in
interface FakeNode { kind: 'osc' | 'gain'; freq?: number; start?: number; stop?: number; ramps: [string, number, number][] }
function fakeAudio() {
  const nodes: FakeNode[] = []
  const order: string[] = []
  class FakeContext {
    state = 'running'
    currentTime = 0
    destination = {}
    resume() { return Promise.resolve() }
    createOscillator() {
      const n: FakeNode = { kind: 'osc', ramps: [] }
      nodes.push(n)
      order.push('tone')
      return {
        type: 'sine', frequency: { setValueAtTime: (f: number) => { n.freq = f } },
        connect: () => {}, start: (t: number) => { n.start = t }, stop: (t: number) => { n.stop = t },
      }
    }
    createGain() {
      const n: FakeNode = { kind: 'gain', ramps: [] }
      nodes.push(n)
      const rec = (name: string) => (v: number, t: number) => { n.ramps.push([name, v, t]) }
      return { gain: { setValueAtTime: rec('set'), exponentialRampToValueAtTime: rec('exp'), linearRampToValueAtTime: rec('lin') }, connect: () => {} }
    }
  }
  vi.stubGlobal('AudioContext', FakeContext)
  resetAudioContext()
  return { nodes, order, oscillators: () => nodes.filter((n) => n.kind === 'osc'), gains: () => nodes.filter((n) => n.kind === 'gain') }
}

describe('rating sounds', () => {
  beforeEach(() => resetAudioContext())

  it('each rating has its own pitch, rising from Incorrect to Too easy, 80–150 ms long', () => {
    const lowest = (r: 1 | 2 | 3 | 4) => Math.min(...RATING_TONES[r].map((n) => n.freq))
    expect(lowest(1)).toBeLessThan(lowest(2))
    expect(lowest(2)).toBeLessThan(lowest(3))
    expect(lowest(3)).toBeLessThan(lowest(4))
    const [a, b] = RATING_TONES[1]
    expect(RATING_TONES[1]).toHaveLength(2)
    expect(b.freq).toBeLessThan(a.freq) // a fall
    for (const r of [1, 2, 3, 4] as const) {
      const ms = RATING_TONES[r].reduce((s, n) => s + n.ms, 0)
      expect(ms).toBeGreaterThanOrEqual(80)
      expect(ms).toBeLessThanOrEqual(150)
    }
  })

  it('plays soft notes: the gain rises from silence and falls back to it (no clicks), scaled by the volume', () => {
    const audio = fakeAudio()
    expect(playRatingSound(1, { enabled: true, volume: 40 })).toBe(true)
    expect(audio.oscillators().map((o) => o.freq)).toEqual([262, 196])
    for (const g of audio.gains()) {
      const [set, up, down] = g.ramps
      expect(set[1]).toBeLessThan(0.001)
      expect(up[1]).toBeCloseTo(MAX_GAIN * 0.4)
      expect(up[2]).toBeGreaterThan(set[2]) // a soft attack, not a jump
      expect(down[1]).toBeLessThan(0.001)
    }
  })

  it('plays nothing when off, at volume 0 or with the window hidden', () => {
    const audio = fakeAudio()
    expect(playRatingSound(3, { enabled: false, volume: 40 })).toBe(false)
    expect(playRatingSound(3, { enabled: true, volume: 0 })).toBe(false)
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    expect(playRatingSound(3, { enabled: true, volume: 40 })).toBe(false)
    hidden.mockRestore()
    expect(audio.oscillators()).toHaveLength(0)
  })

  it('Settings → Sound saves On/Off at once and the volume when the slider stops', async () => {
    const { SoundSettings } = await import('./pages/Settings')
    const apply = vi.fn(async () => {})
    const { rerender } = render(<SoundSettings on volume={40} apply={apply} />)
    expect((screen.getByLabelText('Rating sound volume') as HTMLInputElement).value).toBe('40')
    fireEvent.click(screen.getByLabelText('Off'))
    expect(apply).toHaveBeenCalledWith({ rating_sounds: false })
    vi.useFakeTimers()
    fireEvent.change(screen.getByLabelText('Rating sound volume'), { target: { value: '70' } })
    expect(screen.getByText('70%')).toBeTruthy()
    expect(apply).toHaveBeenCalledTimes(1) // not on every step of the slider
    act(() => { vi.advanceTimersByTime(400) })
    expect(apply).toHaveBeenLastCalledWith({ rating_sound_volume: 70 })
    vi.useRealTimers()
    rerender(<SoundSettings on={false} volume={70} apply={apply} />)
    expect((screen.getByLabelText('Rating sound volume') as HTMLInputElement).disabled).toBe(true)
  })
})

// --------------------------------------------------------------------------- review sessions
const button = (r: number, extra: Record<string, unknown> = {}) => ({ rating: r, label: '', interval: `${r} d`, days: r, ...extra })
const card = (id: number, over: Record<string, unknown> = {}) => ({
  card_id: id, kind: 'guest', kind_label: 'Guest', state: 'review', level: 1, prompt: { initial: 'f-' }, quiz: false,
  buttons: [1, 2, 3, 4].map((r) => button(r)), reps: 1, lapses: 0, ...over,
})
const COUNTS = { learning: 0, review: 2, new: 10 }

/** A session whose /next answers come from `script`, one per call (the last one repeats). */
function session(script: unknown[], audio = true) {
  let i = 0
  window.HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve())
  window.HTMLMediaElement.prototype.pause = vi.fn()
  const calls = mockFetch((url, method) => {
    if (url === '/api/sessions' && method === 'POST') return { session_id: 1 }
    if (url === '/api/sessions/1/next') return script[Math.min(i++, script.length - 1)]
    if (url.endsWith('/answer') && url.startsWith('/api/cards/')) return {
      card_id: 1, kind: 'guest', used_by: [], item: { id: 1, initial: 'f-', name: 'Guest F', notes: null, category_label: 'Male' },
      media: audio ? { audio: '/media/a.mp3' } : {},
    }
    if (url === '/api/sessions/1/end') return { reviewed: 3, new_milestones: [] }
    return {}
  })
  return calls
}

async function startSession(over: Record<string, unknown> = {}) {
  const { default: ReviewPage } = await import('./pages/Review')
  render(<SettingsProvider initial={testSettings(over)}><ReviewPage params={new URLSearchParams('mode=due')} /></SettingsProvider>)
  await act(async () => { await tick() })
}
const answers = (calls: Call[]) => calls.filter((c) => c.url === '/api/sessions/1/answer')

describe('two phases: reviews, then new cards', () => {
  it('counts the Reviews phase, stops at a transition, and restarts the counter for new cards', async () => {
    const calls = session([
      { done: false, phase: 'reviews', card: card(1), counts: COUNTS, reviewed: 0, progress: { done: 0, left: 2 } },
      { done: false, phase: 'reviews', card: card(2), counts: COUNTS, reviewed: 1, progress: { done: 1, left: 1 } },
      { done: false, phase: 'reviews', card: null, counts: COUNTS, reviewed: 2, progress: { done: 2, left: 0 },
        transition: { reviewed: 31, seconds: 725, new_cards: 10 } },
      { done: false, phase: 'new', card: card(5, { state: 'new' }), counts: COUNTS, reviewed: 2, progress: { done: 0, left: 10 } },
    ])
    await startSession()
    expect(document.querySelector('.phase-counter')?.textContent).toBe('Reviews1 of 2Level 1')
    expect(screen.getByRole('progressbar').getAttribute('aria-label')).toBe('Reviews progress')
    fireEvent.keyDown(window, { key: 'Enter' })
    await act(async () => { fireEvent.keyDown(window, { key: '3' }) })
    expect(document.querySelector('.phase-counter')?.textContent).toBe('Reviews2 of 2Level 1')
    fireEvent.keyDown(window, { key: 'Enter' })
    await act(async () => { fireEvent.keyDown(window, { key: '3' }) })

    // the transition: nothing starts by itself
    const region = await screen.findByRole('region', { name: 'Reviews done' })
    expect(within(region).getByText('31 cards in 12 min')).toBeTruthy()
    expect(within(region).getByRole('button', { name: /Start 10 new cards/ })).toBeTruthy()
    expect(within(region).getByRole('button', { name: /Finish session/ })).toBeTruthy()
    await act(async () => { await tick(50) })
    expect(calls.some((c) => c.url === '/api/sessions/1/phase')).toBe(false)

    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }) })
    await act(async () => { await tick() })
    expect(calls.find((c) => c.url === '/api/sessions/1/phase')?.body).toEqual({ phase: 'new' })
    expect(document.querySelector('.phase-counter')?.textContent).toBe('New cards1 of 10Level 1')
  })

  it('Esc on the transition screen finishes the session', async () => {
    const calls = session([
      { done: false, phase: 'reviews', card: null, counts: COUNTS, reviewed: 5, progress: { done: 5, left: 0 },
        transition: { reviewed: 5, seconds: 30, new_cards: 3 } },
    ])
    await startSession()
    expect(screen.getByText('5 cards in under a minute')).toBeTruthy()
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }) })
    expect(calls.some((c) => c.url === '/api/sessions/1/end')).toBe(true)
    expect(calls.some((c) => c.url === '/api/sessions/1/phase')).toBe(false)
  })

  it('a session without due cards starts in the New cards phase, with that label', async () => {
    session([{ done: false, phase: 'new', card: card(5, { state: 'new' }), counts: { learning: 0, review: 0, new: 3 }, reviewed: 0, progress: { done: 0, left: 3 } }])
    await startSession()
    expect(document.querySelector('.phase-counter')?.textContent).toBe('New cards1 of 3Level 1')
    expect(screen.queryByRole('region', { name: 'Reviews done' })).toBeNull()
  })

  it('a session without new cards ends after Reviews', async () => {
    session([
      { done: false, phase: 'reviews', card: card(1), counts: { learning: 0, review: 1, new: 0 }, reviewed: 0, progress: { done: 0, left: 1 } },
      { done: true, phase: 'reviews', counts: { learning: 0, review: 0, new: 0 }, reviewed: 1, progress: { done: 1, left: 0 } },
    ])
    await startSession()
    fireEvent.keyDown(window, { key: 'Enter' })
    await act(async () => { fireEvent.keyDown(window, { key: '3' }) })
    expect(await screen.findByText('All done for now')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Reviews done' })).toBeNull()
  })
})

describe('rating: sound and Too easy after Incorrect', () => {
  const first = { done: false, phase: 'reviews', counts: COUNTS, reviewed: 0, progress: { done: 0, left: 2 } }

  it('rating stops the character audio, then plays the tone', async () => {
    const audio = fakeAudio()
    const calls = session([{ ...first, card: card(1) }, { ...first, card: card(2) }])
    window.HTMLMediaElement.prototype.pause = vi.fn(() => { audio.order.push('pause') })
    await startSession({ rating_sounds: true, rating_sound_volume: 40 })
    fireEvent.keyDown(window, { key: 'Enter' })
    await act(async () => { await tick() }) // the answer side (with its audio) has arrived
    await act(async () => { fireEvent.keyDown(window, { key: '2' }) })
    expect(answers(calls)).toHaveLength(1)
    expect(audio.oscillators().map((o) => o.freq)).toEqual(RATING_TONES[2].map((n) => n.freq))
    expect(audio.order.indexOf('pause')).toBeGreaterThanOrEqual(0)
    expect(audio.order.indexOf('pause')).toBeLessThan(audio.order.indexOf('tone'))
  })

  it('with rating sounds off nothing plays', async () => {
    const audio = fakeAudio()
    session([{ ...first, card: card(1) }])
    await startSession({ rating_sounds: false })
    fireEvent.keyDown(window, { key: 'Enter' })
    await act(async () => { fireEvent.keyDown(window, { key: '3' }) })
    expect(audio.oscillators()).toHaveLength(0)
  })

  it('Too easy is greyed after Incorrect, its reason in place of the interval; key 4 and a click shake it, say why and save nothing', async () => {
    const reason = 'Not after Incorrect'
    const why = "Too easy isn't available after Incorrect on this card in this session. Choose 1–3."
    const blocked = card(1, { buttons: [button(1), button(2), button(3), button(4, { disabled: true, reason })] })
    const calls = session([{ ...first, card: blocked }])
    await startSession()
    fireEvent.keyDown(window, { key: 'Enter' })
    const four = document.querySelector('.rate-4') as HTMLButtonElement
    expect(four.getAttribute('aria-disabled')).toBe('true')
    expect(four.getAttribute('title')).toBe(why)
    expect(four.className).toContain('is-disabled')
    expect(four.textContent).toBe(`Too easy${reason}4`) // its label and key stay, the reason replaces the interval
    expect([...document.querySelectorAll('.rating-buttons .rate')].map((b) => b.className.match(/rate-(\d)/)![1])).toEqual(['1', '2', '3', '4'])
    const line = document.querySelector('.rate-refusal')!
    expect(line.getAttribute('aria-live')).toBe('polite')
    expect(line.textContent).toBe('')
    await act(async () => { fireEvent.keyDown(window, { key: '4' }) })
    expect(four.className).toMatch(/is-shaking shake-a/)
    expect(line.textContent).toBe(why)
    await act(async () => { fireEvent.click(four) })
    expect(four.className).toMatch(/is-shaking shake-b/) // a second press shakes it again
    expect(document.querySelectorAll('.rate-refusal')).toHaveLength(1)
    expect(answers(calls)).toHaveLength(0)
    await act(async () => { fireEvent.keyDown(window, { key: '3' }) }) // the other ratings still work
    expect(answers(calls).map((c) => c.body.rating)).toEqual([3])
  })
})

// --------------------------------------------------------------------------- session summary
const tile = (id: number, over: Partial<IncorrectCard> = {}): IncorrectCard => ({
  card_id: id, kind: 'scene_read', label: '土 Soil', display: '土', name: 'Soil', incorrect_count: 1, first_incorrect_at: '2026-12-06T10:00:00+00:00',
  character_id: 1, guest_id: null, place_id: null, object_id: null, word_id: null, ...over,
})
const SUMMARY = {
  session_id: 4, filter: {}, reviewed: 12, unique_cards: 10, counts: { 1: 3, 2: 1, 3: 7, 4: 1 }, points: 30, seconds: 600,
  avg_think_seconds: 3.1, started_at: '2026-12-06T10:00:00+00:00', ended_at: null,
  phases: [] as unknown[],
}
const SUMMARY_PHASES = [
  { phase: 'reviews', reviewed: 8, unique_cards: 7, counts: { 1: 2, 2: 1, 3: 5, 4: 0 }, points: 18, seconds: 420 },
  { phase: 'new', reviewed: 4, unique_cards: 3, counts: { 1: 1, 2: 0, 3: 2, 4: 1 }, points: 12, seconds: 150 },
]
SUMMARY.phases = SUMMARY_PHASES

async function renderSummary(incorrect: IncorrectCard[], over: Partial<typeof SUMMARY> = {}) {
  mockFetch((url) => (url === '/api/sessions/4/summary' ? { ...SUMMARY, ...over, incorrect_cards: incorrect }
    : url.startsWith('/api/cards/') ? { label: '土 Soil', card: { kind: 'scene_read', state: 'review', reps: 2, lapses: 1, ease: 2.3, interval_days: 1, due_at: null, suspended: 0 }, history: [] }
      : {}))
  const { default: SummaryPage } = await import('./pages/Summary')
  render(<SettingsProvider initial={testSettings()}><SummaryPage id={4} /></SettingsProvider>)
  await screen.findByText('Session summary')
}

describe('session summary', () => {
  it('the rating tiles once, for the whole session, and the phases in one small table', async () => {
    await renderSummary([])
    expect(document.querySelectorAll('.rating-breakdown')).toHaveLength(1)
    const table = within(screen.getByRole('region', { name: 'By phase' })).getByRole('table')
    const cells = (name: string) => within(within(table).getByRole('row', { name: new RegExp(`^${name}`) }))
      .getAllByRole('cell').map((c) => c.textContent)
    // Incorrect, Too hard, Good, Too easy, cards, recalled, time (no points)
    expect(cells('Reviews')).toEqual(['2', '1', '5', '0', '7', '75%', '7:00'])
    expect(cells('New cards')).toEqual(['1', '0', '2', '1', '3', '75%', '2:30'])
    expect(document.body.textContent).not.toMatch(/point/i)
  })

  it('a session with one phase has no phase table', async () => {
    await renderSummary([], { phases: [SUMMARY_PHASES[0]] })
    expect(screen.queryByRole('region', { name: 'By phase' })).toBeNull()
  })

  it('one short line when nothing was rated Incorrect', async () => {
    await renderSummary([])
    expect(screen.getByText('No cards rated Incorrect. Nice.')).toBeTruthy()
    expect(document.querySelector('.incorrect-grid')).toBeNull()
  })

  it('cards rated Incorrect as tiles, most missed first: key, name, type, count, Edit and History', async () => {
    await renderSummary([
      tile(3, { incorrect_count: 2 }),
      tile(8, { kind: 'guest', display: 'f-', name: 'Guest F', character_id: null, guest_id: 2 }),
    ])
    const tiles = [...document.querySelectorAll('.incorrect-tile')] as HTMLElement[]
    expect(tiles).toHaveLength(2)
    expect(tiles[0].querySelector('.it-key')?.textContent).toBe('土')
    expect(tiles[0].querySelector('.it-count')?.textContent).toBe('×2')
    expect(tiles[0].querySelector('.it-kind')?.textContent).toBe('Scene (read)')
    expect(within(tiles[0]).getByRole('link', { name: 'Edit' }).getAttribute('href')).toBe('#/characters/1')
    expect(within(tiles[1]).getByRole('link', { name: 'Edit' }).getAttribute('href')).toBe('#/library/guests?highlight=2')
    await act(async () => { fireEvent.click(within(tiles[0]).getByRole('button', { name: 'History' })) })
    expect(await screen.findByRole('dialog', { name: 'Card history' })).toBeTruthy()
  })

  it('Edit goes to the right editor for every card type', async () => {
    const { editHref } = await import('./pages/Summary')
    const none = { character_id: null, guest_id: null, place_id: null, object_id: null, word_id: null }
    expect(editHref(tile(1, { ...none, word_id: 4 }))).toBe('#/words/4')
    expect(editHref(tile(1, { ...none, place_id: 5 }))).toBe('#/places/5')
    expect(editHref(tile(1, { ...none, object_id: 6 }))).toBe('#/library/objects?highlight=6')
  })

  it('the milestone uses the plain card surface: no accent stripe', async () => {
    sessionStorage.setItem('ziying-new-milestones', JSON.stringify([{ key: 'streak-7', title: '7-day streak', reached_at: '', dismissed: false }]))
    await renderSummary([])
    const box = document.querySelector('.milestone-toast') as HTMLElement
    expect(box.textContent).toContain('7-day streak')
    expect(box.querySelector('.milestone-icon svg')).not.toBeNull()
    const css = readCss()
    const rule = css.match(/\.milestone-toast \{[^}]*\}/)![0]
    expect(rule).not.toMatch(/border-left|accent/)
    expect(rule).toContain('var(--surface)')
  })
})

// --------------------------------------------------------------------------- add rows
const OBJ = (id: number, glyph: string, meaning: string, level: number | null) => ({
  id, glyph, meaning, notes: null, level, level_effective: level, level_from_characters: null, missing: [], stroke_gif_path: null,
  has_stroke_data: null, used_by: 0, card_id: id, card_state: 'new', card_suspended: 0,
})

async function renderWithToasts(page: React.ReactNode) {
  const { default: ToastHost } = await import('./components/Toast')
  render(<SettingsProvider initial={testSettings()}>{page}<ToastHost /></SettingsProvider>)
  await act(async () => { await tick() })
}

describe('adding from a list', () => {
  const cases = [
    {
      name: 'objects', path: '/api/content/objects', page: async () => { const { default: P } = await import('./pages/Objects'); return <P params={new URLSearchParams()} /> },
      fill: { Glyph: '冫', Meaning: 'Ice', Level: '3' }, created: OBJ(9, '冫', 'Ice', 3), toast: 'Object 冫 Ice added',
      button: /Add object/, dupField: 'glyph', dupLabel: 'Glyph', rows: [OBJ(1, '口', 'Mouth', 1)],
    },
    {
      name: 'guests', path: '/api/content/guests', page: async () => { const { default: P } = await import('./pages/Guests'); return <P params={new URLSearchParams()} /> },
      fill: { Initial: 'f-', Name: 'Guest F', Category: 'male', Level: '2' },
      created: { id: 9, initial: 'f-', name: 'Guest F', category: 'male', notes: null, level: 2, level_effective: 2, missing: [], used_by: 0 },
      toast: 'Guest f- Guest F added', button: /Add guest/, dupField: 'initial', dupLabel: 'Initial', rows: [],
    },
    {
      name: 'places', path: '/api/content/places', page: async () => { const { default: P } = await import('./pages/Places'); return <P params={new URLSearchParams()} /> },
      fill: { Final: '-ei', Name: 'Place EI', Level: '1' },
      created: { id: 9, final: '-ei', name: 'Place EI', notes: null, level: 1, level_effective: 1, missing: [], spots: [] },
      toast: 'Place -ei Place EI added', button: /Add place/, dupField: 'final', dupLabel: 'Final', rows: [],
    },
    {
      name: 'words', path: '/api/content/words', page: async () => { const { default: P } = await import('./pages/Words'); return <P params={new URLSearchParams()} /> },
      fill: { Word: '人口', Pinyin: 'rénkǒu', Meaning: 'Population', Level: '4' },
      created: { id: 9, text: '人口', pinyin: 'rénkǒu', meaning: 'Population', level: 4, chars: [], status: 'locked', card: null, locked: true },
      toast: 'Word 人口 Population added', button: /Add word/, dupField: 'text', dupLabel: 'Word', rows: [],
    },
  ]

  for (const c of cases) {
    it(`${c.name}: the row is cleared (level too), focus goes back, a toast confirms with Undo`, async () => {
      let list: unknown[] = [...c.rows]
      const calls = mockFetch((url, method) => {
        if (url === c.path && method === 'POST') { list = [...list, c.created]; return c.created }
        if (url === `${c.path}/9` && method === 'DELETE') { list = list.filter((r: any) => r.id !== 9); return { deleted: 9 } }
        if (url === c.path) return list
        if (url.startsWith('/api/words/dictionary')) return { available: true, entries: [] }
        return {}
      })
      await renderWithToasts(await c.page())
      const form = screen.getByRole('form', { name: new RegExp(`Add an? ${c.name.slice(0, -1)}`, 'i') })
      for (const [label, value] of Object.entries(c.fill)) fireEvent.change(within(form).getByLabelText(label), { target: { value } })
      await act(async () => { fireEvent.click(within(form).getByRole('button', { name: c.button })) })
      await act(async () => { await tick() })
      expect(calls.find((x) => x.url === c.path && x.method === 'POST')?.body).toMatchObject({ level: Number(c.fill.Level) })
      for (const label of Object.keys(c.fill)) expect((within(form).getByLabelText(label) as HTMLInputElement).value).toBe('')
      expect(document.activeElement).toBe(within(form).getByLabelText(Object.keys(c.fill)[0]))
      expect(document.querySelector('.toast-title')?.textContent).toBe(c.toast)
      expect(document.querySelector('.is-new')).not.toBeNull() // the new row, highlighted
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo' })) })
      await act(async () => { await tick() })
      expect(calls.some((x) => x.url === `${c.path}/9` && x.method === 'DELETE')).toBe(true)
      expect(document.querySelector('.toast-box:last-child .toast-title')?.textContent).toBe(`${c.toast.replace(/ added$/, '')} removed again`)
    })

    it(`${c.name}: an error stays under the field that caused it, with the values kept`, async () => {
      mockFetch((url, method) => {
        if (url === c.path && method === 'POST') return errorResponse(409, { detail: 'That key already exists', field: c.dupField })
        if (url === c.path) return c.rows
        if (url.startsWith('/api/words/dictionary')) return { available: true, entries: [] }
        return {}
      })
      await renderWithToasts(await c.page())
      const form = screen.getByRole('form', { name: new RegExp(`Add an? ${c.name.slice(0, -1)}`, 'i') })
      for (const [label, value] of Object.entries(c.fill)) fireEvent.change(within(form).getByLabelText(label), { target: { value } })
      await act(async () => { fireEvent.click(within(form).getByRole('button', { name: c.button })) })
      const input = within(form).getByLabelText(c.dupLabel) as HTMLInputElement
      expect(input.getAttribute('aria-invalid')).toBe('true')
      const err = document.getElementById(input.getAttribute('aria-describedby')!)!
      expect(err.textContent).toBe('That key already exists')
      expect(input.closest('.add-field')?.contains(err)).toBe(true)
      for (const [label, value] of Object.entries(c.fill)) expect((within(form).getByLabelText(label) as HTMLInputElement).value).toBe(value)
    })
  }

  it('a missing meaning is shown under the meaning', async () => {
    mockFetch((url, method) => (url === '/api/content/objects' && method === 'POST'
      ? errorResponse(400, { detail: 'object 冫: meaning is missing', missing: ['meaning'], problems: ['Meaning is missing'] })
      : url === '/api/content/objects' ? [] : {}))
    const { default: ObjectsPage } = await import('./pages/Objects')
    await renderWithToasts(<ObjectsPage params={new URLSearchParams()} />)
    fireEvent.change(screen.getByLabelText('Glyph'), { target: { value: '冫' } })
    fireEvent.change(screen.getByLabelText('Meaning'), { target: { value: ' x' } })
    await act(async () => { fireEvent.submit(screen.getByRole('form', { name: /Add an object/i })) })
    expect(screen.getByLabelText('Meaning').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('alert').textContent).toBe('Meaning is missing')
  })
})

// --------------------------------------------------------------------------- spots
const PLACE = {
  id: 3, final: '-ei', name: 'Place EI', notes: null, level: 1, level_effective: 1, missing: [], card_suspended: 0, used_by: [],
  spots: [1, 2, 3, 4, 5].map((t) => ({ id: t, place_id: 3, tone: t, name: t === 1 ? 'Gate' : null, notes: null, characters: [] })),
}

describe('editing the spots of a place', () => {
  async function renderPlace() {
    const calls = mockFetch((url) => (url === '/api/content/places/3' ? PLACE : url === '/api/content/places/3/spots' ? { spots: PLACE.spots } : {}))
    const { PlaceDetail } = await import('./pages/Places')
    await renderWithToasts(<PlaceDetail id={3} />)
    await screen.findByText('Gate')
    return calls
  }
  const puts = (calls: Call[]) => calls.filter((c) => c.method === 'PUT')

  it('is read only until Edit spots', async () => {
    await renderPlace()
    expect(screen.queryByLabelText(/Name of the spot/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    expect(screen.getAllByLabelText(/Name of the spot/)).toHaveLength(5)
  })

  it('typing saves nothing; Save stores all five at once and returns to read only', async () => {
    const calls = await renderPlace()
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    const names = screen.getAllByLabelText(/Name of the spot/) as HTMLInputElement[]
    fireEvent.change(names[1], { target: { value: 'Hall' } })
    fireEvent.blur(names[1])
    await act(async () => { await tick(50) })
    expect(puts(calls)).toHaveLength(0) // no autosave
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save spots' })) })
    await act(async () => { await tick() })
    const put = puts(calls)
    expect(put).toHaveLength(1)
    expect(put[0].url).toBe('/api/content/places/3/spots')
    expect(put[0].body.spots).toHaveLength(5)
    expect(put[0].body.spots[1]).toEqual({ tone: 2, name: 'Hall', notes: '' })
    expect(screen.queryByLabelText(/Name of the spot/)).toBeNull()
    expect(document.querySelector('.toast-title')?.textContent).toBe('Spots of -ei saved')
  })

  it('Ctrl+Enter saves, Esc and Cancel discard', async () => {
    const calls = await renderPlace()
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    fireEvent.change(screen.getAllByLabelText(/Name of the spot/)[2], { target: { value: 'Yard' } })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByLabelText(/Name of the spot/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    expect((screen.getAllByLabelText(/Name of the spot/)[2] as HTMLInputElement).value).toBe('') // discarded
    fireEvent.change(screen.getAllByLabelText(/Name of the spot/)[2], { target: { value: 'Yard' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(puts(calls)).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    fireEvent.change(screen.getAllByLabelText(/Name of the spot/)[2], { target: { value: 'Yard' } })
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true }) })
    expect(puts(calls)).toHaveLength(1)
  })

  it('leaving with unsaved changes asks first', async () => {
    await renderPlace()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    expect(canLeave()).toBe(true) // nothing changed yet
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    expect(canLeave()).toBe(true) // edit mode alone is not a change
    fireEvent.change(screen.getAllByLabelText(/Name of the spot/)[0], { target: { value: 'Gate 2' } })
    expect(canLeave()).toBe(false)
    expect(confirm).toHaveBeenCalledTimes(1)
    confirm.mockReturnValue(true)
    expect(canLeave()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    confirm.mockClear()
    expect(canLeave()).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('a failed save keeps the edits and shows why', async () => {
    mockFetch((url, method) => (url === '/api/content/places/3/spots' && method === 'PUT'
      ? errorResponse(400, { detail: 'Tone 1: This spot needs a name: 2 character(s) are set at it' })
      : url === '/api/content/places/3' ? PLACE : {}))
    const { PlaceDetail } = await import('./pages/Places')
    await renderWithToasts(<PlaceDetail id={3} />)
    await screen.findByText('Gate')
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    fireEvent.change(screen.getAllByLabelText(/Name of the spot/)[0], { target: { value: '' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save spots' })) })
    expect(screen.getByRole('alert').textContent).toMatch(/^Tone 1:/)
    expect(screen.getAllByLabelText(/Name of the spot/)).toHaveLength(5)
  })
})

// --------------------------------------------------------------------------- heatmap
function days(lastIso: string, n: number): HeatDay[] {
  const last = new Date(`${lastIso}T12:00:00`)
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(last)
    d.setDate(last.getDate() - (n - 1 - i))
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return { date: iso, count: i % 3, points: i % 5 }
  })
}

describe('activity heatmap', () => {
  it('is always 16 weeks of 7 days, Monday first, whatever today is and however much data there is', () => {
    for (const today of ['2026-12-07', '2026-12-09', '2026-12-13']) { // Monday, Wednesday, Sunday
      for (const n of [1, 30, 108, 112, 140]) {
        const g = heatGrid(days(today, n))
        expect(g.weeks).toHaveLength(16)
        for (const w of g.weeks) {
          expect(w.days).toHaveLength(7)
          expect(new Date(`${w.start}T12:00:00`).getDay()).toBe(1) // Monday
        }
        const last = g.weeks[15].days
        const dow = (new Date(`${today}T12:00:00`).getDay() + 6) % 7
        expect(last[dow]?.date).toBe(today)
        expect(last.slice(dow + 1).every((d) => d === null)).toBe(true) // after today: empty
      }
    }
  })

  it('names whole months over their first week, with weekday labels Mon, Wed, Fri', () => {
    const g = heatGrid(days('2026-12-12', 109))
    const named = g.months.filter(Boolean)
    expect(named).toEqual(expect.arrayContaining(['September', 'October', 'November', 'December']))
    for (const m of named) expect(m!.length).toBeGreaterThan(3) // never "Sep" or "Dec"
    render(<SettingsProvider initial={testSettings()}><Heatmap days={days('2026-12-12', 109)} /></SettingsProvider>)
    expect(document.querySelectorAll('.heat-col')).toHaveLength(16)
    expect(document.querySelectorAll('.heatmap .heat')).toHaveLength(112)
    expect(document.querySelectorAll('.heatmap .heat.out')).toHaveLength(112 - 109)
    expect([...document.querySelectorAll('.heat-day')].map((e) => e.textContent).filter(Boolean)).toEqual(['Mon', 'Wed', 'Fri'])
    expect(screen.getByLabelText(/Saturday 12 December 2026/)).toBeTruthy() // full month names in the tooltips too
  })
})

// --------------------------------------------------------------------------- level sort
describe('sorting by level', () => {
  it('sorts both ways, empty values last, keeping the earlier order among equals', async () => {
    const { compare } = await import('./listState')
    const rows = [{ k: 'a', l: 2 }, { k: 'b', l: 1 }, { k: 'c', l: 2 }, { k: 'd', l: null }, { k: 'e', l: 1 }]
    expect([...rows].sort((x, y) => compare(x.l, y.l, 'asc')).map((r) => r.k)).toEqual(['b', 'e', 'a', 'c', 'd'])
    expect([...rows].sort((x, y) => compare(x.l, y.l, 'desc')).map((r) => r.k)).toEqual(['a', 'c', 'b', 'e', 'd'])
  })

  it('Display sets the sort direction and grouping; both go into the address and come back from it', async () => {
    mockFetch((url) => (url === '/api/content/objects' ? [OBJ(1, '口', 'Mouth', 1), OBJ(2, '冫', 'Ice', 2), OBJ(3, '乙', 'Second', 2)] : {}))
    const { default: ObjectsPage } = await import('./pages/Objects')
    const shownGlyphs = () => [...document.querySelectorAll('.glist-row .cell-hanzi')].map((td) => td.textContent)
    const groupTitles = () => [...document.querySelectorAll('.glist-head .glist-label')].map((r) => r.textContent)
    window.history.replaceState(null, '', '#/library/objects')
    await renderWithToasts(<ObjectsPage params={new URLSearchParams()} />)
    expect(groupTitles()).toEqual(['Level 1', 'Level 2'])
    fireEvent.click(screen.getByRole('button', { name: /Display/ }))
    fireEvent.click(screen.getByRole('button', { name: /Ascending/ }))
    expect(groupTitles()).toEqual(['Level 2', 'Level 1'])
    expect(shownGlyphs()).toEqual(['冫', '乙', '口'])
    expect(window.location.hash).toBe('#/library/objects?dir=desc')
    fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'none' } })
    expect(groupTitles()).toEqual([])
    expect(window.location.hash).toBe('#/library/objects?group=none&dir=desc')
    cleanup()
    // a reload: the same view from the address
    await renderWithToasts(<ObjectsPage params={new URLSearchParams('group=none&dir=desc')} />)
    expect(groupTitles()).toEqual([])
    expect(shownGlyphs()).toEqual(['冫', '乙', '口'])
  })
})

// --------------------------------------------------------------------------- create guest, long names
describe('creating a guest from the character editor', () => {
  it('the category is a group of chips; the chosen one is marked with theme tokens', async () => {
    const { CreateGuestDialog } = await import('./components/Pickers')
    render(<SettingsProvider initial={testSettings()}><CreateGuestDialog text="f-" onClose={() => {}} onCreated={() => {}} /></SettingsProvider>)
    const group = screen.getByRole('radiogroup', { name: 'Category' })
    expect(within(group).getAllByRole('radio')).toHaveLength(4)
    fireEvent.click(within(group).getByLabelText('Fictional'))
    expect(within(group).getByLabelText('Fictional').closest('.chip-opt')?.className).toContain('on')
    expect(within(group).getByLabelText('Male').closest('.chip-opt')?.className).not.toContain('on')
    const css = readCss()
    const rule = css.match(/\.chip-opt\.on \{[^}]*\}/)![0]
    expect(rule).toContain('var(--accent-soft)')
    expect(rule).toContain('var(--accent)')
    expect(rule).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i) // no fixed colour
  })
})

describe('a long place name in the picker', () => {
  it('stays on one line with the full name in the tooltip', async () => {
    const { EntityPicker } = await import('./components/Pickers')
    const name = 'A very long place name that goes on and on for sixty chars!!'
    expect(name).toHaveLength(60)
    const value = { id: 1, key: '-ei', name, level: 1, rank: 0, category: null, category_label: null, label: `-ei ${name}` }
    render(<SettingsProvider initial={testSettings()}><EntityPicker type="place" value={value} onChange={() => {}} /></SettingsProvider>)
    const btn = screen.getByRole('button', { name: /Place: -ei A very long/ })
    expect(btn.getAttribute('title')).toBe(`-ei ${name}`)
    expect(btn.querySelector('.picked-text')).not.toBeNull()
    const css = readCss()
    expect(css).toMatch(/\.combo-picked \.picked-text \{[^}]*text-overflow: ellipsis[^}]*white-space: nowrap/)
    expect(css).toMatch(/\.spot-preview \{[^}]*min-height/)
  })
})

describe('Group by', () => {
  it('says None, not Nothing, in every list', async () => {
    const sources = import.meta.glob('./pages/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    for (const [file, src] of Object.entries(sources)) {
      expect(src.includes("['none', 'Nothing']"), file).toBe(false)
      if (src.includes('GroupBySelect value')) expect(src, file).toContain("['none', 'None']")
    }
  })
})

