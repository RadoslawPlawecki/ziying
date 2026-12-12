import { useEffect, useState } from 'react'
import { api, KINDS, type Dashboard, type ForecastDay, type HeatDay, type Kind, type Rating, type SessionScope } from '../api'
import { navigate } from '../App'
import EmptyState from '../components/EmptyState'
import PatternSurface from '../components/PatternSurface'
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

/** Today's goal is every due card: the ring fills as reviews are done, the centre counts the cards left. */
export function GoalRing({ done, left }: { done: number; left: number }) {
  const r = 52
  const c = 2 * Math.PI * r
  const frac = left === 0 ? (done > 0 ? 1 : 0) : done / (done + left)
  return (
    <div className="goal-ring" role="img" aria-label={left ? `Today: ${plural(left, 'card')} left, ${plural(done, 'review')} done` : 'Today: nothing left to review'}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="ring-track" cx="60" cy="60" r={r} />
        <circle className="ring-fill" cx="60" cy="60" r={r} strokeDasharray={`${c * frac} ${c}`} transform="rotate(-90 60 60)" />
      </svg>
      <div className="ring-text">
        <div className="ring-value">{formatNumber(left)}</div>
        <div className="tiny muted">left</div>
      </div>
    </div>
  )
}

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

export function Heatmap({ days, activity, longestStreak }: { days: HeatDay[]; activity?: Dashboard['activity']; longestStreak?: number }) {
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
    <div className="activity-grid">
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
    <ActivityStats days={days} activity={activity} longestStreak={longestStreak} />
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
const FORECAST_RANGES: [number, string][] = [[7, '7 days'], [14, '14 days'], [30, '30 days'], [84, '12 weeks']]

/** Review cards due per day, for a range the user picks (remembered); 12 weeks are shown per week. */
function Forecast({ initial }: { initial: ForecastDay[] }) {
  const [range, setRange] = useState(() => {
    try { const v = Number(window.localStorage?.getItem(FORECAST_KEY)); return FORECAST_RANGES.some(([n]) => n === v) ? v : 14 } catch { return 14 }
  })
  const [days, setDays] = useState<ForecastDay[]>(initial)
  useEffect(() => {
    try { window.localStorage?.setItem(FORECAST_KEY, String(range)) } catch { /* private mode */ }
    if (range === initial.length) { setDays(initial); return }
    let live = true
    api.get<ForecastDay[]>(`/api/forecast?days=${range}`).then((d) => { if (live) setDays(d) }).catch(() => {})
    return () => { live = false }
  }, [range, initial])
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
  const total = bars.reduce((s, b) => s + b.count, 0)
  return (
    <>
      <div className="block-head">
        <h2>Reviews due</h2>
        <label className="inline-select">
          <span className="muted">next</span>
          <select value={range} onChange={(e) => setRange(Number(e.target.value))} aria-label="Range of the forecast">
            {FORECAST_RANGES.map(([n, l]) => <option key={n} value={n}>{l}</option>)}
          </select>
        </label>
      </div>
      <p className="tiny muted">{plural(total, 'review')} in the next {FORECAST_RANGES.find(([n]) => n === range)?.[1]}{weekly ? ', one bar per week' : ''}. {weekly ? 'This week' : 'Today'} includes overdue cards.</p>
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
    </>
  )
}

export default function DashboardPage() {
  const L = useLabels()
  const [d, setD] = useState<Dashboard | null>(null)
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [err, setErr] = useState('')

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

  return (
    <div className="page">
      <PatternSurface as="header" fade="down" className="page-band">
        <h1>Dashboard</h1>
        <p className="muted band-sub">{formatWeekday(new Date())}, {formatDate(new Date())}</p>
      </PatternSurface>
      {empty && (
        <EmptyState title="No cards yet">
          Add characters in <a href="#/characters">Characters</a> or import a JSON or CSV file in{' '}
          <a href="#/import">Import and backup</a>.
        </EmptyState>
      )}
      {d.needs_attention > 0 && (
        <div className="callout">
          <b>{plural(d.needs_attention, 'item')} from an earlier version need attention.</b> Their cards are paused until they are
          complete. <a href="#/attention">Complete them</a>.
        </div>
      )}

      <section className="hero">
        <div className="hero-main">
          <div className="big-number">{formatNumber(d.due_now)}</div>
          <div className="muted">cards due now</div>
          <div className="hero-sub">
            {d.overdue > 0 && <span className="pill warn">{formatNumber(d.overdue)} overdue</span>}
            <span className="pill">{formatNumber(d.new_today)} new to learn today</span>
            {d.new_words_today > 0 && <span className="pill">{plural(d.new_words_today, `new ${L.lc('word')}`, `new ${L.lc('words')}`)}</span>}
            {d.learning > 0 && <span className="pill">{formatNumber(d.learning)} in learning</span>}
          </div>
          <button className="btn primary big" disabled={d.due_now === 0 && d.new_today === 0 && d.new_words_today === 0} onClick={() => startReview({ mode: 'due' })}>
            Review all due <kbd>Enter</kbd>
          </button>
        </div>
        <div className="progress-panel">
          <div className="goal">
            <GoalRing done={d.goal.done} left={d.goal.left} />
            <div>
              <div className="stat-title">Today</div>
              <div>{d.goal.left ? `${plural(d.goal.done, 'review')} done · ${plural(d.goal.left, 'card')} left` : d.goal.done ? `All due cards done · ${plural(d.goal.done, 'review')}` : 'Nothing due today'}</div>
              <div className="muted">{plural(d.new_introduced_today, 'new card')} learned today</div>
              <div className="muted">{plural(d.points_today, 'point')} today · {formatNumber(d.points_total)} in total</div>
            </div>
          </div>
          <div className="stat-grid">
            <div className="tile">
              <div className="tile-value">{plural(d.streak.current, 'day')}</div>
              <div className="tile-label">Current streak · longest {plural(d.streak.longest, 'day')}</div>
            </div>
            <div className="tile">
              <div className="tile-value">{formatNumber(d.mastered.total)}</div>
              <div className="tile-label">Characters mastered · {formatNumber(d.mastered.this_week)} this week</div>
            </div>
            <div className="tile">
              <div className="tile-value">{formatNumber(d.words_learned)}</div>
              <div className="tile-label">{L.t('words')} learned{d.locked_words ? ` · ${formatNumber(d.locked_words)} locked` : ''}</div>
            </div>
          </div>
        </div>
      </section>

      <section className="card-block">
        <h2>Activity</h2>
        <Heatmap days={d.heatmap} activity={d.activity} longestStreak={d.streak.longest} />
      </section>

      <section className="card-block">
        <h2>Start a session</h2>
        <div className="session-buttons">
          {sessionTypes.map(([kinds, ks, label]) => (
            <button key={kinds} className="btn" onClick={() => startReview({ mode: 'due', kinds })}>
              {label}
              <span className="count">{formatNumber(kindCount(ks, 'due'))} due · {formatNumber(kindCount(ks, 'new'))} new</span>
            </button>
          ))}
          <button className="btn" onClick={() => startReview({ mode: 'overdue' })} disabled={d.overdue === 0}>
            Overdue only <span className="count">{formatNumber(d.overdue)}</span>
          </button>
          <button className="btn" onClick={() => startReview({ mode: 'new' })} disabled={d.new_today + d.new_words_today === 0}>
            New cards only <span className="count">{formatNumber(d.new_today + d.new_words_today)}</span>
          </button>
        </div>
        <h3>Review by level</h3>
        <ScopePicker levels={d.levels} />
        <p className="tiny muted">The <a href="#/levels">Levels</a> page has the same choices for each level.</p>
      </section>

      <div className="two-col">
        <section className="card-block">
          <h2>Mastered by level</h2>
          <p className="tiny muted">A character is mastered when all its cards are in review with an interval of at least the number of days set in Settings.</p>
          {d.mastered.per_level.length === 0 ? <p className="muted">Nothing yet.</p> : (
            <ul className="plain-list">
              {d.mastered.per_level.map((m) => (
                <li key={m.level} className="mastery-row">
                  <span>Level {m.level} · {formatNumber(m.mastered)} / {formatNumber(m.characters)} mastered</span>
                  <span className="mini-bar" aria-hidden="true"><span style={{ width: `${(m.mastered / Math.max(1, m.characters)) * 100}%` }} /></span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card-block">
          <h2>Milestones</h2>
          {d.milestones.length === 0 ? <p className="muted">None reached yet.</p> : (
            <ul className="plain-list">
              {d.milestones.map((m) => (
                <li key={m.key} className="milestone-row">
                  <span className={m.dismissed ? 'muted' : ''}><b>{m.title}</b> · {formatDate(m.reached_at)}</span>
                  {!m.dismissed && <button className="btn small ghost" onClick={() => dismiss(m.key)}>Dismiss</button>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="two-col">
        <section className="card-block forecast-block">
          <Forecast initial={d.forecast} />
        </section>
        <section className="card-block">
          <h2>Recent sessions</h2>
          {sessions.length === 0 && <p className="muted">No sessions yet.</p>}
          <ul className="plain-list">
            {sessions.slice(0, 8).map((s) => (
              <li key={s.id}>
                <a href={`#/summary/${s.id}`}>{formatDateTime(s.started_at)}</a>{' '}
                <span className="muted">· {plural(s.reviewed, 'review')} · {describeFilter(s.filter_json, L)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <KeyStart onStart={() => (d.due_now || d.new_today || d.new_words_today) && startReview({ mode: 'due' })} />
      <p className="tiny muted">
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
