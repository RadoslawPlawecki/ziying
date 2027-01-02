/* Where the focus was before a question came over a form ("Discard changes?"), to give it back on Keep editing: the field that was typed
   in, also when a press on a link or a key's dialog (the search) has taken the focus since. */
import { useEffect, useRef } from 'react'
import { inDialog } from './DialogFrame'

/** `form`: what the fields are in. `own`: the form is a dialog itself: a field in a dialog counts, nothing outside the form does, and the
 *  first field takes the focus where there is no other. */
export function useFocusBefore(form: string, own = false) {
  const last = useRef<HTMLElement | null>(null) // the last one in the form
  const pressed = useRef<HTMLElement | null>(null) // what had the focus when the press under way began
  const kept = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const at = (e: FocusEvent) => {
      const t = e.target
      if (t instanceof HTMLElement && t.closest(form) && (own || !inDialog(t)) && !t.closest('a[href]')) last.current = t
    }
    const down = () => {
      pressed.current = document.activeElement as HTMLElement | null
    }
    // the click of this press comes first
    const done = () => window.setTimeout(() => (pressed.current = null), 0)
    const key = () => (pressed.current = null)
    document.addEventListener('focusin', at, true)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('click', done, true)
    document.addEventListener('keydown', key, true)
    const on = document.activeElement
    if (on instanceof HTMLElement && on.closest(form)) last.current = on
    return () => {
      document.removeEventListener('focusin', at, true)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('click', done, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [form, own])
  return {
    /** the question is about to open */
    keep: () => {
      const now = pressed.current ?? (document.activeElement as HTMLElement | null)
      if (own) kept.current = now?.closest(form) ? now : last.current
      else if (now === document.body) kept.current = null
      else kept.current = !now?.isConnected || inDialog(now) ? last.current : now
    },
    giveBack: () => {
      const to = kept.current?.isConnected ? kept.current : own ? document.querySelector<HTMLElement>(`${form} input`) : null
      to?.focus({ preventScroll: true })
    },
  }
}
