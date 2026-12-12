import { useEffect, useState } from 'react'
import { api, type Milestone, type Rating, type Summary } from '../api'
import { navigate } from '../App'
import Icon from '../components/Icon'
import PatternSurface from '../components/PatternSurface'
import { formatDateTime, formatDuration, formatNumber, formatPercent } from '../format'
import { useLabels } from '../settings'
import { describeFilter } from './Dashboard'
import { MILESTONE_KEY } from './Review'

export default function SummaryPage({ id }: { id: number }) {
  const L = useLabels()
  const [s, setS] = useState<Summary | null>(null)
  const [err, setErr] = useState('')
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
      if (e.key === 'Escape' && milestones.length) { setMilestones([]); return }
      if (e.key === 'Enter' || e.key === 'Escape') navigate('/')
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [milestones.length])

  if (err) return <div className="page"><p className="error">{err}</p></div>
  if (!s) return <div className="page"><p className="muted">Loading…</p></div>
  const total = Math.max(1, s.reviewed)
  const correct = s.reviewed - (s.counts['1'] ?? 0)
  const editLink = (c: Summary['incorrect_cards'][number]) =>
    c.character_id ? `#/characters/${c.character_id}` : c.guest_id ? '#/guests' : c.place_id ? `#/places/${c.place_id}` : '#/objects'

  return (
    <div className="page narrow">
      <PatternSurface as="header" className="page-band">
        <h1>Session summary</h1>
        <p className="muted band-sub">{formatDateTime(s.started_at)} · {describeFilter(s.filter, L)}</p>
      </PatternSurface>
      {milestones.length > 0 && (
        <div className="milestone-toast" role="status">
          <div>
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
      <div className="rating-breakdown">
        {([1, 2, 3, 4] as Rating[]).map((r) => {
          const n = s.counts[String(r)] ?? 0
          return (
            <div key={r} className={`rb rate-${r}`}>
              <div className="rb-count">{formatNumber(n)}</div>
              <div className="rb-label">{L.rating(r)}</div>
              <div className="rb-bar"><span style={{ width: `${(n / total) * 100}%` }} /></div>
            </div>
          )
        })}
      </div>
      {s.incorrect_cards.length > 0 && (
        <section className="card-block">
          <h2>Rated {L.rating(1)} this session</h2>
          <p className="muted tiny">Worth a look at the {L.lc('scene')} or the mnemonic.</p>
          <ul className="plain-list">
            {s.incorrect_cards.map((c) => (
              <li key={c.card_id}>
                {L.kind(c.kind)}: {c.label} <a href={editLink(c)}>Edit</a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="button-row">
        <button className="btn primary big" onClick={() => navigate('/')}>Back to dashboard <kbd>Enter</kbd></button>
      </div>
    </div>
  )
}
