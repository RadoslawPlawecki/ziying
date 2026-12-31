/* Swipe down to close a bottom sheet (phones): a touch or pen drag that starts on the sheet's handle or header (never
   in its body, so scrolling there is never taken over) moves the sheet with the finger, directly, with no tween.
   Pulled up past where it rests, it stretches less and less (a rubber band). Let go past 30 % of its height, or
   flicked down fast, it closes: <Presence> moves it out from where the finger left it (Presence.tsx, `slide-y`);
   otherwise it settles back over 200 ms (the move curve, no bounce). Esc and the close button still close it.
   Mouse drags are left alone. The sheet moves through Motion, so a drag, a settle and the close all go on from
   where the sheet is. */
import { animate } from 'motion/react'
import { useEffect, type RefObject } from 'react'
import { EASE_IN_OUT, MOTION, prefersReducedMotion, tween } from '../motion'

export const SWIPE_CLOSE_SHARE = 0.3
/** px per ms: a flick this fast closes whatever the distance */
export const SWIPE_FLICK = 0.5
/** how stiff the rubber band is: the share of a pull upwards the sheet follows at first */
const RUBBER = 0.55

/** Where a sheet pulled up by `d` px sits (above its rest, so negative): ever less of the pull, never past `h`. */
export function rubberBand(d: number, h: number): number {
  return -((d * h * RUBBER) / (h + RUBBER * d))
}

export function useSwipeDismiss(panel: RefObject<HTMLElement | null>, handleSelector: string, onClose: () => void, enabled = true) {
  useEffect(() => {
    const el = panel.current
    if (!el || !enabled) return
    let start: { id: number; y: number } | null = null
    let dy = 0
    let samples: { t: number; y: number }[] = []
    const place = (y: number) => {
      animate(el, { y }, { duration: 0 })
    }

    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || start) return
      const target = e.target as HTMLElement
      if (!target.closest(handleSelector) || target.closest('button, a, input, textarea, [contenteditable="true"], [role="button"]')) return
      start = { id: e.pointerId, y: e.clientY }
      dy = 0
      samples = [{ t: e.timeStamp, y: e.clientY }]
      try {
        el.setPointerCapture?.(e.pointerId)
      } catch {
        /* a pointer the browser no longer tracks */
      }
    }
    const move = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return
      dy = e.clientY - start.y
      place(dy >= 0 ? dy : rubberBand(-dy, el.getBoundingClientRect().height || 1))
      samples.push({ t: e.timeStamp, y: e.clientY })
      samples = samples.filter((s) => e.timeStamp - s.t <= 100)
      e.preventDefault()
    }
    const up = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return
      start = null
      const first = samples[0]
      const last = samples[samples.length - 1]
      const speed = first && last && last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0
      const height = el.getBoundingClientRect().height || 1
      if (dy > height * SWIPE_CLOSE_SHARE || speed > SWIPE_FLICK) onClose() // out from here (Presence)
      else animate(el, { y: 0 }, prefersReducedMotion() ? { duration: 0 } : tween(MOTION.move, EASE_IN_OUT))
      dy = 0
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
  }, [panel, handleSelector, onClose, enabled])
}
