// Mode x light theme x dark theme resolve to the right attributes, live OS switches included; unknown values
// fall back; the fonts update and persist; the inline script sets everything before React mounts.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SettingsResponse } from '../api'
import ModeToggle from '../components/ModeToggle'
import { DEFAULT_LABELS, SettingsProvider, useSettings } from '../settings'
import { appearanceHead } from '../../vite-theme-plugin'
import { apply, bootScript, DEFAULT_APPEARANCE, STORAGE_KEY, type Mode } from './appearance'
import { fontCss } from './fonts'
import { FAVICON_FALLBACK, faviconHref, themeById, THEMES } from './themes'

/** A fake prefers-color-scheme that the test can flip. */
function fakeSystem(dark: boolean) {
  const listeners = new Set<() => void>()
  const mq = {
    get matches() {
      return dark
    },
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_: string, f: () => void) => listeners.add(f),
    removeEventListener: (_: string, f: () => void) => listeners.delete(f),
  }
  vi.stubGlobal('matchMedia', (q: string) => (q.includes('prefers-color-scheme') ? mq : { matches: false, addEventListener() {}, removeEventListener() {} }))
  return {
    set(d: boolean) {
      dark = d
      listeners.forEach((f) => f())
    },
  }
}

const html = document.documentElement
const attrs = () => [html.dataset.theme, html.dataset.mode]
const icon = () => document.querySelector('link[rel="icon"]')?.getAttribute('href')
const iconOf = (id: string, mode: 'light' | 'dark') => faviconHref(themeById(id)![mode])

function settings(over: Record<string, unknown> = {}): SettingsResponse {
  return {
    settings: { labels: {}, appearance_mode: 'system', light_theme: 'sky', dark_theme: 'dunhuang', ui_font: 'source-sans-3', scene_font: 'same', ...over },
    guest_categories: [],
    labels: { preset: 'custom', labels: DEFAULT_LABELS, presets: {}, preset_titles: {}, keys: [] },
  } as unknown as SettingsResponse
}

beforeEach(() => {
  localStorage.clear()
  for (const a of ['data-theme', 'data-mode', 'data-ui-font', 'data-scene-font']) html.removeAttribute(a)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('resolution', () => {
  it('every mode x light theme x dark theme gives the theme of the resolved mode, in that variant', () => {
    const ids = THEMES.map((t) => t.id)
    for (const mode of ['light', 'dark', 'system'] as Mode[])
      for (const lightTheme of ids)
        for (const darkTheme of ids)
          for (const osDark of [false, true]) {
            const r = apply({ mode, lightTheme, darkTheme }, osDark, html)
            const resolved = mode === 'system' ? (osDark ? 'dark' : 'light') : mode
            expect(r.resolvedMode).toBe(resolved)
            expect(attrs()).toEqual([resolved === 'dark' ? darkTheme : lightTheme, resolved])
          }
  })

  it('the spec example: system, ink by day, dunhuang by night', () => {
    expect(apply({ mode: 'system', lightTheme: 'ink', darkTheme: 'dunhuang' }, false, html).resolvedMode).toBe('light')
    expect(attrs()).toEqual(['ink', 'light'])
    apply({ mode: 'system', lightTheme: 'ink', darkTheme: 'dunhuang' }, true, html)
    expect(attrs()).toEqual(['dunhuang', 'dark'])
  })

  it('an unknown theme or font falls back to the default and is logged once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = apply({ mode: 'dark', darkTheme: 'neon', uiFont: 'Comic Sans' }, false, html)
    apply({ mode: 'dark', darkTheme: 'neon', uiFont: 'Comic Sans' }, false, html)
    expect(r.appearance).toEqual({ ...DEFAULT_APPEARANCE, mode: 'dark' })
    expect(attrs()).toEqual(['sky', 'dark'])
    expect(html.dataset.uiFont).toBe('source-sans-3')
    expect(warn).toHaveBeenCalledTimes(2) // once for the theme, once for the font, not again
  })

  it('follows live OS switches in system mode, and ignores them in a fixed mode', async () => {
    const os = fakeSystem(false)
    const { unmount } = render(
      <SettingsProvider initial={settings({ light_theme: 'porcelain', dark_theme: 'ink' })}>
        <span />
      </SettingsProvider>,
    )
    expect(attrs()).toEqual(['porcelain', 'light'])
    expect(icon()).toBe(iconOf('porcelain', 'light')) // the logo in the tab follows the theme too
    act(() => os.set(true))
    expect(attrs()).toEqual(['ink', 'dark'])
    expect(icon()).toBe(iconOf('ink', 'dark'))
    act(() => os.set(false))
    expect(attrs()).toEqual(['porcelain', 'light'])
    unmount()
    render(
      <SettingsProvider initial={settings({ appearance_mode: 'dark', dark_theme: 'classic' })}>
        <span />
      </SettingsProvider>,
    )
    act(() => os.set(false))
    expect(attrs()).toEqual(['classic', 'dark'])
  })
})

describe('changing the appearance', () => {
  function Fonts() {
    const { setAppearance } = useSettings()
    return (
      <button
        onClick={() => {
          void setAppearance({ uiFont: 'inter', sceneFont: 'literata' })
        }}
      >
        fonts
      </button>
    )
  }

  it('applies at once, saves on the server and keeps a copy for the next start', async () => {
    fakeSystem(false)
    const sent: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}'))
        sent.push(body)
        return new Response(JSON.stringify(settings(body)), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )
    render(
      <SettingsProvider initial={settings()}>
        <Fonts />
        <ModeToggle />
      </SettingsProvider>,
    )
    fireEvent.click(screen.getByText('fonts'))
    expect([html.dataset.uiFont, html.dataset.sceneFont]).toEqual(['inter', 'literata']) // before the server answered
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(sent).toEqual([{ ui_font: 'inter', scene_font: 'literata' }])
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ uiFont: 'inter', sceneFont: 'literata' })
    expect(fontCss()).toContain("[data-ui-font='inter'] { --font-ui: 'Inter',")
    expect(fontCss()).toContain("[data-scene-font='literata'] { --font-scene: 'Literata',")

    // the sidebar toggle cycles Light -> Dark -> System, from System to Light
    const toggle = screen.getByRole('button', { name: /Mode: System \(now light\)\. Click for Light/ })
    fireEvent.click(toggle)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(sent.at(-1)).toEqual({ appearance_mode: 'light' })
    fireEvent.click(screen.getByRole('button', { name: /Mode: Light\. Click for Dark/ }))
    expect(attrs()).toEqual(['dunhuang', 'dark'])
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content).toBe(themeById('dunhuang')!.dark.bg)
  })
})

describe('no flash on start', () => {
  it('the inline script comes first in <head> and sets the attributes from the stored copy, before React', () => {
    const tags = appearanceHead()
    expect(tags.map((t) => [t.tag, t.injectTo])).toEqual([
      ['meta', 'head-prepend'],
      ['script', 'head-prepend'],
      ['style', 'head-prepend'],
      ['link', 'head'],
    ])
    expect(tags[3].attrs).toMatchObject({ rel: 'icon', href: faviconHref(FAVICON_FALLBACK) }) // the v0.5.0 colour until the script runs
    expect(tags[2].children).toContain("[data-theme='ink'][data-mode='dark']")

    fakeSystem(true)
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ mode: 'system', lightTheme: 'ink', darkTheme: 'porcelain', uiFont: 'ibm-plex-sans', sceneFont: 'source-serif-4' }),
    )
    document.body.innerHTML = '<div id="root"></div>'
    document.head.innerHTML = `<meta name="theme-color" content="${tags[0].attrs!.content}">`
    new Function(bootScript())() // a classic inline script: runs synchronously while the page is parsed
    expect([...attrs(), html.dataset.uiFont, html.dataset.sceneFont]).toEqual(['porcelain', 'dark', 'ibm-plex-sans', 'source-serif-4'])
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content).toBe(themeById('porcelain')!.dark.bg) // a phone's browser bar
    expect(document.getElementById('root')!.childElementCount).toBe(0) // React has not mounted
  })

  it('without a stored copy (first start) it uses the defaults', () => {
    fakeSystem(false)
    new Function(bootScript())()
    expect([...attrs(), html.dataset.uiFont, html.dataset.sceneFont]).toEqual(['sky', 'light', 'source-sans-3', 'same'])
    localStorage.setItem(STORAGE_KEY, '{not json')
    fakeSystem(true)
    new Function(bootScript())()
    expect(attrs()).toEqual(['sky', 'dark'])
  })
})
