/* Levels: one group per level on the shared list. The header: Level N, characters, mastered bar, a
   "Review N" button (N = cards due in the level; "Up to date" when none). Inside an open level: a summary row
   of the card kinds (new / learning / in review / mastered), then its characters, then its words.
   Levels with nothing due start folded; the current level starts open and in view. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, peek, KINDS, type CharacterRow, type Kind, type LevelRow, type Word } from '../api'
import EmptyState from '../components/EmptyState'
import { PageSkeleton } from '../components/Skeleton'
import GroupedList, { Disclosure, StatusChip, type ListGroup } from '../components/GroupedList'
import { formatNumber, plural } from '../format'
import { useFoldState } from '../listState'
import { useLabels, type Labels } from '../settings'
import { STATUS, statusLabel } from './Characters'
import { ScopePicker, startReview } from './Dashboard'

type Item = { kind: 'character'; c: CharacterRow } | { kind: 'word'; w: Word }
const PROGRESS = [['new', 'new'], ['learning', 'learning'], ['review', 'in review'], ['mastered', 'mastered']] as const

/** The lowest level that still has a character not mastered. */
export function currentLevel(rows: LevelRow[]): number | null {
  const open = rows.filter((r) => r.characters > r.mastered).map((r) => r.number)
  return open.length ? Math.min(...open) : null
}

function KindChips({ r, L }: { r: LevelRow; L: Labels }) {
  const kinds = KINDS.filter((k) => r.by_kind[k]?.cards_total)
  if (!kinds.length) return <span className="muted">No cards</span>
  return (
    <div className="kind-chips" aria-label={`Card kinds in level ${r.number}`}>
      {kinds.map((k: Kind) => {
        const p = r.by_kind[k]!.progress ?? { new: 0, learning: 0, review: 0, mastered: 0 }
        const text = PROGRESS.map(([key, label]) => `${p[key]} ${label}`).join(', ')
        return (
          <span key={k} className="kind-chip" title={`${L.kind(k)}: ${text}`} aria-label={`${L.kind(k)}: ${text}`}>
            <b>{L.kind(k)}</b>
            {PROGRESS.map(([key]) => (
              <span key={key} className={`kc-n st-${key}`}><span className="st-dot" aria-hidden="true" />{p[key]}</span>
            ))}
          </span>
        )
      })}
    </div>
  )
}

const WORD_STATUS: Record<string, string> = { locked: 'Locked', new: 'New', learning: 'Learning', review: 'In review', suspended: 'Suspended' }

function LevelList({ levels, items, L }: { levels: LevelRow[]; items: Map<number, Item[]>; L: Labels }) {
  const current = currentLevel(levels)
  const fold = useFoldState(null, () => levels.filter((r) => r.due_today === 0 && r.number !== current).map((r) => String(r.number)))
  const groups: ListGroup<Item>[] = useMemo(() => levels.map((r) => ({
    key: String(r.number),
    label: <>Level {r.number}{r.number === current && <span className="current-tag">current</span>}</>,
    count: r.characters,
    rows: items.get(r.number) ?? [],
    progress: { value: r.mastered, total: r.characters, label: `${r.mastered} of ${plural(r.characters, 'character')} mastered` },
    extra: r.due_today > 0
      ? <button type="button" className="btn small primary" title={`${plural(r.due_today, 'card')} due in level ${r.number} (R)`}
                onClick={() => startReview({ mode: 'due', level: r.number })}>Review {formatNumber(r.due_today)}</button>
      : <span className="muted tiny up-to-date">Up to date</span>,
    summary: <KindChips r={r} L={L} />,
    onHeaderKey: (e) => {
      if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey && r.due_today > 0) {
        startReview({ mode: 'due', level: r.number })
        return true
      }
      return false
    },
  })), [levels, items, current, L])
  return (
    // the current level starts open, but the page is not scrolled to it: Levels opens at the top
    <GroupedList label="Levels" groups={groups} grouped fold={fold}
      columns={[
        { key: 'hanzi', width: '5.5rem' }, { key: 'keyword', width: 'minmax(8rem, 1.4fr)' }, { key: 'pinyin', width: 'minmax(6rem, 1fr)' },
        { key: 'kind', width: '4.5rem' }, { key: 'status', width: 'var(--col-status)' },
      ]} statusLabels={[...new Set([...STATUS.map(([, l]) => l), ...Object.values(WORD_STATUS)])]}
      rowKey={(it) => (it.kind === 'character' ? `c${it.c.id}` : `w${it.w.id}`)}
      href={(it) => (it.kind === 'character' ? `/characters/${it.c.id}` : `/words/${it.w.id}`)}
      renderRow={(it) => (it.kind === 'character'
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
        ))} />
  )
}

export default function LevelsPage() {
  const L = useLabels()
  const [rows, setRows] = useState<LevelRow[] | null>(() => peek('/api/levels'))
  const [chars, setChars] = useState<CharacterRow[] | null>(() => peek('/api/content/characters'))
  const [words, setWords] = useState<Word[] | null>(() => peek('/api/content/words'))
  const [err, setErr] = useState('')
  const load = useCallback(() => {
    api.get<LevelRow[]>('/api/levels').then(setRows).catch((e) => setErr(e.message))
    api.get<CharacterRow[]>('/api/content/characters').then(setChars).catch((e) => setErr(e.message))
    api.get<Word[]>('/api/content/words').then(setWords).catch(() => setWords([]))
  }, [])
  useEffect(load, [load])
  const items = useMemo(() => {
    const m = new Map<number, Item[]>()
    const push = (l: number, it: Item) => { const list = m.get(l); if (list) list.push(it); else m.set(l, [it]) }
    for (const c of chars ?? []) push(c.level, { kind: 'character', c })
    for (const w of words ?? []) push(w.level, { kind: 'word', w })
    return m
  }, [chars, words])

  if (err) return <div className="page"><p className="error">{err}</p></div>
  if (!rows || !chars || !words) return <PageSkeleton />
  const due = rows.reduce((s, r) => s + r.due_today, 0)
  return (
    <div className="page">
      <header className="lib-head">
        <div className="lib-title">
          <h1>Levels</h1>
          <p className="muted lib-line">
            {plural(rows.length, 'level')}, {plural(due, 'card')} due. Levels are your own numbering; new cards are introduced level by level
            unless that is switched off in Settings.
          </p>
        </div>
      </header>
      {rows.length === 0 ? (
        <EmptyState title="No levels yet">They appear when you add or import characters.</EmptyState>
      ) : (
        <>
          <Disclosure title="Review a range of levels" className="scope-details">
            <ScopePicker levels={rows.map((r) => r.number)} />
          </Disclosure>
          <LevelList levels={rows} items={items} L={L} />
          <p className="legend tiny muted">
            {PROGRESS.map(([key, label]) => <span key={key} className={`st-${key}`}><span className="st-dot" aria-hidden="true" /> {label}</span>)}
            <span>Mastered: in review with an interval of at least the days set in Settings.</span>
          </p>
        </>
      )}
    </div>
  )
}
