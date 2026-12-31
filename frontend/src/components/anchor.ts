/* Popovers drawn over the page: every menu, popover, Select list and picker list is a child of <body> (a portal), so
   no tile, panel or animation can cover it or cut it off, and lies fixed beside the control that opened it.
   useAnchored() keeps it there: it follows its control on scroll and resize, opens above it where there is no room
   below (flip), stays 8 px inside the window (shift), and closes once the control has scrolled out of view. */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

const MARGIN = 8
const GAP = 4

/** On every box drawn over the page: a press inside one is not a press outside the popover it belongs to. */
export const FLOATING = 'data-floating'
export const inFloating = (e: Event) => e.composedPath().some((n) => n instanceof Element && n.hasAttribute(FLOATING))

export interface Anchoring {
  /** the control it belongs to */
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
  /** which edge it shares with the control (default: the left one) */
  align?: 'start' | 'end'
  /** as wide as the control, or at least as wide */
  width?: 'same' | 'min'
}

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

/** Where a box of w x h goes beside `a` in a window of vw x vh. Without room for all of it on either side, it takes
 *  the side with more and scrolls (`maxHeight`). */
export function placePop(a: Box, w: number, h: number, vw: number, vh: number, align: 'start' | 'end' = 'start') {
  const below = vh - MARGIN - a.bottom - GAP
  const above = a.top - GAP - MARGIN
  const up = below < h && above > below
  const maxHeight = Math.max(0, up ? above : below)
  const left = Math.max(MARGIN, Math.min(align === 'end' ? a.right - w : a.left, vw - MARGIN - w))
  return { left, top: up ? a.top - GAP - Math.min(h, maxHeight) : a.bottom + GAP, up, maxHeight }
}

/** Whether any part of the control is on screen: inside the window and every scrolling box around it. */
export function inView(el: HTMLElement): boolean {
  if (!el.isConnected) return false
  const r = el.getBoundingClientRect()
  if (!r.width && !r.height) return true // not laid out (tests)
  let [left, top, right, bottom] = [0, 0, window.innerWidth, window.innerHeight]
  for (let p: HTMLElement | null = el; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p)
    if (p !== el && s.overflow !== 'visible') {
      const b = p.getBoundingClientRect()
      left = Math.max(left, b.left)
      top = Math.max(top, b.top)
      right = Math.min(right, b.right)
      bottom = Math.min(bottom, b.bottom)
    }
    if (s.position === 'fixed') break // boxes further out do not clip it
  }
  return r.right > left && r.left < right && r.bottom > top && r.top < bottom
}

/** Places `ref` beside its control, before the first paint, and keeps it there. Without `opts` it does nothing. */
export function useAnchored(ref: RefObject<HTMLElement | null>, opts?: Anchoring, active = true) {
  const latest = useRef(opts)
  latest.current = opts
  const natural = useRef(0)
  const place = (measure: boolean) => {
    const o = latest.current
    const el = ref.current
    const anchor = o?.anchor.current
    if (!o || !el || !anchor) return
    const a = anchor.getBoundingClientRect()
    if (measure) {
      // the control's laid-out width: a dialog still growing in has its boxes scaled down
      const w = anchor.offsetWidth || a.width
      if (o.width === 'same') el.style.width = `${w}px`
      if (o.width === 'min') {
        el.style.minWidth = `${w}px`
        el.style.maxWidth = `${window.innerWidth - 2 * MARGIN}px`
      }
      // its whole height, up to the stylesheet's own limit; what is scrolled inside stays where it was
      const kept = [el, el.firstElementChild].map((s) => [s, s?.scrollTop ?? 0] as const)
      el.style.maxHeight = ''
      natural.current = el.offsetHeight
      const room = placePop(a, el.offsetWidth, natural.current, window.innerWidth, window.innerHeight, o.align).maxHeight
      if (natural.current > room) el.style.maxHeight = `${room}px`
      for (const [s, top] of kept) if (s && s.scrollTop !== top) s.scrollTop = top
    }
    const p = placePop(a, el.offsetWidth, natural.current, window.innerWidth, window.innerHeight, o.align)
    el.style.maxHeight = natural.current > p.maxHeight ? `${p.maxHeight}px` : ''
    el.style.left = `${p.left}px`
    el.style.top = `${p.top}px`
  }
  // after every render: its content may have changed (Filter's fields give way to a field's values)
  useLayoutEffect(() => {
    if (active) place(true)
  })
  const on = !!opts && active
  useEffect(() => {
    if (!on) return
    const follow = (e?: Event) => {
      if (e?.target instanceof Node && ref.current?.contains(e.target)) return // its own scrolling
      const anchor = latest.current?.anchor.current
      if (anchor && !inView(anchor)) latest.current?.onClose()
      else place(e?.type === 'resize')
    }
    window.addEventListener('scroll', follow, true)
    window.addEventListener('resize', follow)
    // the control also moves without a scroll: the sidebar folds, the panel opens, its dialog is still growing in
    let frame = 0
    const until = performance.now() + 400
    const settle = () => {
      place(false)
      if (performance.now() < until) frame = requestAnimationFrame(settle)
    }
    frame = requestAnimationFrame(settle)
    const main = document.querySelector('.app > main')
    const ro = main && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => place(false)) : null
    if (main) ro?.observe(main)
    return () => {
      window.removeEventListener('scroll', follow, true)
      window.removeEventListener('resize', follow)
      cancelAnimationFrame(frame)
      ro?.disconnect()
    }
  }, [on]) // eslint-disable-line react-hooks/exhaustive-deps
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])'
export const focusables = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)]

/** For a popover or menu that takes the focus: in when it opens, back to its control when it closes, unless the
 *  focus has already gone somewhere on purpose. */
export function usePopFocus(ref: RefObject<HTMLElement | null>, anchor: RefObject<HTMLElement | null> | undefined, leaving: boolean) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!anchor || !el) return
    if (!leaving) {
      if (!el.contains(document.activeElement)) focusables(el)[0]?.focus({ preventScroll: true })
      return
    }
    const back = () => {
      const now = document.activeElement
      if (!now || now === document.body || el.contains(now)) anchor.current?.focus({ preventScroll: true })
    }
    back()
    // a press on nothing in particular takes the focus away right after this
    const t = window.setTimeout(back)
    return () => window.clearTimeout(t)
  }, [leaving]) // eslint-disable-line react-hooks/exhaustive-deps
}
