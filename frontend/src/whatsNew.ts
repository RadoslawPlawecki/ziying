/* Which versions are new to this browser: the version it last saw on the What's new page, kept in its own storage (a phone
   and a computer each have theirs). The first start only notes the installed version, so nothing is new then; after an
   update a dot stands beside the version until the page is opened. */
import { useCallback, useSyncExternalStore } from 'react'
import { compareVersions } from './changelog'

export const SEEN_KEY = 'ziying:seen-version'
const CHANGED = 'ziying:seen-version'
const NUMBER = /^\d+(\.\d+)*$/

export function seenVersion(): string | null {
  try {
    const v = localStorage.getItem(SEEN_KEY)
    return v && NUMBER.test(v) ? v : null
  } catch {
    return null
  }
}
export function markSeen(version: string) {
  if (!NUMBER.test(version)) return
  try {
    localStorage.setItem(SEEN_KEY, version)
  } catch {
    /* no storage: nothing is ever new */
  }
  window.dispatchEvent(new Event(CHANGED))
}
/** The app started with this version: on the very first start it is the one to compare with later. */
export function noteStart(version: string) {
  if (!seenVersion()) markSeen(version)
}

/** Released after `seen`, and not newer than what is installed. */
export const isNew = (version: string, seen: string | null, installed: string) =>
  !!seen && NUMBER.test(version) && compareVersions(version, seen) > 0 && compareVersions(version, installed) <= 0

/** True after an update, until the What's new page is opened. */
export function useHasNews(installed: string | undefined): boolean {
  const seen = useSyncExternalStore(
    useCallback((on: () => void) => {
      window.addEventListener(CHANGED, on)
      window.addEventListener('storage', on)
      return () => {
        window.removeEventListener(CHANGED, on)
        window.removeEventListener('storage', on)
      }
    }, []),
    seenVersion,
  )
  return !!installed && isNew(installed, seen, installed)
}
