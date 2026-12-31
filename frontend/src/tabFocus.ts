/* The drawing area takes the focus while something is drawn in it, so that D and C act at once, and the browser would then draw its
   focus ring around it (after a key press it does so for a click too). The ring is for the Tab key alone: `ringProps` marks the
   element (data-ring, index.css) when Tab brought the focus there, until it is clicked or left. */
import type { FocusEvent, PointerEvent } from 'react'

let tabbed = false
if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (e) => {
      tabbed = e.key === 'Tab'
    },
    true,
  )
  window.addEventListener(
    'pointerdown',
    () => {
      tabbed = false
    },
    true,
  )
}

export const ringProps = {
  onFocus: (e: FocusEvent<HTMLElement>) => {
    e.currentTarget.toggleAttribute('data-ring', tabbed)
  },
  onBlur: (e: FocusEvent<HTMLElement>) => {
    e.currentTarget.removeAttribute('data-ring')
  },
  onPointerDownCapture: (e: PointerEvent<HTMLElement>) => {
    e.currentTarget.removeAttribute('data-ring')
  },
}
