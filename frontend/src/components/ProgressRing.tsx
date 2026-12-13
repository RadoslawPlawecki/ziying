/* Today's progress ring: a plain vector circle stroke, no filters. */
import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from '../motion'

/** Today's ring: a round-capped stroke on a faint track, `done` of `total`. A change of value moves the stroke
 *  over 400 ms (ease-out); at once when reduced motion is asked for. */
export default function ProgressRing({ done, total, size = 132, children }: { done: number; total: number; size?: number; children?: React.ReactNode }) {
  const share = total > 0 ? Math.min(1, done / total) : 0
  const r = 42
  const circ = 2 * Math.PI * r
  // first paint at the starting point, then move: the stroke grows in when the dashboard opens
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? share : 0))
  const frame = useRef(0)
  useEffect(() => {
    frame.current = window.requestAnimationFrame(() => setShown(share))
    return () => window.cancelAnimationFrame(frame.current)
  }, [share])
  return (
    <div className="progress-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`${done} of ${total} done today`}>
        <circle className="ring-track" cx="50" cy="50" r={r} />
        {share > 0 && (
          <circle className="ring-value" cx="50" cy="50" r={r} transform="rotate(-90 50 50)"
                  strokeDasharray={circ} strokeDashoffset={circ * (1 - shown)} />
        )}
      </svg>
      {children && <div className="progress-ring-inside">{children}</div>}
    </div>
  )
}
