/* The list behind every library page and Levels: sticky group headers (chevron, label, count, an optional
   progress bar and buttons), 40 px rows, instant hover, J/K or ↑/↓ to move, Enter to open, a 2 px focus
   ring. Over 300 rows only the rows on screen are rendered (@tanstack/react-virtual). */
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { typing } from '../keyboard'
import type { FoldState } from '../listState'
import Icon from './Icon'

export interface ListGroup<T> {
  key: string
  label: ReactNode
  count: number
  rows: T[]
  /** e.g. mastered of total, drawn as a thin bar */
  progress?: { value: number; total: number; label: string }
  /** buttons on the right of the header (not part of the fold toggle) */
  extra?: ReactNode
  /** a first row inside the open group that is not an item (the Levels card-kind chips) */
  summary?: ReactNode
  /** keys on the focused header, e.g. R to review the level */
  onHeaderKey?: (e: KeyboardEvent) => boolean
}

type Item<T> = { type: 'header'; g: ListGroup<T> } | { type: 'summary'; g: ListGroup<T> } | { type: 'row'; row: T; g: ListGroup<T> }

export const VIRTUAL_FROM = 300
const HEADER_H = 38
const ROW_H = 40

export default function GroupedList<T>({
  groups, grouped, fold, rowKey, renderRow, href, onOpen, rowClass, label, columns, focusKey, onFocusDone,
}: {
  groups: ListGroup<T>[]
  grouped: boolean
  fold: FoldState
  rowKey: (r: T) => string | number
  renderRow: (r: T) => ReactNode
  /** rows open a page (a link) … */
  href?: (r: T) => string
  /** … or do something here (a dialog) */
  onOpen?: (r: T) => void
  rowClass?: (r: T) => string | undefined
  label: string
  /** grid-template-columns of a row */
  columns: string
  /** a row or group header ("g:<key>") to scroll to and focus once rendered */
  focusKey?: string | null
  onFocusDone?: () => void
}) {
  const items = useMemo<Item<T>[]>(() => {
    const out: Item<T>[] = []
    for (const g of groups) {
      if (grouped) out.push({ type: 'header', g })
      if (!grouped || fold.isOpen(g.key)) {
        if (grouped && g.summary) out.push({ type: 'summary', g })
        for (const row of g.rows) out.push({ type: 'row', row, g })
      }
    }
    return out
  }, [groups, grouped, fold])
  const rowCount = items.filter((i) => i.type === 'row').length
  const virtual = rowCount > VIRTUAL_FROM
  const box = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(-1)
  const keyOf = (it: Item<T>) => (it.type === 'row' ? `r:${rowKey(it.row)}` : it.type === 'header' ? `g:${it.g.key}` : `s:${it.g.key}`)

  // the virtualiser lives in VirtualRows (only mounted over VIRTUAL_FROM rows); it hands itself over here
  const virt = useRef<{ scrollToIndex: (i: number, o: { align: 'auto' | 'start' | 'center' }) => void } | null>(null)
  const v = { scrollToIndex: (i: number, o: { align: 'auto' | 'start' | 'center' }) => virt.current?.scrollToIndex(i, o) }

  const focusIndex = useCallback((i: number) => {
    if (i < 0 || i >= items.length) return
    setActive(i)
    const go = () => (box.current?.querySelector(`[data-idx="${i}"]`) as HTMLElement | null)?.focus({ preventScroll: false })
    if (virtual) { v.scrollToIndex(i, { align: 'auto' }); window.requestAnimationFrame(() => window.requestAnimationFrame(go)) }
    else go()
  }, [items.length, virtual, v])

  // J/K anywhere on the page (not while typing); ↑/↓ once focus is inside the list
  useEffect(() => {
    const on = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return
      const inside = box.current?.contains(document.activeElement)
      const k = e.key
      const down = k === 'j' || (inside && k === 'ArrowDown')
      const up = k === 'k' || (inside && k === 'ArrowUp')
      if (!down && !up) return
      const focusable = (i: number) => items[i] && items[i].type !== 'summary'
      let i = active < 0 || !inside ? (down ? -1 : items.length) : active
      do { i += down ? 1 : -1 } while (i >= 0 && i < items.length && !focusable(i))
      if (i < 0 || i >= items.length) return
      e.preventDefault()
      focusIndex(i)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [items, active, focusIndex])

  // a requested row (a new item, a linked one) or group (the current level): scrolled into view and marked,
  // without taking focus (after adding, focus stays in the add row)
  const [flash, setFlash] = useState<string | null>(null)
  useEffect(() => {
    if (!focusKey) return
    const i = items.findIndex((it) => keyOf(it) === focusKey)
    if (i < 0) return
    setActive(i)
    if (focusKey.startsWith('r:')) setFlash(focusKey)
    if (virtual) v.scrollToIndex(i, { align: focusKey.startsWith('g:') ? 'start' : 'center' })
    window.requestAnimationFrame(() => {
      const el = box.current?.querySelector(`[data-idx="${i}"]`) as HTMLElement | null
      el?.scrollIntoView?.({ block: focusKey.startsWith('g:') ? 'start' : 'center' })
      onFocusDone?.()
    })
  }, [focusKey, items]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!flash) return
    const t = window.setTimeout(() => setFlash(null), 1600)
    return () => window.clearTimeout(t)
  }, [flash])

  const render = (it: Item<T>, i: number, style?: CSSProperties, measure?: (el: Element | null) => void) => {
    const tab = i === active || (active < 0 && i === 0) ? 0 : -1
    if (it.type === 'header') {
      const g = it.g
      const open = fold.isOpen(g.key)
      return (
        <div key={keyOf(it)} className="glist-head" role="row" style={style} ref={measure} data-index={i}>
          <button type="button" className="glist-toggle" data-idx={i >= 0 ? i : undefined} tabIndex={i >= 0 ? tab : -1} aria-expanded={open}
                  onFocus={() => setActive(i)} onClick={() => fold.toggle(g.key)}
                  onKeyDown={(e) => { if (g.onHeaderKey?.(e)) e.preventDefault() }}>
            <span className={`chev${open ? ' open' : ''}`}><Icon name="chevron-right" size={14} /></span>
            <span className="glist-label">{g.label}</span>
            <span className="glist-count">{g.count}</span>
            {g.progress && g.progress.total > 0 && (
              <span className="glist-progress" role="img" aria-label={g.progress.label} title={g.progress.label}>
                <span style={{ width: `${Math.round((100 * g.progress.value) / g.progress.total)}%` }} />
              </span>
            )}
          </button>
          {g.extra && <div className="glist-extra">{g.extra}</div>}
        </div>
      )
    }
    if (it.type === 'summary') {
      return <div key={keyOf(it)} className="glist-summary" role="row" style={style} ref={measure} data-index={i}>{it.g.summary}</div>
    }
    const r = it.row
    const cls = ['glist-row', rowClass?.(r), flash === keyOf(it) ? 'is-new' : ''].filter(Boolean).join(' ')
    const common = {
      'data-idx': i, tabIndex: tab, className: cls, role: 'row', onFocus: () => setActive(i),
      style: { ...style, gridTemplateColumns: columns }, ref: measure as never, 'data-index': i,
    }
    return href
      ? <a key={keyOf(it)} href={`#${href(r)}`} {...common}>{renderRow(r)}</a>
      : <div key={keyOf(it)} {...common} onClick={() => onOpen?.(r)}
             onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen?.(r) } }}>{renderRow(r)}</div>
  }

  if (!virtual) {
    return <div className="glist" role="grid" aria-label={label} ref={box}>{items.map((it, i) => render(it, i))}</div>
  }
  return (
    <div className="glist virtual" role="grid" aria-label={label} ref={box} aria-rowcount={items.length}>
      <VirtualRows items={items} grouped={grouped} box={box} render={render} handle={virt} />
    </div>
  )
}

function VirtualRows<T>({ items, grouped, box, render, handle }: {
  items: Item<T>[]; grouped: boolean; box: React.RefObject<HTMLDivElement | null>
  render: (it: Item<T>, i: number, style?: CSSProperties, measure?: (el: Element | null) => void) => ReactNode
  handle: React.MutableRefObject<{ scrollToIndex: (i: number, o: { align: 'auto' | 'start' | 'center' }) => void } | null>
}) {
  const [margin, setMargin] = useState(0)
  useLayoutEffect(() => { if (box.current) setMargin(box.current.getBoundingClientRect().top + window.scrollY) }, [box, items.length])
  const v = useWindowVirtualizer({
    count: items.length,
    estimateSize: (i) => (items[i]?.type === 'header' ? HEADER_H : items[i]?.type === 'summary' ? 48 : ROW_H),
    overscan: 14,
    scrollMargin: margin,
  })
  useEffect(() => { handle.current = v; return () => { handle.current = null } }, [v, handle])
  const vis = v.getVirtualItems()
  // the header of the group at the top of the screen stays visible above the absolutely placed rows
  const top = vis.find((x) => x.start + x.size > window.scrollY) ?? vis[0]
  const stickyGroup = grouped && top ? items[top.index]?.g : null
  return (
    <>
      {stickyGroup && items[top.index]?.type !== 'header' && (
        <div className="glist-sticky" aria-hidden="true">{render({ type: 'header', g: stickyGroup }, -1)}</div>
      )}
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {vis.map((x) => render(items[x.index], x.index, {
          position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${x.start - margin}px)`,
        }, v.measureElement))}
      </div>
    </>
  )
}

/** A small status chip: a dot in the rating colour and the label (new: an empty dot). */
export function StatusChip({ status, label, title }: { status: string; label: string; title?: string }) {
  return <span className={`st-chip st-${status}`} title={title}><span className="st-dot" aria-hidden="true" />{label}</span>
}
