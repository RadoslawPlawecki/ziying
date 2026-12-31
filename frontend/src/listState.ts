/* A library list's view: search, filters, grouping, sort and visible columns, kept in the address
   (#/library/characters?level=3&tone=2&group=level&sort=pinyin&dir=desc), so reloading or sharing the link
   shows the same list. Defaults are left out of the address. Fold state is kept per page in localStorage. */
import { useCallback, useEffect, useRef, useState } from 'react'

export type Dir = 'asc' | 'desc'
export interface ListView {
  q: string
  filters: Record<string, string>
  group: string
  sort: string
  dir: Dir
  /** visible optional columns; null = the page's default */
  cols: string[] | null
}
export interface ViewDefaults {
  group: string
  sort: string
  dir?: Dir
  /** columns that joined the default later: an address saved before that has them too, and hiding one is written as "-hsk" */
  added?: string[]
}

const RESERVED = new Set(['q', 'group', 'sort', 'dir', 'cols', 'open', 'highlight'])

const colsFrom = (saved: string[], added: string[]) => [
  ...saved.filter((c) => !c.startsWith('-')),
  ...added.filter((c) => !saved.includes(c) && !saved.includes(`-${c}`)),
]

export function viewFromParams(params: URLSearchParams, filterKeys: string[], d: ViewDefaults): ListView {
  const filters: Record<string, string> = {}
  for (const k of filterKeys) {
    const v = params.get(k)
    if (v) filters[k] = v
  }
  const cols = params.get('cols')
  return {
    q: params.get('q') ?? '',
    filters,
    group: params.get('group') ?? d.group,
    sort: params.get('sort') ?? d.sort,
    dir: params.get('dir') === 'desc' ? 'desc' : params.get('dir') === 'asc' ? 'asc' : (d.dir ?? 'asc'),
    cols: cols === null ? null : colsFrom(cols.split(',').filter(Boolean), d.added ?? []),
  }
}

export function viewToQuery(v: ListView, d: ViewDefaults): string {
  const p = new URLSearchParams()
  if (v.q.trim()) p.set('q', v.q.trim())
  for (const [k, val] of Object.entries(v.filters)) if (val && !RESERVED.has(k)) p.set(k, val)
  if (v.group !== d.group) p.set('group', v.group)
  if (v.sort !== d.sort) p.set('sort', v.sort)
  if (v.dir !== (d.dir ?? 'asc')) p.set('dir', v.dir)
  if (v.cols) p.set('cols', [...v.cols, ...(d.added ?? []).filter((c) => !v.cols!.includes(c)).map((c) => `-${c}`)].join(','))
  return p.toString()
}

/** The view of the list at `base` (#/library/characters). Changing it rewrites the address without a new
 *  history entry; following a link to the same page with another query resets it. */
export function useListView(base: string, params: URLSearchParams, filterKeys: string[], d: ViewDefaults) {
  const [view, setViewState] = useState<ListView>(() => viewFromParams(params, filterKeys, d))
  const written = useRef<string>(viewToQuery(view, d))
  const incoming = viewToQuery(viewFromParams(params, filterKeys, d), d)
  useEffect(() => {
    if (incoming !== written.current) {
      written.current = incoming
      setViewState(viewFromParams(params, filterKeys, d))
    }
  }, [incoming]) // eslint-disable-line react-hooks/exhaustive-deps

  const setView = useCallback(
    (patch: Partial<ListView> | ((v: ListView) => ListView)) => {
      setViewState((v) => {
        const next = typeof patch === 'function' ? patch(v) : { ...v, ...patch }
        const q = viewToQuery(next, d)
        written.current = q
        // keep any one-off keys (open=, highlight=) out of the rewritten address
        window.history?.replaceState?.(window.history.state, '', `#${base}${q ? `?${q}` : ''}`)
        return next
      })
    },
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `d` is the page's own constant
    [base],
  )
  return [view, setView] as const
}

/** Which groups are folded, remembered per page (and per grouping). `initial` is used when nothing is stored. */
export function useFoldState(storeKey: string | null, initial: () => string[] = () => []) {
  const read = (): Set<string> => {
    if (storeKey) {
      try {
        const raw = window.localStorage?.getItem(`ziying-fold-${storeKey}`)
        if (raw) return new Set(JSON.parse(raw) as string[])
      } catch {
        /* ignore */
      }
    }
    return new Set(initial())
  }
  const [closed, setClosed] = useState<Set<string>>(read)
  const keyRef = useRef(storeKey)
  useEffect(() => {
    if (keyRef.current !== storeKey) {
      keyRef.current = storeKey
      setClosed(read())
    }
  }, [storeKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const store = (s: Set<string>) => {
    if (!storeKey) return
    try {
      window.localStorage?.setItem(`ziying-fold-${storeKey}`, JSON.stringify([...s]))
    } catch {
      /* private mode */
    }
  }
  const toggle = useCallback(
    (k: string) =>
      setClosed((c) => {
        const n = new Set(c)
        if (n.has(k)) n.delete(k)
        else n.add(k)
        store(n)
        return n
      }),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `store` writes under this key
    [storeKey],
  )
  const setAll = useCallback(
    (keys: string[]) =>
      setClosed(() => {
        const n = new Set(keys)
        store(n)
        return n
      }),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `store` writes under this key
    [storeKey],
  )
  return { isOpen: (k: string) => !closed.has(k), toggle, setAll, closed }
}
export type FoldState = ReturnType<typeof useFoldState>

/** Accent-insensitive text for searching (pinyin without tone marks, any case). */
export const fold = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Does `q` (several words: all must match) occur in any of the texts? Tone digits in pinyin are ignored. */
export function matches(q: string, texts: (string | null | undefined)[]): boolean {
  const words = fold(q)
    .replace(/([a-zü])[1-5]/g, '$1')
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length) return true
  const hay = texts.map(fold).join(' ')
  return words.every((w) => hay.includes(w))
}

/** Compare for sorting: nulls last either way, numbers as numbers, text in the en-GB collation. */
export function compare(a: unknown, b: unknown, dir: Dir): number {
  const s = dir === 'asc' ? 1 : -1
  if (a == null || a === '') return b == null || b === '' ? 0 : 1
  if (b == null || b === '') return -1
  if (typeof a === 'number' && typeof b === 'number') return s * (a - b)
  return s * String(a).localeCompare(String(b), 'en-GB', { sensitivity: 'base' })
}
