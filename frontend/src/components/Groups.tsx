/* Grouping of the card lists (characters, guests, places, objects): by level by default, each group
   with a header that folds it away. */
import { useState, type MouseEvent, type ReactNode } from 'react'
import Icon from './Icon'

export type GroupBy = 'level' | 'category' | 'category-level' | 'level-category' | 'none'
export interface Group<T> { key: string; title: string; rows: T[] }

/** Rows by level, lowest first; rows without a level come last. */
export function byLevel<T>(rows: T[], level: (r: T) => number | null | undefined): Group<T>[] {
  const map = new Map<number | null, T[]>()
  for (const r of rows) {
    const l = level(r) ?? null
    map.set(l, [...(map.get(l) ?? []), r])
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a - b))
    .map(([l, rs]) => ({ key: String(l), title: l === null ? 'No level yet' : `Level ${l}`, rows: rs }))
}

export function useFolded() {
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const toggle = (k: string) => setClosed((c) => { const n = new Set(c); if (n.has(k)) n.delete(k); else n.add(k); return n })
  return { isOpen: (k: string) => !closed.has(k), toggle, setAll: (keys: string[] | null) => setClosed(new Set(keys ?? [])) }
}

export function GroupBySelect({ value, onChange, options }: { value: GroupBy; onChange: (g: GroupBy) => void; options: [GroupBy, string][] }) {
  return (
    <label className="inline-label group-by">Group by
      <select value={value} onChange={(e) => onChange(e.target.value as GroupBy)}>
        {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </label>
  )
}

/** "Fold all / Unfold all" next to the group-by choice. */
export function FoldAll({ groups, folded }: { groups: { key: string }[]; folded: ReturnType<typeof useFolded> }) {
  if (groups.length < 2) return null
  const allClosed = groups.every((g) => !folded.isOpen(g.key))
  return (
    <button type="button" className="btn small ghost" onClick={() => folded.setAll(allClosed ? null : groups.map((g) => g.key))}>
      {allClosed ? 'Unfold all' : 'Fold all'}
    </button>
  )
}

/** A click anywhere on a group's row folds it, except on the row's own buttons, links and fields. */
export function rowToggle(onToggle: () => void) {
  return (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('a, input, select, textarea, button:not(.disclosure)')) return
    if ((e.target as HTMLElement).closest('.disclosure')) return // the button handles its own click
    if (window.getSelection()?.toString()) return
    onToggle()
  }
}

function Toggle({ title, n, open, onToggle }: { title: string; n: number; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="disclosure" aria-expanded={open} onClick={onToggle}>
      <span className={`chev${open ? ' open' : ''}`}><Icon name="chevron-right" size={14} /></span>
      {title} <span className="group-count">{n}</span>
    </button>
  )
}

/** A group header row inside a table. */
export function GroupHeaderRow({ title, n, cols, open, onToggle, sub }: {
  title: string; n: number; cols: number; open: boolean; onToggle: () => void; sub?: boolean
}) {
  return (
    <tr className={sub ? 'group-row sub' : 'group-row'} onClick={rowToggle(onToggle)}>
      <th colSpan={cols} scope="rowgroup"><Toggle title={title} n={n} open={open} onToggle={onToggle} /></th>
    </tr>
  )
}

/** A group heading above a grid (places). */
export function GroupHeading({ title, n, open, onToggle, children }: { title: string; n: number; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="group-section">
      <h2 className="group-heading" onClick={rowToggle(onToggle)}><Toggle title={title} n={n} open={open} onToggle={onToggle} /></h2>
      {open && children}
    </section>
  )
}
