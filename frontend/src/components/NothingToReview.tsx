/* Review with nothing to review: the sidebar's Review, the dashboard's "Review all due" (or Enter) and G R stay
   on the current page and show a small message beside the control instead: when the next card is due. It opens
   and closes like a popover and goes on the first scroll, click or key, with the page, or after 4 s, whichever comes
   first; the 4 s stand still while the pointer is over it. Pressed again, the control starts them afresh: there is
   only ever one message. It is read out (role="status").
   The "All done for now" screen is only for the end of a session that had cards. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../api'
import { navigate } from '../App'
import { isOpen, opening } from '../entry'
import { DAY_START, formatDayMonth, formatDate, formatTime } from '../format'
import { useSettings } from '../settings'
import { inView } from './anchor'
import { Presence, usePopMotion } from './Presence'

export interface ReviewStatus {
  available: number
  next_due: string | null
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

const NBSP = '\u00a0'
const keep = (s: string) => s.replace(/ /g, NBSP) // "at 14:20", "16 December" never break inside

/** Two lines: "Nothing to review" and when the next card is due: "Next card due at 14:20" (today, a learning
 *  card), "…due later today" (before the study day starts), "…due tomorrow", "…due on 16 December" (no full stop; the
 *  time and the date never break). */
export function nothingParts(nextDue: string | null, now = new Date(), dayStart = DAY_START): { title: string; detail: string | null } {
  const title = 'Nothing to review'
  if (!nextDue) return { title, detail: null }
  const d = new Date(nextDue)
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const at = keep(`at ${formatTime(d)}`)
  // a card due with its study day, not at a time of its own
  const withDay = d.getHours() === dayStart && d.getMinutes() === 0
  if (d <= now || sameDay(d, now)) return { title, detail: `Next card due ${withDay && d > now ? 'later today' : at}` }
  if (sameDay(d, tomorrow)) return { title, detail: 'Next card due tomorrow' }
  return { title, detail: `Next card due on ${keep(d.getFullYear() === now.getFullYear() ? formatDayMonth(d) : formatDate(d))}` }
}

/** The same as one sentence, for screen readers. */
export function nothingText(nextDue: string | null, now = new Date(), dayStart = DAY_START): string {
  const p = nothingParts(nextDue, now, dayStart)
  return (p.detail ? `${p.title}. ${p.detail}.` : `${p.title}.`).replace(/\u00a0/g, ' ')
}

interface Shown {
  anchor: HTMLElement
  nextDue: string | null
  n: number
}
let show: ((s: Shown) => void) | null = null
let count = 0

/** Opens the review of every due card, unless there is nothing to review: then the page stays and the message
 *  shows beside `anchor`. Other review scopes (by type, by level) are not checked here. */
export async function openReview(href: string, anchor: HTMLElement | null) {
  const page = opening()
  const s = await api.get<ReviewStatus>('/api/review/status').catch(() => null)
  if (!isOpen(page)) return // another page was opened meanwhile
  if (!s || s.available > 0 || !anchor) {
    navigate(href)
    return
  }
  // scrolled away (Enter on the Dashboard): beside the shell's own Review, which always shows
  const at = inView(anchor)
    ? anchor
    : (document.querySelector<HTMLElement>('.sidebar a.nav-item[data-nav="review"], .bottom-bar [data-nav="review"]') ?? anchor)
  show?.({ anchor: at, nextDue: s.next_due, n: ++count })
}

/** How long the message stays when nothing closes it first. */
export const NOTHING_MS = 4000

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
  const dayStart = useSettings().settings?.day_start_hour ?? DAY_START
  const start = useRef(dayStart)
  start.current = dayStart
  const [shown, setShown] = useState<Shown | null>(null)
  const [said, setSaid] = useState('')
  useEffect(() => {
    show = (s) => {
      setShown(s)
      setSaid(nothingText(s.nextDue, new Date(), start.current))
    }
    return () => {
      show = null
    }
  }, [])
  // the 4 s: `left` of them once the pointer has gone again
  const timer = useRef({ id: 0, left: NOTHING_MS, since: 0 })
  const close = useRef(() => {})
  close.current = () => {
    setShown(null)
    setSaid('')
  } // emptied, so the same text is read out the next time
  const pause = () => {
    const t = timer.current
    window.clearTimeout(t.id)
    t.left -= Date.now() - t.since
  }
  const go = () => {
    const t = timer.current
    window.clearTimeout(t.id)
    t.since = Date.now()
    t.id = window.setTimeout(() => close.current(), Math.max(0, t.left))
  }
  useEffect(() => {
    if (!shown) return
    timer.current.left = NOTHING_MS
    go()
    const end = () => close.current()
    const own = (e: Event) => shown.anchor.contains(e.target as Node) // the control itself: its press shows it afresh
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.preventDefault() // it only closes the message
      else if (e.repeat || (own(e) && (e.key === 'Enter' || e.key === ' '))) return
      end()
    }
    const onDown = (e: Event) => {
      if (!own(e)) end()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('scroll', end, true)
    window.addEventListener('hashchange', end)
    return () => {
      // oxlint-disable-next-line react-hooks/exhaustive-deps -- the timer running now
      window.clearTimeout(timer.current.id)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('scroll', end, true)
      window.removeEventListener('hashchange', end)
    }
  }, [shown])
  return (
    <>
      <p id="nothing-live" className="sr-only sr-fixed" aria-live="polite" role="status">
        {said}
      </p>
      <Presence>{shown && <Pop key="nothing" shown={shown} dayStart={dayStart} onEnter={pause} onLeave={go} />}</Presence>
    </>
  )
}

function Pop({ shown, dayStart, onEnter, onLeave }: { shown: Shown; dayStart: number; onEnter: () => void; onLeave: () => void }) {
  const parts = nothingParts(shown.nextDue, new Date(), dayStart)
  const ref = useRef<HTMLDivElement>(null)
  const leaving = usePopMotion(ref)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  // placed once its width (from its content) is known
  useLayoutEffect(() => {
    setPos(place(shown.anchor, ref.current?.offsetWidth ?? 240, ref.current?.offsetHeight ?? 52))
  }, [shown.anchor])
  return (
    <div
      ref={ref}
      className={`nothing-pop pop-anim${leaving ? ' is-leaving' : ''}`}
      aria-hidden="true"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}
    >
      <div className="nothing-title">{parts.title}</div>
      {parts.detail && <div className="nothing-detail">{parts.detail}</div>}
      {/* a "Review ahead" button would go on its own row here; there is no review-ahead mechanism yet */}
    </div>
  )
}
