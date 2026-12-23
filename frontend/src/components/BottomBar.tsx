/* Below 760 px the sidebar gives way to a bar at the bottom of the screen (App.tsx): Dashboard, Levels, Review (a
   raised button in the centre with the number of cards due now), Library and More. Library opens the list used last
   (Characters at first; the lists' tab strip, LibraryTabs.tsx, moves between them), More a sheet with Needs attention
   (while something does), Search, Import and backup, Settings, the mode and Source code. The sheet is a dialog
   (DialogFrame: Esc closes, Tab stays inside, the focus goes back to its tab) that stands on the bar. The tab of the current page is marked; every target is at least 44 px; the bar keeps
   clear of the iPhone's home indicator (safe area). Hidden during a review. */
import { useEffect, useState, type ReactNode } from 'react'
import type { About, SidebarCounts } from '../api'
import { activeItem, navItems, type NavItem } from '../nav'
import { useLabels } from '../settings'
import Icon, { GithubIcon } from './Icon'
import ModeToggle from './ModeToggle'
import { openReview } from './NothingToReview'
import { Presence } from './Presence'
import { loadAbout } from './Sidebar'
import Sheet from './Sheet'

export { PHONE, useMedia } from './media'

type SheetId = 'more'
const MORE_PAGES = ['attention', 'import', 'settings']
/** The list the Library tab opens: the one used last. */
const LAST_LIST = 'ziying:last-list'
const lastList = (ids: string[]) => { const v = localStorage.getItem(LAST_LIST); return v && ids.includes(v) ? v : 'characters' }

function Tab({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <a href={`#${item.href}`} className={`bar-tab${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} data-nav={item.id}>
      <Icon name={item.icon} size={20} />
      <span className="bar-label">{item.label}</span>
    </a>
  )
}

function SheetButton({ id, label, icon, active, open, dot, onOpen }: {
  id: SheetId; label: string; icon: ReactNode; active: boolean; open: boolean; dot?: string; onOpen: (id: SheetId) => void
}) {
  return (
    <button type="button" className={`bar-tab${active ? ' active' : ''}`} aria-haspopup="dialog" aria-expanded={open}
            aria-label={dot ? `${label}, ${dot}` : label} onClick={() => onOpen(id)}>
      <span className="bar-icon">{icon}{dot && <span className="bar-dot" aria-hidden="true" />}</span>
      <span className="bar-label" aria-hidden="true">{label}</span>
    </button>
  )
}

/** A row of a sheet: a page, with its count. */
function SheetLink({ item, active, count, onGo }: { item: NavItem; active: boolean; count?: number; onGo: () => void }) {
  return (
    <a href={`#${item.href}`} className={`nav-item sheet-row${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} onClick={onGo}>
      <Icon name={item.icon} />
      <span className="nav-text">{item.label}</span>
      {!!count && <span className="nav-count">{count}</span>}
    </a>
  )
}

export default function BottomBar({ path, counts, onSearch }: { path: string; counts: SidebarCounts | null; onSearch: () => void }) {
  const L = useLabels()
  const [sheet, setSheet] = useState<SheetId | null>(null)
  const [about, setAbout] = useState<About | null>(null)
  useEffect(() => { loadAbout().then(setAbout) }, [])
  useEffect(() => { setSheet(null) }, [path]) // a page opened: the sheet has done its work
  const items = navItems(L.t)
  const by = Object.fromEntries(items.map((i) => [i.id, i]))
  const active = activeItem(path)
  const library = items.filter((i) => i.library)
  const onLibrary = library.some((i) => i.id === active)
  useEffect(() => { if (onLibrary) localStorage.setItem(LAST_LIST, active) }, [onLibrary, active])
  const libraryTab: NavItem = { ...by[onLibrary ? active : lastList(library.map((i) => i.id))], id: 'library', label: 'Library', icon: 'library' }
  const due = counts?.due ?? 0
  const attention = counts?.attention ?? 0
  const close = () => setSheet(null)
  const toggle = (id: SheetId) => setSheet((s) => (s === id ? null : id))
  const attentionItem: NavItem = { id: 'attention', href: '/attention', icon: 'attention', label: 'Needs attention', key: '' }

  return (
    <>
      <nav className="bottom-bar" aria-label="Main">
        <Tab item={by.dashboard} active={active === 'dashboard'} />
        <Tab item={by.levels} active={active === 'levels'} />
        <a href={`#${by.review.href}`} className={`bar-review${active === 'review' ? ' active' : ''}`} data-nav="review"
           aria-label={due ? `Review, ${due} due` : 'Review'}
           onClick={(e) => {
             if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return
             e.preventDefault()
             void openReview(by.review.href, e.currentTarget)
           }}>
          <Icon name="review" size={24} />
          {due > 0 && <span className="bar-badge" aria-hidden="true">{due > 999 ? '999+' : due}</span>}
        </a>
        <Tab item={libraryTab} active={onLibrary} />
        <SheetButton id="more" label="More" icon={<Icon name="more" size={20} />} open={sheet === 'more'} active={MORE_PAGES.includes(active)}
                     dot={attention > 0 ? `${attention} need attention` : undefined} onOpen={toggle} />
      </nav>
      <Presence>{sheet === 'more' && (
        <Sheet label="More" onClose={close}>
          {attention > 0 && <SheetLink item={attentionItem} active={active === 'attention'} count={attention} onGo={close} />}
          <button type="button" className="nav-item sheet-row" onClick={() => { close(); onSearch() }}>
            <Icon name="search" /><span className="nav-text">Search</span>
          </button>
          <SheetLink item={by.import} active={active === 'import'} onGo={close} />
          <SheetLink item={by.settings} active={active === 'settings'} onGo={close} />
          <ModeToggle />
          {about?.repository_url && (
            <a className="nav-item sheet-row github-link" href={about.repository_url} target="_blank" rel="noopener noreferrer"
               aria-label="Source code on GitHub (opens in a new tab)">
              <GithubIcon /><span className="nav-text">Source code</span>
            </a>
          )}
        </Sheet>
      )}</Presence>
    </>
  )
}
