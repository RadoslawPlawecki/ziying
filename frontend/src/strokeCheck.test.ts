// Which strokes of a free drawing get a red number (strokeCheck.ts): only when it is sure, a good stroke never.
import { describe, expect, it } from 'vitest'
import { checkStrokes, sayMissing, sayWrong, type Point, type Stroke } from './strokeCheck'

/** 在, roughly, as the stroke data has it: y upwards, from -124 to 900. */
const DATA: number[][][] = [
  [
    [250, 590],
    [500, 615],
    [745, 660],
  ],
  [
    [470, 840],
    [420, 585],
    [280, 350],
    [50, 155],
  ],
  [
    [260, 430],
    [290, 200],
    [285, 0],
  ],
  [
    [425, 315],
    [600, 335],
    [765, 360],
  ],
  [
    [560, 515],
    [600, 330],
    [580, 140],
  ],
  [
    [370, 95],
    [600, 110],
    [885, 110],
  ],
]
const ZAI: Stroke[] = DATA.map((m) => m.map(([x, y]): Point => [x, 900 - y]))
/** As drawn on the canvas, in shares of its side: a little off everywhere, as a hand is. */
const MINE: Stroke[] = ZAI.map((s, i) => s.map(([x, y], k): Point => [(x + 18 * Math.sin(i * 3 + k)) / 1024, (y + 18 * Math.cos(i * 5 + k * 2)) / 1024]))
const check = (drawn: readonly Stroke[], character: readonly Stroke[] = ZAI) => checkStrokes(drawn, character, { drawn: 1, character: 1024 })
const pick = (...numbers: number[]) => numbers.map((n) => MINE[n - 1])
const backwards = (s: Stroke): Stroke => [...s].reverse()
const placed = (s: readonly Stroke[], by: number, dx: number, dy: number) => s.map((p) => p.map(([x, y]): Point => [x * by + dx, y * by + dy]))
const NOTHING = { wrong: [], missing: [] }

describe('checkStrokes', () => {
  it('marks nothing when every stroke is right', () => {
    expect(check(MINE)).toEqual(NOTHING)
  })
  it('two strokes swapped: both', () => {
    expect(check(pick(1, 2, 3, 5, 4, 6))).toEqual({ wrong: [3, 4], missing: [] })
  })
  it('a long stroke from the wrong end: that one', () => {
    expect(check([MINE[0], backwards(MINE[1]), ...MINE.slice(2)])).toEqual({ wrong: [1], missing: [] })
    expect(check([...MINE.slice(0, 5), backwards(MINE[5])])).toEqual({ wrong: [5], missing: [] })
  })
  it.each([1, 2, 3, 4, 5, 6])('stroke %i left out: missing in the character, nothing wrong in the drawing', (n) => {
    expect(check(MINE.filter((_, i) => i !== n - 1))).toEqual({ wrong: [], missing: [n - 1] })
  })
  it('one too many: that one, wherever it comes', () => {
    const extra: Stroke = [
      [0.9, 0.05],
      [0.9, 0.3],
    ]
    expect(check([...MINE, extra])).toEqual({ wrong: [6], missing: [] })
    expect(check([...MINE.slice(0, 2), extra, ...MINE.slice(2)])).toEqual({ wrong: [2], missing: [] })
  })
  it('only the first half drawn: nothing wrong, the rest missing', () => {
    expect(check(pick(1, 2, 3))).toEqual({ wrong: [], missing: [3, 4, 5] })
  })
  it('two strokes joined into one: none of the drawn ones is wrong', () => {
    // one is missing: two were written as one
    for (const n of [0, 1, 2, 3, 4]) {
      const r = check([...MINE.slice(0, n), [...MINE[n], ...MINE[n + 1]], ...MINE.slice(n + 2)])
      expect([r.wrong, r.missing.length, n <= r.missing[0] && r.missing[0] <= n + 1]).toEqual([[], 1, true])
    }
  })
  it('small, large or off the middle: nothing', () => {
    expect(check(placed(MINE, 0.35, 0.02, 0.6))).toEqual(NOTHING)
    expect(check(placed(MINE, 0.5, 0.48, 0.03))).toEqual(NOTHING)
    expect(check(placed(MINE, 1.15, -0.1, -0.05))).toEqual(NOTHING)
  })
  it('not recognised, nothing drawn, no stroke data: nothing', () => {
    const scribble: Stroke[] = [0, 1, 2, 3].map((n) => [
      [0.1 + n * 0.02, 0.1],
      [0.12 + n * 0.02, 0.12],
    ])
    expect(check(scribble).wrong).toEqual([])
    expect(check([])).toEqual(NOTHING)
    expect(check(MINE, [])).toEqual(NOTHING)
  })
  it('takes the unit of each side as it is', () => {
    const pixels = pick(1, 2, 3, 5, 4, 6).map((s) => s.map(([x, y]): Point => [x * 220, y * 220]))
    expect(checkStrokes(pixels, ZAI, { drawn: 220, character: 1024 })).toEqual({ wrong: [3, 4], missing: [] })
  })
})

describe('what screen readers get', () => {
  it('names the strokes by their numbers, and is empty without any', () => {
    expect([sayWrong([]), sayWrong([3]), sayWrong([3, 4])]).toEqual([
      undefined,
      'Stroke 4 is out of order or wrong',
      'Strokes 4 and 5 are out of order or wrong',
    ])
    expect([sayMissing([]), sayMissing([5]), sayMissing([0, 3, 5])]).toEqual([undefined, 'Stroke 6 was not drawn', 'Strokes 1, 4 and 6 were not drawn'])
  })
})
