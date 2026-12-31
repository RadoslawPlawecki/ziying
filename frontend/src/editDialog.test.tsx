// The edit dialog of a guest or an object asks before it loses what was typed; Suspend is the pause icon of its card.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { canLeave, setLeaveGuard } from './App'
import type { CardRow } from './components/CardRows'
import ItemDialog from './components/ItemDialog'
import { LEVEL_AND_NOTES } from './components/dialogFields'
import { mockFetch } from './testUtils'

beforeEach(() => {
  clearApiCache()
  setLeaveGuard(null)
  window.location.hash = '#/library/guests'
})
afterEach(() => {
  cleanup()
  setLeaveGuard(null)
  vi.unstubAllGlobals()
})

const card: CardRow = { id: 5, kind: 'guest', state: 'review', suspended: 0, due_at: '2026-12-30T03:00:00Z', interval_days: 3 }
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30))
  })

async function open() {
  const calls = mockFetch((url) =>
    url.includes('/characters?') ? { total: 1, characters: [{ id: 9, hanzi: '日', keyword: 'day', pinyin: 'rì', tone: 4 }] } : { title: 'zh-' },
  )
  const onClose = vi.fn(),
    onSaved = vi.fn(),
    onOpenCharacter = vi.fn()
  render(
    <ItemDialog
      entity="guests"
      id={1}
      title="guest zh-"
      keyText="zh-"
      named={() => 'zh- Zachary'}
      suspended={false}
      usedBy={1}
      usedHref="#/library/characters?guest_id=1"
      onClose={onClose}
      onSaved={onSaved}
      onOpenCharacter={onOpenCharacter}
      cards={[card]}
      initial={{ name: 'Zachary', level: '2', notes: '' }}
      fields={[{ key: 'name', label: 'Name', required: true }, ...LEVEL_AND_NOTES]}
    />,
  )
  await settle()
  return { calls, onClose, onSaved, onOpenCharacter }
}
const name = () => screen.getByDisplayValue(/Zachary/) as HTMLInputElement
const type = (v: string) => fireEvent.change(name(), { target: { value: v } })
const esc = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
const button = (n: string | RegExp) => screen.getByRole('button', { name: n })
const asked = () => screen.queryByText('Discard changes?') !== null

describe('unsaved changes in the edit dialog', () => {
  it('nothing changed, or put back as it was: Esc, ✕ and Cancel close at once, and any link may leave', async () => {
    const { onClose } = await open()
    esc()
    fireEvent.click(button('Cancel'))
    fireEvent.click(button('Close'))
    expect(onClose).toHaveBeenCalledTimes(3)
    type('Zachary K')
    type('Zachary')
    esc()
    expect([onClose.mock.calls.length, asked(), canLeave('/')]).toEqual([4, false, true])
  })

  it('something changed: Esc, ✕ and Cancel ask; Keep editing has the focus and gives it back to the field; Discard closes', async () => {
    const { onClose } = await open()
    name().focus()
    type('Zachary K')
    for (const way of [esc, () => fireEvent.click(button('Close')), () => fireEvent.click(button('Cancel'))]) {
      way()
      expect(asked()).toBe(true)
      expect(document.activeElement).toBe(button('Keep editing'))
      fireEvent.click(button('Keep editing'))
      expect(document.activeElement).toBe(name()) // at once: a frame later it could take the focus out of a field being typed in
      await settle()
      expect([asked(), name().value]).toEqual([false, 'Zachary K'])
    }
    esc()
    esc() // the second Esc is Keep editing
    expect([asked(), onClose.mock.calls.length]).toEqual([false, 0])
    esc()
    fireEvent.click(button('Discard'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Back and links ask too, also from the delete step; Discard then goes there', async () => {
    await open()
    type('Zachary K')
    let left = true
    act(() => {
      left = canLeave('/library/characters')
    })
    expect([left, asked()]).toEqual([false, true])
    fireEvent.click(button('Keep editing'))
    fireEvent.click(button('Delete…'))
    await settle()
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toMatch(/is in use$/)
    act(() => {
      left = canLeave('/library/characters')
    })
    expect([left, asked()]).toEqual([false, true])
    fireEvent.click(button('Discard'))
    expect(window.location.hash).toBe('#/library/characters')
    expect(canLeave('/')).toBe(true)
  })

  it('a character of "Used by" asks first', async () => {
    const { onOpenCharacter } = await open()
    fireEvent.click(button(/^日/))
    expect(onOpenCharacter).toHaveBeenCalledTimes(1)
    type('Zachary K')
    fireEvent.click(button(/^日/))
    expect([asked(), onOpenCharacter.mock.calls.length]).toEqual([true, 1])
    fireEvent.click(button('Discard'))
    expect(onOpenCharacter.mock.calls).toEqual([[9], [9]])
  })

  it('Suspend and the history are no changes: Suspend keeps the dialog and what is typed, and closing asks nothing', async () => {
    const { calls, onClose, onSaved } = await open()
    fireEvent.click(button(/^Suspend /))
    await settle()
    expect(calls.filter((c) => c.method !== 'GET').map((c) => c.url)).toEqual(['/api/cards/5/suspend'])
    expect([onSaved.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 0])
    esc()
    expect([asked(), onClose.mock.calls.length]).toEqual([false, 1])
  })

  it('saving leaves without a question', async () => {
    const { onClose } = await open()
    type('Zachary K')
    fireEvent.click(button('Save'))
    await settle()
    expect([onClose.mock.calls.length, asked(), canLeave('/')]).toEqual([1, false, true])
  })
})
