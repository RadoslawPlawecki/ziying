// The readability rules, computed for every theme x variant from the registry (WCAG relative luminance).
// A failure names the theme, the variant, the pair and the ratio.
import { describe, expect, it } from 'vitest'
import { THEME_PATTERNS } from './patterns'
import { THEMES, type Palette, type Token } from './themes'
import { readCss } from '../testSources'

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
  ['text', 'bg', 7],
  ['text', 'surface', 7],
  ['text', 'surface-raised', 7],
  ['text-secondary', 'bg', 4.5],
  ['text-secondary', 'surface', 4.5],
  ['accent', 'bg', 4.5],
  ['accent', 'surface', 4.5], // links and the card-type label
  ['on-accent', 'accent', 4.5],
  ['cat-guest', 'surface', 4.5],
  ['cat-place', 'surface', 4.5],
  ['cat-object', 'surface', 4.5],
  ['focus-ring', 'bg', 3],
  // since v0.6: muted text everywhere it sits, the strongest ink, the button fill and its hover
  ['text', 'surface-2', 7],
  ['text-secondary', 'surface-2', 4.5],
  ['ink-strong', 'bg', 7],
  ['ink-strong', 'surface', 7],
  ['on-accent', 'accent-fill', 4.5],
  ['on-accent', 'accent-hover', 4.5],
  ['rate-text', 'rate-1', 4.5],
  ['rate-text', 'rate-2', 4.5],
  ['rate-text', 'rate-3', 4.5],
  ['rate-text', 'rate-4', 4.5],
]
/** Where the app also puts these colours (inputs, buttons, the sidebar, selected text, status messages). */
const EXTRA: Rule[] = [
  ['text', 'input-bg', 7],
  ['text', 'accent-soft', 7],
  ['text', 'selection', 4.5],
  ['text-secondary', 'surface-raised', 4.5],
  ['text-muted', 'surface', 4.5],
  ['text-muted', 'input-bg', 4.5],
  ['danger', 'input-bg', 4.5],
  ['success', 'input-bg', 4.5], // Guided's words and frame by day (--wrong-ink, --right-ink)
  ...(['success', 'warning', 'danger'] as Token[]).flatMap((t): Rule[] => [
    [t, 'bg', 4.5],
    [t, 'surface', 4.5],
    [t, 'surface-raised', 4.5],
  ]),
]

/** CIEDE2000 colour difference of two #rrggbb colours. */
export function deltaE00(x: string, y: string) {
  const lab = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
    const X = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047),
      Y = f(r * 0.2126 + g * 0.7152 + b * 0.0722)
    const Z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883)
    return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)]
  }
  const rad = Math.PI / 180
  const [L1, a1, b1] = lab(x),
    [L2, a2, b2] = lab(y)
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)))
  const a1p = (1 + G) * a1,
    a2p = (1 + G) * a2
  const C1 = Math.hypot(a1p, b1),
    C2 = Math.hypot(a2p, b2)
  const h1 = (Math.atan2(b1, a1p) / rad + 360) % 360,
    h2 = (Math.atan2(b2, a2p) / rad + 360) % 360
  let dh = h2 - h1
  if (C1 * C2 === 0) dh = 0
  else if (dh > 180) dh -= 360
  else if (dh < -180) dh += 360
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad)
  const Lb = (L1 + L2) / 2,
    Cbp = (C1 + C2) / 2
  let hb = h1 + h2
  if (C1 * C2 !== 0) hb = Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad)
  const dTh = 30 * Math.exp(-(((hb - 275) / 25) ** 2))
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7))
  const Sl = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2),
    Sc = 1 + 0.045 * Cbp,
    Sh = 1 + 0.015 * Cbp * T
  const Rt = -Math.sin(2 * dTh * rad) * Rc
  return Math.sqrt(((L2 - L1) / Sl) ** 2 + ((C2 - C1) / Sc) ** 2 + (dH / Sh) ** 2 + Rt * ((C2 - C1) / Sc) * (dH / Sh))
}

/** `fg` laid over `bg` at `alpha`, as the browser paints the pattern's lines. */
export function over(fg: string, bg: string, alpha: number) {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const [f, b] = [rgb(fg), rgb(bg)]
  return (
    '#' +
    f
      .map((x, i) =>
        Math.round(x * alpha + b[i] * (1 - alpha))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

/** The text inside a PatternSurface (sidebar, bands, empty states): its own text, secondary and muted
 *  lines, links (text colour) and the logo (accent; large text and a logotype, so 3:1), on the surface or bg
 *  colour it sits on. */
const ON_PATTERN: Rule[] = [
  ['text', 'bg', 7],
  ['text', 'surface', 7],
  ['text-secondary', 'bg', 4.5],
  ['text-secondary', 'surface', 4.5],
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

  it('a red disc (a wrong or missing stroke) is clearly another one than a normal disc, and the number reads on both', () => {
    const css = readCss()
    const out: string[] = []
    for (const variant of ['light', 'dark'] as const) {
      const block = css.slice(css.indexOf(`[data-mode='${variant}'] {`)).split('}')[0]
      const [ink, on] = ['wrong-ink', 'on-wrong'].map((t) => new RegExp(`--${t}: var\\(--([\\w-]+)\\)`).exec(block)![1] as Token)
      for (const t of THEMES) {
        const p = t[variant]
        const apart = deltaE00(p.disc, p[ink]) // an outlined disc has the card's fill
        if (apart < 30) out.push(`${t.id} ${variant}: disc ${p.disc} vs ${ink} ${p[ink]} = ${apart.toFixed(1)}`)
        for (const [number, fill] of [
          [on, ink],
          ['disc-text', 'disc'],
        ] as [Token, Token][]) {
          const r = contrast(p[number], p[fill])
          if (r < 4.5) out.push(`${t.id} ${variant}: ${number} on ${fill} = ${r.toFixed(2)}:1`)
        }
      }
    }
    expect(out).toEqual([])
  })

  it('Xuan: vermilion, ochre, moss and malachite are the rating colours', () => {
    const xuan = THEMES.find((t) => t.id === 'xuan')!
    expect([1, 2, 3, 4].map((r) => xuan.light[`rate-${r}` as Token])).toEqual(['#B0301A', '#94600F', '#66691f', '#2f6b4a'])
    expect([1, 2, 3, 4].map((r) => xuan.dark[`rate-${r}` as Token])).toEqual(['#E8603D', '#D9A245', '#bcbd6a', '#7DB58C'])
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
    for (const t of THEMES)
      for (const v of ['light', 'dark'] as const) {
        const p = t[v]
        const hover = over(p.text, p.surface, 0.06)
        const active = over(p.text, p.surface, 0.1)
        const checks: [string, string, string, number][] = [
          ['text on hover', p.text, hover, 7],
          ['text-secondary on hover', p['text-secondary'], hover, 4.5],
          ['ink-strong on active', p['ink-strong'], active, 7],
          ['accent icon on active', p.accent, active, 3],
        ]
        for (const [what, fg, bg, min] of checks) if (contrast(fg, bg) < min) out.push(`${t.id} ${v}: ${what} ${contrast(fg, bg).toFixed(2)}:1`)
      }
    expect(out).toEqual([])
  })

  it('the border is visible against the background', () => {
    const bad = THEMES.flatMap((t) => (['light', 'dark'] as const).filter((v) => contrast(t[v].border, t[v].bg) < 1.1).map((v) => `${t.id} ${v}`))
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

/** The learning states (themes.ts STATE tokens): an ordered ramp for the status dots, Progress, the HSK bars and
 *  their legends. Neighbours at least NEXT_GAP apart, the other pairs, the accent and the category colours
 *  STATE_GAP; In review and Mastered mainly by lightness; New an outline. */
export const STATES = ['new', 'learning', 'in-review', 'mastered'] as const
const NEXT_GAP = 17,
  STATE_GAP = 15
/** CIE L* of a colour. */
const lightness = (hex: string) => {
  const y = luminance(hex)
  return 116 * (y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116) - 16
}

describe('the learning states', () => {
  const each = (f: (p: Palette, where: string) => string[]) => THEMES.flatMap((t) => (['light', 'dark'] as const).flatMap((v) => f(t[v], `${t.id} ${v}`)))

  it(`neighbouring states are at least ΔE00 ${NEXT_GAP} apart, the others ${STATE_GAP}, in every theme x variant`, () => {
    expect(
      each((p, w) =>
        STATES.flatMap((a, i) =>
          STATES.slice(i + 1).flatMap((b, k) => {
            const d = deltaE00(p[`state-${a}`], p[`state-${b}`])
            return d < (k === 0 ? NEXT_GAP : STATE_GAP) ? [`${w}: ${a} and ${b} = ${d.toFixed(1)}`] : []
          }),
        ),
      ),
    ).toEqual([])
  })

  it(`every state is at least ΔE00 ${STATE_GAP} from the accent and from each category colour`, () => {
    expect(
      each((p, w) =>
        STATES.flatMap((s) =>
          (['accent', 'cat-guest', 'cat-place', 'cat-object'] as Token[]).flatMap((o) => {
            const d = deltaE00(p[`state-${s}`], p[o])
            return d < STATE_GAP ? [`${w}: ${s} and ${o} = ${d.toFixed(1)}`] : []
          }),
        ),
      ),
    ).toEqual([])
  })

  it('a ramp: In review and Mastered at least 15 L* apart; New an outline of 3:1 on the surface', () => {
    expect(
      each((p, w) => {
        const out: string[] = []
        const dl = Math.abs(lightness(p['state-in-review']) - lightness(p['state-mastered']))
        if (dl < 15) out.push(`${w}: in review and mastered = ${dl.toFixed(1)} L*`)
        const c = contrast(p['state-new'], p.surface)
        if (c < 3) out.push(`${w}: the New outline on the surface = ${c.toFixed(2)}`)
        return out
      }),
    ).toEqual([])
  })

  it('the legend and the bars take their colours from the state tokens', () => {
    const css = readCss()
    const rule = (sel: string, st: string) => css.split(/\r?\n/).find((l) => l.startsWith(`${sel}.w-${st} {`)) ?? ''
    for (const [st, token] of [
      ['learning', 'learning'],
      ['review', 'in-review'],
      ['mastered', 'mastered'],
    ]) {
      for (const sel of ['.state-swatch', '.state-bar > ']) {
        expect(rule(sel, st), `${sel}.w-${st}`).toContain(`var(--state-${token})`)
        expect(rule(sel, st), `${sel}.w-${st}`).not.toContain('accent')
      }
    }
  })
})

describe('the highlights of a scene', () => {
  it('a 25 % tint of the category, and the text on it 4.5:1 wherever a scene stands, in every theme x variant', () => {
    expect(readCss()).toMatch(
      /\.scene-mark \{ padding: 0 var\(--space-1\); border-radius: var\(--r-control\); color: inherit; background: color-mix\(in srgb, var\(--hl\) 25%, transparent\); -webkit-box-decoration-break: clone; box-decoration-break: clone; \}/,
    )
    const out: string[] = []
    for (const t of THEMES)
      for (const v of ['light', 'dark'] as const)
        for (const cat of ['cat-guest', 'cat-place', 'cat-object'] as Token[])
          for (const on of ['bg', 'surface', 'surface-raised', 'surface-2', 'input-bg'] as Token[]) {
            const c = contrast(t[v].text, over(t[v][cat], t[v][on], 0.25))
            if (c < 4.5) out.push(`${t.id} ${v}: text on ${cat} over ${on} = ${c.toFixed(2)}`)
          }
    expect(out).toEqual([])
  })
})

describe('the keyword in a scene', () => {
  it('a soft grey from the theme: the same shape in weight 600, seen on every surface, never stronger than the three other highlights, the text on it 4.5:1', () => {
    expect(readCss()).toMatch(/\.scene-mark\.is-keyword \{ background: var\(--scene-keyword\); font-weight: 600; \}/)
    const out: string[] = []
    for (const t of THEMES)
      for (const v of ['light', 'dark'] as const)
        for (const on of ['bg', 'surface', 'surface-raised', 'surface-2', 'input-bg'] as Token[]) {
          const p = t[v],
            [, r, g, b, a] = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(p['scene-keyword'])!
          const hex = `#${[r, g, b].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`
          const grey = over(hex, p[on], Number(a)),
            where = `${t.id} ${v} on ${on}`
          const step = (c: string) => Math.abs(lightness(c) - lightness(p[on]))
          const cats = (['cat-guest', 'cat-place', 'cat-object'] as Token[]).map((c) => over(p[c], p[on], 0.25))
          if (contrast(p.text, grey) < 4.5) out.push(`${where}: text = ${contrast(p.text, grey).toFixed(2)}`)
          if (step(grey) < 6) out.push(`${where}: only ${step(grey).toFixed(1)} L* from it`)
          if (step(grey) > Math.min(...cats.map(step))) out.push(`${where}: stronger than another highlight`)
          for (const c of cats) if (deltaE00(grey, c) < 5) out.push(`${where}: too like ${c} (${deltaE00(grey, c).toFixed(1)})`)
        }
    expect(out).toEqual([])
  })
})

describe('the chosen option', () => {
  it('an even 1 px accent line; no stripe on one edge of a card, chip or highlight', () => {
    const css = readCss()
    expect(css).toMatch(/\.is-chosen \{ box-shadow: inset 0 0 0 1px var\(--accent\); \}/)
    const edges = [
      ...css.matchAll(
        /([^{}\n]*)\{[^{}]*(?:border-(?:left|top|bottom)(?:-color)?: [^;]*var\(--(?:accent|cat-|hl)|inset (?:0 -?\dpx|-?\dpx 0) 0 var\(--(?:accent|cat-|hl))/g,
      ),
    ].map((m) => m[1].trim())
    // the current tab of a tab strip keeps its line: it is neither a card nor a chip
    expect(edges.filter((s) => !/tab/.test(s))).toEqual([])
  })
})
