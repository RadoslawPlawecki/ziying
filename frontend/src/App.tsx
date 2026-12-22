import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, isFresh, type SidebarCounts } from './api'
import CommandSearch from './components/CommandSearch'
import Sidebar, { isNarrow, NARROW } from './components/Sidebar'
import BottomBar, { PHONE, useMedia } from './components/BottomBar'
import ToastHost from './components/Toast'
import ShortcutsDialog, { touchOnly } from './components/ShortcutsDialog'
import NothingToReviewHost, { openReview } from './components/NothingToReview'
import { installShortcuts } from './keyboard'
import { enter, hashOf, readEntry, type Entry } from './entry'
import { documentTitle, navItems, prefetchRoute, redirectOf, routeData } from './nav'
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
import { Presence } from './components/Presence'

export interface Route { path: string; params: URLSearchParams; key: string; entry: Entry }

/** Where each history entry was scrolled to, for Back. */
const scrollOf = new Map<string, number>()

/** Wait at most this long for a page's data before showing it with placeholders. */
export const DATA_WAIT_MS = 300

/** The page of the address now; `from`: the address that led to it. */
function parseHash(from: string | null = null): Route {
  const raw = window.location.hash.replace(/^#/, '') || '/'
  const [path, query] = raw.split('?')
  const moved = redirectOf(path || '/')
  const entry = readEntry(from)
  if (moved) {
    // an old address (the Cards tabs): show the library page and put its address in place, query and all
    window.history?.replaceState?.(window.history.state, '', `#${moved}${query ? `?${query}` : ''}`)
    return { path: moved, params: new URLSearchParams(query || ''), key: entry.key, entry }
  }
  return { path: path || '/', params: new URLSearchParams(query || ''), key: entry.key, entry }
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

/** When the sidebar folds or unfolds, its width and <main>'s left edge move together over 200 ms (one animated
 *  length on .app, --side-cur; folding waits 80 ms for the labels to fade). The page's layout keeps the width it
 *  had until that ends (it only shifts; what sticks out is clipped), so nothing reflows mid-animation; then it
 *  takes the new width once, under a 120 ms crossfade (a view transition where the browser has them). */
function useFoldReflow(collapsed: boolean, main: React.RefObject<HTMLElement | null>) {
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return }
    const el = main.current
    const app = el?.parentElement
    const frame = el?.querySelector<HTMLElement>(':scope > .page-frame')
    if (!el || !app || !frame || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    // the width has not started to move yet: this is still the old one
    frame.style.width = `${frame.getBoundingClientRect().width}px`
    el.classList.add('is-folding')
    // once only: a late end of the previous fold must not undo this one
    let done = false
    const settle = () => {
      frame.style.width = ''
      el.classList.remove('is-folding')
    }
    const onEnd = (e: TransitionEvent) => { if (e.target === app && e.propertyName === '--side-cur') release() }
    const release = () => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      app.removeEventListener('transitionend', onEnd)
      app.removeEventListener('transitioncancel', onEnd)
      const doc = document as Document & { startViewTransition?: (f: () => void) => unknown }
      if (doc.startViewTransition && frame.isConnected) doc.startViewTransition(settle)
      else settle()
    }
    // the transition of --side-cur (getAnimations starts it now, delay included): release when it has run,
    // also when it is cancelled
    const move = app.getAnimations?.()?.find((a) => (a as CSSTransition).transitionProperty === '--side-cur')
    move?.finished.then(release, release)
    app.addEventListener('transitionend', onEnd)
    app.addEventListener('transitioncancel', onEnd)
    // no transition (narrow window, review): release at once; else a safety net if no end ever comes
    const timer = window.setTimeout(release, move ? 5000 : 0)
    return () => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      app.removeEventListener('transitionend', onEnd)
      app.removeEventListener('transitioncancel', onEnd)
      settle()
    }
  }, [collapsed, main])
}

export default function App() {
  const L = useLabels()
  const [route, setRoute] = useState<Route>(() => parseHash())
  // the sidebar follows the address at once; the page itself waits (up to DATA_WAIT_MS) for its data
  const [navPath, setNavPath] = useState(route.path)
  const pending = useRef(0)
  const shownKey = useRef(route.key)
  const restoring = useRef(false)
  useEffect(() => { if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual' }, [])
  const [counts, setCounts] = useState<SidebarCounts | null>(null)
  const [collapsed, setCollapsed] = useState(isNarrow)
  const phone = useMedia(PHONE) // the bottom bar instead of the sidebar
  const mainRef = useRef<HTMLElement>(null)
  const [searching, setSearching] = useState(false)
  const [showingKeys, setShowingKeys] = useState(false)
  useEffect(() => {
    let at = route.entry // the entry of the last page asked for
    enter(at)
    const on = (e: HashChangeEvent) => {
      const next = parseHash(hashOf(e.oldURL))
      if (next.key === at.key) return // back after a refusal, below
      if (!canLeave()) {
        window.history.go(at.n - next.entry.n || -1) // stay: return to the entry of the page on screen
        return
      }
      leaveGuard = null
      at = next.entry
      enter(at)
      scrollOf.set(shownKey.current, window.scrollY)
      setNavPath(next.path)
      const token = ++pending.current
      const show = () => {
        if (token !== pending.current) return // a later click won
        restoring.current = scrollOf.has(next.key)
        startTransition(() => setRoute(next))
      }
      // its data in the cache and untouched by any change since: the page opens at once and refreshes itself;
      // otherwise it waits for the fresh answer (at most DATA_WAIT_MS, then its skeleton)
      const urls = routeData(next.path)
      if (urls.length > 0 && urls.every(isFresh)) { void prefetchRoute(next.path); show(); return }
      Promise.race([prefetchRoute(next.path), new Promise((r) => window.setTimeout(r, DATA_WAIT_MS))]).then(show)
    }
    const unload = (e: BeforeUnloadEvent) => { if (leaveGuard) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('hashchange', on)
    window.addEventListener('beforeunload', unload)
    return () => { window.removeEventListener('hashchange', on); window.removeEventListener('beforeunload', unload) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const loadCounts = useCallback(() => { api.get<SidebarCounts>('/api/sidebar').then(setCounts).catch(() => {}) }, [])
  useEffect(() => {
    if (route.path === '/review') return
    loadCounts()
  }, [route.path, loadCounts])
  // a new page starts at the top; Back and Forward return to where that page was left
  useLayoutEffect(() => {
    if (shownKey.current === route.key) return
    shownKey.current = route.key
    const y = restoring.current ? scrollOf.get(route.key) ?? 0 : 0
    restoring.current = false
    window.scrollTo?.(0, y)
  }, [route.key])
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
    openShortcuts: () => { if (!touchOnly()) setShowingKeys(true) },
    toggleSidebar: () => setCollapsed((c) => !c),
    go: (key) => {
      const item = navItems(L.t).find((n) => n.key === key)
      if (item?.id === 'review') void openReview(item.href, document.querySelector<HTMLElement>('.sidebar a.nav-item[data-nav="review"], .bottom-bar [data-nav="review"]'))
      else if (item) navigate(item.href)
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
  else if (p === '/levels') page = <LevelsPage params={route.params} />
  else page = <DashboardPage />

  // one shell for every page (never mounted again); only the page inside <main> changes, fading in
  const review = p === '/review'
  useFoldReflow(collapsed, mainRef)
  return (
    <div className={`app${collapsed ? ' side-collapsed' : ''}${review ? ' app-review' : ''}${phone ? ' app-phone' : ''}`}>
      {!phone && <Sidebar path={navPath} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} counts={counts} onSearch={() => setSearching(true)} />}
      {phone && !review && <BottomBar path={navPath} counts={counts} onSearch={() => setSearching(true)} />}
      <main ref={mainRef}>
        <div className="page-frame" key={p}>{page}</div>
      </main>
      <Presence>{searching && <CommandSearch onClose={() => setSearching(false)} onShortcuts={() => setShowingKeys(true)} />}</Presence>
      <Presence>{showingKeys && <ShortcutsDialog onClose={() => setShowingKeys(false)} />}</Presence>
      <ToastHost />
      <NothingToReviewHost />
    </div>
  )
}
