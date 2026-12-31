/* A card's history (a character's two cards share it): in the header what it is and when it comes next, on the right the
   card's kind as a chip, or the switch between the two cards; then a line per answer, the newest first, 8 a page. Every page
   of both cards is as high as the highest (they lie on one another, one shown), so the header and the arrows stay where they are; in a low
   window the lines scroll between the header and the footer. A rating changed in the summary shows as the rating it was
   changed to: the answer it replaced stays in the log, not here. On a phone an answer is two lines: its date and rating,
   then what was typed, the time and the interval, muted.
   Opened from a list (`among`) it goes on to the other rows, from group to group: "Level 2  5 of 14" over the name, two arrows
   beside ✕, ← →. The card shown stays until the next one is there (its neighbours are loaded ahead); the dialog hangs from
   one height, so only its bottom edge moves. Page Up and Page Down turn the pages of answers in every history. */
import { PartError } from './ErrorPage'
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { api, isFresh, peek, type DrawingMode, type Kind, type Rating } from '../api'
import { formatDate, formatDateTime, formatDayShort, formatInterval, formatNumber, formatSeconds, nextReview, NOT_REVIEWED } from '../format'
import { useLabels, useSettings } from '../settings'
import { matches } from '../shortcuts'
import Icon from './Icon'
import type { ItemEntity } from './ItemActions'
import KindChip from './KindChip'
import Pager, { pageCount } from './Pager'
import { Modal, withGlyphs } from './Pickers'
import SegmentedControl from './SegmentedControl'
import TipButton, { Tipped } from './TipButton'
import { PHONE, useMedia } from './media'

interface Answer {
  id: number
  reviewed_at: string
  rating: Rating
  replaced?: number
  think_ms: number | null
  typed_answer: string | null
  typed_keyword?: string | null
  typed_pinyin?: string | null
  /** corrected strokes of a guided drawing; null: none was made */
  quiz_mistakes?: number | null
  /** how a writing card was drawn; null: another card, or an answer older than this column */
  drawing?: DrawingMode | null
  state_after: string
  interval_after: number | null
  due_after?: string | null
}
interface CardHistory {
  card: { id: number; kind: Kind; state: string; due_at: string | null; suspended: number }
  history: Answer[]
}
/** The card asked for, or the one of the item reviewed last (null: it has none), and the item's other cards (a character
 *  has two). */
interface Hist {
  card: CardHistory['card'] | null
  history: Answer[]
  key: string
  name: string | null
  others?: CardHistory[]
}

/** What the dialog shows when it is asked for by item; `name`: what stands first in its row. */
export interface HistoryItem {
  entity: ItemEntity
  id: number
  name?: string
}
/** Where a row is in its list: its group's name (none in a list without groups), its place in it (from 0) and how many there
 *  are; `first`, `last`: of the whole list. */
interface Place {
  label?: ReactNode
  at: number
  of: number
  first: boolean
  last: boolean
}
/** The rows the dialog moves among. */
export interface Among {
  place: Place
  step: (by: 1 | -1) => void
  near: HistoryItem[]
}
/** What came for one address: the history or an error, with the place it was asked for at. */
interface Got {
  url: string
  h: Hist | null
  error?: unknown
  item?: HistoryItem
  place?: Place
}

const KIND: Partial<Record<ItemEntity, Kind>> = { guests: 'guest', places: 'place', objects: 'object', words: 'word_read' }
const urlOf = (it: HistoryItem) => `/api/content/${it.entity}/${it.id}/history`

const PAGE = 8
/** "Loading…" only when the answer takes longer; until then the dialog waits, so it opens with its content. */
const WAIT_MS = 300

/** What was typed, comma separated: "One, yī". */
function typed(a: Answer): string {
  const parts = a.typed_keyword || a.typed_pinyin ? [a.typed_keyword, a.typed_pinyin] : (a.typed_answer ?? '').split(/\s*\u00b7\s*/)
  return parts
    .map((x) => x?.trim())
    .filter(Boolean)
    .join(', ')
}
/** The cards that are drawn: nothing is typed on them (Scene (write) had a field until 0.9.0). */
const DRAWN = new Set<Kind>(['object', 'scene_write'])
/** An answer without typed text: how it was drawn, on a card that is. An older one knows only the strokes of a guided drawing. */
const untyped = (a: Answer, kind: Kind) =>
  !DRAWN.has(kind) ? 'Nothing typed' : (a.drawing ?? (a.quiz_mistakes != null ? 'guided' : 'free')) === 'guided' ? 'Guided' : 'Free'
/** The interval the answer gave: whole days, or a learning step's minutes ("10 minutes"). */
function comesBack(a: Answer): string {
  if (a.state_after === 'review' && a.interval_after) return formatInterval({ days: a.interval_after, seconds: null })
  if (!a.due_after) return ''
  return formatInterval({ days: null, seconds: (Date.parse(a.due_after) - Date.parse(a.reviewed_at)) / 1000 })
}

export default function HistoryModal({ cardId, item, among, onClose }: { cardId?: number; item?: HistoryItem; among?: Among; onClose: () => void }) {
  const L = useLabels()
  const dayStart = useSettings().settings?.day_start_hour
  const [got, setGot] = useState<Got | null>(null)
  const h = got?.h ?? null
  const failed = got?.error
  const [slow, setSlow] = useState(false)
  const url = item ? urlOf(item) : `/api/cards/${cardId}/history`
  const asked = useRef({ url, item, place: among?.place })
  asked.current = { url, item, place: among?.place }
  const moves = !!among
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), WAIT_MS)
    return () => window.clearTimeout(t)
  }, [])
  const [page, setPage] = useState(0)
  const about = useId()
  // read or write: the card reviewed last, then the one chosen, also on the next characters
  const [kind, setKind] = useState<Kind | null>(null)
  const own: CardHistory | null = h?.card ? { card: h.card, history: h.history } : null
  const both = own && h?.others?.length ? [own, ...h.others].sort((a, b) => a.card.id - b.card.id) : null
  const now = both?.find((c) => c.card.kind === kind) ?? own
  // both cards hold the room, so the switch moves nothing; from the top (in a list) only the bottom edge moves anyway
  const all = among ? (now ? [now] : []) : (both ?? (own ? [own] : []))
  const answersOf = (c: CardHistory) => c.history.filter((a) => !a.replaced).reverse()
  const answers = now ? answersOf(now) : []
  const pages = pageCount(answers.length, PAGE)
  const paged = all.some((c) => pageCount(answersOf(c).length, PAGE) > 1) // for either card, so the switch moves nothing

  const table = useRef<HTMLDivElement>(null)
  const turn = useCallback((to: number) => {
    setPage(to)
    const body = table.current?.closest('.modal-body')
    if (body) body.scrollTop = 0
  }, [])
  /** Loads what is asked for; an answer that comes after a further step is dropped. */
  const load = useCallback(() => {
    const show = (x: Pick<Got, 'h' | 'error'>) => {
      if (asked.current.url !== url) return
      setGot({ ...x, url, item: asked.current.item, place: asked.current.place })
      if (x.h?.others?.length && x.h.card) {
        const last = x.h.card.kind
        setKind((k) => k ?? last)
      }
      turn(0)
    }
    const kept = moves && isFresh(url) ? peek<Hist>(url) : null
    if (kept) show({ h: kept })
    else
      api
        .get<Hist>(url)
        .then((x) => show({ h: x }))
        .catch((error: unknown) => show({ h: null, error }))
  }, [url, moves, turn])
  useEffect(load, [load])
  const near = among?.near.map(urlOf).join(' ')
  useEffect(() => {
    if (got) for (const u of near?.split(' ') ?? []) if (u && !isFresh(u)) api.get(u).catch(() => {}) // shown again when it is asked for
  }, [got, near])

  // ← → another card, Page Up and Page Down the pages; never in a text field, and on the switch ← → are its own
  const step = among?.step
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return
      const at = e.target as Element | null
      if (at?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (matches(e, 'historyKind') && at?.closest?.('[role="radiogroup"]')) return
      const by = matches(e, 'historyNext') ? 1 : matches(e, 'historyPrevious') ? -1 : null
      if (by && step) {
        e.preventDefault()
        step(by)
      }
      const to = pages < 2 ? null : matches(e, 'historyOlder') ? page + 1 : matches(e, 'historyNewer') ? page - 1 : null
      if (to === null) return
      e.preventDefault()
      if (to >= 0 && to < pages) turn(to)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [page, pages, turn, step])

  if (!got && !slow) return null
  const place = got?.place
  const chip = now?.card.kind ?? (got?.item && KIND[got.item.entity])
  const title = h?.key ?? (among && got?.item?.name)
  return createPortal(
    <Modal
      title="Card history"
      onClose={onClose}
      className={`history${among ? ' moves' : ''}`}
      describedBy={title ? `${about} ${about}-next` : undefined}
      head={
        title ? (
          <>
            <div className="history-head" aria-live={among ? 'polite' : undefined} aria-atomic={among ? true : undefined}>
              {among && place && (
                <p className="history-place">
                  {place.label != null && (
                    <>
                      <b>{place.label}</b>{' '}
                    </>
                  )}
                  <span className="muted">
                    {formatNumber(place.at + 1)} of {formatNumber(place.of)}
                  </span>
                </p>
              )}
              <h2 id={about}>
                {withGlyphs(title)}
                {h?.name && (
                  <>
                    <span className="history-gap" />
                    {h.name}
                  </>
                )}
                {chip && <span className="sr-only"> {L.kind(chip)}</span>}
              </h2>
              <p id={`${about}-next`} className="peek-summary muted">
                {h && (now ? nextReview(now.card, dayStart) : NOT_REVIEWED)}
              </p>
            </div>
            {/* a click takes the keyboard's focus off the switch, so ← → go to the next card again */}
            <div
              className="history-kind"
              role="presentation"
              onMouseDown={(e) => {
                if (e.currentTarget.contains(document.activeElement)) e.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus()
              }}
            >
              {both && now ? (
                <SegmentedControl
                  compact
                  keepFocus
                  label="Card"
                  value={now.card.kind}
                  onChange={(k) => {
                    setKind(k)
                    turn(0)
                  }}
                  options={both.map((c) => ({ value: c.card.kind, label: L.kind(c.card.kind) }))}
                />
              ) : (
                chip && (
                  <span aria-hidden="true">
                    <KindChip kind={chip} />
                  </span>
                )
              )}
            </div>
            {among && (
              <div className="history-moves">
                <TipButton
                  className="tool-btn"
                  tip="Previous card"
                  aria-label="Previous card"
                  aria-keyshortcuts="ArrowLeft"
                  off={!place || place.first}
                  onClick={() => among.step(-1)}
                >
                  <Icon name="chevron-left" />
                </TipButton>
                <TipButton
                  className="tool-btn"
                  tip="Next card"
                  aria-label="Next card"
                  aria-keyshortcuts="ArrowRight"
                  off={!place || place.last}
                  onClick={() => among.step(1)}
                >
                  <Icon name="chevron-right" />
                </TipButton>
              </div>
            )}
          </>
        ) : undefined
      }
      footer={paged ? <Pager page={page} size={PAGE} total={answers.length} onPage={turn} /> : undefined}
    >
      {failed != null && <PartError error={failed} retry={load} gone="card" />}
      {!got && <p className="muted">Loading…</p>}
      <div ref={table} className="history-cards">
        {all.map((c) => c.history.length > 0 && <Answers key={c.card.id} answers={answersOf(c)} kind={c.card.kind} page={c === now ? page : -1} />)}
        {h && !answers.length && <p className="muted">Your answers will show here after the first review.</p>}
      </div>
    </Modal>,
    document.body,
  )
}

/** The answers' table, all its pages on one grid: a column is as wide for each of them. Page -1: the card not chosen. */
function Answers({ answers, page, kind }: { answers: Answer[]; page: number; kind: Kind }) {
  const L = useLabels()
  const phone = useMedia(PHONE)
  const date = phone ? formatDayShort : formatDate
  const pages = Array.from({ length: pageCount(answers.length, PAGE) }, (_, i) => answers.slice(i * PAGE, (i + 1) * PAGE))
  // the roles are said outright: a table laid out as a grid loses them in some browsers
  return (
    <div className="history-pages">
      {pages.map((rows, i) => (
        <table key={i} role="table" className={`data-table history-table${i === page ? ' is-current' : ''}`} aria-hidden={i === page ? undefined : true}>
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col" className="h-date">
                Date
              </th>
              <th role="columnheader" scope="col" className="h-rating">
                Rating
              </th>
              <th role="columnheader" scope="col" className="h-answer">
                Answer
              </th>
              <th role="columnheader" scope="col" className="num h-time">
                Time
              </th>
              <th role="columnheader" scope="col" className="num h-next">
                Next review in
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((a) => (
              <tr key={a.id} role="row">
                <Tipped as="td" role="cell" className="h-date" tip={formatDateTime(a.reviewed_at)} describe>
                  {date(a.reviewed_at)}
                </Tipped>
                <td role="cell" className="h-rating">
                  <span className={`rate-dot rate-${a.rating}`} aria-hidden="true" />
                  {L.rating(a.rating)}
                </td>
                <td role="cell" className="h-answer">
                  {typed(a) || <span className="muted">{untyped(a, kind)}</span>}
                </td>
                <td role="cell" className="num h-time">
                  {a.think_ms != null ? formatSeconds(a.think_ms) : ''}
                </td>
                <td role="cell" className="num h-next">
                  {comesBack(a)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  )
}
