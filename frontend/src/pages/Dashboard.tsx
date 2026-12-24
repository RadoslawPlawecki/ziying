import Select from '../components/Select'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { api, peek, KINDS, type CharStatus, type Dashboard, type DashTile, type ForecastDay, type HeatDay, type Kind, type ProgressRow, type SessionRow, type SessionScope, type WallChar, type WordStatus } from '../api'
import { navigate } from '../App'
import { watchShell } from '../peekRoom'
import { PageSkeleton } from '../components/Skeleton'
import Icon from '../components/Icon'
import { MoreMenu } from '../components/ItemActions'
import PatternSurface from '../components/PatternSurface'
import ProgressRing from '../components/ProgressRing'
import { Modal } from '../components/Pickers'
import { formatDate, formatDayMonth, formatDayRange, formatDayOfMonth, formatDuration, formatMonth, formatNumber, formatPercent, formatTime, formatWeekday, plural } from '../format'
import { useLabels, type Labels } from '../settings'
import { Presence } from '../components/Presence'
import { openReview } from '../components/NothingToReview'
import { PeekPanel, prefetchCancel, prefetchPeek, prefetchSoon, useAudioToggle, usePeeked, type PeekItem } from '../components/Peek'
import Swap from '../components/Swap'
import { animate, cubicBezier } from 'motion/react'
import { EASE_OUT, MOTION, firstInTab, prefersReducedMotion, tween } from '../motion'
import { contentWidth, useSettledWidth } from '../layoutMove'
import Tip from '../components/Tip'
import { PHONE, useMedia } from '../components/media'
import { byTouch, useLongPress } from '../components/useLongPress'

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
  const go = () => {
    const s: SessionScope = { kinds: kinds || null, mode }
    if (scope === 'level') s.level = Number(a)
    if (scope === 'up_to') s.up_to = Number(a)
    if (scope === 'range') { s.level_from = Number(a); s.level_to = Number(b) }
    startReview(s)
  }
  return (
    <div className="scope-picker" role="group" aria-label="Review scope">
      <Select label="Card types" value={kinds} onChange={setKinds} options={typeChoices(L)} />
      <Select label="Which cards" value={mode} onChange={(v) => setMode(v as typeof mode)}
              options={[['due', 'Due and new'], ['overdue', 'Overdue only'], ['new', 'New only']]} />
      <Select label="Levels" value={scope} onChange={(v) => setScope(v as typeof scope)}
              options={[['all', 'All levels'], ['level', 'Level…'], ['up_to', 'Levels up to…'], ['range', 'Levels from… to…']]} />
      {scope !== 'all' && <input aria-label={scope === 'range' ? 'From level' : 'Level'} inputMode="numeric" value={a} onChange={(e) => setA(e.target.value.replace(/\D/g, ''))} />}
      {scope === 'range' && <><span>to</span><input aria-label="To level" inputMode="numeric" value={b} onChange={(e) => setB(e.target.value.replace(/\D/g, ''))} /></>}
      <button className="btn" disabled={scope !== 'all' && (!a || (scope === 'range' && !b))} onClick={go}>Start review</button>
    </div>
  )
}

/** Activity of the last 16 weeks: columns are weeks (Monday on top), shaded by the points earned that day.
 *  Hover, focus or click a day to read its reviews. */
export const HEAT_WEEKS = 16
/** A narrow tile shows fewer weeks, never fewer than this; a week's column is a 15 px cell and its 3 px gap. */
export const HEAT_WEEKS_MIN = 8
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
    const dates = Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + w * 7 + i); return d })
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
export const FORECAST_RANGES: [number, string][] = [[7, '7 days'], [14, '14 days'], [30, '30 days'], [84, '12 weeks']]

/** The forecast range the user picked last (7 days at first). */
export function useForecastRange(): [number, (n: number) => void] {
  const [range, setRange] = useState(() => {
    try { const v = Number(window.localStorage?.getItem(FORECAST_KEY)); return FORECAST_RANGES.some(([n]) => n === v) ? v : 7 } catch { return 7 }
  })
  const set = (n: number) => { setRange(n); try { window.localStorage?.setItem(FORECAST_KEY, String(n)) } catch { /* private mode */ } }
  return [range, set]
}

/** A bar is at least this wide, with this gap; a range that does not fit is shown per week. */
export const BAR_MIN = 6
export const BAR_GAP = 2

interface Bar { key: string; date: string; count: number; title: string }

/** Bars of one day each, or of one week each (the first day of the week names it). Today's bar is the cards due
 *  now, the number Today and the badges show. */
export function forecastBars(days: ForecastDay[], weekly: boolean): Bar[] {
  if (!weekly) {
    return days.map((d, i) => ({ key: d.date, date: d.date, count: d.count,
      title: `${i === 0 ? 'Today' : `${formatWeekday(d.date, 'short')} ${formatDayMonth(d.date)}`}: ${formatNumber(d.count)} due` }))
  }
  return Array.from({ length: Math.ceil(days.length / 7) }, (_, w) => {
    const part = days.slice(w * 7, w * 7 + 7)
    const count = part.reduce((n, d) => n + d.count, 0)
    return { key: part[0].date, date: part[0].date, count,
      title: `${w === 0 ? 'This week' : `Week from ${formatDayMonth(part[0].date)}`}: ${formatNumber(count)} due` }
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

export function Heatmap({ days }: { days: HeatDay[] }) {
  const [picked, setPicked] = useState<HeatDay | null>(null)
  const [wrap, width] = useSettledWidth<HTMLDivElement>()
  const [weeks, setWeeks] = useState(HEAT_WEEKS)
  // as many of the last HEAT_WEEKS weeks as the tile has room for (at least HEAT_WEEKS_MIN): what is not a week's
  // column (the weekday names, the room for a month name) stays the same, so it is measured once
  useLayoutEffect(() => {
    const frame = wrap.current?.querySelector<HTMLElement>('.heatmap-frame')
    if (!frame || width == null) return
    const fixed = frame.getBoundingClientRect().width - weeks * HEAT_COL
    setWeeks(Math.max(HEAT_WEEKS_MIN, Math.min(HEAT_WEEKS, Math.floor((width - fixed) / HEAT_COL))))
  }, [width]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!days.length) return null
  const max = Math.max(1, ...days.map((d) => d.points))
  const level = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)))
  const grid = heatGrid(days, weeks)
  const describe = (d: HeatDay) => `${formatWeekday(d.date)} ${formatDate(d.date)}: ${plural(d.count, 'review')}`
  const shown = picked ?? days[days.length - 1]
  const total = days.reduce((s, d) => s + d.count, 0)
  return (
    <div ref={wrap} className="heatmap-wrap">
      <div className="heatmap-frame" style={{ '--weeks': weeks } as CSSProperties}>
        <div className="heat-months" aria-hidden="true">
          {grid.months.map((m, i) => <span key={i} className="heat-month">{m ?? ''}</span>)}
        </div>
        <div className="heat-days" aria-hidden="true">
          {WEEKDAY_LABELS.map((w, i) => <span key={i} className="heat-day">{w}</span>)}
        </div>
        <div className="heatmap" role="group" aria-label={`Reviews per day for the last ${weeks} weeks, ${formatNumber(total)} in total`}
             onMouseLeave={() => setPicked(null)}>
          {grid.weeks.map((w) => (
            <div key={w.start} className="heat-col">
              {w.days.map((d, j) => d
                ? <button key={d.date} type="button" className={`heat h${level(d.points)}${shown === d ? ' selected' : ''}`}
                          aria-label={describe(d)}
                          onMouseEnter={() => setPicked(d)} onFocus={() => setPicked(d)} onClick={() => setPicked(d)} />
                : <span key={`x${j}`} className="heat out" />)}
            </div>
          ))}
        </div>
      </div>
      <div className="heat-foot">
        <p className="heat-readout" aria-live="polite">{picked ? describe(shown) : `Today: ${plural(shown.count, 'review')}`}</p>
        <div className="legend tiny muted heat-legend" aria-hidden="true">
          <span>Less</span>{[1, 2, 3, 4].map((l) => <span key={l} className={`heat h${l}`} />)}<span>More</span>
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
  const [ref, width] = useSettledWidth<HTMLDivElement>()
  const [tip, setTip] = useState<{ i: number; el: HTMLElement } | null>(null)
  const [stop, setStop] = useState(0) // the bar the Tab key lands on: the last one moved to
  useEffect(() => {
    if (range <= initial.length) { setDays(initial.slice(0, range)); return }
    let live = true
    api.get<ForecastDay[]>(`/api/forecast?days=${range}`).then((d) => { if (live) setDays(d) }).catch(() => {})
    return () => { live = false }
  }, [range, initial])
  const fits = (n: number) => width == null || n * BAR_MIN + (n - 1) * BAR_GAP <= width
  const weekly = range > 30 || !fits(days.length)
  const squeezed = weekly && range <= 30
  const bars = forecastBars(days, weekly)
  const every = labelEvery(range, weekly, bars.length)
  const months = monthTicks(bars.map((b) => b.date), every)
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
  return (
    <div className="forecast-wrap">
      <div ref={ref} className="forecast" role="group" aria-label="Reviews due" style={{ gap: BAR_GAP }}
           onMouseLeave={() => setTip(null)} onKeyDown={move}>
        {bars.map((b, i) => (
          <div key={b.key} className="fc-col" style={{ minWidth: BAR_MIN }}>
            <div className="fc-plot">
              {weekly || !onDay
                ? <div className="fc-bar" tabIndex={i === at ? 0 : -1} data-fc={i} aria-label={b.title} aria-describedby={tip?.i === i ? 'fc-tip' : undefined}
                       style={{ height: `${(b.count / max) * 100}%` }}
                       onMouseEnter={show(i)} onFocus={show(i)} onBlur={() => setTip((t) => (t?.i === i ? null : t))} />
                : <>
                    <div className="fc-bar" aria-hidden="true" style={{ height: `${(b.count / max) * 100}%` }} />
                    <button type="button" className="fc-hit" tabIndex={i === at ? 0 : -1} data-fc={i} aria-label={`${b.title}: show the cards`} aria-describedby={tip?.i === i ? 'fc-tip' : undefined}
                            onClick={() => { setStop(i); onDay(i, b.date) }}
                            onPointerEnter={() => prefetchSoon({ kind: 'day', id: i, date: b.date })} onPointerLeave={prefetchCancel}
                            onPointerDown={() => prefetchPeek({ kind: 'day', id: i, date: b.date })}
                            onMouseEnter={showBar(i)} onFocus={showBar(i)} onBlur={() => setTip((t) => (t?.i === i ? null : t))} />
                  </>}
            </div>
            <div className={`fc-day${i === 0 ? ' now' : ''}`}>{i % every === 0 ? formatDayOfMonth(b.date) : ' '}</div>
            <div className="fc-month">{months[i] ?? ' '}</div>
          </div>
        ))}
      </div>
      {tip && bars[tip.i] && <Tip id="fc-tip" anchor={tip.el} bounds={ref}>{bars[tip.i].title}</Tip>}
      {squeezed && <p className="muted tile-line fc-note">One bar per week: too many days for this width.</p>}
    </div>
  )
}

/** The cards due on one day of Next N days, in the right side panel where the peek panel opens (Peek.tsx
 *  PeekFrame): the date as its title, then a row per card in the order they fall due: the item (hanzi, initial or
 *  final), its name and the card type. A character's or a word's row opens it in the peek panel. J and K move
 *  through the rows that open, Enter opens one; Esc closes and the focus goes back to the day's bar. */
/** An item of Today's ⋯ menu: its label, then its numbers under the menu's Due and New headings (a 0 muted). */
function CountItem({ label, due, fresh, disabled, onClick }: { label: string; due?: number; fresh?: number; disabled?: boolean; onClick: () => void }) {
  const said = [label, due != null && `${formatNumber(due)} due`, fresh != null && `${formatNumber(fresh)} new`].filter(Boolean).join(', ')
  const count = (n?: number) => <span className={`menu-count${n ? '' : ' is-zero'}`}>{n != null && formatNumber(n)}</span>
  return (
    <button type="button" role="menuitem" className="menu-item" aria-label={said} disabled={disabled} onClick={onClick}>
      <span>{label}</span>{count(due)}{count(fresh)}
    </button>
  )
}

/** A tile's title, its quiet link (named after the title for screen readers) and its ⋯ menu. */
function TileHead({ title, link, menu, menuClass, extra }: { title: string; link?: { href: string; label: string }; menu?: ReactNode; menuClass?: string; extra?: ReactNode }) {
  return (
    <div className="tile-head">
      <h2 className="tile-title">{title}</h2>
      {extra}
      {link && <a className="tile-link" href={link.href} aria-label={link.label === 'Open' ? `Open ${title}` : undefined}>{link.label}</a>}
      {menu && <MoreMenu label={`More for ${title.toLowerCase()}`} className={menuClass}>{menu}</MoreMenu>}
    </div>
  )
}

/** A dashboard tile: a header row (title, something on its right, an optional quiet link or ⋯ menu), then its
 *  content. `span` is its share of a row of 12; a row shares out the width of tiles it does not show. */
function Tile({ title, link, menu, menuClass, extra, className, children, pattern, span }: {
  title: string; link?: { href: string; label: string }; menu?: ReactNode; menuClass?: string; extra?: ReactNode; className?: string; children: ReactNode; pattern?: boolean; span?: number
}) {
  const head = <TileHead title={title} link={link} menu={menu} menuClass={menuClass} extra={extra} />
  const style = span ? ({ '--span': span } as CSSProperties) : undefined
  return pattern
    ? <PatternSurface as="section" className={`dtile ${className ?? ''}`} aria-label={title} style={style}>{head}{children}</PatternSurface>
    : <section className={`dtile ${className ?? ''}`} aria-label={title} style={style}>{head}{children}</section>
}

const seconds = (ms: number | null | undefined) => (ms == null ? null : ms / 1000)
const fmtSeconds = (s: number) => `${s < 10 ? s.toFixed(1) : Math.round(s)} s`
const pct = (r: number | null | undefined) => (r == null ? null : Math.round(r * 100))

export const WALL_STATE: Record<CharStatus, string> = {
  new: 'New', learning: 'Learning', review: 'In review', mastered: 'Mastered', suspended: 'Suspended', attention: 'Needs attention',
}
/** How far an in-review character is on its way to mastered: its shortest card interval over the mastered interval,
 *  0 to 1; null for any other state. The mosaic shades the cell by it (--p in index.css). */
export function masteryShare(c: WallChar, days: number | undefined): number | null {
  if (c.status !== 'review' || !days || c.interval == null) return null
  return Math.max(0, Math.min(1, c.interval / days))
}
/** An in-review character's way to mastered in words ("9 of 21 days"), or null. */
function masteryDays(c: WallChar, days?: number): string | null {
  if (masteryShare(c, days) == null) return null
  return `${formatNumber(Math.min(Math.round(c.interval!), days!))} of ${plural(days!, 'day')}`
}
/** The state in words; an in-review character with its way to mastered ("In review, 9 of 21 days"). */
export function wallStateText(c: WallChar, days?: number): string {
  const way = masteryDays(c, days)
  return way ? `${WALL_STATE.review}, ${way}` : WALL_STATE[c.status]
}
/** How a cell looks: new, suspended and incomplete characters have no fill. */
const wallClass = (st: CharStatus) => (st === 'learning' || st === 'review' || st === 'mastered' ? st : 'new')

/** The cell to move to from `from` with an arrow key: the next or previous one, or the nearest one in the
 *  row above or below (by position on screen, so it follows the wrapping and the level groups). */
export function wallStep(cells: HTMLElement[], from: number, key: string): number {
  if (key === 'ArrowRight') return Math.min(cells.length - 1, from + 1)
  if (key === 'ArrowLeft') return Math.max(0, from - 1)
  if (key === 'Home') return 0
  if (key === 'End') return cells.length - 1
  const cur = cells[from].getBoundingClientRect()
  const down = key === 'ArrowDown'
  const rows = cells.map((c, i) => ({ i, r: c.getBoundingClientRect() }))
    .filter(({ r }) => (down ? r.top > cur.top + cur.height / 2 : r.top < cur.top - cur.height / 2))
  if (!rows.length) return from
  const top = down ? Math.min(...rows.map(({ r }) => r.top)) : Math.max(...rows.map(({ r }) => r.top))
  const line = rows.filter(({ r }) => Math.abs(r.top - top) < 1)
  const x = cur.left + cur.width / 2
  return line.reduce((b, c) => (Math.abs(c.r.left + c.r.width / 2 - x) < Math.abs(b.r.left + b.r.width / 2 - x) ? c : b)).i
}

/** Arrow keys over a set of cells (buttons with a roving tab stop): the next or previous one, or the nearest one
 *  in the row above or below. Returns the index moved to, or null when the key is not one of them. */
function moveFocus(box: HTMLElement | null, selector: string, e: ReactKeyboardEvent): number | null {
  if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return null
  const cells = [...(box?.querySelectorAll<HTMLElement>(selector) ?? [])]
  const from = cells.indexOf(document.activeElement as HTMLElement)
  if (from < 0) return null
  e.preventDefault()
  const to = wallStep(cells, from, e.key)
  cells[to].focus()
  return to
}

/** Every level as one row of cells with the hanzi on its characters' state colours, 4 px apart: 32 px, or 24 px
 *  when the longest level would take more than two lines at 32 (mosaicCell). A column on the left as wide as
 *  its content holds the level number; the level in progress has
 *  its number in the accent colour and its row on a faint band. Long levels wrap within their row.
 *  It shows one page of MOSAIC_PAGE levels (WallTile turns the pages), as tall as the tallest page. Up to MOSAIC_ROWS
 *  levels the mosaic is as tall as it is; with more it scrolls inside a box of that height,
 *  with a thin scrollbar and a soft fade at the edge that has more, opening with the level in progress near
 *  the bottom. Hovering or focusing a cell magnifies it into a 48 px tile with its keyword and pinyin under it,
 *  drawn over the mosaic so nothing else moves; click or Enter opens it in the peek panel; arrow keys move (and
 *  scroll the box), and past the first or last cell turn the page. One listener for all the cells, so thousands of
 *  them stay cheap. */
export const MOSAIC_CELL = 32
export const MOSAIC_CELL_SMALL = 24
export const MOSAIC_CELL_PHONE = 28
export const MOSAIC_GAP = 4
export const MOSAIC_ROWS = 10
/** Levels on one page of the mosaic: levels 1–5, 6–10 and so on (counted in the order of the levels there are). */
export const MOSAIC_PAGE = 5
/** The page (from 0) that holds `level`, or the first one when no level is in progress. */
export function mosaicPage(groups: { level: number }[], level: number | null): number {
  const at = groups.findIndex((g) => g.level === level)
  return at < 0 ? 0 : Math.floor(at / MOSAIC_PAGE)
}
/** Each group with the index of its first item in the whole list (the cells' data-i). */
function withFirst<T>(groups: { level: number; chars: T[] }[]): { level: number; chars: T[]; first: number }[] {
  let first = 0
  return groups.map((g) => { const out = { ...g, first }; first += g.chars.length; return out })
}
/** The cell size for a row of cells `width` px wide whose longest level has `longest` characters: 32 px, unless
 *  that level would then wrap to more than two lines; then 24 px. */
export function mosaicCell(width: number | null, longest: number): number {
  if (!width) return MOSAIC_CELL
  const perLine = Math.max(1, Math.floor((width + MOSAIC_GAP) / (MOSAIC_CELL + MOSAIC_GAP)))
  return Math.ceil(longest / perLine) > 2 ? MOSAIC_CELL_SMALL : MOSAIC_CELL
}
/** The height of the tallest page of levels: `counts` has the number of cells of every level, `width` is what a row of
 *  cells has. Every page reserves it (Mosaic, WordRows), so the footer with the pager stands still. */
const LEVEL_PADDING = 8 // .mosaic-level, .word-level: 4 px above and under the cells
export function tallestPage(counts: number[], width: number, cellWidth: number, cellHeight: number): number {
  // the 0.05: a width measured a hair under a whole number of cells, which the browser still fits
  const perLine = Math.max(1, Math.floor((width + MOSAIC_GAP + 0.05) / (cellWidth + MOSAIC_GAP)))
  const pages: number[] = []
  counts.forEach((n, i) => {
    const lines = Math.max(1, Math.ceil(n / perLine)) // a level without words still has its line, with "–"
    const page = Math.floor(i / MOSAIC_PAGE)
    pages[page] = (pages[page] ?? 0) + lines * (cellHeight + MOSAIC_GAP) - MOSAIC_GAP + LEVEL_PADDING
  })
  return Math.max(0, ...pages)
}
/** The width a row of cells has: the settled width of its box less the level column, which is the same on every page
 *  (--level-digits). Null until measured. */
function useCellsWidth(box: RefObject<HTMLElement | null>, width: number | null): number | null {
  const [w, setW] = useState<number | null>(null)
  useLayoutEffect(() => {
    const cells = box.current?.querySelector<HTMLElement>('.mosaic-cells, .word-cells, .word-none')
    if (!box.current || !cells || !width) return
    setW(width - box.current.getBoundingClientRect().width + cells.getBoundingClientRect().width)
  }, [box, width])
  return w
}
/** What the magnifier shows: the tile's text and state class (with the in-review shade), a bold title and lines. */
interface MagItem { key: string; el: HTMLElement; tile: string; cls: string; title: string; sub: string[] }
const charMag = (el: HTMLElement, c: WallChar, days?: number): MagItem => ({
  key: `c${c.id}`, el, tile: c.hanzi, cls: `w-${wallClass(c.status)}`, title: c.keyword ?? 'No keyword',
  sub: [c.pinyin ?? '', masteryDays(c, days) ?? ''].filter(Boolean),
})
/** The magnifier goes with any scroll (the page's or a box's): it is fixed on the screen. */
function useMagnifier(): [MagItem | null, (m: MagItem | null) => void] {
  const [mag, setMag] = useState<MagItem | null>(null)
  useEffect(() => {
    const off = () => setMag(null)
    window.addEventListener('scroll', off, true)
    return () => window.removeEventListener('scroll', off, true)
  }, [])
  return [mag, setMag]
}

export function Mosaic({ wall, onOpen, page = 0, onPage }: {
  wall: Dashboard['wall']; onOpen: (c: WallChar) => void; page?: number; onPage?: (page: number, focus: 'first' | 'last') => void
}) {
  const [scroller, width] = useSettledWidth<HTMLDivElement>()
  const phone = useMedia(PHONE)
  const [size, setSize] = useState(MOSAIC_CELL)
  const [active, setActive] = useState(0)
  const [mag, setMag] = useMagnifier()
  const days = wall.mastered_days
  const [edges, setEdges] = useState({ top: false, bottom: false })
  const levels = withFirst(byLevel(wall.characters))
  const pages = Math.max(1, Math.ceil(levels.length / MOSAIC_PAGE))
  const shownLevels = levels.slice(page * MOSAIC_PAGE, (page + 1) * MOSAIC_PAGE)
  const scrolls = shownLevels.length > MOSAIC_ROWS
  // the roving tab stop: the active cell, or the first one shown when the active one is on another page
  const tabStop = shownLevels.some((g) => active >= g.first && active < g.first + g.chars.length) ? active : shownLevels[0]?.first ?? 0
  const longest = levels.reduce((m, g) => Math.max(m, g.chars.length), 0)
  const cellsWidth = useCellsWidth(scroller, width)
  const reserve = cellsWidth && pages > 1 ? tallestPage(levels.map((g) => g.chars.length), cellsWidth, size, size) : undefined
  // the width the cells have (the tile's, less the level column, which does not depend on the cell size)
  // (the settled width: while the sidebar moves, the cells keep a size that fits where the move ends; layoutMove.ts)
  useLayoutEffect(() => {
    const box = scroller.current
    const cells = box?.querySelector<HTMLElement>('.mosaic-cells')
    if (phone) setSize(MOSAIC_CELL_PHONE) // a phone: 28 px, a finger's target among neighbours
    else if (cells && box) setSize(mosaicCell(cells.clientWidth + (width == null ? 0 : width - contentWidth(box)), longest))
  }, [width, longest, phone]) // eslint-disable-line react-hooks/exhaustive-deps
  const measure = () => {
    const box = scroller.current
    if (!box || !scrolls) return
    const top = box.scrollTop > 1
    const bottom = box.scrollTop + box.clientHeight < box.scrollHeight - 1
    setEdges((e) => (e.top === top && e.bottom === bottom ? e : { top, bottom }))
  }
  useLayoutEffect(() => {
    const box = scroller.current
    const row = box?.querySelector<HTMLElement>(`[data-level="${wall.learning_now}"]`)
    if (box && row && scrolls && box.scrollHeight > box.clientHeight) {
      // the level in progress near the bottom: its row, and a little of the next one under it
      const rowBottom = row.getBoundingClientRect().bottom - box.getBoundingClientRect().top + box.scrollTop
      box.scrollTop = Math.max(0, rowBottom - box.clientHeight + 24)
    }
    measure()
  }, [wall.learning_now, wall.total, scrolls, size]) // eslint-disable-line react-hooks/exhaustive-deps
  const at = (t: EventTarget | null) => {
    const el = (t as HTMLElement | null)?.closest?.<HTMLElement>('.mq')
    if (!el) return null
    const c = wall.characters[Number(el.dataset.i)]
    return { c, m: charMag(el, c, days) }
  }
  // touch: a long press shows the magnifier, a tap opens
  const press = useLongPress((t) => { const h = at(t); if (h) setMag(h.m) }, () => setMag(null))
  return (
    <>
    <div ref={scroller} className={`mosaic-scroll${scrolls ? ' scrolls' : ''}${edges.top ? ' more-above' : ''}${edges.bottom ? ' more-below' : ''}`}
         style={{ ['--mq' as string]: `${size}px`, minHeight: reserve }} data-rows={levels.length} data-size={size}
         onScroll={() => { setMag(null); measure() }}>
      {scrolls && <span className="mosaic-fade top" aria-hidden="true" />}
      <div className="mosaic" role="group" aria-label="Characters by level" {...press}
           onMouseOver={(e) => { const h = at(e.target); if (h) { if (!byTouch()) setMag(h.m); prefetchSoon({ kind: 'character', id: h.c.id }) } }}
           onMouseLeave={() => { setMag(null); prefetchCancel() }}
           onPointerDown={(e) => { press.onPointerDown(e); const h = at(e.target); if (h) prefetchPeek({ kind: 'character', id: h.c.id }) }}
           onFocus={(e) => {
             const h = at(e.target)
             if (!h) return
             setActive(Number(h.m.el.dataset.i))
             prefetchPeek({ kind: 'character', id: h.c.id })
             if (h.m.el.matches(':focus-visible')) setMag(h.m)
           }}
           onBlur={() => setMag(null)}
           onClick={(e) => { const h = at(e.target); if (h) { setMag(null); onOpen(h.c) } }}
           onKeyDown={(e) => {
             // past the last cell (right or down) or the first (left or up): the next or previous page
             const cells = [...(scroller.current?.querySelectorAll<HTMLElement>('.mq') ?? [])]
             const from = cells.indexOf(document.activeElement as HTMLElement)
             if (from >= 0 && onPage && wallStep(cells, from, e.key) === from) {
               if ((e.key === 'ArrowRight' || e.key === 'ArrowDown') && page < pages - 1) { e.preventDefault(); onPage(page + 1, 'first'); return }
               if ((e.key === 'ArrowLeft' || e.key === 'ArrowUp') && page > 0) { e.preventDefault(); onPage(page - 1, 'last'); return }
             }
             const to = moveFocus(scroller.current, '.mq', e)
             if (to != null) setActive(to)
           }}>
        {shownLevels.map((g) => {
          let n = g.first - 1
          const now = g.level === wall.learning_now
          return (
            <div key={g.level} className={`mosaic-level${now ? ' is-now' : ''}`} data-level={g.level} role="group"
                 aria-label={now ? `Level ${g.level}, in progress` : `Level ${g.level}`} aria-current={now ? 'true' : undefined}>
              <span className="mosaic-label">
                <span className="mosaic-num">{g.level}</span>
              </span>
              <span className="mosaic-cells">
                {g.chars.map((c) => {
                  n += 1
                  return (
                    <button key={c.id} type="button" lang="zh-CN" className={`mq w-${wallClass(c.status)}`} data-i={n} tabIndex={n === tabStop ? 0 : -1}
                            aria-label={`${c.hanzi} ${c.keyword ?? ''}${c.pinyin ? `, ${c.pinyin}` : ''}, level ${g.level}: ${wallStateText(c, days)}`}>
                      {c.hanzi}
                    </button>
                  )
                })}
              </span>
            </div>
          )
        })}
      </div>
      {scrolls && <span className="mosaic-fade bottom" aria-hidden="true" />}
      <Magnifier shown={mag} size={size} />
    </div>
    </>
  )
}

/** The Characters tile with its Words column. One page of levels for both (MOSAIC_PAGE, opening on the level in
 *  progress); each column keeps its own even row spacing. Under both, one footer row says what applies to both: the
 *  state legend on the left, the page of levels with its arrows on the right. The arrows never move from page to page:
 *  both columns reserve their tallest page, and the range its longest text. */
function WallTile({ wall, words, onOpen, onWord, onChar }: {
  wall: Dashboard['wall']; words: Dashboard['words']; onOpen: (c: WallChar) => void; onWord: (id: number) => void
  onChar: (c: { hanzi: string; id: number | null }) => void
}) {
  const groups = byLevel(wall.characters)
  const pages = Math.ceil(groups.length / MOSAIC_PAGE)
  const [page, setPage] = useState(() => mosaicPage(groups, wall.learning_now))
  const at = Math.min(page, Math.max(0, pages - 1))
  const levels = groups.slice(at * MOSAIC_PAGE, (at + 1) * MOSAIC_PAGE).map((g) => g.level)
  const box = useRef<HTMLDivElement>(null)
  const focusTo = useRef<'first' | 'last' | null>(null)
  useLayoutEffect(() => {
    if (!focusTo.current) return
    const cells = box.current?.querySelectorAll<HTMLElement>('.mosaic .mq')
    const cell = focusTo.current === 'first' ? cells?.[0] : cells?.[cells.length - 1]
    focusTo.current = null
    cell?.focus()
  }, [at])
  const turn = (to: number, focus?: 'first' | 'last') => { focusTo.current = focus ?? null; setPage(to) }
  const range = (p: number) => {
    const shown = groups.slice(p * MOSAIC_PAGE, (p + 1) * MOSAIC_PAGE)
    const first = shown[0]?.level, last = shown[shown.length - 1]?.level
    return `${first === last ? `Level ${first}` : `Levels ${first}–${last}`} of ${formatNumber(groups.length)}`
  }
  const rangeChars = Math.max(0, ...Array.from({ length: pages }, (_, p) => range(p).length))
  const digits = Math.max(1, ...groups.map((g) => String(g.level).length))
  const pager = pages > 1 && levels.length > 0 && (
    <span className="mosaic-pager">
      <span className="mosaic-range" aria-live="polite" style={{ minWidth: `${rangeChars}ch` }}>{range(at)}</span>
      <button type="button" className="btn ghost icon-btn" aria-label="Previous levels" disabled={at === 0} onClick={() => turn(at - 1)}><Icon name="chevron-left" size={14} /></button>
      <button type="button" className="btn ghost icon-btn" aria-label="Next levels" disabled={at >= pages - 1} onClick={() => turn(at + 1)}><Icon name="chevron-right" size={14} /></button>
    </span>
  )
  return (
    <div ref={box} className="dtile t-wall" style={{ '--span': 12, '--level-digits': digits } as CSSProperties}>
      <section className="wall-chars" aria-label="Characters">
        <TileHead title="Characters" link={{ href: '#/library/characters', label: 'Open' }} />
        <Mosaic wall={wall} onOpen={onOpen} page={at} onPage={turn} />
      </section>
      <WordsColumn words={words} levels={levels} allLevels={groups.map((g) => g.level)} onWord={onWord} onChar={onChar} />
      <div className="wall-foot">
        <WallLegend locked={words.words.some((w) => w.status === 'locked')} />
        {pager}
      </div>
    </div>
  )
}

/** The magnified square: a 48 px tile over the hovered or focused one (fixed, in a portal, so the scrolling
 *  box never clips it and nothing under it moves), growing from the square's size in 120 ms and shrinking
 *  back in 100 ms; a label under it (a character's keyword and pinyin, a word's meaning and pinyin). A word's tile
 *  is as wide as the word. Clicks pass through to the square. */
function Magnifier({ shown, size }: { shown: MagItem | null; size: number }) {
  const [last, setLast] = useState(shown)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (shown) { setLast(shown); setLeaving(false); return }
    setLeaving(true)
    const t = setTimeout(() => setLast(null), 100)
    return () => clearTimeout(t)
  }, [shown])
  const cur = shown ?? last
  if (!cur || typeof document === 'undefined') return null
  const r = cur.el.getBoundingClientRect()
  const x = r.left + r.width / 2
  const y = r.top + r.height / 2
  const chars = [...cur.tile].length
  const wide = chars > 1 ? { width: chars * 28 + 16, left: -(chars * 28 + 16) / 2 } : undefined
  return createPortal(
    <div className={`mq-mag${leaving && !shown ? ' leaving' : ''}`} aria-hidden="true" data-id={cur.key}
         style={{ left: x, top: y, ['--from' as string]: String(Math.max(0.1, Math.min(size, r.height) / MAG_SIZE)) }}>
      <span key={cur.key} className={`mq-mag-tile ${cur.cls}`} lang="zh-CN" style={wide}>{cur.tile}</span>
      <span className="mq-mag-label"><b>{cur.title}</b>{cur.sub.map((t) => <span key={t}>{t}</span>)}</span>
    </div>,
    document.body,
  )
}
const MAG_SIZE = 48

function byLevel<T extends { level: number }>(chars: T[]): { level: number; chars: T[] }[] {
  const out: { level: number; chars: T[] }[] = []
  for (const c of chars) {
    const last = out[out.length - 1]
    if (last?.level === c.level) last.chars.push(c)
    else out.push({ level: c.level, chars: [c] })
  }
  return out
}

/** The states of the cells, characters and words alike, in their order (a ramp from New to Mastered); Locked, the
 *  dashed outline only words have, after them while a word is locked. */
function WallLegend({ locked }: { locked: boolean }) {
  return (
    <div className="legend tiny muted wall-legend" aria-hidden="true">
      {(['new', 'learning', 'review', 'mastered'] as const).map((st) => (
        <span key={st} className="wall-key"><span className={`wall-swatch w-${st}`} />{WALL_STATE[st]}</span>
      ))}
      {locked && <span className="wall-key"><span className="wall-swatch w-locked" />Locked</span>}
    </div>
  )
}

/** Small characters to open: the hanzi, its keyword, and a line under it. */
function CharList({ items, sub, onOpen, big }: { items: WallChar[]; sub?: (c: WallChar) => string; onOpen: (c: WallChar) => void; big?: boolean }) {
  return (
    <ul className={`plain-list char-list${big ? ' big' : ''}`}>
      {items.map((c) => (
        <li key={c.id}>
          <button type="button" className="char-pick" onClick={() => onOpen(c)} aria-label={`${c.hanzi} ${c.keyword ?? ''}${sub ? `, ${sub(c)}` : ''}`}>
            <span className="char-pick-hanzi" lang="zh-CN">{c.hanzi}</span>
            <span className="char-pick-text">
              <span className="char-pick-key" title={c.keyword ?? undefined}>{c.keyword ?? 'No keyword'}</span>
              {sub && <span className="char-pick-sub">{sub(c)}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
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
  if (phone) return (
    <ul className="plain-list sessions-list">
      {sessions.map((s) => (
        <li key={s.id}>
          <a className="sessions-row" href={`#/summary/${s.id}`}>
            <span className="sessions-when">{formatDate(s.started_at)}, {formatTime(s.started_at)}</span>
            <span className="num">{plural(s.reviewed, 'review')}</span>
            <span className="sessions-sub">
              <span>{formatPercent((s.recalled ?? 0) / Math.max(1, s.reviewed))} recalled</span>
              <span>{formatDuration(span(s))}</span>
              <span>{describeFilter(s.filter_json, L)}</span>
            </span>
            <span className="glist-chev" aria-hidden="true"><Icon name="chevron-right" size={16} /></span>
          </a>
        </li>
      ))}
    </ul>
  )
  return (
    <div className="table-scroll">
      <table className="sessions-table">
        <colgroup><col className="sc-date" /><col className="sc-time" /><col className="sc-num" /><col className="sc-num" /><col className="sc-num" /><col /></colgroup>
        <thead>
          <tr>
            <th scope="col">Date</th><th scope="col">Time</th>
            <th scope="col" className="num">Reviews</th><th scope="col" className="num">Recalled</th>
            <th scope="col" className="num">Duration</th><th scope="col">Card types</th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((s) => (
            <tr key={s.id}>
              <td><a href={`#/summary/${s.id}`}>{formatDate(s.started_at)}</a></td>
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

const PROGRESS_STATES = ['learning', 'review', 'mastered'] as const
type ProgressState = typeof PROGRESS_STATES[number]

/** The legend goes 2 by 2 (data-grid, index.css) when its items no longer fit on one row in the rows' width. The items
 *  keep their own widths in both layouts (no wrapping, start-aligned), so the answer never flips back and forth. Set on
 *  the element at once, not through state: when the panel's room changes (watchShell) the page's new layout is read
 *  right after, and the legend's height must already be the new one. React never writes the attribute. */
function useLegendGrid(room: { current: HTMLElement | null }, legend: { current: HTMLElement | null }) {
  useLayoutEffect(() => {
    const el = legend.current, box = room.current
    if (!el || !box) return
    const check = () => {
      const items = [...el.children] as HTMLElement[]
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0
      const need = items.reduce((sum, i) => sum + i.getBoundingClientRect().width, 0) + gap * Math.max(0, items.length - 1)
      el.toggleAttribute('data-grid', need > box.getBoundingClientRect().width + 0.5)
    }
    check()
    let live = true
    document.fonts?.ready.then(() => { if (live) check() }).catch(() => {})
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    watch?.observe(box)
    const unwatch = watchShell(check)
    return () => { live = false; watch?.disconnect(); unwatch() }
  }, [room, legend])
}

/** Progress: one row per kind that has items (characters, words, guests, places, objects), each a label, a bar of
 *  learning, in review and mastered on the empty track of the new ones (as wide as their counts) and the total; the
 *  rows spread over the tile's height, one legend under them. A segment names its count on hover. */
export function ProgressKinds({ rows }: { rows: ProgressRow[] }) {
  const L = useLabels()
  const box = useRef<HTMLDivElement>(null)
  const legend = useRef<HTMLParagraphElement>(null)
  useLegendGrid(box, legend)
  const [tip, setTip] = useState<{ el: HTMLElement; text: string } | null>(null)
  const name = (kind: ProgressRow['kind']) => (kind === 'characters' ? 'Characters' : L.t(kind))
  const shown = rows.filter((r) => r.total > 0)
  // touch: a long press on a segment shows its tooltip
  const press = useLongPress((t) => {
    const el = (t as HTMLElement).closest?.<HTMLElement>('.state-bar > [data-tip]')
    if (el) setTip({ el, text: el.dataset.tip ?? '' })
  }, () => setTip(null))
  return (
    <>
      <div className="progress-rows" ref={box} {...press}>
        {shown.map((r) => {
          const label = name(r.kind)
          const said = [...PROGRESS_STATES.map((st) => `${formatNumber(r[st])} ${WALL_STATE[st].toLowerCase()}`), `${formatNumber(r.new)} new`]
          return (
            <div key={r.kind} className="progress-row">
              <span className="progress-label">{label}</span>
              <div className="state-bar" role="img" aria-label={`${label}: ${said.join(', ')}`}>
                {PROGRESS_STATES.map((st: ProgressState) => r[st] > 0 && (
                  <span key={st} className={`w-${st}`} style={{ width: `${(100 * r[st]) / r.total}%` }}
                        data-tip={`${label}: ${formatNumber(r[st])} ${WALL_STATE[st].toLowerCase()}`}
                        onMouseEnter={(e) => { if (!byTouch()) setTip({ el: e.currentTarget, text: e.currentTarget.dataset.tip ?? '' }) }}
                        onMouseLeave={() => setTip(null)} />
                ))}
              </div>
              <span className="progress-total">{formatNumber(r.total)}</span>
            </div>
          )
        })}
      </div>
      <p ref={legend} className="state-counts tile-line">
        {(['new', ...PROGRESS_STATES] as const).map((st) => (
          <span key={st}><span className={`wall-swatch w-${st}`} aria-hidden="true" />{WALL_STATE[st]}</span>
        ))}
      </p>
      {tip && <Tip id="progress-tip" anchor={tip.el} bounds={box}>{tip.text}</Tip>}
    </>
  )
}

/** The right column of the Characters tile: the words of the levels on the mosaic's page (WordRows), and the locked
 *  words that wait for the fewest characters. */
function WordsColumn({ words, levels, allLevels, onWord, onChar }: {
  words: Dashboard['words']; levels: number[]; allLevels: number[]; onWord: (id: number) => void; onChar: (c: { hanzi: string; id: number | null }) => void
}) {
  const L = useLabels()
  return (
    <section className="wall-words" aria-label={L.t('words')}>
      <TileHead title={L.t('words')} link={{ href: '#/library/words', label: 'Open' }} />
      {words.total === 0 ? (
        <p className="muted tile-line parts"><span>No {L.lc('words')} yet</span><a href="#/words/new">New {L.lc('word')}</a></p>
      ) : (
        <>
          <WordRows levels={levels} allLevels={allLevels} words={words.words} onWord={onWord} />
          {words.locked > 0 && (
            <div className="next-words">
              <h3>Next to unlock</h3>
              <ul className="plain-list">
                {words.next.map((w) => (
                  <li key={w.id}>
                    <button type="button" className="next-word" title={w.meaning} onClick={() => onWord(w.id)}
                            onPointerEnter={() => prefetchSoon({ kind: 'word', id: w.id })} onPointerLeave={prefetchCancel}
                            onPointerDown={() => prefetchPeek({ kind: 'word', id: w.id })}>
                      <span className="next-word-hanzi" lang="zh-CN">{w.text}</span>
                      <span className="next-word-meaning">{w.meaning}</span>
                    </button>
                    <span className="next-needs">
                      <span className="muted">needs</span>
                      {w.missing.map((c) => (
                        <button key={c.hanzi} type="button" className="need-chip" lang="zh-CN" title={c.id ? c.keyword ?? undefined : 'Not added yet'}
                                aria-label={`${c.hanzi} ${c.id ? c.keyword ?? '' : 'Not added yet'}`.trim()} onClick={() => onChar(c)}>{c.hanzi}</button>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  )
}

/** The words as the mosaic has the characters: a row per level of the page (its number on the left; "–" when the
 *  level has no words), a cell per word on its status colours (learning, in review; ready to start an outline,
 *  locked a dashed one). Every cell is as wide as the longest word (2 to 4 hanzi), so the cells stand in columns; a
 *  longer word gets a smaller font. Hovering or focusing a cell magnifies it with its meaning and pinyin (no state
 *  word: the colours and the legend say it, the cell's label too); click or Enter opens it in the peek panel; arrow
 *  keys move. */
const WORD_CLASS: Record<WordStatus, string> = { locked: 'locked', new: 'new', suspended: 'new', learning: 'learning', review: 'review', mastered: 'mastered' }
// the state in the legend's words, for the cell's label (screen readers)
const WORD_STATE: Record<WordStatus, string> = { locked: 'Locked', new: WALL_STATE.new, suspended: 'Suspended', learning: WALL_STATE.learning, review: WALL_STATE.review, mastered: WALL_STATE.mastered }
export const WORD_CELL_CHARS = [2, 4] as const
function WordRows({ levels, allLevels, words, onWord }: {
  levels: number[]; allLevels: number[]; words: Dashboard['words']['words']; onWord: (id: number) => void
}) {
  const [box, width] = useSettledWidth<HTMLDivElement>()
  const [active, setActive] = useState(0)
  const [mag, setMag] = useMagnifier()
  const wl = Math.min(WORD_CELL_CHARS[1], Math.max(WORD_CELL_CHARS[0], ...words.map((w) => [...w.text].length)))
  const cellsWidth = useCellsWidth(box, width)
  let reserve: number | undefined
  if (cellsWidth && allLevels.length > MOSAIC_PAGE) {
    const count = new Map<number, number>()
    for (const w of words) if (w.level != null) count.set(w.level, (count.get(w.level) ?? 0) + 1)
    // .wcell: 16 px a character and 8 px at each side, 32 px high
    reserve = tallestPage(allLevels.map((l) => count.get(l) ?? 0), cellsWidth, wl * 16 + 16, MOSAIC_CELL)
  }
  const shown = levels.map((level) => ({ level, words: words.filter((w) => w.level === level) }))
  const flat = shown.flatMap((g) => g.words)
  const tabStop = Math.min(active, Math.max(0, flat.length - 1))
  const at = (t: EventTarget | null): { w: (typeof words)[number]; m: MagItem } | null => {
    const el = (t as HTMLElement | null)?.closest?.<HTMLElement>('.wcell')
    if (!el) return null
    const w = flat[Number(el.dataset.i)]
    return { w, m: { key: `w${w.id}`, el, tile: w.text, cls: `w-${WORD_CLASS[w.status]}`, title: w.meaning, sub: [w.pinyin] } }
  }
  const press = useLongPress((t) => { const h = at(t); if (h) setMag(h.m) }, () => setMag(null))
  let n = -1
  return (
    <div ref={box} className="word-rows" role="group" aria-label="Words by level" style={{ '--wl': wl, minHeight: reserve } as CSSProperties} {...press}
         onMouseOver={(e) => { const h = at(e.target); if (h) { if (!byTouch()) setMag(h.m); prefetchSoon({ kind: 'word', id: h.w.id }) } }}
         onMouseLeave={() => { setMag(null); prefetchCancel() }}
         onPointerDown={(e) => { press.onPointerDown(e); const h = at(e.target); if (h) prefetchPeek({ kind: 'word', id: h.w.id }) }}
         onFocus={(e) => { const h = at(e.target); if (h) { setActive(Number(h.m.el.dataset.i)); prefetchPeek({ kind: 'word', id: h.w.id }); if (h.m.el.matches(':focus-visible')) setMag(h.m) } }}
         onBlur={() => setMag(null)}
         onClick={(e) => { const h = at(e.target); if (h) { setMag(null); onWord(h.w.id) } }}
         onKeyDown={(e) => { const to = moveFocus(box.current, '.wcell', e); if (to != null) setActive(to) }}>
      {shown.map((g) => (
        <div key={g.level} className="word-level" data-level={g.level} role="group" aria-label={`Level ${g.level}`}>
          <span className="mosaic-num">{g.level}</span>
          {g.words.length === 0 ? <span className="word-none muted" aria-label="No words">–</span> : (
            <span className="word-cells">
              {g.words.map((w) => {
                n += 1
                const len = [...w.text].length
                return (
                  <button key={w.id} type="button" lang="zh-CN" className={`wcell w-${WORD_CLASS[w.status]}`} data-i={n} tabIndex={n === tabStop ? 0 : -1}
                          style={len > wl ? { fontSize: `${Math.floor((16 * wl) / len)}px` } : undefined}
                          aria-label={`${w.text} ${w.meaning}, ${w.pinyin}, level ${g.level}: ${WORD_STATE[w.status]}`}>{w.text}</button>
                )
              })}
            </span>
          )}
        </div>
      ))}
      <Magnifier shown={mag} size={28} />
    </div>
  )
}

/** "Review all due" on one line: when that does not fit beside the ring, "Review". Both labels are in the button, the
 *  unused one out of the flow (.is-off), so the long one can be measured in any font; the Enter cap only where there
 *  is a keyboard (index.css). */
function ReviewAllButton() {
  const ref = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLElement | null>(null)
  // the tile's body: its width changes whenever the button's room does (watched once it has settled, layoutMove.ts)
  useLayoutEffect(() => { box.current = ref.current?.closest<HTMLElement>('.today-body') ?? null }, [])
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
    <button ref={ref} type="button" className="btn primary big review-all" aria-label="Review all due" aria-keyshortcuts="Enter"
            onClick={(e) => { void openReview('/review?mode=due', e.currentTarget) }}>
      <span className={`review-all-label review-all-long${short ? ' is-off' : ''}`} aria-hidden="true">Review all due</span>
      <span className={`review-all-label review-all-short${short ? '' : ' is-off'}`} aria-hidden="true">Review</span>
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
      {current > 0
        ? <span><b>{formatNumber(current)}</b>-day streak</span>
        : <span>Longest streak <b>{plural(longest, 'day')}</b></span>}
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
  const show = (ms: number) => tiles.forEach((tile, i) => {
    const p = ease(Math.min(1, Math.max(0, (ms - delayOf(i)) / MOTION.tile)))
    tile.style.opacity = String(p)
    tile.style.transform = p < 1 ? `translateY(${(1 - p) * MOTION.tileRise}px)` : ''
  })
  show(0) // hidden already this frame
  animate(0, span, { duration: span / 1000, ease: 'linear', onUpdate: show })
    .finished.then(() => tiles.forEach((tile) => { tile.style.opacity = ''; tile.style.transform = '' }), () => {})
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
  const segs = [...bar.querySelectorAll<HTMLElement>(':scope > span')].map((el) => ({ el, a: el.offsetLeft / width, w: Math.max(el.offsetWidth / width, 0.0001) }))
  const end = segs.reduce((m, x) => Math.max(m, x.a + x.w), 0)
  const show = (front: number) => segs.forEach(({ el, a, w }) => { el.style.transform = `scaleX(${Math.min(1, Math.max(0, (front - a) / w))})` })
  segs.forEach(({ el }) => { el.style.transformOrigin = 'left center' })
  show(0)
  animate(0, end, { ...tween(MOTION.fill, EASE_OUT, delay), onUpdate: show })
    .finished.then(() => segs.forEach(({ el }) => { el.style.transform = ''; el.style.transformOrigin = '' }), () => {})
}
/** Today's ring drawn from nothing to its value (an SVG stroke length). */
function fillRing(ring: SVGCircleElement, delay: number) {
  const circ = Number(ring.getAttribute('stroke-dasharray')) || 0
  const to = Number(ring.getAttribute('stroke-dashoffset')) || 0
  ring.style.transition = 'none' // its own transition (a later change of value) would ease every step again
  ring.style.strokeDashoffset = String(circ)
  animate(circ, to, { ...tween(MOTION.fill, EASE_OUT, delay), onUpdate: (v) => { ring.style.strokeDashoffset = String(v) } })
    .finished.then(() => { ring.style.strokeDashoffset = ''; ring.style.transition = '' }, () => {})
}
/** Today's ring pulses once (300 ms, 1 → 1.03 → 1 with a tint) the first time a day's goal is seen reached. */
const PULSED_KEY = 'ziying-goal-pulsed'
function pulseOncePerDay(ring: HTMLElement | null | undefined, delay: number) {
  const today = isoDay(new Date())
  try {
    if (localStorage.getItem(PULSED_KEY) === today) return
    localStorage.setItem(PULSED_KEY, today)
  } catch { return }
  if (!ring || prefersReducedMotion()) return
  ring.style.animationDelay = `${delay}ms`
  ring.classList.add('is-pulsing')
  ring.addEventListener('animationend', () => { ring.classList.remove('is-pulsing'); ring.style.animationDelay = '' }, { once: true })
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
  const [err, setErr] = useState('')
  const [range, setRange] = useForecastRange()
  const [byLevel, setByLevel] = useState(false)
  // one panel for a character, a word and a day's cards: going from one to another swaps its content (Peek.tsx)
  const [peeked, setPeeked] = usePeeked()
  const audio = useAudioToggle()
  const opener = useRef<HTMLElement | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const entered = useRef(false)
  const fillsEnd = useRef(0)
  useLayoutEffect(() => {
    const page = root.current
    if (entered.current || !d || !sessions || !page) return
    entered.current = true
    if (firstInTab(ENTERED_KEY) && !prefersReducedMotion()) fillsEnd.current = enterTiles(page)
  }, [d, sessions])
  const goalMet = !!d && d.goal.left === 0 && d.goal.done > 0
  useEffect(() => {
    if (goalMet) pulseOncePerDay(root.current?.querySelector<HTMLElement>('.t-today .progress-ring'), fillsEnd.current)
  }, [goalMet])

  const load = () => api.get<Dashboard>('/api/dashboard').then(setD).catch((e) => setErr(String(e.message)))
  useEffect(() => {
    load()
    api.get<SessionRow[]>('/api/sessions').then(setSessions).catch(() => setSessions([]))
  }, [])

  if (err) return <div className="page"><p className="error">{err}</p></div>
  if (!d || !sessions) return <PageSkeleton title="Dashboard" /> // both, so no tile comes in after the others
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
  const dismiss = async (key: string) => { await api.post(`/api/milestones/${key}/dismiss`); load() }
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
      <p className="muted">{formatWeekday(new Date())}, {formatDate(new Date())}</p>
    </header>
  )
  if (shows('start')) {
    return (
      <div className="page dash" ref={root}>
        {header}
        <Tile title="Get started" className="t-start" pattern>
          <div className="start-actions">
            <a className="btn primary" href="#/characters/new">New character</a>
            <a className="btn" href="#/import">Import</a>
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
          <b>{plural(d.needs_attention, 'item')} need attention.</b> Their cards are paused until they are complete.{' '}
          <a href="#/attention">Complete them</a>.
        </div>
      )}

      <div className="dash-rows">
        <Row className="dash-row-top">{[
          <Tile key="today" title="Today" className="t-today" pattern span={6}
            menuClass="today-menu" menu={<>
              {/* the numbers' headings: seen only, each item says its numbers itself */}
              <div className="menu-head" aria-hidden="true"><span /><span>Due</span><span>New</span></div>
              {sessionTypes.map(([kinds, ks, label]) => (
                <CountItem key={kinds} label={label} due={kindCount(ks, 'due')} fresh={kindCount(ks, 'new')} onClick={() => startReview({ mode: 'due', kinds })} />
              ))}
              <hr className="pop-sep" />
              <CountItem label="Overdue only" due={d.overdue} disabled={d.overdue === 0} onClick={() => startReview({ mode: 'overdue' })} />
              <CountItem label="New cards only" fresh={newToday} disabled={newToday === 0} onClick={() => startReview({ mode: 'new' })} />
              <CountItem label="Review by level…" onClick={() => setByLevel(true)} />
            </>}>
            {/* the ring: the reviews done today, filling by done over done and left; the figures beside it, top-aligned */}
            <div className="today-body">
              <ProgressRing done={d.goal.done} total={d.goal.done + d.goal.left}>
                <Swap className="big-number" value={formatNumber(d.goal.done)} />
                <span className="tiny muted">done</span>
              </ProgressRing>
              <div className="today-main">
                <div className="today-figures">
                  <div>
                    <Swap className="big-number" value={formatNumber(d.due_now)} /><span className="muted">due now</span>
                  </div>
                  <div><Swap className="big-number" value={formatNumber(d.new_today + d.new_words_today)} /><span className="muted">new today</span></div>
                </div>
                <ReviewAllButton />
                {d.estimate_minutes != null && <p className="muted tile-line today-line">About {formatNumber(d.estimate_minutes)} min</p>}
              </div>
            </div>
          </Tile>,
          <Tile key="progress" title="Progress" className="t-progress" span={6}><ProgressKinds rows={d.progress} /></Tile>,
        ]}</Row>

        <Row>{[
          shows('characters') && (
            <WallTile key="wall" wall={d.wall} words={d.words} onOpen={open} onWord={(id) => openPeek({ kind: 'word', id })}
              onChar={(c) => openPeek(c.id ? { kind: 'character', id: c.id } : { kind: 'missing', id: 0, hanzi: c.hanzi })} />
          ),
        ]}</Row>

        <Row>{[
          shows('forecast') && <Tile key="forecast" title={`Next ${rangeLabel}`} className="t-forecast" span={6}
            menu={FORECAST_RANGES.map(([n, l]) => (
              <button key={n} type="button" role="menuitemradio" aria-checked={n === range} className="menu-item" onClick={() => setRange(n)}>
                {n === range && <Icon name="check" />}{l}
              </button>
            ))}>
            <Forecast initial={d.forecast} range={range} onDay={openDay} />
          </Tile>,
          shows('activity') && <Tile key="activity" title="Activity" className="t-activity" span={6}
            extra={shows('streak') ? <StreakLine current={d.streak.current} longest={d.streak.longest} /> : undefined}>
            <Heatmap days={d.heatmap} />
          </Tile>,
        ]}</Row>

        <Row>{[
          shows('hardest') && (
            <Tile key="hardest" title="Hardest characters" className="t-hardest" span={6}
              link={{ href: hardestHref, label: `All ${formatNumber(d.hardest_total)}` }}>
              <CharList items={d.hardest} big onOpen={open} sub={(c) => plural((c as WallChar & { misses: number }).misses, 'miss', 'misses')} />
            </Tile>
          ),
          shows('new_this_week') && (
            <Tile key="new" title="New this week" className="t-new" span={6}>
              <div className="new-week">
                {d.new_this_week.items.map((c) => (
                  <button key={c.id} type="button" lang="zh-CN" className="wall-cell w-plain" aria-label={`${c.hanzi} ${c.keyword ?? ''}`}
                          title={c.keyword ?? undefined} onClick={() => open(c)}>{c.hanzi}</button>
                ))}
                {d.new_this_week.total > d.new_this_week.items.length && (
                  <span className="muted new-more">+{formatNumber(d.new_this_week.total - d.new_this_week.items.length)} more</span>
                )}
              </div>
            </Tile>
          ),
        ]}</Row>

        <Row>{[
          shows('week') && <Tile key="week" title={`This week, ${formatDayRange(d.week.start, d.week.end)}`} className="t-week" span={6}>
            <dl className="week-list">
              <div><dt>Reviews</dt><dd>{formatNumber(wk.reviews)}</dd></div>
              <div><dt>Recalled</dt><dd>{pct(wk.recall) != null ? `${pct(wk.recall)}%` : '–'}</dd></div>
              <div><dt>Typical answer</dt><dd>{seconds(wk.median_think_ms) != null ? fmtSeconds(seconds(wk.median_think_ms)!) : '–'}</dd></div>
              <div><dt>Per active day</dt><dd>{wk.per_active_day != null ? formatNumber(Math.round(wk.per_active_day)) : '–'}</dd></div>
              <div><dt>Active days</dt><dd>{wk.active_days} of 7</dd></div>
            </dl>
          </Tile>,
          shows('milestones') && <Tile key="milestones" title="Milestones" className="t-milestones" span={6}>
            <ul className="plain-list tile-list">
              {d.milestones.slice(0, 6).map((m) => (
                <li key={m.key} className="milestone-row">
                  <span className={`parts${m.dismissed ? ' muted' : ''}`}><b>{m.title}</b><span className="muted">{formatDate(m.reached_at)}</span></span>
                  {!m.dismissed && <button className="btn small ghost" onClick={() => dismiss(m.key)}>Dismiss</button>}
                </li>
              ))}
            </ul>
          </Tile>,
        ]}</Row>

        <Row>{[
          shows('sessions') && sessions.length > 0 && <Tile key="sessions" title="Recent sessions" className="t-sessions" span={12}>
            <SessionsTable sessions={sessions.slice(0, 6)} />
          </Tile>,
        ]}</Row>
      </div>
      <Presence>{byLevel && (
        <Modal title="Review by level" onClose={() => setByLevel(false)}>
          <ScopePicker levels={d.levels} />
          <p className="tiny muted">The <a href="#/levels">Levels</a> page has a Review button for each level.</p>
        </Modal>
      )}</Presence>
      {/* one panel at a time, sliding in and out (Presence): an item's, or a day's of Next N days */}
      <Presence>{peeked && <PeekPanel item={peeked} onOpen={openPeek} onClose={closePeek} audio={audio} />}</Presence>
      <KeyStart onStart={() => { if (!peeked) void openReview('/review?mode=due', document.querySelector<HTMLElement>('.review-all')) }} />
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
