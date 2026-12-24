// Rating a card: how it was given, the first 300 ms, held keys, the toast with Undo, C on the canvas; changing a rating
// in the session summary; the interval labels.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SummaryCard } from './api'
import ToastHost from './components/Toast'
import { formatDays, formatInterval, plural } from './format'
import ReviewPage from './pages/Review'
import SummaryPage from './pages/Summary'
import { rateGuard } from './rateGuard'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings } from './testUtils'

const clearRect = vi.fn()
beforeEach(() => {
  clearRect.mockClear()
  window.HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve())
  window.HTMLMediaElement.prototype.pause = vi.fn()
  window.HTMLCanvasElement.prototype.getContext = (() => ({ scale() {}, clearRect, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} })) as never
})
afterEach(() => { cleanup(); rateGuard.ms = 0; vi.unstubAllGlobals() })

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
  render(<SettingsProvider initial={testSettings()}><ReviewPage params={new URLSearchParams('mode=due')} /><ToastHost /></SettingsProvider>)
  await screen.findByRole('button', { name: /Show answer/ })
  await settle()
  const rated = () => calls.filter((c) => c.url === '/api/sessions/1/answer').map((c) => [(c.body as { rating: number }).rating, (c.body as { source: string }).source])
  return { calls, rated }
}
const rateButton = (r: number) => document.querySelector(`.rate-${r}`) as HTMLElement
const toasts = () => [...document.querySelectorAll('.toast-title')].map((t) => t.textContent)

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

describe('how a rating is given', () => {
  it('stores a click, a tap or the key', async () => {
    const { rated } = await review()
    await press('Enter')
    await act(async () => { fireEvent.click(rateButton(2)) })
    await settle()
    await press('Enter')
    fireEvent.pointerDown(rateButton(3), { pointerType: 'touch' })
    await act(async () => { fireEvent.click(rateButton(3)) })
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
  it('names the rating and the interval, one at a time; Undo and Ctrl+Z take the rating back', async () => {
    const { calls } = await review()
    const undos = () => calls.filter((c) => c.url === '/api/sessions/1/undo').length
    await press('Enter')
    await press('1')
    expect(toasts()).toEqual(['Incorrect, 5 minutes'])
    await press('Enter')
    await press('4')
    expect(toasts()).toEqual(['Too easy, 1 month'])
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await settle()
    expect([undos(), toasts()]).toEqual([1, []])
    await press('Enter')
    await press('1')
    await press('z', { ctrlKey: true }, document.querySelector('.answer-input')!) // from the next card's empty field
    expect([undos(), toasts()]).toEqual([2, []])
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
  it('before the answer, outside a field; the Clear button names the key', async () => {
    await review({ kind: 'scene_write', prompt: { keyword: 'from' }, free: true })
    expect(within(document.querySelector('.drawpad') as HTMLElement).getByRole('button', { name: /Clear/ }).textContent).toBe('Clear C')
    clearRect.mockClear()
    await press('c', {}, screen.getByLabelText('Character')) // typed as usual
    expect(clearRect).not.toHaveBeenCalled()
    ;(document.activeElement as HTMLElement).blur()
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
  const cong = (answers: SummaryCard['answers']): SummaryCard => ({ card_id: 27, kind: 'scene_read', label: '从 from', display: '从', name: 'from', ...link, answers })
  const summary = (cards: SummaryCard[]) => ({
    session_id: 4, filter: {}, reviewed: 2, unique_cards: 1, counts: { 1: 0, 2: 0, 3: 1, 4: 1 }, points: 0, seconds: 60, avg_think_seconds: 3,
    started_at: '2026-12-24T08:46:47+00:00', ended_at: null, phases: [], incorrect_cards: [], cards,
  })
  const wrong = [{ id: 1, rating: 1, changed: false, days: null, seconds: 300, too_easy: true }, { id: 2, rating: 3, changed: false, days: 2, seconds: null, too_easy: false }] as SummaryCard['answers']

  it('sends the new rating, shows the new summary and offers Undo; Enter on the control does not leave the page', async () => {
    let now = summary([cong(wrong)])
    const calls = mockFetch((url) => {
      if (url === '/api/sessions/4/answers/1/rating') return (now = summary([cong([{ id: 3, rating: 4, changed: true, days: 31, seconds: null, too_easy: true }])]))
      if (url === '/api/sessions/4/undo') { now = summary([cong(wrong)]); return {} }
      return url === '/api/sessions/4/summary' ? now : {}
    })
    location.hash = '#/summary/4'
    render(<SettingsProvider initial={testSettings()}><SummaryPage id={4} /><ToastHost /></SettingsProvider>)
    const region = await screen.findByRole('region', { name: 'Ratings by card' })
    const shown = () => [...region.querySelectorAll('tbody tr')].map((r) => [r.querySelector('.select-text')!.textContent, r.querySelector('td.num')!.textContent])
    expect(shown()).toEqual([['Incorrect', '5 minutes'], ['Good', '2 days']])
    const [first, second] = within(region).getAllByRole('combobox')
    fireEvent.click(second)
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Incorrect', 'Too hard', 'Good']) // rated Incorrect before it
    fireEvent.keyDown(second, { key: 'Escape' })
    fireEvent.keyDown(first, { key: 'Enter' })
    expect(location.hash).toBe('#/summary/4')
    fireEvent.click(screen.getByRole('option', { name: 'Too easy' }))
    await waitFor(() => expect(shown()).toEqual([['Too easy', '1 month']]))
    expect(calls.find((c) => c.url.endsWith('/rating'))!.body).toEqual({ rating: 4 })
    expect(toasts()).toEqual(['从: Too easy, 1 month'])
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(shown()).toEqual([['Incorrect', '5 minutes'], ['Good', '2 days']]))
  })
})
