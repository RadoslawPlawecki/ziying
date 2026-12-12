import { useEffect, useState } from 'react'
import { api, type Kind, type Rating } from '../api'
import { formatDateTime, formatNumber } from '../format'
import { useLabels } from '../settings'

interface Hist {
  label: string
  card: { kind: Kind; state: string; reps: number; lapses: number; ease: number | null; interval_days: number | null; due_at: string | null; suspended: number }
  history: {
    id: number; reviewed_at: string; rating: Rating; typed_answer: string | null; think_ms: number | null; quiz_mistakes: number | null
    state_before: string; interval_before: number | null; state_after: string; interval_after: number | null; ease_after: number | null
  }[]
}

export default function HistoryModal({ cardId, onClose }: { cardId: number; onClose: () => void }) {
  const L = useLabels()
  const [h, setH] = useState<Hist | null>(null)
  useEffect(() => {
    api.get<Hist>(`/api/cards/${cardId}/history`).then(setH)
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [cardId, onClose])
  const days = (d: number | null) => (d ? ` ${formatNumber(d, 1)} d` : '')
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Card history" onClick={(e) => e.stopPropagation()}>
        {!h ? (
          <p className="muted">Loading…</p>
        ) : (
          <>
            <h2>History · {h.label} <span className="muted tiny">({L.kind(h.card.kind)})</span></h2>
            <p className="muted tiny">
              {h.card.state}
              {h.card.suspended ? ' · suspended' : ''} · {h.card.reps} reviews · {h.card.lapses} lapses
              {h.card.ease ? ` · ease ${formatNumber(h.card.ease, 2)}` : ''}
              {h.card.interval_days ? ` · interval${days(h.card.interval_days)}` : ''}
              {h.card.due_at ? ` · due ${formatDateTime(h.card.due_at)}` : ''}
            </p>
            {h.history.length === 0 ? (
              <p className="muted">Never reviewed.</p>
            ) : (
              <table className="data-table">
                <thead>
                  <tr><th>When</th><th>Rating</th><th>Typed</th><th>Quiz</th><th>Think</th><th>Before</th><th>After</th></tr>
                </thead>
                <tbody>
                  {h.history.map((r) => (
                    <tr key={r.id}>
                      <td>{formatDateTime(r.reviewed_at)}</td>
                      <td>{L.rating(r.rating)}</td>
                      <td>{r.typed_answer ?? ''}</td>
                      <td>{r.quiz_mistakes != null ? `${r.quiz_mistakes} corrected` : ''}</td>
                      <td>{r.think_ms != null ? `${formatNumber(r.think_ms / 1000, 1)} s` : ''}</td>
                      <td className="muted">{r.state_before}{days(r.interval_before)}</td>
                      <td>{r.state_after}{days(r.interval_after)}{r.ease_after ? ` · ${formatNumber(r.ease_after, 2)}` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="row-end"><button className="btn" onClick={onClose}>Close</button></div>
          </>
        )}
      </div>
    </div>
  )
}
