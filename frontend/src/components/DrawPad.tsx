import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { ringProps } from '../tabFocus'

export interface DrawPadHandle {
  clear: () => void
  isEmpty: () => boolean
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
 *  not the side it is drawn at; `caption` stands above it, in the toolbar's place, once the drawing is compared.
 *  `onEmpty`: whether something is on it, for the toolbar's Clear (DrawingArea.tsx). */
export default function DrawPad({
  size = 300,
  view = size,
  caption,
  onEmpty,
  frozen = false,
  ref,
}: {
  size?: number
  view?: number
  caption?: string
  frozen?: boolean
  onEmpty?: (empty: boolean) => void
  ref?: Ref<DrawPadHandle>
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const dirty = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)

  const clear = () => {
    const c = canvas.current
    if (!c) return
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    dirty.current = false
    onEmpty?.(true)
  }

  useImperativeHandle(ref, () => ({ clear, isEmpty: () => !dirty.current }))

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
    last.current = pos(e)
  }
  const move = (e: React.PointerEvent) => {
    if (!drawing.current || !last.current) return
    const p = pos(e)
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
          style={{ width: view, height: view }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
      </div>
    </div>
  )
}
