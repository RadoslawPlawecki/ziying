/* Leaving a full-page form (a character, a word, a place), by Esc or its back link, and saving it from the keyboard.
   Esc goes back to where the page was opened from: that list with its filters, scroll position and peek panel,
   or the page's own list when the app was opened right here. With unsaved changes it asks first. A list, menu
   or dialog that is open takes the Esc for itself. An answer that comes once the page was left changes nothing on the
   page shown by then: leave() goes back only from this very opening of the form (isOpen() in entry.ts). */
import { matches } from '../shortcuts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { navigate, setLeaveGuard } from '../App'
import { readEntry, useStillOpen } from '../entry'
import { pageName } from '../nav'
import { useLabels } from '../settings'
import { dialogOpen } from './DialogFrame'
import { BackLink } from './Icon'
import { Modal } from './Pickers'
import { Presence } from './Presence'
import { selectOpen } from './Select'

/** Something over the page is open, and Esc closes that instead. */
const coveredBy = () => selectOpen() || dialogOpen() || !!document.querySelector('.peek')

export function useLeaveForm({
  list,
  always = false,
  dirty,
  unsaved,
  busy = false,
  save,
  stop,
}: {
  /** the list the form belongs to: where leaving goes when nothing in the app led here */
  list: string
  /** leaving goes to `list` wherever the page was opened from, and any other way out (a link, the browser's Back) asks
   *  about unsaved changes too (a settings page of a phone) */
  always?: boolean
  dirty: boolean
  /** what would be lost, as a sentence */
  unsaved: string
  /** saving right now: Esc waits */
  busy?: boolean
  /** Ctrl/Cmd+Enter (and Ctrl/Cmd+S); `another`: with Shift, Save and add next */
  save?: (another: boolean) => void
  /** what Esc ends instead of leaving the page (editing the spots of a place) */
  stop?: () => void
}): {
  /** back to where it was opened from, unless the page was left already */
  leave: () => void
  /** is this opening of the form still the page shown? Asked after waiting for the server */
  stillOpen: () => boolean
  /** another way out: asks first only when `loses` */ go: (then: () => void, loses: boolean) => void
  back: ReactNode
  dialog: ReactNode
} {
  const L = useLabels()
  const [entry] = useState(() => readEntry().from)
  const from = always && entry !== list ? null : entry
  const [asking, setAsking] = useState<{ then: () => void } | null>(null)

  const stillOpen = useStillOpen()
  const leave = () => {
    if (!stillOpen()) return
    setLeaveGuard(null)
    if (from !== null) window.history.back()
    else navigate(list)
  }
  const ask = (then: () => void) => {
    if (dirty) setAsking({ then })
    else then()
  }

  // a way out the page does not see: refused, asked about, and taken once the changes are given up
  useEffect(() => {
    if (!always || !dirty) return
    return setLeaveGuard((to) => {
      setAsking({
        then: () => {
          if (to === undefined || to === list) leave()
          else {
            setLeaveGuard(null)
            navigate(to)
          }
        },
      })
      return false
    })
  }, [always, dirty]) // eslint-disable-line react-hooks/exhaustive-deps

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey || busy) return
    const mod = e.ctrlKey || e.metaKey
    if (matches(e, 'close') && !e.shiftKey) {
      if (coveredBy()) return
      e.preventDefault()
      ask(stop ?? leave)
    } else if (save && (matches(e, 'submit') || matches(e, 'submitAnother') || (mod && e.key.toLowerCase() === 's'))) {
      e.preventDefault()
      if (!dialogOpen()) save(e.key === 'Enter' && e.shiftKey)
    }
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const keep = () => setAsking(null)
  return {
    leave,
    stillOpen,
    go: (then, loses) => {
      if (loses) setAsking({ then })
      else then()
    },
    back: (
      <BackLink href={`#${from ?? list}`} onLeave={() => ask(leave)}>
        {pageName(from ?? list, L.t)}
      </BackLink>
    ),
    dialog: (
      <Presence>
        {asking && (
          <Modal
            title="Discard changes?"
            size="confirm"
            onClose={keep}
            footer={
              <>
                <span className="spacer" />
                <button type="button" className="btn" autoFocus onClick={keep}>
                  Keep editing
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    keep()
                    asking.then()
                  }}
                >
                  Discard
                </button>
              </>
            }
          >
            <p>{unsaved}</p>
          </Modal>
        )}
      </Presence>
    ),
  }
}
