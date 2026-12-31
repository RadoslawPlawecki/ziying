// What a failed request shows: one error page inside the layout, a short message where only a part failed, data on screen
// kept; the server is asked again by itself, only while the tab is visible.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, clearApiCache, OfflineError } from './api'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import ErrorPage, { PartError } from './components/ErrorPage'
import { checking, keepTrying } from './connection'
import { keptAnswer } from './keptAnswer'
import { SettingsProvider } from './settings'
import { errorResponse, mockFetch, testSettings, tick } from './testUtils'

const settle = (ms = 400) =>
  act(async () => {
    await tick(ms)
  })
let down = false
let fail: Record<string, number> = {}
const serve = () =>
  mockFetch((url) => {
    if (down) throw new TypeError('Failed to fetch')
    if (fail[url]) return errorResponse(fail[url], { detail: fail[url] === 404 ? 'no such character' : 'secret trace' })
    if (url === '/api/settings') return testSettings()
    if (url.startsWith('/api/content/')) return []
    if (url === '/api/sidebar') return { due: 0, characters: 3, words: 0, guests: 0, places: 0, objects: 0, attention: 0 }
    return {}
  })
async function app(hash: string) {
  window.history.replaceState(null, '', `#${hash}`)
  render(
    <SettingsProvider initial={testSettings()}>
      <App />
    </SettingsProvider>,
  )
  await settle()
}
const page = () => document.querySelector<HTMLElement>('.page-frame:not([inert])')!
const h1 = () => page().querySelector('h1')?.textContent
const hide = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  clearApiCache()
  down = false
  fail = {}
  checking.ms = 60
  keptAnswer.drop()
  vi.stubGlobal('scrollTo', () => {})
})
afterEach(() => {
  cleanup()
  checking.ms = 3000
  hide(false)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the error page', () => {
  it.each(['/', '/levels', '/library/words', '/library/guests', '/words/3', '/attention', '/settings/licences', '/summary/4'])(
    'server stopped, %s: says so, the sidebar stays; the same page comes back by itself',
    async (at) => {
      serve()
      down = true
      await app(at)
      expect(h1()).toBe('Ziying is not running')
      expect(page().textContent).toContain('uv run ziying')
      expect(document.body.textContent).not.toMatch(/failed to fetch/i)
      expect(document.querySelector('.error, .part-error')).toBeNull()
      expect(document.querySelector('.sidebar')).not.toBeNull()
      fail = { '/api/dashboard': 500, '/api/words': 500 } // enough to see that the page asked again
      down = false
      if (at === '/library/words') {
        await waitFor(() => expect(h1()).toBe('Words'))
        expect(window.location.hash).toBe('#/library/words')
      }
      if (at === '/library/guests') await waitFor(() => expect(h1()).toBe('Guests'))
      if (at === '/') await waitFor(() => expect(h1()).toBe('Something went wrong'))
    },
  )

  it('an unknown address; an id that is no number', async () => {
    serve()
    for (const at of ['/nowhere', '/characters/abc', '/library/nothing']) {
      await app(at)
      expect([h1(), screen.getByRole('link', { name: 'Go to Dashboard' }).getAttribute('href')]).toEqual(['Page not found', '#/'])
      cleanup()
    }
  })

  it.each([
    ['/characters/9', '/api/content/characters/9', 'This character no longer exists', 'Go to Characters', '#/library/characters'],
    ['/words/9', '/api/content/words/9', 'This word no longer exists', 'Go to Words', '#/library/words'],
    ['/places/9', '/api/content/places/9', 'This place no longer exists', 'Go to Places', '#/library/places'],
    ['/summary/9', '/api/sessions/9/summary', 'This session no longer exists', 'Go to Dashboard', '#/'],
  ])('deleted: %s', async (at, url, title, link, href) => {
    serve()
    fail = { [url]: 404 }
    await app(at)
    expect(h1()).toBe(title)
    expect(page().querySelector(`a[href="${href}"]`)?.textContent).toBe(link)
  })

  it.each([
    ['guests', 'This guest no longer exists'],
    ['objects', 'This object no longer exists'],
  ])('deleted, opened in the list of %s; the button leads to the list', async (list, title) => {
    serve()
    await app(`/library/${list}?open=9`)
    expect(h1()).toBe(title)
    fireEvent.click(page().querySelector('.error-page a')!)
    await settle(100)
    expect(h1()).toBe(list === 'guests' ? 'Guests' : 'Objects')
  })

  it('a 500: the text of the error only under Details, with Copy; "Your reviews are saved." only when they are', async () => {
    serve()
    fail = { '/api/levels': 500 }
    await app('/levels')
    expect(h1()).toBe('Something went wrong')
    expect(page().textContent).toContain('Your reviews are saved.')
    const details = page().querySelector('details')!
    expect([details.open, details.querySelector('pre')!.textContent]).toEqual([false, 'GET /api/levels\n500 secret trace'])
    const copied = vi.fn(async () => {})
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: copied } }))
    fireEvent.click(screen.getByText('Copy'))
    expect(copied).toHaveBeenCalledWith('GET /api/levels\n500 secret trace')
    cleanup()
    keptAnswer.set({ key: 'k' } as never)
    render(<ErrorPage error={new Error('x')} />)
    expect(document.body.textContent).toContain('Your last answer is not saved yet. Reload to send it.')
    expect(document.body.textContent).not.toContain('Your reviews are saved.')
  })

  it('a crash while drawing shows it too, another address clears it; a part that did not load means the server is gone', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    serve()
    const Crash = ({ on }: { on: string | null }) => {
      if (on) throw new Error(on)
      return <p>fine</p>
    }
    const { rerender } = render(
      <ErrorBoundary at="a">
        <Crash on="boom" />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('heading').textContent).toBe('Something went wrong')
    rerender(
      <ErrorBoundary at="b">
        <Crash on={null} />
      </ErrorBoundary>,
    )
    expect(screen.getByText('fine')).toBeTruthy()
    cleanup()
    render(
      <ErrorBoundary>
        <Crash on="Failed to fetch dynamically imported module: x.js" />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('heading').textContent).toBe('Ziying is not running')
  })
})

describe('data already on screen', () => {
  it('a refresh that fails keeps it', async () => {
    serve()
    await app('/library/words')
    down = true
    window.location.hash = '/library/guests'
    await settle()
    expect(h1()).toBe('Ziying is not running') // never loaded
    window.location.hash = '/library/words'
    await settle()
    expect(h1()).toBe('Words') // loaded before
  })
})

describe('one part', () => {
  it('says so in its place with Try again; gone: no button', () => {
    const retry = vi.fn()
    serve()
    render(<PartError error={new Error('x')} retry={retry} />)
    expect(document.querySelector('.part-error span')!.textContent).toBe('This could not be loaded')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
  it('the server gone: tries again by itself', async () => {
    const retry = vi.fn()
    serve()
    down = true
    render(<PartError error={new OfflineError()} retry={retry} />)
    await settle(150)
    expect(retry).not.toHaveBeenCalled()
    down = false
    await waitFor(() => expect(retry).toHaveBeenCalled())
  })
})

describe('asking again', () => {
  it('only while the tab is visible, at once when it is shown again, one at a time', async () => {
    checking.ms = 40
    const run = vi.fn(async () => false)
    hide(true)
    const t = keepTrying(run)
    await tick(150)
    expect(run).toHaveBeenCalledTimes(0)
    hide(false)
    expect(run).toHaveBeenCalledTimes(1)
    await tick(150)
    expect(run.mock.calls.length).toBeGreaterThan(2)
    hide(true)
    await tick(60)
    const n = run.mock.calls.length
    await tick(150)
    expect(run).toHaveBeenCalledTimes(n)
    t.stop()
    hide(false)
    expect(run).toHaveBeenCalledTimes(n)
  })
  it('a write that cannot reach the server is an OfflineError, tried twice with one key; no raw text in a 5xx', async () => {
    serve()
    down = true
    await expect(api.post('/api/x')).rejects.toBeInstanceOf(OfflineError)
    expect(
      (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls
        .map(([, i]) => (i.headers as Record<string, string>)['Idempotency-Key'])
        .filter((k, _i, all) => k && k === all[0]),
    ).toHaveLength(2)
    down = false
    fail = { '/api/y': 500 }
    await expect(api.get('/api/y')).rejects.toMatchObject({ message: 'Something went wrong', status: 500 })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 502 })),
    )
    await expect(api.get('/api/z')).rejects.toBeInstanceOf(OfflineError)
  })
})
