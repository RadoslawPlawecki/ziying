// Suspend acts at once and shows "日 suspended" with Undo for 8 s; Undo (or Ctrl/Cmd+Z) puts back the cards it changed.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { SuspendButton } from './components/ItemActions'
import ToastHost, { showUndoToast, UNDO_MS } from './components/Toast'
import { mockFetch } from './testUtils'

beforeEach(() => clearApiCache())
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

function setup(suspended = false) {
  const calls = mockFetch((url) => (url.endsWith('/characters/7/suspend') ? { cards: 2, changed: [11, 12], suspended: !suspended } : {}))
  const onDone = vi.fn()
  render(<><SuspendButton entity="characters" id={7} name="日" suspended={suspended} onDone={onDone} /><ToastHost /></>)
  return { calls, onDone }
}

describe('Suspend with Undo', () => {
  it('suspends at once, no dialog; the toast offers Undo, which unsuspends exactly the changed cards', async () => {
    const { calls, onDone } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Suspend from review' }))
    await waitFor(() => expect(screen.getByText('日')).toBeTruthy())
    expect(document.querySelector('[aria-modal="true"]')).toBeNull()
    expect(document.querySelector('.toast-title')!.textContent).toBe('日 suspended')
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([['POST', '/api/content/characters/7/suspend', { suspended: true }]])
    expect(onDone).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(calls).toHaveLength(2))
    expect([calls[1].url, calls[1].body]).toEqual(['/api/cards/suspend', { card_ids: [11, 12], suspended: false }])
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(2))
    expect(document.querySelector('.toast-box')).toBeNull()
  })

  it('Ctrl+Z runs Undo while the toast is shown, before any page key; not in a field; the toast goes after 8 s', async () => {
    const { calls } = setup()
    const page = vi.fn()
    window.addEventListener('keydown', page)
    fireEvent.click(screen.getByRole('button', { name: 'Suspend from review' }))
    await waitFor(() => expect(document.querySelector('.toast-box')).not.toBeNull())
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: 'z', ctrlKey: true })
    expect(calls).toHaveLength(1) // a field keeps its own undo
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[1].url).toBe('/api/cards/suspend')
    expect(page.mock.calls.filter(([e]) => (e as KeyboardEvent).key === 'z' && (e as KeyboardEvent).target === document.body)).toHaveLength(0)
    window.removeEventListener('keydown', page)
    input.remove()
  })

  it('a toast with Undo stays 8 s', () => {
    vi.useFakeTimers()
    render(<ToastHost />)
    act(() => showUndoToast('日 unsuspended', () => {}))
    act(() => { vi.advanceTimersByTime(UNDO_MS - 500) })
    expect(document.querySelector('.toast-title')?.textContent).toBe('日 unsuspended')
    act(() => { vi.advanceTimersByTime(600) })
    expect(document.querySelector('.toast-box')).toBeNull()
  })
})
