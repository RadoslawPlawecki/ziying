import ErrorPage from '../components/ErrorPage'
import { useCallback, useEffect, useRef, useState } from 'react'
import { hasGlyph } from '../hanzi'
import { api, type IncorrectCard, type Milestone, type PhaseSummary, type Rating, type Summary, type SummaryAnswer, type SummaryCard } from '../api'
import { navigate } from '../App'
import HistoryModal from '../components/History'
import Icon from '../components/Icon'
import PatternSurface from '../components/PatternSurface'
import Select from '../components/Select'
import { dismissToast, showToast, UNDO_MS } from '../components/Toast'
import { formatDateTime, formatDuration, formatInterval, formatNumber, formatPercent, plural } from '../format'
import { justEnded } from '../justEnded'
import { useLabels } from '../settings'
import { failed, ratingChanged } from '../toastText'
import { describeFilter } from './Dashboard'
import { MILESTONE_KEY, PHASE_LABEL } from './Review'
import { Presence } from '../components/Presence'
import { Tipped, whenCut } from '../components/TipButton'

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
        {ratings
          .filter((r) => n(r) > 0)
          .map((r) => (
            <span key={r} className={`rate-${r}`} style={{ width: `${(n(r) / Math.max(1, total)) * 100}%` }} />
          ))}
      </div>
      <ul className="plain-list rating-legend" aria-hidden="true">
        {ratings.map((r) => (
          <li key={r}>
            <span className={`rate-dot rate-${r}`} />
            {L.rating(r)} <b>{formatNumber(n(r))}</b>
          </li>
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
              <th key={r} scope="col" className="num">
                <span className={`rate-dot rate-${r}`} aria-hidden="true" />
                {L.rating(r)}
              </th>
            ))}
            <th scope="col" className="num">
              Cards
            </th>
            <th scope="col" className="num">
              Recalled
            </th>
            <th scope="col" className="num">
              Time
            </th>
          </tr>
        </thead>
        <tbody>
          {phases.map((p) => {
            const recalled = p.reviewed - (p.counts['1'] ?? 0)
            return (
              <tr key={p.phase}>
                <th scope="row">{PHASE_LABEL[p.phase]}</th>
                {([1, 2, 3, 4] as Rating[]).map((r) => (
                  <td key={r} className="num" data-label={L.rating(r)}>
                    {formatNumber(p.counts[String(r)] ?? 0)}
                  </td>
                ))}
                <td className="num" data-label="Cards">
                  {formatNumber(p.unique_cards)}
                </td>
                <td className="num" data-label="Recalled">
                  {formatPercent(recalled / Math.max(1, p.reviewed))}
                </td>
                <td className="num" data-label="Time">
                  {formatDuration(p.seconds)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

/** Every answer of the session, card by card. Right after the session each rating can be changed (`onChange`), which
 *  also replaces the card's later answers in the session (reviews.change_rating()), so those rows go; else they are text. */
function RatingsTable({ cards, busy, onChange }: { cards: SummaryCard[]; busy: boolean; onChange?: (c: SummaryCard, a: SummaryAnswer, r: Rating) => void }) {
  const L = useLabels()
  return (
    <section className="card-block ratings-block" aria-label="Ratings by card">
      <h2>Ratings by card</h2>
      {onChange && (
        <p className="muted tiny">
          Ratings can be changed until you leave this page. Each change also replaces the later answers to that card in this session.
        </p>
      )}
      <table className="data-table ratings-table stack">
        <thead>
          <tr>
            <th scope="col">Card</th>
            <th scope="col">Type</th>
            <th scope="col">Rating</th>
            <th scope="col" className="num">
              Interval
            </th>
          </tr>
        </thead>
        <tbody>
          {cards.flatMap((c) =>
            c.answers.map((a, i) => (
              <tr key={a.id}>
                <th scope="row">
                  <span className={hasGlyph(c.display) ? 'hanzi' : undefined} lang={hasGlyph(c.display) ? 'zh-CN' : undefined}>
                    {c.display}
                  </span>
                  {c.name && <span className="muted rt-name">{c.name}</span>}
                </th>
                <td data-label="Type">{L.kind(c.kind)}</td>
                <td data-label="Rating">
                  {!onChange ? (
                    <span className="rt-rating">
                      <span className={`rate-dot rate-${a.rating}`} aria-hidden="true" />
                      {L.rating(a.rating)}
                    </span>
                  ) : (
                    <Select
                      value={String(a.rating)}
                      label={`Rating of ${c.label}, ${L.kind(c.kind)}${c.answers.length > 1 ? `, answer ${i + 1}` : ''}`}
                      options={([1, 2, 3, 4] as Rating[]).filter((r) => r < 4 || a.too_easy).map((r) => [String(r), L.rating(r)])}
                      onChange={(v) => {
                        if (!busy) onChange(c, a, Number(v) as Rating)
                      }}
                    />
                  )}
                </td>
                <td className="num" data-label="Interval">
                  {formatInterval(a)}
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </section>
  )
}

const CHANGE_TOAST = 'rating-change'

export default function SummaryPage({ id }: { id: number }) {
  const L = useLabels()
  const [s, setS] = useState<Summary | null>(null)
  const [failure, setFailure] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [editable] = useState(() => justEnded.id === id)
  useEffect(
    () => () => {
      justEnded.id = null
    },
    [],
  )
  const [history, setHistory] = useState<number | null>(null)
  const [milestones, setMilestones] = useState<Milestone[]>(() => {
    const raw = sessionStorage.getItem(MILESTONE_KEY)
    sessionStorage.removeItem(MILESTONE_KEY)
    return raw ? JSON.parse(raw) : []
  })
  const load = useCallback(() => {
    api
      .get<Summary>(`/api/sessions/${id}/summary`)
      .then((x) => {
        setS(x)
        setFailure(null)
      })
      .catch(setFailure)
  }, [id])
  useEffect(load, [load])
  useEffect(() => () => dismissToast(CHANGE_TOAST), [id])
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  const write = async (what: string, run: () => Promise<Summary>) => {
    setBusy(true)
    try {
      const next = await run()
      if (live.current) setS(next)
      return next
    } catch (e) {
      showToast({ kind: 'error', text: failed.rating(what, (e as Error).message) })
      return null
    } finally {
      if (live.current) setBusy(false)
    }
  }
  const undoChange = (what: string) => {
    write(what, async () => {
      await api.post(`/api/sessions/${id}/undo`)
      return api.get<Summary>(`/api/sessions/${id}/summary`)
    })
  }
  const changeRating = async (c: SummaryCard, a: SummaryAnswer, rating: Rating) => {
    dismissToast(CHANGE_TOAST)
    const what = c.title
    const next = await write(what, () => api.post<Summary>(`/api/sessions/${id}/answers/${a.id}/rating`, { rating }))
    const now = next?.cards.find((x) => x.card_id === c.card_id)?.answers.at(-1)
    if (now && live.current)
      showToast({
        id: CHANGE_TOAST,
        text: ratingChanged(what, L.rating(rating), now),
        ms: UNDO_MS,
        undo: true,
        action: { label: 'Undo', run: () => undoChange(what) },
      })
  }

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (history !== null) return // the history dialog handles its own keys
      if (e.key === 'Enter' && (e.target as HTMLElement).closest?.('a, button')) return // Enter presses what has the focus
      if (e.key === 'Escape' && milestones.length) {
        setMilestones([])
        return
      }
      if (e.key === 'Enter' || e.key === 'Escape') navigate('/')
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [milestones.length, history])

  if (failure && !s) return <ErrorPage error={failure} retry={load} gone={{ what: 'session', list: 'Dashboard', href: '/' }} />
  if (!s)
    return (
      <div className="page">
        <p className="muted">Loading…</p>
      </div>
    )
  const total = Math.max(1, s.reviewed)
  const correct = s.reviewed - (s.counts['1'] ?? 0)
  const phases = s.phases ?? []

  return (
    <div className="page narrow">
      <PatternSurface as="header" className="page-band">
        <h1>Session summary</h1>
        <p className="muted band-sub parts">
          <span>{formatDateTime(s.started_at)}</span>
          <span>{describeFilter(s.filter, L)}</span>
        </p>
      </PatternSurface>
      {milestones.length > 0 && (
        <div className="milestone-toast" role="status">
          <span className="milestone-icon" aria-hidden="true">
            <Icon name="star" />
          </span>
          <div className="milestone-text">
            {milestones.map((m) => (
              <div key={m.key}>
                <b>Milestone reached:</b> {m.title}
              </div>
            ))}
          </div>
          <button className="btn ghost icon-btn" onClick={() => setMilestones([])} aria-label="Dismiss">
            <Icon name="close" />
          </button>
        </div>
      )}
      <dl className="card-block summary-stats">
        {(
          [
            [formatNumber(s.reviewed), 'reviews'],
            [formatNumber(s.unique_cards), 'different cards'],
            [formatPercent(correct / total), 'recalled'],
            [formatDuration(s.seconds), 'time spent'],
            [s.avg_think_seconds != null ? `${formatNumber(s.avg_think_seconds, 1)} s` : '–', 'average thinking time'],
          ] as const
        ).map(([value, label]) => (
          <div key={label} className="summary-stat">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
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
                  <span className={hasGlyph(c.display) ? 'it-key hanzi' : 'it-key'} lang={hasGlyph(c.display) ? 'zh-CN' : undefined}>
                    {c.display}
                  </span>
                  <Tipped className="it-count" tip={`Rated ${L.rating(1)} ${plural(c.incorrect_count, 'time')} this session`} describe>
                    ×{c.incorrect_count}
                  </Tipped>
                </div>
                <Tipped as="div" className="it-name" tip={whenCut()}>
                  {c.name ?? <span className="muted">no name yet</span>}
                </Tipped>
                <div className="it-kind muted tiny">{L.kind(c.kind)}</div>
                <div className="it-actions">
                  <a className="btn small" href={editHref(c)}>
                    Edit
                  </a>
                  <button type="button" className="btn small ghost" onClick={() => setHistory(c.card_id)}>
                    History
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(s.cards ?? []).length > 0 && <RatingsTable cards={s.cards} busy={busy} onChange={editable ? changeRating : undefined} />}
      <div className="button-row">
        <button className="btn primary big" onClick={() => navigate('/')}>
          <span className="key-label">Back to dashboard</span> <kbd>Enter</kbd>
        </button>
      </div>
      <Presence>{history !== null && <HistoryModal cardId={history} onClose={() => setHistory(null)} />}</Presence>
    </div>
  )
}
