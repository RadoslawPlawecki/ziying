// Phones: the bottom bar instead of the sidebar (BottomBar.tsx): five tabs, Review raised with the due count, the
// Library and More sheets, the current page marked, Needs attention in More with a dot on the tab.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SidebarCounts } from './api'
import BottomBar from './components/BottomBar'
import { resetAboutCache } from './components/Sidebar'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

const COUNTS: SidebarCounts = { due: 14, characters: 30, words: 8, guests: 5, places: 4, objects: 12, attention: 0 } as SidebarCounts

async function show(path: string, counts: SidebarCounts | null = COUNTS, onSearch = vi.fn()) {
  mockFetch(() => ({ repository_url: 'https://example.invalid/repo' }))
  render(<SettingsProvider initial={testSettings()}><BottomBar path={path} counts={counts} onSearch={onSearch} /></SettingsProvider>)
  await act(async () => { await tick() })
  return onSearch
}

beforeEach(() => { window.history.replaceState(null, '', '#/'); resetAboutCache() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('the bottom bar', () => {
  it('five tabs in order: Dashboard, Levels, Review with the due count, Library, More; the current page marked', async () => {
    await show('/levels')
    const bar = screen.getByRole('navigation', { name: 'Main' })
    const tabs = [...bar.children] as HTMLElement[]
    expect(tabs.map((t) => t.getAttribute('aria-label') ?? t.textContent)).toEqual(['Dashboard', 'Levels', 'Review, 14 due', 'Library', 'More'])
    expect(tabs[2].className).toBe('bar-review')
    expect(tabs[2].querySelector('.bar-badge')!.textContent).toBe('14')
    expect(tabs[1].getAttribute('aria-current')).toBe('page')
    expect(tabs.filter((t) => t.classList.contains('active'))).toEqual([tabs[1]])
  })

  it('no badge with nothing due; Library is marked on a library page, More on Settings', async () => {
    await show('/library/words', { ...COUNTS, due: 0 })
    expect(document.querySelector('.bar-badge')).toBeNull()
    expect(screen.getByRole('button', { name: 'Library' }).classList.contains('active')).toBe(true)
    cleanup()
    await show('/settings')
    expect(screen.getByRole('button', { name: 'More' }).classList.contains('active')).toBe(true)
  })

  it('Library opens a sheet with the five lists and their counts; Esc closes it', async () => {
    await show('/')
    const lib = screen.getByRole('button', { name: 'Library' })
    fireEvent.click(lib)
    const sheet = screen.getByRole('dialog', { name: 'Library' })
    expect(lib.getAttribute('aria-expanded')).toBe('true')
    expect([...sheet.querySelectorAll('.sheet-row')].map((r) => r.textContent)).toEqual(['Characters30', 'Words8', 'Guests5', 'Places4', 'Objects12'])
    fireEvent.keyDown(window, { key: 'Escape' })
    await act(async () => { await tick(200) })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('More: Search, Import and backup, Settings, the mode, Source code; Needs attention first, with a dot on the tab, while something does', async () => {
    const onSearch = await show('/', { ...COUNTS, attention: 3 })
    const more = screen.getByRole('button', { name: 'More, 3 need attention' })
    expect(more.querySelector('.bar-dot')).not.toBeNull()
    fireEvent.click(more)
    const sheet = screen.getByRole('dialog', { name: 'More' })
    const rows = [...sheet.querySelectorAll('.sheet-rows > *')].map((r) => r.querySelector('.nav-text')?.textContent)
    expect(rows).toEqual(['Needs attention', 'Search', 'Import and backup', 'Settings', 'Dark', 'Source code'])
    fireEvent.click(within(sheet).getByText('Search'))
    expect(onSearch).toHaveBeenCalled()
    cleanup()
    await show('/')
    expect(screen.getByRole('button', { name: 'More' }).querySelector('.bar-dot')).toBeNull()
  })
})
