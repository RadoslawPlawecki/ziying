/* The sidebar: seal and name, search, the main pages, the Library section (folded state kept in the
   settings), then Import and backup, Settings, the mode toggle and the source code link. Collapsed it
   shows icons with tooltips; it collapses by itself below 1100 px. */
import { useEffect, useState } from 'react'
import { api, type About, type SidebarCounts } from '../api'
import { activeItem, navItems, type NavItem } from '../nav'
import { useLabels, useSettings } from '../settings'
import { BrushMark, Seal } from './Brush'
import Icon, { GithubIcon } from './Icon'
import ModeToggle from './ModeToggle'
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

function Item({ item, active, collapsed, count }: { item: NavItem; active: boolean; collapsed: boolean; count?: number }) {
  const label = count ? `${item.label}, ${count}` : item.label
  return (
    <a href={`#${item.href}`} className={active ? 'nav-item active' : 'nav-item'} aria-current={active ? 'page' : undefined}
       title={collapsed ? `${label} (G ${item.key.toUpperCase()})` : undefined} aria-label={collapsed ? label : undefined}>
      {active && <BrushMark />}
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
        <a className="brand" href="#/" aria-label="Zìyǐng, dashboard"><Seal /><span className="nav-text brand-name">Zìyǐng</span></a>
        <button type="button" className="btn ghost icon-btn collapse-toggle" aria-expanded={!collapsed}
                aria-label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'} title={`${collapsed ? 'Expand' : 'Collapse'} the sidebar ([)`} onClick={onToggle}>
          {collapsed ? <Icon name="chevrons-right" /> : <span className="collapse-glyph" aria-hidden="true">«</span>}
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
          {!collapsed && (
            <button type="button" className="side-section-head" aria-expanded={libOpen} onClick={toggleLib}>
              <span className={`chev${libOpen ? ' open' : ''}`}><Icon name="chevron-right" size={12} /></span>Library
            </button>
          )}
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
        <div className="foot-row">
          <ModeToggle />
          {repo && (
            <a className="btn ghost icon-btn github-link" href={repo} target="_blank" rel="noopener noreferrer"
               aria-label="Source code on GitHub" title="Source code on GitHub"><GithubIcon /></a>
          )}
        </div>
      </div>
    </PatternSurface>
  )
}
