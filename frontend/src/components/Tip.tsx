/* A custom tooltip that stays in view. It sits above its anchor, centred; it moves sideways to stay inside
   `bounds` (a chart's own box), the window and never over the sidebar, and flips below the anchor when there
   is no room above. `beside`: on one line right of its anchor, where that fits (between two fields). Fixed, on <body> (a portal), so no tile covers it or cuts it off. */
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

const MARGIN = 8
const GAP = 6

export interface TipBox {
  left: number
  top: number
  below: boolean
  beside?: boolean
}

/** Where a tooltip of size w x h goes for an anchor rect, kept inside the horizontal limits and the window. */
export function placeTip(anchor: DOMRect, w: number, h: number, limits: { left: number; right: number }, viewH: number): TipBox {
  const lo = limits.left
  const hi = Math.max(lo, limits.right - w)
  const left = Math.min(hi, Math.max(lo, anchor.left + anchor.width / 2 - w / 2))
  const above = anchor.top - GAP - h
  const below = above < MARGIN && anchor.bottom + GAP + h <= viewH - MARGIN
  return { left, top: below ? anchor.bottom + GAP : Math.max(MARGIN, above), below }
}

/** The horizontal room a tooltip has: the bounds element (when given), the window, right of the sidebar. */
export function tipLimits(bounds?: Element | null): { left: number; right: number } {
  const vw = document.documentElement.clientWidth || window.innerWidth
  let left = MARGIN
  let right = vw - MARGIN
  const side = document.querySelector('.app:not(.app-review) > .sidebar')
  if (side) left = Math.max(left, side.getBoundingClientRect().right + MARGIN)
  if (bounds) {
    const r = bounds.getBoundingClientRect()
    left = Math.max(left, r.left)
    right = Math.min(right, r.right)
  }
  return { left, right }
}

export default function Tip({
  anchor,
  bounds,
  beside = false,
  id,
  children,
}: {
  anchor: HTMLElement | null
  bounds?: RefObject<HTMLElement | null>
  beside?: boolean
  id: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<TipBox | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !anchor) return
    const place = () => {
      const a = anchor.getBoundingClientRect(),
        limits = tipLimits(bounds?.current)
      if (beside) {
        el.classList.add('is-beside') // one line, to be measured
        const line = el.getBoundingClientRect()
        if (a.right + MARGIN + line.width <= limits.right) {
          setBox({ left: a.right + MARGIN, top: a.top + (a.height - line.height) / 2, below: false, beside: true })
          return
        }
        el.classList.remove('is-beside')
      }
      const r = el.getBoundingClientRect()
      setBox(placeTip(a, r.width, r.height, limits, window.innerHeight))
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [anchor, bounds, beside, children])
  if (!anchor) return null
  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      className={`float-tip${box?.below ? ' below' : ''}${box?.beside ? ' is-beside' : ''}`}
      style={box ? { left: box.left, top: box.top } : { left: 0, top: 0, visibility: 'hidden' }}
    >
      {children}
    </div>,
    document.body,
  )
}
