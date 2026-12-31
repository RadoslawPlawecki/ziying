/* The sidebar: the logo (字影 and the name) and the collapse button, search, the main pages, the Library section
   (folded state kept in the settings), then Import and backup, Settings, the mode (Light, Dark, System) and
   What's new with the installed version, all rows of the same kind. Collapsed it shows icons with tooltips, and the collapse button becomes the logo:
   字 alone, turning into » on hover or keyboard focus. It is one button in both states, so the focus stays on it
   after toggling. It collapses by itself below 1100 px. Every row keeps its icon at the same x in both states, so
   folding only narrows it (index.css). */
import { useEffect, useRef, useState } from 'react'
import { api, type About, type SidebarCounts } from '../api'
import { BACK } from '../connection'
import { activeItem, navItems, prefetchRoute, WHATS_NEW, type NavItem } from '../nav'
import { useLabels, useSettings } from '../settings'
import { noteStart, useHasNews } from '../whatsNew'
import Icon from './Icon'
import ModeToggle from './ModeToggle'
import { openReview } from './NothingToReview'
import PatternSurface from './PatternSurface'
import TipButton, { useTip, withTip } from './TipButton'

export const NARROW = '(max-width: 1099px)'
export const isNarrow = () => window.matchMedia?.(NARROW).matches ?? false

/** The version and the repository link, read once per app start. */
let aboutCache: Promise<About | null> | null = null
export function loadAbout(): Promise<About | null> {
  aboutCache ??= api
    .get<About>('/api/about')
    .then((a) => {
      noteStart(a.version)
      return a
    })
    .catch(() => {
      aboutCache = null // a server that was down is asked again next time
      return null
    })
  return aboutCache
}
export function resetAboutCache() {
  aboutCache = null
}
/** The same for a component; read again when a stopped server is back, as it may have been updated meanwhile. */
export function useAbout(): { about: About | null; failed: boolean } {
  const [state, setState] = useState<{ about: About | null; failed: boolean }>({ about: null, failed: false })
  useEffect(() => {
    let live = true
    const load = () => {
      loadAbout().then((a) => {
        if (live) setState((s) => ({ about: a ?? s.about, failed: !a }))
      })
    }
    const again = () => {
      resetAboutCache()
      load()
    }
    load()
    window.addEventListener(BACK, again)
    return () => {
      live = false
      window.removeEventListener(BACK, again)
    }
  }, [])
  return state
}

/** Hovering a link for 100 ms loads its page's data ahead (pages read it from the cache, api.ts). */
function usePrefetch(href: string) {
  const timer = useRef<number | undefined>(undefined)
  const start = () => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => prefetchRoute(href), 100)
  }
  const stop = () => window.clearTimeout(timer.current)
  useEffect(() => stop, [])
  return { onMouseEnter: start, onMouseLeave: stop, onFocus: start, onBlur: stop }
}

function Item({ item, active, collapsed, count }: { item: NavItem; active: boolean; collapsed: boolean; count?: number }) {
  const label = count ? `${item.label}, ${count}` : item.label
  const prefetch = usePrefetch(item.href)
  const tip = useTip(collapsed ? `${label}${item.key ? ` (G ${item.key.toUpperCase()})` : ''}` : null, { beside: true })
  return (
    <>
      <a
        href={`#${item.href}`}
        className={active ? 'nav-item active' : 'nav-item'}
        aria-current={active ? 'page' : undefined}
        data-nav={item.id}
        onClick={
          item.id === 'review'
            ? (e) => {
                // nothing to review: stay here and say when the next card is due (a new tab still opens the page)
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return
                e.preventDefault()
                void openReview(item.href, e.currentTarget)
              }
            : undefined
        }
        aria-label={collapsed ? label : undefined}
        {...withTip(prefetch, tip.props)}
      >
        <Icon name={item.icon} />
        <span className="nav-text">{item.label}</span>
        {!!count && <span className="nav-count">{count}</span>}
      </a>
      {tip.node}
    </>
  )
}

/** The last row: What's new, the installed version where Library has its counts; a dot before it after an update, until the
 *  page is opened (folded: at the icon's corner). */
function NewsItem({ version, active, collapsed }: { version?: string; active: boolean; collapsed: boolean }) {
  const news = useHasNews(version)
  const tip = useTip(collapsed ? `What’s new${version ? `, ${version}` : ''}` : null, { beside: true })
  return (
    <>
      <a
        href={`#${WHATS_NEW}`}
        className={`nav-item news-item${active ? ' active' : ''}`}
        data-nav="whats-new"
        aria-current={active ? 'page' : undefined}
        aria-label={`What’s new${version ? `, version ${version}` : ''}${news ? ', new changes' : ''}`}
        {...tip.props}
      >
        <Icon name="history" />
        <span className="nav-text">What’s new</span>
        {news && <span className="news-dot" aria-hidden="true" />}
        {version && <span className="nav-count">{version}</span>}
      </a>
      {tip.node}
    </>
  )
}

export default function Sidebar({
  path,
  collapsed,
  onToggle,
  counts,
  onSearch,
}: {
  path: string
  collapsed: boolean
  onToggle: () => void
  counts: SidebarCounts | null
  onSearch: () => void
}) {
  const L = useLabels()
  const { settings, save } = useSettings()
  const { about } = useAbout()
  const [libOpenLocal, setLibOpenLocal] = useState<boolean | null>(null)
  const libOpen = libOpenLocal ?? settings?.sidebar_library_open ?? true
  const toggleLib = () => {
    const next = !libOpen
    setLibOpenLocal(next)
    save({ sidebar_library_open: next })
      .catch(() => {})
      .finally(() => setLibOpenLocal(null))
  }
  const items = navItems(L.t)
  const by = Object.fromEntries(items.map((i) => [i.id, i]))
  const active = activeItem(path)
  const count = (id: string) => (counts ? (counts as unknown as Record<string, number>)[id] : undefined)
  const library = items.filter((i) => i.library)
  const libActive = library.some((i) => i.id === active)

  return (
    <PatternSurface as="aside" className={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label="Sidebar">
      <div className="sidebar-head">
        <a className="brand" href="#/" aria-label="Zìyǐng, dashboard" tabIndex={collapsed ? -1 : undefined} aria-hidden={collapsed || undefined}>
          <span className="brand-mark" lang="zh-CN">
            字影
          </span>
          <span className="brand-name">Zìyǐng</span>
        </a>
        <TipButton
          className="collapse-toggle side-icon-btn"
          aria-expanded={!collapsed}
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          tip={`${collapsed ? 'Expand' : 'Collapse'} sidebar\u2002[`}
          beside
        >
          <span className="tog-mark" lang="zh-CN" aria-hidden="true">
            字
          </span>
          <span className="tog-chev" aria-hidden="true">
            <Icon name={collapsed ? 'chevrons-right' : 'chevrons-left'} />
          </span>
        </TipButton>
      </div>
      <TipButton className="side-search" onClick={onSearch} tip={collapsed ? 'Search (/)' : null} beside aria-label="Search">
        <Icon name="search" />
        <span className="nav-text key-label">Search…</span>
        <kbd className="nav-text">/</kbd>
      </TipButton>
      <nav aria-label="Main" className="side-nav">
        <Item item={by.dashboard} active={active === 'dashboard'} collapsed={collapsed} />
        <Item item={by.review} active={active === 'review'} collapsed={collapsed} count={count('due')} />
        <Item item={by.levels} active={active === 'levels'} collapsed={collapsed} />
        {!!counts?.attention && (
          <Item
            item={{ id: 'attention', href: '/attention', icon: 'attention', label: 'Needs attention', key: '' }}
            active={active === 'attention'}
            collapsed={collapsed}
            count={counts.attention}
          />
        )}
        <div className="side-section">
          {/* kept in both states (its label fades) so the rows below do not move up or down */}
          <button
            type="button"
            className="side-section-head"
            aria-expanded={libOpen}
            onClick={toggleLib}
            tabIndex={collapsed ? -1 : undefined}
            aria-hidden={collapsed || undefined}
          >
            <span className={`chev${libOpen ? ' open' : ''}`}>
              <Icon name="chevron-right" size={12} />
            </span>
            <span className="nav-text">Library</span>
          </button>
          {(collapsed || libOpen || libActive) && (
            <div className="side-section-items">
              {library
                .filter((i) => collapsed || libOpen || i.id === active)
                .map((i) => (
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
        <NewsItem version={about?.version} active={active === 'whats-new'} collapsed={collapsed} />
      </div>
    </PatternSurface>
  )
}
