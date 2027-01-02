import { flushSync } from 'react-dom'
import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, animate, usePresence } from 'motion/react'
import { api, isFresh, type SidebarCounts } from './api'
import { BACK } from './connection'
import ErrorBoundary from './components/ErrorBoundary'
import { NotFoundPage } from './components/ErrorPage'
import { keptAnswer } from './keptAnswer'
import CommandSearch from './components/CommandSearch'
import Sidebar, { isNarrow, NARROW } from './components/Sidebar'
import BottomBar, { PHONE, useMedia } from './components/BottomBar'
import ToastHost from './components/Toast'
import ShortcutsDialog, { touchOnly } from './components/ShortcutsDialog'
import NothingToReviewHost, { openReview } from './components/NothingToReview'
import { installShortcuts } from './keyboard'
import { fillGifsSoon } from './mediaFill'
import { enter, hashOf, Opening, readEntry, type Entry } from './entry'
import { documentTitle, moreDepth, MORE, navItems, prefetchRoute, redirectOf, routeData, WHATS_NEW } from './nav'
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
import MorePage from './pages/More'
import LicencesPage from './pages/Licences'
import LevelsPage from './pages/Levels'
import WhatsNewPage from './pages/WhatsNew'
import { Presence } from './components/Presence'
import { EASE_IN_OUT, EASE_OUT, MOTION, prefersReducedMotion, tween } from './motion'
import { startLayoutMove } from './layoutMove'
import { pageScrollTo, pageScrollTop, scrollKeyTarget, scroller } from './scroll'
import { dialogOpen } from './components/DialogFrame'
import LibraryTabs from './components/LibraryTabs'
import { installClicks } from './clicks'
import Icon from './components/Icon'
import { useTabSwipe } from './components/useTabSwipe'

export interface Route {
  path: string
  params: URLSearchParams
  key: string
  entry: Entry
  /** counts the openings: the same address opened again has another number */
  nth: number
}
let opened = 0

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
    return { path: moved, params: new URLSearchParams(query || ''), key: entry.key, entry, nth: ++opened }
  }
  return { path: path || '/', params: new URLSearchParams(query || ''), key: entry.key, entry, nth: ++opened }
}

/** The address without the dialog it names over the page (`open`). */
function under(r: Route): string {
  const q = new URLSearchParams(r.params)
  q.delete('open')
  return `${r.path}?${q}`
}

/** Ask the sidebar to count again (after adding, deleting or answering). */
export function refreshCounts() {
  window.dispatchEvent(new Event('ziying:counts'))
}

/** Open another page, once the page on screen may be left: a guard asks before the address changes, so the history stays as it is. */
export function navigate(to: string) {
  if (window.location.hash === `#${to}`) return
  goOnce(to, () => {
    window.location.hash = to
  })
}

/** What has unsaved changes sets a guard: every way out (a link, a key, Back and Forward, closing the tab) asks it first. It returns
 *  true when leaving is fine; else it asks, and once the changes are given up it takes itself away and calls `go`, which goes where
 *  the user was going. A dialog's guard comes before the one of the page under it, which is asked next. */
export type LeaveGuard = (to: string, go: () => void) => boolean
let guards: LeaveGuard[] = []
/** Answers how to take the guard away again: this one only, never one that another page has set meanwhile. null: takes all away. */
export function setLeaveGuard(g: LeaveGuard | null): () => void {
  guards = g ? [...guards, g] : []
  return () => {
    guards = guards.filter((x) => x !== g)
  }
}
/** May the page be left for the address `to`? Asks the newest guard, if there is one; `go` goes there. */
export function canLeave(to = '/', go: () => void = () => navigate(to)): boolean {
  const guard = guards.at(-1)
  return !guard || guard(to, go)
}
/** Goes there by `way`, at once or when every guard has let it. */
function goOnce(to: string, way: () => void) {
  const go = () => {
    if (canLeave(to, go)) way()
  }
  go()
}

/** When the sidebar folds or unfolds, its width and <main>'s left edge move together, continuously, over 200 ms
 *  (the move curve): one length, --side-cur on .app, which Motion moves from wherever it is (a fold reversed
 *  midway turns round there). Folding waits 80 ms for the labels to fade out. The page follows the width as it
 *  moves, with nothing pinned, clipped or crossfaded; parts laid out in code from their width lay themselves out
 *  once (layoutMove.ts). Under reduced motion the width changes at once. */
function useSidebarMove(collapsed: boolean, appRef: React.RefObject<HTMLDivElement | null>) {
  const first = useRef(true)
  const run = useRef<{ stop: () => void; value: () => number; end: () => void } | null>(null)
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const app = appRef.current
    if (!app) return
    const cs = getComputedStyle(app)
    const px = (name: string) => parseFloat(cs.getPropertyValue(name)) || 0
    const to = collapsed ? px('--side-w-collapsed') : px('--side-w')
    const fromState = collapsed ? px('--side-w') : px('--side-w-collapsed')
    const from = run.current ? run.current.value() : fromState
    run.current?.stop()
    run.current?.end()
    run.current = null
    const set = (v: number) => app.style.setProperty('--side-cur', `${v}px`)
    if (prefersReducedMotion() || !to || from === to) {
      app.style.removeProperty('--side-cur')
      return
    }
    set(from)
    const end = startLayoutMove(
      () => set(to),
      () => set(from),
    )
    let now = from
    const controls = animate(from, to, {
      ...tween(MOTION.move, EASE_IN_OUT, collapsed && from === fromState ? 80 : 0),
      onUpdate: (v) => {
        now = v
        set(v)
      },
    })
    const mine = { stop: () => controls.stop(), value: () => now, end }
    run.current = mine
    controls.finished.then(
      () => {
        if (run.current !== mine) return
        run.current = null
        app.style.removeProperty('--side-cur')
        end()
      },
      () => {},
    )
  }, [collapsed, appRef])
}

/** The page inside <main>, one per address. A new page fades in over 120 ms, rising 4 px, while the old one fades
 *  out over it, held where it was on screen (fixed, out of the flow): they overlap, so no frame is ever empty.
 *  App waits (up to DATA_WAIT_MS) for the new page's data before it changes the address shown, so the old page
 *  stays until then. Reduced motion: an 80 ms crossfade, no rise. */
let slide: -1 | 0 | 1 = 0
/** On a phone, between More and the pages under it, the two pages slide side by side: 1 deeper (the new one comes
 *  from the right), -1 back; 0 everywhere else, the usual crossfade. */
function slideOf(from: Route, to: Route): -1 | 0 | 1 {
  const [a, b] = [moreDepth(from.path, from.params), moreDepth(to.path, to.params)]
  if (a === null || b === null || !window.matchMedia?.(PHONE).matches) return 0
  return Math.sign(b - a) as -1 | 0 | 1
}

function PageFrame({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [isPresent, safeToRemove] = usePresence()
  const entered = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const still = prefersReducedMotion()
    const dir = still ? 0 : slide
    const t = dir ? tween(MOTION.move, EASE_IN_OUT) : tween(still ? MOTION.reduced : MOTION.page, isPresent ? EASE_OUT : EASE_IN_OUT)
    if (isPresent) {
      // in (or back, when the address returns while it was leaving)
      for (const k of ['position', 'top', 'left', 'width', 'pointerEvents'] as const) el.style[k] = ''
      el.removeAttribute('inert')
      const first = !entered.current
      entered.current = true
      if (still) animate(el, { opacity: first ? [0, 1] : 1 }, t)
      else if (dir && first) animate(el, { x: [`${dir * 100}%`, '0%'] }, t)
      else animate(el, first ? { opacity: [0, 1], y: [MOTION.pageRise, 0] } : { opacity: 1, x: '0%', y: 0 }, t)
      return
    }
    // out: pinned where it is on screen (measured before the new page scrolls to its top), under the new one
    const r = el.getBoundingClientRect()
    Object.assign(el.style, { position: 'fixed', top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, pointerEvents: 'none' })
    el.setAttribute('inert', '')
    animate(el, dir ? { x: ['0%', `${dir * -100}%`] } : { opacity: 0 }, t).finished.then(
      () => safeToRemove?.(),
      () => {},
    )
  }, [isPresent]) // eslint-disable-line react-hooks/exhaustive-deps
  // the first frame of a new page: where it comes from
  const start = useRef(
    prefersReducedMotion()
      ? { opacity: 0 }
      : slide
        ? { transform: `translateX(${slide * 100}%)` }
        : { opacity: 0, transform: `translateY(${MOTION.pageRise}px)` },
  )
  return (
    <div ref={ref} className="page-frame" style={start.current}>
      {children}
    </div>
  )
}

export default function App() {
  const L = useLabels()
  const [route, setRoute] = useState<Route>(() => parseHash())
  // the sidebar follows the address at once; the page itself waits (up to DATA_WAIT_MS) for its data
  const [navPath, setNavPath] = useState(route.path)
  const pending = useRef(0)
  const shownKey = useRef(route.key)
  const shownRoute = useRef(route)
  const restoring = useRef(false)
  const staying = useRef(false) // only a dialog over the page opened or closed: it stays where it is scrolled to
  // an answer kept through a reload is sent from its review, whatever address the tab came back at
  useEffect(() => {
    const kept = keptAnswer.get()
    if (kept && parseHash().path !== '/review') window.location.replace(kept.hash)
  }, [])
  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'
  }, [])
  const [counts, setCounts] = useState<SidebarCounts | null>(null)
  const [collapsed, setCollapsed] = useState(isNarrow)
  const phone = useMedia(PHONE) // the bottom bar instead of the sidebar
  const appRef = useRef<HTMLDivElement>(null)
  const [searching, setSearching] = useState(false)
  const [showingKeys, setShowingKeys] = useState(false)
  useEffect(() => {
    let at = route.entry // the entry of the last page asked for
    enter(at)
    let refused: string | null = null // the entry it is on its way back from
    const on = (e: HashChangeEvent) => {
      const next = parseHash(hashOf(e.oldURL))
      if (next.key === at.key) {
        refused = null
        return // back after a refusal, below
      }
      if (next.key === refused) return
      const to = hashOf(e.newURL)
      const by = next.entry.n - at.n || 1 // Back: -1, Forward and a new entry: 1
      const go = () => {
        if (canLeave(to, go)) window.history.go(by)
      }
      if (!canLeave(to, go)) {
        refused = next.key
        window.history.go(-by) // stay: return to the entry of the page on screen
        return
      }
      guards = []
      at = next.entry
      enter(at)
      scrollOf.set(shownKey.current, pageScrollTop())
      flushSync(() => setNavPath(next.path)) // the highlight in this very frame, before any data is asked for
      const token = ++pending.current
      const show = () => {
        if (token !== pending.current) return // a later click won
        restoring.current = scrollOf.has(next.key)
        staying.current = over
        slide = slideOf(shownRoute.current, next)
        shownRoute.current = next
        startTransition(() => setRoute(next))
      }
      // its data in the cache and untouched by any change since: the page opens at once and refreshes itself;
      // otherwise it waits for the fresh answer (at most DATA_WAIT_MS, then its skeleton)
      const over = under(next) === under(shownRoute.current)
      const urls = routeData(next.path)
      if (over) {
        show()
        return
      }
      if (urls.length > 0 && urls.every(isFresh)) {
        void prefetchRoute(next.path)
        show()
        return
      }
      Promise.race([prefetchRoute(next.path), new Promise((r) => window.setTimeout(r, DATA_WAIT_MS))]).then(show)
    }
    const unload = (e: BeforeUnloadEvent) => {
      if (guards.length) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    // a link that nothing else has taken: asked about before it makes an entry, which would drop the ones after this page
    const click = (e: MouseEvent) => {
      if (!guards.length || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href^="#"]') : null
      if (!a || (a.target && a.target !== '_self')) return
      e.preventDefault()
      navigate(hashOf(a.href))
    }
    window.addEventListener('hashchange', on)
    window.addEventListener('beforeunload', unload)
    window.addEventListener('click', click)
    return () => {
      window.removeEventListener('click', click)
      window.removeEventListener('hashchange', on)
      window.removeEventListener('beforeunload', unload)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const loadCounts = useCallback(() => {
    api
      .get<SidebarCounts>('/api/sidebar')
      .then(setCounts)
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (route.path === '/review') return
    loadCounts()
  }, [route.path, loadCounts])
  // a new page starts at the top; Back and Forward return to where that page was left
  useLayoutEffect(() => {
    if (shownKey.current === route.key) return
    shownKey.current = route.key
    if (staying.current) {
      staying.current = restoring.current = false
      return
    }
    const y = restoring.current ? (scrollOf.get(route.key) ?? 0) : 0
    restoring.current = false
    pageScrollTo(y)
  }, [route.key])
  // the window no longer scrolls from 760 px up, so with the focus on no element the browser moves nothing on Space,
  // Page Up/Down, the arrows, Home or End: <main> takes them, a task later, unless a page's own key used them
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target
      if (e.defaultPrevented || (t !== document.body && t !== document.documentElement)) return
      window.setTimeout(() => {
        const m = scroller()
        if (e.defaultPrevented || !m || dialogOpen() || document.querySelector('.app-review')) return
        const to = scrollKeyTarget(e, m.scrollTop, m.clientHeight, m.scrollHeight)
        if (to !== null) m.scrollTop = to // at once: a virtual list placing its rows would cut a smooth scroll short
      }, 0)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  useEffect(() => {
    window.addEventListener('ziying:attention', loadCounts)
    window.addEventListener('ziying:counts', loadCounts)
    window.addEventListener(BACK, loadCounts)
    return () => {
      window.removeEventListener(BACK, loadCounts)
      window.removeEventListener('ziying:attention', loadCounts)
      window.removeEventListener('ziying:counts', loadCounts)
    }
  }, [loadCounts])
  useEffect(() => {
    const mq = window.matchMedia?.(NARROW)
    if (!mq) return
    const on = () => setCollapsed(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  useEffect(() => fillGifsSoon(), [])
  useEffect(() => installClicks(), [])
  useEffect(() => {
    document.title = documentTitle(route.path, L.t)
  }, [route.path, L])
  useEffect(
    () =>
      installShortcuts({
        disabled: () => window.location.hash.startsWith('#/review'),
        openSearch: () => setSearching(true),
        openShortcuts: () => {
          if (!touchOnly()) setShowingKeys(true)
        },
        toggleSidebar: () => setCollapsed((c) => !c),
        go: (key) => {
          const item = navItems(L.t).find((n) => n.key === key)
          if (item?.id === 'review')
            void openReview(item.href, document.querySelector<HTMLElement>('.sidebar a.nav-item[data-nav="review"], .bottom-bar [data-nav="review"]'))
          else if (item) navigate(item.href)
          return !!item
        },
      }),
    [L],
  )

  const p = route.path
  const more = phone && moreDepth(p, route.params) === 0 // More, also at Settings' own address
  const seg = p.split('/')
  const form = route.nth // a form is a new one each time it is opened, also while the same one is still fading out
  let page
  if (p === '/review') page = <ReviewPage key={form} params={route.params} />
  else if (/^\/summary\/\d+$/.test(p)) page = <SummaryPage key={seg[2]} id={Number(seg[2])} />
  else if (p === '/characters/new')
    page = <CharacterEditor key={form} id={null} prefill={route.params.get('hanzi') ?? undefined} mainReading={route.params.get('reading') === 'main'} />
  else if (/^\/characters\/\d+$/.test(p)) page = <CharacterEditor key={form} id={Number(seg[2])} />
  else if (p === '/library/characters') page = <CharactersPage params={route.params} />
  else if (/^\/words\/\d+$/.test(p)) page = <WordEditor key={form} id={Number(seg[2])} />
  else if (p === '/library/words') page = <WordsPage params={route.params} />
  else if (p === '/library/guests') page = <GuestsPage params={route.params} />
  else if (/^\/places\/\d+$/.test(p)) page = <PlaceDetail key={form} id={Number(seg[2])} />
  else if (p === '/library/places') page = <PlacesPage params={route.params} />
  else if (p === '/library/objects') page = <ObjectsPage params={route.params} />
  else if (p === '/attention') page = <NeedsAttentionPage />
  else if (p === '/import') page = <ImportPage params={route.params} />
  else if (p === '/settings/licences') page = <LicencesPage />
  else if (p === WHATS_NEW) page = <WhatsNewPage />
  else if (more) page = <MorePage params={route.params} counts={counts} />
  else if (p === '/settings' || p === MORE) page = <SettingsPage params={route.params} />
  else if (p === '/levels') page = <LevelsPage params={route.params} />
  else if (p === '/') page = <DashboardPage />
  else page = <NotFoundPage />

  // one shell for every page (never mounted again); only the page inside <main> changes, crossfading
  const review = p === '/review'
  const libraryList = /^\/library\/(characters|words|guests|places|objects)$/.exec(navPath)?.[1] ?? null
  useSidebarMove(collapsed, appRef)
  // a phone: a sideways swipe on a list moves to the next or previous list (useTabSwipe.ts); the page follows the finger
  const mainRef = useRef<HTMLElement>(null)
  const lists = navItems(L.t).filter((i) => i.library)
  const listAt = lists.findIndex((i) => i.id === libraryList)
  useTabSwipe(
    mainRef,
    phone && listAt >= 0,
    (dir) => {
      const to = lists[listAt + dir]
      if (to) navigate(to.href)
      return false
    },
    (dir) => !!lists[listAt + dir],
    () => mainRef.current?.querySelector<HTMLElement>('.page-frame:not([inert])') ?? null,
  )
  return (
    <div ref={appRef} className={`app${collapsed ? ' side-collapsed' : ''}${review ? ' app-review' : ''}${phone ? ' app-phone' : ''}`}>
      {!phone && <Sidebar path={navPath} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} counts={counts} onSearch={() => setSearching(true)} />}
      {phone && !review && <BottomBar path={navPath} counts={counts} />}
      <main ref={mainRef}>
        {phone && libraryList && <LibraryTabs active={libraryList} counts={counts} />}
        <AnimatePresence>
          <PageFrame key={more ? MORE : p}>
            {/* a phone: the global search at the top right of every page's header (not in a review) */}
            {phone && !review && (
              <button type="button" className="btn ghost icon-btn page-search" aria-label="Search" onClick={() => setSearching(true)}>
                <Icon name="search" size={20} />
              </button>
            )}
            <Opening.Provider value={route.entry}>
              <ErrorBoundary at={route.key}>{page}</ErrorBoundary>
            </Opening.Provider>
          </PageFrame>
        </AnimatePresence>
      </main>
      <Presence>{searching && <CommandSearch onClose={() => setSearching(false)} onShortcuts={() => setShowingKeys(true)} />}</Presence>
      <Presence>{showingKeys && <ShortcutsDialog onClose={() => setShowingKeys(false)} />}</Presence>
      <ToastHost />
      <NothingToReviewHost />
    </div>
  )
}
