/* The correct character beside a free drawing (DrawingArea.tsx): its strokes from the card's stroke data
   (/api/cards/{id}/strokes, local; the URL does not name the character), in the text colour, with each stroke's number
   on a small disc where the stroke starts. Space or a click writes the strokes one after another; nothing moves until
   then. A character without stroke data is shown in the hanzi font. */
import { useEffect, useId, useImperativeHandle, useState, type Ref } from 'react'
import { api } from '../api'
import { PadGrid } from './DrawPad'
import TipButton from './TipButton'

interface StrokeData {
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
  cardId,
  size,
  glyph,
  strokes,
  ref,
}: {
  cardId: number
  size: number
  glyph: string
  strokes: boolean
  ref?: Ref<StrokesHandle>
}) {
  const [data, setData] = useState<StrokeData | null>(null)
  const [failed, setFailed] = useState(!strokes)
  const [play, setPlay] = useState(0) // how many times it was asked for: 0 shows the finished character
  const clip = useId()
  const restart = () => setPlay((n) => n + 1)
  useImperativeHandle(ref, () => ({ restart }))
  useEffect(() => {
    if (!strokes) return
    let live = true
    api
      .get<StrokeData>(`/api/cards/${cardId}/strokes`)
      .then((d) => {
        if (live) setData(d)
      })
      .catch(() => {
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [cardId, strokes])
  const f = strokeFrame(size)
  const label = 'The correct character'
  return (
    <figure className="correct-strokes" style={{ width: size }}>
      <figcaption>Correct</figcaption>
      <div className="correct-box" style={{ width: size, height: size }}>
        <PadGrid />
        {failed && (
          <span className="correct-glyph" lang="zh-CN" style={{ fontSize: Math.round(size * 0.8) }}>
            {glyph}
          </span>
        )}
        {data && (
          <TipButton className="correct-replay" aria-label="Replay the strokes" tip="Replay the strokes (Space)" onClick={restart}>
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
              {data.medians.map((m, i) => {
                const [x, y] = f.at(m[0])
                return (
                  <g key={i} className="stroke-num">
                    <circle cx={x} cy={y} r={9} />
                    <text x={x} y={y} textAnchor="middle" dominantBaseline="central">
                      {i + 1}
                    </text>
                  </g>
                )
              })}
            </svg>
          </TipButton>
        )}
      </div>
    </figure>
  )
}
