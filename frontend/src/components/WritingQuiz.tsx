import HanziWriter from 'hanzi-writer'
import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from '../motion'
import type { QuizResult } from '../quiz'
import { useSettings } from '../settings'
import { recolour, useThemeKey, writerColours } from '../theme/css'

type Pt = { x: number; y: number }
export type QuizMessage = 'Wrong direction' | 'Wrong stroke' | 'Not this stroke yet'
/** What the user reads under the drawing: a wrong direction points at the start dot drawn over the quiz. */
export const MESSAGE_TEXT: Record<QuizMessage, string> = {
  'Wrong direction': 'Wrong direction: start at the dot', 'Wrong stroke': 'Wrong stroke', 'Not this stroke yet': 'Not this stroke yet',
}
/** How long the wrong-direction hint stays: two traces of TRACE_MS, then a moment to look at it. */
export const TRACE_MS = 700
export const FLASH_MS = 2 * TRACE_MS + 600

/** Mean distance from the drawn points to a stroke's median (character units, 1024 to the square). */
export function meanDistance(points: Pt[], median: number[][]): number {
  const seg = (p: Pt, a: number[], b: number[]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const t = dx || dy ? Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / (dx * dx + dy * dy))) : 0
    return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy))
  }
  if (!points.length || !median.length) return Infinity
  const one = median.length === 1 ? [median[0], median[0]] : median
  let sum = 0
  for (const p of points) {
    let best = Infinity
    for (let i = 1; i < one.length; i++) best = Math.min(best, seg(p, one[i - 1], one[i]))
    sum += best
  }
  return sum / points.length
}

/** What a mistake was: drawn backwards (the library says so), the shape of a later stroke (drawn in the wrong
 *  order: it follows that stroke's median closely, from its start), or simply the wrong stroke. */
export function classifyMistake(points: Pt[], medians: number[][][], strokeNum: number, isBackwards: boolean): QuizMessage {
  if (isBackwards) return 'Wrong direction'
  const here = meanDistance(points, medians[strokeNum] ?? [])
  for (let k = strokeNum + 1; k < medians.length; k++) {
    const m = medians[k]
    const d = meanDistance(points, m)
    const start = points.length && m.length ? Math.hypot(points[0].x - m[0][0], points[0].y - m[0][1]) : Infinity
    if (d < 120 && d < here && start < 250) return 'Not this stroke yet'
  }
  return 'Wrong stroke'
}

/** Hanzi Writer in quiz mode: the user draws, the library checks stroke order and direction.
 *  The stroke data comes from /api/cards/{id}/strokes (local; the URL does not name the character)
 *  and never from a CDN. It reports mistakes; it never rates the card. Each mistake gets a short message under
 *  the drawing area (it fades after 2 s); a stroke drawn backwards turns red, and the expected stroke is traced
 *  twice from its start dot (StrokeFlash) for FLASH_MS. */
export default function WritingQuiz({
  cardId, size = 300, onChange,
}: { cardId: number; size?: number; onChange: (r: QuizResult) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'done' | 'error'>('loading')
  const [mistakes, setMistakes] = useState(0)
  const [message, setMessage] = useState<{ text: QuizMessage; n: number } | null>(null)
  const [flash, setFlash] = useState<{ stroke: number; n: number; drawn: Pt[] } | null>(null)
  const medians = useRef<number[][][]>([])
  const changed = useRef(onChange)
  changed.current = onChange

  const writerRef = useRef<HanziWriter | null>(null)
  const { appearance, resolvedMode } = useSettings()
  const themeKey = useThemeKey(appearance, resolvedMode)
  useEffect(() => { recolour(writerRef.current, host.current) }, [themeKey]) // keeps what was drawn

  useEffect(() => {
    if (!host.current) return
    host.current.innerHTML = ''
    let writer: HanziWriter | null = null
    let attempted = false
    let live = true
    let backwards = 0
    let n = 0
    try {
      writer = HanziWriter.create(host.current, '?', {
        width: size, height: size, padding: 10, renderer: 'svg',
        showCharacter: false, showOutline: false,
        ...writerColours(host.current),
        drawingWidth: 14,
        // reduced motion: a stroke appears at once, and the finished character does not flash
        ...(prefersReducedMotion() && { strokeFadeDuration: 0, drawingFadeDuration: 0, highlightOnComplete: false }),
        charDataLoader: (_char, onLoad, onError) => {
          fetch(`/api/cards/${cardId}/strokes`)
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no stroke data'))))
            .then((d) => { if (live) { medians.current = d.medians ?? []; onLoad(d); setState('ready') } })
            .catch((e) => { if (live) { setState('error'); onError(e) } })
        },
      })
      writerRef.current = writer
      writer.quiz({
        onCorrectStroke: (s) => {
          attempted = true
          changed.current({ mistakes: s.totalMistakes, completed: false, attempted, backwards })
        },
        onMistake: (s) => {
          attempted = true
          const kind = classifyMistake(s.drawnPath?.points ?? [], medians.current, s.strokeNum, !!s.isBackwards)
          n += 1
          if (kind === 'Wrong direction') { backwards += 1; setFlash({ stroke: s.strokeNum, n, drawn: s.drawnPath?.points ?? [] }) }
          setMessage({ text: kind, n })
          setMistakes(s.totalMistakes)
          changed.current({ mistakes: s.totalMistakes, completed: false, attempted, backwards })
        },
        onComplete: (s) => {
          setMistakes(s.totalMistakes)
          setState('done')
          changed.current({ mistakes: s.totalMistakes, completed: true, attempted: true, backwards })
        },
      })
    } catch {
      setState('error')
    }
    return () => {
      live = false
      writerRef.current = null
      try { writer?.cancelQuiz() } catch { /* already gone */ }
    }
  }, [cardId, size])

  // a message stays 2 s (it fades at the end, in CSS); the wrong-direction hint FLASH_MS
  useEffect(() => {
    if (!message) return
    const t = window.setTimeout(() => setMessage((m) => (m?.n === message.n ? null : m)), 2000)
    return () => window.clearTimeout(t)
  }, [message])
  useEffect(() => {
    if (!flash) return
    const t = window.setTimeout(() => setFlash((f) => (f?.n === flash.n ? null : f)), FLASH_MS)
    return () => window.clearTimeout(t)
  }, [flash])

  return (
    <div className="quiz">
      <div className="quiz-surface" style={{ width: size, height: size }}>
        <svg className="drawpad-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" y1="50" x2="100" y2="50" />
          <line x1="50" y1="0" x2="50" y2="100" />
          <line x1="0" y1="0" x2="100" y2="100" />
          <line x1="100" y1="0" x2="0" y2="100" />
        </svg>
        <div ref={host} className="quiz-host" aria-label="Writing quiz: draw the character stroke by stroke" />
        {flash && medians.current[flash.stroke] && <StrokeFlash key={flash.n} median={medians.current[flash.stroke]} drawn={flash.drawn} size={size} />}
      </div>
      <p className="quiz-message" aria-live="polite">{message && <span key={message.n} className="quiz-msg">{MESSAGE_TEXT[message.text]}</span>}</p>
      <p className="tiny muted quiz-status" aria-live="polite">
        {state === 'loading' && 'Loading the writing quiz…'}
        {state === 'ready' && (mistakes ? `${mistakes} stroke${mistakes === 1 ? '' : 's'} corrected so far` : 'Draw the strokes in order.')}
        {state === 'done' && `Finished, ${mistakes} stroke${mistakes === 1 ? '' : 's'} corrected. Press Enter for the answer.`}
        {state === 'error' && 'The writing quiz could not load.'}
      </p>
    </div>
  )
}

/** A stroke drawn backwards, over the quiz for FLASH_MS: what was drawn, in red (the incorrect rating colour); the
 *  expected stroke with a dot where it starts, traced twice from there by a leading dot, with an arrow where it ends.
 *  With reduced motion the stroke is shown whole at once, without the moving dot. Character units to pixels as Hanzi
 *  Writer places them (padding 10, the square from y -124 to 900). */
export function StrokeFlash({ median, drawn, size }: { median: number[][]; drawn: Pt[]; size: number }) {
  const pad = 10
  const scale = (size - 2 * pad) / 1024
  const yOffset = 124 * scale + pad
  const at = (x: number, y: number) => [x * scale + pad, size - yOffset - y * scale]
  const pts = median.map(([x, y]) => at(x, y))
  const wrong = drawn.map((p) => at(p.x, p.y))
  const [ex, ey] = pts[pts.length - 1]
  const [px, py] = pts[Math.max(0, pts.length - 2)]
  const a = Math.atan2(ey - py, ex - px)
  const head = (da: number) => `${ex - 12 * Math.cos(a + da)},${ey - 12 * Math.sin(a + da)}`
  const line = pts.map((p) => p.join(',')).join(' ')
  const path = `M${pts.map((p) => p.join(' ')).join(' L')}`
  const still = prefersReducedMotion()
  const dur = `${TRACE_MS}ms`
  return (
    <svg className="stroke-flash" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {wrong.length > 1 && <polyline className="stroke-drawn" points={wrong.map((p) => p.join(',')).join(' ')} />}
      <polyline className="stroke-trace" points={line} pathLength={1} strokeDasharray={1} strokeDashoffset={still ? 0 : 1}>
        {!still && <animate attributeName="stroke-dashoffset" from="1" to="0" dur={dur} repeatCount="2" fill="freeze" />}
      </polyline>
      <circle className="stroke-start" cx={pts[0][0]} cy={pts[0][1]} r={7} />
      {!still && (
        <circle className="stroke-lead" r={5}>
          <animateMotion path={path} dur={dur} repeatCount="2" fill="freeze" />
        </circle>
      )}
      <polygon points={`${ex},${ey} ${head(0.45)} ${head(-0.45)}`} />
    </svg>
  )
}
