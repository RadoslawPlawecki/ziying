/* The browser's history entries as the app knows them. Each gets a key (in history.state), so Back can bring back
   where a page was scrolled to and the peek panel it had open, its place in the app's own history, and the
   address it was opened from: a form page goes back there (components/LeaveForm.tsx). */

export interface Entry {
  key: string
  /** its place among the entries made by the app: 0 is the page the app was opened on */
  n: number
  /** the address (after the #) of the page that led here; null when the app was opened on this one */
  from: string | null
}

let current: Entry | null = null
let replacing = false

/** The entry on screen now; a new one is written down first. `from`: the address being left for it. */
export function readEntry(from: string | null = null): Entry {
  const st = window.history?.state as Partial<Entry> | null
  if (st?.key) return { key: st.key, n: st.n ?? 0, from: st.from ?? null }
  const next = !current || from === null ? { n: 0, from: null }
    : replacing ? { n: current.n, from: current.from }
      : { n: current.n + 1, from }
  replacing = false
  const entry = { key: Math.random().toString(36).slice(2, 10), ...next }
  window.history?.replaceState?.({ ...(st ?? {}), ...entry }, '', window.location.href)
  return entry
}

/** The page of this entry is shown from now on. */
export function enter(e: Entry) { current = e }

/** Open `to` in place of the page on screen: going back from it leads to where that page was opened from. */
export function replaceWith(to: string) {
  if (window.location.hash === `#${to}`) return
  replacing = true
  window.location.replace(`#${to}`)
}

/** The address after the # of a full one. */
export const hashOf = (url: string) => new URL(url, window.location.href).hash.replace(/^#/, '') || '/'
