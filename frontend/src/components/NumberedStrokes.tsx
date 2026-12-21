/* The correct character beside a free drawing (the free_drawing setting, Review.tsx): its strokes from the card's
   stroke data (/api/cards/{id}/strokes, local; the URL does not name the character), in the text colour, with each
   stroke's number on a small disc where the stroke starts. Drawn once, without animation; the user compares and rates. */
import { useEffect, useState } from 'react'
import { api } from '../api'

interface StrokeData { strokes: string[]; medians: number[][][] }

/** Character units to pixels as Hanzi Writer places them: padding 10, the square from y -124 (bottom) to 900 (top). */
export function strokeFrame(size: number, pad = 10) {
  const scale = (size - 2 * pad) / 1024
  return { scale, at: ([x, y]: number[]) => [x * scale + pad, pad + (900 - y) * scale] as const, transform: `translate(${pad} ${pad + 900 * scale}) scale(${scale} ${-scale})` }
}

export default function NumberedStrokes({ cardId, size, label }: { cardId: number; size: number; label: string }) {
  const [data, setData] = useState<StrokeData | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    api.get<StrokeData>(`/api/cards/${cardId}/strokes`).then((d) => { if (live) setData(d) }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [cardId])
  const f = strokeFrame(size)
  return (
    <figure className="numbered-strokes" style={{ width: size }}>
      <div className="numbered-strokes-box" style={{ width: size, height: size }}>
        {data && (
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
            <g transform={f.transform}>{data.strokes.map((d, i) => <path key={i} d={d} />)}</g>
            {data.medians.map((m, i) => {
              const [x, y] = f.at(m[0])
              return (
                <g key={i} className="stroke-num">
                  <circle cx={x} cy={y} r={9} />
                  <text x={x} y={y} textAnchor="middle" dominantBaseline="central">{i + 1}</text>
                </g>
              )
            })}
          </svg>
        )}
        {failed && <span className="muted tiny">The strokes could not load.</span>}
      </div>
      <figcaption className="tiny muted">Stroke order</figcaption>
    </figure>
  )
}
