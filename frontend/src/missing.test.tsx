// A form's button is never off for something missing: pressed, it says what to do under each such field and goes to the first.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache, type Match } from './api'
import { CreateFromPicker, EntityPicker, type LookupType } from './components/Pickers'
import { ScopePicker } from './pages/Dashboard'
import NeedsAttentionPage from './pages/NeedsAttention'
import { SettingsProvider } from './settings'
import { errorResponse, mockFetch, testSettings, tick } from './testUtils'

beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = (node: React.ReactNode) => render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
const errors = (root: ParentNode = document) => [...root.querySelectorAll('.field-error')].map((e) => e.textContent)
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const submit = async (root: Element) => {
  await act(async () => {
    fireEvent.submit(root.querySelector('form') ?? root)
    await tick()
  })
}

describe('Create from a picker', () => {
  const all: [LookupType, string, [string, string][], string[]][] = [
    [
      'guest',
      '/api/content/guests',
      [
        ['Initial', 'f-'],
        ['Name', 'Flora'],
      ],
      ['Add an initial, such as f-', 'Add a name'],
    ],
    [
      'place',
      '/api/content/places',
      [
        ['Final', '-ei'],
        ['Name', 'Meeting room'],
      ],
      ['Add a final, such as -ei', 'Add a name'],
    ],
    [
      'object',
      '/api/content/objects',
      [
        ['Glyph', '冫'],
        ['Meaning', 'Ice'],
      ],
      ['Add a glyph', 'Add a meaning'],
    ],
  ]
  it.each(all)('%s: the button always works; each sentence goes as its field is right', async (kind, path, fill, say) => {
    const calls = mockFetch((url) => (url === path ? { id: 4, category: null } : {})),
      created = vi.fn()
    show(<CreateFromPicker type={kind} text="" onClose={() => {}} onCreated={created} />)
    const button = screen.getByRole('button', { name: `Create ${kind}` }) as HTMLButtonElement
    expect([button.disabled, errors()]).toEqual([false, []])
    await submit(document.querySelector('.modal')!)
    expect(errors()).toEqual(say)
    expect(document.activeElement).toBe(screen.getByLabelText(fill[0][0]))
    expect(calls.filter((c) => c.method === 'POST')).toEqual([])
    for (const [i, [label, value]] of fill.entries()) {
      expect(screen.getByLabelText(label).getAttribute('aria-invalid')).toBe('true')
      type(label, value)
      expect(errors()).toEqual(say.slice(i + 1))
      expect(screen.getByLabelText(label).getAttribute('aria-invalid')).toBeNull()
    }
    await submit(document.querySelector('.modal')!)
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual([path])
    expect(created).toHaveBeenCalledTimes(1)
  })

  it('a key that exists already: said under its field, everything typed stays', async () => {
    mockFetch(() => errorResponse(409, { detail: { message: 'There is already a place with this final', field: 'final' } }))
    show(<CreateFromPicker type="place" text="-ei" onClose={() => {}} onCreated={() => {}} />)
    type('Name', 'Meeting room')
    await submit(document.querySelector('.modal')!)
    expect(document.querySelectorAll('.field-error, .error')).toHaveLength(1)
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Meeting room')
  })

  it('closing: at once with nothing typed, else it asks; the text in the picker and the form behind stay', async () => {
    mockFetch((url) => (url.startsWith('/api/lookup') ? [] : {}))
    const sent = vi.fn()
    function Behind() {
      const [m, setM] = useState<Match | null>(null)
      return (
        <form
          aria-label="behind"
          onSubmit={(e) => {
            e.preventDefault()
            sent()
          }}
        >
          <EntityPicker type="guest" value={m} onChange={setM} />
        </form>
      )
    }
    show(<Behind />)
    const open = async () => {
      const box = screen.getByRole('combobox', { name: 'Guest' })
      fireEvent.focus(box)
      fireEvent.change(box, { target: { value: 'Flora' } })
      await act(async () => {
        await tick(150)
      })
      fireEvent.click(screen.getByRole('option', { name: /Create guest/ }))
      return within(await screen.findByRole('dialog', { name: 'Create guest' }))
    }
    let d = await open()
    fireEvent.click(d.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect((screen.getByRole('combobox', { name: 'Guest' }) as HTMLInputElement).value).toBe('Flora')
    d = await open()
    expect((d.getByLabelText('Name') as HTMLInputElement).value).toBe('Flora')
    fireEvent.change(d.getByLabelText('Initial'), { target: { value: 'f-' } })
    fireEvent.change(d.getByLabelText('Name'), { target: { value: '' } })
    await submit(screen.getByRole('dialog'))
    expect(errors()).toEqual(['Add a name'])
    expect(sent).not.toHaveBeenCalled() // the form behind never hears of it
    fireEvent.click(d.getByRole('button', { name: 'Cancel' }))
    expect(d.getByText('Discard this new guest?')).toBeTruthy()
    fireEvent.click(d.getByRole('button', { name: 'Keep editing' }))
    expect((d.getByLabelText('Initial') as HTMLInputElement).value).toBe('f-')
  })
})

describe('Needs attention', () => {
  const row = {
    id: 7,
    key: '日',
    name: null,
    level: 1,
    problems: ['No keyword'],
    fields: ['keyword', 'pinyin', 'tone', 'guest', 'objects', 'spot'],
    values: { keyword: null, pinyin: null, tone: null, level: 1 },
    spot: { place_id: 3, place: '-ei', place_name: 'Meeting room', tone: 4 },
  }
  it('Save says what to do under each field, the same as the character form', async () => {
    const calls = mockFetch((url) =>
      url === '/api/needs-attention' ? { total: 1, characters: [row], guests: [], places: [], objects: [] } : url.startsWith('/api/lookup') ? [] : {},
    )
    show(<NeedsAttentionPage />)
    const save = (await screen.findByRole('button', { name: 'Save' })) as HTMLButtonElement
    expect([save.disabled, errors()]).toEqual([false, []])
    await submit(document.querySelector('.fixer')!)
    expect(errors()).toEqual(['Add a keyword', 'Add the pinyin', 'Choose a tone', 'Choose a guest', 'Add at least one object', 'Name the spot'])
    expect(document.activeElement).toBe(screen.getByLabelText('Keyword'))
    type('Keyword', 'sun')
    type(/^Pinyin/, 'zzz')
    expect(errors().slice(0, 2)).toEqual(['zzz is not pinyin. Try gān or gan1', 'Choose a tone'])
    type(/^Name the spot/, 'Welcome desk')
    expect(errors()).not.toContain('Name the spot')
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([])
  })
})

describe('Start review for some levels', () => {
  it('off without a level, and says why', () => {
    mockFetch(() => ({}))
    show(<ScopePicker levels={[1, 2, 3]} initialLevel={2} />)
    const start = () => screen.getByRole('button', { name: 'Start review' }) as HTMLButtonElement
    const why = () => {
      const id = start().getAttribute('aria-describedby')
      return [start().disabled, id && document.getElementById(id)!.textContent]
    }
    expect(why()).toEqual([false, null])
    type('Level', '')
    expect(why()).toEqual([true, 'Choose a level'])
    fireEvent.click(screen.getByLabelText('Levels'))
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Levels from… to…' }))
    fireEvent.click(screen.getByRole('option', { name: 'Levels from… to…' }))
    expect(why()).toEqual([true, 'Choose both levels'])
    type('From level', '1')
    expect(why()).toEqual([false, null])
    type('To level', '')
    expect(why()).toEqual([true, 'Choose both levels'])
  })
})
