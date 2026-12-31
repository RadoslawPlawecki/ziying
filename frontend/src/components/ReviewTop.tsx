/* A review's header on phones: the card type, the phase with its counter, and End at the right edge; under them what is left and the
   time; then the bar, the filter and the card's level. Where a long name of one's own leaves no room for the phase and the counter,
   they go to a row of their own, together, and End stays at the top right. */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { formatDuration, formatNumber } from '../format'

export default function ReviewTop({
  type,
  phase,
  position,
  total,
  counts,
  elapsed,
  scope,
  level,
  onEnd,
  children,
}: {
  type: string | null
  phase: string | null
  position: number
  total: number
  counts: { learning: number; review: number; new: number } | null
  elapsed: number
  scope: string
  level: number | null
  onEnd: () => void
  /** the progress bar */
  children: ReactNode
}) {
  const row = useRef<HTMLDivElement>(null)
  const probe = useRef<HTMLSpanElement>(null)
  const [split, setSplit] = useState(false)
  // measured with the counter at its widest ("15 of 15"), so that the header keeps its height while it counts up
  useLayoutEffect(() => {
    const fit = () => {
      const r = row.current,
        p = probe.current
      if (!r || !p) return
      const wide = p.getBoundingClientRect().width > r.clientWidth + 0.5
      r.toggleAttribute('data-split', wide) // at once: the canvas is measured in this same pass (canvasSize.ts)
      setSplit(wide) // and the order of the parts
    }
    fit()
    let live = true
    void document.fonts?.ready.then(() => {
      if (live) fit()
    })
    window.addEventListener('resize', fit)
    return () => {
      live = false
      window.removeEventListener('resize', fit)
    }
  }, [type, phase, total])
  const counter = (at: number) => (
    <>
      {phase && <b>{phase}</b>}
      <span>
        {formatNumber(at)} of {formatNumber(total)}
      </span>
    </>
  )
  const count = total > 0 && (
    <span key="count" className="phase-counter">
      {counter(position)}
    </span>
  )
  const end = (
    <button key="end" type="button" className="btn review-end" onClick={onEnd}>
      End
    </button>
  )
  return (
    <div className="review-head">
      <div ref={row} className="review-row">
        {type && <span className="card-type">{type}</span>}
        {split ? [end, count] : [count, end]}
        <span ref={probe} className="review-fit" aria-hidden="true">
          {type && <span className="card-type">{type}</span>}
          {total > 0 && <span className="phase-counter">{counter(total)}</span>}
          <span className="btn review-end">End</span>
        </span>
      </div>
      <div className="review-left">
        {counts && (
          <span className="queue-counts">
            <span>{formatNumber(counts.learning)} learning</span>
            <span>{formatNumber(counts.review)} reviews</span>
            <span>{formatNumber(counts.new)} new</span>
          </span>
        )}
        <span className="muted review-timer">{formatDuration(elapsed)}</span>
      </div>
      {children}
      <div className="review-under tiny muted">
        <span>{scope}</span>
        {level != null && <span className="review-level">Level {level}</span>}
      </div>
    </div>
  )
}
