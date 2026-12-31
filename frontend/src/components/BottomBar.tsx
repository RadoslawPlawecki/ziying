/* Below 760 px the sidebar gives way to a bar at the bottom of the screen (App.tsx): Dashboard, Levels, Review (a
   raised button in the centre with the number of cards due now), Library and More. Library opens the list used last
   (Characters at first; the lists' tab strip, LibraryTabs.tsx, moves between them), More the page of the same name
   (pages/More.tsx: the settings, Import and backup, Source code), with a dot while something needs attention. The tab
   of the current page is marked, More on every page under it; every target is at least 44 px; the bar keeps clear of
   the iPhone's home indicator (safe area). Hidden during a review. */
import { useEffect } from 'react'
import type { SidebarCounts } from '../api'
import { activeItem, MORE, navItems, type NavItem } from '../nav'
import { useLabels } from '../settings'
import Icon from './Icon'
import { openReview } from './NothingToReview'

export { PHONE, useMedia } from './media'

const MORE_PAGES = ['attention', 'import', 'settings', 'whats-new']
/** The list the Library tab opens: the one used last. */
const LAST_LIST = 'ziying:last-list'
const lastList = (ids: string[]) => {
  const v = localStorage.getItem(LAST_LIST)
  return v && ids.includes(v) ? v : 'characters'
}

function Tab({ item, active, dot }: { item: NavItem; active: boolean; dot?: string }) {
  return (
    <a
      href={`#${item.href}`}
      className={`bar-tab${active ? ' active' : ''}`}
      aria-current={active ? 'page' : undefined}
      data-nav={item.id}
      aria-label={dot ? `${item.label}, ${dot}` : undefined}
    >
      <span className="bar-icon">
        <Icon name={item.icon} size={20} />
        {dot && <span className="bar-dot" aria-hidden="true" />}
      </span>
      <span className="bar-label">{item.label}</span>
    </a>
  )
}

export default function BottomBar({ path, counts }: { path: string; counts: SidebarCounts | null }) {
  const L = useLabels()
  const items = navItems(L.t)
  const by = Object.fromEntries(items.map((i) => [i.id, i]))
  const active = activeItem(path)
  const library = items.filter((i) => i.library)
  const onLibrary = library.some((i) => i.id === active)
  useEffect(() => {
    if (onLibrary) localStorage.setItem(LAST_LIST, active)
  }, [onLibrary, active])
  const libraryTab: NavItem = { ...by[onLibrary ? active : lastList(library.map((i) => i.id))], id: 'library', label: 'Library', icon: 'library' }
  const due = counts?.due ?? 0
  const attention = counts?.attention ?? 0
  const more: NavItem = { id: 'more', href: MORE, icon: 'more', label: 'More', key: '' }

  return (
    <nav className="bottom-bar" aria-label="Main">
      <Tab item={by.dashboard} active={active === 'dashboard'} />
      <Tab item={by.levels} active={active === 'levels'} />
      <a
        href={`#${by.review.href}`}
        className={`bar-review${active === 'review' ? ' active' : ''}`}
        data-nav="review"
        aria-label={due ? `Review, ${due} due` : 'Review'}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return
          e.preventDefault()
          void openReview(by.review.href, e.currentTarget)
        }}
      >
        <Icon name="review" size={24} />
        {due > 0 && (
          <span className="bar-badge" aria-hidden="true">
            {due > 999 ? '999+' : due}
          </span>
        )}
      </a>
      <Tab item={libraryTab} active={onLibrary} />
      <Tab item={more} active={MORE_PAGES.includes(active)} dot={attention > 0 ? `${attention} need attention` : undefined} />
    </nav>
  )
}
