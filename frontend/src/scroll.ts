/* Where the page scrolls. From 760 px up <main> is the scroll area and the window never scrolls: the sidebar, the
   side panel and the toasts stay put and only the page moves, with a thin scrollbar of its own (index.css). On a
   phone the window scrolls, as the bottom bar and the browser's own bars expect. Every reader and writer of the
   page's scroll position goes through here. */

/** <main> when it is the scroll area (its overflow set by the stylesheet), else null: the window scrolls. */
export function scroller(): HTMLElement | null {
  const m = document.querySelector<HTMLElement>('.app > main')
  if (!m) return null
  const o = getComputedStyle(m).overflowY
  return o === 'auto' || o === 'scroll' ? m : null
}

/** How far the page is scrolled down. */
export const pageScrollTop = (): number => scroller()?.scrollTop ?? window.scrollY

/** Scrolls the page to `y` at once. */
export function pageScrollTo(y: number) {
  const m = scroller()
  if (m) m.scrollTop = y
  else window.scrollTo?.(0, y)
}

/** The height of the part of the page on screen. */
export const pageViewHeight = (): number => scroller()?.clientHeight ?? window.innerHeight

/** The keys that scroll a page, for when the focus is on no element (the body): with the window still, the browser
 *  would not move <main> by itself. Space and Shift+Space a screen, Page Up and Down too, the arrows a line,
 *  Home and End to either end. Null for any other key. */
export function scrollKeyTarget(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>,
  top: number,
  view: number,
  height: number,
): number | null {
  if (e.altKey || e.ctrlKey || e.metaKey) return null
  const page = Math.max(40, view * 0.875)
  const to =
    e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)
      ? top + page
      : e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)
        ? top - page
        : e.key === 'ArrowDown'
          ? top + 40
          : e.key === 'ArrowUp'
            ? top - 40
            : e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? height
                : null
  return to === null ? null : Math.max(0, Math.min(Math.max(0, height - view), to))
}
