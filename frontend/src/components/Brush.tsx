/* Brush marks: the seal 印章, the daily ring and the mark beside the active
   sidebar item. Every shape comes from a fixed seed, so it looks hand-made but is the same on every visit. */
import getStroke from 'perfect-freehand'
import { useEffect, useId, useState } from 'react'

/** A small seeded random generator (mulberry32): the same seed, the same marks. */
export function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** perfect-freehand's outline as an SVG path. */
export function strokePath(points: number[][], size: number, opts: { taperStart?: number; taperEnd?: number; thinning?: number } = {}): string {
  const outline = getStroke(points, {
    size, thinning: opts.thinning ?? 0.6, smoothing: 0.6, streamline: 0.4, simulatePressure: false,
    start: { taper: opts.taperStart ?? 0, cap: true }, end: { taper: opts.taperEnd ?? 0, cap: true },
  })
  if (!outline.length) return ''
  const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const f = (n: number) => n.toFixed(2)
  let d = `M${f(outline[0][0])} ${f(outline[0][1])}Q`
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]
    const b = outline[(i + 1) % outline.length]
    const m = mid(a, b)
    d += `${f(a[0])} ${f(a[1])} ${f(m[0])} ${f(m[1])} `
  }
  return `${d}Z`
}

/** A short upright stroke for the active sidebar item: heavier at the top, like a brush set down. */
export const MARK_PATH = (() => {
  const r = seeded(7)
  const pts: number[][] = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    pts.push([3 + (r() - 0.5) * 0.7 + t * 0.4, 2 + t * 16, 0.95 - t * 0.55])
  }
  return strokePath(pts, 4.2, { taperEnd: 6 })
})()

export function BrushMark() {
  return (
    <svg className="brush-mark" width="6" height="20" viewBox="0 0 6 20" aria-hidden="true" focusable="false">
      <path d={MARK_PATH} fill="currentColor" />
    </svg>
  )
}

/** The seal 印章: 字影 on vermilion, its edge roughened like a stamp (the favicon is the same seal, without the filter). */
export function Seal({ size = 28 }: { size?: number }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg className="seal" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <defs>
        <filter id={`seal-${id}`} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="11" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.5" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
      <g filter={`url(#seal-${id})`}>
        <rect x="3" y="3" width="42" height="42" rx="5" fill="var(--accent-fill)" />
        <text x="24" y="31.5" textAnchor="middle" fontSize="19" fontWeight="700" fill="var(--on-accent)"
              className="seal-text" lang="zh-CN">字影</text>
      </g>
    </svg>
  )
}

/** Points along a slightly wobbly circle, from 12 o'clock clockwise, `share` of the way round (0–1). */
export function ringPoints(share: number, cx: number, cy: number, r: number, seed = 3): number[][] {
  const rand = seeded(seed)
  const steps = Math.max(2, Math.round(64 * share))
  const pts: number[][] = []
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (i / 64) * Math.PI * 2
    const rr = r + (rand() - 0.5) * 0.9
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a), 0.55 + 0.35 * Math.sin((i / steps) * Math.PI)])
  }
  return pts
}

export const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Today's ring: a brush stroke round a quiet track, `done` of `total`, drawn in over 600 ms
 *  (at once when reduced motion is asked for). */
export function BrushRing({ done, total, size = 132, children }: { done: number; total: number; size?: number; children?: React.ReactNode }) {
  const share = total > 0 ? Math.min(1, done / total) : 0
  const id = useId().replace(/:/g, '')
  const c = 50
  const r = 40
  const path = share > 0 ? strokePath(ringPoints(share >= 1 ? 1.02 : share, c, c, r), 8.5, { taperStart: 10, taperEnd: share >= 1 ? 0 : 14 }) : ''
  const circ = 2 * Math.PI * r
  const [drawn, setDrawn] = useState(prefersReducedMotion)
  useEffect(() => {
    if (drawn) return
    const t = window.requestAnimationFrame(() => setDrawn(true))
    return () => window.cancelAnimationFrame(t)
  }, [drawn])
  return (
    <div className="brush-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`${done} of ${total} done today`}>
        <circle cx={c} cy={c} r={r} fill="none" stroke="var(--border)" strokeWidth="4" />
        {path && (
          <>
            <defs>
              <mask id={`ring-${id}`} style={{ maskType: 'alpha' }}>
                {/* the mask is drawn round like the brush, so the stroke appears in reading order */}
                <circle cx={c} cy={c} r={r} fill="none" stroke="currentColor" strokeWidth="16" transform={`rotate(-90 ${c} ${c})`}
                        strokeDasharray={circ} strokeDashoffset={drawn ? 0 : circ} className="ring-reveal" />
              </mask>
            </defs>
            <path d={path} fill="var(--accent)" mask={`url(#ring-${id})`} />
          </>
        )}
      </svg>
      {children && <div className="brush-ring-inside">{children}</div>}
    </div>
  )
}
