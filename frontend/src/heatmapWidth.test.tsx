/* The Activity chart beside an open side panel: as many weeks as its tile has room for, today always among them. */
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Heatmap } from './pages/Dashboard'

const HEAD = 78 // the weekday names, the gap, the room for a month name
const own: [string, PropertyDescriptor | undefined][] = ['offsetWidth', 'getBoundingClientRect'].map((k) => [
  k,
  Object.getOwnPropertyDescriptor(HTMLElement.prototype, k),
])
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  for (const [k, d] of own) {
    if (d) Object.defineProperty(HTMLElement.prototype, k, d)
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k]
  }
})

it('measures itself as laid out, not as seen while the panel opens and scales the tile', () => {
  const observers: ((e: { contentRect: { width: number; height: number } }[]) => void)[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: (typeof observers)[number]) {
        observers.push(cb)
      }
      observe() {}
      disconnect() {}
    },
  )
  const weeks = () => document.querySelectorAll('.heat-col').length
  let scale = 1
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() {
      return this.className === 'heatmap-frame' ? HEAD + 18 * weeks() : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value() {
      return { width: this.offsetWidth * scale }
    },
  })
  const days = Array.from({ length: 112 }, (_, i) => ({ date: new Date(Date.UTC(2026, 7, 25 + i)).toISOString().slice(0, 10), count: 1, points: 1 }))
  render(<Heatmap days={days} />)
  const resize = (width: number) =>
    act(() => {
      for (const o of observers) o([{ contentRect: { width, height: 200 } }])
    })
  resize(500)
  expect(weeks()).toBe(16)
  scale = 0.62 // the panel opens: the tile is narrower at once, and drawn smaller while it moves
  resize(298)
  expect(weeks()).toBe(12)
  expect(document.querySelector(`[data-day="${days.at(-1)!.date}"]`)).toBeTruthy()
  scale = 1
  resize(500)
  expect(weeks()).toBe(16)
})
