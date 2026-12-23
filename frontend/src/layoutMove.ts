/* Parts that lay themselves out in code from a measured width (the mosaic's cell size, the forecast's bars, the
   Activity weeks, a list's columns, the Review button's label, a "Used by" row) follow their width through
   useSettledWidth(). While the layout moves (the sidebar folding: App.tsx), they do not follow it frame by frame:
   each lays itself out once, for the width the move ends at. A part that will be narrower takes that width when
   the move starts, one that will be wider when it ends, so it never sticks out of its box at any frame and is
   never clipped. The rest of the page (text, grids) follows the width continuously, as CSS does. */
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

interface Watch { el: HTMLElement; set: (w: number) => void }
const watches = new Set<Watch>()
let moving = 0

/** The width inside the padding, as a ResizeObserver's contentRect has it. */
export function contentWidth(el: HTMLElement): number {
  const cs = getComputedStyle(el)
  return Math.max(0, el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0))
}

/** True while the layout moves. */
export const layoutMoving = () => moving > 0

/** A move of the layout starts. `probe()` puts the layout where the move ends and `restore()` back where it is, at
 *  once (nothing is painted in between): the end widths are read there. Returns the call for when it ends. */
export function startLayoutMove(probe: () => void, restore: () => void): () => void {
  probe()
  const ends = [...watches].map((w) => [w, contentWidth(w.el)] as const)
  restore()
  moving++
  for (const [w, end] of ends) if (w.el.isConnected && end < contentWidth(w.el)) w.set(end)
  let done = false
  return () => {
    if (done) return
    done = true
    moving--
    if (!moving) for (const w of watches) if (w.el.isConnected) w.set(contentWidth(w.el))
  }
}

/** An element's width (inside its padding), followed as it changes, but settled while the layout moves (above).
 *  Null until measured, and where nothing can measure. Pass a ref to measure an element held elsewhere. */
export function useSettledWidth<T extends HTMLElement>(given?: RefObject<T | null>): [RefObject<T | null>, number | null] {
  const own = useRef<T>(null)
  const ref = given ?? own
  const [w, setW] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const watch: Watch = { el, set: (x) => setW((old) => (old === x ? old : x)) }
    watches.add(watch)
    const ro = new ResizeObserver(([e]) => { if (!moving) watch.set(e.contentRect.width) })
    ro.observe(el)
    return () => { ro.disconnect(); watches.delete(watch) }
  }, [ref])
  return [ref, w]
}
