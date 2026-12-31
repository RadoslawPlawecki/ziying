// The cards of an item, one row each, in the character form and in the side panel (feedback of 27 December 2026).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import CardRows, { type CardRow } from './components/CardRows'
import ToastHost from './components/Toast'
import { cardDue, cardLine } from './format'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings } from './testUtils'

afterEach(() => {
  cleanup()
  clearApiCache()
  vi.unstubAllGlobals()
})
const at = (y: number, m: number, d: number, h = 4, mi = 0) => new Date(y, m - 1, d, h, mi).toISOString()

describe('when a card is due', () => {
  const now = new Date(2026, 11, 27, 12, 0)
  const line = (due: string, over: object = {}, n = now, short = false) => cardLine({ state: 'review', due_at: due, interval_days: 6, ...over }, 4, n, short)
  it('a day card: today or its full date with the year, never a time', () => {
    expect(line(at(2026, 12, 27))).toBe('Due today, interval 6 days')
    expect(line(at(2026, 12, 20))).toBe('Due today, interval 6 days') // overdue: still to do today
    expect(line(at(2026, 12, 28))).toBe('Due 28 December 2026, interval 6 days')
    expect(line(at(2027, 9, 24), { interval_days: 269 })).toBe('Due 24 September 2027, interval 269 days')
    expect(line(at(2026, 12, 27), {}, new Date(2026, 11, 27, 2, 0))).toBe('Due 27 December 2026, interval 6 days') // before 04:00 it is still the 26th
  })
  it('short on a phone: the year only when it is another one', () => {
    expect(line(at(2026, 12, 28), {}, now, true)).toBe('Due 28 Dec, interval 6 days')
    expect(line(at(2027, 2, 11), { interval_days: 46 }, now, true)).toBe('Due 11 Feb 2027, interval 46 days')
  })
  it('a learning card: the time only today', () => {
    expect(line(at(2026, 12, 27, 14, 35), { state: 'learning', interval_days: null })).toBe('Due today, 14:35')
    expect(line(at(2026, 12, 27, 14, 35), { state: 'relearning' })).toBe('Due today, 14:35')
    expect(line(at(2026, 12, 28, 14, 35), { state: 'learning' })).toBe('Due 28 December 2026')
    expect(line(at(2026, 12, 25, 14, 35), { state: 'learning' })).toBe('Due today')
  })
  it('new and suspended', () => {
    expect(line(at(2026, 12, 27), { state: 'new' })).toBe('Not reviewed yet')
    expect(cardDue({ state: 'review', suspended: 1, due_at: at(2026, 12, 27) }, 4, now)).toBe('Not in reviews')
  })
})

describe('the rows', () => {
  const cards: CardRow[] = [
    { id: 11, kind: 'scene_read', state: 'review', status: 'mastered', suspended: 0, due_at: at(2099, 9, 24), interval_days: 269 },
    { id: 12, kind: 'scene_write', state: 'review', status: 'suspended', suspended: 1, due_at: at(2026, 12, 20), interval_days: 6 },
    { id: 13, kind: 'object', state: 'new', status: 'new', suspended: 0, due_at: null, interval_days: null },
  ]
  /** The rows as a page holds them: the server's answer to suspend and resume comes back in. */
  const show = () => {
    let now = cards
    const calls = mockFetch((u, _m, body) => {
      const m = /\/api\/cards\/(\d+)\/suspend/.exec(u)
      if (m) {
        now = now.map((c) => (c.id === Number(m[1]) ? { ...c, suspended: body.suspended ? 1 : 0, status: body.suspended ? 'suspended' : 'review' } : c))
        return { title: '年 nián' }
      }
      return u.endsWith('/history')
        ? {
            key: '年',
            name: 'year',
            card: { ...cards[0], lapses: 0 },
            history: [{ id: 1, reviewed_at: at(2026, 12, 20), rating: 3, think_ms: 4500, typed_answer: null, state_after: 'review', interval_after: 46 }],
          }
        : {}
    })
    const onChange = vi.fn()
    function Page() {
      const [rows, setRows] = useState(now)
      return (
        <CardRows
          cards={rows}
          of="年"
          onChange={() => {
            onChange()
            setRows(now)
          }}
        />
      )
    }
    render(
      <SettingsProvider initial={testSettings()}>
        <Page />
        <ToastHost />
      </SettingsProvider>,
    )
    return { calls, onChange }
  }
  const text = () =>
    [...document.querySelectorAll('.card-rows li')].map((li) => [...li.querySelectorAll('b, .card-row-due, .st-chip')].map((x) => x.textContent))
  const button = (name: string) => screen.getByRole('button', { name })
  const icon = (b: HTMLElement) => b.querySelector('svg')!.outerHTML

  it('the kind with its state beside it, the full date under them, two icon buttons with tooltips and no menu', () => {
    show()
    expect(text()).toEqual([
      ['Scene (read)', 'Mastered', 'Due 24 September 2099, interval 269 days'],
      ['Scene (write)', 'Suspended', 'Not in reviews'],
      ['Object review', 'New', 'Not reviewed yet'],
    ])
    expect([...document.querySelectorAll<HTMLElement>('.card-rows li:first-child button')].map((b) => [b.dataset.tip, b.title, b.className])).toEqual([
      ['History of 年', '', 'tool-btn'],
      ['Suspend', '', 'tool-btn'],
    ])
    expect(button('Resume Scene (write)').dataset.tip).toBe('Resume')
    expect(icon(button('Resume Scene (write)'))).not.toBe(icon(button('Suspend Scene (read)')))
    expect(document.querySelector('[aria-haspopup="menu"]')).toBeNull()
    const none = [...document.querySelectorAll<HTMLElement>('.card-rows li:last-child button')][0]
    expect([none.dataset.tip, none.getAttribute('aria-disabled')]).toEqual(['Not reviewed yet', 'true'])
  })

  it('Suspend and Undo: at once, one toast, the icon and its tooltip change, the due date and the interval are the same after', async () => {
    const { calls, onChange } = show()
    const before = text()[0]
    await act(async () => {
      fireEvent.click(button('Suspend Scene (read)'))
    })
    expect(document.querySelector('.toast-text')!.textContent).toBe('Scene (read) suspended')
    expect(text()[0]).toEqual(['Scene (read)', 'Suspended', 'Not in reviews'])
    expect(button('Resume Scene (read)').dataset.tip).toBe('Resume')
    await act(async () => {
      fireEvent.click(button('Undo'))
    })
    expect(calls.map((c) => [c.url, c.body])).toEqual([
      ['/api/cards/11/suspend', { suspended: true }],
      ['/api/cards/11/suspend', { suspended: false }],
    ])
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(text()[0][2]).toBe(before[2])
    expect(button('Suspend Scene (read)').dataset.tip).toBe('Suspend')
  })
  it('Resume', async () => {
    const { calls } = show()
    await act(async () => {
      fireEvent.click(button('Resume Scene (write)'))
    })
    expect(calls[0].body).toEqual({ suspended: false })
    expect(document.querySelector('.toast-text')!.textContent).toBe('Scene (write) resumed')
  })
  it('History opens the dialog', async () => {
    show()
    fireEvent.click(button('History of 年, Scene (read)'))
    const box = await screen.findByRole('dialog')
    expect(box.textContent).toContain('Next review on 24 September 2099')
  })
})
