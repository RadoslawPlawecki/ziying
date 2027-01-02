/* The correct character beside a free drawing (DrawingArea.tsx, which loads its stroke data): its strokes in the text colour, with
   each stroke's number on a small disc where the stroke starts (StrokeNumbers.tsx), a red one where it was not drawn. Space or a
   click writes the strokes one after another; nothing moves until then. A character without stroke data is shown in the hanzi font. */
import { useId, useImperativeHandle, useState, type Ref } from 'react'
import { sayMissing } from '../strokeCheck'
import { PadGrid } from './DrawPad'
import StrokeNumbers from './StrokeNumbers'
import TipButton from './TipButton'

export interface StrokeData {
  strokes: string[]
  medians: number[][][]
}
export interface StrokesHandle {
  restart: () => void
}

/** How long one stroke takes when the character is written. */
export const STROKE_MS = 500

/** Character units to pixels as Hanzi Writer places them: padding 10, the square from y -124 (bottom) to 900 (top). */
export function strokeFrame(size: number, pad = 10) {
  const scale = (size - 2 * pad) / 1024
  return {
    scale,
    at: ([x, y]: number[]) => [x * scale + pad, pad + (900 - y) * scale] as const,
    transform: `translate(${pad} ${pad + 900 * scale}) scale(${scale} ${-scale})`,
  }
}

export default function CorrectStrokes({
  size,
  glyph,
  data,
  missing,
  ref,
}: {
  size: number
  glyph: string
  /** null: there is none; undefined: on its way */
  data: StrokeData | null | undefined
  /** the strokes that were not drawn, from 0 */
  missing: number[]
  ref?: Ref<StrokesHandle>
}) {
  const [play, setPlay] = useState(0) // how many times it was asked for: 0 shows the finished character
  const clip = useId()
  const restart = () => setPlay((n) => n + 1)
  useImperativeHandle(ref, () => ({ restart }))
  const f = strokeFrame(size)
  const label = 'The correct character'
  return (
    <figure className="correct-strokes" style={{ width: size }}>
      <figcaption>Correct</figcaption>
      <div className="correct-box" style={{ width: size, height: size }}>
        <PadGrid />
        {data === null && (
          <span className="correct-glyph" lang="zh-CN" style={{ fontSize: Math.round(size * 0.8) }}>
            {glyph}
          </span>
        )}
        {data && (
          <TipButton
            className="correct-replay"
            aria-label="Replay the strokes"
            tip="Replay the strokes (Space)"
            aria-description={sayMissing(missing)}
            onClick={restart}
          >
            <svg key={play} width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} data-play={play}>
              <g transform={f.transform}>
                {data.strokes.map((d, i) =>
                  play === 0 ? (
                    <path key={i} d={d} />
                  ) : (
                    <g key={i}>
                      <clipPath id={`${clip}-${i}`}>
                        <path d={d} />
                      </clipPath>
                      <path className="is-ahead" d={d} />
                      <polyline
                        points={(data.medians[i] ?? []).map((p) => p.join(',')).join(' ')}
                        clipPath={`url(#${clip}-${i})`}
                        pathLength={1}
                        strokeDasharray={1}
                        strokeDashoffset={1}
                      >
                        <animate attributeName="stroke-dashoffset" from="1" to="0" begin={`${i * STROKE_MS}ms`} dur={`${STROKE_MS}ms`} fill="freeze" />
                      </polyline>
                      {/* the whole stroke once it is written: the wide line may leave a corner out */}
                      <path d={d} visibility="hidden">
                        <set attributeName="visibility" to="visible" begin={`${(i + 1) * STROKE_MS}ms`} fill="freeze" />
                      </path>
                    </g>
                  ),
                )}
              </g>
              <StrokeNumbers starts={data.medians.map((m) => f.at(m[0]))} size={size} red={missing} />
            </svg>
          </TipButton>
        )}
      </div>
    </figure>
  )
}
