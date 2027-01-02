// A setting that could not be saved, or an action of Settings that failed, once the page was left: a toast says what. While the page is
// open it says so itself, and no toast does.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import App from './App'
import { SettingsProvider } from './settings'
import { errorResponse, mockFetch, testSettings, tick, toastTexts } from './testUtils'

const SETTINGS = { ...testSettings(), labels: { ...testSettings().labels, preset_titles: { 'memory-palace': 'Memory palace', plain: 'Plain' } } }
/** Whole pages, while every other test file runs too: more than the usual second. */
const SLOW = { timeout: 10_000 }
let fail: ((a: unknown) => void) | null
let failing: string

beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  vi.stubGlobal('confirm', () => true)
  fail = null
  mockFetch((url, method) => {
    if (`${method} ${url}` === failing) return new Promise((r) => (fail = r))
    if (url === '/api/settings') return SETTINGS
    if (url === '/api/resources') return { folder: 'data', resources: [], ffmpeg: true, job: { running: false, log: [], error: null } }
    if (url === '/api/progress') return { reviews: 5, sessions: 1, cards_started: 2, cards: 2, mastered: 0, milestones: 0, phrase: 'reset' }
    if (url.startsWith('/api/content/') || url === '/api/levels') return []
    return {}
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const page = () => document.querySelector<HTMLElement>('.page-frame:not([inert])')!
const press = (name: string | RegExp) => fireEvent.click(within(page()).getByRole('button', { name }))
async function open() {
  window.history.replaceState(null, '', '#/settings')
  render(
    <SettingsProvider initial={SETTINGS}>
      <App />
    </SettingsProvider>,
  )
  await waitFor(() => expect(page().querySelector('#reset-title')).not.toBeNull(), SLOW) // the last section; no getBy: it prints the whole page each time it finds nothing
}
const arrives = async () => {
  await waitFor(() => expect(fail).not.toBeNull(), SLOW)
  await act(async () => {
    fail!(errorResponse(422, { detail: 'The disk is full' }))
    await tick(60)
  })
}

const WAYS: { name: string; url: string; start: () => void; says: string }[] = [
  {
    name: 'one that saves at once (sounds)',
    url: 'PUT /api/settings',
    start: () => fireEvent.click(within(within(page()).getByRole('radiogroup', { name: 'Rating sounds' })).getByRole('radio', { name: 'On' })),
    says: 'The change to Rating sounds was not saved / The disk is full',
  },
  {
    name: 'the appearance',
    url: 'PUT /api/settings',
    start: () => fireEvent.click(within(page()).getAllByRole('radio', { name: 'Light' })[0]),
    says: 'The change to Mode was not saved / The disk is full',
  },
  {
    name: 'the labels',
    url: 'PUT /api/settings',
    start: () => press('Save labels'),
    says: 'The change to Labels was not saved / The disk is full',
  },
  {
    name: 'Save settings, one changed',
    url: 'PUT /api/settings',
    start: () => {
      fireEvent.change(within(page()).getByDisplayValue('10'), { target: { value: '12' } })
      press('Save settings')
    },
    says: 'The change to Daily new cards was not saved / The disk is full',
  },
  {
    name: 'Save settings, two changed',
    url: 'PUT /api/settings',
    start: () => {
      fireEvent.change(within(page()).getByDisplayValue('10'), { target: { value: '12' } })
      fireEvent.change(within(page()).getByDisplayValue('21'), { target: { value: '30' } })
      press('Save settings')
    },
    says: '2 settings were not saved / The disk is full',
  },
  {
    name: 'Rebuild',
    url: 'POST /api/rebuild',
    start: () => press(/^Rebuild schedules/),
    says: 'The schedules were not rebuilt / The disk is full',
  },
  {
    name: 'the download',
    url: 'POST /api/resources/setup',
    start: () => press(/^Download/),
    says: 'The download was not started / The disk is full',
  },
  {
    name: 'Reset progress',
    url: 'POST /api/progress/reset',
    start: () => {
      press(/^Reset progress/)
      const box = screen.getByRole('dialog')
      fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'reset' } })
      fireEvent.click(within(box).getByRole('button', { name: 'Reset progress' }))
    },
    says: 'Your progress was not reset / The disk is full',
  },
  {
    name: 'the name of a category',
    url: 'PUT /api/guest-categories/2',
    start: () => {
      const field = within(page()).getByLabelText('Name of the category Work')
      fireEvent.change(field, { target: { value: 'Choir' } })
      fireEvent.blur(field)
    },
    says: 'Work was not renamed / The disk is full',
  },
  {
    name: 'a new category',
    url: 'POST /api/guest-categories',
    start: () => {
      press('Add a category')
      const box = screen.getByRole('dialog')
      fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'Choir' } })
      fireEvent.click(within(box).getByRole('button', { name: 'Add category' }))
    },
    says: 'Choir was not saved / The disk is full',
  },
]

describe.each(WAYS)('$name fails', ({ url, start, says }) => {
  it('once Settings was left: a toast says what', async () => {
    await open()
    failing = url
    start()
    await waitFor(() => expect(fail).not.toBeNull(), SLOW)
    act(() => {
      window.location.hash = '#/library/objects'
    })
    await waitFor(() => expect(page().textContent).toContain('Objects'), SLOW)
    await arrives()
    expect(toastTexts()).toEqual([says])
  })
  it('while it is open: in the page, without a toast', async () => {
    await open()
    failing = url
    start()
    await arrives()
    expect([toastTexts(), document.querySelector('.error, .field-error')?.textContent]).toEqual([[], 'The disk is full'])
  })
})
