// A guest or an object opened in Levels: its dialog over the page, at an address of its own; saved, moved or deleted in
// place; the row has the focus again, and coming back from a page brings back the levels as they were open.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { mockFetch, testSettings, tick, toastTexts, type Call } from './testUtils'

type Row = Record<string, unknown> & { id: number; level_effective: number | null }
const own = {
  notes: null,
  missing: [],
  used_by: 0,
  status: 'review',
  reviewed: true,
  card_id: 1,
  card_state: 'review',
  card_suspended: 0,
  card_due_at: '2030-01-01T03:00:00Z',
  card_interval: 9,
}
const guest = (id: number, initial: string, name: string, level: number): Row => ({
  ...own,
  id,
  initial,
  name,
  category: 'Neighbours',
  category_id: 1,
  level,
  level_effective: level,
})
const char = (id: number, hanzi: string, level: number) => ({
  id,
  hanzi,
  keyword: `k${id}`,
  pinyin: 'yī',
  tone: 1,
  level,
  missing: [],
  audio_count: 0,
  has_gif: 0,
  status: 'review',
  reviewed: true,
})
let guests: Row[], calls: Call[]
beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  guests = [guest(1, 'd-', 'Daniel', 1), guest(2, 'zh-', 'Zachary', 1), guest(3, 'l-', 'Linda', 1), guest(4, 'm-', 'Martin', 3)]
  calls = mockFetch((url, method, body) => {
    const one = /^\/api\/content\/guests\/(\d+)$/.exec(url),
      id = Number(one?.[1])
    if (one && method === 'PUT') {
      guests = guests.map((g) => (g.id === id ? { ...g, ...body, level_effective: 'level' in body ? body.level : g.level_effective } : g))
      return guests.find((g) => g.id === id)
    }
    if (one && method === 'DELETE') {
      guests = guests.filter((g) => g.id !== id)
      return { deleted: id }
    }
    if (/\/characters\?limit/.test(url)) return { total: 1, characters: [{ id: 7, hanzi: '日', keyword: 'day', pinyin: 'rì', tone: 4 }] }
    if (url === '/api/levels') return [1, 2, 3].map((number) => ({ number, characters: 1, mastered: 0, due_now: number === 3 ? 0 : 1, by_kind: {} }))
    if (url === '/api/content/guests') return guests
    if (url === '/api/content/objects')
      return [{ ...own, id: 5, glyph: '口', meaning: 'Mouth', level: 2, level_effective: 2, stroke_gif_path: null, has_stroke_data: false }]
    if (url === '/api/content/places') return [{ ...own, id: 6, final: '-a', name: 'Town hall', level: 2, level_effective: 2, spots: [] }]
    if (url === '/api/content/characters') return [char(7, '日', 1), char(8, '月', 3)]
    if (url.startsWith('/resources/')) return new Response('', { status: 404 })
    if (url.startsWith('/api/content/')) return []
    return {}
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const settle = (ms = 80) =>
  act(async () => {
    await tick(ms)
  })
async function app(at: string) {
  window.history.replaceState(null, '', at)
  vi.resetModules()
  const { default: App } = await import('./App')
  const { SettingsProvider: Provider } = await import('./settings')
  render(
    <Provider initial={testSettings()}>
      <App />
    </Provider>,
  )
  await waitFor(() => expect(document.querySelector('.page-frame:not([inert]) .glist-head')).not.toBeNull()) // the lists are here
  await settle(140)
}
const row = (key: string) => document.querySelector<HTMLElement>(`.page-frame:not([inert]) .glist-row[data-key="r:${key}"]`)
const at = () => (document.activeElement as HTMLElement).dataset.key
const focused = (key: string) => waitFor(() => expect(at()).toBe(`r:${key}`))
const dialog = () => document.querySelector('[role="dialog"]:not(.is-leaving)')?.getAttribute('aria-label') ?? null
const open = async (key: string) => {
  row(key)!.focus()
  fireEvent.click(row(key)!)
  window.location.hash = row(key)!.getAttribute('href')!
  await settle(140)
  if (key[0] !== 'p' && key[0] !== 'c') await waitFor(() => expect(dialog()).not.toBeNull())
}
const back = async () => {
  act(() => window.history.back())
  await settle(140)
}
const count = (n: number) => document.querySelector(`.glist-head[data-group="${n}"] .glist-count`)!.textContent
const level = (v: string) => fireEvent.change(document.querySelector('.field-level input')!, { target: { value: v } })
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle(180)
}
const openLevels = () => [...document.querySelectorAll('.glist-toggle')].map((t) => t.getAttribute('aria-expanded'))

describe('a guest or an object opened in Levels', () => {
  // a test for each way: all in one took 8 s, and past its time limit on a slow computer it went on into the tests after it
  const ways: [string, () => void][] = [
    ['Esc', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })],
    ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['✕', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Back', () => act(() => window.history.back())],
  ]
  it.each(
    [
      ['g2', 'Edit guest zh-', 'guest-2'],
      ['o5', 'Edit object 口', 'object-5'],
    ].flatMap((x) => ways.map(([way, go]) => ({ key: x[0], name: x[1], address: x[2], way, go }))),
  )('$name: its dialog is over Levels at an address of its own; $way leads to the row', async ({ key, name, address, go }) => {
    await app('#/levels')
    await open(key)
    expect([window.location.hash, dialog(), !!row('g1')]).toEqual([`#/levels?open=${address}`, name, true])
    go()
    await waitFor(() => expect([window.location.hash, dialog()]).toEqual(['#/levels', null]))
    await focused(key)
  })

  it('opened at its address: the same dialog, and closing leaves Levels; one that is gone says so', async () => {
    await app('#/levels?open=guest-2')
    expect([dialog(), !!row('g1')]).toEqual(['Edit guest zh-', true])
    await press('Cancel')
    expect([window.location.hash, dialog()]).toEqual(['#/levels', null])
    await focused('g2')
    window.location.hash = '#/levels?open=guest-99'
    await settle(140)
    expect(document.body.textContent).toContain('This guest no longer exists')
    expect(screen.getByRole('link', { name: 'Go to Levels' }).getAttribute('href')).toBe('#/levels')
  })

  it('another level: the row moves, the counts follow, the toast says where; the next row has the focus when it is out of sight', async () => {
    await app('#/levels')
    expect([count(1), count(3)]).toEqual(['4', '2'])
    await open('g2')
    level('3')
    await press('Save')
    expect([count(1), count(3), row('g2'), dialog()]).toEqual(['3', '3', null, null]) // level 3 is folded
    expect(toastTexts()).toEqual(['Zachary moved to Level 3'])
    expect(window.location.hash).toBe('#/levels')
    await focused('g3')
  })

  it('the same level: saved in place', async () => {
    await app('#/levels')
    await open('g2')
    fireEvent.change(screen.getByDisplayValue('Zachary'), { target: { value: 'Zoe' } })
    await press('Save')
    expect(row('g2')!.textContent).toContain('Zoe')
    expect([toastTexts(), count(1)]).toEqual([['zh- Zoe saved'], '4'])
    await focused('g2')
  })

  it('deleted: the row goes, the one in its place has the focus, and going forward again says it is gone', async () => {
    await app('#/levels')
    guests = guests.map((g) => ({ ...g, used_by: 0 }))
    await open('g3')
    await press('Delete…')
    fireEvent.change(document.querySelector('.modal input')!, { target: { value: 'l-' } })
    await press('Delete for good')
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true)
    expect([row('g3'), count(1), dialog(), window.location.hash, toastTexts().join()]).toEqual([null, '3', null, '#/levels', 'l- Linda deleted'])
    await focused('c7')
    act(() => window.history.forward())
    await settle(140)
    expect(document.body.textContent).toContain('This guest no longer exists')
  })

  it('with something typed, Back asks and Levels stays; Discard goes back', async () => {
    await app('#/levels')
    await open('g2')
    level('2')
    await back()
    expect([window.location.hash, screen.queryByText('Discard changes?') !== null]).toEqual(['#/levels?open=guest-2', true])
    await press('Discard')
    expect([window.location.hash, dialog(), calls.some((c) => c.method === 'PUT')]).toEqual(['#/levels', null, false])
    await focused('g2')
  })

  it('a page and Back: the levels as they were open, the focus on the row', async () => {
    await app('#/levels')
    expect(openLevels()).toEqual(['true', 'true', 'false'])
    for (const n of [1, 3]) fireEvent.click(document.querySelector(`.glist-head[data-group="${n}"] .glist-toggle`)!)
    await settle(350)
    for (const [key, href] of [
      ['p6', '#/places/6'],
      ['c8', '#/characters/8'],
    ]) {
      expect(row(key)!.getAttribute('href')).toBe(href)
      await open(key)
      expect(window.location.hash).toBe(href)
      await back()
      await settle(100)
      expect(openLevels().slice(-3)).toEqual(['false', 'true', 'true'])
      await focused(key)
    }
  })
})
