/* A dialog with something unsaved: the ways out it does not see (a link, a key, the browser's Back, closing the tab) are refused and asked
   about in its footer (DiscardFoot.tsx), as its own Cancel and Esc are. Discard then goes where the user was going. */
import { useEffect, useRef } from 'react'
import { setLeaveGuard } from '../App'

/** `unsaved`: not while it saves, the save goes on. `ask`: opens the question; Discard runs what it is given. Answers how to take the guard
 *  away: this one only, an answer may come once another page has set one. It stays away while the dialog closes, and until something else
 *  is typed. */
export function useDialogGuard(unsaved: boolean, ask: (then: () => void) => void): () => void {
  const now = useRef(ask)
  now.current = ask
  const release = useRef(() => {})
  const released = useRef(false)
  const unguard = () => {
    released.current = true
    release.current()
  }
  useEffect(() => {
    if (!unsaved) {
      released.current = false
      return
    }
    if (released.current) return
    release.current = setLeaveGuard((_to, go) => {
      now.current(() => {
        unguard()
        go()
      })
      return false
    })
    return release.current
  }, [unsaved])
  return unguard
}
