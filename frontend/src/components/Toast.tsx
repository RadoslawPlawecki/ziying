/* Notifications at the bottom right (a phone: above the bottom bar): a 16 px icon, a line that says what happened (14 px:
   the item and the result in 600, the rest muted) and, when there is more, one under it that says what follows (13 px,
   muted), an action as a text button and a small close button, each centred on the whole toast. Every text: toastText.ts. Up to three at a time, the newest at the bottom, the
   older ones stacked above it. A plain confirmation goes after 4 s; one with an action (Undo, Open), where the time
   matters, after 5 s (Undo 8 s) with a 2 px bar along its bottom shrinking with the time left. Both pause while the
   pointer is on it or the focus is in it; an error stays until closed, with no bar.
   Any page can show one with showToast(). */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import Icon from './Icon'
import { matches } from '../shortcuts'
import type { ToastText } from '../toastText'
import TipButton from './TipButton'

export interface ToastMessage {
  /** one line or two, made by toastText.ts ("休息 xiūxi added to level 13") */
  text: ToastText
  /** a link as the action ("Open") */
  link?: { label: string; href: string }
  /** a button as the action ("Undo"); it closes the toast */
  action?: { label: string; run: () => void }
  /** 'error' stays until closed and is announced at once */
  kind?: 'success' | 'error'
  /** how long a confirmation stays (default: PLAIN_MS, or ACTION_MS with an action or a link) */
  ms?: number
  /** the action undoes what the toast reports: Ctrl/Cmd+Z runs it while the toast is shown */
  undo?: boolean
  /** a toast with the same id takes the place of the one on screen; dismissToast(id) closes it */
  id?: string
}

/** How long a toast with Undo stays. */
export const UNDO_MS = 8000
/** How long a plain confirmation stays, and one with an action or a link (it shows the time left). */
export const PLAIN_MS = 4000
export const ACTION_MS = 5000

/** The id of what a toast says about an item, so its next one takes its place: never "suspended" beside "resumed", or an
 *  Undo for what is undone. */
export const toastOf = (what: 'item' | 'suspend' | 'card' | 'word' | 'link' | 'cleared' | 'category', key: string | number) => `${what}:${key}`

/** "日 rì suspended" with Undo for UNDO_MS; Ctrl/Cmd+Z undoes too. `id`: toastOf(). */
export function showUndoToast(id: string, text: ToastText, run: () => void) {
  showToast({ id, text, action: { label: 'Undo', run }, ms: UNDO_MS, undo: true })
}

const EVENT = 'ziying:toast'
const DISMISS = 'ziying:toast-dismiss'
const MAX = 3

export function showToast(t: ToastMessage) {
  window.dispatchEvent(new CustomEvent<ToastMessage>(EVENT, { detail: t }))
}

/** Close the toast with this id, when what it reports no longer stands. */
export function dismissToast(id: string) {
  window.dispatchEvent(new CustomEvent<string>(DISMISS, { detail: id }))
}

/** Chinese characters in the hanzi font: in the UI font a bold 十 reads as a plus sign. */
function withHanzi(text: string) {
  return text.split(/([⺀-鿿\uF900-\uFAFF\u{20000}-\u{2FFFF}]+)/u).map((part, i) =>
    i % 2 ? (
      <span key={i} className="hanzi toast-hanzi" lang="zh-CN">
        {part}
      </span>
    ) : (
      part
    ),
  )
}

const lineOf = (line: ToastText['what']) =>
  line.map((p, i) => (p.strong ? <b key={i}>{withHanzi(p.text)}</b> : <Fragment key={i}>{withHanzi(p.text)}</Fragment>))

type Shown = ToastMessage & { n: number }

/** `ms`, when given, is every confirmation's time (tests). */
export default function ToastHost({ ms }: { ms?: number }) {
  const [list, setList] = useState<Shown[]>([])
  useEffect(() => {
    let n = 0
    const on = (e: Event) => {
      const t = { ...(e as CustomEvent<ToastMessage>).detail, n: ++n }
      setList((l) => [...l.filter((x) => !t.id || x.id !== t.id), t].slice(-MAX))
    }
    const off = (e: Event) => setList((l) => l.filter((x) => x.id !== (e as CustomEvent<string>).detail))
    window.addEventListener(EVENT, on)
    window.addEventListener(DISMISS, off)
    return () => {
      window.removeEventListener(EVENT, on)
      window.removeEventListener(DISMISS, off)
    }
  }, [])
  // as wide as the widest one since the stack was empty: one that goes does not make the others narrower
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    if (list.length) el.style.setProperty('--held', `${el.offsetWidth}px`)
    else el.style.removeProperty('--held')
  }, [list])
  const close = useCallback((n: number) => setList((l) => l.filter((t) => t.n !== n)), [])
  // Ctrl/Cmd+Z runs the newest Undo on screen, before any page's own Ctrl+Z (Review's undoes a rating); a text
  // field keeps its own undo
  const latestUndo = [...list].reverse().find((t) => t.undo && t.action)
  // a layout effect: the key works from the moment the toast is in the page, not a little later
  useLayoutEffect(() => {
    if (!latestUndo) return
    const on = (e: KeyboardEvent) => {
      if (!matches(e, 'undoToast')) return
      if ((e.target as HTMLElement | null)?.closest?.('input:not([type=checkbox], [type=radio]), textarea, [contenteditable="true"], [contenteditable=""]'))
        return
      e.preventDefault()
      e.stopImmediatePropagation()
      close(latestUndo.n)
      latestUndo.action!.run()
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [latestUndo, close])
  return (
    <div className="toast-host" ref={host}>
      {list.map((t) => (
        <Toast key={t.n} t={t} ms={t.ms ?? ms ?? (t.action || t.link ? ACTION_MS : PLAIN_MS)} onClose={() => close(t.n)} />
      ))}
    </div>
  )
}

function Toast({ t, ms, onClose }: { t: Shown; ms: number; onClose: () => void }) {
  const error = t.kind === 'error'
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  // the time left survives a pause: hovering for a while does not restart it from 5 s
  const left = useRef(ms)
  useEffect(() => {
    if (error || hovered || focused) return
    const start = Date.now()
    const timer = window.setTimeout(onClose, left.current)
    return () => {
      window.clearTimeout(timer)
      left.current = Math.max(0, left.current - (Date.now() - start))
    }
  }, [error, hovered, focused, onClose])
  return (
    <div
      className={`toast-box${error ? ' is-error' : ''}`}
      role={error ? 'alert' : 'status'}
      aria-live={error ? 'assertive' : 'polite'}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocused(false)
      }}
    >
      <span className="toast-icon" aria-hidden="true">
        <Icon name={error ? 'attention' : 'check'} size={16} />
      </span>
      <div className="toast-text">
        <div className="toast-what">{lineOf(t.text.what)}</div>
        {t.text.next && <div className="toast-next">{lineOf(t.text.next)}</div>}
      </div>
      {t.link && (
        <a className="toast-action" href={t.link.href} onClick={onClose}>
          {t.link.label}
        </a>
      )}
      {t.action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            const run = t.action!.run
            onClose()
            run()
          }}
        >
          {t.action.label}
        </button>
      )}
      <TipButton className="toast-close" onClick={onClose} aria-label="Close" tip="Close">
        <Icon name="close" size={12} />
      </TipButton>
      {/* the time left, where it matters (an action): a CSS animation over the toast's lifetime, paused exactly when
          the timer is */}
      {!error && (t.action || t.link) && (
        <span
          className="toast-bar"
          aria-hidden="true"
          style={
            {
              animationDuration: `${ms}ms`,
              animationPlayState: hovered || focused ? 'paused' : 'running',
              '--secs': Math.max(1, Math.round(ms / 1000)),
            } as CSSProperties
          }
        />
      )}
    </div>
  )
}
