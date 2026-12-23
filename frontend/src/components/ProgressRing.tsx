/* Today's progress ring: a plain vector circle stroke, no filters. */

/** Today's ring: a round-capped stroke on a faint track, `done` of `total`. A change of value moves the stroke
 *  over 400 ms (ease-out, index.css); at once when reduced motion is asked for. It shows its value from the first
 *  frame: drawing it from nothing is the Dashboard's first view only (Dashboard.tsx, enterTiles). */
export default function ProgressRing({ done, total, size = 132, children }: { done: number; total: number; size?: number; children?: React.ReactNode }) {
  const share = total > 0 ? Math.min(1, done / total) : 0
  const r = 42
  const circ = 2 * Math.PI * r
  return (
    <div className="progress-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`${done} of ${total} done today`}>
        <circle className="ring-track" cx="50" cy="50" r={r} />
        {share > 0 && (
          <circle className="ring-value" cx="50" cy="50" r={r} transform="rotate(-90 50 50)"
                  strokeDasharray={circ} strokeDashoffset={circ * (1 - share)} />
        )}
      </svg>
      {children && <div className="progress-ring-inside">{children}</div>}
    </div>
  )
}
