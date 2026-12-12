/* Filters for the guest, place and object lists. The lists are loaded whole, so filtering happens here
   in the browser and is instant. */
import type { ReactNode } from 'react'
import { plural } from '../format'

export type ItemStatus = 'new' | 'learning' | 'review' | 'suspended' | 'attention'

export const ITEM_STATUS: [ItemStatus, string][] = [
  ['new', 'New'], ['learning', 'Learning'], ['review', 'In review'], ['suspended', 'Suspended'], ['attention', 'Needs attention'],
]

interface ItemLike {
  missing: string[]; card_state?: string | null; card_suspended?: number | null; used_by?: number
  level?: number | null; level_effective?: number | null
}

/** The state of an item's own card, as shown in the lists. */
export function itemStatus(r: ItemLike): ItemStatus {
  if (r.missing.length) return 'attention'
  if (r.card_suspended) return 'suspended'
  if (r.card_state === 'learning' || r.card_state === 'relearning') return 'learning'
  if (r.card_state === 'review') return 'review'
  return 'new'
}

export const statusLabel = (s: ItemStatus) => ITEM_STATUS.find(([k]) => k === s)?.[1] ?? s

export function StatusPill({ r }: { r: ItemLike }) {
  const s = itemStatus(r)
  return <span className={`status status-${s}`}>{statusLabel(s)}</span>
}

export interface ItemFilter { q: string; level: string; status: string; used: string; [extra: string]: string }
export const emptyFilter = (extra: string[] = []): ItemFilter =>
  ({ q: '', level: '', status: '', used: '', ...Object.fromEntries(extra.map((k) => [k, ''])) })

/** True when the item passes the common filters; `text` is what the search looks in. */
export function passes(f: ItemFilter, r: ItemLike, text: (string | null | undefined)[]): boolean {
  const q = f.q.trim().toLowerCase()
  if (q && !text.some((t) => (t ?? '').toLowerCase().includes(q))) return false
  if (f.level && String(r.level_effective ?? r.level ?? '') !== f.level) return false
  if (f.status && itemStatus(r) !== f.status) return false
  if (f.used === 'used' && !(r.used_by ?? 0)) return false
  if (f.used === 'unused' && (r.used_by ?? 0)) return false
  return true
}

export function FilterBar({
  f, setF, shown, total, noun, nouns, placeholder, children,
}: {
  f: ItemFilter; setF: (f: ItemFilter) => void; shown: number; total: number; noun: string; nouns: string
  placeholder: string; children?: ReactNode
}) {
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: k === 'level' ? e.target.value.replace(/\D/g, '') : e.target.value })
  const active = Object.values(f).filter((v) => v.trim()).length
  return (
    <div className="filters" role="search" aria-label={`Filter ${nouns}`}>
      <input type="search" className="filter-search" aria-label={`Search ${nouns}`} placeholder={placeholder} value={f.q} onChange={set('q')} />
      <label>Level<input inputMode="numeric" value={f.level} onChange={set('level')} placeholder="Any" /></label>
      <label>Status
        <select value={f.status} onChange={set('status')}>
          <option value="">Any</option>
          {ITEM_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label>Used by characters
        <select value={f.used} onChange={set('used')}>
          <option value="">Any</option>
          <option value="used">Used</option>
          <option value="unused">Not used yet</option>
        </select>
      </label>
      {children}
      <div className="filter-summary">
        <span className="muted">{shown === total ? plural(total, noun, nouns) : `${shown} of ${plural(total, noun, nouns)}`}</span>
        {active > 0 && (
          <button type="button" className="btn small ghost" onClick={() => setF(Object.fromEntries(Object.keys(f).map((k) => [k, ''])) as ItemFilter)}>
            Clear {active > 1 ? `${active} filters` : 'filter'}
          </button>
        )}
      </div>
    </div>
  )
}
