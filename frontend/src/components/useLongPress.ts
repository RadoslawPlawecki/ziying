/* Touch screens have no hover: a tap opens, and a long press (500 ms, the finger still) shows what hovering would
   (the mosaic's magnifier, a Progress segment's tooltip) until the finger lifts. The click that follows a long press
   is swallowed, and so is the context menu. `byTouch()`: the last pointer was a finger, so the mouse events a
   browser makes up after a tap are no hover. */
import { useRef, type MouseEvent, type PointerEvent } from 'react'

export const LONG_PRESS_MS = 500
const SLOP = 8 // px the finger may move and still be a press

let lastType = ''
if (typeof window !== 'undefined') {
  const note = (e: globalThis.PointerEvent) => { lastType = e.pointerType }
  window.addEventListener('pointerover', note, true)
  window.addEventListener('pointerdown', note, true)
}
export const byTouch = () => lastType === 'touch'

/** Handlers for a container: `onHold(target)` after a long press on it, `onRelease()` when that finger lifts. */
export function useLongPress(onHold: (target: EventTarget) => void, onRelease: () => void) {
  const press = useRef<{ timer: number; x: number; y: number; held: boolean } | null>(null)
  const swallow = useRef(false)
  const hold = useRef(onHold)
  const release = useRef(onRelease)
  hold.current = onHold
  release.current = onRelease
  const end = () => {
    const p = press.current
    if (!p) return
    window.clearTimeout(p.timer)
    press.current = null
    if (p.held) release.current()
  }
  return {
    onPointerDown: (e: PointerEvent) => {
      swallow.current = false
      if (e.pointerType !== 'touch') return
      end()
      const target = e.target
      const p = { x: e.clientX, y: e.clientY, held: false, timer: 0 }
      p.timer = window.setTimeout(() => { p.held = true; swallow.current = true; hold.current(target) }, LONG_PRESS_MS)
      press.current = p
    },
    onPointerMove: (e: PointerEvent) => {
      const p = press.current
      if (p && !p.held && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP) end()
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClickCapture: (e: MouseEvent) => {
      if (!swallow.current) return
      swallow.current = false
      e.preventDefault()
      e.stopPropagation()
    },
    onContextMenu: (e: MouseEvent) => { if (press.current?.held || swallow.current) e.preventDefault() },
  }
}
