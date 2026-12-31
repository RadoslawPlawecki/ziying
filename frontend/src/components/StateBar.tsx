/* The learning states drawn: the stacked bar (StateBar) and its legend (StateLegend), the only two places that colour them
   for a bar or a legend (Progress, the HSK tile, Levels). The order never changes: a legend and every text New, Learning,
   In review, Mastered; a bar Learning, In review, Mastered, then New as an outlined segment, then the empty track for what
   is none of them (HSK: not added yet). A segment is as wide as its share and at least 4 px (New 6), so one item is always
   seen; a state without items has none. */
import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { formatNumber } from '../format'
import Tip from './Tip'
import { byTouch } from './touch'

export const PROGRESS_STATES = ['learning', 'review', 'mastered'] as const
export type ProgressState = (typeof PROGRESS_STATES)[number]
export type LegendState = 'new' | ProgressState
/** The order of a legend and of every text that lists the states. */
export const LEGEND_STATES: readonly LegendState[] = ['new', 'learning', 'review', 'mastered']
/** A bar's segments. */
export const BAR_STATES: readonly LegendState[] = ['learning', 'review', 'mastered', 'new']
export const STATE_NAME: Record<LegendState, string> = { new: 'New', learning: 'Learning', review: 'In review', mastered: 'Mastered' }

/** "2 new, 1 learning, 1 in review, 1 mastered": the counts in the legend's order; `some`: without the empty ones. */
export const stateWords = (counts: Partial<Record<LegendState, number>>, some = false) =>
  LEGEND_STATES.filter((st) => !some || counts[st]).map((st) => `${formatNumber(counts[st] ?? 0)} ${STATE_NAME[st].toLowerCase()}`)

/** The legend under the bars: the four states in their order, each a swatch (New an empty outline) and its name; `note`
 *  after them (Levels: what Mastered means). Two layouts only, by the width of its box (a container query, index.css):
 *  one row of four, or 2 × 2 (New, Learning; In review, Mastered), never 3 + 1. A CSS container query, so it switches in
 *  the same layout as its tile: the panel's move (peekRoom.ts) measures the tiles' end boxes with the legend already right. */
export function StateLegend({ className, note }: { className?: string; note?: ReactNode }) {
  return (
    <div className={`state-legend-box${className ? ` ${className}` : ''}`}>
      <p className="state-legend">
        {LEGEND_STATES.map((st) => (
          <span key={st} className="state-key">
            <span className={`state-swatch w-${st}`} aria-hidden="true" />
            {STATE_NAME[st]}
          </span>
        ))}
      </p>
      {note}
    </div>
  )
}

/** The pixels a segment answers on at least, however thin it is drawn. */
const HIT = 12

/** Which part of a bar the pointer is at: the one under it, but a thin part (under 12 px) also answers beside itself, the
 *  nearest first, so it can be hit between wide ones. */
export function partAt(x: number, parts: { left: number; right: number }[]): number {
  const thin = (p: { left: number; right: number }) => p.right - p.left < HIT
  const under = parts.findIndex((p) => x >= p.left && x < p.right)
  if (under >= 0 && thin(parts[under])) return under
  let best = -1,
    away = HIT / 2
  parts.forEach((p, i) => {
    const d = Math.abs(x - (p.left + p.right) / 2)
    if (thin(p) && d <= away) {
      best = i
      away = d
    }
  })
  return best >= 0 ? best : under
}

/** A state bar with its tooltips: a mouse over a segment names it ("In review: 94"), over the empty track what is left
 *  (`rest`: "Not added yet: 181"). The keyboard's focus shows them all, on the bar itself or on the link or button it stands
 *  in; there a tap does what the link does and shows nothing, elsewhere it shows them all too. */
export default function StateBar({
  counts,
  total,
  label,
  rest = [],
  small,
}: {
  counts: Record<LegendState, number>
  total: number
  /** what a screen reader hears: the numbers in words */
  label: string
  /** what is on the empty track, in words of its own */
  rest?: [string, number][]
  /** the thin bar in a list's group header */
  small?: boolean
}) {
  const hit = useRef<HTMLSpanElement>(null)
  const id = useId()
  const [tip, setTip] = useState<{ el: HTMLElement; lines: string[] } | null>(null)
  const [inControl, setInControl] = useState(true)
  const line = (name: string, n: number) => `${name}: ${formatNumber(n)}`
  const left = rest.filter(([, n]) => n > 0).map(([name, n]) => line(name, n))
  const shown = BAR_STATES.filter((st) => counts[st] > 0)
  const every = [...LEGEND_STATES.filter((st) => counts[st] > 0).map((st) => line(STATE_NAME[st], counts[st])), ...left]
  const all = useRef(every)
  all.current = every
  const showAll = () => {
    if (hit.current && all.current.length) setTip({ el: hit.current, lines: all.current })
  }
  // in a link or a button, that control's focus counts, and its own action stays the only one
  useEffect(() => {
    const control = hit.current?.closest<HTMLElement>('a, button') ?? null
    setInControl(!!control)
    if (!control) return
    const on = () => {
        if (control.matches(':focus-visible')) showAll()
      },
      off = () => setTip(null)
    control.addEventListener('focus', on)
    control.addEventListener('blur', off)
    return () => {
      control.removeEventListener('focus', on)
      control.removeEventListener('blur', off)
    }
  }, [])
  // a tapped tooltip goes with a tap elsewhere, each one with Esc
  const open = tip !== null
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (!hit.current?.contains(e.target as Node)) setTip(null)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTip(null)
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  const over = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return
    const els = [...hit.current!.querySelectorAll<HTMLElement>('[data-tip]')]
    const el =
      els[
        partAt(
          e.clientX,
          els.map((x) => x.getBoundingClientRect()),
        )
      ]
    setTip((t) => (el ? (t?.el === el ? t : { el, lines: el.dataset.tip!.split('\n') }) : null))
  }
  return (
    <span
      ref={hit}
      role="presentation"
      className={`state-hit${small ? ' is-small' : ''}`}
      onPointerMove={over}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'touch') setTip(null)
      }}
      onClick={
        inControl
          ? undefined
          : () => {
              if (byTouch()) showAll()
            }
      }
    >
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- only shows what its label says */}
      <span
        className="state-bar"
        role="img"
        aria-label={label}
        tabIndex={inControl ? undefined : 0}
        onFocus={(e) => {
          if (!inControl && e.currentTarget.matches(':focus-visible') && !byTouch()) showAll()
        }}
        onBlur={inControl ? undefined : () => setTip(null)}
      >
        {shown.map((st) => (
          <span key={st} className={`w-${st}`} style={{ width: `${(100 * counts[st]) / total}%` }} data-tip={line(STATE_NAME[st], counts[st])} />
        ))}
        {left.length > 0 && <span className="w-rest" data-tip={left.join('\n')} />}
      </span>
      {tip && (
        <Tip id={id} anchor={tip.el}>
          {tip.lines.map((l) => (
            <span key={l} className="tip-line">
              {l}
            </span>
          ))}
        </Tip>
      )}
    </span>
  )
}

const REST: [string, string, string][] = [
  ['locked', 'locked', 'Locked'],
  ['suspended', 'suspended', 'Suspended'],
  ['attention', 'to complete', 'To complete'],
]

/** A level's bar: every row of the level once, by the status its pill shows; "0 new, 0 learning, 11 in review, 8 mastered",
 *  then what is locked, suspended or incomplete (on the empty track), when there is any. */
export function LevelBar({ statuses }: { statuses: string[] }) {
  if (!statuses.length) return null
  const n = (st: string) => statuses.filter((x) => x === st).length
  const counts = { new: n('new'), learning: n('learning'), review: n('review'), mastered: n('mastered') }
  const text = [...stateWords(counts), ...REST.filter(([st]) => n(st) > 0).map(([st, word]) => `${formatNumber(n(st))} ${word}`)].join(', ')
  return <StateBar small counts={counts} total={statuses.length} label={text} rest={REST.map(([st, , name]) => [name, n(st)])} />
}
