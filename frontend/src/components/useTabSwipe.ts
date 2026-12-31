/* Phones: a sideways swipe on a page's content moves to the previous or next tab (Library's lists).
   The content follows the finger; let go past a quarter of the width (or with a flick) it slides out on the move curve
   and the next tab comes, else it settles back. Past the first or the last tab it resists (a rubber band). It starts
   only after a clearly sideways movement (the page's vertical scroll is never taken: `touch-action: pan-y`), never
   within 24 px of the screen's edges (the browser's back gesture), nor in what scrolls sideways itself (a chip row, a
   tab strip) or in a field. */
import { useEffect, useRef, type RefObject } from 'react'
import { animate } from 'motion/react'
import { EASE_IN_OUT, MOTION, prefersReducedMotion, tween, reducedTween } from '../motion'

export const SWIPE_EDGE = 24 // px of each screen edge left to the browser
const DECIDE = 10 // px before the direction is known
const RUBBER = 0.3 // what is left of the finger's move past the first or last tab
/** How many swipes listen on an element (<main> has the lists' and, while it fades out, Settings'): `pan-y` until
 *  the last one goes. */
const users = new WeakMap<HTMLElement, number>()
const use = (el: HTMLElement, d: 1 | -1) => {
  const n = (users.get(el) ?? 0) + d
  users.set(el, n)
  el.style.touchAction = n > 0 ? 'pan-y' : ''
}

/** `on`: whether it listens; it should turn true only once `ref`'s element is rendered (it attaches then).
 *  `can(dir)`: whether there is a tab after (1) or before (-1). `move(dir)`: go there, once the content has slid out;
 *  it returns true when it swaps the content in place (the new content then slides in from the other side), false
 *  when another page replaces this one (it stays out of view until it goes). `target()`: what follows the finger
 *  (default: the element itself). */
export function useTabSwipe(
  ref: RefObject<HTMLElement | null>,
  on: boolean,
  move: (dir: 1 | -1) => boolean | void,
  can: (dir: 1 | -1) => boolean,
  target?: () => HTMLElement | null,
) {
  const latest = useRef({ move, can, target })
  latest.current = { move, can, target }
  useEffect(() => {
    const el = ref.current
    if (!el || !on) return
    use(el, 1)
    let start: { x: number; y: number; t: number; id: number } | null = null
    let sliding = false
    let dx = 0
    const box = () => latest.current.target?.() ?? el
    const set = (x: number) => {
      const b = box()
      if (b) b.style.transform = x ? `translateX(${x}px)` : ''
    }
    const skip = (t: EventTarget | null) => {
      for (let n = t as HTMLElement | null; n && n !== el; n = n.parentElement) {
        if (n.matches('input, textarea, select, [contenteditable="true"], .lib-tabs, .chip-row')) return true
        const ox = getComputedStyle(n).overflowX
        if ((ox === 'auto' || ox === 'scroll') && n.scrollWidth > n.clientWidth) return true
      }
      return false
    }
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || !e.isPrimary) return
      if (e.clientX < SWIPE_EDGE || e.clientX > window.innerWidth - SWIPE_EDGE || skip(e.target)) return
      start = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId }
      sliding = false
      dx = 0
    }
    const moveP = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return
      const x = e.clientX - start.x,
        y = e.clientY - start.y
      if (!sliding) {
        if (Math.hypot(x, y) < DECIDE) return
        if (Math.abs(x) < Math.abs(y) * 1.5) {
          start = null
          return
        } // not clearly sideways: the page scrolls
        sliding = true
      }
      const dir: 1 | -1 = x < 0 ? 1 : -1
      dx = latest.current.can(dir) ? x : x * RUBBER
      set(dx)
    }
    const up = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return
      const was = start
      start = null
      if (!sliding) return
      sliding = false
      const b = box()
      if (!b) return
      const w = b.getBoundingClientRect().width
      const dir: 1 | -1 = dx < 0 ? 1 : -1
      const speed = Math.abs(e.clientX - was.x) / Math.max(1, e.timeStamp - was.t) // px a ms
      const go = latest.current.can(dir) && (Math.abs(dx) > w / 4 || speed > 0.5) && e.type === 'pointerup'
      const t = prefersReducedMotion() ? reducedTween() : tween(go ? MOTION.move : MOTION.moveOut, EASE_IN_OUT)
      animate(b, { x: [dx, go ? -dir * w : 0] }, t).then(() => {
        if (!go) {
          b.style.transform = ''
          return
        }
        if (latest.current.move(dir))
          animate(b, { x: [dir * w, 0] }, t).then(() => {
            b.style.transform = ''
          })
      })
      dx = 0
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', moveP)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    return () => {
      use(el, -1)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', moveP)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      set(0)
    }
  }, [ref, on])
}
