/* Levels: one group per level on the shared list. The header: Level N, its number of rows, a bar of their states, a
   "Review N" button (N = cards due in the level; "Up to date" when none). Inside an open level, in learning order:
   its guests, places and objects (by the level their card is reviewed with: their own, or the lowest of the
   characters that use them), then its characters, then its words. Levels with nothing due start folded.
   A guest or an object opens its dialog over the page, at an address of its own (?open=guest-6), so Back closes it and a
   reload opens it again; a place, a character and a word open their page. Coming back to an entry of the browser's history,
   the levels are open as they were left and the row has the focus. */
import ErrorPage, { GonePage } from '../components/ErrorPage'
import { matches } from '../shortcuts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api, peek, type CharacterRow, type Guest, type LevelRow, type Obj, type Place, type Word } from '../api'
import { LevelBar, StateLegend } from '../components/StateBar'
import { readEntry, replaceWith, useStillOpen } from '../entry'
import { routeData } from '../nav'
import EmptyState from '../components/EmptyState'
import GuestDialog from '../components/GuestDialog'
import ObjectDialog from '../components/ObjectDialog'
import { focusRow, PeekPanel, usePeeked } from '../components/Peek'
import { Presence } from '../components/Presence'
import MasteredNote from '../components/MasteredNote'
import { PageSkeleton } from '../components/Skeleton'
import GroupedList, { Disclosure, StatusChip, type ListGroup, type RowHistory } from '../components/GroupedList'
import { historyColumn } from '../components/tableColumns'
import { formatNumber, plural } from '../format'
import { useFoldState } from '../listState'
import { useLabels, type Labels } from '../settings'
import { itemStatus, statusLabel as itemStatusLabel, ITEM_STATUS } from '../components/ItemFilters'
import { STATUS, statusLabel } from './Characters'
import { ScopePicker, startReview } from './Dashboard'
import { ClampLine } from '../components/LibraryHeader'
import { PHONE, useMedia } from '../components/media'
import { pageScrollTo, pageScrollTop } from '../scroll'
import TipButton from '../components/TipButton'

type Part = { kind: 'guest'; g: Guest } | { kind: 'place'; p: Place } | { kind: 'object'; o: Obj }
type Item = Part | { kind: 'character'; c: CharacterRow } | { kind: 'word'; w: Word }
/** A guest, place or object as a row: its key, name and type, its own card's status, where it opens (`here`: this page's address). */
function partRow(it: Part, L: Labels, here = '/levels') {
  const r = it.kind === 'guest' ? it.g : it.kind === 'place' ? it.p : it.o
  const key = it.kind === 'guest' ? it.g.initial : it.kind === 'place' ? it.p.final : it.o.glyph
  const name = it.kind === 'object' ? it.o.meaning : it.kind === 'guest' ? it.g.name : it.p.name
  const href = it.kind === 'place' ? `/places/${it.p.id}` : `${here}${here.includes('?') ? '&' : '?'}open=${it.kind}-${r.id}`
  return { id: r.id, key, name, type: L.t(it.kind), status: itemStatus(r), href }
}

function partHistory(it: Part, L: Labels): RowHistory {
  const { id, key } = partRow(it, L)
  return { entity: `${it.kind}s`, id, name: key, noun: L.lc(it.kind), reviewed: (it.kind === 'guest' ? it.g : it.kind === 'place' ? it.p : it.o).reviewed }
}

/** The status its pill shows. */
const statusOf = (it: Item): string =>
  it.kind === 'character' ? it.c.status : it.kind === 'word' ? it.w.status : itemStatus(it.kind === 'guest' ? it.g : it.kind === 'place' ? it.p : it.o)

const WORD_STATUS: Record<string, string> = {
  locked: 'Locked',
  new: 'New',
  learning: 'Learning',
  review: 'In review',
  mastered: 'Mastered',
  suspended: 'Suspended',
}

const keyOf = (it: Item) =>
  it.kind === 'character'
    ? `c${it.c.id}`
    : it.kind === 'word'
      ? `w${it.w.id}`
      : `${it.kind[0]}${(it.kind === 'guest' ? it.g : it.kind === 'place' ? it.p : it.o).id}`

/** How an entry of the browser's history was left: the folded levels, and the row that was opened. */
const left = new Map<string, { closed: string[]; row: string | null }>()

function LevelList({
  levels,
  items,
  L,
  goTo,
  covered,
}: {
  levels: LevelRow[]
  items: Map<number, Item[]>
  L: Labels
  goTo?: number | null
  /** a dialog is over the page: it has the focus */
  covered: boolean
}) {
  const [was] = useState(() => left.get(readEntry().key))
  const fold = useFoldState(null, () => was?.closed ?? levels.filter((r) => r.due_now === 0 && r.number !== goTo).map((r) => String(r.number)))
  const row = useRef(was?.row ?? null)
  const note = () => {
    left.set(readEntry().key, { closed: [...fold.closed], row: row.current })
  }
  useEffect(note, [fold.closed, covered])
  useEffect(() => {
    if (was?.row && !covered) window.requestAnimationFrame(() => focusRow(was.row!))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const here = goTo == null ? '/levels' : `/levels?level=${goTo}`
  // ?level=n (the palette's "Go to Level n"): that level open, its header at the top and focused
  useEffect(() => {
    if (was || goTo == null || !levels.some((r) => r.number === goTo)) return // coming back: where it was left
    if (!fold.isOpen(String(goTo))) fold.toggle(String(goTo))
    const f = window.requestAnimationFrame(() => {
      const head = document.querySelector<HTMLElement>(`.glist-head[data-group="${goTo}"] .glist-toggle`)
      head?.scrollIntoView?.({ block: 'start' })
      head?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(f)
  }, [goTo]) // eslint-disable-line react-hooks/exhaustive-deps
  const groups: ListGroup<Item>[] = useMemo(
    () =>
      levels.map((r) => ({
        key: String(r.number),
        label: `Level ${r.number}`,
        // one base for the count, the bar and the list: the level's rows
        count: (items.get(r.number) ?? []).length,
        rows: items.get(r.number) ?? [],
        progress: <LevelBar statuses={(items.get(r.number) ?? []).map(statusOf)} />,
        extra:
          r.due_now > 0 ? (
            <TipButton
              className="btn small primary"
              tip={`${plural(r.due_now, 'card')} due in level ${r.number} (R)`}
              describe
              onClick={() => startReview({ mode: 'due', level: r.number })}
            >
              Review {formatNumber(r.due_now)}
            </TipButton>
          ) : (
            <span className="muted tiny up-to-date">Up to date</span>
          ),
        onHeaderKey: (e) => {
          if (matches(e, 'levelReview') && r.due_now > 0) {
            startReview({ mode: 'due', level: r.number })
            return true
          }
          return false
        },
      })),
    [levels, items],
  )
  return (
    <div
      onFocus={(e) => {
        row.current = (e.target as HTMLElement).closest<HTMLElement>('.glist-row')?.dataset.key ?? null
        note()
      }}
    >
      <GroupedList
        label="Levels"
        groups={groups}
        grouped
        fold={fold}
        columns={[
          { key: 'hanzi', width: '5.5rem' },
          { key: 'keyword', width: 'minmax(6.5rem, 1.4fr)' },
          { key: 'pinyin', width: 'minmax(5rem, 1fr)' },
          { key: 'kind', width: '5.5rem' },
          { key: 'status', width: 'var(--col-status)' },
          historyColumn,
        ]}
        statusLabels={[...new Set([...STATUS.map(([, l]) => l), ...Object.values(WORD_STATUS), ...ITEM_STATUS.map(([, l]) => l)])]}
        rowKey={keyOf}
        href={(it) => (it.kind === 'character' ? `/characters/${it.c.id}` : it.kind === 'word' ? `/words/${it.w.id}` : partRow(it, L, here).href)}
        history={(it) =>
          it.kind === 'character'
            ? { entity: 'characters', id: it.c.id, name: it.c.hanzi, noun: 'character', reviewed: it.c.reviewed }
            : it.kind === 'word'
              ? { entity: 'words', id: it.w.id, name: it.w.text, noun: L.lc('word'), reviewed: it.w.card ? it.w.card.reviewed : false }
              : partHistory(it, L)
        }
        renderRow={(it, _show, clock) => {
          if (it.kind === 'guest' || it.kind === 'place' || it.kind === 'object') {
            const r = partRow(it, L)
            return (
              <>
                <span className={`cell-hanzi${it.kind === 'object' ? '' : ' cell-key'}`} lang={it.kind === 'object' ? 'zh-CN' : undefined}>
                  {r.key}
                </span>
                <span className="cell-main">{r.name ?? <span className="muted">no name</span>}</span>
                <span />
                <span className="cell-num">{r.type}</span>
                <span className="cell-status">
                  <StatusChip status={r.status} label={itemStatusLabel(r.status)} />
                </span>
                {clock}
              </>
            )
          }
          return it.kind === 'character' ? (
            <>
              <span className="cell-hanzi" lang="zh-CN">
                {it.c.hanzi}
              </span>
              <span className="cell-main">{it.c.keyword ?? <span className="muted">no keyword</span>}</span>
              <span className="cell-pinyin">{it.c.pinyin}</span>
              <span className="cell-num">Character</span>
              <span className="cell-status">
                <StatusChip status={it.c.status} label={statusLabel(it.c.status)} />
              </span>
              {clock}
            </>
          ) : (
            <>
              <span className="cell-hanzi" lang="zh-CN">
                {it.w.text}
              </span>
              <span className="cell-main">{it.w.meaning}</span>
              <span className="cell-pinyin">{it.w.pinyin}</span>
              <span className="cell-num">{L.t('word')}</span>
              <span className="cell-status">
                <StatusChip status={it.w.status} label={WORD_STATUS[it.w.status] ?? it.w.status} />
              </span>
              {clock}
            </>
          )
        }}
      />
    </div>
  )
}

interface Lists {
  rows: LevelRow[]
  chars: CharacterRow[]
  words: Word[]
  guests: Guest[]
  places: Place[]
  objects: Obj[]
}
const URLS = routeData('/levels')
const together = ([rows, chars, words, guests, places, objects]: unknown[]) => ({ rows, chars, words, guests, places, objects }) as Lists
const cached = () => {
  const got = URLS.map((u) => peek(u))
  return got.every(Boolean) ? together(got) : null
}

const level = (it: Part) => (it.kind === 'guest' ? it.g : it.kind === 'place' ? it.p : it.o).level_effective
/** The guest or object an address names: "guest-6". */
function named(open: string | null, d: Lists | null): Part | null {
  const m = /^(guest|object)-(\d+)$/.exec(open ?? '')
  const g = m?.[1] === 'guest' ? d?.guests.find((x) => x.id === Number(m[2])) : undefined
  const o = m?.[1] === 'object' ? d?.objects.find((x) => x.id === Number(m[2])) : undefined
  return g ? { kind: 'guest', g } : o ? { kind: 'object', o } : null
}
/** The rows on screen and how far down each is. */
const rowsInSight = () =>
  new Map(
    [...document.querySelectorAll<HTMLElement>('.glist-row')]
      .map((r) => [r.dataset.key ?? '', r.getBoundingClientRect()] as const)
      .filter(([, y]) => y.bottom > 0 && y.top < window.innerHeight)
      .map(([k, y]) => [k, y.top]),
  )
/** The focus after the dialog: the row it was opened from; when that went elsewhere out of sight or is gone, the one now in its place. */
function focusAfter(at: { key: string; level: number; index: number }, items: Map<number, Item[]>) {
  const rows = items.get(at.level) ?? []
  const el = document.querySelector<HTMLElement>(`.glist-row[data-key="r:${at.key}"]`),
    y = el?.getBoundingClientRect()
  const inSight = !!y && y.bottom > 0 && y.top < window.innerHeight
  const here = rows.some((it) => keyOf(it) === at.key)
  if (el && (here || inSight)) {
    el.focus({ preventScroll: inSight })
    return
  } // out of sight only after a reload
  const next = here ? null : rows[Math.min(at.index, rows.length - 1)]
  if (next) focusRow(`r:${keyOf(next)}`)
  else document.querySelector<HTMLElement>(`.glist-head[data-group="${at.level}"] .glist-toggle`)?.focus({ preventScroll: true })
}

export default function LevelsPage({ params }: { params?: URLSearchParams }) {
  const goTo = Number(params?.get('level')) || null
  const L = useLabels()
  const phone = useMedia(PHONE)
  const [lists, setLists] = useState(cached)
  const [fresh, setFresh] = useState(false)
  const [failed, setFailed] = useState<unknown>(null)
  const asked = useRef(0)
  const held = useRef<Map<string, number> | null>(null)
  // all six at once, so a row, its level's count and bar never disagree
  const load = useCallback(() => {
    const mine = ++asked.current
    setFailed(null)
    return Promise.all(URLS.map((u) => api.get(u)))
      .then((got) => {
        const now = together(got)
        if (mine === asked.current) {
          held.current = rowsInSight()
          setLists(now)
          setFresh(true)
        }
        return now
      })
      .catch((e): null => {
        setFailed(e)
        return null
      })
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  // a row that went to a level above (a long list has no help from the browser here): what was on screen stays where it was
  useLayoutEffect(() => {
    const now = rowsInSight()
    const top = [...(held.current ?? [])].find(([k]) => now.has(k)) // the first one on screen that is still there
    held.current = null
    const by = top ? Math.round(now.get(top[0])! - top[1]) : 0
    if (by) pageScrollTo(pageScrollTop() + by)
  }, [lists])
  const items = useMemo(() => {
    const m = new Map<number, Item[]>()
    const push = (l: number, it: Item) => {
      const list = m.get(l)
      if (list) list.push(it)
      else m.set(l, [it])
    }
    // learning order: guests, places, objects, characters, words (a part without a level yet is in none)
    const { chars, words, guests, places, objects } = lists ?? {}
    for (const g of guests ?? []) if (g.level_effective != null) push(g.level_effective, { kind: 'guest', g })
    for (const p of places ?? []) if (p.level_effective != null) push(p.level_effective, { kind: 'place', p })
    for (const o of objects ?? []) if (o.level_effective != null) push(o.level_effective, { kind: 'object', o })
    for (const c of chars ?? []) push(c.level, { kind: 'character', c })
    for (const w of words ?? []) push(w.level, { kind: 'word', w })
    return m
  }, [lists])

  // the dialog of the address (?open=guest-6). Closing it is going back, so Back and ✕ end at the same place
  const open = params?.get('open') ?? null
  const found = named(open, lists)
  const over = useRef<{ open: string; it: Part; at: { key: string; level: number; index: number } | null } | null>(null)
  const [shut, setShut] = useState(false) // closed here: the address follows a moment later
  const [peeked, setPeeked] = usePeeked()
  const back = useRef<{ key: string; level: number; index: number } | null>(null) // where the dialog was opened from, for the panel
  const next = useRef<number | null>(null) // a character of "Used by": its panel, once the dialog's address is gone
  if (open && found) {
    // as first shown: once deleted, the dialog closes with what it had, and its place in the list is known
    const l = level(found),
      index = l == null ? -1 : (items.get(l) ?? []).findIndex((it) => keyOf(it) === keyOf(found))
    over.current = { open, it: found, at: over.current?.open === open ? over.current.at : l == null ? null : { key: keyOf(found), level: l, index } }
  }
  const shown = open && over.current?.open === open ? over.current.it : null
  const stillOpen = useStillOpen()
  const close = () => {
    if (shut || !stillOpen()) return // saved or deleted once the user had gone on: that page stays
    setShut(true)
    const from = readEntry().from
    if (from && /^\/levels(\?(?!.*\bopen=)|$)/.test(from)) window.history.back()
    else replaceWith(goTo == null ? '/levels' : `/levels?level=${goTo}`)
  }
  useEffect(() => {
    if (open) return
    setShut(false)
    const at = over.current?.at
    over.current = null
    if (at) back.current = at
    if (next.current != null) {
      setPeeked({ kind: 'character', id: next.current })
      next.current = null
    } else if (at) window.requestAnimationFrame(() => focusAfter(at, items))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // every list first: a count without the guests would be wrong for a moment
  if (!lists) return failed ? <ErrorPage error={failed} retry={load} /> : <PageSkeleton title="Levels" />
  if (open && !shown && !shut && fresh) return <GonePage what={/^object-/.test(open) ? L.lc('object') : L.lc('guest')} list="Levels" href="/levels" />
  const { rows } = lists
  const onSaved = async () => {
    // the dialog's toast says where the row went
    const now = named(open, await load())
    return shown && now && level(now) !== level(shown) ? { movedTo: level(now) ?? null } : null
  }
  const dialog = {
    onClose: close,
    onSaved,
    onOpenCharacter: (id: number) => {
      next.current = id
      close()
    },
  }
  const due = rows.reduce((s, r) => s + r.due_now, 0)
  return (
    <div className="page">
      <header className="lib-head">
        <div className="lib-title">
          <h1>Levels</h1>
          <ClampLine>
            {plural(rows.length, 'level')}, {plural(due, 'card')} due
            {!phone && '. Levels are your own numbering; new cards are introduced level by level unless that is switched off in Settings.'}
          </ClampLine>
        </div>
      </header>
      {rows.length === 0 ? (
        <EmptyState title="No levels yet">
          They appear when you add characters, or import them in <a href="#/import">Import and backup</a>.
        </EmptyState>
      ) : (
        <>
          <Disclosure title="Review a range of levels" className="scope-details">
            <ScopePicker levels={rows.map((r) => r.number)} />
          </Disclosure>
          <LevelList levels={rows} items={items} L={L} goTo={goTo} covered={!!open} />
          <StateLegend className="levels-legend" note={<MasteredNote />} />
        </>
      )}
      <Presence>
        {shown &&
          !shut &&
          (shown.kind === 'guest' ? (
            <GuestDialog key={open} g={shown.g} {...dialog} />
          ) : shown.kind === 'object' ? (
            <ObjectDialog key={open} o={shown.o} {...dialog} />
          ) : null)}
      </Presence>
      <Presence>
        {peeked && (
          <PeekPanel
            item={peeked}
            onOpen={setPeeked}
            onClose={() => {
              setPeeked(null)
              const at = back.current
              if (at) window.requestAnimationFrame(() => focusAfter(at, items))
            }}
            onChange={load}
          />
        )}
      </Presence>
    </div>
  )
}
