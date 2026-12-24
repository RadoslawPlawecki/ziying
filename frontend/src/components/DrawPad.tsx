import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'

export interface DrawPadHandle { clear: () => void; isEmpty: () => boolean }

/** A scratch pad for writing a character with mouse, finger or pen. Nothing is saved. */
export default function DrawPad({ size = 300, ref }: { size?: number; ref?: Ref<DrawPadHandle> }) {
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
    dirty.current = true
  }
  const up = () => {
    drawing.current = false
    last.current = null
  }

  return (
    <div className="drawpad">
      <div className="drawpad-surface" style={{ width: size, height: size }}>
        <svg className="drawpad-grid" viewBox="0 0 100 100" preserveAspectRatio="none">
          <line x1="0" y1="50" x2="100" y2="50" />
          <line x1="50" y1="0" x2="50" y2="100" />
          <line x1="0" y1="0" x2="100" y2="100" />
          <line x1="100" y1="0" x2="0" y2="100" />
        </svg>
        <canvas
          ref={canvas}
          style={{ width: size, height: size }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
      </div>
      <button type="button" className="btn small ghost" onClick={clear} aria-keyshortcuts="C">
        Clear <kbd>C</kbd>
      </button>
    </div>
  )
}
