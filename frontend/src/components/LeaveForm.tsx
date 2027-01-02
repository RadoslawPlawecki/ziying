/* Leaving a full-page form (a character, a word, a place), by Esc or its back link, and saving it from the keyboard.
   Esc goes back to where the page was opened from: that list with its filters, scroll position and peek panel,
   or the page's own list when the app was opened right here. With unsaved changes every way out asks first: these two, and by the
   guard (setLeaveGuard() in App.tsx) links, G keys, the search, Back and Forward; closing the tab asks in the browser's own words. Discard
   goes where the user was going, Keep editing gives the focus back. While the form saves nothing asks: the save goes on. A list, menu
   or dialog that is open takes the Esc for itself. An answer that comes once the page was left changes nothing on the
   page shown by then: leave() goes back only from this very opening of the form (isOpen() in entry.ts). */
import { matches } from '../shortcuts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { navigate, setLeaveGuard } from '../App'
import { readEntry, useStillOpen } from '../entry'
import { pageName } from '../nav'
import { useLabels } from '../settings'
import { dialogOpen } from './DialogFrame'
import { BackLink } from './Icon'
import { Modal } from './Pickers'
import { Presence } from './Presence'
import { selectOpen } from './Select'
import { useFocusBefore } from './useFocusBefore'

/** Something over the page is open, and Esc closes that instead. */
const coveredBy = () => selectOpen() || dialogOpen() || !!document.querySelector('.peek')

type Question = { then: () => void } | null
/** "Discard changes?" and what Discard does, kept by a form that has something else to hold back while it is asked. */
export const useLeaveQuestion = () => useState<Question>(null)

/** The question alone, for a page that keeps its keys and its way back to itself (Settings on a wide screen, Needs attention); a form uses
 *  useLeaveForm(). */
export function useLeaveAsk({
  dirty,
  unsaved,
  busy = false,
  question: shared,
  onAsk,
  stays,
  at,
}: {
  dirty: boolean
  unsaved: string
  busy?: boolean
  question?: ReturnType<typeof useLeaveQuestion>
  onAsk?: () => void
  /** an address that leaves this page as it is, with what was typed (another setting of Settings) */
  stays?: (to: string) => boolean
  /** changes with the address, which takes the guard away */
  at?: unknown
}) {
  const own = useLeaveQuestion()
  const [asking, setAsking] = shared ?? own
  const focus = useFocusBefore('.page')
  const question = (then: () => void) => {
    focus.keep()
    onAsk?.()
    setAsking({ then })
  }

  // on its way out for good: the page stays drawn a little longer, but asks nothing any more
  const released = useRef(false)
  const unguard = useRef(() => {})
  const release = () => {
    released.current = true
    unguard.current()
  }
  const asks = dirty && !busy
  const guard = useRef(question)
  guard.current = question
  const staying = useRef(stays)
  staying.current = stays
  useEffect(() => {
    if (!asks || released.current) return
    unguard.current = setLeaveGuard((to, go) => {
      if (staying.current?.(to)) return true
      guard.current(() => {
        release()
        go()
      })
      return false
    })
    return unguard.current
  }, [asks, at])

  const ask = (then: () => void) => {
    if (asks) question(then)
    else then()
  }

  // at once: a frame later the focus could leave a field that is being typed in already
  const keep = () => {
    flushSync(() => setAsking(null))
    focus.giveBack()
  }
  return {
    /** leaves, or asks first */ ask,
    question,
    release,
    released: () => released.current,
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
                    setAsking(null)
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

export function useLeaveForm({
  list,
  toList = false,
  dirty,
  unsaved,
  busy = false,
  save,
  stop,
  question: shared,
  onAsk,
}: {
  /** the list the form belongs to: where leaving goes when nothing in the app led here */
  list: string
  /** Esc and the back link go to `list` wherever the page was opened from (a settings page of a phone: More) */
  toList?: boolean
  /** something would be lost, a save that still waits for its values too */
  dirty: boolean
  /** what would be lost, as a sentence */
  unsaved: string
  /** saving right now: Esc waits, and no way out asks */
  busy?: boolean
  /** Ctrl/Cmd+Enter (and Ctrl/Cmd+S); `another`: with Shift, Save and add next */
  save?: (another: boolean) => void
  /** what Esc ends instead of leaving the page (editing the spots of a place) */
  stop?: () => void
  /** the form's own useLeaveQuestion() */
  question?: ReturnType<typeof useLeaveQuestion>
  /** the question opens: another one on the page (Delete for good?) closes */
  onAsk?: () => void
}): {
  /** back to where it was opened from, unless the page was left already */
  leave: () => void
  /** is this opening of the form still the page shown? Asked after waiting for the server */
  stillOpen: () => boolean
  /** saved, and the page is about to be another one: nothing here is unsaved any more */
  release: () => void
  /** the page is on its way out, and what it still holds was given up: a field that saves itself no longer does */
  released: () => boolean
  /** another way out: asks first only when `loses` */ go: (then: () => void, loses: boolean) => void
  back: ReactNode
  dialog: ReactNode
} {
  const L = useLabels()
  const [entry] = useState(() => readEntry().from)
  const from = toList && entry !== list ? null : entry
  const { ask, question, release, released, dialog } = useLeaveAsk({ dirty, unsaved, busy, question: shared, onAsk })

  const stillOpen = useStillOpen()
  const leave = () => {
    if (!stillOpen()) return
    release()
    if (from !== null) window.history.back()
    else navigate(list)
  }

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

  return {
    leave,
    stillOpen,
    release,
    released,
    go: (then, loses) => {
      const out = () => {
        release()
        then()
      }
      if (loses) question(out)
      else out()
    },
    back: (
      <BackLink href={`#${from ?? list}`} onLeave={() => ask(leave)}>
        {pageName(from ?? list, L.t)}
      </BackLink>
    ),
    dialog,
  }
}
