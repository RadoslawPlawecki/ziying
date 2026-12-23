/* Levels: one group per level on the shared list. The header: Level N, characters, mastered bar, a
   "Review N" button (N = cards due in the level; "Up to date" when none). Inside an open level, in learning order:
   its guests, places and objects (by the level their card is reviewed with: their own, or the lowest of the
   characters that use them), then its characters, then its words. Levels with nothing due start folded. */
import { matches } from '../shortcuts'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, peek, type CharacterRow, type Guest, type LevelRow, type Obj, type Place, type Word } from '../api'
import EmptyState from '../components/EmptyState'
import { PageSkeleton } from '../components/Skeleton'
import GroupedList, { Disclosure, StatusChip, type ListGroup } from '../components/GroupedList'
import { formatNumber, plural } from '../format'
import { useFoldState } from '../listState'
import { useLabels, type Labels } from '../settings'
import { itemStatus, statusLabel as itemStatusLabel, ITEM_STATUS } from '../components/ItemFilters'
import { STATUS, statusLabel } from './Characters'
import { ScopePicker, startReview } from './Dashboard'
import { ClampLine } from '../components/LibraryHeader'
import { PHONE, useMedia } from '../components/media'

type Part = { kind: 'guest'; g: Guest } | { kind: 'place'; p: Place } | { kind: 'object'; o: Obj }
type Item = Part | { kind: 'character'; c: CharacterRow } | { kind: 'word'; w: Word }
const PROGRESS = [['new', 'new'], ['learning', 'learning'], ['review', 'in review'], ['mastered', 'mastered']] as const
/** A guest, place or object as a row: its key, name and type, its own card's status, where it opens. */
function partRow(it: Part, L: Labels) {
  const r = it.kind === 'guest' ? it.g : it.kind === 'place' ? it.p : it.o
  const key = it.kind === 'guest' ? it.g.initial : it.kind === 'place' ? it.p.final : it.o.glyph
  const name = it.kind === 'object' ? it.o.meaning : it.kind === 'guest' ? it.g.name : it.p.name
  const href = it.kind === 'place' ? `/places/${it.p.id}` : `/library/${it.kind}s?open=${r.id}`
  return { id: r.id, key, name, type: L.t(it.kind), status: itemStatus(r), href }
}


const WORD_STATUS: Record<string, string> = { locked: 'Locked', new: 'New', learning: 'Learning', review: 'In review', mastered: 'Mastered', suspended: 'Suspended' }

function LevelList({ levels, items, L, goTo }: { levels: LevelRow[]; items: Map<number, Item[]>; L: Labels; goTo?: number | null }) {
  const fold = useFoldState(null, () => levels.filter((r) => r.due_now === 0 && r.number !== goTo).map((r) => String(r.number)))
  // ?level=n (the palette's "Go to Level n"): that level open, its header at the top and focused
  useEffect(() => {
    if (goTo == null || !levels.some((r) => r.number === goTo)) return
    if (!fold.isOpen(String(goTo))) fold.toggle(String(goTo))
    const f = window.requestAnimationFrame(() => {
      const head = document.querySelector<HTMLElement>(`.glist-head[data-group="${goTo}"] .glist-toggle`)
      head?.scrollIntoView?.({ block: 'start' })
      head?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(f)
  }, [goTo]) // eslint-disable-line react-hooks/exhaustive-deps
  const groups: ListGroup<Item>[] = useMemo(() => levels.map((r) => ({
    key: String(r.number),
    label: `Level ${r.number}`,
    count: r.characters,
    rows: items.get(r.number) ?? [],
    progress: { value: r.mastered, total: r.characters, label: `${r.mastered} of ${plural(r.characters, 'character')} mastered` },
    extra: r.due_now > 0
      ? <button type="button" className="btn small primary" title={`${plural(r.due_now, 'card')} due in level ${r.number} (R)`}
                onClick={() => startReview({ mode: 'due', level: r.number })}>Review {formatNumber(r.due_now)}</button>
      : <span className="muted tiny up-to-date">Up to date</span>,
    onHeaderKey: (e) => {
      if (matches(e, 'levelReview') && r.due_now > 0) {
        startReview({ mode: 'due', level: r.number })
        return true
      }
      return false
    },
  })), [levels, items, L])
  return (
    <GroupedList label="Levels" groups={groups} grouped fold={fold}
      columns={[
        { key: 'hanzi', width: '5.5rem' }, { key: 'keyword', width: 'minmax(8rem, 1.4fr)' }, { key: 'pinyin', width: 'minmax(6rem, 1fr)' },
        { key: 'kind', width: '5.5rem' }, { key: 'status', width: 'var(--col-status)' },
      ]} statusLabels={[...new Set([...STATUS.map(([, l]) => l), ...Object.values(WORD_STATUS), ...ITEM_STATUS.map(([, l]) => l)])]}
      rowKey={(it) => (it.kind === 'character' ? `c${it.c.id}` : it.kind === 'word' ? `w${it.w.id}` : `${it.kind[0]}${partRow(it, L).id}`)}
      href={(it) => (it.kind === 'character' ? `/characters/${it.c.id}` : it.kind === 'word' ? `/words/${it.w.id}` : partRow(it, L).href)}
      renderRow={(it) => {
        if (it.kind === 'guest' || it.kind === 'place' || it.kind === 'object') {
          const r = partRow(it, L)
          return (
            <>
              <span className={`cell-hanzi${it.kind === 'object' ? '' : ' cell-key'}`} lang={it.kind === 'object' ? 'zh-CN' : undefined}>{r.key}</span>
              <span className="cell-main">{r.name ?? <span className="muted">no name</span>}</span>
              <span />
              <span className="cell-num">{r.type}</span>
              <span className="cell-status"><StatusChip status={r.status} label={itemStatusLabel(r.status)} /></span>
            </>
          )
        }
        return it.kind === 'character'
        ? (
          <>
            <span className="cell-hanzi" lang="zh-CN">{it.c.hanzi}</span>
            <span className="cell-main">{it.c.keyword ?? <span className="muted">no keyword</span>}</span>
            <span className="cell-pinyin">{it.c.pinyin}</span>
            <span />
            <span className="cell-status"><StatusChip status={it.c.status} label={statusLabel(it.c.status)} /></span>
          </>
        ) : (
          <>
            <span className="cell-hanzi" lang="zh-CN">{it.w.text}</span>
            <span className="cell-main">{it.w.meaning}</span>
            <span className="cell-pinyin">{it.w.pinyin}</span>
            <span className="cell-num">{L.t('word')}</span>
            <span className="cell-status"><StatusChip status={it.w.status} label={WORD_STATUS[it.w.status] ?? it.w.status} /></span>
          </>
        )
      }} />
  )
}

export default function LevelsPage({ params }: { params?: URLSearchParams }) {
  const goTo = Number(params?.get('level')) || null
  const L = useLabels()
  const phone = useMedia(PHONE)
  const [rows, setRows] = useState<LevelRow[] | null>(() => peek('/api/levels'))
  const [chars, setChars] = useState<CharacterRow[] | null>(() => peek('/api/content/characters'))
  const [words, setWords] = useState<Word[] | null>(() => peek('/api/content/words'))
  const [guests, setGuests] = useState<Guest[]>(() => peek('/api/content/guests') ?? [])
  const [places, setPlaces] = useState<Place[]>(() => peek('/api/content/places') ?? [])
  const [objects, setObjects] = useState<Obj[]>(() => peek('/api/content/objects') ?? [])
  const [err, setErr] = useState('')
  const load = useCallback(() => {
    api.get<LevelRow[]>('/api/levels').then(setRows).catch((e) => setErr(e.message))
    api.get<CharacterRow[]>('/api/content/characters').then(setChars).catch((e) => setErr(e.message))
    api.get<Word[]>('/api/content/words').then(setWords).catch(() => setWords([]))
    api.get<Guest[]>('/api/content/guests').then(setGuests).catch(() => {})
    api.get<Place[]>('/api/content/places').then(setPlaces).catch(() => {})
    api.get<Obj[]>('/api/content/objects').then(setObjects).catch(() => {})
  }, [])
  useEffect(load, [load])
  const items = useMemo(() => {
    const m = new Map<number, Item[]>()
    const push = (l: number, it: Item) => { const list = m.get(l); if (list) list.push(it); else m.set(l, [it]) }
    // learning order: guests, places, objects, characters, words (a part without a level yet is in none)
    for (const g of guests) if (g.level_effective != null) push(g.level_effective, { kind: 'guest', g })
    for (const p of places) if (p.level_effective != null) push(p.level_effective, { kind: 'place', p })
    for (const o of objects) if (o.level_effective != null) push(o.level_effective, { kind: 'object', o })
    for (const c of chars ?? []) push(c.level, { kind: 'character', c })
    for (const w of words ?? []) push(w.level, { kind: 'word', w })
    return m
  }, [chars, words, guests, places, objects])

  if (err) return <div className="page"><p className="error">{err}</p></div>
  if (!rows || !chars || !words) return <PageSkeleton title="Levels" />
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
        <EmptyState title="No levels yet">They appear when you add or import characters.</EmptyState>
      ) : (
        <>
          <Disclosure title="Review a range of levels" className="scope-details">
            <ScopePicker levels={rows.map((r) => r.number)} />
          </Disclosure>
          <LevelList levels={rows} items={items} L={L} goTo={goTo} />
          <p className="legend tiny muted">
            {PROGRESS.map(([key, label]) => <span key={key} className={`st-${key}`}><span className="st-dot" aria-hidden="true" /> {label}</span>)}
            <span>Mastered: in review with an interval of at least the days set in Settings.</span>
          </p>
        </>
      )}
    </div>
  )
}
