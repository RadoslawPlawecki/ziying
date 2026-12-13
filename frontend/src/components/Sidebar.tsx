/* The sidebar: the logo (字影 and the name) and the collapse button, search, the main pages, the Library section
   (folded state kept in the settings), then Import and backup, Settings, the mode (Light, Dark, System) and
   Source code, all rows of the same kind. Collapsed it shows icons with tooltips, and the collapse button becomes the logo:
   字 alone, turning into » on hover or keyboard focus. It is one button in both states, so the focus stays on it
   after toggling. It collapses by itself below 1100 px. Every row keeps its icon at the same x in both states, so
   folding only narrows it (index.css). */
import { useEffect, useRef, useState } from 'react'
import { api, type About, type SidebarCounts } from '../api'
import { activeItem, navItems, prefetchRoute, type NavItem } from '../nav'
import { useLabels, useSettings } from '../settings'
import Icon, { GithubIcon } from './Icon'
import ModeToggle from './ModeToggle'
import { openReview } from './NothingToReview'
import PatternSurface from './PatternSurface'

export const NARROW = '(max-width: 1099px)'
export const isNarrow = () => window.matchMedia?.(NARROW).matches ?? false

/** The repository link, read once per app start. */
let aboutCache: Promise<About | null> | null = null
export function loadAbout(): Promise<About | null> {
  aboutCache ??= api.get<About>('/api/about').catch(() => null)
  return aboutCache
}
export function resetAboutCache() { aboutCache = null }

/** Hovering a link for 100 ms loads its page's data ahead (pages read it from the cache, api.ts). */
function usePrefetch(href: string) {
  const timer = useRef<number | undefined>(undefined)
  const start = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => prefetchRoute(href), 100) }
  const stop = () => window.clearTimeout(timer.current)
  useEffect(() => stop, [])
  return { onMouseEnter: start, onMouseLeave: stop, onFocus: start, onBlur: stop }
}

function Item({ item, active, collapsed, count }: { item: NavItem; active: boolean; collapsed: boolean; count?: number }) {
  const label = count ? `${item.label}, ${count}` : item.label
  const prefetch = usePrefetch(item.href)
  return (
    <a href={`#${item.href}`} className={active ? 'nav-item active' : 'nav-item'} aria-current={active ? 'page' : undefined} data-nav={item.id}
       onClick={item.id === 'review' ? (e) => {
         // nothing to review: stay here and say when the next card is due (a new tab still opens the page)
         if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return
         e.preventDefault()
         void openReview(item.href, e.currentTarget)
       } : undefined}
       title={collapsed ? `${label}${item.key ? ` (G ${item.key.toUpperCase()})` : ''}` : undefined} aria-label={collapsed ? label : undefined}
       {...prefetch}>
      <Icon name={item.icon} />
      <span className="nav-text">{item.label}</span>
      {!!count && <span className="nav-count">{count}</span>}
    </a>
  )
}

export default function Sidebar({ path, collapsed, onToggle, counts, onSearch }: {
  path: string; collapsed: boolean; onToggle: () => void; counts: SidebarCounts | null; onSearch: () => void
}) {
  const L = useLabels()
  const { settings, save } = useSettings()
  const [about, setAbout] = useState<About | null>(null)
  useEffect(() => { loadAbout().then(setAbout) }, [])
  const [libOpenLocal, setLibOpenLocal] = useState<boolean | null>(null)
  const libOpen = libOpenLocal ?? settings?.sidebar_library_open ?? true
  const toggleLib = () => {
    const next = !libOpen
    setLibOpenLocal(next)
    save({ sidebar_library_open: next }).catch(() => {}).finally(() => setLibOpenLocal(null))
  }
  const items = navItems(L.t)
  const by = Object.fromEntries(items.map((i) => [i.id, i]))
  const active = activeItem(path)
  const count = (id: string) => (counts ? (counts as unknown as Record<string, number>)[id] : undefined)
  const library = items.filter((i) => i.library)
  const libActive = library.some((i) => i.id === active)
  const repo = about?.repository_url

  return (
    <PatternSurface as="aside" className={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label="Sidebar">
      <div className="sidebar-head">
        <a className="brand" href="#/" aria-label="Zìyǐng, dashboard" tabIndex={collapsed ? -1 : undefined} aria-hidden={collapsed || undefined}>
          <span className="brand-mark" lang="zh-CN">字影</span><span className="brand-name">Zìyǐng</span>
        </a>
        <button type="button" className="collapse-toggle side-icon-btn" aria-expanded={!collapsed} onClick={onToggle}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={`${collapsed ? 'Expand' : 'Collapse'} sidebar  [`}>
          <span className="tog-mark" lang="zh-CN" aria-hidden="true">字</span>
          <span className="tog-chev" aria-hidden="true"><Icon name={collapsed ? 'chevrons-right' : 'chevrons-left'} /></span>
        </button>
      </div>
      <button type="button" className="side-search" onClick={onSearch} title={collapsed ? 'Search (/)' : undefined} aria-label="Search">
        <Icon name="search" /><span className="nav-text">Search…</span><kbd className="nav-text">/</kbd>
      </button>
      <nav aria-label="Main" className="side-nav">
        <Item item={by.dashboard} active={active === 'dashboard'} collapsed={collapsed} />
        <Item item={by.review} active={active === 'review'} collapsed={collapsed} count={count('due')} />
        <Item item={by.levels} active={active === 'levels'} collapsed={collapsed} />
        {!!counts?.attention && (
          <Item item={{ id: 'attention', href: '/attention', icon: 'attention', label: 'Needs attention', key: '' }}
                active={active === 'attention'} collapsed={collapsed} count={counts.attention} />
        )}
        <div className="side-section">
          {/* kept in both states (its label fades) so the rows below do not move up or down */}
          <button type="button" className="side-section-head" aria-expanded={libOpen} onClick={toggleLib} tabIndex={collapsed ? -1 : undefined}
                  aria-hidden={collapsed || undefined}>
            <span className={`chev${libOpen ? ' open' : ''}`}><Icon name="chevron-right" size={12} /></span><span className="nav-text">Library</span>
          </button>
          {(collapsed || libOpen || libActive) && (
            <div className="side-section-items">
              {library.filter((i) => collapsed || libOpen || i.id === active).map((i) => (
                <Item key={i.id} item={i} active={active === i.id} collapsed={collapsed} count={count(i.id)} />
              ))}
            </div>
          )}
        </div>
      </nav>
      <div className="sidebar-foot">
        <Item item={by.import} active={active === 'import'} collapsed={collapsed} />
        <Item item={by.settings} active={active === 'settings'} collapsed={collapsed} />
        <ModeToggle collapsed={collapsed} />
        {repo && (
          <a className="nav-item github-link" href={repo} target="_blank" rel="noopener noreferrer"
             aria-label="Source code on GitHub (opens in a new tab)" title={collapsed ? 'Source code' : 'Source code on GitHub'}>
            <GithubIcon /><span className="nav-text">Source code</span>
          </a>
        )}
      </div>
    </PatternSurface>
  )
}
