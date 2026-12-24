/* Notifications at the bottom right, compact: a 16 px icon, the title (14 px, 600), an optional muted line under
   it, an action as a text button and a small close button. Up to three at a time, the newest at the bottom, the
   older ones stacked above it. A plain confirmation goes after 4 s; one with an action (Undo, Open), where the time
   matters, after 5 s (Undo 8 s) with a 2 px bar along its bottom shrinking with the time left. Both pause while the
   pointer is on it or the focus is in it; an error stays until closed, with no bar.
   Any page can show one with showToast(). */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import Icon from './Icon'
import { matches } from '../shortcuts'

export interface ToastMessage {
  /** the title: sentence case and specific ("了 added to Level 9") */
  text: string
  /** an optional muted line under it ("2 cards ready for review") */
  detail?: string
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

/** "日 suspended" with Undo for UNDO_MS; Ctrl/Cmd+Z undoes too. */
export function showUndoToast(text: string, run: () => void) {
  showToast({ text, action: { label: 'Undo', run }, ms: UNDO_MS, undo: true })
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
  return text.split(/([⺀-鿿豈-﫿\u{20000}-\u{2FFFF}]+)/u).map((part, i) =>
    i % 2 ? <span key={i} className="hanzi toast-hanzi" lang="zh-CN">{part}</span> : part)
}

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
    return () => { window.removeEventListener(EVENT, on); window.removeEventListener(DISMISS, off) }
  }, [])
  const close = useCallback((n: number) => setList((l) => l.filter((t) => t.n !== n)), [])
  // Ctrl/Cmd+Z runs the newest Undo on screen, before any page's own Ctrl+Z (Review's undoes a rating); a field
  // keeps its own undo
  const latestUndo = [...list].reverse().find((t) => t.undo && t.action)
  useEffect(() => {
    if (!latestUndo) return
    const on = (e: KeyboardEvent) => {
      if (!matches(e, 'undoToast')) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"], [contenteditable=""]')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      close(latestUndo.n)
      latestUndo.action!.run()
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [latestUndo, close])
  return (
    <div className="toast-host">
      {list.map((t) => <Toast key={t.n} t={t} ms={t.ms ?? ms ?? (t.action || t.link ? ACTION_MS : PLAIN_MS)} onClose={() => close(t.n)} />)}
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
    return () => { window.clearTimeout(timer); left.current = Math.max(0, left.current - (Date.now() - start)) }
  }, [error, hovered, focused, onClose])
  return (
    <div className={`toast-box${error ? ' is-error' : ''}`} role={error ? 'alert' : 'status'} aria-live={error ? 'assertive' : 'polite'}
         onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
         onFocus={() => setFocused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocused(false) }}>
      <span className="toast-icon" aria-hidden="true"><Icon name={error ? 'attention' : 'check'} size={16} /></span>
      <div className="toast-text">
        <div className="toast-title">{withHanzi(t.text)}</div>
        {t.detail && <div className="toast-detail">{withHanzi(t.detail)}</div>}
      </div>
      {t.link && <a className="toast-action" href={t.link.href} onClick={onClose}>{t.link.label}</a>}
      {t.action && (
        <button type="button" className="toast-action" onClick={() => { const run = t.action!.run; onClose(); run() }}>
          {t.action.label}
        </button>
      )}
      <button type="button" className="toast-close" onClick={onClose} aria-label="Close" title="Close">
        <Icon name="close" size={12} />
      </button>
      {/* the time left, where it matters (an action): a CSS animation over the toast's lifetime, paused exactly when
          the timer is */}
      {!error && (t.action || t.link) && (
        <span className="toast-bar" aria-hidden="true"
              style={{ animationDuration: `${ms}ms`, animationPlayState: hovered || focused ? 'paused' : 'running', '--secs': Math.max(1, Math.round(ms / 1000)) } as CSSProperties} />
      )}
    </div>
  )
}
