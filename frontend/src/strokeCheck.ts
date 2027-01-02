/* Which strokes of a free drawing are wrong and which are missing, for the red numbers on "Yours" and "Correct" (DrawingArea.tsx). Asked once,
   after Show answer, in the browser; nothing is rated, kept or sent. Pure: no DOM, no clock.
   The drawing is laid over the character, each drawn stroke is paired with the stroke it is most likely to be, and the pairs are looked
   through for their order and direction. When it is not sure, nothing is wrong: a missed mistake is better than a good stroke marked.
   Points are [x, y] with y downwards, in any unit (the two sides may use different ones); stroke data has y upwards, so each median
   becomes [x, 900 - y] first. Strokes count from 0. */
import { LOCALE } from './format'

export type Point = readonly [number, number]
export type Stroke = readonly Point[]
export interface StrokeCheck {
  /** drawn strokes out of order, drawn backwards or not part of the character */
  wrong: number[]
  /** strokes of the character that were not drawn */
  missing: number[]
}

const POINTS = 12 // every stroke is compared at this many evenly spaced points
const FAR = 0.24 // mean distance, as a part of the character's size, from which two strokes are not the same one
const KEEP_ORDER = 0.02 // how much a pair costs more per place it is away from its own place: doubt goes to the right order
const ROUNDS = 4 // how often the drawing is laid over the character again, with the pairs found so far
const NOTHING: StrokeCheck = { wrong: [], missing: [] }

type P = [number, number]
type Fit = { s: number; x: number; y: number }
const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

function evenly(stroke: Stroke): P[] {
  const at = [0]
  for (let i = 1; i < stroke.length; i++) at.push(at[i - 1] + gap(stroke[i - 1], stroke[i]))
  const total = at[at.length - 1]
  let k = 1
  return Array.from({ length: POINTS }, (_, n): P => {
    if (!total) return [stroke[0][0], stroke[0][1]]
    const d = (total * n) / (POINTS - 1)
    while (k < stroke.length - 1 && at[k] < d) k++
    const t = at[k] > at[k - 1] ? Math.min(1, (d - at[k - 1]) / (at[k] - at[k - 1])) : 0
    const [a, b] = [stroke[k - 1], stroke[k]]
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  })
}

/** The middle and the larger side of everything in `strokes`. */
function frame(strokes: P[][]) {
  const all = strokes.flat()
  const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])]
  const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  return { x: (l + r) / 2, y: (t + b) / 2, size: Math.max(r - l, b - t) || 1 }
}
const move = (strokes: P[][], f: Fit) => strokes.map((s) => s.map(([x, y]): P => [x * f.s + f.x, y * f.s + f.y]))

/** The cheapest way to give every row a column of its own (Hungarian method); rows <= columns. */
function assign(cost: number[][]): number[] {
  const n = cost.length
  const m = cost[0].length
  const u = new Array<number>(n + 1).fill(0)
  const v = new Array<number>(m + 1).fill(0)
  const row = new Array<number>(m + 1).fill(0)
  const way = new Array<number>(m + 1).fill(0)
  for (let i = 1; i <= n; i++) {
    row[0] = i
    let j0 = 0
    const min = new Array<number>(m + 1).fill(Infinity)
    const used = new Array<boolean>(m + 1).fill(false)
    do {
      used[j0] = true
      let d = Infinity
      let j1 = 0
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue
        const c = cost[row[j0] - 1][j - 1] - u[row[j0]] - v[j]
        if (c < min[j]) [min[j], way[j]] = [c, j0]
        if (min[j] < d) [d, j1] = [min[j], j]
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[row[j]] += d
          v[j] -= d
        } else min[j] -= d
      }
      j0 = j1
    } while (row[j0] !== 0)
    do {
      row[j0] = row[way[j0]]
      j0 = way[j0]
    } while (j0)
  }
  const out = new Array<number>(n)
  for (let j = 1; j <= m; j++) if (row[j]) out[row[j] - 1] = j - 1
  return out
}

/** The mean distance of two strokes, point by point. */
const apart = (a: P[], b: P[]) => a.reduce((sum, p, k) => sum + gap(p, b[k]), 0) / POINTS

interface Pair {
  mine: number
  theirs: number
  far: number
  back: boolean
}
/** Pairs of a drawn stroke and the character's stroke it is, at most one each; the others have no partner. */
function pairs(drawn: P[][], right: P[][]): Pair[] {
  const all = drawn.map((a, i) =>
    right.map((b, j): Pair => {
      const on = apart(a, b)
      const back = apart(a, [...b].reverse())
      return { mine: i, theirs: j, far: Math.min(on, back), back: back < on * 0.6 && on - back > 0.08 }
    }),
  )
  // extra columns that cost FAR: a stroke without a good partner takes one of them
  const cost = all.map((r) => [...r.map((p) => p.far + KEEP_ORDER * Math.min(3, Math.abs(p.mine - p.theirs))), ...drawn.map(() => FAR)])
  return assign(cost).flatMap((j, i) => (j < right.length && all[i][j].far < FAR ? [all[i][j]] : []))
}

/** The size and place that lay the paired strokes best over the character's. */
function fitted(drawn: P[][], right: P[][], found: Pair[]): Fit {
  const a = found.flatMap((p) => drawn[p.mine])
  const b = found.flatMap((p) => (p.back ? [...right[p.theirs]].reverse() : right[p.theirs]))
  const mean = (ps: P[], k: 0 | 1) => ps.reduce((sum, p) => sum + p[k], 0) / ps.length
  const [ax, ay, bx, by] = [mean(a, 0), mean(a, 1), mean(b, 0), mean(b, 1)]
  let over = 0
  let under = 0
  a.forEach((p, k) => {
    over += (p[0] - ax) * (b[k][0] - bx) + (p[1] - ay) * (b[k][1] - by)
    under += (p[0] - ax) ** 2 + (p[1] - ay) ** 2
  })
  const s = Math.min(2.2, Math.max(0.6, under ? over / under : 1))
  return { s, x: bx - ax * s, y: by - ay * s }
}

/** The pairs (in the order drawn) that are out of order: those that are not in every longest run of rising numbers. */
function outOfOrder(found: Pair[]): Pair[] {
  const n = found.length
  const up = new Array<number>(n).fill(1)
  const down = new Array<number>(n).fill(1)
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (found[j].theirs < found[i].theirs) up[i] = Math.max(up[i], up[j] + 1)
  for (let i = n - 1; i >= 0; i--) for (let j = i + 1; j < n; j++) if (found[j].theirs > found[i].theirs) down[i] = Math.max(down[i], down[j] + 1)
  const most = Math.max(0, ...up.map((x, i) => x + down[i] - 1))
  const inRun = (i: number) => up[i] + down[i] - 1 === most
  return found.filter((_, i) => !inRun(i) || found.some((_, j) => j !== i && inRun(j) && up[j] === up[i]))
}

/** `square`: the side of the square of each, for a drawing that is only a part of the character. */
export function checkStrokes(drawn: readonly Stroke[], character: readonly Stroke[], square: { drawn: number; character: number }): StrokeCheck {
  if (!drawn.length || !character.length) return NOTHING
  const a = drawn.map(evenly)
  const c = character.map(evenly)
  const to = frame(c)
  const unit: Fit = { s: 1 / to.size, x: -to.x / to.size, y: -to.y / to.size }
  const right = move(c, unit)
  const from = frame(a)
  const k = square.character / square.drawn / to.size
  // laid over the character by its edges, and where it is in the square: the better one counts
  const starts: Fit[] = [
    { s: 1 / from.size, x: -from.x / from.size, y: -from.y / from.size },
    { s: k, x: -to.x / to.size, y: -to.y / to.size },
  ]
  let best: { found: Pair[]; cost: number; mine: P[][] } | null = null
  for (const start of starts) {
    let mine = move(a, start)
    for (let round = 0; round < ROUNDS; round++) {
      const found = pairs(mine, right)
      const cost = found.reduce((sum, p) => sum + p.far, 0) + (a.length - found.length) * FAR + Math.max(0, Math.min(a.length, c.length) - found.length) * FAR
      if (!best || cost < best.cost - 1e-9) best = { found, cost, mine }
      if (found.length < 2) break
      mine = move(mine, fitted(mine, right, found))
    }
  }
  const found = best!.found
  if (found.length * 2 <= a.length && a.length > 1) return NOTHING // not recognised
  if (!found.length) return NOTHING
  const there = new Set(found.map((p) => p.theirs))
  const wrong = new Set([...outOfOrder(found), ...found.filter((p) => p.back)].map((p) => p.mine))
  const known = new Set(found.map((p) => p.mine))
  const both = move(
    character.slice(1).map((next, j) => evenly([...character[j], ...next])),
    unit,
  )
  a.forEach((_, i) => {
    if (known.has(i)) return
    // two strokes written as one: not wrong, it counts as the first of them
    const first = both.findIndex((b, j) => !there.has(j) && !there.has(j + 1) && apart(best!.mine[i], b) < FAR)
    if (first < 0) wrong.add(i)
    else there.add(first)
  })
  return { wrong: [...wrong].sort((x, y) => x - y), missing: c.flatMap((_, j) => (there.has(j) ? [] : [j])) }
}

const said = (found: number[], one: string, more: string) =>
  found.length
    ? `${found.length === 1 ? 'Stroke' : 'Strokes'} ${new Intl.ListFormat(LOCALE).format(found.map((n) => `${n + 1}`))} ${found.length === 1 ? one : more}`
    : undefined
/** What screen readers get with "Yours"; nothing on the screen says it. */
export const sayWrong = (wrong: number[]) => said(wrong, 'is out of order or wrong', 'are out of order or wrong')
/** The same with "Correct". */
export const sayMissing = (missing: number[]) => said(missing, 'was not drawn', 'were not drawn')
