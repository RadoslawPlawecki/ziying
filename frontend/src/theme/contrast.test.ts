// The readability rules, computed for every theme x variant from the registry (WCAG relative luminance).
// A failure names the theme, the variant, the pair and the ratio.
import { describe, expect, it } from 'vitest'
import { THEME_PATTERNS } from './patterns'
import { SHARED, THEMES, type Palette, type Token } from './themes'

function channel(c: number) {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
export function luminance(hex: string) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) throw new Error(`not a #rrggbb colour: ${hex}`)
  const [r, g, b] = m.slice(1).map((x) => channel(parseInt(x, 16)))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

type Rule = [fg: Token, bg: Token, min: number]
/** Section 4 of the spec. */
const RULES: Rule[] = [
  ['text', 'bg', 7], ['text', 'surface', 7], ['text', 'surface-raised', 7],
  ['text-secondary', 'bg', 4.5], ['text-secondary', 'surface', 4.5],
  ['accent', 'bg', 4.5], ['accent', 'surface', 4.5], // links and the card-type label
  ['on-accent', 'accent', 4.5],
  ['cat-guest', 'surface', 4.5], ['cat-place', 'surface', 4.5], ['cat-object', 'surface', 4.5],
  ['focus-ring', 'bg', 3],
]
/** Where the app also puts these colours (inputs, buttons, the sidebar, selected text, status messages). */
const EXTRA: Rule[] = [
  ['text', 'input-bg', 7], ['text', 'accent-soft', 7], ['text', 'selection', 4.5],
  ['text-secondary', 'surface-raised', 4.5], ['text-muted', 'surface', 4.5], ['text-muted', 'input-bg', 4.5],
  ...(['success', 'warning', 'danger'] as Token[]).flatMap((t): Rule[] => [[t, 'bg', 4.5], [t, 'surface', 4.5], [t, 'surface-raised', 4.5]]),
]

/** `fg` laid over `bg` at `alpha`, as the browser paints the pattern's lines. */
export function over(fg: string, bg: string, alpha: number) {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const [f, b] = [rgb(fg), rgb(bg)]
  return '#' + f.map((x, i) => Math.round(x * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('')
}

/** The text inside a PatternSurface (sidebar, bands, empty states): its own text, secondary and muted
 *  lines, links (text colour) and the logo (accent; large text and a logotype, so 3:1), on the surface or bg
 *  colour it sits on. */
const ON_PATTERN: Rule[] = [
  ['text', 'bg', 7], ['text', 'surface', 7], ['text-secondary', 'bg', 4.5], ['text-secondary', 'surface', 4.5],
  ['accent', 'surface', 3],
]

function failures(rules: Rule[]) {
  const out: string[] = []
  for (const t of THEMES)
    for (const variant of ['light', 'dark'] as const) {
      const p: Palette = t[variant]
      for (const [fg, bg, min] of rules) {
        const r = contrast(p[fg], p[bg])
        if (r < min) out.push(`${t.id} ${variant}: ${fg} ${p[fg]} on ${bg} ${p[bg]} = ${r.toFixed(2)}:1 (needs ${min}:1)`)
      }
    }
  return out
}

describe('contrast in every theme x variant', () => {
  it('meets the readability rules', () => {
    expect(failures(RULES)).toEqual([])
  })

  it('also holds where the app uses the colours elsewhere', () => {
    expect(failures(EXTRA)).toEqual([])
  })

  it('the rating buttons are readable: dark text on each fill', () => {
    const bad = ([1, 2, 3, 4] as const)
      .map((r) => [r, contrast(SHARED['rate-text'], SHARED[`rate-${r}`])] as const)
      .filter(([, c]) => c < 4.5).map(([r, c]) => `rate-${r}: ${c.toFixed(2)}:1`)
    expect(bad).toEqual([])
  })

  it('text inside a PatternSurface passes against the background with the pattern at its strongest', () => {
    const out: string[] = []
    for (const t of THEMES)
      for (const variant of ['light', 'dark'] as const) {
        const p: Palette = t[variant]
        const alpha = THEME_PATTERNS[t.id].opacity[variant] // On: full strength; a line is fully covered there
        for (const [fg, bg, min] of ON_PATTERN) {
          const r = contrast(p[fg], over(p.accent, p[bg], alpha))
          if (r < min) out.push(`${t.id} ${variant}: ${fg} on ${bg} + pattern ${alpha} = ${r.toFixed(2)}:1 (needs ${min}:1)`)
        }
      }
    expect(out).toEqual([])
  })

  it('the border is visible against the background', () => {
    const bad = THEMES.flatMap((t) => (['light', 'dark'] as const)
      .filter((v) => contrast(t[v].border, t[v].bg) < 1.1).map((v) => `${t.id} ${v}`))
    expect(bad).toEqual([])
  })
})
