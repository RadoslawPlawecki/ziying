/* Tools shared by the item lists (characters, words, guests, places, objects, levels):
   - the add row: cleared after an item is added, focus back on its first field, a toast with Undo,
     errors under the field that caused them;
   - the highlight of a new (or linked-to) row: accent-soft, fading out, scrolled into view;
   - sorting by level, ascending or descending, remembered per list. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api'
import { showToast } from './Toast'
import type { Group } from './Groups'

// ------------------------------------------------------------------ level sort
export type LevelSort = 'asc' | 'desc'
const SORT_KEY = (list: string) => `ziying-level-sort-${list}`

export function useLevelSort(list: string): [LevelSort, (s: LevelSort) => void, () => void] {
  const [dir, setDir] = useState<LevelSort>(() => {
    try { return window.localStorage?.getItem(SORT_KEY(list)) === 'desc' ? 'desc' : 'asc' } catch { return 'asc' }
  })
  const set = useCallback((s: LevelSort) => {
    setDir(s)
    try { window.localStorage?.setItem(SORT_KEY(list), s) } catch { /* private mode */ }
  }, [list])
  return [dir, set, () => set(dir === 'asc' ? 'desc' : 'asc')]
}

/** Level groups in the chosen direction; "No level yet" always stays last. The rows inside keep their order. */
export function sortLevelGroups<T>(groups: Group<T>[], dir: LevelSort): Group<T>[] {
  if (dir === 'asc') return groups
  const none = groups.filter((g) => g.key === 'null')
  return [...groups.filter((g) => g.key !== 'null').reverse(), ...none]
}

/** Rows by level in the chosen direction, stable: within a level they keep their (lesson) order.
 *  Rows without a level come last either way. */
export function sortByLevel<T>(rows: T[], level: (r: T) => number | null | undefined, dir: LevelSort): T[] {
  const sign = dir === 'asc' ? 1 : -1
  return rows.map((r, i) => ({ r, i, l: level(r) ?? null }))
    .sort((a, b) => (a.l === b.l ? a.i - b.i : a.l === null ? 1 : b.l === null ? -1 : sign * (a.l - b.l)))
    .map((x) => x.r)
}

export function LevelSortSelect({ value, onChange }: { value: LevelSort; onChange: (s: LevelSort) => void }) {
  return (
    <label className="inline-label group-by">Sort
      <select value={value} onChange={(e) => onChange(e.target.value as LevelSort)} aria-label="Sort by level">
        <option value="asc">Level ↑ (1 → last)</option>
        <option value="desc">Level ↓ (last → 1)</option>
      </select>
    </label>
  )
}

/** The Level column header: a click toggles the same sort as the Sort control. */
export function LevelHeader({ dir, onToggle, className }: { dir: LevelSort; onToggle: () => void; className?: string }) {
  return (
    <th className={className} aria-sort={dir === 'asc' ? 'ascending' : 'descending'}>
      <button type="button" className="th-sort" onClick={onToggle}
              title={dir === 'asc' ? 'Sorted by level, 1 first. Click for the last level first' : 'Sorted by level, last first. Click for level 1 first'}>
        Level <span aria-hidden="true">{dir === 'asc' ? '↑' : '↓'}</span>
      </button>
    </th>
  )
}

// ------------------------------------------------------------------ highlight
/** The id of a row to highlight for 1.5 s: a new item, or one a link points to (#/guests?highlight=3).
 *  `ref(id)` goes on the row; the highlighted row is scrolled into view once it is rendered. */
export function useHighlight(ready: boolean) {
  const [id, setId] = useState<number | null>(() => {
    const q = window.location.hash.split('?')[1]
    const v = Number(new URLSearchParams(q ?? '').get('highlight'))
    return Number.isFinite(v) && v > 0 ? v : null
  })
  const [n, setN] = useState(0) // restarts the animation for the same id
  const el = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (id === null || !ready) return
    el.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    const t = window.setTimeout(() => setId(null), 1600)
    return () => window.clearTimeout(t)
  }, [id, n, ready])
  return {
    id,
    flash: (next: number) => { setId(next); setN((x) => x + 1) },
    ref: (rowId: number) => (node: HTMLElement | null) => { if (rowId === id) el.current = node },
    cls: (rowId: number) => (rowId === id ? 'is-new' : ''),
  }
}

// ------------------------------------------------------------------ add row
export type AddErrors<F> = Partial<Record<keyof F | 'form', string>>

/** Which add-row field an API error belongs to: a duplicate key (409 field), a missing field, or the form. */
export function errorField<F extends object>(e: unknown, fields: F, alias: Record<string, keyof F> = {}): AddErrors<F> {
  const msg = (e as Error).message
  if (e instanceof ApiError) {
    const name = e.field ?? e.missing[0] ?? null
    const key = name ? (alias[name] ?? (name in fields ? (name as keyof F) : null)) : null
    const required = `${String(name).charAt(0).toUpperCase()}${String(name).slice(1)} is required`
    if (key) return { [key]: e.field ? msg : (e.problems[0] ?? required) } as AddErrors<F>
  }
  return { form: msg } as AddErrors<F>
}

/** State of an add row. `submit(create)` runs create(values); on success the row is cleared (every field,
 *  the level too), focus goes back to the first field and a toast confirms with Undo for 5 s. On an error the
 *  values stay and the message goes under the field that caused it. */
export function useAddRow<F extends Record<string, string>>(empty: F, opts: {
  alias?: Record<string, keyof F>
  toast: (created: any) => string
  undo: (created: any) => Promise<unknown>
  link?: (created: any) => { label: string; href: string } | undefined
  onAdded?: (created: any) => void
  onUndone?: () => void
}) {
  const [values, setValues] = useState<F>(empty)
  const [errors, setErrors] = useState<AddErrors<F>>({})
  const [busy, setBusy] = useState(false)
  const first = useRef<HTMLInputElement | null>(null)
  const set = (k: keyof F, v: string) => {
    setValues((x) => ({ ...x, [k]: v }))
    setErrors((x) => (x[k] || x.form ? { ...x, [k]: undefined, form: undefined } : x))
  }
  const submit = async (create: (v: F) => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setErrors({})
    try {
      const created = await create(values)
      setValues(empty)
      first.current?.focus()
      opts.onAdded?.(created)
      showToast({
        text: opts.toast(created),
        link: opts.link?.(created),
        ms: 5000,
        action: {
          label: 'Undo',
          run: async () => {
            try { await opts.undo(created); showToast({ text: 'Undone', ms: 2500 }); opts.onUndone?.() }
            catch (e) { showToast({ text: `Could not undo: ${(e as Error).message}`, ms: 5000 }) }
          },
        },
      })
    } catch (e) {
      setErrors(errorField(e, empty, opts.alias))
    } finally {
      setBusy(false)
    }
  }
  /** Props for one input of the row: value, change handler, error state and the message's id. */
  const input = (k: keyof F, label: string) => ({
    value: values[k], 'aria-label': label,
    'aria-invalid': errors[k] ? true : undefined,
    'aria-describedby': errors[k] ? `add-err-${String(k)}` : undefined,
  })
  return { values, set, errors, busy, first, submit, input }
}

/** One field of an add row with its error underneath. */
export function AddField({ error, name, className, children }: { error?: string; name: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`add-field${className ? ` ${className}` : ''}`}>
      {children}
      {error && <div className="field-error" id={`add-err-${name}`} role="alert">{error}</div>}
    </div>
  )
}
