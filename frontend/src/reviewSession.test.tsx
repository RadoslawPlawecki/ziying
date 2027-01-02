/* Rating sounds, the two session phases, Too easy after Incorrect, the summary tiles,
   add rows with Undo, spot editing, the heatmap grid, level sorting, category chips and long names. */
import { choose } from './testSelect'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HeatDay, IncorrectCard } from './api'
import { canLeave } from './App'
import { heatGrid, Heatmap } from './pages/Dashboard'
import { SettingsProvider } from './settings'
import { MAX_GAIN, playRatingSound, RATING_TONES, resetAudioContext } from './sounds'
import { errorResponse, mockFetch, testSettings, tick, type Call } from './testUtils'
import { readCss } from './testSources'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  window.localStorage.clear()
  window.location.hash = ''
})

// --------------------------------------------------------------------------- Web Audio stand-in
interface FakeNode {
  kind: 'osc' | 'gain'
  freq?: number
  start?: number
  stop?: number
  ramps: [string, number, number][]
}
function fakeAudio() {
  const nodes: FakeNode[] = []
  const order: string[] = []
  class FakeContext {
    state = 'running'
    currentTime = 0
    destination = {}
    resume() {
      return Promise.resolve()
    }
    createOscillator() {
      const n: FakeNode = { kind: 'osc', ramps: [] }
      nodes.push(n)
      order.push('tone')
      return {
        type: 'sine',
        frequency: {
          setValueAtTime: (f: number) => {
            n.freq = f
          },
        },
        connect: () => {},
        start: (t: number) => {
          n.start = t
        },
        stop: (t: number) => {
          n.stop = t
        },
      }
    }
    createGain() {
      const n: FakeNode = { kind: 'gain', ramps: [] }
      nodes.push(n)
      const rec = (name: string) => (v: number, t: number) => {
        n.ramps.push([name, v, t])
      }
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
    fireEvent.click(screen.getByRole('radio', { name: 'Off' }))
    expect(apply).toHaveBeenCalledWith({ rating_sounds: false })
    vi.useFakeTimers()
    fireEvent.change(screen.getByLabelText('Rating sound volume'), { target: { value: '70' } })
    expect(screen.getByText('70%')).toBeTruthy()
    expect(apply).toHaveBeenCalledTimes(1) // not on every step of the slider
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(apply).toHaveBeenLastCalledWith({ rating_sound_volume: 70 })
    vi.useRealTimers()
    rerender(<SoundSettings on={false} volume={70} apply={apply} />)
    expect((screen.getByLabelText('Rating sound volume') as HTMLInputElement).disabled).toBe(true)
  })

  it('Settings → Sound: a volume set right before leaving is saved all the same, once', async () => {
    const { SoundSettings } = await import('./pages/Settings')
    const apply = vi.fn(async () => {})
    vi.useFakeTimers()
    const { unmount } = render(<SoundSettings on volume={40} apply={apply} />)
    fireEvent.change(screen.getByLabelText('Rating sound volume'), { target: { value: '70' } })
    unmount()
    act(() => {
      vi.advanceTimersByTime(400)
    })
    vi.useRealTimers()
    expect(apply.mock.calls).toEqual([[{ rating_sound_volume: 70 }]])
  })
})

// --------------------------------------------------------------------------- review sessions
const button = (r: number, extra: Record<string, unknown> = {}) => ({ rating: r, label: '', days: r, seconds: null, ...extra })
const card = (id: number, over: Record<string, unknown> = {}) => ({
  card_id: id,
  kind: 'guest',
  kind_label: 'Guest',
  state: 'review',
  level: 1,
  prompt: { initial: 'f-' },
  quiz: false,
  buttons: [1, 2, 3, 4].map((r) => button(r)),
  reps: 1,
  lapses: 0,
  ...over,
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
    if (url.endsWith('/answer') && url.startsWith('/api/cards/'))
      return {
        card_id: 1,
        kind: 'guest',
        used_by: [],
        item: { id: 1, initial: 'f-', name: 'Guest F', notes: null, category: 'Neighbours' },
        media: audio ? { audio: '/media/a.mp3' } : {},
      }
    if (url === '/api/sessions/1/answer') return { days: 13, seconds: null, due_at: '2027-01-28T03:00:00+00:00', title: 'f- Guest F' }
    if (url === '/api/sessions/1/end') return { reviewed: 3, new_milestones: [] }
    if (url === '/api/sessions/1/undo') return { card: card(1, { prompt: { initial: 'l-' } }) }
    return {}
  })
  return calls
}

async function startSession(over: Record<string, unknown> = {}) {
  const { default: ReviewPage } = await import('./pages/Review')
  render(
    <SettingsProvider initial={testSettings(over)}>
      <ReviewPage params={new URLSearchParams('mode=due')} />
    </SettingsProvider>,
  )
  await act(async () => {
    await tick()
  })
}
const answers = (calls: Call[]) => calls.filter((c) => c.url === '/api/sessions/1/answer')

describe('two phases: reviews, then new cards', () => {
  it('counts the Reviews phase, stops at a transition, and restarts the counter for new cards', async () => {
    const calls = session([
      { done: false, phase: 'reviews', card: card(1), counts: COUNTS, reviewed: 0, progress: { done: 0, left: 2 } },
      { done: false, phase: 'reviews', card: card(2), counts: COUNTS, reviewed: 1, progress: { done: 1, left: 1 } },
      {
        done: false,
        phase: 'reviews',
        card: null,
        counts: COUNTS,
        reviewed: 2,
        progress: { done: 2, left: 0 },
        transition: { reviewed: 31, seconds: 725, new_cards: 10 },
      },
      { done: false, phase: 'new', card: card(5, { state: 'new' }), counts: COUNTS, reviewed: 2, progress: { done: 0, left: 10 } },
    ])
    await startSession()
    expect(document.querySelector('.phase-counter')?.textContent).toBe('Reviews1 of 2Level 1')
    expect(screen.getByRole('progressbar').getAttribute('aria-label')).toBe('Reviews progress')
    fireEvent.keyDown(window, { key: 'Enter' })
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    })
    expect(document.querySelector('.phase-counter')?.textContent).toBe('Reviews2 of 2Level 1')
    fireEvent.keyDown(window, { key: 'Enter' })
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    })

    // the transition: nothing starts by itself
    const region = await screen.findByRole('region', { name: 'Reviews done' })
    expect(within(region).getByText('31 cards in 12 min')).toBeTruthy()
    expect(within(region).getByRole('button', { name: /Start 10 new cards/ })).toBeTruthy()
    expect(within(region).getByRole('button', { name: /Finish session/ })).toBeTruthy()
    await act(async () => {
      await tick(50)
    })
    expect(calls.some((c) => c.url === '/api/sessions/1/phase')).toBe(false)

    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter' })
    })
    await act(async () => {
      await tick()
    })
    expect(calls.find((c) => c.url === '/api/sessions/1/phase')?.body).toEqual({ phase: 'new' })
    expect(document.querySelector('.phase-counter')?.textContent).toBe('New cards1 of 10Level 1')
  })

  it('Undo shows the card that was undone, whatever the queue has next', async () => {
    const next = card(2, { prompt: { initial: 'h-' } })
    const calls = session([
      { done: false, phase: 'reviews', card: card(1, { prompt: { initial: 'l-' } }), counts: COUNTS, reviewed: 0, progress: { done: 0, left: 2 } },
      { done: false, phase: 'reviews', card: next, counts: COUNTS, reviewed: 1, progress: { done: 1, left: 1 } },
      { done: false, phase: 'reviews', card: next, counts: COUNTS, reviewed: 0, progress: { done: 0, left: 2 } },
    ])
    await startSession()
    fireEvent.keyDown(window, { key: 'Enter' })
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    })
    expect(document.querySelector('.review-body')?.textContent).toContain('h-')
    await act(async () => {
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    })
    await act(async () => {
      await tick()
    })
    expect(calls.filter((c) => c.url === '/api/sessions/1/undo')).toHaveLength(1)
    expect(document.querySelector('.review-body')?.textContent).toContain('l-')
    expect(document.querySelector('.review-body')?.textContent).not.toContain('h-')
    expect(document.querySelector('.phase-counter')?.textContent).toBe('Reviews1 of 2Level 1')
  })

  it('Esc on the transition screen finishes the session', async () => {
    const calls = session([
      {
        done: false,
        phase: 'reviews',
        card: null,
        counts: COUNTS,
        reviewed: 5,
        progress: { done: 5, left: 0 },
        transition: { reviewed: 5, seconds: 30, new_cards: 3 },
      },
    ])
    await startSession()
    expect(screen.getByText('5 cards in under a minute')).toBeTruthy()
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' })
    })
    expect(calls.some((c) => c.url === '/api/sessions/1/end')).toBe(true)
    expect(calls.some((c) => c.url === '/api/sessions/1/phase')).toBe(false)
  })

  it('a session without due cards starts in the New cards phase, with that label', async () => {
    session([
      { done: false, phase: 'new', card: card(5, { state: 'new' }), counts: { learning: 0, review: 0, new: 3 }, reviewed: 0, progress: { done: 0, left: 3 } },
    ])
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
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    })
    expect(await screen.findByText('All done for now')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Reviews done' })).toBeNull()
  })
})

describe('rating: sound and Too easy after Incorrect', () => {
  const first = { done: false, phase: 'reviews', counts: COUNTS, reviewed: 0, progress: { done: 0, left: 2 } }

  it('rating stops the character audio, then plays the tone', async () => {
    const audio = fakeAudio()
    const calls = session([
      { ...first, card: card(1) },
      { ...first, card: card(2) },
    ])
    window.HTMLMediaElement.prototype.pause = vi.fn(() => {
      audio.order.push('pause')
    })
    await startSession({ rating_sounds: true, rating_sound_volume: 40 })
    fireEvent.keyDown(window, { key: 'Enter' })
    await act(async () => {
      await tick()
    }) // the answer side (with its audio) has arrived
    await act(async () => {
      fireEvent.keyDown(window, { key: '2' })
    })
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
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    })
    expect(audio.oscillators()).toHaveLength(0)
  })

  it('Too easy is greyed after Incorrect with its interval, its reason in the tooltip only; key 4 and a click shake it, say why and save nothing', async () => {
    const reason = 'Not available after Incorrect on this card in this session'
    const why = "Too easy isn't available after Incorrect on this card in this session. Choose 1–3."
    const blocked = card(1, { buttons: [button(1), button(2), button(3), button(4, { disabled: true })] })
    const calls = session([{ ...first, card: blocked }])
    await startSession()
    fireEvent.keyDown(window, { key: 'Enter' })
    const four = document.querySelector('.rate-4') as HTMLButtonElement
    expect(four.getAttribute('aria-disabled')).toBe('true')
    const description = document.getElementById(four.getAttribute('aria-describedby')!)!
    expect(description.textContent).toBe(reason)
    expect(description.hidden).toBe(true)
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.mouseEnter(four)
    expect(screen.getByRole('tooltip').textContent).toBe(reason)
    fireEvent.mouseLeave(four)
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.focus(four)
    expect(screen.getByRole('tooltip').textContent).toBe(reason)
    expect(four.className).toContain('is-disabled')
    expect(four.textContent).toBe('Too easy4 days4') // label, interval and key, as when it is on
    expect([...document.querySelectorAll('.rating-buttons .rate')].map((b) => b.className.match(/rate-(\d)/)![1])).toEqual(['1', '2', '3', '4'])
    const line = document.querySelector('.rate-refusal')!
    expect(line.getAttribute('aria-live')).toBe('polite')
    expect(line.textContent).toBe('')
    await act(async () => {
      fireEvent.keyDown(window, { key: '4' })
    })
    expect(four.className).toMatch(/is-shaking shake-a/)
    expect(line.textContent).toBe(why)
    expect(screen.queryByRole('tooltip')).toBeNull() // it would cover the line
    await act(async () => {
      fireEvent.click(four)
    })
    expect(four.className).toMatch(/is-shaking shake-b/) // a second press shakes it again
    expect(document.querySelectorAll('.rate-refusal')).toHaveLength(1)
    expect(answers(calls)).toHaveLength(0)
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    }) // the other ratings still work
    expect(answers(calls).map((c) => c.body.rating)).toEqual([3])
  })
})

// --------------------------------------------------------------------------- session summary
const tile = (id: number, over: Partial<IncorrectCard> = {}): IncorrectCard => ({
  card_id: id,
  kind: 'scene_read',
  label: '土 Clay',
  display: '土',
  name: 'Clay',
  title: '土 tǔ',
  incorrect_count: 1,
  first_incorrect_at: '2026-12-06T10:00:00+00:00',
  character_id: 1,
  guest_id: null,
  place_id: null,
  object_id: null,
  word_id: null,
  ...over,
})
const SUMMARY = {
  session_id: 4,
  filter: {},
  reviewed: 12,
  unique_cards: 10,
  counts: { 1: 3, 2: 1, 3: 7, 4: 1 },
  points: 30,
  seconds: 600,
  avg_think_seconds: 3.1,
  started_at: '2026-12-06T10:00:00+00:00',
  ended_at: null,
  phases: [] as unknown[],
}
const SUMMARY_PHASES = [
  { phase: 'reviews', reviewed: 8, unique_cards: 7, counts: { 1: 2, 2: 1, 3: 5, 4: 0 }, points: 18, seconds: 420 },
  { phase: 'new', reviewed: 4, unique_cards: 3, counts: { 1: 1, 2: 0, 3: 2, 4: 1 }, points: 12, seconds: 150 },
]
SUMMARY.phases = SUMMARY_PHASES

async function renderSummary(incorrect: IncorrectCard[], over: Partial<typeof SUMMARY> = {}) {
  mockFetch((url) =>
    url === '/api/sessions/4/summary'
      ? { ...SUMMARY, ...over, incorrect_cards: incorrect }
      : url.startsWith('/api/cards/')
        ? {
            key: '土',
            name: 'Clay',
            card: { kind: 'scene_read', state: 'review', reps: 2, lapses: 1, ease: 2.3, interval_days: 1, due_at: null, suspended: 0 },
            history: [],
          }
        : {},
  )
  const { default: SummaryPage } = await import('./pages/Summary')
  render(
    <SettingsProvider initial={testSettings()}>
      <SummaryPage id={4} />
    </SettingsProvider>,
  )
  await screen.findByText('Session summary')
}

describe('session summary', () => {
  it('the rating tiles once, for the whole session, and the phases in one small table', async () => {
    await renderSummary([])
    expect(document.querySelectorAll('.rating-breakdown')).toHaveLength(1)
    const table = within(screen.getByRole('region', { name: 'By phase' })).getByRole('table')
    const cells = (name: string) =>
      within(within(table).getByRole('row', { name: new RegExp(`^${name}`) }))
        .getAllByRole('cell')
        .map((c) => c.textContent)
    // Incorrect, Too hard, Good, Too easy, cards, recalled, time (no points)
    expect(cells('Reviews')).toEqual(['2', '1', '5', '0', '7', '75%', '7:00'])
    expect(cells('New cards')).toEqual(['1', '0', '2', '1', '3', '75%', '2:30'])
    expect(document.body.textContent).not.toMatch(/point/i)
  })

  it('a session with one phase has no phase table', async () => {
    await renderSummary([], { phases: [SUMMARY_PHASES[0]] })
    expect(screen.queryByRole('region', { name: 'By phase' })).toBeNull()
  })

  it('no Incorrect section when nothing was rated Incorrect', async () => {
    await renderSummary([])
    expect(screen.queryByText(/Rated Incorrect this session/)).toBeNull()
    expect(document.body.textContent).not.toMatch(/Nice/)
    expect(document.querySelector('.incorrect-grid')).toBeNull()
    expect(screen.getByRole('button', { name: /Back to dashboard/ })).toBeTruthy()
  })

  it('one stats tile with the five numbers; the ratings as one stacked bar in the rating colours with a legend of counts', async () => {
    await renderSummary([])
    const stats = document.querySelector('dl.summary-stats')!
    expect([...stats.querySelectorAll('.summary-stat')].map((d) => [d.querySelector('dt')!.textContent, d.querySelector('dd')!.textContent])).toEqual([
      ['reviews', '12'],
      ['different cards', '10'],
      ['recalled', '75%'],
      ['time spent', '10:00'],
      ['average thinking time', '3.1 s'],
    ])
    expect(document.querySelectorAll('.tile')).toHaveLength(0) // no separate tiles
    const stack = document.querySelector('.rating-stack')!
    expect([...stack.children].map((c) => c.className)).toEqual(['rate-1', 'rate-2', 'rate-3', 'rate-4'])
    expect([...stack.children].map((c) => Math.round(parseFloat((c as HTMLElement).style.width) * 10) / 10)).toEqual([25, 8.3, 58.3, 8.3])
    expect(stack.getAttribute('aria-label')).toBe('Incorrect 3, Too hard 1, Good 7, Too easy 1')
    expect([...document.querySelectorAll('.rating-legend li')].map((l) => l.textContent)).toEqual(['Incorrect 3', 'Too hard 1', 'Good 7', 'Too easy 1'])
    expect(document.querySelectorAll('.rb, .rb-count')).toHaveLength(0) // no solid colour tiles
  })

  it('cards rated Incorrect as tiles, most missed first: key, name, type, count, Edit and History', async () => {
    await renderSummary([tile(3, { incorrect_count: 2 }), tile(8, { kind: 'guest', display: 'f-', name: 'Guest F', character_id: null, guest_id: 2 })])
    const tiles = [...document.querySelectorAll('.incorrect-tile')] as HTMLElement[]
    expect(tiles).toHaveLength(2)
    expect(tiles[0].querySelector('.it-key')?.textContent).toBe('土')
    expect(tiles[0].querySelector('.it-count')?.textContent).toBe('×2')
    expect(tiles[0].querySelector('.it-kind')?.textContent).toBe('Scene (read)')
    expect(within(tiles[0]).getByRole('link', { name: 'Edit' }).getAttribute('href')).toBe('#/characters/1')
    expect(within(tiles[1]).getByRole('link', { name: 'Edit' }).getAttribute('href')).toBe('#/library/guests?highlight=2')
    await act(async () => {
      fireEvent.click(within(tiles[0]).getByRole('button', { name: 'History' }))
    })
    expect(await screen.findByRole('dialog', { name: 'Card history' })).toBeTruthy()
  })

  it('Edit goes to the right editor for every card type', async () => {
    const { editHref } = await import('./pages/Summary')
    const none = { character_id: null, guest_id: null, place_id: null, object_id: null, word_id: null }
    expect(editHref(tile(1, { ...none, word_id: 4 }))).toBe('#/words/4')
    expect(editHref(tile(1, { ...none, place_id: 5 }))).toBe('#/places/5')
    expect(editHref(tile(1, { ...none, object_id: 6 }))).toBe('#/library/objects?highlight=6')
  })
})

// --------------------------------------------------------------------------- add rows
const OBJ = (id: number, glyph: string, meaning: string, level: number | null) => ({
  id,
  glyph,
  meaning,
  notes: null,
  level,
  level_effective: level,
  level_from_characters: null,
  missing: [],
  stroke_gif_path: null,
  has_stroke_data: null,
  used_by: 0,
  card_id: id,
  card_state: 'new',
  card_suspended: 0,
})

async function renderWithToasts(page: React.ReactNode) {
  const { default: ToastHost } = await import('./components/Toast')
  render(
    <SettingsProvider initial={testSettings()}>
      {page}
      <ToastHost />
    </SettingsProvider>,
  )
  await act(async () => {
    await tick()
  })
}

describe('adding from a list: the create dialog', () => {
  const dialog = (c: { noun: string }) => screen.getByRole('dialog', { name: `New ${c.noun}` })
  /** New (or N) opens the dialog with the focus in its first field; no list has an add row */
  async function openNew(c: { noun: string; first: string }, how: 'key' | 'button' = 'key') {
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelector('.page form, .page input:not([type=search])')).toBeNull()
    await act(async () => {
      if (how === 'key') fireEvent.keyDown(document.body, { key: 'n' })
      else fireEvent.click(screen.getByRole('button', { name: `New ${c.noun}` }))
    })
    const box = dialog(c)
    expect(document.activeElement).toBe(within(box).getByLabelText(c.first))
    return box
  }
  const field = (box: HTMLElement, label: string) => within(box).getByLabelText(new RegExp(`^${label}( optional)?$`)) as HTMLInputElement
  const type = (box: HTMLElement, values: object) => {
    for (const [label, value] of Object.entries(values)) {
      const el = field(box, label)
      if (el.getAttribute('role') === 'combobox') choose(el, value)
      else fireEvent.change(el, { target: { value } })
    }
  }
  const press = async (key: object) => {
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, key)
    })
    await act(async () => {
      await tick()
    })
  }
  const value = (box: HTMLElement, label: string) => field(box, label).value

  const cases = [
    {
      noun: 'object',
      first: 'Glyph',
      path: '/api/content/objects',
      page: async () => {
        const { default: P } = await import('./pages/Objects')
        return <P params={new URLSearchParams()} />
      },
      fill: { Glyph: '冫', Meaning: 'Ice', Level: '3' },
      sticky: ['Level'],
      created: OBJ(9, '冫', 'Ice', 3),
      key: '冫',
      named: '冫 Ice',
      body: { glyph: '冫', meaning: 'Ice', level: 3, notes: null },
      dupField: 'glyph',
      rows: [OBJ(1, '口', 'Mouth', 1)],
      required: ['Glyph', 'Meaning'],
      messages: ['Glyph and meaning are required'],
    },
    {
      noun: 'guest',
      first: 'Initial',
      path: '/api/content/guests',
      page: async () => {
        const { default: P } = await import('./pages/Guests')
        return <P params={new URLSearchParams()} />
      },
      fill: { Initial: 'f-', Name: 'Guest F', Category: '1', Level: '2' },
      sticky: ['Level', 'Category'],
      created: {
        id: 9,
        initial: 'f-',
        name: 'Guest F',
        category: 'Neighbours',
        category_id: 1,
        notes: null,
        level: 2,
        level_effective: 2,
        missing: [],
        used_by: 0,
      },
      body: { initial: 'f-', name: 'Guest F', category_id: '1', level: 2, notes: null },
      key: 'f-',
      named: 'f- Guest F',
      dupField: 'initial',
      rows: [],
      required: ['Initial', 'Name'],
      messages: ['Initial and name are required'],
    },
    {
      noun: 'place',
      first: 'Final',
      path: '/api/content/places',
      page: async () => {
        const { default: P } = await import('./pages/Places')
        return <P params={new URLSearchParams()} />
      },
      fill: { Final: '-ei', Name: 'Place EI', 'Spot 1': 'Welcome desk', 'Spot 5': 'Balcony', Level: '1' },
      sticky: ['Level'],
      created: { id: 9, final: '-ei', name: 'Place EI', notes: null, level: 1, level_effective: 1, missing: [], spots: [] },
      key: '-ei',
      named: '-ei Place EI',
      body: {
        final: '-ei',
        name: 'Place EI',
        level: 1,
        notes: null,
        spots: [
          { tone: 1, name: 'Welcome desk' },
          { tone: 2, name: null },
          { tone: 3, name: null },
          { tone: 4, name: null },
          { tone: 5, name: 'Balcony' },
        ],
      },
      dupField: 'final',
      rows: [],
      required: ['Final', 'Name'],
      messages: ['Final and name are required'],
    },
    {
      noun: 'word',
      first: 'Word',
      path: '/api/content/words',
      page: async () => {
        const { default: P } = await import('./pages/Words')
        return <P params={new URLSearchParams()} />
      },
      fill: { Word: '人口', Pinyin: 'rénkǒu', Meaning: 'Population', Level: '4' },
      sticky: [] as string[], // a word's level is worked out for each word
      created: { id: 9, text: '人口', pinyin: 'rénkǒu', meaning: 'Population', level: 4, chars: [], status: 'locked', card: null, locked: true },
      body: { text: '人口', pinyin: 'rénkǒu', meaning: 'Population', level: 4, notes: null },
      key: '人口',
      named: '人口 rénkǒu',
      dupField: 'text',
      rows: [],
      required: ['Word', 'Pinyin', 'Meaning', 'Level'],
      messages: ['Word is required', 'Pinyin is required', 'Meaning is required', 'Level is required'],
    },
  ]
  const server = (c: (typeof cases)[number]) => {
    let list: unknown[] = [...c.rows]
    return mockFetch((url, method) => {
      if (url === c.path && method === 'POST') {
        list = [...list, c.created]
        return c.created
      }
      if (url === `${c.path}/9` && method === 'DELETE') {
        list = list.filter((r: any) => r.id !== 9)
        return { deleted: 9 }
      }
      if (url === c.path) return list
      if (url.startsWith('/api/words/dictionary')) return { available: true, entries: [] }
      return {}
    })
  }
  const posts = (calls: Call[], path: string) => calls.filter((x) => x.url === path && x.method === 'POST')

  for (const c of cases) {
    it(`${c.noun}: Ctrl+Enter creates it, closes the dialog and highlights the new row; the toast has Undo`, async () => {
      const calls = server(c)
      await renderWithToasts(await c.page())
      const box = await openNew(c, 'button')
      expect(within(box).queryByText(/Used by|Suspend|Delete/)).toBeNull()
      expect([...box.querySelectorAll('.modal-foot button')].map((b) => b.textContent)).toEqual([
        'Cancel',
        'Create and add anotherCtrl+Shift+Enter',
        'CreateCtrl+Enter',
      ])
      type(box, c.fill)
      await press({ key: 'Enter', ctrlKey: true })
      expect(posts(calls, c.path).map((x) => x.body)).toEqual([c.body])
      await act(async () => {
        await tick(200)
      }) // the closing animation
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(document.querySelector('.glist-row.is-new')?.getAttribute('data-key')).toBe('r:9')
      expect(document.querySelector('.toast-text')?.textContent).toBe(`${c.named} added to level ${c.created.level}`)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      })
      await act(async () => {
        await tick()
      })
      expect(calls.some((x) => x.url === `${c.path}/9` && x.method === 'DELETE')).toBe(true)
      expect(document.querySelector('.toast-box:last-child .toast-text')?.textContent).toBe(`${c.named} deleted`)
    })

    it(`${c.noun}: Ctrl+Shift+Enter creates it once and leaves an empty dialog${c.sticky.length ? ` with ${c.sticky.join(' and ')} kept` : ''}`, async () => {
      const calls = server(c)
      await renderWithToasts(await c.page())
      const box = await openNew(c)
      type(box, c.fill)
      await press({ key: 'Enter', ctrlKey: true, shiftKey: true })
      expect(posts(calls, c.path)).toHaveLength(1)
      expect(dialog(c)).toBe(box)
      for (const [label, v] of Object.entries(c.fill)) expect(value(box, label)).toBe(c.sticky.includes(label) ? v : '')
      expect(document.activeElement).toBe(within(box).getByLabelText(c.first))
      expect(document.querySelector('.toast-text')?.textContent).toBe(`${c.named} added to level ${c.created.level}`)
      // the kept values are not changes: Esc closes at once
      await press({ key: 'Escape' })
      await act(async () => {
        await tick(200)
      })
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it(`${c.noun}: Create with empty required fields says so (a narrow field's row under the row, its fields together) and saves nothing`, async () => {
      const calls = server(c)
      await renderWithToasts(await c.page())
      const box = await openNew(c)
      expect(box.querySelector('[aria-invalid="true"]')).toBeNull()
      await act(async () => {
        fireEvent.click(within(box).getByRole('button', { name: 'Create' }))
      })
      expect([...box.querySelectorAll('.field-error')].map((e) => e.textContent)).toEqual(c.messages)
      // a row's message describes each of its fields
      for (const l of c.required) {
        const ids = within(box).getByLabelText(l).getAttribute('aria-describedby')?.split(' ') ?? []
        expect(ids.some((id) => document.getElementById(id)?.classList.contains('field-error'))).toBe(true)
      }
      for (const l of c.required) expect(within(box).getByLabelText(l).getAttribute('aria-invalid')).toBe('true')
      expect(document.activeElement).toBe(within(box).getByLabelText(c.first))
      expect(posts(calls, c.path)).toHaveLength(0)
    })

    it(`${c.noun}: a duplicate is shown under its field, with the values kept`, async () => {
      mockFetch((url, method) => {
        if (url === c.path && method === 'POST') return errorResponse(409, { detail: 'That key already exists', field: c.dupField })
        if (url === c.path) return c.rows
        if (url.startsWith('/api/words/dictionary')) return { available: true, entries: [] }
        return {}
      })
      await renderWithToasts(await c.page())
      const box = await openNew(c)
      type(box, c.fill)
      await press({ key: 'Enter', ctrlKey: true })
      const input = within(box).getByLabelText(c.first)
      expect(input.getAttribute('aria-invalid')).toBe('true')
      expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe('That key already exists')
      for (const [label, v] of Object.entries(c.fill)) expect(value(box, label)).toBe(v)
    })
  }

  it('Esc asks only after a change: Esc again or Keep editing goes back, Discard closes', async () => {
    const calls = server(cases[0])
    await renderWithToasts(await cases[0].page())
    const box = await openNew(cases[0])
    type(box, { Meaning: 'Ice' })
    await press({ key: 'Escape' })
    expect(box.querySelector('.modal-foot [role=alert]')!.textContent).toBe('Discard this new object?')
    expect(document.activeElement?.textContent).toBe('Keep editing')
    await press({ key: 'Enter', ctrlKey: true }) // nothing is saved while it asks
    expect(posts(calls, cases[0].path)).toHaveLength(0)
    await press({ key: 'Escape' })
    expect(value(box, 'Meaning')).toBe('Ice')
    expect(within(box).getByRole('button', { name: 'Create' })).toBeTruthy()
    fireEvent.click(within(box).getByRole('button', { name: 'Cancel' }))
    await act(async () => {
      fireEvent.click(within(box).getByRole('button', { name: 'Discard' }))
    })
    await act(async () => {
      await tick(200)
    })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a new row in a folded group opens the group', async () => {
    window.localStorage.setItem('ziying-fold-objects-level', JSON.stringify(['3']))
    server(cases[0])
    await renderWithToasts(await cases[0].page())
    type(await openNew(cases[0]), cases[0].fill)
    await press({ key: 'Enter', ctrlKey: true })
    expect(document.querySelector('.glist-row.is-new')?.getAttribute('data-key')).toBe('r:9')
    window.localStorage.removeItem('ziying-fold-objects-level')
  })

  it('word: one dictionary entry fills the pinyin and meaning; another word takes the suggestions away, never what was typed', async () => {
    const c = cases[3]
    mockFetch((url) =>
      url.startsWith('/api/words/dictionary')
        ? { available: true, entries: url.includes(encodeURIComponent('人口')) ? [{ marked: 'rénkǒu', gloss: 'population', short_gloss: 'population' }] : [] }
        : url === c.path
          ? []
          : {},
    )
    await renderWithToasts(await c.page())
    const box = await openNew(c)
    type(box, { Word: '人口' })
    await act(async () => {
      await tick(20)
    }) // no such word yet
    await act(async () => {
      await tick(250)
    })
    expect([value(box, 'Pinyin'), value(box, 'Meaning')]).toEqual(['rénkǒu', 'population'])
    expect(box.querySelector('.auto-hint')!.textContent).toContain('Pinyin and meaning were filled in automatically')
    type(box, { Meaning: 'People' })
    type(box, { Word: '人们' })
    await act(async () => {
      await tick(20)
    })
    await act(async () => {
      await tick(250)
    })
    expect([value(box, 'Pinyin'), value(box, 'Meaning')]).toEqual(['', 'People'])
  })

  it('word: more than one hanzi and tone marks are asked for', async () => {
    const { wordErrors } = await import('./components/NewWordDialog')
    expect(wordErrors({ text: '人', pinyin: 'ren' })).toEqual({ text: 'At least 2 hanzi', pinyin: 'Add the tone marks (or tone numbers)' })
    expect(wordErrors({ text: 'ab', pinyin: 'ren2kou3' })).toEqual({ text: 'Hanzi only' })
  })

  it('New has its key cap inside, no tooltip; N does nothing while typing, in a dialog or right after G', async () => {
    server(cases[0])
    await renderWithToasts(await cases[0].page())
    const button = screen.getByRole('button', { name: 'New object' })
    expect(button.querySelector('kbd')!.textContent).toBe('N')
    expect(button.getAttribute('aria-keyshortcuts')).toBe('N')
    fireEvent.mouseEnter(button)
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'n' })
    expect(screen.queryByRole('dialog')).toBeNull()
    const { installShortcuts } = await import('./keyboard')
    const off = installShortcuts({ go: () => false, toggleSidebar: () => {}, openSearch: () => {}, disabled: () => false })
    fireEvent.keyDown(document.body, { key: 'g' })
    fireEvent.keyDown(document.body, { key: 'n' })
    off()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

// --------------------------------------------------------------------------- spots
const PLACE = {
  id: 3,
  final: '-ei',
  name: 'Place EI',
  notes: null,
  level: 1,
  level_effective: 1,
  missing: [],
  card_suspended: 0,
  used_by: [],
  spots: [1, 2, 3, 4, 5].map((t) => ({ id: t, place_id: 3, tone: t, name: t === 1 ? 'Welcome desk' : null, notes: null, characters: [] })),
}

describe('editing the spots of a place', () => {
  async function renderPlace() {
    const calls = mockFetch((url) => (url === '/api/content/places/3' ? PLACE : url === '/api/content/places/3/spots' ? { spots: PLACE.spots } : {}))
    const { PlaceDetail } = await import('./pages/Places')
    await renderWithToasts(<PlaceDetail id={3} />)
    await screen.findByText('Welcome desk')
    return calls
  }
  const puts = (calls: Call[]) => calls.filter((c) => c.method === 'PUT')

  it('is read only until Edit spots', async () => {
    await renderPlace()
    expect(screen.queryByLabelText(/Name of the spot/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    expect(screen.getAllByLabelText(/Name of the spot/)).toHaveLength(5)
  })

  it('a spot without a name: "Add a name" opens the field for that name; Enter and leaving the field save it, Esc and an empty one do not', async () => {
    const calls = await renderPlace()
    const add = () => screen.getAllByRole('button', { name: /^Add a name to the spot for/ })
    expect(add().map((b) => [b.textContent, b.closest('.spot-card')!.querySelector('.tone-badge')!.textContent])).toEqual(
      ['Tone 2', 'Tone 3', 'Tone 4', 'Tone 5 (neutral)'].map((t) => ['Add a name', t]),
    )
    fireEvent.click(add()[1])
    const field = () => screen.queryByLabelText(/^Name of the spot/) as HTMLInputElement | null
    expect([field()!.getAttribute('aria-label'), document.activeElement === field(), add().length]).toEqual(['Name of the spot for tone 3', true, 3])
    fireEvent.change(field()!, { target: { value: 'Lobby' } })
    fireEvent.keyDown(field()!, { key: 'Escape' })
    expect([field(), add().length]).toEqual([null, 4])
    fireEvent.click(add()[0])
    fireEvent.blur(field()!)
    expect([field(), puts(calls)]).toEqual([null, []])
    fireEvent.click(add()[0])
    fireEvent.change(field()!, { target: { value: ' Lobby ' } })
    await act(async () => {
      fireEvent.keyDown(field()!, { key: 'Enter' })
      fireEvent.blur(field()!)
      await tick(20)
    })
    expect(puts(calls).map((c) => [c.url, c.body])).toEqual([['/api/content/places/3/spots/2', { name: 'Lobby' }]]) // once
  })

  it('typing saves nothing; Save stores all five at once and returns to read only', async () => {
    const calls = await renderPlace()
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    const names = screen.getAllByLabelText(/Name of the spot/) as HTMLInputElement[]
    fireEvent.change(names[1], { target: { value: 'Lobby' } })
    fireEvent.blur(names[1])
    await act(async () => {
      await tick(50)
    })
    expect(puts(calls)).toHaveLength(0) // no autosave
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save spots' }))
    })
    await act(async () => {
      await tick()
    })
    const put = puts(calls)
    expect(put).toHaveLength(1)
    expect(put[0].url).toBe('/api/content/places/3/spots')
    expect(put[0].body.spots).toHaveLength(5)
    expect(put[0].body.spots[1]).toEqual({ tone: 2, name: 'Lobby', notes: '' })
    expect(screen.queryByLabelText(/Name of the spot/)).toBeNull()
    expect(document.querySelector('.toast-text')?.textContent).toMatch(/^Spots of -ei.* saved$/)
  })

  it('Ctrl+Enter saves, Esc and Cancel discard', async () => {
    const calls = await renderPlace()
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    fireEvent.change(screen.getAllByLabelText(/Name of the spot/)[2], { target: { value: 'Courtyard' } })
    fireEvent.keyDown(window, { key: 'Escape' }) // changed: asks first
    expect(screen.getAllByLabelText(/Name of the spot/)).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(screen.queryByLabelText(/Name of the spot/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    fireEvent.keyDown(window, { key: 'Escape' }) // nothing changed: ends the editing
    expect(screen.queryByLabelText(/Name of the spot/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    expect((screen.getAllByLabelText(/Name of the spot/)[2] as HTMLInputElement).value).toBe('') // discarded
    fireEvent.change(screen.getAllByLabelText(/Name of the spot/)[2], { target: { value: 'Courtyard' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(puts(calls)).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    fireEvent.change(screen.getAllByLabelText(/Name of the spot/)[2], { target: { value: 'Courtyard' } })
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    })
    expect(puts(calls)).toHaveLength(1)
  })

  it('leaving with unsaved changes asks first', async () => {
    await renderPlace()
    const confirm = vi.spyOn(window, 'confirm')
    const leaving = () => {
      let may = true
      act(() => {
        may = canLeave('/levels')
      })
      return may
    }
    const question = () => screen.queryByRole('dialog', { name: 'Discard changes?' })
    expect(leaving()).toBe(true) // nothing changed yet
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    expect(leaving()).toBe(true) // edit mode alone is not a change
    fireEvent.change(screen.getAllByLabelText(/Name of the spot/)[0], { target: { value: 'Welcome desk 2' } })
    expect(leaving()).toBe(false)
    expect(question()!.textContent).toContain('What you changed in the spots of -ei is not saved.') // the app's dialog, as on the other forms
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(question()).toBeNull())
    expect(screen.getAllByLabelText<HTMLInputElement>(/Name of the spot/)[0].value).toBe('Welcome desk 2')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(leaving()).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('a failed save keeps the edits and shows why', async () => {
    mockFetch((url, method) =>
      url === '/api/content/places/3/spots' && method === 'PUT'
        ? errorResponse(400, { detail: 'Tone 1: This spot needs a name: 2 character(s) are set at it' })
        : url === '/api/content/places/3'
          ? PLACE
          : {},
    )
    const { PlaceDetail } = await import('./pages/Places')
    await renderWithToasts(<PlaceDetail id={3} />)
    await screen.findByText('Welcome desk')
    fireEvent.click(screen.getByRole('button', { name: 'Edit spots' }))
    fireEvent.change(screen.getAllByLabelText(/Name of the spot/)[0], { target: { value: '' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save spots' }))
    })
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
    for (const today of ['2026-12-07', '2026-12-09', '2026-12-13']) {
      // Monday, Wednesday, Sunday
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
    render(
      <SettingsProvider initial={testSettings()}>
        <Heatmap days={days('2026-12-12', 109)} />
      </SettingsProvider>,
    )
    expect(document.querySelectorAll('.heat-col')).toHaveLength(16)
    expect(document.querySelectorAll('.heatmap .heat')).toHaveLength(112)
    expect(document.querySelectorAll('.heatmap .heat.out')).toHaveLength(112 - 109)
    expect([...document.querySelectorAll('.heat-day')].map((e) => e.textContent).filter(Boolean)).toEqual(['Mon', 'Wed', 'Fri'])
    expect(screen.getByLabelText(/Saturday, 12 December 2026: /)).toBeTruthy() // full month names in the tooltips too
  })
})

// --------------------------------------------------------------------------- level sort
describe('sorting by level', () => {
  it('sorts both ways, empty values last, keeping the earlier order among equals', async () => {
    const { compare } = await import('./listState')
    const rows = [
      { k: 'a', l: 2 },
      { k: 'b', l: 1 },
      { k: 'c', l: 2 },
      { k: 'd', l: null },
      { k: 'e', l: 1 },
    ]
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
    choose(screen.getByLabelText('Group by'), 'None')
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
describe('a long place name in the picker', () => {
  it('stays on one line, the full name in the tooltip only while it is cut off', async () => {
    const { EntityPicker } = await import('./components/Pickers')
    const name = 'A very long place name that goes on and on for sixty chars!!'
    expect(name).toHaveLength(60)
    const value = { id: 1, key: '-ei', name, level: 1, rank: 0, category: null, category_id: null, label: `-ei ${name}` }
    render(
      <SettingsProvider initial={testSettings()}>
        <EntityPicker type="place" value={value} onChange={() => {}} />
      </SettingsProvider>,
    )
    const btn = screen.getByRole('button', { name: /Place: -ei A very long/ })
    vi.useFakeTimers()
    const hover = () => {
      fireEvent.mouseEnter(btn)
      act(() => {
        vi.advanceTimersByTime(400)
      })
      const t = document.querySelector('[role=tooltip]')?.textContent ?? null
      fireEvent.mouseLeave(btn)
      return t
    }
    const text = btn.querySelector<HTMLElement>('.picked-text')!
    text.style.overflow = 'hidden'
    const wide = (w: number) => Object.defineProperty(text, 'scrollWidth', { configurable: true, value: w })
    expect(hover()).toBeNull()
    wide(500)
    expect(hover()).toBe(`-ei ${name}`)
    wide(0) // the window is wider now
    expect(hover()).toBeNull()
    vi.useRealTimers()
    expect(btn.querySelector('.picked-text')).not.toBeNull()
    const css = readCss()
    expect(css).toMatch(/\.combo-picked \.picked-text \{[^}]*text-overflow: ellipsis[^}]*white-space: nowrap/)
    expect(css).toMatch(/\.spot-preview \{[^}]*min-height/)
  })
})
