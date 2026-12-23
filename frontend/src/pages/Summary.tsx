import { useEffect, useState } from 'react'
import { api, isHanzi, type IncorrectCard, type Milestone, type PhaseSummary, type Rating, type Summary } from '../api'
import { navigate } from '../App'
import HistoryModal from '../components/History'
import Icon from '../components/Icon'
import PatternSurface from '../components/PatternSurface'
import { formatDateTime, formatDuration, formatNumber, formatPercent, plural } from '../format'
import { useLabels } from '../settings'
import { describeFilter } from './Dashboard'
import { MILESTONE_KEY, PHASE_LABEL } from './Review'
import { Presence } from '../components/Presence'

/** Where Edit goes for a card: the character or word editor, a place's page; guests and objects are edited
 *  in their lists, which open with the row highlighted. */
export function editHref(c: IncorrectCard): string {
  if (c.character_id) return `#/characters/${c.character_id}`
  if (c.word_id) return `#/words/${c.word_id}`
  if (c.place_id) return `#/places/${c.place_id}`
  if (c.guest_id) return `#/library/guests?highlight=${c.guest_id}`
  return `#/library/objects?highlight=${c.object_id}`
}

/** The ratings as one stacked bar in the rating colours, a segment per rating in proportion to its count (an
 *  empty rating has none), with a legend of the counts under it. */
function RatingBreakdown({ counts, total }: { counts: Record<string, number>; total: number }) {
  const L = useLabels()
  const ratings = [1, 2, 3, 4] as Rating[]
  const n = (r: Rating) => counts[String(r)] ?? 0
  return (
    <section className="card-block rating-breakdown" aria-label="Ratings">
      <div className="rating-stack" role="img" aria-label={ratings.map((r) => `${L.rating(r)} ${formatNumber(n(r))}`).join(', ')}>
        {ratings.filter((r) => n(r) > 0).map((r) => <span key={r} className={`rate-${r}`} style={{ width: `${(n(r) / Math.max(1, total)) * 100}%` }} />)}
      </div>
      <ul className="plain-list rating-legend" aria-hidden="true">
        {ratings.map((r) => (
          <li key={r}><span className={`rate-dot rate-${r}`} />{L.rating(r)} <b>{formatNumber(n(r))}</b></li>
        ))}
      </ul>
    </section>
  )
}

/** The two phases side by side in one small table, under the tiles of the whole session: the same numbers as
 *  the tiles, split by phase, without repeating the tiles themselves. */
function PhaseTable({ phases }: { phases: PhaseSummary[] }) {
  const L = useLabels()
  return (
    <section className="card-block phase-table-block" aria-label="By phase">
      <h2>By phase</h2>
      <table className="data-table phase-table stack">
        <thead>
          <tr>
            <th scope="col">Phase</th>
            {([1, 2, 3, 4] as Rating[]).map((r) => (
              <th key={r} scope="col" className="num"><span className={`rate-dot rate-${r}`} aria-hidden="true" />{L.rating(r)}</th>
            ))}
            <th scope="col" className="num">Cards</th>
            <th scope="col" className="num">Recalled</th>
            <th scope="col" className="num">Time</th>
          </tr>
        </thead>
        <tbody>
          {phases.map((p) => {
            const recalled = p.reviewed - (p.counts['1'] ?? 0)
            return (
              <tr key={p.phase}>
                <th scope="row">{PHASE_LABEL[p.phase]}</th>
                {([1, 2, 3, 4] as Rating[]).map((r) => <td key={r} className="num" data-label={L.rating(r)}>{formatNumber(p.counts[String(r)] ?? 0)}</td>)}
                <td className="num" data-label="Cards">{formatNumber(p.unique_cards)}</td>
                <td className="num" data-label="Recalled">{formatPercent(recalled / Math.max(1, p.reviewed))}</td>
                <td className="num" data-label="Time">{formatDuration(p.seconds)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

export default function SummaryPage({ id }: { id: number }) {
  const L = useLabels()
  const [s, setS] = useState<Summary | null>(null)
  const [err, setErr] = useState('')
  const [history, setHistory] = useState<number | null>(null)
  const [milestones, setMilestones] = useState<Milestone[]>(() => {
    const raw = sessionStorage.getItem(MILESTONE_KEY)
    sessionStorage.removeItem(MILESTONE_KEY)
    return raw ? JSON.parse(raw) : []
  })
  useEffect(() => {
    api.get<Summary>(`/api/sessions/${id}/summary`).then(setS).catch((e) => setErr(e.message))
  }, [id])
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (history !== null) return // the history dialog handles its own keys
      if (e.key === 'Escape' && milestones.length) { setMilestones([]); return }
      if (e.key === 'Enter' || e.key === 'Escape') navigate('/')
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [milestones.length, history])

  if (err) return <div className="page"><p className="error">{err}</p></div>
  if (!s) return <div className="page"><p className="muted">Loading…</p></div>
  const total = Math.max(1, s.reviewed)
  const correct = s.reviewed - (s.counts['1'] ?? 0)
  const phases = s.phases ?? []

  return (
    <div className="page narrow">
      <PatternSurface as="header" className="page-band">
        <h1>Session summary</h1>
        <p className="muted band-sub parts"><span>{formatDateTime(s.started_at)}</span><span>{describeFilter(s.filter, L)}</span></p>
      </PatternSurface>
      {milestones.length > 0 && (
        <div className="milestone-toast" role="status">
          <span className="milestone-icon" aria-hidden="true"><Icon name="star" /></span>
          <div className="milestone-text">
            {milestones.map((m) => <div key={m.key}><b>Milestone reached:</b> {m.title}</div>)}
          </div>
          <button className="btn ghost icon-btn" onClick={() => setMilestones([])} aria-label="Dismiss"><Icon name="close" /></button>
        </div>
      )}
      <dl className="card-block summary-stats">
        {([
          [formatNumber(s.reviewed), 'reviews'],
          [formatNumber(s.unique_cards), 'different cards'],
          [formatPercent(correct / total), 'recalled'],
          [formatDuration(s.seconds), 'time spent'],
          [s.avg_think_seconds != null ? `${formatNumber(s.avg_think_seconds, 1)} s` : '–', 'average thinking time'],
        ] as const).map(([value, label]) => (
          <div key={label} className="summary-stat"><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <RatingBreakdown counts={s.counts} total={s.reviewed} />
      {phases.length > 1 && <PhaseTable phases={phases} />}
      {s.incorrect_cards.length > 0 && (
        <section className="card-block incorrect-block">
          <h2>Rated {L.rating(1)} this session</h2>
          <p className="muted tiny">Worth a look at the {L.lc('scene')} or the mnemonic. Most often missed first.</p>
          <ul className="incorrect-grid">
            {s.incorrect_cards.map((c) => (
              <li key={c.card_id} className="incorrect-tile">
                <div className="it-top">
                  <span className={isHanzi(c.display) ? 'it-key hanzi' : 'it-key'} lang={isHanzi(c.display) ? 'zh-CN' : undefined}>{c.display}</span>
                  <span className="it-count" title={`Rated ${L.rating(1)} ${plural(c.incorrect_count, 'time')} this session`}>×{c.incorrect_count}</span>
                </div>
                <div className="it-name" title={c.name ?? undefined}>{c.name ?? <span className="muted">no name yet</span>}</div>
                <div className="it-kind muted tiny">{L.kind(c.kind)}</div>
                <div className="it-actions">
                  <a className="btn small" href={editHref(c)}>Edit</a>
                  <button type="button" className="btn small ghost" onClick={() => setHistory(c.card_id)}>History</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="button-row">
        <button className="btn primary big" onClick={() => navigate('/')}>Back to dashboard <kbd>Enter</kbd></button>
      </div>
      <Presence>{history !== null && <HistoryModal cardId={history} onClose={() => setHistory(null)} />}</Presence>
    </div>
  )
}
