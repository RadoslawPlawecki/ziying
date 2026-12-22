/* Swipe down to close a bottom sheet (phones): a touch or pen drag that starts on the sheet's handle or header (never
   in its body, so scrolling there is never taken over) moves the sheet with the finger, downwards only. Let go past
   30 % of its height, or flicked down fast, it closes; otherwise it springs back. Esc and the close button still
   close it. Mouse drags are left alone. */
import { useEffect, type RefObject } from 'react'
import { prefersReducedMotion } from '../motion'

export const SWIPE_CLOSE_SHARE = 0.3
/** px per ms: a flick this fast closes whatever the distance */
export const SWIPE_FLICK = 0.5

export function useSwipeDismiss(panel: RefObject<HTMLElement | null>, handleSelector: string, onClose: () => void, enabled = true) {
  useEffect(() => {
    const el = panel.current
    if (!el || !enabled) return
    let start: { id: number; y: number } | null = null
    let dy = 0
    let samples: { t: number; y: number }[] = []

    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || start) return
      const target = e.target as HTMLElement
      if (!target.closest(handleSelector) || target.closest('button, a, input, textarea, [role="button"]')) return
      start = { id: e.pointerId, y: e.clientY }
      dy = 0
      samples = [{ t: e.timeStamp, y: e.clientY }]
      el.style.transition = 'none'
      try { el.setPointerCapture?.(e.pointerId) } catch { /* a pointer the browser no longer tracks */ }
    }
    const move = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return
      dy = Math.max(0, e.clientY - start.y)
      el.style.transform = `translateY(${dy}px)`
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
      const still = prefersReducedMotion()
      if (dy > height * SWIPE_CLOSE_SHARE || speed > SWIPE_FLICK) {
        // out the way it was going, from where the finger left it
        el.style.transition = still ? 'none' : 'transform 160ms ease-in'
        el.style.transform = 'translateY(100%)'
        onClose()
      } else {
        el.style.transition = still ? 'none' : 'transform 220ms cubic-bezier(0.34, 1.4, 0.64, 1)'
        el.style.transform = ''
        const clear = () => { el.style.transition = '' }
        if (still) clear()
        else el.addEventListener('transitionend', clear, { once: true })
      }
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
