import { useEffect, useState } from 'react'
import { api } from './api'
import { inCards, lastCardsTab } from './components/CardsNav'
import UiIcon from './components/Icon'
import ModeToggle from './components/ModeToggle'
import PatternSurface from './components/PatternSurface'
import ToastHost from './components/Toast'
import DashboardPage from './pages/Dashboard'
import ReviewPage from './pages/Review'
import SummaryPage from './pages/Summary'
import CharactersPage from './pages/Characters'
import WordsPage, { WordEditor } from './pages/Words'
import CharacterEditor from './pages/CharacterEditor'
import GuestsPage from './pages/Guests'
import PlacesPage, { PlaceDetail } from './pages/Places'
import ObjectsPage from './pages/Objects'
import NeedsAttentionPage from './pages/NeedsAttention'
import ImportPage from './pages/ImportExport'
import SettingsPage from './pages/Settings'
import LicencesPage from './pages/Licences'
import LevelsPage from './pages/Levels'

export interface Route { path: string; params: URLSearchParams }

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#/, '') || '/'
  const [path, query] = raw.split('?')
  return { path: path || '/', params: new URLSearchParams(query || '') }
}

export function navigate(to: string) {
  window.location.hash = to
}

/** A page with unsaved changes sets a guard: leaving it (any link, Back, closing the tab) asks first.
 *  The guard returns true when leaving is fine. */
let leaveGuard: (() => boolean) | null = null
export function setLeaveGuard(g: (() => boolean) | null) { leaveGuard = g }
/** May the current page be left? Asks the guard, if there is one. */
export function canLeave(): boolean { return !leaveGuard || leaveGuard() }

/** Simple line icons (currentColor), shown alone when the sidebar is collapsed. */
const ICONS: Record<string, string> = {
  dashboard: 'M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z',
  levels: 'M4 20h4V10H4zm6 0h4V4h-4zm6 0h4v-7h-4z',
  cards: 'M8 3h11a1 1 0 0 1 1 1v13M5 7h10a1 1 0 0 1 1 1v12H5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z',
  attention: 'M12 3 2 21h20zm0 6v6m0 2v2',
  import: 'M12 3v12m0 0-4-4m4 4 4-4M4 17v4h16v-4',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm9 4-2-1 .5-2.5-2-2L15 7l-1-2h-4L9 7l-2.5-.5-2 2L5 11l-2 1 2 1-.5 2.5 2 2L9 17l1 2h4l1-2 2.5.5 2-2L19 13z',
}

function Icon({ name }: { name: string }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

const narrow = () => window.matchMedia?.('(max-width: 900px)').matches ?? false

export function Sidebar({ route, attention }: { route: Route; attention: number }) {
  const [collapsed, setCollapsed] = useState(narrow)
  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 900px)')
    if (!mq) return
    const on = () => setCollapsed(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  const items: [string, string, string][] = [
    ['/', 'Dashboard', 'dashboard'],
    ['/levels', 'Levels', 'levels'],
    [lastCardsTab(), 'Cards', 'cards'],
    ...(attention > 0 ? [['/attention', `Needs attention (${attention})`, 'attention'] as [string, string, string]] : []),
    ['/import', 'Import and backup', 'import'],
    ['/settings', 'Settings', 'settings'],
  ]
  const active = (to: string) =>
    to === '/' ? route.path === '/' || route.path.startsWith('/summary') : inCards(to) ? inCards(route.path) : route.path.startsWith(to)
  return (
    <PatternSurface as="aside" fade="right" className={`sidebar${collapsed ? ' collapsed' : ''}`}>
      <div className="sidebar-head">
        <a className="brand" href="#/" aria-label="Ziying, dashboard">
          <span className="brand-mark" lang="zh-CN">字影</span><span className="nav-text">Ziying</span>
        </a>
        <button className="btn ghost icon-btn collapse-toggle" aria-expanded={!collapsed} aria-label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}
                onClick={() => setCollapsed((c) => !c)}>
          <UiIcon name={collapsed ? 'chevrons-right' : 'chevrons-left'} />
        </button>
      </div>
      <nav aria-label="Main">
        {items.map(([to, label, icon]) => (
          <a key={to} href={`#${to}`} className={active(to) ? 'active' : ''} aria-current={active(to) ? 'page' : undefined}
             title={collapsed ? label : undefined}>
            <Icon name={icon} />
            <span className="nav-text">{label}</span>
          </a>
        ))}
      </nav>
      <div className="sidebar-foot"><ModeToggle /></div>
    </PatternSurface>
  )
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash)
  const [attention, setAttention] = useState(0)
  useEffect(() => {
    const on = (e: HashChangeEvent) => {
      if (!canLeave()) {
        window.history.replaceState(null, '', e.oldURL) // stay: put the old address back without a new hashchange
        return
      }
      leaveGuard = null
      setRoute(parseHash())
    }
    const unload = (e: BeforeUnloadEvent) => { if (leaveGuard) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('hashchange', on)
    window.addEventListener('beforeunload', unload)
    return () => { window.removeEventListener('hashchange', on); window.removeEventListener('beforeunload', unload) }
  }, [])
  useEffect(() => {
    if (route.path === '/review') return
    api.get<{ total: number }>('/api/needs-attention').then((r) => setAttention(r.total)).catch(() => {})
    window.scrollTo?.(0, 0)
  }, [route.path])
  useEffect(() => {
    const on = () => { api.get<{ total: number }>('/api/needs-attention').then((r) => setAttention(r.total)).catch(() => {}) }
    window.addEventListener('ziying:attention', on)
    return () => window.removeEventListener('ziying:attention', on)
  }, [])

  const p = route.path
  const seg = p.split('/')
  let page
  if (p === '/review') page = <ReviewPage params={route.params} />
  else if (p.startsWith('/summary/')) page = <SummaryPage id={Number(seg[2])} />
  else if (p === '/characters/new') page = <CharacterEditor id={null} prefill={route.params.get('hanzi') ?? undefined} />
  else if (p.startsWith('/characters/')) page = <CharacterEditor id={Number(seg[2])} />
  else if (p === '/characters') page = <CharactersPage params={route.params} />
  else if (p === '/words/new') page = <WordEditor id={null} />
  else if (p.startsWith('/words/')) page = <WordEditor id={Number(seg[2])} />
  else if (p === '/words') page = <WordsPage />
  else if (p === '/guests') page = <GuestsPage />
  else if (p.startsWith('/places/')) page = <PlaceDetail id={Number(seg[2])} />
  else if (p === '/places') page = <PlacesPage />
  else if (p === '/objects') page = <ObjectsPage />
  else if (p === '/attention') page = <NeedsAttentionPage />
  else if (p === '/import') page = <ImportPage />
  else if (p === '/settings/licences') page = <LicencesPage />
  else if (p === '/settings') page = <SettingsPage />
  else if (p === '/levels') page = <LevelsPage />
  else page = <DashboardPage />

  if (p === '/review') return <div className="app app-review"><main>{page}</main></div>
  return (
    <div className="app">
      <Sidebar route={route} attention={attention} />
      <main>{page}</main>
      <ToastHost />
    </div>
  )
}
