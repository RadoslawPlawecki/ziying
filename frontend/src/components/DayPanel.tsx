/* The lists of the Dashboard's side panel (Peek.tsx): the cards due on a day of Next N days ("Due on ..."), those reviewed on
   a day of Activity ("Reviewed on ...") and the characters of New this week. One grouped list for all (GroupedList.tsx,
   `inPanel`): the item's key, its name and under it one muted line. Reviewed cards stand under their ratings: a card with an
   Incorrect answer that day under Incorrect, the others under their first rating (reviewed_on() in reviews.py); the line
   says how the day ended when that differs. How many there are stands under the panel's title (daySummary).
   Every row opens its item as the library does: a character or a word in this panel (with a way back to the list), a
   guest or an object in its dialog over the panel, a place on its page. J and K move through the rows, Enter opens. An item
   deleted from here stays as a plain row for as long as the panel is open; the numbers are the server's without it. */
import { showToast } from './Toast'
import { failed } from '../toastText'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { api, peek, type CharStatus, type Guest, type Kind, type Obj, type Rating, type WallChar } from '../api'
import { formatNumber, formatPercent, isToday, plural } from '../format'
import { useLabels, useSettings, type Labels } from '../settings'
import GroupedList, { ALWAYS_OPEN, StatusChip, type Column, type ListGroup } from './GroupedList'
import GuestDialog from './GuestDialog'
import ObjectDialog from './ObjectDialog'
import { prefetchSoon, type DayItem, type PeekItem } from './Peek'
import { Presence } from './Presence'
import RowHanzi from './RowHanzi'
import { statusText } from './status'

export interface DayCard {
  id: number
  kind: Kind
  item_id: number
  item_key: string
  item_name: string | null
  /** a reviewed card: the rating it stands under, the first and the last one of the day, how many answers, how many of
   *  them Incorrect */
  group?: Rating
  first?: Rating
  last?: Rating
  answers?: number
  incorrect?: number
  /** a new character: its line and its state */
  line?: string
  status?: CharStatus
}
/** What the server sends: a day's cards, or the characters of New this week. */
export interface DayCards {
  cards?: DayCard[]
  reviews?: number
  recall?: number | null
  total?: number
  items?: (WallChar & { level: number })[]
}
/** A card whose item was deleted while the panel is open: where its row stood. */
export interface GoneCard {
  at: number
  card: DayCard
}

/** The rows of the data; a new character is a row by its own id, opening its panel as its card would. */
export const cardsOf = (d: DayCards): DayCard[] =>
  d.cards ??
  (d.items ?? []).map((c) => ({
    id: c.id,
    kind: 'scene_read',
    item_id: c.id,
    item_key: c.hanzi,
    item_name: c.keyword,
    line: [c.pinyin, `level ${formatNumber(c.level)}`].filter(Boolean).join(', '),
    status: c.status,
  }))

/** The rows as they are shown: the server's, and the deleted ones where they stood. */
export function withGone(cards: DayCard[], gone: GoneCard[]): { card: DayCard; gone: boolean }[] {
  const out = cards.filter((c) => !gone.some((g) => g.card.id === c.id)).map((card) => ({ card, gone: false }))
  for (const g of [...gone].sort((a, b) => a.at - b.at)) out.splice(Math.min(g.at, out.length), 0, { card: g.card, gone: true })
  return out
}

/** Under the panel's title: "60 reviews with 97% recalled" as the Dashboard counts them, "56 cards", "28 characters". */
export function daySummary(d: DayCards): string {
  if (d.items) return plural(d.total ?? d.items.length, 'character')
  if (d.reviews == null) return plural(d.cards?.length ?? 0, 'card')
  return plural(d.reviews, 'review') + (d.recall != null ? ` with ${formatPercent(d.recall)} recalled` : '')
}

/** A row's second line: the kind of card; of a reviewed one also its last rating of the day, when that is not the one it
 *  stands under, and how many answers from three on: "Object review, then Good, 3 answers". */
export function cardNote(c: DayCard, L: Labels, gone = false): string {
  const then = c.last != null && c.last !== c.group ? `then ${L.rating(c.last)}` : ''
  return c.line ?? [L.kind(c.kind), then, (c.answers ?? 0) >= 3 ? `${formatNumber(c.answers!)} answers` : '', gone ? 'deleted' : ''].filter(Boolean).join(', ')
}

/** Where a row leads: a panel of its own, its page, or a dialog over this one. */
const panelOf = (c: DayCard): PeekItem | null =>
  c.kind === 'word_read' ? { kind: 'word', id: c.item_id } : c.kind.startsWith('scene') ? { kind: 'character', id: c.item_id } : null
const listOf = (c: DayCard) => (c.kind === 'guest' ? '/api/content/guests' : '/api/content/objects')

type Row = { card: DayCard; gone: boolean }
/** the first one with the row's padding, so that the names stand on the panel's middle line */
const COLUMNS: Column[] = [
  { key: 'key', width: 'calc(var(--peek-col) + var(--peek-l))' },
  { key: 'text', width: 'minmax(0, 1fr)' },
]
const WITH_STATE: Column[] = [...COLUMNS, { key: 'status', width: 'auto' }]
const RATINGS: Rating[] = [1, 2, 3, 4]

export default function DayContent({
  item,
  data,
  gone,
  body,
  onOpen,
  onChange,
  onGone,
}: {
  item: DayItem
  data: DayCards
  gone: GoneCard[]
  /** what scrolls: the panel's body */
  body: RefObject<HTMLDivElement | null>
  onOpen: (it: PeekItem) => void
  /** something was changed in a dialog: the panel and the page load again */
  onChange: () => void
  onGone: (g: GoneCard) => void
}) {
  const L = useLabels()
  const dayStart = useSettings().settings?.day_start_hour
  const list = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState<DayCard | null>(null) // the guest or object whose dialog is open
  const rowOf = (id: number) => list.current?.querySelector<HTMLElement>(`.glist-row[data-key="r:${id}"][tabindex]`)
  // back from an item: the same row focused, the list scrolled to where it was
  useLayoutEffect(() => {
    if (!item.at) return
    if (body.current) body.current.scrollTop = item.at.scroll
    rowOf(item.at.card)?.focus({ preventScroll: true })
  }, [item.at]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => withGone(cardsOf(data), gone), [data, gone])
  const grouped = data.reviews != null
  const groups = useMemo<ListGroup<Row>[]>(() => {
    const count = (rs: Row[]) => rs.filter((r) => !r.gone).length
    if (!grouped) return [{ key: 'all', label: '', count: count(rows), rows }]
    return RATINGS.map((r) => ({ r, of: rows.filter((x) => x.card.group === r) }))
      .filter((g) => g.of.length > 0)
      .map(({ r, of }) => ({
        key: String(r),
        count: count(of),
        rows: of,
        label: (
          <>
            <span className={`rate-dot rate-${r}`} aria-hidden="true" />
            {L.rating(r)}
          </>
        ),
      }))
  }, [rows, grouped, L])
  const here = (c: DayCard): DayItem => ({ ...item, at: { card: c.id, scroll: body.current?.scrollTop ?? 0 } })
  const open = (c: DayCard) => {
    const to = panelOf(c)
    if (to) {
      onOpen({ ...to, from: here(c) } as PeekItem)
      return
    }
    if (c.kind === 'place') {
      flushSync(() => onOpen(here(c))) // the page keeps the row with its own history entry (usePeeked), so before the address changes
      window.location.hash = `/places/${c.item_id}`
    } else {
      onOpen(here(c))
      setOver(c)
    }
  }
  // the row of a deleted item opens nothing any more: the focus goes to the nearest one that does
  const last = useRef(0)
  const lost = useRef(false)
  useEffect(() => {
    if (over || !lost.current) return
    lost.current = false
    const at = document.activeElement
    if (at && at !== document.body) return
    const all = [...(list.current?.querySelectorAll<HTMLElement>('.glist-row') ?? [])]
    const next = [...all.slice(last.current), ...all.slice(0, last.current).reverse()].find((r) => !r.classList.contains('is-off'))
    next?.focus({ preventScroll: true })
  })
  const prefetch = (c: DayCard) => {
    const to = panelOf(c)
    if (to) prefetchSoon(to)
    else if (c.kind !== 'place' && !peek(listOf(c))) api.get(listOf(c)).catch(() => {})
  }
  return (
    <section className="peek-list" aria-label="Cards" ref={list}>
      {rows.length === 0 ? (
        <p className="muted tiny">
          {item.kind === 'reviewed'
            ? isToday(item.date, dayStart)
              ? 'You haven’t reviewed anything today yet.'
              : 'You didn’t review anything on this day.'
            : item.kind === 'day'
              ? 'No cards due.'
              : 'You haven’t added any characters in the last 7 days.'}
        </p>
      ) : (
        <GroupedList
          inPanel
          label="Cards"
          groups={groups}
          grouped={grouped}
          fold={ALWAYS_OPEN}
          rowKey={(r) => r.card.id}
          columns={data.items ? WITH_STATE : COLUMNS}
          off={(r) => r.gone}
          onHover={(r) => prefetch(r.card)}
          onOpen={(r) => {
            last.current = rows.indexOf(r)
            open(r.card)
          }}
          renderRow={({ card: c, gone: deleted }) => (
            <>
              <RowHanzi text={c.item_key} />
              <span className="peek-row-text">
                <span>{c.item_name ?? ''}</span>
                <span className="muted">{cardNote(c, L, deleted)}</span>
              </span>
              {c.status && (
                <span className="cell-status">
                  <StatusChip status={c.status} label={statusText(c.status)} />
                </span>
              )}
            </>
          )}
        />
      )}
      {/* on <body>: the panel moves with a transform, which would carry the dialog's fixed backdrop along */}
      {createPortal(
        <Presence>
          {over && (
            <ItemOver
              key={over.id}
              c={over}
              onClose={() => {
                lost.current = true
                setOver(null)
              }}
              onSaved={() => {
                lost.current = true
                onChange()
              }}
              onDeleted={() => onGone({ at: rows.findIndex((r) => r.card.id === over.id), card: over })}
              onOpenCharacter={(id) => {
                setOver(null)
                onOpen({ kind: 'character', id, from: here(over) })
              }}
            />
          )}
        </Presence>,
        document.body,
      )}
    </section>
  )
}

/** The guest's or object's own dialog, from its row in the library list. */
function ItemOver({ c, ...on }: { c: DayCard; onClose: () => void; onSaved: () => void; onDeleted: () => void; onOpenCharacter: (id: number) => void }) {
  const url = listOf(c)
  const [rows, setRows] = useState<(Guest | Obj)[] | null>(() => peek(url))
  const load = () =>
    api.get<(Guest | Obj)[]>(url).then((r) => {
      setRows(r)
      return r
    })
  useEffect(() => {
    // nothing to show it with: a toast says why, and the row can be opened again
    load().catch((e) => {
      if (!shown.current) {
        showToast({ kind: 'error', text: failed.other((e as Error).message) })
        on.onClose()
      }
    })
  }, [url]) // eslint-disable-line react-hooks/exhaustive-deps
  // as first shown: once deleted, the dialog closes with what it had
  const shown = useRef<Guest | Obj | null>(null)
  shown.current = rows?.find((x) => x.id === c.item_id) ?? shown.current
  const it = shown.current
  if (!it) return null
  const saved = () => {
    on.onSaved()
    load().catch(() => {})
  }
  return c.kind === 'guest' ? <GuestDialog g={it as Guest} {...on} onSaved={saved} /> : <ObjectDialog o={it as Obj} {...on} onSaved={saved} />
}
