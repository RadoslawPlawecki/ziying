// The shortcut registry, the shortcuts sheet (?) and the palette's actions.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { actionMatches, paletteActions, type PaletteContext } from './components/CommandSearch'
import ShortcutsDialog from './components/ShortcutsDialog'
import { installShortcuts } from './keyboard'
import { navItems } from './nav'
import { SHORTCUTS, capsOf, matches, shortcutSheet, type ShortcutId } from './shortcuts'
import { Presence } from './components/Presence'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const key = (k: string, more: Partial<KeyboardEvent> = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more })

describe('the registry', () => {
  it('matches a key with its modifiers only; letters in either case', () => {
    expect(matches(key('j'), 'listDown')).toBe(true)
    expect(matches(key('J'), 'listDown')).toBe(true) // caps lock
    expect(matches(key('j', { ctrlKey: true }), 'listDown')).toBe(false)
    expect(matches(key('k', { metaKey: true }), 'search')).toBe(true)
    expect(matches(key('/'), 'search')).toBe(true)
    expect(matches(key('?', { shiftKey: true }), 'shortcuts')).toBe(true)
    expect(matches(key('Enter', { ctrlKey: true }), 'submit')).toBe(true)
    expect(matches(key('Enter', { ctrlKey: true, shiftKey: true }), 'submit')).toBe(false)
    expect(matches(key('Enter', { ctrlKey: true, shiftKey: true }), 'submitAnother')).toBe(true)
    expect(['1', '2', '3', '4'].every((k) => matches(key(k), 'rate'))).toBe(true)
    expect(matches(key('s', { altKey: true }), 'neverShow')).toBe(false)
  })

  it('every entry is what a handler asks for, so the sheet cannot list a key that does nothing', () => {
    const sources = import.meta.glob(['./**/*.ts', './**/*.tsx', '!./**/*.test.ts', '!./**/*.test.tsx'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>
    const code = Object.values(sources).join('\n')
    const unused = (Object.keys(SHORTCUTS) as ShortcutId[]).filter((id) => !new RegExp(`(matches|isKey)\\(e, '${id}'\\)`).test(code))
    expect(unused).toEqual([])
  })

  it('the sheet: Navigation, Lists, Review, Dialogs; a G row per page', () => {
    const pages = navItems((k) => k)
    const sheet = shortcutSheet(pages)
    expect(sheet.map((g) => g.group)).toEqual(['Navigation', 'Lists', 'Review', 'Dialogs'])
    const nav = sheet[0].rows
    expect(nav.filter((r) => r.label.startsWith('Go to '))).toHaveLength(pages.length)
    expect(nav.find((r) => r.label === 'Go to Dashboard')!.caps).toEqual(['G D'])
    expect(sheet[2].rows.find((r) => r.label.startsWith('Rate:'))!.caps).toEqual(['1–4'])
    expect(capsOf('search')).toEqual(['/', expect.stringMatching(/^(Ctrl|⌘)\+K$/)])
  })
})

describe('? opens the sheet', () => {
  function install(open: () => void) {
    return installShortcuts({ go: () => false, toggleSidebar: () => {}, openSearch: () => {}, openShortcuts: open, disabled: () => false })
  }

  it('? opens it; not while typing, not as the letter after G', () => {
    const open = vi.fn()
    const stop = install(open)
    fireEvent.keyDown(window, { key: '?', shiftKey: true })
    expect(open).toHaveBeenCalledTimes(1)
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: '?', shiftKey: true })
    fireEvent.keyDown(window, { key: 'g' })
    fireEvent.keyDown(window, { key: '?', shiftKey: true })
    expect(open).toHaveBeenCalledTimes(1)
    input.remove()
    stop()
  })

  it('lists every group with its keys', () => {
    render(
      <Presence>
        <ShortcutsDialog onClose={() => {}} />
      </Presence>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' })
    for (const g of ['Navigation', 'Lists', 'Review', 'Dialogs']) expect(within(dialog).getByRole('region', { name: g })).toBeTruthy()
    expect(
      within(screen.getByRole('region', { name: 'Review' }))
        .getByText('Never show the card again')
        .closest('div')!
        .querySelector('kbd')!.textContent,
    ).toMatch(/^(Ctrl|⌘)\+S$/)
  })
})

describe("the palette's actions", () => {
  const ctx = (over: Partial<PaletteContext> = {}): PaletteContext => ({
    L: { t: (k: string) => k[0].toUpperCase() + k.slice(1), lc: (k: string) => k } as unknown as PaletteContext['L'],
    due: 3,
    levels: [1, 3, 12],
    touch: false,
    setMode: vi.fn(),
    shortcuts: vi.fn(),
    backup: vi.fn(),
    ...over,
  })

  it('"new ch" lists New character first, with its keys (What’s new answers to "changelog" too)', () => {
    const acts = paletteActions('new ch', ctx())
    expect(acts.map((a) => [a.label, a.caps])).toEqual([
      ['New character', ['G C', 'N']],
      ['What’s new', undefined],
    ])
  })

  it('Start review only with something due; the shortcuts sheet only with a keyboard', () => {
    expect(paletteActions('start', ctx()).map((a) => a.id)).toEqual(['review'])
    expect(paletteActions('start', ctx({ due: 0 }))).toEqual([])
    expect(paletteActions('keyboard', ctx()).map((a) => [a.id, a.caps])).toEqual([['shortcuts', ['?']]])
    expect(paletteActions('keyboard', ctx({ touch: true }))).toEqual([])
  })

  it('Go to Level n for an existing level; the modes; Import and Back up now', () => {
    expect(paletteActions('level 12', ctx())[0].label).toBe('Go to Level 12')
    expect(paletteActions('go to level 3', ctx())[0].label).toBe('Go to Level 3')
    expect(paletteActions('level 7', ctx()).some((a) => a.id.startsWith('level-'))).toBe(false)
    const c = ctx()
    paletteActions('dark', c)[0].run()
    expect(c.setMode).toHaveBeenCalledWith('dark')
    expect(paletteActions('theme', c).map((a) => a.id)).toEqual(['mode-light', 'mode-dark', 'mode-system'])
    expect(paletteActions('import', c).map((a) => a.id)).toEqual(['import'])
    expect(paletteActions('back', c).map((a) => a.id)).toEqual(['backup'])
    expect(actionMatches({ label: 'New character' }, '')).toBe(false)
  })
})
