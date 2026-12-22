/* Notifications at the bottom right: a title, an optional muted line, an action as a text button and a close
   button. Up to three at a time, the newest at the bottom, the older ones stacked above it. A confirmation
   goes after 5 s (paused while the pointer is on it or the focus is in it); an error stays until closed.
   Any page can show one with showToast(). */
import { useCallback, useEffect, useRef, useState } from 'react'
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
  /** how long a confirmation stays (default: the host's, 5 s) */
  ms?: number
  /** the action undoes what the toast reports: Ctrl/Cmd+Z runs it while the toast is shown */
  undo?: boolean
}

/** How long a toast with Undo stays. */
export const UNDO_MS = 8000

/** "日 suspended" with Undo for UNDO_MS; Ctrl/Cmd+Z undoes too. */
export function showUndoToast(text: string, run: () => void) {
  showToast({ text, action: { label: 'Undo', run }, ms: UNDO_MS, undo: true })
}

const EVENT = 'ziying:toast'
const MAX = 3

export function showToast(t: ToastMessage) {
  window.dispatchEvent(new CustomEvent<ToastMessage>(EVENT, { detail: t }))
}

/** Chinese characters in the hanzi font: in the UI font a bold 十 reads as a plus sign. */
function withHanzi(text: string) {
  return text.split(/([⺀-鿿豈-﫿\u{20000}-\u{2FFFF}]+)/u).map((part, i) =>
    i % 2 ? <span key={i} className="hanzi toast-hanzi" lang="zh-CN">{part}</span> : part)
}

type Shown = ToastMessage & { n: number }

export default function ToastHost({ ms = 5000 }: { ms?: number }) {
  const [list, setList] = useState<Shown[]>([])
  useEffect(() => {
    let n = 0
    const on = (e: Event) => setList((l) => [...l, { ...(e as CustomEvent<ToastMessage>).detail, n: ++n }].slice(-MAX))
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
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
      {list.map((t) => <Toast key={t.n} t={t} ms={t.ms ?? ms} onClose={() => close(t.n)} />)}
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
      <span className="toast-icon" aria-hidden="true"><Icon name={error ? 'attention' : 'check'} size={18} /></span>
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
        <Icon name="close" size={14} />
      </button>
    </div>
  )
}
