// What is typed on a page that is no form of its own (Settings on a wide screen, the small forms of Needs attention, New category): every
// way out asks first, as in a form. And a review opened again is a new one, also while the last one is still fading out.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import App, { navigate, setLeaveGuard } from './App'
import { MotionGlobalConfig } from 'motion/react'
import { MOTION } from './motion'
import { SettingsProvider } from './settings'
import { errorResponse, mockFetch, testSettings, tick, toastTexts, type Call } from './testUtils'

const usual = testSettings()
const SETTINGS = {
  ...usual,
  settings: { ...usual.settings, scheduler: { name: 'sm2-steps', params: { minimum_ease: 1.3 } } },
  default_params: { 'sm2-steps': { minimum_ease: 1.3 } },
  labels: { ...usual.labels, preset_titles: { 'memory-palace': 'Memory palace', plain: 'Plain' } },
}
const SLOW = { timeout: 10_000 }
const row = (id: number, key: string) => ({
  id,
  key,
  name: null,
  level: 1,
  problems: ['No keyword'],
  fields: ['keyword'],
  values: { keyword: null },
  spot: null,
})
const attention = (rows: unknown[]) => ({ total: rows.length, characters: rows, guests: [], places: [], objects: [] })
const fade = MOTION as { page: number },
  usualFade = fade.page
let calls: Call[]
let answers: (url: string, method: string) => unknown // for one test: undefined takes the usual answer

beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  answers = () => undefined
  calls = mockFetch((url, method) => {
    const mine = answers(url, method)
    if (mine !== undefined) return mine
    if (url === '/api/settings') return SETTINGS
    if (url === '/api/resources') return { folder: 'data', resources: [], ffmpeg: true, job: { running: false, log: [], error: null } }
    if (url === '/api/progress') return { reviews: 5, sessions: 1, cards_started: 2, cards: 2, mastered: 0, milestones: 0, phrase: 'reset' }
    if (url === '/api/needs-attention') return attention([row(7, '日'), row(8, '月')])
    if (url.startsWith('/api/content/') || url === '/api/levels') return []
    if (url.startsWith('/api/search')) return { groups: [] }
    return {}
  })
})
afterEach(() => {
  cleanup()
  setLeaveGuard(null)
  fade.page = usualFade
  MotionGlobalConfig.skipAnimations = true
  vi.unstubAllGlobals()
})
const settle = (ms = 80) =>
  act(async () => {
    await tick(ms)
  })
const hash = () => window.location.hash
const page = () => document.querySelector<HTMLElement>('.page-frame:not([inert])')!
const question = () => screen.queryByRole('dialog', { name: 'Discard changes?' })
const answer = async (name: 'Discard' | 'Keep editing') => {
  await waitFor(() => expect(question()).not.toBeNull())
  await settle(30) // the address is back at this page
  fireEvent.click(within(question()!).getByRole('button', { name }))
  await settle(150)
}
const browserAsks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
const writes = () => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`)
const to = async (at: string, ready: string) => {
  act(() => {
    window.location.hash = at
  })
  await settle(30) // the app has seen this address: two in one go would be one entry to it
  await waitFor(() => expect(page().querySelector(ready)).not.toBeNull(), SLOW)
  await waitFor(() => expect(document.querySelectorAll('.page-frame')).toHaveLength(1))
}
/** The page, opened from Objects: that is where Back goes. */
async function open(at: string, ready: string) {
  window.history.replaceState(null, '', '#/levels')
  render(
    <SettingsProvider initial={SETTINGS}>
      <App />
    </SettingsProvider>,
  )
  await settle()
  await to('#/library/objects', 'h1')
  await to(at, ready)
  await settle()
}
const field = (setting: string) => page().querySelector<HTMLInputElement>(`[data-setting="${setting}"] input`)!
const fill = async (el: HTMLInputElement, value: string) => {
  act(() => el.focus())
  fireEvent.change(el, { target: { value } })
  await settle(20)
}
const openSettings = () => open('#/settings', '#reset-title')
const labelField = () => page().querySelector<HTMLInputElement>('.labels-grid input')!
const keyword = (of: string) => within(page().querySelector<HTMLElement>(`form[aria-label="Complete ${of}"]`)!).getByLabelText<HTMLInputElement>('Keyword')

const PAGES: { name: string; at: string; ready: string; el: () => HTMLInputElement }[] = [
  { name: 'Settings, a number', at: '#/settings', ready: '#reset-title', el: () => field('new_per_day') },
  { name: 'Settings, a label', at: '#/settings', ready: '#reset-title', el: labelField },
  { name: 'Settings, the scheduler', at: '#/settings', ready: '#reset-title', el: () => page().querySelector<HTMLInputElement>('.params input')! },
  {
    name: 'Settings, the name of a category',
    at: '#/settings',
    ready: '#reset-title',
    el: () => within(page()).getByLabelText<HTMLInputElement>('Name of the category Work'),
  },
  { name: 'Needs attention', at: '#/attention', ready: '.fixer', el: () => keyword('月') },
]
const WAYS = [
  { name: 'a sidebar link', goes: '#/levels', take: () => void fireEvent.click(document.querySelector('.sidebar a[href="#/levels"]')!) },
  { name: 'Back', goes: '#/library/objects', take: () => act(() => window.history.back()) },
]

describe.each(PAGES)('$name, typed and not saved', ({ at, ready, el }) => {
  it.each(WAYS)('$name: Keep editing leaves it as it was, Discard goes there', async ({ goes, take }) => {
    await open(at, ready)
    expect(browserAsks()).toBe(false)
    const input = el()
    await fill(input, '7')
    expect(browserAsks()).toBe(true)
    take()
    await answer('Keep editing')
    expect([hash(), input.isConnected, input.value, document.activeElement === input]).toEqual([at, true, '7', true])
    take()
    await answer('Discard')
    await waitFor(() => expect(hash()).toBe(goes))
    await settle(150)
    expect([question(), browserAsks(), writes()]).toEqual([null, false, []])
  })
  it('typed and taken back: nobody asks', async () => {
    await open(at, ready)
    const input = el()
    const before = input.value
    await fill(input, '7')
    await fill(input, before)
    expect(browserAsks()).toBe(false)
  })
})

describe('Settings', () => {
  it('another setting, found by the search, is no way out: what was typed stays and still asks', async () => {
    vi.stubGlobal('CSS', { escape: (s: string) => s }) // jsdom has neither
    Element.prototype.scrollIntoView ??= () => {}
    await openSettings()
    await fill(field('new_per_day'), '7')
    act(() => navigate('/settings?field=mastered_interval_days'))
    await settle(450)
    expect([hash(), question(), field('new_per_day').value, browserAsks()]).toEqual(['#/settings?field=mastered_interval_days', null, '7', true])
    fireEvent.click(document.querySelector('.sidebar a[href="#/levels"]')!)
    await answer('Discard')
    await waitFor(() => expect(hash()).toBe('#/levels'))
  })
  it('a save on its way is not asked about, and labels typed beside it stay and ask', async () => {
    let done = (_: unknown) => {}
    const saved = { ...SETTINGS, settings: { ...SETTINGS.settings, new_per_day: 7 } }
    await openSettings()
    answers = (url, method) => (url !== '/api/settings' ? undefined : method === 'PUT' ? new Promise((r) => (done = r)) : saved)
    await fill(field('new_per_day'), '7')
    fireEvent.click(within(page()).getByRole('button', { name: 'Save settings' }))
    await settle()
    expect([writes(), browserAsks()]).toEqual([['PUT /api/settings'], false])
    await fill(labelField(), 'Visitor')
    expect(browserAsks()).toBe(true)
    await act(async () => {
      done(saved)
      await tick(80)
    })
    expect([field('new_per_day').value, labelField().value, browserAsks()]).toEqual(['7', 'Visitor', true])
  })
  it('New category: closing it asks in its footer, and so does every way out', async () => {
    await openSettings()
    fireEvent.click(within(page()).getByRole('button', { name: 'Add a category' }))
    const box = await screen.findByRole('dialog', { name: 'New category' })
    const name = within(box).getByLabelText<HTMLInputElement>('Name')
    expect(browserAsks()).toBe(false)
    await fill(name, 'Choir')
    fireEvent.keyDown(name, { key: 'Escape' })
    await waitFor(() => expect(box.textContent).toContain('Discard this new category?'))
    fireEvent.click(within(box).getByRole('button', { name: 'Keep editing' }))
    expect([name.value, document.activeElement === name]).toEqual(['Choir', true])
    act(() => window.history.back())
    await waitFor(() => expect(box.textContent).toContain('Discard this new category?'))
    await waitFor(() => expect(hash()).toBe('#/settings'))
    fireEvent.click(within(box).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(hash()).toBe('#/library/objects'))
    expect([writes(), browserAsks()]).toEqual([[], false])
  })
})

describe('Needs attention, a small form that saves', () => {
  const save = () => fireEvent.submit(page().querySelector('form[aria-label="Complete 日"]')!)
  let done: ((a: unknown) => void) | null
  const start = async () => {
    await open('#/attention', '.fixer')
    done = null
    answers = (_url, method) => (method === 'PUT' ? new Promise((r) => (done = r)) : undefined)
    await fill(keyword('日'), 'sun')
    save()
    await waitFor(() => expect(done).not.toBeNull())
    await settle(20)
  }
  const arrives = (a: unknown) =>
    act(async () => {
      done!(a)
      await tick(80)
    })
  const full = () => errorResponse(422, { detail: 'The disk is full' })

  it('left meanwhile nothing asks, and a toast says that it was not saved', async () => {
    await start()
    expect(browserAsks()).toBe(false)
    await to('#/levels', 'h1')
    await arrives(full())
    expect(toastTexts()).toEqual(['日 was not saved / The disk is full'])
  })
  it('while it is open the form says it, without a toast, and asks again', async () => {
    await start()
    await arrives(full())
    expect([page().querySelector('.fixer .error')?.textContent, toastTexts(), browserAsks()]).toEqual(['The disk is full', [], true])
  })
  it('saved: nothing asks any more', async () => {
    await start()
    answers = (url) => (url === '/api/needs-attention' ? attention([row(8, '月')]) : undefined)
    await arrives({})
    await waitFor(() => expect(page().querySelectorAll('.fixer')).toHaveLength(1))
    expect(browserAsks()).toBe(false)
  })
})

it('a review opened again while the last one still fades out is a new one, with its own card types', async () => {
  const started: unknown[] = []
  const post = window.fetch
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/sessions') started.push(JSON.parse(String(init?.body)).kinds)
    return post(url, init)
  })
  answers = (url) => {
    if (url === '/api/sessions') return { session_id: started.length }
    if (/^\/api\/sessions\/\d+\/next/.test(url)) return new Promise(() => {}) // its first card is on its way
  }
  await open('#/review?mode=all&kinds=guest', '*')
  await waitFor(() => expect(started).toEqual([['guest']]))
  MotionGlobalConfig.skipAnimations = false
  fade.page = 3000 // drawing a page takes longer here than the fade itself
  act(() => {
    window.location.hash = '#/levels'
  })
  await waitFor(() => expect(document.querySelectorAll('.page-frame')).toHaveLength(2)) // the review is on its way out
  act(() => {
    window.location.hash = '#/review?mode=all&kinds=object'
  })
  await waitFor(() => expect(started).toEqual([['guest'], ['object']]), SLOW)
})
