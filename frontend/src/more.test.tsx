// Phones: the More page, the root of the settings, and the pages under it (pages/More.tsx, Settings.tsx, nav.ts).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SidebarCounts } from './api'
import App from './App'
import { resetAboutCache } from './components/Sidebar'
import { PHONE } from './components/media'
import { moreDepth } from './nav'
import MorePage from './pages/More'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

const settle = (ms = 500) =>
  act(async () => {
    await tick(ms)
  })
const media = (phone: boolean) =>
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: phone && q === PHONE,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }))
const serve = () =>
  mockFetch((url) =>
    url === '/api/settings'
      ? { ...testSettings(), version: '9.9.9', param_docs: {}, default_params: {} }
      : url === '/api/about'
        ? { version: '9.9.9', repository_url: 'https://example.invalid/repo' }
        : url === '/api/resources'
          ? { resources: [], folder: '', ffmpeg: true, job: { running: false, log: [], error: null } }
          : url === '/api/progress'
            ? { reviews: 0, sessions: 0, cards_started: 0, cards: 0, mastered: 0, milestones: 0, phrase: 'reset' }
            : url === '/api/backups'
              ? { folder: '', backups: [] }
              : {},
  )

beforeEach(() => {
  resetAboutCache()
  localStorage.clear()
  vi.stubGlobal('scrollTo', () => {})
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function app(hash: string, phone = true) {
  media(phone)
  serve()
  window.history.replaceState(null, '', `#${hash}`)
  render(
    <SettingsProvider initial={testSettings()}>
      <App />
    </SettingsProvider>,
  )
  await settle()
}
const page = () => document.querySelector<HTMLElement>('.page-frame:not([inert])')!
const h1 = () => page().querySelector('h1')!.textContent

describe('More', () => {
  it('rows in groups: Theme, a page a section, Import and backup, About; the version last', async () => {
    media(true)
    serve()
    render(
      <SettingsProvider initial={testSettings()}>
        <MorePage counts={{ attention: 2 } as SidebarCounts} />
      </SettingsProvider>,
    )
    await settle(50)
    const groups = [...document.querySelectorAll('.more-group')].map((g) => [...g.querySelectorAll('.more-label')].map((x) => x.textContent))
    expect(groups).toEqual([
      ['Needs attention'],
      ['Theme', 'Appearance', 'Vocabulary', 'Guest categories'],
      ['Review and playback', 'Sound', 'Scheduler'],
      ['Import and backup', 'Resources', 'Reset progress'],
      ['What’s new', 'Source code'],
    ])
    expect(screen.getByRole('link', { name: 'Scheduler' }).getAttribute('href')).toBe('#/settings?section=scheduler')
    expect([...screen.getByRole('radiogroup', { name: 'Mode' }).querySelectorAll('[role="radio"]')].map((x) => x.textContent)).toEqual([
      'Light',
      'Dark',
      'System',
    ])
    const news = screen.getByRole('link', { name: 'What’s new, version 9.9.9' })
    expect([news.getAttribute('href'), news.querySelector('.more-value')!.textContent, document.querySelector('.more-version')]).toEqual([
      '#/whats-new',
      '9.9.9',
      null,
    ])
  })

  it('how deep a page lies under it', () => {
    const at = (a: string) => {
      const [p, q] = a.split('?')
      return moreDepth(p, new URLSearchParams(q))
    }
    expect(['/more', '/settings', '/settings?field=mode'].map(at)).toEqual([0, 0, 0])
    expect(['/settings?section=sound', '/settings?field=volume', '/import', '/attention'].map(at)).toEqual([1, 1, 1, 1])
    expect([at('/settings/licences'), at('/levels')]).toEqual([2, null])
  })

  it('on a phone Settings opens More, a section its own page with the way back; the mode is on More only', async () => {
    await app('/settings')
    expect(h1()).toBe('More')
    await act(async () => {
      window.location.hash = '/settings?section=appearance'
      await tick(700)
    })
    expect(h1()).toBe('Appearance')
    expect(page().querySelectorAll('.settings-sections > section')).toHaveLength(1)
    expect(page().querySelector('[data-setting="mode"]')).toBeNull()
    expect(page().querySelector('.back-link')!.textContent).toContain('More')
  })

  it('wider, Settings is one page, also at the address of More', async () => {
    await app('/more', false)
    expect(h1()).toBe('Settings')
    expect(page().querySelectorAll('.settings-sections > section').length).toBeGreaterThan(5)
    expect(page().querySelector('.back-link')).toBeNull()
  })

  it('something unsaved asks before any way out; Discard goes where it was going', async () => {
    await app('/settings?section=review')
    fireEvent.change(page().querySelector('[data-setting="new_per_day"] input')!, { target: { value: '77' } })
    await act(async () => {
      window.location.hash = '/import'
      await tick(300)
    })
    expect(screen.getByRole('dialog', { name: 'Discard changes?' })).toBeTruthy()
    expect(h1()).toBe('Review and playback')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
      await tick(900)
    })
    expect(window.location.hash).toBe('#/import')
    expect(h1()).toBe('Import and backup')
  })
})
