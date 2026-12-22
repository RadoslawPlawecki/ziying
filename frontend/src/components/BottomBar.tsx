/* Below 760 px the sidebar gives way to a bar at the bottom of the screen (App.tsx): Dashboard, Levels, Review (a
   raised button in the centre with the number of cards due now), Library and More. Library opens a sheet with the
   five lists, More one with Needs attention (while something does), Search, Import and backup, Settings, the mode
   and Source code. A sheet is a dialog (DialogFrame: Esc closes, Tab stays inside, the focus goes back to its tab)
   that stands on the bar. The tab of the current page is marked; every target is at least 44 px; the bar keeps
   clear of the iPhone's home indicator (safe area). Hidden during a review. */
import { useEffect, useState, type ReactNode } from 'react'
import type { About, SidebarCounts } from '../api'
import { activeItem, navItems, type NavItem } from '../nav'
import { useLabels } from '../settings'
import { DialogFrame } from './DialogFrame'
import Icon, { GithubIcon } from './Icon'
import ModeToggle from './ModeToggle'
import { openReview } from './NothingToReview'
import { Presence } from './Presence'
import { loadAbout } from './Sidebar'

export { PHONE, useMedia } from './media'

type SheetId = 'library' | 'more'
const MORE_PAGES = ['attention', 'import', 'settings']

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

/** A sheet standing on the bar: its title, then rows of 44 px. */
function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return (
    <DialogFrame label={label} onClose={onClose} className="sheet" backdrop="sheet-backdrop" swipe=".sheet-grab">
      <div className="sheet-handle sheet-grab" aria-hidden="true" />
      <div className="sheet-head sheet-grab">
        <h2>{label}</h2>
        <button type="button" className="btn ghost icon-btn sheet-close" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="sheet-rows">{children}</div>
    </DialogFrame>
  )
}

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
  const count = (id: string) => (counts ? (counts as unknown as Record<string, number>)[id] : undefined)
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
        <SheetButton id="library" label="Library" icon={<Icon name="library" size={20} />} open={sheet === 'library'}
                     active={library.some((i) => i.id === active)} onOpen={toggle} />
        <SheetButton id="more" label="More" icon={<Icon name="more" size={20} />} open={sheet === 'more'} active={MORE_PAGES.includes(active)}
                     dot={attention > 0 ? `${attention} need attention` : undefined} onOpen={toggle} />
      </nav>
      <Presence>{sheet === 'library' && (
        <Sheet label="Library" onClose={close}>
          {library.map((i) => <SheetLink key={i.id} item={i} active={active === i.id} count={count(i.id)} onGo={close} />)}
        </Sheet>
      )}</Presence>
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
