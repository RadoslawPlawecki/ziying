import { useEffect, useState } from 'react'
import { api, type Kind, type Rating } from '../api'
import { formatDateTime, formatDays, formatNumber } from '../format'
import { useLabels } from '../settings'
import { Modal } from './Pickers'

interface Hist {
  label: string
  card: { kind: Kind; state: string; reps: number; lapses: number; ease: number | null; interval_days: number | null; due_at: string | null; suspended: number }
  history: {
    id: number; reviewed_at: string; rating: Rating; replaced?: number; typed_answer: string | null; think_ms: number | null; quiz_mistakes: number | null
    state_before: string; interval_before: number | null; state_after: string; interval_after: number | null; ease_after: number | null
  }[]
}

export default function HistoryModal({ cardId, onClose }: { cardId: number; onClose: () => void }) {
  const L = useLabels()
  const [h, setH] = useState<Hist | null>(null)
  useEffect(() => { api.get<Hist>(`/api/cards/${cardId}/history`).then(setH) }, [cardId])
  const days = (d: number | null) => (d ? ` ${formatDays(d)}` : '')
  return (
    <Modal title="Card history" onClose={onClose}
      heading={h ? <span className="parts">History of {h.label}<span className="muted tiny">{L.kind(h.card.kind)}</span></span> : 'Card history'}
      footer={<><span className="spacer" /><button type="button" className="btn primary" onClick={onClose}>Close</button></>}>
      {!h ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <p className="muted tiny parts">
            <span>{h.card.state}{h.card.suspended ? ', suspended' : ''}</span>
            <span>{h.card.reps} reviews</span>
            <span>{h.card.lapses} lapses</span>
            {h.card.ease ? <span>Ease {formatNumber(h.card.ease, 2)}</span> : null}
            {h.card.interval_days ? <span>Interval{days(h.card.interval_days)}</span> : null}
            {h.card.due_at ? <span>Due {formatDateTime(h.card.due_at)}</span> : null}
          </p>
          {h.history.length === 0 ? (
            <p className="muted">Never reviewed.</p>
          ) : (
            <table className="data-table stack">
              <thead>
                <tr><th>When</th><th>Rating</th><th>Typed</th><th>Quiz</th><th>Think</th><th>Before</th><th>After</th></tr>
              </thead>
              <tbody>
                {h.history.map((r) => (
                  <tr key={r.id} className={r.replaced ? 'is-replaced' : undefined}>
                    <td>{formatDateTime(r.reviewed_at)}</td>
                    <td data-label="Rating">{L.rating(r.rating)}{r.replaced ? ', replaced' : ''}</td>
                    <td data-label="Typed">{r.typed_answer ?? ''}</td>
                    <td data-label="Quiz">{r.quiz_mistakes != null ? `${r.quiz_mistakes} corrected` : ''}</td>
                    <td data-label="Think">{r.think_ms != null ? `${formatNumber(r.think_ms / 1000, 1)} s` : ''}</td>
                    <td data-label="Before" className="muted">{r.state_before}{days(r.interval_before)}</td>
                    <td data-label="After">{r.state_after}{days(r.interval_after)}{r.ease_after ? `, ease ${formatNumber(r.ease_after, 2)}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Modal>
  )
}
