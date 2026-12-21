// The readability rules, computed for every theme x variant from the registry (WCAG relative luminance).
// A failure names the theme, the variant, the pair and the ratio.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { THEME_PATTERNS } from './patterns'
import { THEMES, type Palette, type Token } from './themes'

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
  // since v0.6: muted text everywhere it sits, the strongest ink, the button fill and its hover
  ['text', 'surface-2', 7], ['text-secondary', 'surface-2', 4.5],
  ['ink-strong', 'bg', 7], ['ink-strong', 'surface', 7],
  ['on-accent', 'accent-fill', 4.5], ['on-accent', 'accent-hover', 4.5],
  ['rate-text', 'rate-1', 4.5], ['rate-text', 'rate-2', 4.5], ['rate-text', 'rate-3', 4.5], ['rate-text', 'rate-4', 4.5],
]
/** Where the app also puts these colours (inputs, buttons, the sidebar, selected text, status messages). */
const EXTRA: Rule[] = [
  ['text', 'input-bg', 7], ['text', 'accent-soft', 7], ['text', 'selection', 4.5],
  ['text-secondary', 'surface-raised', 4.5], ['text-muted', 'surface', 4.5], ['text-muted', 'input-bg', 4.5],
  ...(['success', 'warning', 'danger'] as Token[]).flatMap((t): Rule[] => [[t, 'bg', 4.5], [t, 'surface', 4.5], [t, 'surface-raised', 4.5]]),
]

/** CIEDE2000 colour difference of two #rrggbb colours. */
export function deltaE00(x: string, y: string) {
  const lab = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
    const X = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), Y = f(r * 0.2126 + g * 0.7152 + b * 0.0722)
    const Z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883)
    return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)]
  }
  const rad = Math.PI / 180
  const [L1, a1, b1] = lab(x), [L2, a2, b2] = lab(y)
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)))
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2
  const C1 = Math.hypot(a1p, b1), C2 = Math.hypot(a2p, b2)
  const h1 = ((Math.atan2(b1, a1p) / rad) + 360) % 360, h2 = ((Math.atan2(b2, a2p) / rad) + 360) % 360
  let dh = h2 - h1
  if (C1 * C2 === 0) dh = 0
  else if (dh > 180) dh -= 360
  else if (dh < -180) dh += 360
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad)
  const Lb = (L1 + L2) / 2, Cbp = (C1 + C2) / 2
  let hb = h1 + h2
  if (C1 * C2 !== 0) hb = Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad)
  const dTh = 30 * Math.exp(-(((hb - 275) / 25) ** 2))
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7))
  const Sl = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2), Sc = 1 + 0.045 * Cbp, Sh = 1 + 0.015 * Cbp * T
  const Rt = -Math.sin(2 * dTh * rad) * Rc
  return Math.sqrt(((L2 - L1) / Sl) ** 2 + ((C2 - C1) / Sc) ** 2 + (dH / Sh) ** 2 + Rt * ((C2 - C1) / Sc) * (dH / Sh))
}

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

  it('Xuan: the vermilion, ochre, malachite and indigo of the spec are rating colours and status fills', () => {
    const xuan = THEMES.find((t) => t.id === 'xuan')!
    expect([1, 2, 3, 4].map((r) => xuan.light[`rate-${r}` as Token])).toEqual(['#B0301A', '#94600F', '#3B6B48', '#2C5680'])
    expect([1, 2, 3, 4].map((r) => xuan.dark[`rate-${r}` as Token])).toEqual(['#E8603D', '#D9A245', '#7DB58C', '#7FA8D6'])
  })

  it('the guest colour is far enough from the other categories, the accent and the rating colours (ΔE00 >= 20)', () => {
    const out: string[] = []
    for (const t of THEMES)
      for (const v of ['light', 'dark'] as const) {
        const p = t[v]
        for (const other of ['cat-place', 'cat-object', 'accent', 'rate-1', 'rate-2', 'rate-3', 'rate-4'] as Token[]) {
          const d = deltaE00(p['cat-guest'], p[other])
          if (d < 20) out.push(`${t.id} ${v}: cat-guest ${p['cat-guest']} vs ${other} ${p[other]} = ${d.toFixed(1)}`)
        }
      }
    expect(out).toEqual([])
  })

  it('text inside a PatternSurface passes against the background with the pattern at its strongest', () => {
    const out: string[] = []
    for (const t of THEMES)
      for (const variant of ['light', 'dark'] as const) {
        const p: Palette = t[variant]
        const alpha = THEME_PATTERNS[t.id].opacity[variant] // On: full strength; a line is fully covered there
        for (const [fg, bg, min] of ON_PATTERN) {
          const ink = p[THEME_PATTERNS[t.id].colour?.[variant] ?? 'accent'] // the colour the pattern is drawn in
          const r = contrast(p[fg], over(ink, p[bg], alpha))
          if (r < min) out.push(`${t.id} ${variant}: ${fg} on ${bg} + pattern ${alpha} = ${r.toFixed(2)}:1 (needs ${min}:1)`)
        }
      }
    expect(out).toEqual([])
  })

  it('sidebar hover (6 %) and current item (10 %) tints of the text colour keep labels and icons readable', () => {
    const out: string[] = []
    for (const t of THEMES) for (const v of ['light', 'dark'] as const) {
      const p = t[v]
      const hover = over(p.text, p.surface, 0.06)
      const active = over(p.text, p.surface, 0.10)
      const checks: [string, string, string, number][] = [
        ['text on hover', p.text, hover, 7], ['text-secondary on hover', p['text-secondary'], hover, 4.5],
        ['ink-strong on active', p['ink-strong'], active, 7], ['accent icon on active', p.accent, active, 3],
      ]
      for (const [what, fg, bg, min] of checks) if (contrast(fg, bg) < min) out.push(`${t.id} ${v}: ${what} ${contrast(fg, bg).toFixed(2)}:1`)
    }
    expect(out).toEqual([])
  })

  it('the border is visible against the background', () => {
    const bad = THEMES.flatMap((t) => (['light', 'dark'] as const)
      .filter((v) => contrast(t[v].border, t[v].bg) < 1.1).map((v) => `${t.id} ${v}`))
    expect(bad).toEqual([])
  })
})

describe('the Delete button of the edit dialogs (danger text, a danger tint on hover)', () => {
  it('keeps at least 4.5:1 on the dialog surface, plain and hovered, in every theme x variant', () => {
    const out: string[] = []
    for (const t of THEMES)
      for (const variant of ['light', 'dark'] as const) {
        const p = t[variant] as Record<string, string>
        for (const bg of [p.surface, over(p.danger, p.surface, 0.1)]) {
          const r = contrast(p.danger, bg)
          if (r < 4.5) out.push(`${t.id} ${variant}: danger ${p.danger} on ${bg} = ${r.toFixed(2)}:1`)
        }
      }
    expect(out).toEqual([])
  })
})

/** The Characters mosaic (index.css, .mq.w-*): one ramp in the accent from New to Mastered, each state the accent
 *  fill mixed into the surface (new: the surface itself, with an outline), the hanzi in text. */
export const MOSAIC_FILLS: { state: string; fill: Token; alpha: number; text: Token }[] = [
  { state: 'new', fill: 'surface', alpha: 1, text: 'text-secondary' }, { state: 'learning', fill: 'accent-fill', alpha: 0.24, text: 'text' },
  { state: 'in review', fill: 'accent-fill', alpha: 0.48, text: 'text' }, { state: 'mastered', fill: 'accent-fill', alpha: 1, text: 'on-accent' },
]

/** In review, shaded by the way to mastered (index.css .mq.w-review): from a 34 % tint to the 48 % of MOSAIC_FILLS. */
export const REVIEW_SHADE = [0.34, 0.48] as const
/** Neighbours on the ramp: at least this far apart (ΔE00). One hue leaves less room than the earlier hues did: more
 *  accent and the hanzi lose their 4.5:1 (Sky after rain night at 49 %). */
const RAMP_STEP = 10

describe('the Characters mosaic', () => {
  it('in review shaded by the way to mastered: the hanzi keeps 4.5:1 on every shade, every shade between learning and mastered', () => {
    const out: string[] = []
    for (const t of THEMES)
      for (const v of ['light', 'dark'] as const) {
        const p = t[v]
        const fill = (a: number) => over(p['accent-fill'], p.surface, a)
        const learning = deltaE00(p.surface, fill(MOSAIC_FILLS[1].alpha))
        let last = learning
        for (let a = REVIEW_SHADE[0]; a <= REVIEW_SHADE[1] + 1e-9; a += 0.02) {
          const r = contrast(p.text, fill(a))
          if (r < 4.5) out.push(`${t.id} ${v}: hanzi on in review at ${Math.round(a * 100)} % = ${r.toFixed(2)}`)
          // further from the surface at every step: a ramp, never back towards learning
          const d = deltaE00(p.surface, fill(a))
          if (d <= last) out.push(`${t.id} ${v}: in review at ${Math.round(a * 100)} % is not past the shade before it`)
          last = d
        }
        const span = deltaE00(fill(REVIEW_SHADE[0]), fill(REVIEW_SHADE[1]))
        if (span < 5) out.push(`${t.id} ${v}: the shades of in review = ${span.toFixed(1)} apart`)
        const step = deltaE00(fill(MOSAIC_FILLS[1].alpha), fill(REVIEW_SHADE[0]))
        if (step < 4) out.push(`${t.id} ${v}: learning and the first shade of in review = ${step.toFixed(1)} apart`)
      }
    expect(out).toEqual([])
  })

  it(`neighbouring states on the ramp are at least ΔE00 ${RAMP_STEP} apart, the others further, in every theme x variant`, () => {
    const out: string[] = []
    for (const t of THEMES)
      for (const v of ['light', 'dark'] as const) {
        const fills = MOSAIC_FILLS.map((m) => ({ state: m.state, hex: over(t[v][m.fill], t[v].surface, m.alpha) }))
        fills.forEach((a, i) => fills.slice(i + 1).forEach((b, j) => {
          const d = deltaE00(a.hex, b.hex)
          const min = j === 0 ? RAMP_STEP : 15
          if (d < min) out.push(`${t.id} ${v}: ${a.state} and ${b.state} = ${d.toFixed(1)}`)
        }))
      }
    expect(out).toEqual([])
  })

  it('the cells, the magnified one, the legend and the Progress bar take the same colours from index.css', () => {
    const css = readFileSync(join(__dirname, '../index.css'), 'utf8')
    for (const sel of ['.mq', '.mq-mag-tile', '.wall-swatch', '.state-bar > ']) {
      const rule = (st: string) => css.split(/\r?\n/).find((l) => l.startsWith(`${sel}.w-${st} {`)) ?? ''
      expect(rule('learning')).toContain('color-mix(in srgb, var(--accent-fill) 24%, var(--surface))')
      // the cells shade in review by the way to mastered: 34 % to 48 % (48 % without --p, as the legend has it)
      expect(rule('review')).toContain(sel.startsWith('.mq') ? 'color-mix(in srgb, var(--accent-fill) calc(34% + 14% * var(--p, 1)), var(--surface))'
        : 'color-mix(in srgb, var(--accent-fill) 48%, var(--surface))')
      expect(rule('mastered')).toContain('var(--accent-fill)')
      if (sel.startsWith('.mq')) expect(rule('mastered')).toContain('color: var(--on-accent)') // the pair measured below
    }
  })

  it('the hanzi keeps 4.5:1 on every state colour, the full accent of mastered included, in every theme x variant', () => {
    const out: string[] = []
    for (const t of THEMES)
      for (const v of ['light', 'dark'] as const) {
        const p = t[v]
        for (const m of MOSAIC_FILLS) {
          const r = contrast(p[m.text], over(p[m.fill], p.surface, m.alpha))
          if (r < 4.5) out.push(`${t.id} ${v}: hanzi on ${m.state} = ${r.toFixed(2)}`)
        }
        // the level in progress: its number in the accent colour on the surface-2 band
        // the Audio card's "Chosen" box: the accent on an 8 % accent tint of the surface
        // (the text: the accent mixed 80 % with the text colour)
        const chosen = contrast(over(p.accent, p.text, 0.8), over(p.accent, p.surface, 0.08))
        if (chosen < 4.5) out.push(`${t.id} ${v}: Chosen = ${chosen.toFixed(2)}`)
        // (index.css .mosaic-level.is-now .mosaic-num: the accent mixed 80 % with the text colour)
        const num = over(p.accent, p.text, 0.8)
        if (contrast(num, p['surface-2']) < 4.5) out.push(`${t.id} ${v}: level number on surface-2 = ${contrast(num, p['surface-2']).toFixed(2)}`)
      }
    expect(out).toEqual([])
  })
})
