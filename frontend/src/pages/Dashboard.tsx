import { useEffect, useState, type ReactNode } from 'react'
import { api, KINDS, type Dashboard, type ForecastDay, type HeatDay, type Kind, type Rating, type SessionScope } from '../api'
import { navigate } from '../App'
import { BrushRing } from '../components/Brush'
import EmptyState from '../components/EmptyState'
import Icon, { type IconName } from '../components/Icon'
import { MoreMenu } from '../components/ItemActions'
import PatternSurface from '../components/PatternSurface'
import { Modal } from '../components/Pickers'
import { formatDate, formatDateTime, formatDayMonth, formatDayOfMonth, formatMonth, formatNumber, formatWeekday, plural } from '../format'
import { useLabels, type Labels } from '../settings'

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
      <select aria-label="Card types" value={kinds} onChange={(e) => setKinds(e.target.value)}>
        {typeChoices(L).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <select aria-label="Which cards" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
        <option value="due">Due and new</option>
        <option value="overdue">Overdue only</option>
        <option value="new">New only</option>
      </select>
      <select aria-label="Levels" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
        <option value="all">All levels</option>
        <option value="level">Level…</option>
        <option value="up_to">Levels up to…</option>
        <option value="range">Levels from… to…</option>
      </select>
      {scope !== 'all' && <input aria-label={scope === 'range' ? 'From level' : 'Level'} inputMode="numeric" value={a} onChange={(e) => setA(e.target.value.replace(/\D/g, ''))} />}
      {scope === 'range' && <><span>to</span><input aria-label="To level" inputMode="numeric" value={b} onChange={(e) => setB(e.target.value.replace(/\D/g, ''))} /></>}
      <button className="btn" disabled={scope !== 'all' && (!a || (scope === 'range' && !b))} onClick={go}>Start review</button>
    </div>
  )
}

interface SessionRow { id: number; started_at: string; reviewed: number; filter_json: string }

/** Points per day for the last 16 weeks: columns are weeks (Monday on top). Hover, focus or click
 *  a day to read its points and reviews. */
export const HEAT_WEEKS = 16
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

export function Heatmap({ days, activity, longestStreak, stats = true }: { days: HeatDay[]; activity?: Dashboard['activity']; longestStreak?: number; stats?: boolean }) {
  const L = useLabels()
  const [picked, setPicked] = useState<HeatDay | null>(null)
  if (!days.length) return null
  const max = Math.max(1, ...days.map((d) => d.points))
  const level = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)))
  const grid = heatGrid(days)
  const describe = (d: HeatDay) => `${formatWeekday(d.date)} ${formatDate(d.date)}: ${plural(d.points, 'point')} · ${plural(d.count, 'review')}`
  const shown = picked ?? days[days.length - 1]
  const total = days.reduce((s, d) => s + d.points, 0)
  return (
    <div className={stats ? 'activity-grid' : 'activity-grid solo'}>
    <div className="heatmap-wrap">
      <div className="heatmap-frame">
        <div className="heat-months" aria-hidden="true">
          {grid.months.map((m, i) => <span key={i} className="heat-month">{m ?? ''}</span>)}
        </div>
        <div className="heat-days" aria-hidden="true">
          {WEEKDAY_LABELS.map((w, i) => <span key={i} className="heat-day">{w}</span>)}
        </div>
        <div className="heatmap" role="group" aria-label={`Points per day for the last ${HEAT_WEEKS} weeks, ${formatNumber(total)} in total`}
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
      <p className="heat-readout" aria-live="polite">
        {picked ? describe(shown) : <>Today: {plural(shown.points, 'point')} · {plural(shown.count, 'review')}</>}
      </p>
      <div className="legend tiny muted heat-legend">
        <span>Fewer points</span>{[0, 1, 2, 3, 4].map((l) => <span key={l} className={`heat h${l}`} aria-hidden="true" />)}<span>More</span>
      </div>
    </div>
    {stats && <ActivityStats days={days} activity={activity} longestStreak={longestStreak} />}
    <p className="tiny muted activity-note">
      A review earns 1–4 points by its rating: {([1, 2, 3, 4] as Rating[]).map((r) => `${L.rating(r)} ${r}`).join(', ')}.
    </p>
    </div>
  )
}

/** Numbers beside the heatmap: from its 16 weeks, plus recall and answer time of the last 30 days. */
function ActivityStats({ days, activity, longestStreak }: { days: HeatDay[]; activity?: Dashboard['activity']; longestStreak?: number }) {
  const reviews = days.reduce((s, d) => s + d.count, 0)
  const active = days.filter((d) => d.count > 0)
  const best = active.reduce<HeatDay | null>((b, d) => (!b || d.points > b.points ? d : b), null)
  const seconds = activity?.median_think_ms != null ? activity.median_think_ms / 1000 : null
  const stats: [string, string][] = [
    [formatNumber(reviews), `reviews in 16 weeks · ${plural(days.reduce((s, d) => s + d.points, 0), 'point')}`],
    [longestStreak != null ? plural(longestStreak, 'day') : '–', 'longest streak'],
    [active.length ? formatNumber(Math.round(reviews / active.length)) : '–', 'per active day'],
    [best ? formatNumber(best.points) : '–', best ? `points on the best day, ${formatDayMonth(best.date)}` : 'points on the best day'],
    [activity?.recall != null ? `${Math.round(activity.recall * 100)}%` : '–', `recalled, last ${activity?.days ?? 30} days`],
    [seconds != null ? `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s` : '–', 'typical answer time'],
  ]
  return (
    <dl className="activity-stats">
      {stats.map(([value, label]) => (
        <div key={label} className="activity-stat"><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  )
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

/** Review cards due per day for the chosen range; 12 weeks are shown per week. */
export function Forecast({ initial, range }: { initial: ForecastDay[]; range: number }) {
  const [days, setDays] = useState<ForecastDay[]>(initial.slice(0, range))
  useEffect(() => {
    if (range <= initial.length) { setDays(initial.slice(0, range)); return }
    let live = true
    api.get<ForecastDay[]>(`/api/forecast?days=${range}`).then((d) => { if (live) setDays(d) }).catch(() => {})
    return () => { live = false }
  }, [range, initial])
  if (!days.length) return null
  const weekly = range > 30
  // under each bar the day of the month (a week: its first day); the month in a row below, where it starts
  const bars = weekly
    ? Array.from({ length: Math.ceil(days.length / 7) }, (_, w) => {
        const part = days.slice(w * 7, w * 7 + 7)
        const count = part.reduce((s, d) => s + d.count, 0)
        return { key: part[0].date, date: part[0].date, count,
                 title: `${w === 0 ? 'This week' : `Week from ${formatDate(part[0].date)}`}: ${plural(count, 'review')}` }
      })
    : days.map((d, i) => ({ key: d.date, date: d.date, count: d.count,
                            title: `${i === 0 ? 'Today' : `${formatWeekday(d.date, 'short')} ${formatDate(d.date)}`}: ${plural(d.count, 'review')}` }))
  const every = bars.length > 16 ? 5 : 1 // 30 bars: a number under every fifth
  const month = (i: number) => (i === 0 || formatMonth(bars[i].date) !== formatMonth(bars[i - 1].date) ? formatMonth(bars[i].date) : '')
  const max = Math.max(1, ...bars.map((b) => b.count))
  return (
    <div className={`forecast${bars.length > 14 ? ' dense' : ''}`} role="img" aria-label={`Reviews due: ${bars.map((b) => b.title).join('; ')}`}>
      {bars.map((b, i) => (
        <div key={b.key} className="fc-col" title={b.title}>
          <div className="fc-val">{b.count || ''}</div>
          <div className="fc-bar" style={{ height: `${(b.count / max) * 100}%` }} />
          <div className={`fc-day${i === 0 ? ' now' : ''}`}>{i % every === 0 ? formatDayOfMonth(b.date) : '\u00a0'}</div>
          <div className="fc-month">{month(i) || '\u00a0'}</div>
        </div>
      ))}
    </div>
  )
}

/** A dashboard tile: a header row (16 px icon, title, an optional quiet link or ⋯ menu), then its content. */
function Tile({ icon, title, link, menu, className, children, pattern }: {
  icon: IconName; title: string; link?: { href: string; label: string }; menu?: ReactNode; className?: string; children: ReactNode; pattern?: boolean
}) {
  const head = (
    <div className="tile-head">
      <Icon name={icon} />
      <h2 className="tile-title">{title}</h2>
      {link && <a className="tile-link" href={link.href}>{link.label}</a>}
      {menu && <MoreMenu label={`More for ${title.toLowerCase()}`}>{menu}</MoreMenu>}
    </div>
  )
  return pattern
    ? <PatternSurface as="section" className={`dtile ${className ?? ''}`} aria-label={title}>{head}{children}</PatternSurface>
    : <section className={`dtile ${className ?? ''}`} aria-label={title}>{head}{children}</section>
}

/** The change against the 7 days before, only when both weeks have real numbers. */
function Delta({ now, before, better = 'up', format = (n: number) => formatNumber(Math.abs(n)) }: {
  now: number | null | undefined; before: number | null | undefined; better?: 'up' | 'down'; format?: (n: number) => string
}) {
  if (now == null || before == null) return null
  const d = now - before
  if (Math.abs(d) < 1e-9) return <span className="delta same" title="Same as the 7 days before">±0</span>
  const good = better === 'up' ? d > 0 : d < 0
  return (
    <span className={`delta ${good ? 'good' : 'bad'}`} title={`vs the 7 days before (${format(before)})`}>
      {d > 0 ? '+' : '−'}{format(d)}
    </span>
  )
}

const seconds = (ms: number | null | undefined) => (ms == null ? null : ms / 1000)
const fmtSeconds = (s: number) => `${s < 10 ? s.toFixed(1) : Math.round(s)} s`
const pct = (r: number | null | undefined) => (r == null ? null : Math.round(r * 100))

export default function DashboardPage() {
  const L = useLabels()
  const [d, setD] = useState<Dashboard | null>(null)
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [err, setErr] = useState('')
  const [range, setRange] = useForecastRange()
  const [byLevel, setByLevel] = useState(false)

  const load = () => api.get<Dashboard>('/api/dashboard').then(setD).catch((e) => setErr(String(e.message)))
  useEffect(() => {
    load()
    api.get<SessionRow[]>('/api/sessions').then(setSessions).catch(() => {})
  }, [])

  if (err) return <div className="page"><p className="error">{err}</p></div>
  if (!d) return <div className="page"><p className="muted">Loading…</p></div>

  const empty = d.cards_total === 0
  const kindCount = (ks: Kind[], key: 'due' | 'new') => ks.reduce((s, k) => s + (d.by_kind[k]?.[key] ?? 0), 0)
  const dismiss = async (key: string) => { await api.post(`/api/milestones/${key}/dismiss`); load() }
  const sessionTypes: [string, Kind[], string][] = [
    ['guest', ['guest'], L.kind('guest')],
    ['place', ['place'], L.kind('place')],
    ['object', ['object'], L.kind('object')],
    ['scene_read,scene_write', ['scene_read', 'scene_write'], `${L.t('scene')} review`],
    ['word_read', ['word_read'], L.kind('word_read')],
  ]
  const canStart = d.due_now > 0 || d.new_today > 0 || d.new_words_today > 0
  const wk = d.week.current
  const prev = d.week.previous
  const cl = d.current_level
  const rangeLabel = FORECAST_RANGES.find(([n]) => n === range)?.[1] ?? `${range} days`

  return (
    <div className="page dash">
      <header className="dash-head">
        <h1>Dashboard</h1>
        <p className="muted">{formatWeekday(new Date())}, {formatDate(new Date())}</p>
      </header>
      {empty && (
        <EmptyState title="No cards yet">
          Add characters in <a href="#/library/characters">Characters</a> or import a JSON or CSV file in{' '}
          <a href="#/import">Import and backup</a>.
        </EmptyState>
      )}
      {d.needs_attention > 0 && (
        <div className="callout">
          <b>{plural(d.needs_attention, 'item')} need attention.</b> Their cards are paused until they are complete.{' '}
          <a href="#/attention">Complete them</a>.
        </div>
      )}

      <div className="dash-grid">
        <Tile icon="review" title="Today" className="t-today" pattern
          menu={<>
            {sessionTypes.map(([kinds, ks, label]) => (
              <button key={kinds} type="button" role="menuitem" className="menu-item" onClick={() => startReview({ mode: 'due', kinds })}>
                {label}<span className="menu-count">{formatNumber(kindCount(ks, 'due'))} due · {formatNumber(kindCount(ks, 'new'))} new</span>
              </button>
            ))}
            <button type="button" role="menuitem" className="menu-item" disabled={d.overdue === 0} onClick={() => startReview({ mode: 'overdue' })}>
              Overdue only<span className="menu-count">{formatNumber(d.overdue)}</span>
            </button>
            <button type="button" role="menuitem" className="menu-item" disabled={d.new_today + d.new_words_today === 0} onClick={() => startReview({ mode: 'new' })}>
              New cards only<span className="menu-count">{formatNumber(d.new_today + d.new_words_today)}</span>
            </button>
            <button type="button" role="menuitem" className="menu-item" onClick={() => setByLevel(true)}>Review by level…</button>
          </>}>
          <div className="today-body">
            <BrushRing done={d.goal.done} total={d.goal.done + d.goal.left}>
              <span className="big-number">{formatNumber(d.goal.left)}</span>
              <span className="tiny muted">left</span>
            </BrushRing>
            <div className="today-main">
              <div className="today-figures">
                <div><span className="big-number">{formatNumber(d.due_now)}</span><span className="muted">due now</span></div>
                <div><span className="big-number">{formatNumber(d.new_today + d.new_words_today)}</span><span className="muted">new today</span></div>
              </div>
              <button type="button" className="btn primary big" disabled={!canStart} onClick={() => startReview({ mode: 'due' })}>
                Review all due <kbd>Enter</kbd>
              </button>
              <p className="muted tile-line">
                {d.goal.done ? `${plural(d.goal.done, 'review')} done` : 'No reviews yet today'} · {plural(d.points_today, 'point')}
                {d.overdue > 0 && <> · <span className="warn-text">{formatNumber(d.overdue)} overdue</span></>}
                {d.learning > 0 && <> · {formatNumber(d.learning)} in learning</>}
              </p>
            </div>
          </div>
        </Tile>

        <Tile icon="flame" title="Streak" className="t-streak">
          <div className="big-number">{plural(d.streak.current, 'day')}</div>
          <p className="muted tile-line">Longest {plural(d.streak.longest, 'day')}</p>
        </Tile>

        <Tile icon="medal" title="Characters mastered" className="t-mastered">
          <div className="big-row">
            <span className="big-number">{formatNumber(d.mastered.total)}</span>
            <Delta now={wk.mastered} before={prev?.mastered} />
          </div>
          <p className="muted tile-line">{formatNumber(wk.mastered)} in the last 7 days · of {formatNumber(d.items.characters)} characters</p>
        </Tile>

        <Tile icon="calendar" title="Activity" className="t-activity">
          <Heatmap days={d.heatmap} activity={d.activity} longestStreak={d.streak.longest} stats={false} />
        </Tile>

        <Tile icon="chart" title="This week" className="t-week">
          <dl className="week-list">
            <div><dt>Reviews</dt><dd>{formatNumber(wk.reviews)}<Delta now={wk.reviews} before={prev?.reviews} /></dd></div>
            <div><dt>Recalled</dt><dd>{pct(wk.recall) != null ? `${pct(wk.recall)}%` : '–'}<Delta now={pct(wk.recall)} before={pct(prev?.recall)} format={(n) => `${Math.abs(n)} pt`} /></dd></div>
            <div><dt>Typical answer</dt><dd>{seconds(wk.median_think_ms) != null ? fmtSeconds(seconds(wk.median_think_ms)!) : '–'}
              <Delta now={seconds(wk.median_think_ms)} before={seconds(prev?.median_think_ms)} better="down" format={(n) => fmtSeconds(Math.abs(n))} /></dd></div>
            <div><dt>Per active day</dt><dd>{wk.per_active_day != null ? formatNumber(Math.round(wk.per_active_day)) : '–'}
              <Delta now={wk.per_active_day != null ? Math.round(wk.per_active_day) : null} before={prev?.per_active_day != null ? Math.round(prev.per_active_day) : null} /></dd></div>
            <div><dt>Active days</dt><dd>{wk.active_days} of 7<Delta now={wk.active_days} before={prev?.active_days} /></dd></div>
            <div><dt>Points</dt><dd>{formatNumber(wk.points)}<Delta now={wk.points} before={prev?.points} /></dd></div>
          </dl>
          {!prev && wk.reviews > 0 && <p className="tiny muted">The change shows once there are two weeks to compare.</p>}
        </Tile>

        <Tile icon="clock" title={`Next ${rangeLabel}`} className="t-forecast"
          menu={FORECAST_RANGES.map(([n, l]) => (
            <button key={n} type="button" role="menuitemradio" aria-checked={n === range} className="menu-item" onClick={() => setRange(n)}>
              {n === range && <Icon name="check" />}{l}
            </button>
          ))}>
          <Forecast initial={d.forecast} range={range} />
          <p className="muted tile-line">{range > 30 ? 'One bar per week; this week' : 'Today'} includes overdue cards.</p>
        </Tile>

        <Tile icon="levels" title="Current level" className="t-level" link={{ href: '#/levels', label: 'Levels' }}>
          {cl ? (
            <>
              <div className="big-number">Level {cl.level}</div>
              <div className="level-bar" role="img" aria-label={`${cl.mastered} of ${cl.characters} characters mastered`}>
                <span style={{ width: `${(100 * cl.mastered) / Math.max(1, cl.characters)}%` }} />
              </div>
              <p className="muted tile-line">{formatNumber(cl.mastered)} of {plural(cl.characters, 'character')} mastered</p>
            </>
          ) : <p className="muted tile-line">{empty ? 'No levels yet.' : 'Every level is mastered.'}</p>}
        </Tile>

        <Tile icon="word" title={L.t('words')} className="t-words" link={{ href: '#/library/words', label: 'Open' }}>
          <div className="big-number">{formatNumber(d.words_learned)}</div>
          <p className="muted tile-line">
            learned of {formatNumber(d.items.words)}{d.locked_words ? ` · ${formatNumber(d.locked_words)} locked` : ''}
            {d.new_words_today ? ` · ${formatNumber(d.new_words_today)} new today` : ''}
          </p>
        </Tile>

        <Tile icon="star" title="Milestones" className="t-milestones">
          {d.milestones.length === 0 ? <p className="muted tile-line">None reached yet.</p> : (
            <ul className="plain-list tile-list">
              {d.milestones.slice(0, 6).map((m) => (
                <li key={m.key} className="milestone-row">
                  <span className={m.dismissed ? 'muted' : ''}><b>{m.title}</b> <span className="muted">· {formatDate(m.reached_at)}</span></span>
                  {!m.dismissed && <button className="btn small ghost" onClick={() => dismiss(m.key)}>Dismiss</button>}
                </li>
              ))}
            </ul>
          )}
        </Tile>

        <Tile icon="list" title="Recent sessions" className="t-sessions">
          {sessions.length === 0 ? <p className="muted tile-line">No sessions yet.</p> : (
            <ul className="plain-list tile-list">
              {sessions.slice(0, 6).map((s) => (
                <li key={s.id}>
                  <a href={`#/summary/${s.id}`}>{formatDateTime(s.started_at)}</a>{' '}
                  <span className="muted">· {plural(s.reviewed, 'review')} · {describeFilter(s.filter_json, L)}</span>
                </li>
              ))}
            </ul>
          )}
        </Tile>
      </div>
      {byLevel && (
        <Modal title="Review by level" onClose={() => setByLevel(false)} wide>
          <ScopePicker levels={d.levels} />
          <p className="tiny muted">The <a href="#/levels">Levels</a> page has a Review button for each level.</p>
        </Modal>
      )}
      <KeyStart onStart={() => canStart && startReview({ mode: 'due' })} />
      <p className="tiny muted dash-foot">
        {formatNumber(d.items.characters)} characters · {formatNumber(d.items.guests)} {L.lc('guests')} · {formatNumber(d.items.places)}{' '}
        {L.lc('places')} · {formatNumber(d.items.objects)} {L.lc('objects')} · {formatNumber(d.items.words)} {L.lc('words')} ·{' '}
        {formatNumber(d.cards_total)} cards
        {d.suspended ? ` · ${formatNumber(d.suspended)} suspended` : ''}
      </p>
    </div>
  )
}

function KeyStart({ onStart }: { onStart: () => void }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.key === 'Enter' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(t.tagName)) onStart()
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
  return parts.join(' · ')
}
