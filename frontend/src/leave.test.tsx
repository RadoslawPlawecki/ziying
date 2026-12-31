// Full-page forms: Esc goes back to where the page was opened from, asks first when something changed, and leaves the
// Esc of an open control alone; Ctrl+Enter saves.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { mockFetch, testSettings, tick, type Call } from './testUtils'

const row = (id: number, hanzi: string) => ({
  id,
  hanzi,
  keyword: `kw${id}`,
  pinyin: 'yī',
  tone: 1,
  level: 1,
  lesson_order: id,
  scene: null,
  guest_id: 1,
  place_id: 1,
  guest: 'y-',
  guest_name: 'Y',
  place: '-i',
  place_name: 'I',
  spot: 'Doorstep',
  objects: '冫',
  object_ids: '4',
  status: 'review',
  audio_count: 0,
  audio_url: null,
  has_gif: 0,
  misses: 0,
})
const ROWS = [row(1, '一'), row(2, '二')]
const detail = (id: number) => ({
  id,
  hanzi: ROWS[id - 1]?.hanzi ?? '三',
  keyword: `kw${id}`,
  pinyin: 'yī',
  tone: 1,
  reading: null,
  level: 1,
  lesson_order: id,
  scene: null,
  notes: null,
  sketch_path: null,
  stroke_gif_path: null,
  stroke_gif_url: null,
  source_url: null,
  guest: { id: 1, initial: 'y-', name: 'Y', category: 'Neighbours', category_id: 1, notes: null, level: null, missing: [] },
  place: { id: 1, final: '-i', name: 'I' },
  spot: { place_id: 1, tone: 1, name: 'Doorstep', notes: null, named: true },
  level_title: null,
  objects: [{ id: 4, glyph: '冫', meaning: 'Ice', stroke_gif_path: null }],
  audio: [],
  cards: [],
  missing: [],
  problems: [],
  linked_object: null,
  words: [],
})
const WORD = { id: 5, text: '一二', pinyin: 'yī èr', meaning: 'one two', level: 1, notes: null, locked: false, reason: null, hint: null, chars: [], card: null }

let calls: Call[]
beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  calls = mockFetch((url, method) => {
    if (url === '/api/content/characters') return method === 'GET' ? ROWS : detail(3)
    const m = /\/api\/content\/characters\/(\d+)$/.exec(url)
    if (m) return detail(Number(m[1]))
    if (url === '/api/content/words') return method === 'GET' ? [] : WORD
    if (url === '/api/content/words/5') return WORD
    if (url.startsWith('/api/dictionary/')) return { readings: [], dictionary_installed: true, strokes_installed: true }
    if (url.startsWith('/api/glyph')) return { character: null, object: null }
    if (url.startsWith('/api/spot')) return { spot: detail(1).spot }
    if (url.startsWith('/api/words/')) return { available: true, entries: [], chars: [], locked: false, existing_id: null }
    if (url.startsWith('/resources/')) return new Response('', { status: 404 })
    if (url.startsWith('/api/content/') || url.startsWith('/api/lookup') || url === '/api/levels') return []
    return {}
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const settle = (ms = 60) =>
  act(async () => {
    await tick(ms)
  })
const hash = () => window.location.hash
const esc = async (el: Element | Window = document.activeElement ?? window) => {
  fireEvent.keyDown(el, { key: 'Escape' })
  await settle()
}
const go = async (to: string) => {
  window.location.hash = to
  await settle(120)
}
const dialog = () => screen.queryByRole('dialog', { name: 'Discard changes?' })
const back = () => document.querySelector<HTMLAnchorElement>('.back-link')!

/** The whole app, opened on `at` (a fresh tab). */
async function app(at: string) {
  window.history.replaceState(null, '', at)
  vi.resetModules() // no page was open before
  const { default: App } = await import('./App')
  const { SettingsProvider: Provider } = await import('./settings')
  render(
    <Provider initial={testSettings()}>
      <App />
    </Provider>,
  )
  await settle(120)
  await waitFor(() => expect(document.querySelector('.page')).not.toBeNull())
}

describe('Esc on a form page', () => {
  it('goes back to the list it was opened from, with its filters', async () => {
    await app('#/library/characters?tone=1&group=none')
    await go('#/characters/new')
    expect(back().textContent).toBe('CharactersEsc')
    expect(back().getAttribute('aria-keyshortcuts')).toBe('Escape')
    await esc()
    await waitFor(() => expect(hash()).toBe('#/library/characters?tone=1&group=none')) // jsdom changes the address later, on a busy computer much later
    expect(dialog()).toBeNull()
  })

  it("goes to the page's own list when the app was opened right there", async () => {
    await app('#/characters/1')
    expect(back().getAttribute('href')).toBe('#/library/characters')
    await esc(window)
    expect(hash()).toBe('#/library/characters')
  })

  it('opens the peek panel again, with the focus on its row; the back link names the page it leads to', async () => {
    await app('#/library/characters?group=none')
    const item = () => document.querySelector<HTMLElement>('.glist-row[data-key="r:2"]')!
    item().focus()
    fireEvent.keyDown(item(), { key: 'Enter' })
    await settle()
    fireEvent.keyDown(window, { key: 'e' })
    await settle(120)
    expect(hash()).toBe('#/characters/2')
    expect(document.querySelector('.peek')).toBeNull()
    await esc(window)
    await waitFor(() => expect(document.querySelector('aside.peek')?.getAttribute('aria-label')).toBe('二 kw2'))
    await waitFor(() => expect(document.activeElement).toBe(item()))
    await go('#/levels')
    await go('#/characters/1')
    expect(back().textContent).toBe('LevelsEsc')
  })

  it('asks when a field changed: the focus is on Keep editing, Esc keeps, Discard leaves; a click on the link asks too', async () => {
    await app('#/library/characters')
    await go('#/characters/new')
    const keyword = () => screen.getByLabelText<HTMLInputElement>('Keyword')
    keyword().focus()
    fireEvent.change(keyword(), { target: { value: 'earth' } })
    await esc()
    expect(dialog()).not.toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep editing' }))
    await esc()
    await waitFor(() => expect(dialog()).toBeNull())
    expect(hash()).toBe('#/characters/new')
    expect(keyword().value).toBe('earth')
    expect(document.activeElement).toBe(keyword())
    fireEvent.click(back())
    await settle()
    expect(hash()).toBe('#/characters/new')
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'Discard' }))
    await settle()
    expect(hash()).toBe('#/library/characters')
  })

  it("does not ask when the change was taken back, or when only a dialog's hanzi was filled in", async () => {
    await app('#/library/words')
    await go('#/characters/new?hanzi=%E4%B8%89')
    fireEvent.change(screen.getByLabelText('Keyword'), { target: { value: 'three' } })
    fireEvent.change(screen.getByLabelText('Keyword'), { target: { value: '' } })
    await esc()
    expect(hash()).toBe('#/library/words')
  })

  it('belongs to an open select or picker first', async () => {
    await app('#/library/characters')
    await go('#/characters/1')
    const tone = screen.getByLabelText('Tone')
    tone.focus()
    fireEvent.keyDown(tone, { key: 'Enter' })
    expect(document.querySelector('.select-pop')).not.toBeNull()
    await esc(tone)
    expect(tone.getAttribute('aria-expanded')).toBe('false')
    expect(hash()).toBe('#/characters/1')

    fireEvent.click(screen.getByRole('button', { name: /^Guest: / }))
    const guest = screen.getByRole('combobox', { name: 'Guest' })
    await esc(guest)
    expect(screen.queryByRole('combobox', { name: 'Guest' })).toBeNull()
    expect(hash()).toBe('#/characters/1')

    screen.getByRole('combobox', { name: 'Objects' }).focus() // no list is shown: the page's Esc
    await esc()
    expect(hash()).toBe('#/library/characters')
  })
})

describe('saving from the keyboard', () => {
  it('Ctrl+Enter saves and goes back where Esc would; the caps are on the buttons', async () => {
    await app('#/library/characters?tone=1')
    await go('#/characters/1')
    const caps = [...document.querySelectorAll('.form-save .btn kbd')].map((k) => k.parentElement!.textContent)
    expect(caps).toEqual(['Save and add nextCtrl+Shift+Enter', 'SaveCtrl+Enter'])
    fireEvent.change(screen.getByLabelText('Keyword'), { target: { value: 'one' } })
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    await settle()
    expect(calls.find((c) => c.method === 'PUT')?.body.keyword).toBe('one')
    expect(hash()).toBe('#/library/characters?tone=1')
  })

  it('Ctrl+Shift+Enter opens an empty form; Esc there still leads to the first page', async () => {
    await app('#/library/characters?tone=1')
    await go('#/characters/1')
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true, shiftKey: true })
    await settle(150)
    expect(hash()).toBe('#/characters/new')
    await esc(window)
    expect(hash()).toBe('#/library/characters?tone=1')
  })

  it("a word's page works the same", async () => {
    await app('#/library/words')
    await go('#/words/5')
    fireEvent.change(screen.getByLabelText('Meaning'), { target: { value: 'twelve' } })
    await esc(window)
    expect(dialog()!.textContent).toContain('What you changed in 一二 is not saved.')
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true }) // not behind the question
    await settle()
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    await settle(200)
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    await settle()
    expect(calls.find((c) => c.method === 'PUT')?.body.meaning).toBe('twelve')
    expect(hash()).toBe('#/library/words')
  })
})

it('a refused leave keeps the page and its way back', async () => {
  await app('#/library/characters?tone=1')
  await go('#/characters/1')
  const { setLeaveGuard } = await import('./App')
  setLeaveGuard(() => false)
  await go('#/levels')
  expect(hash()).toBe('#/characters/1')
  setLeaveGuard(null)
  await esc(window)
  expect(hash()).toBe('#/library/characters?tone=1')
})
