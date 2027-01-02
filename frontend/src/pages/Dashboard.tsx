import ErrorPage, { PartError } from '../components/ErrorPage'
import Select from '../components/Select'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import {
  api,
  peek,
  KINDS,
  type Dashboard,
  type DashTile,
  type ForecastDay,
  type HeatDay,
  type Kind,
  type ProgressRow,
  type SessionRow,
  type SessionScope,
  type SuggestedWord,
  type WallChar,
} from '../api'
import { navigate } from '../App'
import { PageSkeleton } from '../components/Skeleton'
import Icon from '../components/Icon'
import { MoreMenu } from '../components/ItemActions'
import PatternSurface from '../components/PatternSurface'
import ProgressRing from '../components/ProgressRing'
import { Modal } from '../components/Pickers'
import {
  formatDate,
  formatDayMonth,
  formatDayRange,
  formatDayOfMonth,
  formatDuration,
  formatMonth,
  formatNumber,
  formatPercent,
  formatTime,
  formatWeekdayDate,
  plural,
} from '../format'
import { useLabels, type Labels } from '../settings'
import { Presence } from '../components/Presence'
import { openReview } from '../components/NothingToReview'
import {
  PeekPanel,
  prefetchCancel,
  prefetchPeek,
  prefetchSoon,
  reviewedDay,
  NEW_THIS_WEEK,
  HIDDEN_WORDS,
  SUGGESTIONS,
  useAudioToggle,
  usePeeked,
  type PeekItem,
} from '../components/Peek'
import Swap from '../components/Swap'
import HskTile from '../components/HskTile'
import NewWordDialog from '../components/NewWordDialog'
import { animate, cubicBezier } from 'motion/react'
import { EASE_OUT, MOTION, firstInTab, prefersReducedMotion, tween } from '../motion'
import { useSettledBox, useSettledWidth } from '../layoutMove'
import Tip from '../components/Tip'
import { useMonthAxis } from '../components/monthAxis'
import StateBar, { StateLegend, stateWords } from '../components/StateBar'
import { PHONE, useMedia } from '../components/media'
import TipButton, { whenCut } from '../components/TipButton'

export function startReview(scope: SessionScope | Record<string, string | number | null | undefined>) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(scope)) if (v !== null && v !== undefined && v !== '') q.set(k, String(v))
  navigate('/review?' + q.toString())
}

/** The review URL's query -> the body of POST /api/sessions. */
export function scopeFromParams(params: URLSearchParams) {
  const num = (k: string) => (params.get(k) ? Number(params.get(k)) : null)
  const kinds = params.get('kinds')
  return {
    kinds: kinds ? kinds.split(',') : null,
    mode: (params.get('mode') as SessionScope['mode']) || 'due',
    level: num('level'),
    level_from: num('level_from'),
    level_to: num('level_to'),
    up_to: num('up_to'),
  }
}

function typeChoices(L: Labels): [string, string][] {
  return [
    ['', 'All card types'],
    ['guest', L.kind('guest')],
    ['place', L.kind('place')],
    ['object', L.kind('object')],
    ['scene_read,scene_write', `${L.t('scene')} (read and write)`],
    ['scene_read', L.kind('scene_read')],
    ['scene_write', L.kind('scene_write')],
    ['word_read', L.kind('word_read')],
  ]
}

/** Review scope: one level, levels up to N, a range, or all; combined with card type and mode. */
export function ScopePicker({ levels, initialLevel }: { levels: number[]; initialLevel?: number }) {
  const L = useLabels()
  const [kinds, setKinds] = useState('')
  const [mode, setMode] = useState<'due' | 'overdue' | 'new'>('due')
  const [scope, setScope] = useState<'all' | 'level' | 'up_to' | 'range'>(initialLevel ? 'level' : 'all')
  const first = initialLevel ?? levels[0] ?? 1
  const [a, setA] = useState(String(first))
  const [b, setB] = useState(String(levels[levels.length - 1] ?? first))
  // why Start review is off
  const why = scope === 'range' ? (a && b ? null : 'Choose both levels') : scope !== 'all' && !a ? 'Choose a level' : null
  const whyId = useId()
  const go = () => {
    const s: SessionScope = { kinds: kinds || null, mode }
    if (scope === 'level') s.level = Number(a)
    if (scope === 'up_to') s.up_to = Number(a)
    if (scope === 'range') {
      s.level_from = Number(a)
      s.level_to = Number(b)
    }
    startReview(s)
  }
  return (
    <div className="scope-picker" role="group" aria-label="Review scope">
      <Select label="Card types" value={kinds} onChange={setKinds} options={typeChoices(L)} />
      <Select
        label="Which cards"
        value={mode}
        onChange={(v) => setMode(v as typeof mode)}
        options={[
          ['due', 'Due and new'],
          ['overdue', 'Overdue only'],
          ['new', 'New only'],
        ]}
      />
      <Select
        label="Levels"
        value={scope}
        onChange={(v) => setScope(v as typeof scope)}
        options={[
          ['all', 'All levels'],
          ['level', 'Level…'],
          ['up_to', 'Levels up to…'],
          ['range', 'Levels from… to…'],
        ]}
      />
      {scope !== 'all' && (
        <input
          aria-label={scope === 'range' ? 'From level' : 'Level'}
          inputMode="numeric"
          value={a}
          onChange={(e) => setA(e.target.value.replace(/\D/g, ''))}
        />
      )}
      {scope === 'range' && (
        <>
          <span>to</span>
          <input aria-label="To level" inputMode="numeric" value={b} onChange={(e) => setB(e.target.value.replace(/\D/g, ''))} />
        </>
      )}
      <button className="btn" disabled={!!why} aria-describedby={why ? whyId : undefined} onClick={go}>
        Start review
      </button>
      {why && (
        <span className="tiny muted" id={whyId}>
          {why}
        </span>
      )}
    </div>
  )
}

/** Activity of the last 16 weeks: columns are weeks (Monday on top), shaded by the points earned that day.
 *  Hover, focus or click a day to read its reviews. */
export const HEAT_WEEKS = 16
/** A week's column: a 15 px cell and its 3 px gap. A narrow tile shows fewer weeks, the newest ones; it never scrolls. */
const HEAT_COL = 18
const WEEKDAY_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', ''] // Monday first; every other row is labelled

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** The heatmap's grid: always HEAT_WEEKS complete weeks (Monday to Sunday) ending with the week of the last day
 *  (today). Days the data does not cover (before its range, after today) are null: empty cells. */
export function heatGrid(days: HeatDay[], weeks = HEAT_WEEKS): { weeks: { start: string; days: (HeatDay | null)[] }[]; months: (string | null)[] } {
  const byDate = new Map(days.map((d) => [d.date, d]))
  const last = new Date(`${days[days.length - 1].date}T12:00:00`)
  const monday = new Date(last)
  monday.setDate(last.getDate() - ((last.getDay() + 6) % 7) - 7 * (weeks - 1))
  const cols = Array.from({ length: weeks }, (_, w) => {
    const dates = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday)
      d.setDate(monday.getDate() + w * 7 + i)
      return d
    })
    return { start: isoDay(dates[0]), dates, days: dates.map((d) => byDate.get(isoDay(d)) ?? null) }
  })
  // a month's name over the week its first day falls in; the first column gets its month too when the next
  // name is far enough away not to collide
  const months: (string | null)[] = cols.map((c) => {
    const first = c.dates.find((d) => d.getDate() === 1)
    return first ? formatMonth(first) : null
  })
  const next = months.findIndex((m) => m !== null)
  if (months[0] === null && (next === -1 || next >= 4)) months[0] = formatMonth(cols[0].dates[6])
  return { weeks: cols.map(({ start, days: ds }) => ({ start, days: ds })), months }
}

const FORECAST_KEY = 'ziying-forecast-days'
export const FORECAST_RANGES: [number, string][] = [
  [7, '7 days'],
  [14, '14 days'],
  [30, '30 days'],
  [84, '12 weeks'],
]

/** The forecast range the user picked last (7 days at first). */
export function useForecastRange(): [number, (n: number) => void] {
  const [range, setRange] = useState(() => {
    try {
      const v = Number(window.localStorage?.getItem(FORECAST_KEY))
      return FORECAST_RANGES.some(([n]) => n === v) ? v : 7
    } catch {
      return 7
    }
  })
  const set = (n: number) => {
    setRange(n)
    try {
      window.localStorage?.setItem(FORECAST_KEY, String(n))
    } catch {
      /* private mode */
    }
  }
  return [range, set]
}

/** A bar is at least this wide, with this gap; a range that does not fit is shown per week. */
export const BAR_MIN = 6
export const BAR_GAP = 2

interface Bar {
  key: string
  date: string
  count: number
  title: string
}

/** Bars of one day each, or of one week each (the first day of the week names it). Today's bar is the cards due
 *  now, the number Today and the badges show. */
export function forecastBars(days: ForecastDay[], weekly: boolean): Bar[] {
  if (!weekly) {
    return days.map((d, i) => ({
      key: d.date,
      date: d.date,
      count: d.count,
      title: `${i === 0 ? 'Today' : `${formatWeekdayDate(d.date, { year: false, style: 'short' })}`}: ${formatNumber(d.count)} due`,
    }))
  }
  return Array.from({ length: Math.ceil(days.length / 7) }, (_, w) => {
    const part = days.slice(w * 7, w * 7 + 7)
    const count = part.reduce((n, d) => n + d.count, 0)
    return {
      key: part[0].date,
      date: part[0].date,
      count,
      title: `${w === 0 ? 'This week' : `Week from ${formatDayMonth(part[0].date)}`}: ${formatNumber(count)} due`,
    }
  })
}

/** Which bars carry a date under them: every day for 7 days, every 2nd for 14, weekly for 30 days,
 *  every 2nd week for 12 weeks. */
export function labelEvery(range: number, weekly: boolean, bars: number): number {
  if (weekly) return bars > 8 ? 2 : 1
  if (range <= 7) return 1
  if (range <= 14) return 2
  return 7
}

/** Which labelled bars also name their month: the first labelled bar, and the first labelled bar of every month
 *  after it ("December" under 13, "January" under 1). */
export function monthTicks(dates: string[], every: number): (string | null)[] {
  let last = ''
  return dates.map((d, i) => {
    if (i % every !== 0) return null
    const m = formatMonth(d)
    if (m === last) return null
    last = m
    return m
  })
}

/** The day with the longest name: Wednesday, 30 September 2026. */
const LONGEST_DAY = '2026-09-30'

/** Reviews per day. A day with reviews opens them in the side panel (`onDay`); one without does nothing. One tab stop: the
 *  arrow keys move between the days (left and right by a week), Home and End to the first and the last, Enter opens. */
export function Heatmap({ days, onDay }: { days: HeatDay[]; onDay?: (date: string) => void }) {
  const [stop, setStop] = useState<string | null>(null) // the day the Tab key lands on: the last one moved to, else today
  const [picked, setPicked] = useState<HeatDay | null>(null)
  const [wrap, width] = useSettledWidth<HTMLDivElement>()
  const [weeks, setWeeks] = useState(HEAT_WEEKS)
  // as many of the last HEAT_WEEKS weeks as the tile has room for: what is not a week's
  // column (the weekday names, the room for a month name) stays the same, so it is measured once
  useLayoutEffect(() => {
    const frame = wrap.current?.querySelector<HTMLElement>('.heatmap-frame')
    if (!frame || width == null) return
    // laid out, not as seen: while the panel opens, the tile is scaled (peekRoom.ts)
    const fixed = frame.offsetWidth - weeks * HEAT_COL
    setWeeks(Math.max(1, Math.min(HEAT_WEEKS, Math.floor((width - fixed) / HEAT_COL))))
  }, [width]) // eslint-disable-line react-hooks/exhaustive-deps
  const grid = days.length ? heatGrid(days, weeks) : { weeks: [], months: [] }
  const months = useMonthAxis(wrap, 'heat-month', grid.months, (i) => i * HEAT_COL)
  const max = Math.max(1, ...days.map((d) => d.points))
  const level = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)))
  const describe = (d: HeatDay) => `${formatWeekdayDate(d.date)}: ${plural(d.count, 'review')}`
  // where the line wraps, the number stays with its word
  const line = (day: string, n: number) => (
    <>
      {day}: <span className="heat-n">{plural(n, 'review')}</span>
    </>
  )
  const shown = picked ?? days[days.length - 1]
  const total = days.reduce((s, d) => s + d.count, 0)
  const inGrid = grid.weeks.flatMap((w) => w.days).filter((d): d is HeatDay => !!d)
  const tab = inGrid.some((d) => d.date === stop) ? stop : inGrid[inGrid.length - 1]?.date
  const move = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const i = inGrid.findIndex((d) => d.date === (e.target as HTMLElement).dataset.day)
    if (i < 0 || e.altKey || e.ctrlKey || e.metaKey) return
    const by: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7, Home: -i, End: inGrid.length - 1 - i }
    if (!(e.key in by)) return
    e.preventDefault()
    const to = inGrid[i + by[e.key]]
    if (!to) return
    setStop(to.date)
    e.currentTarget.querySelector<HTMLElement>(`[data-day="${to.date}"]`)?.focus()
  }
  if (!days.length) return null
  return (
    <div ref={wrap} className="heatmap-wrap">
      <div className="heatmap-frame" style={{ '--weeks': weeks } as CSSProperties}>
        <div className="heat-months" aria-hidden="true">
          {months.map((m, i) => (
            <span key={i} className="heat-month">
              {m ?? ''}
            </span>
          ))}
        </div>
        <div className="heat-days" aria-hidden="true">
          {WEEKDAY_LABELS.map((w, i) => (
            <span key={i} className="heat-day">
              {w}
            </span>
          ))}
        </div>
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the focus is in the parts, the arrow keys move it */}
        <div
          className="heatmap"
          role="group"
          aria-label={`Reviews per day for the last ${weeks} weeks, ${formatNumber(total)} in total`}
          onMouseLeave={() => setPicked(null)}
          onKeyDown={move}
        >
          {grid.weeks.map((w) => (
            <div key={w.start} className="heat-col">
              {w.days.map((d, j) =>
                d ? (
                  <button
                    key={d.date}
                    type="button"
                    className={`heat h${level(d.points)}${shown === d ? ' selected' : ''}`}
                    aria-label={d.count && onDay ? `${describe(d)}: show the cards` : describe(d)}
                    aria-disabled={!d.count || undefined}
                    data-day={d.date}
                    tabIndex={d.date === tab ? 0 : -1}
                    onMouseEnter={() => setPicked(d)}
                    onFocus={() => setPicked(d)}
                    onPointerEnter={() => {
                      if (d.count && onDay) prefetchSoon(reviewedDay(d.date))
                    }}
                    onPointerLeave={prefetchCancel}
                    onClick={() => {
                      setPicked(d)
                      setStop(d.date)
                      if (d.count) onDay?.(d.date)
                    }}
                  />
                ) : (
                  <span key={`x${j}`} className="heat out" />
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="heat-foot">
        {/* the longest text there can be holds the place, so the tile's width alone decides between one line and two */}
        <div className="heat-line">
          <p className="heat-readout" aria-live="polite">
            {line(picked ? formatWeekdayDate(shown.date) : 'Today', shown.count)}
          </p>
          <span className="heat-longest" aria-hidden="true">
            {line(formatWeekdayDate(LONGEST_DAY), Math.max(100, ...days.map((d) => d.count)))}
          </span>
        </div>
        <div className="legend tiny muted heat-legend" aria-hidden="true">
          <span>Less</span>
          {[1, 2, 3, 4].map((l) => (
            <span key={l} className={`heat h${l}`} />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  )
}

/** Review cards due per day for the chosen range. No numbers on the bars: a bar shows its value in a tooltip
 *  above it on hover and on keyboard focus, kept inside the chart. A day's whole column is a button (`onDay`):
 *  it opens that day's cards in the side panel. 12 weeks, or a range too long for the
 *  tile, is shown per week. One tab stop: the arrow keys (Home, End) move between the bars, Enter opens the day. */
export function Forecast({ initial, range, onDay }: { initial: ForecastDay[]; range: number; onDay?: (offset: number, date: string) => void }) {
  const [days, setDays] = useState<ForecastDay[]>(initial.slice(0, range))
  const [failed, setFailed] = useState<unknown>(null)
  const [again, setAgain] = useState(0)
  const [ref, width] = useSettledWidth<HTMLDivElement>()
  const [tip, setTip] = useState<{ i: number; el: HTMLElement } | null>(null)
  const [stop, setStop] = useState(0) // the bar the Tab key lands on: the last one moved to
  useEffect(() => {
    if (range <= initial.length) {
      setDays(initial.slice(0, range))
      setFailed(null)
      return
    }
    let live = true
    api
      .get<ForecastDay[]>(`/api/forecast?days=${range}`)
      .then((d) => {
        if (live) {
          setDays(d)
          setFailed(null)
        }
      })
      .catch((e) => {
        if (live) setFailed(e)
      })
    return () => {
      live = false
    }
  }, [range, initial, again])
  const fits = (n: number) => width == null || n * BAR_MIN + (n - 1) * BAR_GAP <= width
  const weekly = range > 30 || !fits(days.length)
  const squeezed = weekly && range <= 30
  const bars = forecastBars(days, weekly)
  const every = labelEvery(range, weekly, bars.length)
  const pitch = ((width ?? 0) + BAR_GAP) / Math.max(1, bars.length)
  const months = useMonthAxis(
    ref,
    'fc-month',
    monthTicks(
      bars.map((b) => b.date),
      every,
    ),
    (i) => (width == null ? i * 1000 : i * pitch),
    width ?? undefined,
  )
  const max = Math.max(1, ...bars.map((b) => b.count))
  const show = (i: number) => (e: { currentTarget: HTMLElement }) => setTip({ i, el: e.currentTarget })
  // a day's button covers its column: the tooltip still stands above the bar, the button's sibling
  const showBar = (i: number) => (e: { currentTarget: HTMLElement }) => setTip({ i, el: e.currentTarget.previousElementSibling as HTMLElement })
  const at = Math.min(stop, Math.max(0, bars.length - 1))
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const i = Number((e.target as HTMLElement).dataset.fc)
    if (Number.isNaN(i) || e.altKey || e.ctrlKey || e.metaKey) return
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? bars.length - 1 : null
    if (next === null) return
    e.preventDefault()
    const to = Math.max(0, Math.min(bars.length - 1, next))
    setStop(to)
    ref.current?.querySelector<HTMLElement>(`[data-fc="${to}"]`)?.focus()
  }
  if (failed) return <PartError error={failed} retry={() => setAgain((n) => n + 1)} /> // not the days of another range
  return (
    <div className="forecast-wrap">
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the focus is in the parts, the arrow keys move it */}
      <div ref={ref} className="forecast" role="group" aria-label="Reviews due" style={{ gap: BAR_GAP }} onMouseLeave={() => setTip(null)} onKeyDown={move}>
        {bars.map((b, i) => (
          <div key={b.key} className="fc-col" style={{ minWidth: BAR_MIN }}>
            <div className="fc-plot">
              {weekly || !onDay ? (
                // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- they only show the tooltip, which says what its name says
                <div
                  className="fc-bar"
                  role="img" // without one a screen reader may leave out its name
                  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the arrow keys go from bar to bar
                  tabIndex={i === at ? 0 : -1}
                  data-fc={i}
                  aria-label={b.title}
                  aria-describedby={tip?.i === i ? 'fc-tip' : undefined}
                  style={{ height: `${(b.count / max) * 100}%` }}
                  onMouseEnter={show(i)}
                  onFocus={show(i)}
                  onBlur={() => setTip((t) => (t?.i === i ? null : t))}
                />
              ) : (
                <>
                  <div className="fc-bar" aria-hidden="true" style={{ height: `${(b.count / max) * 100}%` }} />
                  <button
                    type="button"
                    className="fc-hit"
                    tabIndex={i === at ? 0 : -1}
                    data-fc={i}
                    aria-label={`${b.title}: show the cards`}
                    aria-describedby={tip?.i === i ? 'fc-tip' : undefined}
                    onClick={() => {
                      setStop(i)
                      onDay(i, b.date)
                    }}
                    onPointerEnter={() => prefetchSoon({ kind: 'day', id: i, date: b.date })}
                    onPointerLeave={prefetchCancel}
                    onPointerDown={() => prefetchPeek({ kind: 'day', id: i, date: b.date })}
                    onMouseEnter={showBar(i)}
                    onFocus={showBar(i)}
                    onBlur={() => setTip((t) => (t?.i === i ? null : t))}
                  />
                </>
              )}
            </div>
            <div className={`fc-day${i === 0 ? ' now' : ''}`}>{i % every === 0 ? formatDayOfMonth(b.date) : ' '}</div>
            <div className="fc-month">{months[i] ?? ' '}</div>
          </div>
        ))}
      </div>
      {tip && bars[tip.i] && (
        <Tip id="fc-tip" anchor={tip.el} bounds={ref}>
          {bars[tip.i].title}
        </Tip>
      )}
      {squeezed && <p className="muted tile-line fc-note">One bar per week: too many days for this width.</p>}
    </div>
  )
}

/** An item of Today's ⋯ menu: its label, then its numbers under the menu's Due and New headings (a 0 muted). */
function CountItem({ label, due, fresh, disabled, onClick }: { label: string; due?: number; fresh?: number; disabled?: boolean; onClick: () => void }) {
  const said = [label, due != null && `${formatNumber(due)} due`, fresh != null && `${formatNumber(fresh)} new`].filter(Boolean).join(', ')
  const count = (n?: number) => <span className={`menu-count${n ? '' : ' is-zero'}`}>{n != null && formatNumber(n)}</span>
  return (
    <button type="button" role="menuitem" className="menu-item" aria-label={said} disabled={disabled} onClick={onClick}>
      <span>{label}</span>
      {count(due)}
      {count(fresh)}
    </button>
  )
}

/** A tile's title, its quiet link (named after the title for screen readers) and its ⋯ menu. */
function TileHead({
  title,
  link,
  menu,
  menuClass,
  extra,
}: {
  title: string
  link?: { href: string; label: string }
  menu?: ReactNode
  menuClass?: string
  extra?: ReactNode
}) {
  return (
    <div className="tile-head">
      <h2 className="tile-title">{title}</h2>
      {extra}
      {link && (
        <a className="tile-link" href={link.href} aria-label={link.label === 'Open' ? `Open ${title}` : undefined}>
          {link.label}
        </a>
      )}
      {menu && (
        <MoreMenu label={`More for ${title.toLowerCase()}`} className={menuClass}>
          {menu}
        </MoreMenu>
      )}
    </div>
  )
}

/** A dashboard tile: a header row (title, something on its right, an optional quiet link or ⋯ menu), then its
 *  content. `span` is its share of a row of 12; a row shares out the width of tiles it does not show. */
function Tile({
  title,
  link,
  menu,
  menuClass,
  extra,
  className,
  children,
  pattern,
  span,
}: {
  title: string
  link?: { href: string; label: string }
  menu?: ReactNode
  menuClass?: string
  extra?: ReactNode
  className?: string
  children: ReactNode
  pattern?: boolean
  span?: number
}) {
  const head = <TileHead title={title} link={link} menu={menu} menuClass={menuClass} extra={extra} />
  const style = span ? ({ '--span': span } as CSSProperties) : undefined
  return pattern ? (
    <PatternSurface as="section" className={`dtile ${className ?? ''}`} aria-label={title} style={style}>
      {head}
      {children}
    </PatternSurface>
  ) : (
    <section className={`dtile ${className ?? ''}`} aria-label={title} style={style}>
      {head}
      {children}
    </section>
  )
}

const seconds = (ms: number | null | undefined) => (ms == null ? null : ms / 1000)
const fmtSeconds = (s: number) => `${s < 10 ? s.toFixed(1) : Math.round(s)} s`
const pct = (r: number | null | undefined) => (r == null ? null : Math.round(r * 100))

/** Small characters to open: the hanzi, its keyword, and a line under it. */
function CharList({ items, sub, onOpen, big }: { items: WallChar[]; sub?: (c: WallChar) => string; onOpen: (c: WallChar) => void; big?: boolean }) {
  return (
    <ul className={`plain-list char-list${big ? ' big' : ''}`}>
      {items.map((c) => (
        <li key={c.id}>
          <TipButton
            className="char-pick"
            tip={whenCut(c.keyword)}
            onClick={() => onOpen(c)}
            aria-label={`${c.hanzi} ${c.keyword ?? ''}${sub ? `, ${sub(c)}` : ''}`}
          >
            <span className="char-pick-hanzi" lang="zh-CN">
              {c.hanzi}
            </span>
            <span className="char-pick-text">
              <span className="char-pick-key">{c.keyword ?? 'No keyword'}</span>
              {sub && <span className="char-pick-sub">{sub(c)}</span>}
            </span>
          </TipButton>
        </li>
      ))}
    </ul>
  )
}

/** New this week: as many cells as fit. The columns: the tile's width; the rows: the height its neighbour gives the row
 *  (`beside`), two at least; alone in its row (a phone, nothing beside it), up to four. The box asks for two rows only and
 *  its cells do not count in its height, so the tile never makes the row higher than its neighbour does. "+N more", under
 *  the cells while some are hidden, has its own room, and opens them all in the side panel. While the layout moves the
 *  cells stay where they are (useSettledBox). */
const NEW_CELL = 40,
  NEW_GAP = 8,
  NEW_MORE = 32 // .new-more: 24 px and the gap over it
export const NEW_ALONE_ROWS = 4
export function newWeekFit(total: number, width: number | null, height: number | null, beside: boolean) {
  const cols = width == null ? 6 : Math.max(1, Math.floor((width + NEW_GAP + 0.05) / (NEW_CELL + NEW_GAP)))
  const need = Math.ceil(total / cols)
  const room = (rows: number) => rows * (NEW_CELL + NEW_GAP) - NEW_GAP + (rows < need ? NEW_MORE : 0)
  const least = Math.min(need, beside ? 2 : NEW_ALONE_ROWS)
  let rows = need
  if (!beside || height == null) rows = least
  else while (rows > least && room(rows) > height + 0.5) rows--
  return { cols, shown: Math.min(total, rows * cols), minHeight: room(least) }
}
function NewWeek({ items, beside, onOpen, onAll }: { items: WallChar[]; beside: boolean; onOpen: (c: WallChar) => void; onAll: () => void }) {
  const [box, size] = useSettledBox<HTMLDivElement>()
  const column = useMedia(PHONE) // one tile a row
  const { cols, shown, minHeight } = newWeekFit(items.length, size?.width ?? null, size?.height ?? null, beside && !column)
  return (
    <div ref={box} className="new-week" style={{ minHeight }}>
      <div className="new-cells" style={{ gridTemplateColumns: `repeat(${cols}, ${NEW_CELL}px)` }}>
        {items.slice(0, shown).map((c) => (
          <TipButton
            key={c.id}
            lang="zh-CN"
            className="wall-cell w-plain"
            aria-label={`${c.hanzi} ${c.keyword ?? ''}`}
            tip={c.keyword}
            onClick={() => onOpen(c)}
          >
            {c.hanzi}
          </TipButton>
        ))}
        {shown < items.length && (
          <button
            type="button"
            className="new-more"
            aria-label={`Show all ${formatNumber(items.length)} new characters`}
            onClick={onAll}
            onPointerEnter={() => prefetchSoon(NEW_THIS_WEEK)}
            onPointerLeave={prefetchCancel}
          >
            +{formatNumber(items.length - shown)} more
          </button>
        )}
      </div>
    </div>
  )
}

/** The last sessions as list rows (a table underneath, for screen readers): the date and time on the left, then
 *  how many reviews, the share recalled and how long, right-aligned in columns of a fixed width, then which cards.
 *  A muted header row names the columns. */
function SessionsTable({ sessions }: { sessions: SessionRow[] }) {
  const L = useLabels()
  const phone = useMedia(PHONE)
  const span = (s: SessionRow) => Math.max(0, (new Date(s.ended_at ?? s.last_review).getTime() - new Date(s.started_at).getTime()) / 1000)
  // a phone: a session a row, the whole row its link (a chevron, no underline): the date and time with the reviews
  // on the right, then the rest, wrapping
  if (phone)
    return (
      <ul className="plain-list sessions-list">
        {sessions.map((s) => (
          <li key={s.id}>
            <a className="sessions-row" href={`#/summary/${s.id}`}>
              <span className="sessions-when">
                {formatDate(s.started_at)}, {formatTime(s.started_at)}
              </span>
              <span className="num">{plural(s.reviewed, 'review')}</span>
              <span className="sessions-sub">
                <span>{formatPercent((s.recalled ?? 0) / Math.max(1, s.reviewed))} recalled</span>
                <span>{formatDuration(span(s))}</span>
                <span>{describeFilter(s.filter_json, L)}</span>
              </span>
              <span className="glist-chev" aria-hidden="true">
                <Icon name="chevron-right" size={16} />
              </span>
            </a>
          </li>
        ))}
      </ul>
    )
  return (
    <div className="table-scroll">
      <table className="sessions-table">
        <colgroup>
          <col className="sc-date" />
          <col className="sc-time" />
          <col className="sc-num" />
          <col className="sc-num" />
          <col className="sc-num" />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Time</th>
            <th scope="col" className="num">
              Reviews
            </th>
            <th scope="col" className="num">
              Recalled
            </th>
            <th scope="col" className="num">
              Duration
            </th>
            <th scope="col">Card types</th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((s) => (
            <tr key={s.id}>
              <td>
                <a href={`#/summary/${s.id}`}>{formatDate(s.started_at)}</a>
              </td>
              <td className="num-left">{formatTime(s.started_at)}</td>
              <td className="num">{formatNumber(s.reviewed)}</td>
              <td className="num">{formatPercent((s.recalled ?? 0) / Math.max(1, s.reviewed))}</td>
              <td className="num">{formatDuration(span(s))}</td>
              <td className="muted">{describeFilter(s.filter_json, L)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Progress: one row per kind that has items (characters, words, guests, places, objects), each a label, a bar of
 *  its states (as wide as their counts) and the total; the rows spread over the tile's height, one legend under them. */
export function ProgressKinds({ rows }: { rows: ProgressRow[] }) {
  const L = useLabels()
  const name = (kind: ProgressRow['kind']) => (kind === 'characters' ? 'Characters' : L.t(kind))
  return (
    <>
      <div className="progress-rows">
        {rows
          .filter((r) => r.total > 0)
          .map((r) => (
            <div key={r.kind} className="progress-row">
              <span className="progress-label">{name(r.kind)}</span>
              <StateBar counts={r} total={r.total} label={`${name(r.kind)}: ${stateWords(r).join(', ')}`} />
              <span className="progress-total">{formatNumber(r.total)}</span>
            </div>
          ))}
      </div>
      <StateLegend />
    </>
  )
}

/** "Review all due" on one line: when that does not fit beside the ring, "Review". Both labels are in the button, the
 *  unused one out of the flow (.is-off), so the long one can be measured in any font; the Enter cap only where there
 *  is a keyboard (index.css). */
function ReviewAllButton() {
  const ref = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLElement | null>(null)
  // the tile's body: its width changes whenever the button's room does (watched once it has settled, layoutMove.ts)
  useLayoutEffect(() => {
    box.current = ref.current?.closest<HTMLElement>('.today-body') ?? null
  }, [])
  const [, boxW] = useSettledWidth(box)
  const [short, setShort] = useState(false)
  useLayoutEffect(() => {
    const b = ref.current
    if (!b || boxW == null) return
    const check = () => {
      const on = b.querySelector<HTMLElement>('.review-all-label:not(.is-off)')
      const long = b.querySelector<HTMLElement>('.review-all-long')
      const parent = b.parentElement
      if (!on || !long || !parent) return
      // the room: its column, or the tile's body where the column is laid out in it (`display: contents`, narrow tiles)
      const room = getComputedStyle(parent).display === 'contents' ? (box.current?.clientWidth ?? 0) : parent.clientWidth
      // its whole content (scrollWidth: a button squeezed by its box would hide the Enter cap past its edge)
      setShort(b.scrollWidth - on.offsetWidth + long.offsetWidth > room + 0.5)
    }
    check()
    document.fonts?.ready.then(check).catch(() => {})
  }, [boxW])
  return (
    <button
      ref={ref}
      type="button"
      className="btn primary big review-all"
      aria-label="Review all due"
      aria-keyshortcuts="Enter"
      onClick={(e) => {
        void openReview('/review?mode=due', e.currentTarget)
      }}
    >
      <span className={`review-all-label key-label review-all-long${short ? ' is-off' : ''}`} aria-hidden="true">
        Review all due
      </span>
      <span className={`review-all-label key-label review-all-short${short ? '' : ' is-off'}`} aria-hidden="true">
        Review
      </span>
      <kbd aria-hidden="true">Enter</kbd>
    </button>
  )
}

/** The streak in the Activity tile's header, at its right: "16-day streak" (the number in 600), then "longest 21"
 *  while the longest is longer; with no streak going, only the longest one, if there is one. */
export function StreakLine({ current, longest }: { current: number; longest: number }) {
  if (current === 0 && longest === 0) return null
  return (
    <span className="streak-line parts">
      {current > 0 ? (
        <span>
          <b>{formatNumber(current)}</b>-day streak
        </span>
      ) : (
        <span>
          Longest streak <b>{plural(longest, 'day')}</b>
        </span>
      )}
      {current > 0 && longest > current && <span>longest {formatNumber(longest)}</span>}
    </span>
  )
}

/** The first view of the Dashboard in a browser tab: the tiles come in one after another (240 ms, rising 8 px,
 *  40 ms apart, the 8th and later together), then what fills inside each (400 ms, after its tile): the Progress bars
 *  from the left, 30 ms apart, and Today's ring. Later views show everything at once. */
const ENTERED_KEY = 'ziying-dashboard-entered'
function enterTiles(page: HTMLElement): number {
  const tiles = [...page.querySelectorAll<HTMLElement>('.dtile')]
  const delayOf = (i: number) => Math.min(i, MOTION.tileMax - 1) * MOTION.tileStagger
  const span = MOTION.tile + delayOf(tiles.length - 1)
  const ease = cubicBezier(...EASE_OUT)
  // one clock for all of them: each tile from its own start, held hidden until then
  const show = (ms: number) =>
    tiles.forEach((tile, i) => {
      const p = ease(Math.min(1, Math.max(0, (ms - delayOf(i)) / MOTION.tile)))
      tile.style.opacity = String(p)
      tile.style.transform = p < 1 ? `translateY(${(1 - p) * MOTION.tileRise}px)` : ''
    })
  show(0) // hidden already this frame
  animate(0, span, { duration: span / 1000, ease: 'linear', onUpdate: show }).finished.then(
    () =>
      tiles.forEach((tile) => {
        tile.style.opacity = ''
        tile.style.transform = ''
      }),
    () => {},
  )
  let last = 0
  tiles.forEach((tile, i) => {
    const fill = delayOf(i) + MOTION.tile
    tile.querySelectorAll<HTMLElement>('.progress-row .state-bar').forEach((bar, r) => fillBar(bar, fill + r * MOTION.fillStagger))
    const ring = tile.querySelector<SVGCircleElement>('.ring-value')
    if (ring) fillRing(ring, fill)
    last = Math.max(last, fill + MOTION.fill)
  })
  return last
}
/** A bar's segments revealed from the left by one front that moves over the filled part. */
function fillBar(bar: HTMLElement, delay: number) {
  const width = bar.clientWidth || 1
  const segs = [...bar.querySelectorAll<HTMLElement>(':scope > span')].map((el) => ({
    el,
    a: el.offsetLeft / width,
    w: Math.max(el.offsetWidth / width, 0.0001),
  }))
  const end = segs.reduce((m, x) => Math.max(m, x.a + x.w), 0)
  const show = (front: number) =>
    segs.forEach(({ el, a, w }) => {
      el.style.transform = `scaleX(${Math.min(1, Math.max(0, (front - a) / w))})`
    })
  segs.forEach(({ el }) => {
    el.style.transformOrigin = 'left center'
  })
  show(0)
  animate(0, end, { ...tween(MOTION.fill, EASE_OUT, delay), onUpdate: show }).finished.then(
    () =>
      segs.forEach(({ el }) => {
        el.style.transform = ''
        el.style.transformOrigin = ''
      }),
    () => {},
  )
}
/** Today's ring drawn from nothing to its value (an SVG stroke length). */
function fillRing(ring: SVGCircleElement, delay: number) {
  const circ = Number(ring.getAttribute('stroke-dasharray')) || 0
  const to = Number(ring.getAttribute('stroke-dashoffset')) || 0
  ring.style.transition = 'none' // its own transition (a later change of value) would ease every step again
  ring.style.strokeDashoffset = String(circ)
  animate(circ, to, {
    ...tween(MOTION.fill, EASE_OUT, delay),
    onUpdate: (v) => {
      ring.style.strokeDashoffset = String(v)
    },
  }).finished.then(
    () => {
      ring.style.strokeDashoffset = ''
      ring.style.transition = ''
    },
    () => {},
  )
}
/** Today's ring pulses once (300 ms, 1 → 1.03 → 1 with a tint) the first time a day's goal is seen reached. */
const PULSED_KEY = 'ziying-goal-pulsed'
function pulseOncePerDay(ring: HTMLElement | null | undefined, delay: number) {
  const today = isoDay(new Date())
  try {
    if (localStorage.getItem(PULSED_KEY) === today) return
    localStorage.setItem(PULSED_KEY, today)
  } catch {
    return
  }
  if (!ring || prefersReducedMotion()) return
  ring.style.animationDelay = `${delay}ms`
  ring.classList.add('is-pulsing')
  ring.addEventListener(
    'animationend',
    () => {
      ring.classList.remove('is-pulsing')
      ring.style.animationDelay = ''
    },
    { once: true },
  )
}

/** A row of tiles; nothing when every tile in it is hidden. */
function Row({ children, className }: { children: ReactNode[]; className?: string }) {
  const shown = children.filter(Boolean)
  return shown.length ? <div className={`dash-row ${className ?? ''}`}>{shown}</div> : null
}

export default function DashboardPage() {
  const L = useLabels()
  const [d, setD] = useState<Dashboard | null>(() => peek('/api/dashboard'))
  const [sessions, setSessions] = useState<SessionRow[] | null>(() => peek('/api/sessions'))
  const [failed, setFailed] = useState<unknown>(null)
  const [noSessions, setNoSessions] = useState<unknown>(null)
  const [range, setRange] = useForecastRange()
  const [byLevel, setByLevel] = useState(false)
  const [adding, setAdding] = useState<SuggestedWord | null>(null) // a suggested word in the New word dialog
  const [added, setAdded] = useState(0) // words added here: the panel with all suggestions loads again
  // one panel for a character, a word and a day's cards: going from one to another swaps its content (Peek.tsx)
  const [peeked, setPeeked] = usePeeked()
  const audio = useAudioToggle()
  const opener = useRef<HTMLElement | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const entered = useRef(false)
  const fillsEnd = useRef(0)
  useLayoutEffect(() => {
    const page = root.current
    if (entered.current || !d || !(sessions || noSessions) || !page) return
    entered.current = true
    if (firstInTab(ENTERED_KEY) && !prefersReducedMotion()) fillsEnd.current = enterTiles(page)
  }, [d, sessions, noSessions])
  const goalMet = !!d && d.goal.left === 0 && d.goal.done > 0
  useEffect(() => {
    if (goalMet) pulseOncePerDay(root.current?.querySelector<HTMLElement>('.t-today .progress-ring'), fillsEnd.current)
  }, [goalMet])

  const load = () =>
    api
      .get<Dashboard>('/api/dashboard')
      .then((x) => {
        setD(x)
        setFailed(null)
      })
      .catch(setFailed)
  const loadSessions = () =>
    api
      .get<SessionRow[]>('/api/sessions')
      .then((x) => {
        setSessions(x)
        setNoSessions(null)
      })
      .catch(setNoSessions)
  const loadAll = () => {
    load()
    loadSessions()
  }
  useEffect(loadAll, [])

  if (failed && !d) return <ErrorPage error={failed} retry={loadAll} />
  if (!d || (!sessions && !noSessions)) return <PageSkeleton title="Dashboard" /> // both, so no tile comes in after the others
  const shows = (t: DashTile) => d.tiles.includes(t)

  const openPeek = (item: PeekItem) => {
    // what opened the panel gets the focus back; from inside the panel (a day's card) it stays the day's bar
    const at = document.activeElement as HTMLElement | null
    if (!at?.closest('aside.peek')) opener.current = at
    setPeeked(item)
  }
  const openDay = (offset: number, date: string) => openPeek({ kind: 'day', id: offset, date })
  const open = (c: WallChar) => openPeek({ kind: 'character', id: c.id })
  const closePeek = () => {
    setPeeked(null)
    audio.stop()
    const el = opener.current
    if (el?.isConnected) el.focus({ preventScroll: true })
  }
  const kindCount = (ks: Kind[], key: 'due' | 'new') => ks.reduce((s, k) => s + (d.by_kind[k]?.[key] ?? 0), 0)
  const newToday = d.new_today + d.new_words_today
  const dismiss = async (key: string) => {
    await api.post(`/api/milestones/${key}/dismiss`)
    load()
  }
  const sessionTypes: [string, Kind[], string][] = [
    ['guest', ['guest'], L.kind('guest')],
    ['place', ['place'], L.kind('place')],
    ['object', ['object'], L.kind('object')],
    ['scene_read,scene_write', ['scene_read', 'scene_write'], `${L.t('scene')} review`],
    ['word_read', ['word_read'], L.kind('word_read')],
  ]
  const wk = d.week.current
  const rangeLabel = FORECAST_RANGES.find(([n]) => n === range)?.[1] ?? `${range} days`
  const hardestHref = '#/library/characters?misses=2&group=none&sort=misses&dir=desc'

  const header = (
    <header className="dash-head">
      <h1>Dashboard</h1>
      <p className="muted">{formatWeekdayDate(new Date())}</p>
    </header>
  )
  if (shows('start')) {
    return (
      <div className="page dash" ref={root}>
        {header}
        <Tile title="Get started" className="t-start" pattern>
          <div className="start-actions">
            <a className="btn primary" href="#/characters/new">
              New character
            </a>
            <a className="btn" href="#/import">
              Import
            </a>
          </div>
        </Tile>
      </div>
    )
  }

  return (
    <div className="page dash" ref={root}>
      {header}
      {d.needs_attention > 0 && (
        <div className="callout">
          <b>{plural(d.needs_attention, 'item')} need attention.</b>
          {' Their cards are paused until they are complete.'} <a href="#/attention">Complete them</a>.
        </div>
      )}

      <div className="dash-rows">
        <Row className="dash-row-top">
          {[
            <Tile
              key="today"
              title="Today"
              className="t-today"
              pattern
              span={6}
              menuClass="today-menu"
              menu={
                <>
                  {/* the numbers' headings: seen only, each item says its numbers itself */}
                  <div className="menu-head" aria-hidden="true">
                    <span />
                    <span>Due</span>
                    <span>New</span>
                  </div>
                  {sessionTypes.map(([kinds, ks, label]) => (
                    <CountItem
                      key={kinds}
                      label={label}
                      due={kindCount(ks, 'due')}
                      fresh={kindCount(ks, 'new')}
                      onClick={() => startReview({ mode: 'due', kinds })}
                    />
                  ))}
                  <hr className="pop-sep" />
                  <CountItem label="Overdue only" due={d.overdue} disabled={d.overdue === 0} onClick={() => startReview({ mode: 'overdue' })} />
                  <CountItem label="New cards only" fresh={newToday} disabled={newToday === 0} onClick={() => startReview({ mode: 'new' })} />
                  <CountItem label="Review by level…" onClick={() => setByLevel(true)} />
                </>
              }
            >
              {/* the ring: the reviews done today, filling by done over done and left; the figures beside it, top-aligned */}
              <div className="today-body">
                <ProgressRing done={d.goal.done} total={d.goal.done + d.goal.left}>
                  <Swap className="big-number" value={formatNumber(d.goal.done)} />
                  <span className="tiny muted">done</span>
                </ProgressRing>
                <div className="today-main">
                  <div className="today-figures">
                    <div>
                      <Swap className="big-number" value={formatNumber(d.due_now)} />
                      <span className="muted">due now</span>
                    </div>
                    <div>
                      <Swap className="big-number" value={formatNumber(d.new_today + d.new_words_today)} />
                      <span className="muted">new today</span>
                    </div>
                  </div>
                  <ReviewAllButton />
                  {d.estimate_minutes != null && <p className="muted tile-line today-line">About {formatNumber(d.estimate_minutes)} min</p>}
                </div>
              </div>
            </Tile>,
            <Tile key="progress" title="Progress" className="t-progress" span={6}>
              <ProgressKinds rows={d.progress} />
            </Tile>,
          ]}
        </Row>

        <Row>
          {[
            shows('hsk') && (
              <HskTile
                key="hsk"
                levels={d.hsk}
                suggestions={d.suggestions}
                onAdd={setAdding}
                onAll={() => openPeek(SUGGESTIONS)}
                onHidden={() => openPeek(HIDDEN_WORDS)}
              />
            ),
          ]}
        </Row>

        <Row>
          {[
            shows('forecast') && (
              <Tile
                key="forecast"
                title={`Next ${rangeLabel}`}
                className="t-forecast"
                span={6}
                menu={FORECAST_RANGES.map(([n, l]) => (
                  <button key={n} type="button" role="menuitemradio" aria-checked={n === range} className="menu-item" onClick={() => setRange(n)}>
                    {n === range && <Icon name="check" />}
                    {l}
                  </button>
                ))}
              >
                <Forecast initial={d.forecast} range={range} onDay={openDay} />
              </Tile>
            ),
            shows('activity') && (
              <Tile
                key="activity"
                title="Activity"
                className="t-activity"
                span={6}
                extra={shows('streak') ? <StreakLine current={d.streak.current} longest={d.streak.longest} /> : undefined}
              >
                <Heatmap days={d.heatmap} onDay={(date) => openPeek(reviewedDay(date))} />
              </Tile>
            ),
          ]}
        </Row>

        <Row>
          {[
            shows('hardest') && (
              <Tile
                key="hardest"
                title="Hardest characters"
                className="t-hardest"
                span={6}
                link={{ href: hardestHref, label: `All ${formatNumber(d.hardest_total)}` }}
              >
                <CharList items={d.hardest} big onOpen={open} sub={(c) => plural((c as WallChar & { misses: number }).misses, 'miss', 'misses')} />
              </Tile>
            ),
            shows('new_this_week') && (
              <Tile key="new" title="New this week" className="t-new" span={6}>
                <NewWeek items={d.new_this_week.items} beside={shows('hardest')} onOpen={open} onAll={() => openPeek(NEW_THIS_WEEK)} />
              </Tile>
            ),
          ]}
        </Row>

        <Row>
          {[
            shows('week') && (
              <Tile key="week" title={`This week, ${formatDayRange(d.week.start, d.week.end)}`} className="t-week" span={6}>
                <dl className="week-list">
                  <div>
                    <dt>Reviews</dt>
                    <dd>{formatNumber(wk.reviews)}</dd>
                  </div>
                  <div>
                    <dt>Recalled</dt>
                    <dd>{pct(wk.recall) != null ? `${pct(wk.recall)}%` : '–'}</dd>
                  </div>
                  <div>
                    <dt>Typical answer</dt>
                    <dd>{seconds(wk.median_think_ms) != null ? fmtSeconds(seconds(wk.median_think_ms)!) : '–'}</dd>
                  </div>
                  <div>
                    <dt>Per active day</dt>
                    <dd>{wk.per_active_day != null ? formatNumber(Math.round(wk.per_active_day)) : '–'}</dd>
                  </div>
                  <div>
                    <dt>Active days</dt>
                    <dd>{wk.active_days} of 7</dd>
                  </div>
                </dl>
              </Tile>
            ),
            shows('milestones') && (
              <Tile key="milestones" title="Milestones" className="t-milestones" span={6}>
                <ul className="plain-list tile-list">
                  {d.milestones.slice(0, 6).map((m) => (
                    <li key={m.key} className="milestone-row">
                      <span className={`parts${m.dismissed ? ' muted' : ''}`}>
                        <b>{m.title}</b>
                        <span className="muted">{formatDate(m.reached_at)}</span>
                      </span>
                      {!m.dismissed && (
                        <button className="btn small ghost" onClick={() => dismiss(m.key)}>
                          Dismiss
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </Tile>
            ),
          ]}
        </Row>

        <Row>
          {[
            shows('sessions') && (!sessions || sessions.length > 0) && (
              <Tile key="sessions" title="Recent sessions" className="t-sessions" span={12}>
                {sessions ? <SessionsTable sessions={sessions.slice(0, 6)} /> : <PartError error={noSessions} retry={loadSessions} />}
              </Tile>
            ),
          ]}
        </Row>
      </div>
      <Presence>
        {byLevel && (
          <Modal title="Review by level" onClose={() => setByLevel(false)}>
            <ScopePicker levels={d.levels} />
            <p className="tiny muted">
              The <a href="#/levels">Levels</a> page has a Review button for each level.
            </p>
          </Modal>
        )}
      </Presence>
      {/* one panel at a time, sliding in and out (Presence): an item's, or a day's of Next N days or Activity */}
      <Presence>
        {peeked && <PeekPanel item={peeked} onOpen={openPeek} onClose={closePeek} onChange={load} audio={audio} onAddWord={setAdding} revision={added} />}
      </Presence>
      <Presence>
        {adding && (
          <NewWordDialog
            key={adding.text}
            initial={{ text: adding.text, pinyin: adding.pinyin, meaning: adding.meaning }}
            onCreated={() => {
              load()
              setAdded((n) => n + 1)
            }}
            onUndone={() => {
              load()
              setAdded((n) => n + 1)
            }}
            onClose={() => setAdding(null)}
          />
        )}
      </Presence>
      <KeyStart
        onStart={() => {
          if (!peeked) void openReview('/review?mode=due', document.querySelector<HTMLElement>('.review-all'))
        }}
      />
    </div>
  )
}

function KeyStart({ onStart }: { onStart: () => void }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.key === 'Enter' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(t.tagName) && t.getAttribute?.('tabindex') !== '0') onStart()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [onStart])
  return null
}

export function describeFilter(json: string | Record<string, unknown>, L: Labels): string {
  const f = typeof json === 'string' ? JSON.parse(json || '{}') : json
  const parts: string[] = []
  const kinds = ((f.kinds as Kind[] | undefined) ?? []).filter((k) => KINDS.includes(k))
  if (kinds.length === 1) parts.push(L.kind(kinds[0]))
  else if (kinds.length === 2 && kinds.every((k) => k.startsWith('scene'))) parts.push(`${L.t('scene')} review`)
  else parts.push('All types')
  if (f.level) parts.push(`Level ${f.level}`)
  else if (f.level_from != null || f.level_to != null) parts.push(`Levels ${f.level_from ?? '…'}–${f.level_to ?? '…'}`)
  else if (f.up_to) parts.push(`Levels up to ${f.up_to}`)
  if (f.mode && f.mode !== 'due') parts.push(f.mode === 'new' ? 'new only' : 'overdue only')
  return parts.join(', ')
}
