// Suspend acts at once and shows "日 suspended" with Undo for 8 s; Undo (or Ctrl/Cmd+Z) puts back the cards it changed.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { suspendCard, suspendItem } from './components/ItemActions'
import ToastHost, { showToast, showUndoToast, toastOf, UNDO_MS } from './components/Toast'
import { added, deleted, suspendedItem, wordHidden, wordShown } from './toastText'
import { mockFetch } from './testUtils'

beforeEach(() => clearApiCache())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** As the delete dialog's "Suspend instead" does it. */
function Turn({ suspended, onDone }: { suspended: boolean; onDone: () => void }) {
  return (
    <button type="button" onClick={() => suspendItem('characters', 7, !suspended, '日', onDone)}>
      {suspended ? 'Resume' : 'Suspend'}
    </button>
  )
}

function setup(suspended = false) {
  const calls = mockFetch((url) => (url.endsWith('/characters/7/suspend') ? { cards: 2, changed: [11, 12], suspended: !suspended } : {}))
  const onDone = vi.fn()
  render(
    <>
      <Turn suspended={suspended} onDone={onDone} />
      <ToastHost />
    </>,
  )
  return { calls, onDone }
}

describe('Suspend with Undo', () => {
  it('suspends at once, no dialog; the toast offers Undo, which resumes exactly the changed cards', async () => {
    const { calls, onDone } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }))
    await waitFor(() => expect(screen.getByText('日')).toBeTruthy())
    expect(document.querySelector('[aria-modal="true"]')).toBeNull()
    expect(document.querySelector('.toast-text')!.textContent).toBe('日 suspended')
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
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }))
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

  it('Ctrl+Z works from the very moment the toast is in the page', async () => {
    const { calls } = setup()
    const seen = new MutationObserver(() => {
      if (!document.querySelector('.toast-box')) return
      seen.disconnect()
      fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }) // before anything React does later
    })
    seen.observe(document.body, { childList: true, subtree: true })
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }))
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[1].url).toBe('/api/cards/suspend')
  })

  it('a toast with Undo stays 8 s', () => {
    vi.useFakeTimers()
    render(<ToastHost />)
    act(() => showUndoToast('suspend:日', suspendedItem('日', false), () => {}))
    act(() => {
      vi.advanceTimersByTime(UNDO_MS - 500)
    })
    expect(document.querySelector('.toast-text')?.textContent).toBe('日 resumed')
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(document.querySelector('.toast-box')).toBeNull()
  })
})

describe('a new toast about the same item takes the place of the older one', () => {
  const texts = () => [...document.querySelectorAll('.toast-text')].map((t) => t.textContent)
  const none = () => {}

  it('a word not suggested, then suggested again; an item added, then deleted; another item’s toast stays', () => {
    render(<ToastHost />)
    act(() => {
      showUndoToast(toastOf('word', '包子'), wordHidden('包子'), none)
      showUndoToast(toastOf('word', '中国'), wordHidden('中国'), none)
    })
    act(() => showUndoToast(toastOf('word', '包子'), wordShown('包子'), none))
    expect(texts()).toEqual(['中国 won’t be suggested again', '包子 is suggested again'])
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(2)
    act(() => {
      showToast({ id: toastOf('item', 'words/3'), text: added('本子', 2) })
    })
    act(() => {
      showToast({ id: toastOf('item', 'words/3'), text: deleted('本子') })
    })
    expect(texts()).toEqual(['中国 won’t be suggested again', '包子 is suggested again', '本子 deleted'])
  })

  it('an item suspended, then resumed; a card of it, then the whole item, and the other way round', async () => {
    mockFetch((url, _m, body: { suspended: boolean }) => (url.includes('/content/') ? { changed: [11, 12], suspended: body.suspended } : { title: '日 rì' }))
    render(
      <>
        <Turn suspended={false} onDone={none} />
        <Turn suspended onDone={none} />
        <ToastHost />
      </>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }))
    await waitFor(() => expect(texts()).toEqual(['日 suspended']))
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(texts()).toEqual(['日 resumed']))
    await act(() => suspendCard(11, true, 'Scene (read)', none))
    expect(texts()).toEqual(['Scene (read) for 日 rì suspended'])
    await act(() => suspendCard(12, true, 'Scene (write)', none))
    expect(texts()).toEqual(['Scene (read) for 日 rì suspended', 'Scene (write) for 日 rì suspended']) // two cards, two messages
    await act(() => suspendCard(12, false, 'Scene (write)', none))
    expect(texts()).toEqual(['Scene (read) for 日 rì suspended', 'Scene (write) for 日 rì resumed'])
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(texts()).toEqual(['日 resumed']))
  })
})
