import HanziWriter from 'hanzi-writer'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { plural } from '../format'
import { prefersReducedMotion } from '../motion'
import type { QuizResult } from '../quiz'
import { useSettings } from '../settings'
import { recolour, useThemeKey, writerColours } from '../theme/css'
import { ringProps } from '../tabFocus'
import { PadGrid, type DrawPadHandle } from './DrawPad'

type Pt = { x: number; y: number }
export type QuizMessage = 'Wrong direction' | 'Wrong stroke' | 'Not this stroke yet'
/** What the user reads: a wrong direction points at the start dot drawn over the quiz. */
export const MESSAGE_TEXT: Record<QuizMessage, string> = {
  'Wrong direction': 'Wrong direction: start at the dot',
  'Wrong stroke': 'Wrong stroke',
  'Not this stroke yet': 'Not this stroke yet',
}
/** What the sentence under the keyword says in place of its own (PromptLine.tsx); `n`: a mistake again, with the same words. */
export interface QuizSay {
  kind: 'wrong' | 'done' | 'note'
  text: string
  n: number
}
export const LONGEST_SAY = MESSAGE_TEXT['Wrong direction']
/** How long a mistake is said, and the frame of the canvas shows it. */
export const SAY_MS = 2000
/** Loading is said only when it takes this long: the strokes are on this computer. */
const SLOW_MS = 300
/** How long the wrong-direction hint stays: two traces of TRACE_MS, then a moment to look at it. */
export const TRACE_MS = 700
export const FLASH_MS = 2 * TRACE_MS + 600

/** Mean distance from the drawn points to a stroke's median (character units, 1024 to the square). */
export function meanDistance(points: Pt[], median: number[][]): number {
  const seg = (p: Pt, a: number[], b: number[]) => {
    const dx = b[0] - a[0],
      dy = b[1] - a[1]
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
 *  and never from a CDN. It reports mistakes; it never rates the card. No text stands at the canvas: a mistake (for SAY_MS, a
 *  new one starts the time again), then the result go to the sentence under the keyword (`onSay`), and the canvas's frame shows
 *  the same until the answer; a mistake in the last stroke comes before the result. A stroke drawn backwards turns red, and
 *  the expected stroke is traced twice from its start dot (StrokeFlash) for FLASH_MS. Clear starts again from the first
 *  stroke; the strokes corrected until then (and `before`: before the mode was switched) still count. */
export default function WritingQuiz({
  cardId,
  size = 300,
  before = null,
  onChange,
  onSay,
  onEmpty,
  frozen = false,
  ref,
}: {
  cardId: number
  size?: number
  before?: QuizResult | null
  onChange: (r: QuizResult) => void
  /** what to say under the keyword; null: its own sentence */
  onSay?: (s: QuizSay | null) => void
  /** whether a stroke is on the canvas: a wrong one does not stay on it */
  onEmpty?: (empty: boolean) => void
  frozen?: boolean
  ref?: Ref<DrawPadHandle>
}) {
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'done' | 'error'>('loading')
  const [mistakes, setMistakes] = useState(before?.mistakes ?? 0)
  const [message, setMessage] = useState<{ text: QuizMessage; n: number } | null>(null)
  const [flash, setFlash] = useState<{ stroke: number; n: number; drawn: Pt[] } | null>(null)
  const medians = useRef<number[][][]>([])
  const changed = useRef(onChange)
  changed.current = onChange
  const emptied = useRef(onEmpty)
  emptied.current = onEmpty

  const last = useRef<QuizResult>({
    mistakes: before?.mistakes ?? 0,
    completed: false,
    attempted: before?.attempted ?? false,
    backwards: before?.backwards ?? 0,
  })
  const begin = useRef(() => {})
  const drawn = useRef(false)
  const clear = () => {
    begin.current()
    if (last.current.attempted) report({ ...last.current, completed: false })
  }
  const report = (r: QuizResult) => {
    last.current = r
    changed.current(r)
  }
  useImperativeHandle(ref, () => ({ clear, isEmpty: () => !drawn.current }))

  const writerRef = useRef<HanziWriter | null>(null)
  const { appearance, resolvedMode } = useSettings()
  const themeKey = useThemeKey(appearance, resolvedMode)
  useEffect(() => {
    recolour(writerRef.current, host.current)
  }, [themeKey]) // keeps what was drawn

  useEffect(() => {
    if (!host.current) return
    host.current.innerHTML = ''
    let writer: HanziWriter | null = null
    let live = true
    let n = 0
    try {
      writer = HanziWriter.create(host.current, '?', {
        width: size,
        height: size,
        padding: 10,
        renderer: 'svg',
        showCharacter: false,
        showOutline: false,
        ...writerColours(host.current),
        drawingWidth: 14,
        // reduced motion: a stroke appears at once, and the finished character does not flash
        ...(prefersReducedMotion() && { strokeFadeDuration: 0, drawingFadeDuration: 0, highlightOnComplete: false }),
        charDataLoader: (_char, onLoad, onError) => {
          fetch(`/api/cards/${cardId}/strokes`)
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no stroke data'))))
            .then((d) => {
              if (live) {
                medians.current = d.medians ?? []
                onLoad(d)
                setState('ready')
              }
            })
            .catch((e) => {
              if (live) {
                setState('error')
                onError(e)
              }
            })
        },
      })
      writerRef.current = writer
      begin.current = () => {
        // what was corrected before this attempt; the library counts from 0 again
        const past = last.current
        let backwards = past.backwards ?? 0
        drawn.current = false
        emptied.current?.(true)
        setMessage(null)
        setFlash(null)
        setState((st) => (st === 'done' ? 'ready' : st))
        writer?.quiz({
          onCorrectStroke: (s) => {
            drawn.current = true
            emptied.current?.(false)
            report({ mistakes: past.mistakes + s.totalMistakes, completed: false, attempted: true, backwards })
          },
          onMistake: (s) => {
            drawn.current = true
            const kind = classifyMistake(s.drawnPath?.points ?? [], medians.current, s.strokeNum, !!s.isBackwards)
            n += 1
            if (kind === 'Wrong direction') {
              backwards += 1
              setFlash({ stroke: s.strokeNum, n, drawn: s.drawnPath?.points ?? [] })
            }
            setMessage({ text: kind, n })
            setMistakes(past.mistakes + s.totalMistakes)
            report({ mistakes: past.mistakes + s.totalMistakes, completed: false, attempted: true, backwards })
          },
          onComplete: (s) => {
            setMistakes(past.mistakes + s.totalMistakes)
            setState('done')
            report({ mistakes: past.mistakes + s.totalMistakes, completed: true, attempted: true, backwards })
          },
        })
      }
      begin.current()
    } catch {
      setState('error')
    }
    return () => {
      live = false
      writerRef.current = null
      begin.current = () => {}
      try {
        writer?.cancelQuiz()
      } catch {
        /* already gone */
      }
    }
  }, [cardId, size])

  // a mistake is said for SAY_MS; the wrong-direction hint stays FLASH_MS
  useEffect(() => {
    if (!message) return
    const t = window.setTimeout(() => setMessage((m) => (m?.n === message.n ? null : m)), SAY_MS)
    return () => window.clearTimeout(t)
  }, [message])
  useEffect(() => {
    if (!flash) return
    const t = window.setTimeout(() => setFlash((f) => (f?.n === flash.n ? null : f)), FLASH_MS)
    return () => window.clearTimeout(t)
  }, [flash])

  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (state !== 'loading') return setSlow(false)
    const t = window.setTimeout(() => setSlow(true), SLOW_MS)
    return () => window.clearTimeout(t)
  }, [state])
  const kind = message ? 'wrong' : state === 'done' ? 'done' : state === 'error' || slow ? 'note' : null
  const text = message
    ? MESSAGE_TEXT[message.text]
    : state === 'done'
      ? `Finished with ${mistakes ? plural(mistakes, 'correction') : 'no mistakes'}`
      : state === 'error'
        ? 'The strokes could not load.'
        : slow
          ? 'Loading the strokes…'
          : ''
  const n = message?.n ?? 0
  const say = useRef(onSay)
  say.current = onSay
  // with the frame, in one paint
  useLayoutEffect(() => {
    say.current?.(kind && { kind, text, n })
  }, [kind, text, n])
  useLayoutEffect(() => () => say.current?.(null), [])

  return (
    <div className="quiz">
      <div className={`quiz-surface${!frozen && (kind === 'wrong' || kind === 'done') ? ` is-${kind}` : ''}`} style={{ width: size, height: size }}>
        <PadGrid />
        <div
          ref={host}
          className="quiz-host"
          tabIndex={frozen ? -1 : 0}
          role="group"
          {...ringProps}
          aria-label="Guided drawing: draw the character stroke by stroke"
          onPointerDown={() => host.current?.focus({ preventScroll: true })}
        />
        {flash && medians.current[flash.stroke] && <StrokeFlash key={flash.n} median={medians.current[flash.stroke]} drawn={flash.drawn} size={size} />}
      </div>
      {/* the same for a screen reader, the same mistake again too */}
      <p className="sr-only" role="status">
        {!frozen && kind && <span key={`${kind}${n}`}>{text}</span>}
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
