/* Background patterns: one quiet, tone-on-tone motif per theme, drawn only by <PatternSurface> (see
   components/PatternSurface.tsx for where it may and may never appear).

   Each motif is a small SVG tile drawn from scratch here: plain geometry, thin lines, nothing traced. The tile
   is used as a CSS mask over a layer filled with the theme's accent, so the same tile takes every theme's
   colour; its strokes use currentColor (black, inside an image), and only their coverage matters. Shapes that
   cross the tile's edge are drawn again one tile over, so the tiles join without seams.

   How strong it is: --pattern-opacity, per theme x variant below (light 0.04-0.08, dark 0.05-0.10), times
   the setting (On 1, Subtle 0.5, Off: not drawn). contrast.test.ts checks every text colour used inside a
   PatternSurface against the background with the pattern at its strongest. */

export type Motif = 'crackle' | 'meander' | 'clouds' | 'vines' | 'grid' | 'grain' | 'speckle'

export interface Tile {
  /** The tile's width and height in CSS pixels (its viewBox is the same size, so 1 unit = 1 px). */
  size: number
  /** Line width in px. */
  stroke: number
  /** Path data, in tile coordinates; may run past the edges (see wrap). */
  paths: string[]
  /** Dashed paths (the 米字格's guide lines). */
  dashed?: string[]
  /** Draw every path again shifted one tile in each direction, for shapes that cross the edge. */
  wrap?: boolean
  /** Instead of paths: the inside of the SVG as is (the paper grain, a fixed feTurbulence noise). */
  raw?: string
}

/** Paper grain: fixed-seed noise whose alpha is the mask (static, drawn once; stitchTiles joins the tiles).
 *  `cut` keeps only the strongest spots: the sparse speckles of the dark variant. */
function noise(seed: number, frequency: number, cut?: number) {
  // only the alpha row matters (the mask): a soft spread of the noise, or a hard cut that leaves sparse spots
  const alpha = cut === undefined ? '0 0 0 1.6 -0.45' : `0 0 0 12 ${(-12 * cut).toFixed(2)}`
  return (
    `<filter id='n' x='0' y='0' width='100%' height='100%'>` +
    `<feTurbulence type='fractalNoise' baseFrequency='${frequency}' numOctaves='2' seed='${seed}' stitchTiles='stitch'/>` +
    `<feColorMatrix type='matrix' values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${alpha}'/></filter>` +
    `<rect width='100%' height='100%' filter='url(#n)'/>`
  )
}

export const TILES: Record<Motif, Tile> = {
  // 冰裂纹, the crackle of a glaze: an irregular net of straight cracks, cells of different sizes
  crackle: {
    size: 48,
    stroke: 1,
    wrap: true,
    paths: [
      'M-2 14 L12 10 L26 16 L38 9 L50 14',
      'M-2 38 L10 33 L22 40 L35 34 L50 38',
      'M12 10 L15 22 L10 33',
      'M26 16 L24 28 L22 40',
      'M24 28 L35 34',
      'M38 9 L44 22 L35 34',
      'M35 34 L40 46 L38 57',
      'M10 33 L6 45 L12 58',
      'M6 45 L-8 46',
    ],
  },
  // 回纹, the meander: square spirals rising from a running baseline
  meander: {
    size: 32,
    stroke: 1.25,
    paths: ['M0 29 H32', 'M29 29 V5 H5 V23 H23 V11 H11 V17 H17'],
  },
  // 祥云, cloud scrolls: a three-lobed cloud with curled ends and a trailing tail, two per tile (half-drop)
  clouds: {
    size: 48,
    stroke: 1.25,
    wrap: true,
    paths: [
      // a spiral head on the left, two lobes, and the base line running out into a tail
      'M10 22 A5 5 0 0 1 10 12 A4 4 0 0 1 14 16 A2.5 2.5 0 0 1 11.5 18.5',
      'M13 13 A6 6 0 0 1 24 12.5 A4.5 4.5 0 0 1 29 21',
      'M3 22 H33 Q37 22 38 19',
      'M34 46 A5 5 0 0 1 34 36 A4 4 0 0 1 38 40 A2.5 2.5 0 0 1 35.5 42.5',
      'M37 37 A6 6 0 0 1 48 36.5 A4.5 4.5 0 0 1 53 45',
      'M27 46 H57 Q61 46 62 43',
    ],
  },
  // 缠枝, scrolling vines: a wave-like stem with curling tendrils and outlined leaves
  vines: {
    size: 48,
    stroke: 1,
    wrap: true,
    paths: [
      'M0 24 C12 10 12 10 24 24 S36 38 48 24',
      'M12 14 C14 7 20 6 22 9 A2.5 2.5 0 1 1 18 11',
      'M36 34 C34 41 28 42 26 39 A2.5 2.5 0 1 1 30 37',
      'M5 18 Q4 10 12 6 Q13 14 5 18 Z',
      'M43 30 Q44 38 36 42 Q35 34 43 30 Z',
    ],
  },
  // 宣纸, the grain of rice paper: soft fibrous noise (Xuan, light)
  grain: { size: 160, stroke: 0, paths: [], raw: noise(7, 0.85) },
  // ink night: sparse pale speckles in the paper (Xuan, dark)
  speckle: { size: 160, stroke: 0, paths: [], raw: noise(11, 0.6, 0.62) },
  // 米字格, the writing grid: the square's edges, and its centre lines and diagonals dashed
  grid: {
    size: 48,
    stroke: 1,
    paths: ['M0 0.5 H48', 'M0.5 0 V48'],
    dashed: ['M24 0 V48', 'M0 24 H48', 'M0 0 L48 48', 'M48 0 L0 48'],
  },
}

export interface ThemePattern {
  motif: Motif
  /** Another motif for the dark variant (Xuan: grain by day, speckles at night). */
  darkMotif?: Motif
  /** The token the pattern is drawn in; the accent when not set (Xuan's grain is ink, not vermilion). */
  colour?: { light: 'text' | 'accent'; dark: 'text' | 'accent' }
  /** --pattern-opacity of the light and the dark variant, before the setting (Subtle halves it). */
  opacity: { light: number; dark: number }
}

/** Allowed --pattern-opacity per variant (checked by registry.test.ts). */
export const OPACITY_RANGE = { light: [0.04, 0.08], dark: [0.05, 0.1] } as const

/** The motif of each theme in themes.ts. Focus and Classic, the plain themes, get only a faint 米字格. */
export const THEME_PATTERNS: Record<string, ThemePattern> = {
  xuan: { motif: 'grain', darkMotif: 'speckle', colour: { light: 'text', dark: 'text' }, opacity: { light: 0.05, dark: 0.06 } },
  focus: { motif: 'grid', opacity: { light: 0.04, dark: 0.05 } },
  sky: { motif: 'crackle', opacity: { light: 0.07, dark: 0.08 } },
  ink: { motif: 'meander', opacity: { light: 0.06, dark: 0.07 } },
  dunhuang: { motif: 'clouds', opacity: { light: 0.07, dark: 0.08 } },
  porcelain: { motif: 'vines', opacity: { light: 0.07, dark: 0.08 } },
  classic: { motif: 'grid', opacity: { light: 0.04, dark: 0.05 } },
}

export function tileSvg(t: Tile): string {
  const shifts = t.wrap ? [-t.size, 0, t.size] : [0]
  const draw = (d: string, extra = '') =>
    shifts.flatMap((dx) => shifts.map((dy) => `<path d='${d}'${dx || dy ? ` transform='translate(${dx} ${dy})'` : ''}${extra}/>`)).join('')
  if (t.raw) return `<svg xmlns='http://www.w3.org/2000/svg' width='${t.size}' height='${t.size}' viewBox='0 0 ${t.size} ${t.size}'>${t.raw}</svg>`
  return (
    `<svg xmlns='http://www.w3.org/2000/svg' width='${t.size}' height='${t.size}' viewBox='0 0 ${t.size} ${t.size}'>` +
    `<g fill='none' stroke='currentColor' stroke-width='${t.stroke}' stroke-linecap='round' stroke-linejoin='round'>` +
    t.paths.map((d) => draw(d)).join('') +
    (t.dashed ?? []).map((d) => draw(d, ` stroke-dasharray='2 3'`)).join('') +
    `</g></svg>`
  )
}

export const tileUrl = (t: Tile) => `url("data:image/svg+xml,${encodeURIComponent(tileSvg(t)).replace(/'/g, '%27')}")`

/** The pattern variables of one theme x variant, for themeCss(). */
export function patternDeclarations(themeId: string, mode: 'light' | 'dark'): string {
  const p = THEME_PATTERNS[themeId]
  if (!p) return '--pattern-opacity: 0;'
  const t = TILES[mode === 'dark' && p.darkMotif ? p.darkMotif : p.motif]
  const colour = p.colour ? `--pattern-colour: var(--${p.colour[mode]});` : '--pattern-colour: var(--accent);'
  return `--pattern-opacity: ${p.opacity[mode]}; --pattern-size: ${t.size}px; --pattern-tile: ${tileUrl(t)}; ${colour}`
}
