/* Where each stroke starts, numbered in their order: on "Correct" (CorrectStrokes.tsx) and on "Yours" after a free drawing (DrawPad.tsx).
   The disc is as big in every square, and whole inside it. A red one is a wrong or a missing stroke (strokeCheck.ts). */
const R = 9
/** The disc's ring, inside R: a smaller disc lies on it, of the same colour where the theme fills the disc (--disc-ring, --disc). */
const RING = 1.5
/** The square's border on both sides, which is part of its side: the drawing starts inside the first one. */
const BORDERS = 2

/** `starts` in the pixels of a square of `size`; drawn inside an <svg> of that size. `red`: which of them, from 0. */
export default function StrokeNumbers({ starts, size, red }: { starts: (readonly [number, number])[]; size: number; red: number[] }) {
  const inside = (v: number) => Math.min(size - BORDERS - R, Math.max(R, v))
  return starts.map((p, i) => {
    const [x, y] = [inside(p[0]), inside(p[1])]
    return (
      <g key={i} className={`stroke-num${red.includes(i) ? ' is-wrong' : ''}`}>
        <circle cx={x} cy={y} r={R} />
        <circle cx={x} cy={y} r={R - RING} />
        <text x={x} y={y} textAnchor="middle" dominantBaseline="central">
          {i + 1}
        </text>
      </g>
    )
  })
}
