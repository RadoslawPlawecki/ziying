/* The head of a library page: the title in the display font, one muted line, one primary button and a ⋯ menu
   for the rare actions. Shared helpers for the five lists sit here too. */
import type { ReactNode } from 'react'
import type { FilterField } from './ListToolbar'
import { MoreMenu } from './ItemActions'

export default function LibraryHeader({ title, line, primary, menu, menuLabel }: {
  title: string; line: ReactNode; primary?: ReactNode; menu?: ReactNode; menuLabel?: string
}) {
  return (
    <header className="lib-head">
      <div className="lib-title">
        <h1>{title}</h1>
        <p className="muted lib-line">{line}</p>
      </div>
      <div className="lib-actions">
        {primary}
        {menu && <MoreMenu label={menuLabel ?? `More actions for ${title.toLowerCase()}`}>{menu}</MoreMenu>}
      </div>
    </header>
  )
}

/** The Level filter: the levels the rows have, in order, and "No level yet" when some have none. */
export function levelField<T>(rows: T[], level: (r: T) => number | null | undefined): FilterField {
  const set = new Set<number>()
  let none = false
  for (const r of rows) {
    const l = level(r)
    if (l == null) none = true
    else set.add(l)
  }
  return {
    key: 'level', label: 'Level',
    values: [...[...set].sort((a, b) => a - b).map((l) => [String(l), String(l)] as [string, string]), ...(none ? [['none', 'No level yet'] as [string, string]] : [])],
  }
}

export const levelPasses = (want: string | undefined, l: number | null | undefined) =>
  !want || (want === 'none' ? l == null : String(l ?? '') === want)

/** Rows split into groups by a key, in the order `order` gives (or first seen). */
export function groupRows<T>(rows: T[], keyOf: (r: T) => string, titleOf: (k: string) => ReactNode, order?: (a: string, b: string) => number) {
  const map = new Map<string, T[]>()
  for (const r of rows) {
    const k = keyOf(r)
    const list = map.get(k)
    if (list) list.push(r)
    else map.set(k, [r])
  }
  const keys = [...map.keys()]
  if (order) keys.sort(order)
  return keys.map((k) => ({ key: k, label: titleOf(k), count: map.get(k)!.length, rows: map.get(k)! }))
}

/** Level group keys: numbers in order (descending when asked), "none" last. */
export const levelOrder = (dir: 'asc' | 'desc') => (a: string, b: string) =>
  a === 'none' ? 1 : b === 'none' ? -1 : (dir === 'asc' ? 1 : -1) * (Number(a) - Number(b))
