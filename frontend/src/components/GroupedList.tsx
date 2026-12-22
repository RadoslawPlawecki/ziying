/* The list behind every library page and Levels: sticky group headers (chevron, label, count, an optional
   progress bar and buttons), 40 px rows, instant hover, J/K or ↑/↓ to move, Enter to open, a 2 px focus
   ring. Opening or closing a group slides its rows (FoldBody); over 300 rows only the rows on screen are
   rendered (@tanstack/react-virtual), without the slide. */
import { matches } from '../shortcuts'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { typing } from '../keyboard'
import { prefersReducedMotion } from '../motion'
import type { FoldState } from '../listState'
import Icon from './Icon'
import { PHONE, useMedia } from './media'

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

/** One column of the list: its grid track and header label. The header and every row share one template, so
 *  the meta columns line up; `hideBelow` drops a lower-priority column when the list is narrower (px). */
export interface Column {
  key: string
  width: string | ((show: (key: string) => boolean) => string)
  label?: string
  hideBelow?: number
  /** a column that only switches content on and off (no track of its own) */
  virtual?: boolean
}

/** Status cells are as wide as the widest status chip of the list (measured once the font is in). */
function useStatusWidth(labels: string[] | undefined) {
  const ruler = useRef<HTMLDivElement>(null)
  const [w, setW] = useState<number | null>(null)
  const key = labels?.join('|') ?? ''
  useLayoutEffect(() => {
    const measure = () => {
      const chips = ruler.current ? [...ruler.current.children] as HTMLElement[] : []
      const max = Math.max(0, ...chips.map((c) => c.getBoundingClientRect().width))
      if (max > 0) setW(Math.ceil(max))
    }
    measure()
    document.fonts?.ready.then(measure).catch(() => {})
  }, [key])
  const node = labels?.length
    ? <div className="col-ruler" aria-hidden="true" ref={ruler}>{labels.map((l) => <span key={l} className="st-chip"><span className="st-dot" />{l}</span>)}</div>
    : null
  return [node, w] as const
}

/** The list's own width, followed (null where it cannot be measured: all columns show). */
function useBoxWidth(box: React.RefObject<HTMLElement | null>) {
  const [w, setW] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [box])
  return w
}

type Item<T> = { type: 'header'; g: ListGroup<T> } | { type: 'summary'; g: ListGroup<T> } | { type: 'row'; row: T; g: ListGroup<T> }

export const VIRTUAL_FROM = 300
/** Groups with more rows than this fade their rows in instead of sliding open, so long lists stay quick. */
export const SLIDE_UP_TO = 100
export const FOLD_MS = 180
const HEADER_H = 38
const ROW_H = 40

export default function GroupedList<T>({
  groups, grouped, fold, rowKey, renderRow, href, onOpen, rowClass, label, columns, focusKey, onFocusDone, statusLabels, onActive, selected,
}: {
  groups: ListGroup<T>[]
  grouped: boolean
  fold: FoldState
  rowKey: (r: T) => string | number
  /** the cells of a row, in column order; `show` says whether a column is shown */
  renderRow: (r: T, show: (key: string) => boolean) => ReactNode
  /** rows open a page (a link) … */
  href?: (r: T) => string
  /** … or do something here (a dialog) */
  onOpen?: (r: T) => void
  rowClass?: (r: T) => string | undefined
  label: string
  /** the columns, shared by the header and every row */
  columns: Column[]
  /** every status label the list can show: the status column is as wide as the widest */
  statusLabels?: string[]
  /** told which row has the list's focus (J/K, a click, Tab); null for a header */
  onActive?: (r: T | null) => void
  /** the row shown in the peek panel (marked) */
  selected?: string | number | null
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
  const width = useBoxWidth(box)
  const [ruler, statusW] = useStatusWidth(statusLabels)
  // a phone (under 760 px) keeps the item itself (the first two columns) and its Status; the rest is in the peek
  // panel or the item's page. The list's own width cannot decide this there: too wide a list widens the page
  const phone = useMedia(PHONE)
  const tracks = columns.filter((c) => !c.virtual)
  const visible = phone
    ? columns.filter((c) => !c.virtual && (tracks.indexOf(c) < 2 || c.key === 'status'))
    : columns.filter((c) => !c.hideBelow || width == null || width >= c.hideBelow)
  const show = (key: string) => visible.some((c) => c.key === key)
  const template = visible.filter((c) => !c.virtual).map((c) => (typeof c.width === 'function' ? c.width(show) : c.width)).join(' ')
  const boxStyle = statusW ? ({ '--col-status': `${statusW}px` } as CSSProperties) : undefined
  const colHead = visible.some((c) => c.label) ? (
    <div className={`glist-colhead${grouped ? ' grouped' : ''}`} role="row" style={{ gridTemplateColumns: template }}>
      {visible.filter((c) => !c.virtual).map((c) => <span key={c.key} role="columnheader" className={`colhead-${c.key}`}>{c.label ?? ''}</span>)}
    </div>
  ) : null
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

  useEffect(() => {
    const it = items[active]
    onActive?.(it && it.type === 'row' ? it.row : null)
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  // J/K anywhere on the page (not while typing); ↑/↓ once focus is inside the list
  useEffect(() => {
    const on = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return
      const inside = box.current?.contains(document.activeElement)
      const k = e.key
      const down = matches(e, 'listDown') || (inside && k === 'ArrowDown')
      const up = matches(e, 'listUp') || (inside && k === 'ArrowUp')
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

  // a requested row (a new item, a linked one) or group: scrolled into view and marked, without taking focus
  const [flash, setFlash] = useState<string | null>(null)
  useEffect(() => {
    if (!focusKey) return
    const i = items.findIndex((it) => keyOf(it) === focusKey)
    if (i < 0) {
      // in a folded group: open it, then this runs again with its rows
      const g = grouped && groups.find((x) => !fold.isOpen(x.key) && x.rows.some((r) => `r:${rowKey(r)}` === focusKey))
      if (g) fold.toggle(g.key)
      return
    }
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
        <div key={keyOf(it)} className="glist-head" role="row" style={style} ref={measure} data-index={i} data-group={g.key}>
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
    const cls = ['glist-row', rowClass?.(r), flash === keyOf(it) ? 'is-new' : '', selected != null && selected === rowKey(r) ? 'is-selected' : ''].filter(Boolean).join(' ')
    const common = {
      'data-key': keyOf(it), 'aria-selected': selected != null ? selected === rowKey(r) : undefined,
      'data-idx': i >= 0 ? i : undefined, tabIndex: i >= 0 ? tab : -1, className: cls, role: 'row', onFocus: () => setActive(i),
      style: { ...style, gridTemplateColumns: template }, ref: measure as never, 'data-index': i,
    }
    return href
      ? <a key={keyOf(it)} href={`#${href(r)}`} {...common}>{renderRow(r, show)}</a>
      : <div key={keyOf(it)} {...common} onClick={() => onOpen?.(r)}
             onKeyDown={(e) => { if (matches(e, 'listOpen') || e.key === ' ') { e.preventDefault(); onOpen?.(r) } }}>{renderRow(r, show)}</div>
  }

  if (!virtual && !grouped) {
    return <div className="glist" role="grid" aria-label={label} ref={box} style={boxStyle}>{ruler}{colHead}{items.map((it, i) => render(it, i))}</div>
  }
  if (!virtual) {
    const index = new Map(items.map((it, i) => [keyOf(it), i]))
    const at = (it: Item<T>) => index.get(keyOf(it)) ?? -1
    return (
      <div className="glist" role="grid" aria-label={label} ref={box} style={boxStyle}>
        {ruler}{colHead}
        {groups.map((g) => {
          const head: Item<T> = { type: 'header', g }
          const open = fold.isOpen(g.key)
          return (
            <div key={g.key} className="glist-group" role="rowgroup">
              {render(head, at(head))}
              <FoldBody open={open} big={g.rows.length > SLIDE_UP_TO}>
                {() => <>
                  {g.summary && render({ type: 'summary', g }, at({ type: 'summary', g }))}
                  {g.rows.map((row) => { const it: Item<T> = { type: 'row', row, g }; return render(it, open ? at(it) : -1) })}
                </>}
              </FoldBody>
            </div>
          )
        })}
      </div>
    )
  }
  return (
    <div className="glist virtual" role="grid" aria-label={label} ref={box} aria-rowcount={items.length} style={boxStyle}>
      {ruler}{colHead}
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

/** The rows of a group: they slide open and shut (grid-template-rows 0fr → 1fr, 180 ms, ease-out); a long group
 *  (`big`) fades its rows in instead. Closed, the rows are not rendered (kept only while they slide shut).
 *  At once when reduced motion is asked for. */
export function FoldBody({ open, big = false, children }: { open: boolean; big?: boolean; children: () => ReactNode }) {
  const [mounted, setMounted] = useState(open)
  const [shown, setShown] = useState(open)
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return }
    const still = prefersReducedMotion()
    if (open) {
      setMounted(true)
      if (still || big) { setShown(true); return }
      const f = window.requestAnimationFrame(() => window.requestAnimationFrame(() => setShown(true)))
      return () => window.cancelAnimationFrame(f)
    }
    setShown(false)
    if (still || big) { setMounted(false); return }
    const t = window.setTimeout(() => setMounted(false), FOLD_MS)
    return () => window.clearTimeout(t)
  }, [open, big])
  return (
    <div className={`fold-body${shown ? ' open' : ''}${big ? ' big' : ''}`} inert={!open || undefined}>
      <div className="fold-inner">{mounted && children()}</div>
    </div>
  )
}

/** A disclosure (a button with a chevron, then content that slides open) used where a <details> was. */
export function Disclosure({ title, children, className, initial = false }: { title: ReactNode; children: ReactNode; className?: string; initial?: boolean }) {
  const [open, setOpen] = useState(initial)
  return (
    <div className={`disclosure ${className ?? ''}`}>
      <button type="button" className="disclosure-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className={`chev${open ? ' open' : ''}`}><Icon name="chevron-right" size={14} /></span>{title}
      </button>
      <FoldBody open={open}>{() => <div className="disclosure-body">{children}</div>}</FoldBody>
    </div>
  )
}

/** A small status chip: a dot in the rating colour and the label (new: an empty dot). */
export function StatusChip({ status, label, title }: { status: string; label: string; title?: string }) {
  return <span className={`st-chip st-${status}`} title={title}><span className="st-dot" aria-hidden="true" />{label}</span>
}
