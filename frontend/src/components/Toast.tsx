/* Short confirmations at the bottom of the screen ("十 added to level 1 · Open"). They never block
   anything and disappear after a few seconds, but stay while the pointer is on them; any page can show
   one with showToast(). */
import { useEffect, useState } from 'react'

/** `action`: a button such as Undo (it closes the toast); `ms`: how long it stays (default: the host's). */
export interface ToastMessage {
  text: string; detail?: string; link?: { label: string; href: string }
  action?: { label: string; run: () => void }; ms?: number
}

const EVENT = 'ziying:toast'

export function showToast(t: ToastMessage) {
  window.dispatchEvent(new CustomEvent<ToastMessage>(EVENT, { detail: t }))
}

/** Chinese characters in the hanzi font: in the UI font a bold 十 reads as a plus sign. */
function withHanzi(text: string) {
  return text.split(/([⺀-鿿豈-﫿\u{20000}-\u{2FFFF}]+)/u).map((part, i) =>
    i % 2 ? <span key={i} className="hanzi toast-hanzi" lang="zh-CN">{part}</span> : part)
}

export default function ToastHost({ ms = 7000 }: { ms?: number }) {
  const [t, setT] = useState<(ToastMessage & { n: number }) | null>(null)
  const [held, setHeld] = useState(false)
  useEffect(() => {
    let n = 0
    const on = (e: Event) => setT({ ...(e as CustomEvent<ToastMessage>).detail, n: ++n })
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  useEffect(() => {
    if (!t || held) return
    const timer = window.setTimeout(() => setT(null), t.ms ?? ms)
    return () => window.clearTimeout(timer)
  }, [t, ms, held])
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {t && (
        <div className="toast-box" key={t.n} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
          <span className="toast-check" aria-hidden="true">✓</span>
          <div className="toast-text">
            <div className="toast-title">{withHanzi(t.text)}</div>
            {t.detail && <div className="toast-detail">{t.detail}</div>}
          </div>
          {t.link && <a href={t.link.href} onClick={() => setT(null)}>{t.link.label}</a>}
          {t.action && (
            <button type="button" className="btn small toast-action" onClick={() => { const run = t.action!.run; setT(null); run() }}>
              {t.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
