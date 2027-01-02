/* What every dialog shares: the backdrop (a click on it closes), the open and close motion (Presence.tsx), the focus (moved
   in, kept inside with Tab, given back to the control that opened it) and the keys. Modal (Pickers.tsx) puts a
   header, a body and a footer in it; the global search (CommandSearch.tsx) its field and results. Show either
   inside <Presence>. */
import { useSwipeDismiss } from './useSwipeDismiss'
import { matches } from '../shortcuts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { helpOpen } from './HelpTip'
import { usePopMotion } from './Presence'
import { selectOpen } from './Select'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])'

/** True while a dialog is open (one that is closing no longer counts). */
export const dialogOpen = () => !!document.querySelector('[aria-modal="true"]:not(.is-leaving)')

/** Is this in a dialog? */
export const inDialog = (el: Element) => !!el.closest('[aria-modal="true"]')
/** A blur because the focus went into a dialog over the page: it comes back when that closes. */
export const toDialog = (e: { relatedTarget: EventTarget | null }) => e.relatedTarget instanceof Element && inDialog(e.relatedTarget)

// the open dialogs, the last one on top: only that one takes the keys (a card's history over the dialog it was opened from)
const stack: object[] = []

/** The frame: `className` is the panel's look, `backdrop` an extra class for the backdrop.
 *  Esc closes; Ctrl/Cmd+Enter presses the primary button of a footer (.modal-foot), where there is one. */
export function DialogFrame({
  label,
  describedBy,
  onClose,
  className,
  backdrop,
  children,
  swipe,
}: {
  label: string
  /** what is read out with the label */ describedBy?: string
  onClose: () => void
  className: string
  backdrop?: string
  children: ReactNode
  /** a bottom sheet: swiping down on what this selector finds (its handle and header) closes it */
  swipe?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  // a sheet slides up from the bottom; a dialog grows from the centre
  const leaving = usePopMotion(root, panel, swipe ? 'slide-y' : 'dialog')
  useSwipeDismiss(panel, swipe ?? '', onClose, !!swipe)
  // the control that opened it, for the focus to go back to
  const [trigger] = useState(() => (typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null))
  useEffect(() => {
    const el = panel.current
    if (el && !el.contains(document.activeElement)) {
      const inBody = FOCUSABLE.split(', ')
        .map((s) => `.modal-body ${s}`)
        .join(', ')
      const first =
        el.querySelector<HTMLElement>('[autofocus]') ??
        el.querySelector<HTMLElement>(inBody) ??
        el.querySelector<HTMLElement>('.modal-close') ??
        el.querySelector<HTMLElement>(FOCUSABLE)
      ;(first ?? el).focus({ preventScroll: true })
    }
    return () => {
      // back to the opener, unless the focus has already been put somewhere on purpose
      const now = document.activeElement
      if (trigger?.isConnected && (!now || now === document.body || el?.contains(now))) trigger.focus({ preventScroll: true })
    }
  }, [trigger])
  const self = useRef({})
  useEffect(() => {
    if (leaving) return
    const me = self.current
    stack.push(me)
    return () => {
      stack.splice(stack.indexOf(me), 1)
    }
  }, [leaving])
  useEffect(() => {
    if (leaving) return
    const on = (e: KeyboardEvent) => {
      const el = panel.current
      if (!el || stack.at(-1) !== self.current) return
      if (matches(e, 'close')) {
        if (selectOpen() || helpOpen()) return // closes its own list or tooltip first
        e.stopPropagation()
        onClose()
        return
      }
      if (matches(e, 'submit') || matches(e, 'submitAnother')) {
        // the primary action: the last primary button of the footer (or one marked data-primary, as Delete for good)
        // (with Shift: Create and add another, where a dialog has it); before both, a button in the form that Enter presses (ExistingCard.tsx)
        const another = e.shiftKey ? el.querySelector<HTMLButtonElement>('.modal-foot [data-another]') : null
        const primary =
          el.querySelector<HTMLButtonElement>('[data-submit]') ??
          another ??
          [...el.querySelectorAll<HTMLButtonElement>('.modal-foot .btn.primary, .modal-foot [data-primary]')].at(-1)
        if (primary?.disabled) {
          e.preventDefault()
          return
        }
        if (primary) {
          e.preventDefault()
          e.stopPropagation()
          primary.click()
        }
        return
      }
      if (e.key === 'Tab') {
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.closest('[hidden], [inert]'))
        if (!items.length) {
          e.preventDefault()
          return
        }
        const i = items.indexOf(document.activeElement as HTMLElement)
        const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === -1 || i === items.length - 1 ? 0 : i + 1
        if ((e.shiftKey && i <= 0) || (!e.shiftKey && (i === -1 || i === items.length - 1))) {
          e.preventDefault()
          items[next].focus()
        }
      }
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [onClose, leaving])
  const out = leaving ? ' is-leaving' : ''
  return (
    <div
      ref={root}
      role="presentation"
      className={`modal-backdrop${backdrop ? ` ${backdrop}` : ''} backdrop-anim${out}`}
      inert={leaving || undefined}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panel}
        tabIndex={-1}
        className={`${className} pop-anim${out}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-describedby={describedBy}
      >
        {children}
      </div>
    </div>
  )
}
