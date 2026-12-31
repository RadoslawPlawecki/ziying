// Rating a card: how it was given, the first 300 ms, held keys, the toast with Undo, C on the canvas; changing a rating
// in the session summary; the interval labels.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SummaryCard } from './api'
import { fitCanvas, SMALLEST, SMALLEST_TOUCH } from './canvasSize'
import ToastHost from './components/Toast'
import { formatDays, formatInterval, plural } from './format'
import { justEnded } from './justEnded'
import ReviewPage from './pages/Review'
import SummaryPage from './pages/Summary'
import { rateGuard } from './rateGuard'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, toastTexts } from './testUtils'

const clearRect = vi.fn()
beforeEach(() => {
  clearRect.mockClear()
  window.HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve())
  window.HTMLMediaElement.prototype.pause = vi.fn()
  window.HTMLCanvasElement.prototype.getContext = (() => ({ scale() {}, clearRect, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} })) as never
})
afterEach(() => {
  cleanup()
  rateGuard.ms = 0
  vi.unstubAllGlobals()
})

const settle = (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
const press = async (key: string, more: Record<string, unknown> = {}, on: Element | Window = window) => {
  const code = /\d/.test(key) ? `Digit${key}` : /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : key
  await act(async () => {
    fireEvent.keyDown(on, { key, code, ...more })
  })
  await settle()
}

const DUE = '2027-01-28T03:00:00+00:00' // the study day starts at 04:00
/** The settings with some of the terms called something else. */
const named = (labels: Record<string, string>) => {
  const s = testSettings()
  return { ...s, labels: { ...s.labels, labels: { ...s.labels.labels, ...labels } } }
}
async function review(over: Record<string, unknown> = {}, spoiler = false, labels: Record<string, string> = {}) {
  const card = (id: number) => ({
    card_id: id,
    kind: 'guest',
    kind_label: 'Guest',
    state: 'review',
    level: 1,
    prompt: { initial: 'f-' },
    quiz: false,
    reps: 1,
    lapses: 0,
    buttons: [
      [1, null, 300],
      [2, 13, null],
      [3, 24, null],
      [4, 31, null],
    ].map(([rating, days, seconds]) => ({ rating, label: '', days, seconds })),
    ...over,
  })
  let answered = 0
  const calls = mockFetch((url, method, body) => {
    if (url === '/api/sessions' && method === 'POST') return { session_id: 1 }
    if (/^\/api\/sessions\/1\/next(\?|$)/.test(url))
      return { done: false, card: card(answered + 1), counts: { learning: 0, review: 5, new: 0 }, reviewed: answered, spoiler: answered > 0 && spoiler }
    if (url === '/api/sessions/1/undo') {
      answered--
      return { card: card(answered + 1) }
    }
    if (url === '/api/sessions/1/answer') {
      answered++
      return (body as { rating: number }).rating === 1
        ? { days: null, seconds: 300, due_at: DUE, title: 'f- Guest F' }
        : { days: 31, seconds: null, due_at: DUE, title: 'f- Guest F' }
    }
    if (url.endsWith('/strokes'))
      return {
        strokes: ['M 100 100 L 900 100'],
        medians: [
          [
            [100, 500],
            [900, 500],
          ],
        ],
      }
    if (/^\/api\/cards\/\d+\/answer$/.test(url))
      return {
        card_id: 1,
        kind: 'guest',
        used_by: [],
        media: {},
        item: {
          id: 1,
          initial: 'f-',
          name: 'Guest F',
          notes: null,
          hanzi: '从',
          keyword: 'from',
          pinyin: 'cóng',
          tone: 2,
          guest: null,
          place: null,
          spot: null,
          objects: [],
          scene: null,
        },
      }
    return {}
  })
  render(
    <SettingsProvider initial={named(labels)}>
      <ReviewPage params={new URLSearchParams('mode=due')} />
      <ToastHost />
    </SettingsProvider>,
  )
  await screen.findByRole('button', { name: /Show answer/ })
  await settle()
  const rated = () =>
    calls.filter((c) => c.url === '/api/sessions/1/answer').map((c) => [(c.body as { rating: number }).rating, (c.body as { source: string }).source])
  return { calls, rated }
}
const rateButton = (r: number) => document.querySelector(`.rate-${r}`) as HTMLElement
const toasts = toastTexts

describe('interval labels', () => {
  it('one and two of every unit; the word agrees with the number shown', () => {
    const s = (seconds: number) => formatInterval({ days: null, seconds })
    expect([s(60), s(120), s(3600), s(7200)]).toEqual(['1 minute', '2 minutes', '1 hour', '2 hours'])
    expect([1, 2, 30, 31, 61, 76, 365, 730].map(formatDays)).toEqual(['1 day', '2 days', '30 days', '31 days', '61 days', '76 days', '1 year', '2 years'])
    expect([32.6, 364, 366, 405, 731].map(formatDays)).toEqual(['33 days', '364 days', '1 year 1 day', '1 year 40 days', '2 years 1 day'])
    expect(formatInterval({ days: 33, seconds: null })).toBe('33 days')
    expect(s(5)).toBe('1 minute')
    expect([plural(1, 'card'), plural(1.02, 'card', 'cards', 1), plural(0, 'day')]).toEqual(['1 card', '1 card', '0 days'])
  })

  it('on the rating buttons', async () => {
    await review()
    await press('Enter')
    expect([...document.querySelectorAll('.rate-interval')].map((e) => e.textContent)).toEqual(['5 minutes', '13 days', '24 days', '31 days'])
  })
})

describe('how a rating is given', () => {
  it('stores a click, a tap or the key', async () => {
    const { rated } = await review()
    await press('Enter')
    await act(async () => {
      fireEvent.click(rateButton(2))
    })
    await settle()
    await press('Enter')
    fireEvent.pointerDown(rateButton(3), { pointerType: 'touch' })
    await act(async () => {
      fireEvent.click(rateButton(3))
    })
    await settle()
    await press('Enter')
    await press('4')
    await press('Enter')
    await press('Enter')
    expect(rated()).toEqual([[2, 'click'], expect.arrayContaining([3]), [4, 'key:Digit4'], [3, 'key:Enter']])
  })

  it('for 300 ms after the buttons appear neither a key nor a click rates', async () => {
    rateGuard.ms = 300
    const { rated } = await review()
    fireEvent.click(screen.getByRole('button', { name: /Show answer/ }))
    fireEvent.click(rateButton(1))
    await press('Enter')
    await press('1')
    expect(rated()).toEqual([])
    await settle(300)
    await press('4')
    expect(rated()).toEqual([[4, 'key:Digit4']])
  })

  it('nor does Never show again, beside the question, whose shortcut is in its tooltip', async () => {
    rateGuard.ms = 300
    const { calls } = await review()
    const suspended = () => calls.filter((c) => c.method === 'POST' && /suspend/.test(c.url)).length
    fireEvent.click(screen.getByRole('button', { name: /Show answer/ }))
    const never = screen.getByRole('button', { name: 'Never show again' })
    expect(never.closest('.rating-head')).toBeTruthy()
    expect(never.dataset.tip).toBe('Never show again (Ctrl+S)')
    expect(document.querySelector('.rate-keys')!.textContent).not.toMatch(/never/i)
    fireEvent.click(never)
    await press('s', { ctrlKey: true })
    expect(suspended()).toBe(0)
    await settle(300)
    fireEvent.click(never)
    await settle()
    expect(suspended()).toBe(1)
  })

  it('a key held down acts once: Enter only shows the answer, a number does not rate again', async () => {
    const { rated } = await review()
    await press('Enter')
    await press('Enter', { repeat: true })
    await press('1', { repeat: true })
    expect(rated()).toEqual([])
    await press('4')
    await press('4', { repeat: true })
    await press('Enter', { repeat: true })
    expect(screen.getByRole('button', { name: /Show answer/ })).toBeTruthy()
    expect(rated()).toEqual([[4, 'key:Digit4']])
  })

  it('Enter on a focused rating button gives that rating', async () => {
    const { rated } = await review()
    await press('Enter')
    rateButton(4).focus()
    await press('Enter', {}, rateButton(4))
    expect(rated()).toEqual([[4, 'key:Enter']])
  })
})

describe('the toast after a rating', () => {
  it('names the item and the result, one at a time; Undo and Ctrl+Z take the rating back', async () => {
    const { calls } = await review()
    const undos = () => calls.filter((c) => c.url === '/api/sessions/1/undo').length
    await press('Enter')
    await press('1')
    expect(toasts()).toEqual(['f- Guest F rated Incorrect / Back in 5 minutes'])
    await press('Enter')
    await press('4')
    expect(toasts()).toEqual(['f- Guest F rated Too easy / Next review in 31 days'])
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await settle()
    expect([undos(), toasts()]).toEqual([1, ['Rating of f- undone']])
    await press('Enter')
    await press('1')
    await press('z', { ctrlKey: true }, document.querySelector('.answer-input')!) // from the next card's empty field
    expect([undos(), toasts()]).toEqual([2, ['Rating of f- undone']])
  })

  it("says the card's type while the next card asks for its item, as the user calls it", async () => {
    await review({}, true, { review_guest: 'People' })
    await press('Enter')
    await press('4')
    expect(toasts()).toEqual(['People rated Too easy / Next review in 31 days'])
    expect([...document.querySelectorAll('.toast-text b')].map((e) => e.textContent)).toEqual(['People', 'Too easy']) // the look of a name
  })

  it('Enter on its Undo does not rate the card', async () => {
    const { rated } = await review()
    await press('Enter')
    await press('1')
    await press('Enter')
    await press('Enter', {}, screen.getByRole('button', { name: 'Undo' }))
    expect(rated()).toHaveLength(1)
  })
})

describe('C clears the canvas', () => {
  it('before the answer; the Clear button names the key', async () => {
    await review({ kind: 'scene_write', prompt: { keyword: 'from' }, drawing: 'free', strokes: true })
    expect(within(document.querySelector('.writing-head') as HTMLElement).getByRole('button', { name: /Clear/ }).textContent).toBe('Clear C')
    clearRect.mockClear()
    await press('c')
    expect(clearRect).toHaveBeenCalledTimes(1)
    await press('Enter')
    await press('c')
    expect(clearRect).toHaveBeenCalledTimes(1) // the drawing stays beside the answer
    expect(document.querySelector('.rate-keys')!.textContent).not.toMatch(/clear/i)
  })
})

describe('changing a rating in the summary', () => {
  const link = { character_id: 5, guest_id: null, place_id: null, object_id: null, word_id: null }
  const cong = (answers: SummaryCard['answers']): SummaryCard => ({
    card_id: 27,
    kind: 'scene_read',
    label: '从 from',
    display: '从',
    name: 'from',
    title: '从 cóng',
    ...link,
    answers,
  })
  const summary = (cards: SummaryCard[]) => ({
    session_id: 4,
    filter: {},
    reviewed: 2,
    unique_cards: 1,
    counts: { 1: 0, 2: 0, 3: 1, 4: 1 },
    points: 0,
    seconds: 60,
    avg_think_seconds: 3,
    started_at: '2026-12-24T08:46:47+00:00',
    ended_at: null,
    phases: [],
    incorrect_cards: [],
    cards,
  })
  const wrong = [
    { id: 1, rating: 1, changed: false, days: null, seconds: 300, due_at: DUE, too_easy: true },
    { id: 2, rating: 3, changed: false, days: 2, seconds: null, too_easy: false },
  ] as SummaryCard['answers']

  it('sends the new rating, shows the new summary and offers Undo; Enter on the control does not leave the page', async () => {
    let now = summary([cong(wrong)])
    const calls = mockFetch((url) => {
      if (url === '/api/sessions/4/answers/1/rating')
        return (now = summary([cong([{ id: 3, rating: 4, changed: true, days: 31, seconds: null, due_at: DUE, too_easy: true }])]))
      if (url === '/api/sessions/4/undo') {
        now = summary([cong(wrong)])
        return {}
      }
      return url === '/api/sessions/4/summary' ? now : {}
    })
    location.hash = '#/summary/4'
    justEnded.id = 4
    render(
      <SettingsProvider initial={testSettings()}>
        <SummaryPage id={4} />
        <ToastHost />
      </SettingsProvider>,
    )
    const region = await screen.findByRole('region', { name: 'Ratings by card' })
    const shown = () =>
      [...region.querySelectorAll('tbody tr')].map((r) => [r.querySelector('.select-text')!.textContent, r.querySelector('td.num')!.textContent])
    expect(shown()).toEqual([
      ['Incorrect', '5 minutes'],
      ['Good', '2 days'],
    ])
    const [first, second] = within(region).getAllByRole('combobox')
    fireEvent.click(second)
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Incorrect', 'Too hard', 'Good']) // rated Incorrect before it
    fireEvent.keyDown(second, { key: 'Escape' })
    fireEvent.keyDown(first, { key: 'Enter' })
    expect(location.hash).toBe('#/summary/4')
    fireEvent.click(screen.getByRole('option', { name: 'Too easy' }))
    await waitFor(() => expect(shown()).toEqual([['Too easy', '31 days']]))
    expect(calls.find((c) => c.url.endsWith('/rating'))!.body).toEqual({ rating: 4 })
    expect(toasts()).toEqual(['Rating of 从 cóng changed to Too easy / Next review in 31 days'])
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() =>
      expect(shown()).toEqual([
        ['Incorrect', '5 minutes'],
        ['Good', '2 days'],
      ]),
    )
  })

  it('only right after the session: once left, or from Recent sessions, the ratings are text', async () => {
    mockFetch(() => summary([cong(wrong)]))
    const open = async () => {
      const view = render(
        <SettingsProvider initial={testSettings()}>
          <SummaryPage id={4} />
        </SettingsProvider>,
      )
      return { view, region: await screen.findByRole('region', { name: 'Ratings by card' }) }
    }
    justEnded.id = 4
    const first = await open()
    expect(within(first.region).getAllByRole('combobox')).toHaveLength(2)
    first.view.unmount()
    const again = await open()
    expect(within(again.region).queryByRole('combobox')).toBeNull()
    expect([...again.region.querySelectorAll('tbody tr')].map((r) => r.querySelector('.rt-rating')!.textContent)).toEqual(['Incorrect', 'Good'])
    expect(again.region.textContent).not.toMatch(/can be changed/)
    again.view.unmount()
    justEnded.id = 5 // another session has just ended
    expect(within((await open()).region).queryByRole('combobox')).toBeNull()
  })
})

describe('the size of the canvas', () => {
  /** A review page of 100svh `screen`: its card ends at `card` with the canvas at its full size, then the button's strip. */
  const fit = (screenHeight: number, card: number, gaps = 0) => {
    document.body.innerHTML = '<div class="review"><div class="card-layout"><div id="area"></div></div><div class="reveal-row"></div></div>'
    const box = (sel: string, bottom: number) => {
      ;(document.querySelector(sel) as HTMLElement).getBoundingClientRect = () => ({ top: 0, bottom }) as DOMRect
    }
    box('.review', 0)
    ;(document.querySelector('.card-layout') as HTMLElement).getBoundingClientRect = () =>
      ({ top: 0, bottom: card - (document.querySelector('.is-tight') ? gaps : 0) }) as DOMRect
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.className === 'reveal-row' ? 80 : screenHeight
    })
    const size = fitCanvas(document.getElementById('area')!, 300)
    height.mockRestore()
    document.body.innerHTML = ''
    return size
  }
  it('gives way as much as Show answer needs, down to 220 px', () => {
    expect([fit(900, 700), fit(780, 700), fit(740, 700), fit(500, 700)].map((f) => f.size)).toEqual([300, 300, 260, SMALLEST])
    expect(SMALLEST).toBe(220)
    // the gaps only then
    expect([fit(700, 700, 28), fit(690, 700, 28)]).toEqual([
      { size: 220, tight: false },
      { size: 238, tight: true },
    ])
  })
  it('on a phone or a touch screen the gaps give way first, then the canvas, down to 200 px', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    try {
      // the gaps take 28 px less once they are tight
      expect([fit(780, 700, 28), fit(760, 700, 28), fit(740, 700, 28), fit(500, 700, 28)]).toEqual([
        { size: 300, tight: false },
        { size: 300, tight: true },
        { size: 288, tight: true },
        { size: SMALLEST_TOUCH, tight: true },
      ])
      expect(SMALLEST_TOUCH).toBe(200)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
