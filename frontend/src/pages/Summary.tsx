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

/** Where Edit goes for a card: the character or word editor, a place's page; guests and objects are edited
 *  in their lists, which open with the row highlighted. */
export function editHref(c: IncorrectCard): string {
  if (c.character_id) return `#/characters/${c.character_id}`
  if (c.word_id) return `#/words/${c.word_id}`
  if (c.place_id) return `#/places/${c.place_id}`
  if (c.guest_id) return `#/library/guests?highlight=${c.guest_id}`
  return `#/library/objects?highlight=${c.object_id}`
}

function RatingBreakdown({ counts, total }: { counts: Record<string, number>; total: number }) {
  const L = useLabels()
  return (
    <div className="rating-breakdown">
      {([1, 2, 3, 4] as Rating[]).map((r) => {
        const n = counts[String(r)] ?? 0
        return (
          <div key={r} className={`rb rate-${r}`}>
            <div className="rb-count">{formatNumber(n)}</div>
            <div className="rb-label">{L.rating(r)}</div>
            <div className="rb-bar"><span style={{ width: `${(n / Math.max(1, total)) * 100}%` }} /></div>
          </div>
        )
      })}
    </div>
  )
}

/** The two phases side by side in one small table, under the tiles of the whole session: the same numbers as
 *  the tiles, split by phase, without repeating the tiles themselves. */
function PhaseTable({ phases }: { phases: PhaseSummary[] }) {
  const L = useLabels()
  return (
    <section className="card-block phase-table-block" aria-label="By phase">
      <h2>By phase</h2>
      <table className="data-table phase-table">
        <thead>
          <tr>
            <th scope="col">Phase</th>
            {([1, 2, 3, 4] as Rating[]).map((r) => (
              <th key={r} scope="col" className="num"><span className={`rate-dot rate-${r}`} aria-hidden="true" />{L.rating(r)}</th>
            ))}
            <th scope="col" className="num">Cards</th>
            <th scope="col" className="num">Recalled</th>
            <th scope="col" className="num">Time</th>
            <th scope="col" className="num">Points</th>
          </tr>
        </thead>
        <tbody>
          {phases.map((p) => {
            const recalled = p.reviewed - (p.counts['1'] ?? 0)
            return (
              <tr key={p.phase}>
                <th scope="row">{PHASE_LABEL[p.phase]}</th>
                {([1, 2, 3, 4] as Rating[]).map((r) => <td key={r} className="num">{formatNumber(p.counts[String(r)] ?? 0)}</td>)}
                <td className="num">{formatNumber(p.unique_cards)}</td>
                <td className="num">{formatPercent(recalled / Math.max(1, p.reviewed))}</td>
                <td className="num">{formatDuration(p.seconds)}</td>
                <td className="num">{formatNumber(p.points)}</td>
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
        <p className="muted band-sub">{formatDateTime(s.started_at)} · {describeFilter(s.filter, L)}</p>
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
      <div className="summary-tiles">
        <div className="tile"><div className="tile-value">{formatNumber(s.reviewed)}</div><div className="tile-label">reviews</div></div>
        <div className="tile"><div className="tile-value">{formatNumber(s.points)}</div><div className="tile-label">points</div></div>
        <div className="tile"><div className="tile-value">{formatNumber(s.unique_cards)}</div><div className="tile-label">different cards</div></div>
        <div className="tile"><div className="tile-value">{formatPercent(correct / total)}</div><div className="tile-label">recalled</div></div>
        <div className="tile"><div className="tile-value">{formatDuration(s.seconds)}</div><div className="tile-label">time spent</div></div>
        <div className="tile">
          <div className="tile-value">{s.avg_think_seconds != null ? `${formatNumber(s.avg_think_seconds, 1)} s` : '–'}</div>
          <div className="tile-label">average thinking time</div>
        </div>
      </div>
      <RatingBreakdown counts={s.counts} total={s.reviewed} />
      {phases.length > 1 && <PhaseTable phases={phases} />}
      <section className="card-block incorrect-block">
        <h2>Rated {L.rating(1)} this session</h2>
        {s.incorrect_cards.length === 0 ? (
          <p className="muted">No cards rated {L.rating(1)}. Nice.</p>
        ) : (
          <>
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
          </>
        )}
      </section>
      <div className="button-row">
        <button className="btn primary big" onClick={() => navigate('/')}>Back to dashboard <kbd>Enter</kbd></button>
      </div>
      {history !== null && <HistoryModal cardId={history} onClose={() => setHistory(null)} />}
    </div>
  )
}
