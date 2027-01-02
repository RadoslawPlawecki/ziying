// Every way out of a form with unsaved changes asks "Discard changes?" first, and only then: Keep editing leaves the address, the text, the
// focus and the history as they were, Discard goes where the user was going. A save that waits for its values is unsaved too.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import App, { canLeave, setLeaveGuard } from './App'
import { showToast } from './components/Toast'
import { savePatience } from './components/useWaitingSave'
import { SettingsProvider } from './settings'
import { saved } from './toastText'
import { errorResponse, mockFetch, testSettings, tick, type Call } from './testUtils'

const own = { notes: null, missing: [], used_by: 0, status: 'review', reviewed: true, card_id: 1, card_state: 'review', card_suspended: 0, card_interval: 9 }
const SPOTS = [1, 2, 3, 4, 5].map((tone) => ({ place_id: 1, tone, name: tone === 5 ? null : `Spot ${tone}`, notes: null, named: true, characters: [] }))
const PLACE = { ...own, id: 1, final: '-a', name: 'Town hall', level: 1, level_effective: 1, spots: SPOTS, used_by: [] }
const GUEST = { ...own, id: 1, initial: 'd-', name: 'Daniel', category: null, category_id: null, level: 1, level_effective: 1 }
const CHARACTER = {
  id: 1,
  hanzi: '一',
  keyword: 'one',
  pinyin: 'yī',
  tone: 1,
  reading: null,
  level: 1,
  lesson_order: 1,
  scene: null,
  notes: null,
  stroke_gif_path: null,
  stroke_gif_url: null,
  source_url: null,
  guest: GUEST,
  place: { id: 1, final: '-a', name: 'Town hall' },
  spot: SPOTS[0],
  objects: [{ id: 4, glyph: '冫', meaning: 'Ice', stroke_gif_path: null }],
  audio: [],
  cards: [],
  missing: [],
  problems: [],
  linked_object: null,
  words: [],
  status: 'review',
}
const WORD = { id: 5, text: '一二', pinyin: 'yī èr', meaning: 'one two', level: 1, notes: null, locked: false, chars: [], card: null, status: 'review' }

let calls: Call[]
let answers: (url: string, method: string) => unknown // for one test: undefined takes the usual answer
const usual = savePatience.ms

beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  answers = () => undefined
  calls = mockFetch((url, method) => {
    const mine = answers(url, method)
    if (mine !== undefined) return mine
    if (/^\/api\/content\/characters\/\d+/.test(url)) return CHARACTER
    if (url === '/api/content/words/5') return WORD
    if (url === '/api/content/guests') return [GUEST]
    if (url === '/api/content/places/1') return PLACE
    if (url.startsWith('/api/existing')) return { item: null }
    if (url.startsWith('/api/dictionary/')) return { readings: [], dictionary_installed: true, strokes_installed: true }
    if (url.startsWith('/api/glyph')) return { character: null, object: null }
    if (url.startsWith('/api/spot')) return { spot: SPOTS[0] }
    if (url.startsWith('/api/words/')) return { available: true, entries: [], chars: [], locked: false, existing_id: null }
    if (url.startsWith('/resources/')) return new Response('', { status: 404 })
    if (url.startsWith('/api/content/') || url === '/api/levels') return []
    if (url.startsWith('/api/search')) return { groups: [] }
    return {}
  })
})
afterEach(() => {
  cleanup()
  setLeaveGuard(null)
  savePatience.ms = usual
  vi.unstubAllGlobals()
})

const settle = (ms = 60) =>
  act(async () => {
    await tick(ms)
  })
const hash = () => window.location.hash
const page = () => document.querySelector<HTMLElement>('.page-frame:not([inert])')!
const question = () => screen.queryByRole('dialog', { name: 'Discard changes?' })
const answer = async (name: 'Discard' | 'Keep editing') => {
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name }))
  await settle(150)
}
const go = async (to: string) => {
  act(() => {
    window.location.hash = to
  })
  await waitFor(() => expect(document.querySelectorAll('.page-frame')).toHaveLength(1))
  await settle(100)
  await waitFor(() => expect(page().firstElementChild).not.toBeNull())
}
/** The browser asks by itself before the tab is closed or loaded again. */
const browserAsks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

/** The form, opened from Guests, with Levels as the page to go Forward to. */
async function open(at: string) {
  window.history.replaceState(null, '', '#/')
  render(
    <SettingsProvider initial={testSettings()}>
      <App />
    </SettingsProvider>,
  )
  await settle()
  await go('#/library/guests')
  await go(at)
  await go('#/levels')
  act(() => window.history.back())
  await waitFor(() => expect(hash()).toBe(at))
  await settle(200)
}

interface Form {
  name: string
  at: string
  field: () => HTMLInputElement
  /** before the field is there */ start?: () => void
  typed: string
}
const labelled = (l: string | RegExp) => () => within(page()).getByLabelText<HTMLInputElement>(l)
const notes = () => within(page()).getByRole<HTMLInputElement>('textbox', { name: /^Notes/ })
const FORMS: Form[] = [
  { name: 'a new character', at: '#/characters/new', field: notes, typed: 'Two lines of ice.' },
  { name: 'a character', at: '#/characters/1', field: notes, typed: 'Two lines of ice.' },
  { name: 'a word', at: '#/words/5', field: labelled('Meaning'), typed: 'twelve' },
  {
    name: "a place's spots",
    at: '#/places/1',
    start: () => fireEvent.click(within(page()).getByRole('button', { name: 'Edit spots' })),
    field: labelled('Name of the spot for tone 1'),
    typed: 'Reading corner',
  },
  { name: "a place's name", at: '#/places/1', field: labelled('Name'), typed: 'Library' },
  {
    name: 'a spot without a name',
    at: '#/places/1',
    start: () => fireEvent.click(within(page()).getByRole('button', { name: /^Add a name/ })),
    field: labelled(/^Name of the spot for/),
    typed: 'Reading corner',
  },
]
const type = async (f: Form) => {
  f.start?.()
  const el = await waitFor(f.field)
  act(() => el.focus())
  fireEvent.change(el, { target: { value: f.typed } })
  await settle()
  return el
}

interface Way {
  name: string
  to: string
  take: () => void | Promise<void>
}
const WAYS: Way[] = [
  { name: 'a sidebar link', to: '#/library/objects', take: () => void fireEvent.click(document.querySelector('.sidebar a[href="#/library/objects"]')!) },
  {
    name: 'a G shortcut',
    to: '#/library/words',
    take: () => {
      fireEvent.keyDown(document.body, { key: 'g' })
      fireEvent.keyDown(document.body, { key: 'w' })
    },
  },
  {
    name: 'the global search',
    to: '#/import',
    take: async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'k', ctrlKey: true })
      const box = await screen.findByRole('dialog', { name: /search/i })
      fireEvent.change(within(box).getByRole('combobox'), { target: { value: 'import' } })
      await settle(250)
      fireEvent.keyDown(within(box).getByRole('combobox'), { key: 'Enter' })
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /search/i })).toBeNull())
    },
  },
  {
    name: 'Open in a toast',
    to: '#/words/5?from=toast',
    take: async () => {
      act(() => showToast({ text: saved('一二 yī èr'), link: { label: 'Open', href: '#/words/5?from=toast' } }))
      fireEvent.click(await screen.findByRole('link', { name: 'Open' }))
    },
  },
  { name: 'Back', to: '#/library/guests', take: () => act(() => window.history.back()) },
  { name: 'Forward', to: '#/levels', take: () => act(() => window.history.forward()) },
]

describe.each(FORMS)('$name with something typed', (f) => {
  it.each(WAYS)('$name: Keep editing leaves everything as it was, Discard goes there', async ({ to, take }) => {
    await open(f.at)
    const el = await type(f)
    const key = window.history.state.key,
      length = window.history.length
    await take()
    await waitFor(() => expect(question()).not.toBeNull())
    await answer('Keep editing')
    expect([question(), hash(), el.isConnected, el.value]).toEqual([null, f.at, true, f.typed])
    expect(document.activeElement).toBe(el)
    expect([window.history.state.key, window.history.length]).toEqual([key, length])
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]) // the question is no blur that saves the field

    await take()
    await answer('Discard')
    await waitFor(() => expect(hash()).toBe(to))
    await settle(150)
    expect([canLeave('/'), browserAsks(), question()]).toEqual([true, false, null])
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([])
  })

  it('closing the tab: the browser asks; with nothing typed, or typed and taken back, nobody does', async () => {
    await open(f.at)
    f.start?.()
    const el = await waitFor(f.field)
    await settle()
    expect([canLeave('/'), browserAsks()]).toEqual([true, false])
    const before = el.value
    act(() => el.focus())
    fireEvent.change(el, { target: { value: f.typed } })
    await settle()
    expect(browserAsks()).toBe(true)
    fireEvent.change(el, { target: { value: before } })
    await settle()
    expect([canLeave('/'), browserAsks()]).toEqual([true, false])
  })
})

describe('one question at a time', () => {
  it('Back twice: still one, and the last way is the one taken', async () => {
    await open('#/characters/1')
    await type(FORMS[1])
    act(() => window.history.back())
    await waitFor(() => expect(question()).not.toBeNull())
    await settle(100)
    act(() => window.history.back())
    await settle(150)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(hash()).toBe('#/characters/1')
    await answer('Discard')
    await waitFor(() => expect(hash()).toBe('#/library/guests'))
  })

  it('"Delete for good?" gives way to it', async () => {
    await open('#/characters/1')
    await type(FORMS[1])
    fireEvent.click(within(page()).getByRole('button', { name: /^Delete/ }))
    await screen.findByRole('dialog', { name: /for good/ })
    act(() => window.history.back())
    await waitFor(() => expect(question()).not.toBeNull())
    await settle(150)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })

  it("a picker's form over a character asks for itself, then the character for its own", async () => {
    await open('#/characters/1')
    await type(FORMS[1])
    fireEvent.click(screen.getByRole('button', { name: /^Guest: / }))
    const pick = screen.getByRole('combobox', { name: 'Guest' })
    fireEvent.change(pick, { target: { value: 'Linda' } })
    fireEvent.click(await screen.findByRole('option', { name: /^Create guest/ }))
    const box = await screen.findByRole('dialog', { name: 'Create guest' })
    fireEvent.change(within(box).getByLabelText('Initial'), { target: { value: 'l-' } })
    act(() => window.history.back())
    await waitFor(() => expect(box.textContent).toContain('Discard this new guest?'))
    await settle(100)
    expect([question(), hash()]).toEqual([null, '#/characters/1'])
    fireEvent.click(within(box).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(question()).not.toBeNull())
    await answer('Discard')
    await waitFor(() => expect(hash()).toBe('#/library/guests'))
  })
})

describe('a dialog with something typed', () => {
  it('New guest: every way out asks in its footer, and the field has the focus again', async () => {
    await open('#/library/objects')
    await go('#/library/guests')
    fireEvent.click(screen.getByRole('button', { name: /^New guest/ }))
    const box = await screen.findByRole('dialog', { name: 'New guest' })
    expect(browserAsks()).toBe(false)
    const notes = within(box).getByLabelText<HTMLInputElement>(/^Notes/)
    act(() => notes.focus())
    fireEvent.change(notes, { target: { value: 'Waves.' } })
    expect(browserAsks()).toBe(true)
    act(() => window.history.back())
    await waitFor(() => expect(box.textContent).toContain('Discard this new guest?'))
    await settle(100)
    fireEvent.click(within(box).getByRole('button', { name: 'Keep editing' }))
    expect([hash(), document.activeElement, notes.value]).toEqual(['#/library/guests', notes, 'Waves.'])
    act(() => window.history.back())
    fireEvent.click(await within(box).findByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(hash()).toBe('#/library/objects'))
    expect([canLeave('/'), browserAsks()]).toEqual([true, false])
  })
})

/** A hanzi or word whose dictionary answer waits. */
const holdBack = (what: RegExp) => {
  const held: ((a: unknown) => void)[] = []
  answers = (url) => (what.test(url) ? new Promise((r) => held.push(r)) : undefined)
  return async (a: unknown) => {
    await waitFor(() => expect(held).not.toHaveLength(0))
    answers = () => undefined
    await act(async () => {
      held.forEach((r) => r(a))
      await tick(80)
    })
  }
}
const ctrlEnter = () => fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
const writes = () => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`)
const SAVING = [
  { name: 'a character', at: '#/characters/1', label: 'Hanzi', value: '二', held: /^\/api\/dictionary\/%E4%BA%8C/, url: 'PUT /api/content/characters/1' },
  {
    name: 'a word',
    at: '#/words/5',
    label: 'Word',
    value: '二一',
    held: /^\/api\/words\/dictionary\?text=%E4%BA%8C%E4%B8%80/,
    url: 'PUT /api/content/words/5',
  },
]
const entry = { marked: 'èr yī', pinyin: 'er4 yi1', short_gloss: 'two one', gloss: 'two one' }
const filled = (name: string) =>
  name === 'a word'
    ? { available: true, entries: [entry] }
    : {
        readings: [{ pinyin: 'èr', numbered: 'er4', tone: 4, gloss: 'two', short_gloss: 'two', syllable: 'er4', audio_url: null }],
        dictionary_installed: true,
        strokes_installed: true,
      }

describe.each(SAVING)('Save on $name while its values are still being filled in', ({ name, at, label, value, held, url }) => {
  const press = async () => {
    await open(at)
    const arrive = holdBack(held)
    fireEvent.change(labelled(label)(), { target: { value } })
    await settle(250)
    ctrlEnter()
    await settle()
    expect(writes()).toEqual([]) // it waits
    return arrive
  }

  it('leaving asks; Keep editing lets the save start once they are here', async () => {
    const arrive = await press()
    fireEvent.click(document.querySelector('.sidebar a[href="#/library/objects"]')!)
    await waitFor(() => expect(question()).not.toBeNull())
    await arrive(filled(name))
    expect(writes()).toEqual([]) // not behind the question
    await answer('Keep editing')
    await waitFor(() => expect(writes()).toEqual([url]))
  })

  it('Discard: it never starts', async () => {
    const arrive = await press()
    act(() => window.history.back())
    await answer('Discard')
    await waitFor(() => expect(hash()).toBe('#/library/guests'))
    await arrive(filled(name))
    await settle(150)
    expect(writes()).toEqual([])
  })

  it.each([
    ['never answers', null],
    ['is not there', 'gone'],
  ])('the server %s: the waiting ends with a message, and what was typed stays', async (_, gone) => {
    savePatience.ms = 500
    const arrive = await press()
    if (gone) await arrive(new Response('', { status: 503 }))
    await waitFor(() => expect(page().textContent).toContain('Ziying did not answer'))
    expect([labelled(label)().value, writes(), question()]).toEqual([value, [], null])
    expect(browserAsks()).toBe(true)
  })
})

it('a save on its way goes on: nothing asks, and no guard stays once it is done', async () => {
  await open('#/words/5')
  await type(FORMS[2])
  let done = (_: unknown) => {}
  answers = (_url, method) => (method === 'PUT' ? new Promise((r) => (done = r)) : undefined)
  ctrlEnter()
  await settle()
  expect([canLeave('/'), browserAsks()]).toEqual([true, false])
  await act(async () => {
    done(WORD)
    await tick(5)
  })
  expect([canLeave('/'), browserAsks()]).toEqual([true, false])
  await waitFor(() => expect(hash()).toBe('#/library/guests'))
})

it('a save that fails leaves the changes unsaved: they ask again', async () => {
  await open('#/words/5')
  await type(FORMS[2])
  answers = (_url, method) => (method === 'PUT' ? errorResponse(422, { detail: 'The disk is full' }) : undefined)
  ctrlEnter()
  await waitFor(() => expect(page().textContent).toContain('The disk is full'))
  await waitFor(() => expect(browserAsks()).toBe(true)) // a few ms after the text is there
})
