/* The user's own guest categories: made in Settings and in a guest's form, renamed, deleted with Undo; without any, the Guests
   list neither filters nor groups by them. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache, type GuestCategory } from './api'
import GuestCategories from './components/GuestCategories'
import Toaster from './components/Toast'
import GuestsPage from './pages/Guests'
import { SettingsProvider } from './settings'
import { errorResponse, mockFetch, testSettings, tick, toastTexts } from './testUtils'

beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** A small server: the categories, and guests that are in them. */
function serve(list: GuestCategory[], guests: Record<string, unknown>[] = []) {
  let now = list
  const gone: Record<number, GuestCategory> = {}
  const calls = mockFetch((url, method, body) => {
    const id = Number(url.split('/').pop())
    if (url === '/api/settings') return { ...testSettings(), guest_categories: now }
    if (url === '/api/content/guests' && method === 'GET') return guests
    if (url === '/api/content/guests') return { id: 50, missing: [], ...body }
    if (url === '/api/guest-categories/restore') {
      now = [...now, { id: 9, name: body.name, guests: body.guest_ids.length }]
      return { id: 9, guest_categories: now }
    }
    if (!url.startsWith('/api/guest-categories')) return undefined
    if (method === 'DELETE') {
      gone[id] = now.find((c) => c.id === id)!
      now = now.filter((c) => c.id !== id)
      return { deleted: { id, name: gone[id].name, position: 1, guest_ids: [...Array(gone[id].guests).keys()] }, guest_categories: now }
    }
    if (now.some((c) => c.id !== id && c.name.toLowerCase() === body.name.trim().toLowerCase()))
      return errorResponse(400, { detail: `You already have a category called ${body.name.trim()}`, field: 'name' })
    if (method === 'PUT') {
      now = now.map((c) => (c.id === id ? { ...c, name: body.name.trim() } : c))
      return { id, guest_categories: now }
    }
    now = [...now, { id: 7, name: body.name.trim(), guests: 0 }]
    return { id: 7, guest_categories: now }
  })
  return { calls, writes: () => calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.url, c.body]) }
}
const show = async (list: GuestCategory[], node: React.ReactNode) => {
  await act(async () => {
    render(
      <SettingsProvider initial={{ ...testSettings(), guest_categories: list }}>
        {node}
        <Toaster />
      </SettingsProvider>,
    )
    await tick()
  })
}
const press = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
    await tick()
  })
const TWO: GuestCategory[] = [
  { id: 1, name: 'Neighbours', guests: 2 },
  { id: 2, name: 'Work', guests: 0 },
]
const fields = () => [...document.querySelectorAll<HTMLInputElement>('.category-row input')].map((i) => i.value)

describe('Settings, Guest categories', () => {
  it('none: the sentence and the button; a new one is named in a dialog', async () => {
    const { writes } = serve([])
    await show([], <GuestCategories />)
    expect(screen.getByText(/^Group your guests in your own way/)).toBeTruthy()
    expect(document.querySelector('.category-list')).toBeNull()
    await press('Add a category')
    const d = within(screen.getByRole('dialog', { name: 'New category' }))
    expect(document.activeElement).toBe(d.getByLabelText('Name'))
    fireEvent.change(d.getByLabelText('Name'), { target: { value: 'From films' } })
    await act(async () => {
      fireEvent.submit(screen.getByRole('dialog').querySelector('form')!)
      await tick()
    })
    expect(writes()).toEqual([['POST', '/api/guest-categories', { name: 'From films' }]])
    expect(fields()).toEqual(['From films'])
    expect(screen.getByText('No guests yet')).toBeTruthy()
  })

  it('a name is saved when its field is left; one that is taken is said under it and what was typed stays; Esc puts the old one back', async () => {
    const { writes } = serve(TWO)
    await show(TWO, <GuestCategories />)
    const field = screen.getByLabelText('Name of the category Work')
    const type = (value: string) =>
      act(async () => {
        fireEvent.change(field, { target: { value } })
        fireEvent.blur(field)
        await tick()
      })
    await type('neighbours')
    expect(document.querySelector('.category-row .field-error')?.textContent).toBe('You already have a category called neighbours')
    expect([field.getAttribute('aria-invalid'), fields()[1]]).toEqual(['true', 'neighbours'])
    fireEvent.keyDown(field, { key: 'Escape' })
    expect([fields()[1], document.querySelector('.category-row .field-error')]).toEqual(['Work', null])
    await type('Work')
    expect(writes()).toHaveLength(1) // nothing changed, nothing sent
    await type('School')
    expect(writes()[1]).toEqual(['PUT', '/api/guest-categories/2', { name: 'School' }])
    expect(toastTexts()).toEqual(['Work renamed to School'])
  })

  it('deleting one with guests asks and says how many; Undo brings it back; one without goes at once', async () => {
    const { writes } = serve(TWO)
    await show(TWO, <GuestCategories />)
    await press('Delete Neighbours')
    const d = within(screen.getByRole('dialog', { name: 'Delete Neighbours?' }))
    expect(d.getByText(/^2 guests will have no category then/)).toBeTruthy()
    expect(writes()).toEqual([])
    await act(async () => {
      fireEvent.click(d.getByRole('button', { name: 'Delete' }))
      await tick()
    })
    await waitFor(() => expect(fields()).toEqual(['Work']))
    expect(toastTexts()).toEqual(['Neighbours deleted / 2 guests have no category now'])
    await press(/^Undo/)
    expect(writes()[1]).toEqual(['POST', '/api/guest-categories/restore', { name: 'Neighbours', position: 1, guest_ids: [0, 1] }])
    expect(fields()).toEqual(['Work', 'Neighbours'])
    await press('Delete Work')
    expect(screen.queryByRole('dialog', { name: 'Delete Work?' })).toBeNull()
    expect(fields()).toEqual(['Neighbours'])
  })

  it('at twelve the button is off and says why', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `Category ${i}`, guests: 0 }))
    serve(many)
    await show(many, <GuestCategories />)
    const add = screen.getByRole('button', { name: 'Add a category' })
    expect([add.getAttribute('aria-disabled'), document.getElementById(add.getAttribute('aria-describedby')!)?.textContent]).toEqual([
      'true',
      'You can have at most 12 categories',
    ])
    await press('Add a category')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Guests', () => {
  const guest = (id: number, initial: string, category_id: number | null) => ({
    id,
    initial,
    name: initial,
    category_id,
    category: TWO.find((c) => c.id === category_id)?.name ?? null,
    notes: null,
    level: null,
    level_effective: 1,
    missing: [],
    used_by: 0,
    card_state: 'new',
    status: 'new',
  })
  const GUESTS = [guest(1, 'b-', null), guest(2, 'd-', 2), guest(3, 'g-', 1)]
  const options = () => screen.getAllByRole('option').map((o) => o.textContent)
  const openDialog = async (list: GuestCategory[], params = '') => {
    const s = serve(list, list.length ? GUESTS : GUESTS.map((g) => ({ ...g, category_id: null, category: null })))
    await show(list, <GuestsPage params={new URLSearchParams(params)} />)
    return s
  }

  it('grouped by the categories in their order, then No category', async () => {
    await openDialog(TWO)
    const text = document.querySelector('.page')!.textContent!
    const at = ['Neighbours', 'Work', 'No category'].map((t) => text.indexOf(t))
    expect(at.every((x) => x >= 0) && at[0] < at[1] && at[1] < at[2]).toBe(true)
  })

  it('without any: no grouping, no filter, no column, and the form offers only a new one, made without leaving it', async () => {
    const { writes } = await openDialog([], 'category=2')
    expect(document.querySelector('.page')!.textContent).not.toMatch(/categor/i)
    expect(document.querySelector('.page')!.textContent).toContain('b-') // the filter in an old address filters nothing
    await press('New guest')
    fireEvent.change(screen.getByLabelText('Initial'), { target: { value: 'f-' } })
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Flora' } })
    const select = screen.getByRole('combobox', { name: /^Category/ })
    expect(select.querySelector('.select-text')?.textContent).toBe('No category')
    fireEvent.click(select)
    expect(options()).toEqual(['Add a category…'])
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'Add a category…' }))
      await tick()
    })
    const d = within(screen.getByRole('dialog', { name: 'New category' }))
    fireEvent.change(d.getByLabelText('Name'), { target: { value: 'School' } })
    await act(async () => {
      fireEvent.submit(screen.getByRole('dialog', { name: 'New category' }).querySelector('form')!)
      await tick()
    })
    expect(writes()).toEqual([['POST', '/api/guest-categories', { name: 'School' }]]) // the guest's own form was not sent
    await waitFor(() => expect(screen.getByRole('combobox', { name: /^Category/ }).querySelector('.select-text')?.textContent).toBe('School'))
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Flora')
    fireEvent.click(screen.getByRole('combobox', { name: /^Category/ }))
    expect(options()).toEqual(['No category', 'School', 'Add a category…'])
    fireEvent.click(screen.getByRole('option', { name: 'School' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Create(Ctrl|⌘|$)/ }))
      await tick(60)
    })
    expect(writes()[1]).toEqual(['POST', '/api/content/guests', { initial: 'f-', name: 'Flora', category_id: '7', level: null, notes: null }])
  })
})
