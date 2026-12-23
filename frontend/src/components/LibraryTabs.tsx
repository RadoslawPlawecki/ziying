/* Phones: a strip of tabs across the top of a page, each with an optional count: the five library lists (App.tsx shows
   it above the page, so it stays put while one list gives way to another) and the sections of Settings. It stays at
   the top while the page scrolls (sticky), scrolls sideways when the labels do not fit, and brings the current tab
   into view. A swipe on the content moves to the next or previous tab (useTabSwipe.ts). */
import { useLayoutEffect, useRef } from 'react'
import type { SidebarCounts } from '../api'
import { formatNumber } from '../format'
import { navItems } from '../nav'
import { useLabels } from '../settings'

export interface Tab { id: string; label: string; href?: string; count?: number }

/** The strip: links (`href`, the current one `aria-current="page"`) or buttons (`onSelect`, the current one pressed). */
export function TabStrip({ label, tabs, active, onSelect }: { label: string; tabs: Tab[]; active: string; onSelect?: (id: string) => void }) {
  const strip = useRef<HTMLElement>(null)
  // the current tab in view, by the strip's own scroll (scrollIntoView would move the page too)
  useLayoutEffect(() => {
    const s = strip.current, a = s?.querySelector<HTMLElement>('.lib-tab.active')
    if (!s || !a) return
    const left = a.offsetLeft - s.offsetLeft, right = left + a.offsetWidth
    if (left < s.scrollLeft) s.scrollLeft = left
    else if (right > s.scrollLeft + s.clientWidth) s.scrollLeft = right - s.clientWidth
  }, [active])
  return (
    <nav ref={strip} className="lib-tabs" aria-label={label}>
      {tabs.map((t) => {
        const on = t.id === active
        const inner = <>{t.label}{t.count != null && <span className="count-chip lib-tab-count">{formatNumber(t.count)}</span>}</>
        return t.href
          ? <a key={t.id} href={t.href} className={`lib-tab${on ? ' active' : ''}`} aria-current={on ? 'page' : undefined}>{inner}</a>
          : <button key={t.id} type="button" className={`lib-tab${on ? ' active' : ''}`} aria-pressed={on} onClick={() => onSelect?.(t.id)}>{inner}</button>
      })}
    </nav>
  )
}

/** The library's lists, in the order of the sidebar. */
export function libraryTabs(L: ReturnType<typeof useLabels>, counts: SidebarCounts | null): Tab[] {
  return navItems(L.t).filter((i) => i.library).map((i) => ({
    id: i.id, label: i.label, href: `#${i.href}`,
    count: counts ? (counts as unknown as Record<string, number>)[i.id] : undefined,
  }))
}

export default function LibraryTabs({ active, counts }: { active: string; counts: SidebarCounts | null }) {
  const L = useLabels()
  return <TabStrip label="Library" tabs={libraryTabs(L, counts)} active={active} />
}
