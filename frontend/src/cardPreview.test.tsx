// Settings' preview of a review card: the review's own parts with one made-up character, its own mode switch, a picture only.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AppearanceSettings from './components/Appearance'
import CardPreview from './components/CardPreview'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings } from './testUtils'
import type { Appearance } from './theme/appearance'
import { UI_FONTS } from './theme/fonts'
import { THEMES } from './theme/themes'
import { readCss } from './testSources'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const base = testSettings().settings
const look: Appearance = { mode: 'dark', lightTheme: 'sky', darkTheme: 'sky', patterns: 'on', uiFont: 'inter', sceneFont: 'same' }
const show = (over: Partial<Appearance> = {}, now: 'light' | 'dark' = 'dark') => (
  <SettingsProvider initial={testSettings()}>
    <CardPreview appearance={{ ...look, ...over }} now={now} />
  </SettingsProvider>
)
const q = (s: string) => document.querySelector(s)!
const all = (s: string) => [...document.querySelectorAll(s)].map((e) => e.textContent)
const box = () => q('.appearance-preview') as HTMLElement

describe('the preview in Settings', () => {
  it('is the answer side of a Scene (read) card: header, columns, scene and ratings, with nothing that adds nothing', () => {
    render(show())
    expect([q('.slot-char').textContent, q('.ch-title').textContent, q('.ch-sub span').textContent, q('.ch-sub .play').textContent!.trim()]).toEqual([
      '绿',
      'green',
      'lǜ',
      'Play',
    ])
    expect(all('.answer-col-label')).toEqual(['Guest', 'Place & Spot', 'Objects', 'Scene'])
    expect(all('.answer-col-sub')).toEqual(['l-, Work', '-ü, Coat rack, tone 4'])
    expect(all('.answer-col-main')).toEqual(['Linda', 'Greenhouse', '纟Long Ribbon', '录Paper Kite'])
    expect(q('.scene-read').textContent).toBe('Linda waits by the coat rack of the Greenhouse and ties a green Long Ribbon to a Paper Kite.')
    expect([...document.querySelectorAll('.scene-mark')].map((m) => [m.className.replace('scene-mark is-', ''), m.textContent])).toEqual([
      ['guest', 'Linda'],
      ['place', 'Greenhouse'],
      ['keyword', 'green'],
      ['object', 'Long Ribbon'],
      ['object', 'Paper Kite'],
    ])
    expect(all('.rate-interval')).toEqual(['5 minutes', '1 day', '6 days', '15 days'])
    expect(document.querySelector('kbd, .typed-compare, .used-in, .never, a, .card-type')).toBeNull()
    expect(box().textContent).not.toMatch(/Il1/)
  })
  it("is made of the review's own parts: both files take them from the same place, and only the box has styles of its own", () => {
    const src = (f: string) => readFileSync(join(__dirname, f), 'utf8')
    for (const part of ['CardLayout', 'CharHeader', 'GlyphSlot', 'PinyinLine', 'CharacterBody', 'RateButton'])
      for (const f of ['components/CardPreview.tsx', 'pages/Review.tsx']) expect(src(f), `${part} in ${f}`).toContain(`<${part}`)
    expect(src('pages/Review.tsx')).not.toMatch(/className="rate-(label|interval|key)"/)
    expect([...readCss().matchAll(/^\.(?:appearance-preview|preview-)[^{]*/gm)].map((m) => m[0].trim())).toEqual([
      '.appearance-preview',
      '.preview-head',
      '.appearance-preview .card-layout',
    ])
  })
  it('every theme in both modes and every UI font reach it', () => {
    const { rerender } = render(show())
    for (const t of THEMES)
      for (const m of ['light', 'dark'] as const) {
        rerender(show({ lightTheme: t.id, darkTheme: t.id }, m))
        expect([box().dataset.theme, box().dataset.mode]).toEqual([t.id, m])
      }
    for (const f of UI_FONTS) {
      rerender(show({ uiFont: f.id }))
      expect(box().dataset.uiFont).toBe(f.id)
    }
  })
  it("Dark | Light opens on the app's mode and changes the preview alone; the app's next change is followed", () => {
    const calls = mockFetch(() => ({}))
    const { rerender } = render(show({ darkTheme: 'xuan', lightTheme: 'sky' }))
    expect(screen.getAllByRole('radio').map((r) => [r.textContent, r.getAttribute('aria-checked')])).toEqual([
      ['Dark', 'true'],
      ['Light', 'false'],
    ])
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }))
    expect([box().dataset.mode, box().dataset.theme, calls.length]).toEqual(['light', 'sky', 0])
    rerender(show({ mode: 'light' }, 'light'))
    rerender(show({ mode: 'dark' }, 'dark'))
    expect(box().dataset.mode).toBe('dark')
  })
  it('is a picture with a name: nothing in it can be reached', () => {
    render(show())
    const picture = screen.getByRole('img', { name: 'Preview of a review card' })
    expect([...picture.children].map((c) => c.hasAttribute('inert'))).toEqual([true])
    for (const b of document.querySelectorAll('.appearance-preview button:not([role="radio"])')) expect(b.closest('[inert]')).not.toBeNull()
  })
  it('the theme tiles say "green" like a keyword', () => {
    render(
      <SettingsProvider initial={{ ...testSettings(), settings: base }}>
        <AppearanceSettings />
      </SettingsProvider>,
    )
    expect(new Set(all('.tc-keyword'))).toEqual(new Set(['green']))
  })
})
