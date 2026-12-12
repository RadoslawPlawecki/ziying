import { useCallback, useEffect, useState } from 'react'
import { rowToggle } from '../components/Groups'
import { api, KINDS, type CardCounts, type LevelRow } from '../api'
import EmptyState from '../components/EmptyState'
import Icon from '../components/Icon'
import { LevelHeader, LevelSortSelect, useLevelSort } from '../components/ListTools'
import { formatNumber, plural } from '../format'
import { useLabels } from '../settings'
import { ScopePicker, startReview } from './Dashboard'

/** The tooltip of a review button with nothing to offer. */
const NOTHING = 'Nothing to review now: no cards are due and no new cards are left for today'

const SEGMENTS = ['mature', 'young', 'learning', 'new', 'suspended', 'paused', 'locked'] as const

export default function LevelsPage() {
  const L = useLabels()
  const [rows, setRows] = useState<LevelRow[] | null>(null)
  const [err, setErr] = useState('')
  const [closed, setClosed] = useState<Set<number>>(new Set())
  const [sort, setSort, toggleSort] = useLevelSort('levels')
  const load = useCallback(() => { api.get<LevelRow[]>('/api/levels').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])

  if (err) return <div className="page"><p className="error">{err}</p></div>
  if (!rows) return <div className="page"><p className="muted">Loading…</p></div>

  const toggle = (n: number) => setClosed((c) => { const next = new Set(c); if (next.has(n)) next.delete(n); else next.add(n); return next })
  const allClosed = rows.length > 0 && rows.every((r) => closed.has(r.number))

  return (
    <div className="page">
      <h1>Levels</h1>
      <p className="muted measure">
        Levels are your own numbering and have no upper limit. A level appears as soon as an item uses a new number.
        New cards are introduced level by level unless you switch that off in Settings.
      </p>
      <section className="card-block">
        <h2>Review a range of levels</h2>
        <ScopePicker levels={rows.map((r) => r.number)} />
      </section>
      {rows.length === 0 ? (
        <EmptyState title="No levels yet">They appear when you add or import characters.</EmptyState>
      ) : (
        <>
          <div className="toolbar">
            <LevelSortSelect value={sort} onChange={setSort} />
            <button className="btn small ghost" onClick={() => setClosed(allClosed ? new Set() : new Set(rows.map((r) => r.number)))}>
              {allClosed ? 'Show card types' : 'Hide card types'}
            </button>
          </div>
          <div className="table-scroll">
            <table className="data-table levels-table">
              <colgroup>
                <col className="w-name" /><col className="w-chars" /><col className="w-cards" /><col /><col className="w-due" /><col className="w-review" />
              </colgroup>
              <thead>
                <tr>
                  <LevelHeader dir={sort} onToggle={toggleSort} /><th className="num">Characters</th><th className="num">Cards</th><th>Progress</th>
                  <th className="num">Due today</th><th><span className="sr-only">Review</span></th>
                </tr>
              </thead>
              {(sort === 'asc' ? rows : [...rows].reverse()).map((r) => {
                const open = !closed.has(r.number)
                const kinds = KINDS.filter((k) => r.by_kind[k])
                return (
                  <tbody key={r.number} className="level-group">
                    <tr className="level-row" onClick={rowToggle(() => toggle(r.number))}>
                      <th scope="rowgroup">
                        <button type="button" className="disclosure" aria-expanded={open} onClick={() => toggle(r.number)}
                                aria-label={`Level ${r.number}: ${open ? 'hide' : 'show'} card types`}>
                          <span className={`chev${open ? ' open' : ''}`}><Icon name="chevron-right" size={14} /></span>
                          Level {r.number}
                        </button>
                      </th>
                      <td className="num">
                        <b>{formatNumber(r.characters)}</b>
                        {r.characters > 0 && <span className="tiny muted"> · {formatNumber(r.mastered)} mastered</span>}
                        {r.words > 0 && <div className="tiny muted">{plural(r.words, L.lc('word'), L.lc('words'))}</div>}
                      </td>
                      <td className="num"><b>{formatNumber(r.cards_total)}</b></td>
                      <td><Progress c={r} /></td>
                      <td className="num">{r.due_today > 0 ? <span className="due-badge">{formatNumber(r.due_today)}</span> : <span className="muted">0</span>}</td>
                      <td>
                        {r.cards_total > 0 && (
                          <div className="review-actions">
                            <button className={`btn small${r.available > 0 ? ' primary' : ''}`} disabled={r.available === 0}
                                    title={r.available > 0 ? `${plural(r.available, 'card')} to review now` : NOTHING}
                                    onClick={() => startReview({ mode: 'due', level: r.number })}>Review level {r.number}</button>
                            <button className="btn small ghost" disabled={r.available_up_to === 0}
                                    title={r.available_up_to > 0 ? `Every level up to ${r.number}: ${plural(r.available_up_to, 'card')} now` : NOTHING}
                                    onClick={() => startReview({ mode: 'due', up_to: r.number })}>Up to {r.number}</button>
                          </div>
                        )}
                      </td>
                    </tr>
                    {open && kinds.map((k, i) => {
                      const c = r.by_kind[k] as CardCounts
                      return (
                        <tr key={k} className={`kind-row${i === kinds.length - 1 ? ' last' : ''}`}>
                          <td colSpan={2} className="kind-name">{L.kind(k)}</td>
                          <td className="num">{formatNumber(c.cards_total)}</td>
                          <td><Progress c={c} compact /></td>
                          <td className="num">{c.due_today > 0 ? formatNumber(c.due_today) : <span className="muted">0</span>}</td>
                          <td>
                            <div className="review-actions">
                              <button className="btn small" disabled={c.available === 0} title={c.available > 0 ? undefined : NOTHING}
                                      onClick={() => startReview({ mode: 'due', level: r.number, kinds: k })}>Review</button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                    {open && kinds.length === 0 && (
                      <tr className="kind-row last"><td className="kind-name muted" colSpan={6}>No cards</td></tr>
                    )}
                  </tbody>
                )
              })}
            </table>
          </div>
        </>
      )}
      <div className="legend tiny">
        <span><i className="seg-mature" /> Mature (21+ days)</span>
        <span><i className="seg-young" /> Young</span>
        <span><i className="seg-learning" /> Learning</span>
        <span><i className="seg-new" /> New</span>
        <span><i className="seg-suspended" /> Suspended</span>
        <span><i className="seg-paused" /> Paused (needs attention)</span>
        <span><i className="seg-locked" /> Locked ({L.lc('words')} waiting for their characters)</span>
      </div>
    </div>
  )
}

function Progress({ c, compact }: { c: CardCounts; compact?: boolean }) {
  const s = c.states
  if (c.cards_total === 0) return null
  const parts = [
    s.new && `${s.new} new`, s.learning && `${s.learning} learning`, s.young && `${s.young} young`, s.mature && `${s.mature} mature`,
    s.suspended && `${s.suspended} suspended`, s.paused && `${s.paused} paused`, s.locked && `${s.locked} locked`,
  ].filter(Boolean)
  return (
    <div className={compact ? 'progress-cell compact' : 'progress-cell'} title={plural(c.cards_total, 'card')}>
      <div className="stack-bar" aria-hidden="true">
        {SEGMENTS.map((k) => (s[k] ? <span key={k} className={`seg seg-${k}`} style={{ flex: s[k] }} /> : null))}
      </div>
      <span className="tiny muted">{parts.join(' · ')}</span>
    </div>
  )
}
