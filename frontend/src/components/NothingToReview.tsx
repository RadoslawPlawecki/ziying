/* Review with nothing to review: the sidebar's Review, the dashboard's "Review all due" (or Enter) and G R stay
   on the current page and show a small message beside the control instead: when the next card is due. It opens
   and closes like a popover, closes on Esc, a click outside or after 5 s, and is read out (aria-live polite).
   The "All done for now" screen is only for the end of a session that had cards. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../api'
import { navigate } from '../App'
import { formatDayMonth, formatDate, formatTime } from '../format'
import { Presence, usePopMotion } from './Presence'

export interface ReviewStatus { available: number; next_due: string | null }

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

const NBSP = '\u00a0'
const keep = (s: string) => s.replace(/ /g, NBSP) // "at 04:00", "16 December" never break inside

/** Two lines: "Nothing to review" and when the next card is due: "Next card due at 14:20" (today),
 *  "…due tomorrow at 06:00", "…due on 16 December" (no full stop; the time and the date never break). */
export function nothingParts(nextDue: string | null, now = new Date()): { title: string; detail: string | null } {
  const title = 'Nothing to review'
  if (!nextDue) return { title, detail: null }
  const d = new Date(nextDue)
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const at = keep(`at ${formatTime(d)}`)
  if (d <= now || sameDay(d, now)) return { title, detail: `Next card due ${at}` }
  if (sameDay(d, tomorrow)) return { title, detail: `Next card due tomorrow ${at}` }
  return { title, detail: `Next card due on ${keep(d.getFullYear() === now.getFullYear() ? formatDayMonth(d) : formatDate(d))}` }
}

/** The same as one sentence, for screen readers. */
export function nothingText(nextDue: string | null, now = new Date()): string {
  const p = nothingParts(nextDue, now)
  return (p.detail ? `${p.title}. ${p.detail}.` : `${p.title}.`).replace(/\u00a0/g, ' ')
}

interface Shown { anchor: HTMLElement; text: string; parts: { title: string; detail: string | null }; n: number }
let show: ((s: Shown) => void) | null = null
let count = 0

/** Opens the review of every due card, unless there is nothing to review: then the page stays and the message
 *  shows beside `anchor`. Other review scopes (by type, by level) are not checked here. */
export async function openReview(href: string, anchor: HTMLElement | null) {
  const s = await api.get<ReviewStatus>('/api/review/status').catch(() => null)
  if (!s || s.available > 0 || !anchor) { navigate(href); return }
  show?.({ anchor, text: nothingText(s.next_due), parts: nothingParts(s.next_due), n: ++count })
}

/** Where the message goes: right of a sidebar control, centred above the bottom bar's Review, under any other; kept
 *  inside the window. */
function place(anchor: HTMLElement, width: number, height: number): { left: number; top: number } {
  const r = anchor.getBoundingClientRect()
  const side = anchor.closest('.sidebar')
  const fit = (x: number) => Math.max(8, Math.min(x, window.innerWidth - width - 8))
  if (side) return { left: fit(side.getBoundingClientRect().right + 8), top: Math.max(8, r.top + r.height / 2 - 26) }
  if (anchor.closest('.bottom-bar')) return { left: fit(r.left + r.width / 2 - width / 2), top: Math.max(8, r.top - height - 8) }
  return { left: fit(r.left), top: r.bottom + 8 }
}

export default function NothingToReviewHost() {
  const [shown, setShown] = useState<Shown | null>(null)
  const [said, setSaid] = useState('')
  useEffect(() => {
    show = (s) => { setShown(s); setSaid(s.text) }
    return () => { show = null }
  }, [])
  useEffect(() => {
    if (!shown) return
    const close = () => setShown((c) => (c?.n === shown.n ? null : c))
    const timer = window.setTimeout(close, 5000)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close() } }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!document.querySelector('.nothing-pop')?.contains(t) && !shown.anchor.contains(t)) close()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onDown, true)
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', onKey, true); window.removeEventListener('mousedown', onDown, true) }
  }, [shown])
  return (
    <>
      <p id="nothing-live" className="sr-only sr-fixed" aria-live="polite" role="status">{said}</p>
      <Presence>{shown && <Pop key={shown.n} shown={shown} />}</Presence>
    </>
  )
}

function Pop({ shown }: { shown: Shown }) {
  const ref = useRef<HTMLDivElement>(null)
  const leaving = usePopMotion(ref)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  // placed once its width (from its content) is known
  useLayoutEffect(() => { setPos(place(shown.anchor, ref.current?.offsetWidth ?? 240, ref.current?.offsetHeight ?? 52)) }, [shown.anchor])
  return (
    <div ref={ref} className={`nothing-pop pop-anim${leaving ? ' is-leaving' : ''}`} aria-hidden="true"
         style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}>
      <div className="nothing-title">{shown.parts.title}</div>
      {shown.parts.detail && <div className="nothing-detail">{shown.parts.detail}</div>}
      {/* a "Review ahead" button would go on its own row here; there is no review-ahead mechanism yet */}
    </div>
  )
}
