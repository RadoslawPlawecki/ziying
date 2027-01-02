import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { sayWrong, type Point } from '../strokeCheck'
import { ringProps } from '../tabFocus'
import StrokeNumbers from './StrokeNumbers'

export interface DrawPadHandle {
  clear: () => void
  isEmpty: () => boolean
  /** a free drawing's strokes, as shares of the square's side */
  strokes?: () => Point[][]
}

/** The dashed guide lines of every canvas. */
export function PadGrid() {
  return (
    <svg className="drawpad-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="50" x2="100" y2="50" />
      <line x1="50" y1="0" x2="50" y2="100" />
      <line x1="0" y1="0" x2="100" y2="100" />
      <line x1="100" y1="0" x2="0" y2="100" />
    </svg>
  )
}

/** A scratch pad for writing a character with mouse, finger or pen. Nothing is saved. Starting a stroke takes the focus
 *  from the answer field, so C and D act at once. `view`: the side it is shown at (the drawing is scaled), when that is
 *  not the side it is drawn at; `caption` stands above it, in the toolbar's place, once the drawing is compared: then each stroke has
 *  its number where it began, in the order they were drawn, a red one for those in `wrong`.
 *  `onEmpty`: whether something is on it, for the toolbar's Clear (DrawingArea.tsx). */
export default function DrawPad({
  size = 300,
  view = size,
  caption,
  wrong = [],
  onEmpty,
  frozen = false,
  ref,
}: {
  size?: number
  view?: number
  caption?: string
  wrong?: number[]
  frozen?: boolean
  onEmpty?: (empty: boolean) => void
  ref?: Ref<DrawPadHandle>
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const said = useId()
  const drawing = useRef(false)
  const dirty = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)
  const began = useRef<Point | null>(null) // where the pen went down, until it has drawn something
  // the strokes on the canvas, as shares of its side: every point, and where each began
  const lines = useRef<Point[][]>([])
  const [starts, setStarts] = useState<Point[]>([])

  const clear = () => {
    const c = canvas.current
    if (!c) return
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    dirty.current = false
    began.current = null
    lines.current = []
    setStarts([])
    onEmpty?.(true)
  }

  useImperativeHandle(ref, () => ({ clear, isEmpty: () => !dirty.current, strokes: () => lines.current }))

  useEffect(() => {
    const c = canvas.current!
    const dpr = window.devicePixelRatio || 1
    c.width = size * dpr
    c.height = size * dpr
    const ctx = c.getContext('2d')!
    ctx.scale(dpr, dpr)
  }, [size])

  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * size, y: ((e.clientY - r.top) / r.height) * size }
  }

  const down = (e: React.PointerEvent) => {
    canvas.current!.setPointerCapture(e.pointerId)
    canvas.current!.focus({ preventScroll: true })
    drawing.current = true
    const p = pos(e)
    last.current = p
    began.current = [p.x / size, p.y / size]
  }
  const move = (e: React.PointerEvent) => {
    if (!drawing.current || !last.current) return
    const p = pos(e)
    if (p.x === last.current.x && p.y === last.current.y) return // a tap may report a move to where it is: nothing is drawn
    if (began.current) {
      const start = began.current
      began.current = null
      lines.current.push([start])
      setStarts((s) => [...s, start])
    }
    lines.current.at(-1)?.push([p.x / size, p.y / size])
    const ctx = canvas.current!.getContext('2d')!
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5
    ctx.strokeStyle = getComputedStyle(canvas.current!).getPropertyValue('--text').trim() || 'currentColor'
    ctx.lineWidth = 3 + pressure * 8
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(last.current.x, last.current.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    last.current = p
    if (!dirty.current) onEmpty?.(false)
    dirty.current = true
  }
  const up = () => {
    drawing.current = false
    last.current = null
  }

  return (
    <div className="drawpad">
      {caption && <span className="pad-caption">{caption}</span>}
      <div className="drawpad-surface" style={{ width: view, height: view }}>
        <PadGrid />
        <canvas
          ref={canvas}
          tabIndex={frozen ? -1 : 0}
          {...ringProps}
          role="img"
          aria-label="Draw the character here"
          aria-describedby={wrong.length ? said : undefined}
          style={{ width: view, height: view }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
        {/* for screen readers alone: the red numbers show it */}
        <span id={said} hidden>
          {sayWrong(wrong)}
        </span>
        {caption && (
          <svg className="drawpad-numbers" width={view} height={view} viewBox={`0 0 ${view} ${view}`} aria-hidden="true">
            <StrokeNumbers starts={starts.map(([x, y]) => [x * view, y * view])} size={view} red={wrong} />
          </svg>
        )}
      </div>
    </div>
  )
}
