import { useCallback, useEffect, useState } from 'react'
import { api, type SidebarCounts } from './api'
import CommandSearch from './components/CommandSearch'
import Sidebar, { isNarrow, NARROW } from './components/Sidebar'
import ToastHost from './components/Toast'
import { installShortcuts } from './keyboard'
import { documentTitle, navItems, redirectOf } from './nav'
import { useLabels } from './settings'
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
  const moved = redirectOf(path || '/')
  if (moved) {
    // an old address (the Cards tabs): show the library page and put its address in place, query and all
    window.history?.replaceState?.(null, '', `#${moved}${query ? `?${query}` : ''}`)
    return { path: moved, params: new URLSearchParams(query || '') }
  }
  return { path: path || '/', params: new URLSearchParams(query || '') }
}

/** Ask the sidebar to count again (after adding, deleting or answering). */
export function refreshCounts() { window.dispatchEvent(new Event('ziying:counts')) }

export function navigate(to: string) {
  window.location.hash = to
}

/** A page with unsaved changes sets a guard: leaving it (any link, Back, closing the tab) asks first.
 *  The guard returns true when leaving is fine. */
let leaveGuard: (() => boolean) | null = null
export function setLeaveGuard(g: (() => boolean) | null) { leaveGuard = g }
/** May the current page be left? Asks the guard, if there is one. */
export function canLeave(): boolean { return !leaveGuard || leaveGuard() }

export default function App() {
  const L = useLabels()
  const [route, setRoute] = useState<Route>(parseHash)
  const [counts, setCounts] = useState<SidebarCounts | null>(null)
  const [collapsed, setCollapsed] = useState(isNarrow)
  const [searching, setSearching] = useState(false)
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
  const loadCounts = useCallback(() => { api.get<SidebarCounts>('/api/sidebar').then(setCounts).catch(() => {}) }, [])
  useEffect(() => {
    if (route.path === '/review') return
    loadCounts()
    window.scrollTo?.(0, 0)
  }, [route.path, loadCounts])
  useEffect(() => {
    window.addEventListener('ziying:attention', loadCounts)
    window.addEventListener('ziying:counts', loadCounts)
    return () => { window.removeEventListener('ziying:attention', loadCounts); window.removeEventListener('ziying:counts', loadCounts) }
  }, [loadCounts])
  useEffect(() => {
    const mq = window.matchMedia?.(NARROW)
    if (!mq) return
    const on = () => setCollapsed(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  useEffect(() => { document.title = documentTitle(route.path, L.t) }, [route.path, L])
  useEffect(() => installShortcuts({
    disabled: () => window.location.hash.startsWith('#/review'),
    openSearch: () => setSearching(true),
    toggleSidebar: () => setCollapsed((c) => !c),
    go: (key) => {
      const item = navItems(L.t).find((n) => n.key === key)
      if (item) navigate(item.href)
      return !!item
    },
  }), [L])

  const p = route.path
  const seg = p.split('/')
  let page
  if (p === '/review') page = <ReviewPage params={route.params} />
  else if (p.startsWith('/summary/')) page = <SummaryPage id={Number(seg[2])} />
  else if (p === '/characters/new') page = <CharacterEditor id={null} prefill={route.params.get('hanzi') ?? undefined} />
  else if (p.startsWith('/characters/')) page = <CharacterEditor id={Number(seg[2])} />
  else if (p === '/library/characters') page = <CharactersPage params={route.params} />
  else if (p === '/words/new') page = <WordEditor id={null} />
  else if (p.startsWith('/words/')) page = <WordEditor id={Number(seg[2])} />
  else if (p === '/library/words') page = <WordsPage params={route.params} />
  else if (p === '/library/guests') page = <GuestsPage params={route.params} />
  else if (p.startsWith('/places/')) page = <PlaceDetail id={Number(seg[2])} />
  else if (p === '/library/places') page = <PlacesPage params={route.params} />
  else if (p === '/library/objects') page = <ObjectsPage params={route.params} />
  else if (p === '/attention') page = <NeedsAttentionPage />
  else if (p === '/import') page = <ImportPage />
  else if (p === '/settings/licences') page = <LicencesPage />
  else if (p === '/settings') page = <SettingsPage />
  else if (p === '/levels') page = <LevelsPage />
  else page = <DashboardPage />

  if (p === '/review') return <div className="app app-review"><main>{page}</main></div>
  return (
    <div className={collapsed ? 'app side-collapsed' : 'app'}>
      <Sidebar path={p} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} counts={counts} onSearch={() => setSearching(true)} />
      <main>{page}</main>
      {searching && <CommandSearch onClose={() => setSearching(false)} />}
      <ToastHost />
    </div>
  )
}
