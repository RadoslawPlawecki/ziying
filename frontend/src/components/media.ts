/* Media queries the components follow. A module of its own: list, peek panel and bar all read it, and BottomBar.tsx
   sits on the App import cycle (CLAUDE.md, Known pitfalls). */
import { useSyncExternalStore } from 'react'

/** Phone widths: the bottom bar instead of the sidebar (index.css uses the same width). */
export const PHONE = '(max-width: 759px)'

/** Whether a media query matches, followed as it changes. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (on) => {
      const mq = window.matchMedia?.(query)
      mq?.addEventListener?.('change', on)
      return () => mq?.removeEventListener?.('change', on)
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  )
}
