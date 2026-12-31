// The registry is complete and the only place colours live.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMPONENTS_FONT, DISPLAY_FONTS, fontCss, SCENE_FONTS, UI_FONTS } from './fonts'
import { createHash } from 'node:crypto'
import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME, FAVICON_FALLBACK, faviconHref, faviconSvg, THEMES, themeCss, TOKENS } from './themes'

const SRC = join(__dirname, '..')
const COLOUR = /^(#[0-9a-f]{6}|rgba\(\d+, \d+, \d+, (0|1|0?\.\d+)\))$/i

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

describe('theme registry', () => {
  it('a light shadow is a dark shade of the background, as strong as black at 16 % (Xuan its own); a dark one is black', () => {
    const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)
    const light = (rgb: number[]) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
    for (const t of THEMES) {
      const [r, g, b, a] = t.light.shadow.match(/[\d.]+/g)!.map(Number)
      const bg = [1, 3, 5].map((i) => parseInt(t.light.bg.slice(i, i + 2), 16))
      expect(r + g + b, t.id).toBeGreaterThan(0)
      // its strongest and weakest channel are the background's
      const ends = (c: number[]) => [c.indexOf(Math.max(...c)), c.lastIndexOf(Math.min(...c))]
      expect(ends([r, g, b])[1], t.id).toBe(ends(bg)[1])
      if (t.id !== 'xuan') expect(Math.abs(light(bg.map((c, i) => c * (1 - a) + [r, g, b][i] * a)) - light(bg.map((c) => c * 0.84))), t.id).toBeLessThan(0.01)
      expect(t.dark.shadow, t.id).toMatch(/^rgba\(0, 0, 0/)
    }
  })
  it('has seven families, each with a light and a dark variant that define every token', () => {
    expect(THEMES.map((t) => t.id)).toEqual(['sky', 'xuan', 'focus', 'ink', 'dunhuang', 'porcelain', 'classic'])
    const problems: string[] = []
    for (const t of THEMES)
      for (const v of ['light', 'dark'] as const) {
        for (const k of TOKENS) if (!COLOUR.test(t[v][k] ?? '')) problems.push(`${t.id} ${v}: ${k} = ${t[v][k]}`)
        for (const k of Object.keys(t[v])) if (!(TOKENS as readonly string[]).includes(k)) problems.push(`${t.id} ${v}: unknown token ${k}`)
      }
    expect(problems).toEqual([])
    expect([DEFAULT_LIGHT_THEME, DEFAULT_DARK_THEME]).toEqual(['sky', 'sky'])
  })

  it('keeps the spec values, stroke-current = accent and a heatmap that ends in the accent', () => {
    const xuan = THEMES.find((t) => t.id === 'xuan')!
    // the starting points of the v0.6 spec; changed: Ink night's button fill #D9472A -> #DB5035 (dark text 4.24 ->
    // 4.52:1) and Xuan paper's warning text #94600F -> #8B5A0E (4.46 -> 4.51:1 on the page; Hard keeps #94600F)
    expect([
      xuan.light.bg,
      xuan.light.surface,
      xuan.light['surface-2'],
      xuan.light.border,
      xuan.light.text,
      xuan.light['text-secondary'],
      xuan.light.accent,
      xuan.light['accent-fill'],
      xuan.light['on-accent'],
      xuan.light['ink-strong'],
    ]).toEqual(['#F4EAD3', '#FBF4E4', '#EEE0C2', '#D8C6A2', '#1E1915', '#5A4E41', '#B0301A', '#BC3519', '#FBF4E4', '#15110E'])
    expect([
      xuan.dark.bg,
      xuan.dark.surface,
      xuan.dark['surface-2'],
      xuan.dark.border,
      xuan.dark.text,
      xuan.dark['text-secondary'],
      xuan.dark.accent,
      xuan.dark['accent-fill'],
      xuan.dark['on-accent'],
      xuan.dark['ink-strong'],
    ]).toEqual(['#15110E', '#1F1915', '#2A221C', '#3B3029', '#F3E9D6', '#BCAE97', '#E8603D', '#DB5035', '#1A1411', '#FFF6E6'])
    // the heatmap: five steps from surface-2 to vermilion, no other hue
    for (const v of ['light', 'dark'] as const) expect(xuan[v]['heatmap-0']).toBe(xuan[v]['surface-2'])
    const focus = THEMES.find((t) => t.id === 'focus')!
    expect([focus.light.bg, focus.light.surface, focus.light.text, focus.light['text-secondary'], focus.light.accent]).toEqual([
      '#f7f6f3',
      '#ffffff',
      '#1b1c1f',
      '#55585f',
      '#c8431b',
    ])
    expect([focus.dark.bg, focus.dark.surface, focus.dark.text, focus.dark['text-secondary'], focus.dark.accent]).toEqual([
      '#17181c',
      '#202227',
      '#f1f1f3',
      '#b4b6bd',
      '#ef6a3e',
    ])
    for (const t of THEMES)
      for (const v of ['light', 'dark'] as const) {
        expect(t[v]['stroke-current']).toBe(t[v].accent)
        expect(t[v]['heatmap-4']).toBe(t[v].accent)
      }
    const dunhuang = THEMES.find((t) => t.id === 'dunhuang')!
    expect([dunhuang.light['cat-place'], dunhuang.dark['cat-object']]).toEqual(['#9a6420', '#ef8a6b'])
  })

  it('guests are rouge in every family (contrast.test.ts checks its contrast and its distance from the other colours)', () => {
    for (const t of THEMES) expect([t.id, t.light['cat-guest'].toLowerCase(), t.dark['cat-guest'].toLowerCase()]).toEqual([t.id, '#a3366f', '#e07fb8'])
  })

  it('generates one rule per theme x variant, usable on any element', () => {
    const css = themeCss()
    for (const t of THEMES) for (const v of ['light', 'dark']) expect(css).toContain(`[data-theme='${t.id}'][data-mode='${v}'] { --bg: ${t[v as 'light'].bg};`)
    expect(css).toContain('--chevron: url("data:image/svg+xml,')
  })

  it('the tab icon is the v0.5.0 one: a rounded square in the accent colour with 字 in the on-accent colour', () => {
    for (const t of THEMES)
      for (const v of ['light', 'dark'] as const) {
        const svg = faviconSvg(t[v])
        expect(svg).toContain(`<rect width='64' height='64' rx='12' fill='${t[v].accent}'/>`)
        expect(svg).toContain(`fill='${t[v]['on-accent']}'`)
        expect(svg).toContain('>字</text>')
      }
  })

  it('the fallback icon in index.html is the v0.5.0 favicon byte for byte', () => {
    const print = createHash('sha256').update(faviconHref(FAVICON_FALLBACK)).digest('hex')
    expect(print).toBe('29102f5e587fd11fbdfbe397c04a0a2d925680a3de68ed8edf015eb18875acbe') // of the icon as 0.5.0 had it
  })

  it('matches the ids the server accepts', () => {
    const py = readFileSync(join(SRC, '..', '..', 'src', 'ziying', 'settings.py'), 'utf8')
    const tuple = (name: string) => [...(py.match(new RegExp(`^${name} = \\(([^)]*)\\)`, 'm'))?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1])
    expect(tuple('THEMES')).toEqual(THEMES.map((t) => t.id))
    expect(tuple('UI_FONTS')).toEqual(UI_FONTS.map((f) => f.id))
    expect(tuple('SCENE_FONTS')).toEqual(SCENE_FONTS.map((f) => f.id))
  })

  it('no colour is hard-coded outside the registry (hex, rgb(), hsl() in frontend/src)', () => {
    const hits: string[] = []
    for (const f of files(SRC)) {
      // tests may name the spec's values to check the registry against them
      if (!/\.(tsx?|css|html)$/.test(f) || /\.test\.tsx?$/.test(f) || f.endsWith(join('theme', 'themes.ts'))) continue
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(|%23[0-9a-f]{3,6}\b/i.test(line)) hits.push(`${relative(SRC, f)}:${i + 1}: ${line.trim()}`)
        })
    }
    expect(hits).toEqual([])
  })

  it('no component sets a font family directly: only --font-ui, --font-scene, --font-hanzi and --font-display', () => {
    const hits: string[] = []
    for (const f of files(SRC)) {
      if (!/\.(tsx|css)$/.test(f) || f.includes(join('assets', 'fonts'))) continue
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/font-family:(?!\s*var\(--font-(ui|scene|hanzi|display)\))|fontFamily/.test(line)) hits.push(`${relative(SRC, f)}:${i + 1}: ${line.trim()}`)
        })
    }
    expect(hits).toEqual([])
    expect(fontCss()).toContain("--font-hanzi: 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Source Han Sans SC', 'Ziying Components', sans-serif;")
  })

  it('bundles the files of every font the registry names, each with its licence', () => {
    const css = readFileSync(join(SRC, 'assets', 'fonts', 'fonts.css'), 'utf8')
    for (const f of [...UI_FONTS, ...SCENE_FONTS, ...DISPLAY_FONTS].filter((x) => x.dir)) {
      for (const w of f.weights!) for (const subset of ['latin', 'latin-ext']) expect(css).toContain(`url('./${f.dir}/${f.dir}-${subset}-${w}-normal.woff2')`)
      expect(statSync(join(SRC, 'assets', 'fonts', f.dir!, 'LICENSE.txt')).size).toBeGreaterThan(1000)
    }
    expect(readFileSync(join(SRC, 'assets', 'fonts', 'components.css'), 'utf8')).toContain(`font-family: '${COMPONENTS_FONT.name}'`)
    expect(css).toContain('font-display: swap')
    expect(fontCss()).toContain("[data-theme='xuan'] { --font-display: 'Barlow Condensed', var(--font-ui); }")
  })
})
