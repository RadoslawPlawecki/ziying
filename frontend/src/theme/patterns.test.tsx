// Background patterns: every theme has its motif (drawn within the limits), the pattern is only ever drawn
// through <PatternSurface>, and only the allowed places use it; the setting turns it on, subtle or off.
import { render } from '@testing-library/react'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import EmptyState from '../components/EmptyState'
import PatternSurface from '../components/PatternSurface'
import { apply, bootScript, DEFAULT_APPEARANCE } from './appearance'
import { OPACITY_RANGE, THEME_PATTERNS, TILES, tileSvg } from './patterns'
import { THEMES, themeCss } from './themes'
import { readCss } from '../testSources'

const SRC = join(__dirname, '..')
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]))
const sources = files(SRC).filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\./.test(f))
const rel = (f: string) => relative(SRC, f).replace(/\\/g, '/')

describe('motifs', () => {
  it('each theme has the motif of the spec', () => {
    const motifs = Object.fromEntries(THEMES.map((t) => [t.id, THEME_PATTERNS[t.id]?.motif]))
    expect(motifs).toEqual({ xuan: 'grain', sky: 'crackle', ink: 'meander', dunhuang: 'clouds', porcelain: 'vines', focus: 'grid', classic: 'grid' })
    expect(THEME_PATTERNS.xuan.darkMotif).toBe('speckle')
  })

  it('the paper grain is a static, fixed-seed noise: no animation, no picture, no colour of its own', () => {
    for (const name of ['grain', 'speckle'] as const) {
      const svg = tileSvg(TILES[name])
      expect(svg).toMatch(/<feTurbulence[^>]*seed='\d+'[^>]*stitchTiles='stitch'/)
      expect(svg).not.toMatch(/#[0-9a-f]{3,6}|<image|<text|animate/i)
    }
  })

  it('tiles are 24-48 px with 1-1.5 px lines, drawn in currentColor', () => {
    for (const [name, t] of Object.entries(TILES)) {
      if (t.raw) continue // the paper grain, above
      expect(t.size, name).toBeGreaterThanOrEqual(24)
      expect(t.size, name).toBeLessThanOrEqual(48)
      expect(t.stroke, name).toBeGreaterThanOrEqual(1)
      expect(t.stroke, name).toBeLessThanOrEqual(1.5)
      const svg = tileSvg(t)
      expect(svg).toContain("stroke='currentColor'")
      expect(svg).toContain(`viewBox='0 0 ${t.size} ${t.size}'`)
      expect(svg).not.toMatch(/#[0-9a-f]{3,6}|<image|<text|animate/i) // no colours, pictures, text or animation
    }
  })

  it('opacity stays within 0.04-0.08 (light) and 0.05-0.10 (dark)', () => {
    const bad = Object.entries(THEME_PATTERNS).flatMap(([id, p]) =>
      (['light', 'dark'] as const)
        .filter((m) => p.opacity[m] < OPACITY_RANGE[m][0] || p.opacity[m] > OPACITY_RANGE[m][1])
        .map((m) => `${id} ${m} ${p.opacity[m]}`),
    )
    expect(bad).toEqual([])
  })

  it('every theme variant gets its tile, size and opacity as CSS variables', () => {
    const css = themeCss()
    for (const t of THEMES)
      for (const m of ['light', 'dark'] as const) {
        const block = css.split('\n').find((l) => l.startsWith(`[data-theme='${t.id}'][data-mode='${m}']`))!
        expect(block).toContain(`--pattern-opacity: ${THEME_PATTERNS[t.id].opacity[m]};`)
        const p = THEME_PATTERNS[t.id]
        expect(block).toContain(`--pattern-size: ${TILES[m === 'dark' && p.darkMotif ? p.darkMotif : p.motif].size}px;`)
        expect(block).toContain('--pattern-tile: url("data:image/svg+xml,')
      }
  })
})

describe('where patterns appear', () => {
  it('only PatternSurface draws a pattern', () => {
    const bad: string[] = []
    for (const f of sources) {
      const name = rel(f)
      const text = readFileSync(f, 'utf8')
      if (name !== 'components/PatternSurface.tsx' && name !== 'index.css' && text.includes('pattern-surface')) bad.push(`${name}: uses the class`)
      if (!['theme/patterns.ts', 'theme/themes.ts', 'index.css'].includes(name) && /--pattern-(tile|opacity|size)/.test(text))
        bad.push(`${name}: reads the variables`)
    }
    // in the stylesheet, the tile is used only by .pattern-surface rules
    const css = readCss()
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      if (/var\(--pattern-(tile|opacity|size)\)/.test(body) && !selector.includes('.pattern-surface')) bad.push(`index.css: ${selector.trim()}`)
    expect(bad).toEqual([])
  })

  it('only the allowed places use it: never review cards, ratings, inputs, editors, tables or lists', () => {
    const importers = (component: string) =>
      sources
        .filter((f) => new RegExp(`import \\w+ from '[./]+(components/)?${component}'`).test(readFileSync(f, 'utf8')))
        .map(rel)
        .sort()
    // the sidebar, the dashboard's Today tile, the session-summary banner, a place's header, and empty states
    expect(importers('PatternSurface')).toEqual([
      'components/EmptyState.tsx',
      'components/Sidebar.tsx',
      'pages/Dashboard.tsx',
      'pages/Places.tsx',
      'pages/Summary.tsx',
    ])
    expect(importers('EmptyState')).toEqual([
      'pages/Characters.tsx',
      'pages/Guests.tsx',
      'pages/Levels.tsx',
      'pages/Objects.tsx',
      'pages/Places.tsx',
      'pages/Words.tsx',
    ])
  })

  it('PatternSurface marks its element', () => {
    const { container } = render(
      <>
        <PatternSurface as="aside" className="sidebar" aria-label="x">
          <b>a</b>
        </PatternSurface>
        <EmptyState title="No cards yet">Add some.</EmptyState>
      </>,
    )
    const aside = container.querySelector('aside')!
    expect(aside.className).toBe('pattern-surface sidebar')
    expect(aside.getAttribute('aria-label')).toBe('x')
    expect(container.querySelector('.pattern-surface.empty-state')!.textContent).toBe('No cards yetAdd some.')
  })
})

describe('the setting', () => {
  it('is on by default; on, subtle and off set data-patterns; anything else falls back to on', () => {
    expect(DEFAULT_APPEARANCE.patterns).toBe('on')
    const el = document.createElement('div')
    for (const p of ['on', 'subtle', 'off'] as const) {
      apply({ patterns: p }, false, el)
      expect(el.dataset.patterns).toBe(p)
    }
    apply({ patterns: 'loud' as never }, false, el)
    expect(el.dataset.patterns).toBe('on')
    expect(bootScript()).toContain('"patterns":"on"')
  })

  it('the stylesheet halves Subtle, hides Off, and hides patterns when more contrast is asked for', () => {
    const css = readCss()
    expect(css).toContain("[data-patterns='subtle'] { --pattern-strength: 0.5; }")
    expect(css).toContain("[data-patterns='off'] .pattern-surface::before { display: none; }")
    expect(css).toContain('@media (prefers-contrast: more) { .pattern-surface::before { display: none; } }')
    expect(css).not.toMatch(/\.pattern-surface[^{]*\{[^}]*(animation|transition|background-attachment)/) // no animation, no parallax
  })
})
