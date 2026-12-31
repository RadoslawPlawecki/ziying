/* Phones: a strip of tabs across the top of the five library lists, each with its count (App.tsx shows it above the
   page, so it stays put while one list gives way to another). It stays at the top while the page scrolls (sticky), scrolls sideways when the labels do not fit, and brings the current tab
   into view. A swipe on the content moves to the next or previous tab (useTabSwipe.ts). */
import { useLayoutEffect, useRef } from 'react'
import type { SidebarCounts } from '../api'
import { formatNumber } from '../format'
import { navItems } from '../nav'
import { useLabels } from '../settings'

export interface Tab {
  id: string
  label: string
  href: string
  count?: number
}

/** The strip: links, the current one `aria-current="page"`. */
export function TabStrip({ label, tabs, active }: { label: string; tabs: Tab[]; active: string }) {
  const strip = useRef<HTMLElement>(null)
  // the current tab in view, by the strip's own scroll (scrollIntoView would move the page too): when it changes, and again as the
  // tabs get wider (the counts and the font come later), unless the strip was scrolled by hand since
  const put = useRef(0)
  const byHand = useRef(false)
  useLayoutEffect(() => {
    const s = strip.current
    if (!s) return
    byHand.current = false
    const show = () => {
      const a = s.querySelector<HTMLElement>('.lib-tab.active')
      if (!a || byHand.current) return
      const left = a.offsetLeft - s.offsetLeft,
        right = left + a.offsetWidth
      if (left < s.scrollLeft) s.scrollLeft = left
      else if (right > s.scrollLeft + s.clientWidth) s.scrollLeft = right - s.clientWidth
      put.current = s.scrollLeft
    }
    show()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(show)
    for (const t of s.children) ro.observe(t)
    return () => ro.disconnect()
  }, [active, tabs.length])
  return (
    <nav
      ref={strip}
      className="lib-tabs"
      aria-label={label}
      onScroll={(e) => {
        if (Math.abs(e.currentTarget.scrollLeft - put.current) > 1) byHand.current = true
      }}
    >
      {tabs.map((t) => {
        const on = t.id === active
        const inner = (
          <>
            {t.label}
            {t.count != null && <span className="count-chip lib-tab-count">{formatNumber(t.count)}</span>}
          </>
        )
        return (
          <a key={t.id} href={t.href} className={`lib-tab${on ? ' active' : ''}`} aria-current={on ? 'page' : undefined}>
            {inner}
          </a>
        )
      })}
    </nav>
  )
}

/** The library's lists, in the order of the sidebar. */
export function libraryTabs(L: ReturnType<typeof useLabels>, counts: SidebarCounts | null): Tab[] {
  return navItems(L.t)
    .filter((i) => i.library)
    .map((i) => ({
      id: i.id,
      label: i.label,
      href: `#${i.href}`,
      count: counts ? (counts as unknown as Record<string, number>)[i.id] : undefined,
    }))
}

export default function LibraryTabs({ active, counts }: { active: string; counts: SidebarCounts | null }) {
  const L = useLabels()
  return <TabStrip label="Library" tabs={libraryTabs(L, counts)} active={active} />
}
