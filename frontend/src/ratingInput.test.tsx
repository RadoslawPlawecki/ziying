// Rating a card: the interval labels.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatDays, formatInterval, plural } from './format'
import ReviewPage from './pages/Review'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings } from './testUtils'

const clearRect = vi.fn()
beforeEach(() => {
  clearRect.mockClear()
  window.HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve())
  window.HTMLMediaElement.prototype.pause = vi.fn()
  window.HTMLCanvasElement.prototype.getContext = (() => ({ scale() {}, clearRect, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} })) as never
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const settle = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const press = async (key: string, more: Record<string, unknown> = {}, on: Element | Window = window) => {
  const code = /\d/.test(key) ? `Digit${key}` : /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : key
  await act(async () => { fireEvent.keyDown(on, { key, code, ...more }) })
  await settle()
}

async function review(over: Record<string, unknown> = {}) {
  const card = (id: number) => ({
    card_id: id, kind: 'guest', kind_label: 'Guest', state: 'review', level: 1, prompt: { initial: 'f-' }, quiz: false, reps: 1, lapses: 0,
    buttons: [[1, null, 300], [2, 13, null], [3, 24, null], [4, 31, null]].map(([rating, days, seconds]) => ({ rating, label: '', days, seconds })), ...over,
  })
  let answered = 0
  const calls = mockFetch((url, method, body) => {
    if (url === '/api/sessions' && method === 'POST') return { session_id: 1 }
    if (url === '/api/sessions/1/next') return { done: false, card: card(answered + 1), counts: { learning: 0, review: 5, new: 0 }, reviewed: answered }
    if (url === '/api/sessions/1/undo') { answered--; return { card: card(answered + 1) } }
    if (url === '/api/sessions/1/answer') { answered++; return (body as { rating: number }).rating === 1 ? { days: null, seconds: 300 } : { days: 31, seconds: null } }
    if (url.endsWith('/strokes')) return { strokes: ['M 100 100 L 900 100'], medians: [[[100, 500], [900, 500]]] }
    if (/^\/api\/cards\/\d+\/answer$/.test(url)) return { card_id: 1, kind: 'guest', used_by: [], media: {}, item: { id: 1, initial: 'f-', name: 'Guest F', notes: null, hanzi: '从', keyword: 'from', pinyin: 'cóng', tone: 2, guest: null, place: null, spot: null, objects: [], scene: null } }
    return {}
  })
  render(<SettingsProvider initial={testSettings()}><ReviewPage params={new URLSearchParams('mode=due')} /></SettingsProvider>)
  await screen.findByRole('button', { name: /Show answer/ })
  await settle()
  const rated = () => calls.filter((c) => c.url === '/api/sessions/1/answer').map((c) => [(c.body as { rating: number }).rating, (c.body as { source: string }).source])
  return { calls, rated }
}

describe('interval labels', () => {
  it('one and two of every unit; the word agrees with the number shown', () => {
    const s = (seconds: number) => formatInterval({ days: null, seconds })
    expect([s(60), s(120), s(3600), s(7200)]).toEqual(['1 minute', '2 minutes', '1 hour', '2 hours'])
    expect([1, 2, 30, 31, 61, 76, 365, 730].map(formatDays)).toEqual(['1 day', '2 days', '30 days', '1 month', '2 months', '2.5 months', '1 year', '2 years'])
    expect(formatInterval({ days: 32, seconds: null })).toBe('1.1 months')
    expect(s(5)).toBe('1 minute')
    expect([plural(1, 'month'), plural(1.02, 'month', 'months', 1), plural(0, 'day')]).toEqual(['1 month', '1 month', '0 days'])
  })

  it('on the rating buttons', async () => {
    await review()
    await press('Enter')
    expect([...document.querySelectorAll('.rate-interval')].map((e) => e.textContent)).toEqual(['5 minutes', '13 days', '24 days', '1 month'])
  })
})
