/* The list behind every library page and Levels: sticky group headers (chevron, label, count, an optional
   progress bar and buttons), 40 px rows, instant hover, J/K or ↑/↓ to move, Enter to open, a 2 px focus
   ring. Opening or closing a group moves its height over 200 ms (the move curve) while its rows fade, and the
   groups below move with it (FoldBody); over 300 rows only the rows on screen are rendered
   (@tanstack/react-virtual), and a folding group is a spacer of that moving height, its rows on screen fading in
   it. A list of items (`history`) has a clock at the end of each row, which opens the item's history, as H does on the
   focused row; from there it goes on to every other row, in the order shown, from group to group. The first 12 rows fade in, 30 ms apart, the first time the list shows rows; a row asked for (a new item)
   pulses once. In the side panel (`inPanel`: a day's cards) the headings do not fold. */
import { matches } from '../shortcuts'
import { useVirtualizer, useWindowVirtualizer, type VirtualItem } from '@tanstack/react-virtual'
import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { awaitingG, typing } from '../keyboard'
import { animate, stagger } from 'motion/react'
import { EASE_IN_OUT, EASE_OUT, MOTION, prefersReducedMotion, tween } from '../motion'
import { useSettledWidth } from '../layoutMove'
import type { FoldState } from '../listState'
import { dialogOpen } from './DialogFrame'
import HistoryModal, { type Among } from './History'
import Icon from './Icon'
import type { ItemEntity } from './ItemActions'
import { Presence } from './Presence'
import TipButton, { Tipped } from './TipButton'
import { PHONE, useMedia } from './media'
import { pageScrollTop, pageViewHeight, scroller } from '../scroll'

export interface ListGroup<T> {
  key: string
  label: ReactNode
  count: number
  rows: T[]
  /** a thin bar beside the count (Levels: StateBar) */
  progress?: ReactNode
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
  /** the first column's width on a phone, when `width` is a share of a table */
  lead?: string
  /** a column of one layout only: a phone's rows, or the table */
  only?: 'phone' | 'desktop'
}

/** What a row's clock opens: the item, what stands first in its row ("zh-"), its kind ("guest"), and whether a card of it
 *  has been reviewed (unknown counts as yes). */
export interface RowHistory {
  entity: ItemEntity
  id: number
  name: string
  noun: string
  reviewed?: boolean
}

function HistoryButton({ of, onOpen }: { of: RowHistory; onOpen: () => void }) {
  const none = of.reviewed === false
  return (
    <TipButton
      className="row-audio row-history"
      tabIndex={-1}
      off={none}
      describe={none}
      tip={none ? 'Not reviewed yet' : `History of ${of.name}`}
      aria-label={`History of ${of.name}, ${of.noun}`}
      // the row itself (a link, or something to open) stays out of it; the focus comes back here afterwards
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.focus({ preventScroll: true })
        onOpen()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') e.stopPropagation()
      }}
    >
      <Icon name="clock" size={14} />
    </TipButton>
  )
}

/** A phone's row from the cells a page renders: the first cell, then line 1 (the next cell and the Status cell),
 *  line 2 (the other cells that have something to show, wrapping), a chevron: the row opens something. */
function phoneRow(node: ReactNode): ReactNode {
  const top = isValidElement(node) && node.type === Fragment ? (node as ReactElement<{ children?: ReactNode }>).props.children : node
  const cells = Children.toArray(top).filter((c) => !isValidElement(c) || (c as ReactElement<{ children?: ReactNode }>).props.children != null)
  const cls = (c: ReactNode) => (isValidElement(c) ? String((c as ReactElement<{ className?: string }>).props.className ?? '') : '')
  const status = cells.find((c) => cls(c).split(' ').includes('cell-status'))
  const [lead, main, ...details] = cells.filter((c) => c !== status)
  return (
    <>
      {lead}
      <span className="glist-line1">
        {main}
        {status}
      </span>
      {details.length > 0 && <span className="glist-line2">{details}</span>}
      <span className="glist-chev" aria-hidden="true">
        <Icon name="chevron-right" size={16} />
      </span>
    </>
  )
}

/** The columns a phone's row shows on its second line, in order, when the list has them. */
const PHONE_SUB = ['pinyin', 'level', 'due']

/** Status cells are as wide as the widest status chip of the list (measured once the font is in). */
function useStatusWidth(labels: string[] | undefined) {
  const ruler = useRef<HTMLDivElement>(null)
  const [w, setW] = useState<number | null>(null)
  const key = labels?.join('|') ?? ''
  useLayoutEffect(() => {
    const measure = () => {
      const chips = ruler.current ? ([...ruler.current.children] as HTMLElement[]) : []
      const max = Math.max(0, ...chips.map((c) => c.getBoundingClientRect().width))
      if (max > 0) setW(Math.ceil(max))
    }
    measure()
    document.fonts?.ready.then(measure).catch(() => {})
  }, [key])
  const node = labels?.length ? (
    <div className="col-ruler" aria-hidden="true" ref={ruler}>
      {labels.map((l) => (
        <span key={l} className="st-chip">
          <span className="st-dot" />
          {l}
        </span>
      ))}
    </div>
  ) : null
  return [node, w] as const
}

type Item<T> =
  | { type: 'header'; g: ListGroup<T> }
  | { type: 'summary'; g: ListGroup<T> }
  | { type: 'row'; row: T; g: ListGroup<T> }
  | { type: 'spacer'; g: ListGroup<T>; h: number; full: number }

/** A group of a virtual list folding: the spacer in place of its rows, `h` of `full` px high. */
interface Fold {
  key: string
  opening: boolean
  h: number
  full: number
}

export const VIRTUAL_FROM = 300
/** The fold state of a list whose groups are always open (`inPanel`). */
export const ALWAYS_OPEN: FoldState = { closed: new Set(), isOpen: () => true, toggle: () => {}, setAll: () => {} }
const HEADER_H = 38
const ROW_H = 40
const SUMMARY_H = 48

export default function GroupedList<T>({
  groups,
  grouped,
  fold,
  rowKey,
  renderRow,
  href,
  onOpen,
  rowClass,
  label,
  columns: given,
  table = false,
  focusKey,
  onFocusDone,
  statusLabels,
  onActive,
  selected,
  onHover,
  inPanel = false,
  off,
  history,
  entrance = true,
}: {
  /** the first rows fade in one after another when the list first shows; off where the list comes in as a whole (ViewSwap) */
  entrance?: boolean
  groups: ListGroup<T>[]
  grouped: boolean
  fold: FoldState
  rowKey: (r: T) => string | number
  /** the cells of a row, in column order; `show` says whether a column is shown; `clock`: the history button, for the
   *  end of the row (nothing on a phone, where the item's own view has it) */
  renderRow: (r: T, show: (key: string) => boolean, clock: ReactNode) => ReactNode
  /** what the clock opens. The history goes on to the other rows, also those of folded groups; on closing, the row of the last
   *  one has the focus, its group open */
  history?: (r: T) => RowHistory
  /** rows open a page (a link) … */
  href?: (r: T) => string
  /** … or do something here (a dialog) */
  onOpen?: (r: T) => void
  rowClass?: (r: T) => string | undefined
  label: string
  /** the columns, shared by the header and every row */
  columns: Column[]
  /** a library table: the columns are shares of its full width (tableColumns.ts), long text takes up to two lines */
  table?: boolean
  /** every status label the list can show: the status column is as wide as the widest */
  statusLabels?: string[]
  /** told which row has the list's focus (J/K, a click, Tab); null for a header */
  onActive?: (r: T | null) => void
  /** the row shown in the peek panel (marked) */
  selected?: string | number | null
  /** in the side panel: headings that stick but do not fold, one row layout at every width, one grid for the whole
   *  list (`columns` give its tracks, so the first is as wide as the widest cell of all groups), never virtual */
  inPanel?: boolean
  /** a row that opens nothing (its item was deleted) */
  off?: (r: T) => boolean
  /** a row hovered or focused (to load what opening it shows ahead) */
  onHover?: (r: T) => void
  /** a row or group header ("g:<key>") to scroll to and focus once rendered */
  focusKey?: string | null
  onFocusDone?: () => void
}) {
  const allRows = groups.reduce((n, g) => n + g.rows.length, 0)
  // a folding group of a virtual list (in a non-virtual one FoldBody moves it)
  const [folding, setFolding] = useState<Fold | null>(null)
  const items = useMemo<Item<T>[]>(() => {
    const out: Item<T>[] = []
    for (const g of groups) {
      if (grouped) out.push({ type: 'header', g })
      if (grouped && folding?.key === g.key) {
        out.push({ type: 'spacer', g, h: folding.h, full: folding.full })
        continue
      }
      if (!grouped || fold.isOpen(g.key)) {
        if (grouped && g.summary) out.push({ type: 'summary', g })
        for (const row of g.rows) out.push({ type: 'row', row, g })
      }
    }
    return out
  }, [groups, grouped, fold, folding])
  const rowCount = items.filter((i) => i.type === 'row').length
  const virtual = !inPanel && (rowCount > VIRTUAL_FROM || (!!folding && allRows > VIRTUAL_FROM))
  const box = useRef<HTMLDivElement>(null)
  const [, width] = useSettledWidth(box)
  const [ruler, statusW] = useStatusWidth(statusLabels)
  // a phone (under 760 px) has two-line rows (phoneRow): the item (its first column, 48 to 96 px, one width for the
  // list) across both lines, then its main text and the Status dot on the first line, its pinyin, level and due date
  // on the second (PHONE_SUB, 12 px apart, wrapping, never cut short), a chevron at the end; the rest is in the panel
  // or the item's page. The list's own width cannot decide this there: too wide a list widens the page
  const phone = useMedia(PHONE) && !inPanel
  const columns = given.filter((c) => !c.only || (c.only === 'phone') === phone)
  const tracks = columns.filter((c) => !c.virtual)
  const visible = phone
    ? columns.filter((c) => !c.virtual && (tracks.indexOf(c) < 2 || c.key === 'status' || PHONE_SUB.includes(c.key)))
    : columns.filter((c) => !c.hideBelow || width == null || width >= c.hideBelow)
  const show = (key: string) => visible.some((c) => c.key === key)
  const first = tracks[0]?.lead ?? tracks[0]?.width
  // a length only (clamp() takes no minmax() or fr track)
  const lead = typeof first === 'string' && first && !/minmax|fr\b|auto|content/.test(first) ? first : '3rem'
  const template = phone
    ? `clamp(48px, ${lead}, 96px) minmax(0, 1fr) 20px`
    : visible
        .filter((c) => !c.virtual)
        .map((c) => (typeof c.width === 'function' ? c.width(show) : c.width))
        .join(' ')
  // groups with a bar (Levels): the name and the count are as wide as the list's widest, so every bar starts at one x
  const bars = grouped && groups.some((g) => g.progress)
  const widest = (texts: string[]) => texts.reduce((a, b) => (b.length > a.length ? b : a), '')
  const widestLabel = bars ? widest(groups.map((g) => (typeof g.label === 'string' ? g.label : ''))) : undefined
  const widestCount = bars ? widest(groups.map((g) => String(g.count))) : undefined
  const cls = `glist${phone ? ' phone' : ''}${bars ? ' has-bars' : ''}${inPanel ? ' in-panel' : ''}${table && !phone ? ` table${grouped ? ' is-grouped' : ''}` : ''}`
  const boxStyle = inPanel ? { gridTemplateColumns: template } : statusW ? ({ '--col-status': `${statusW}px` } as CSSProperties) : undefined
  const colHead =
    !phone && visible.some((c) => c.label) ? (
      <div className={`glist-colhead${grouped ? ' grouped' : ''}`} role="row" style={{ gridTemplateColumns: template }}>
        {visible
          .filter((c) => !c.virtual)
          .map((c) => (
            <span key={c.key} role="columnheader" className={`colhead-${c.key}`}>
              {c.label ?? ''}
            </span>
          ))}
      </div>
    ) : null
  const [active, setActive] = useState(-1)
  // what J, K and Tab stop at: the rows that open something, and the headings where they fold
  const focusable = (i: number) => {
    const it = items[i]
    return !!it && (it.type === 'row' ? !off?.(it.row) : it.type !== 'summary' && !inPanel)
  }
  const firstStop = items.findIndex((_, i) => focusable(i))
  const keyOf = (it: Item<T>) =>
    it.type === 'row' ? `r:${rowKey(it.row)}` : it.type === 'header' ? `g:${it.g.key}` : it.type === 'spacer' ? `f:${it.g.key}` : `s:${it.g.key}`

  // a virtual list: one group opened or closed moves as a spacer of its rows' height (200 ms, the move curve), so
  // the groups below move with it; then its rows are there, or gone. Several at once (all folded): no motion
  const closedBefore = useRef(fold.closed)
  const foldRun = useRef<{ stop: () => void } | null>(null)
  useLayoutEffect(() => {
    const before = closedBefore.current
    closedBefore.current = fold.closed
    if (before === fold.closed || !grouped || allRows <= VIRTUAL_FROM || prefersReducedMotion()) return
    const changed = groups.filter((g) => before.has(g.key) !== fold.closed.has(g.key))
    if (changed.length !== 1) {
      foldRun.current?.stop()
      setFolding(null)
      return
    }
    const g = changed[0]
    const opening = !fold.closed.has(g.key)
    const full = (g.summary ? SUMMARY_H : 0) + g.rows.length * ROW_H
    const from = folding?.key === g.key ? folding.h : opening ? 0 : full
    const to = opening ? full : 0
    foldRun.current?.stop()
    setFolding({ key: g.key, opening, h: from, full })
    const run = animate(from, to, { ...tween(MOTION.move, EASE_IN_OUT), onUpdate: (h) => setFolding((f) => (f && f.key === g.key ? { ...f, h } : f)) })
    foldRun.current = run
    run.finished.then(
      () => {
        if (foldRun.current === run) {
          foldRun.current = null
          setFolding(null)
        }
      },
      () => {},
    )
  }, [fold.closed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => foldRun.current?.stop(), [])

  // the first time the list shows rows: the first 12 fade in, 30 ms apart (opacity only: virtual rows are placed
  // with a transform)
  const entered = useRef(false)
  useLayoutEffect(() => {
    if (entered.current || rowCount === 0) return
    entered.current = true
    if (prefersReducedMotion() || inPanel || !entrance) return
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('.glist-row') ?? [])].slice(0, MOTION.rowMax)
    if (rows.length) animate(rows, { opacity: [0, 1] }, { ...tween(MOTION.row, EASE_OUT), delay: stagger(MOTION.rowStagger / 1000) })
  }, [rowCount]) // eslint-disable-line react-hooks/exhaustive-deps

  // the virtualiser lives in VirtualRows (only mounted over VIRTUAL_FROM rows); it hands itself over here
  const virt = useRef<{ scrollToIndex: (i: number, o: { align: 'auto' | 'start' | 'center' }) => void } | null>(null)

  const focusIndex = useCallback(
    (i: number) => {
      if (i < 0 || i >= items.length) return
      setActive(i)
      const go = () => (box.current?.querySelector(`[data-idx="${i}"]`) as HTMLElement | null)?.focus({ preventScroll: false })
      if (virtual) {
        virt.current?.scrollToIndex(i, { align: 'auto' })
        window.requestAnimationFrame(() => window.requestAnimationFrame(go))
      } else go()
    },
    [items.length, virtual],
  )

  useEffect(() => {
    const it = items[active]
    onActive?.(it && it.type === 'row' ? it.row : null)
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  // J/K anywhere on the page (not while typing); ↑/↓ once focus is inside the list
  useEffect(() => {
    const on = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e) || awaitingG() || dialogOpen()) return
      const inside = box.current?.contains(document.activeElement)
      const k = e.key
      const down = matches(e, 'listDown') || (inside && k === 'ArrowDown')
      const up = matches(e, 'listUp') || (inside && k === 'ArrowUp')
      if (!down && !up) return
      let i = active < 0 || !inside ? (down ? -1 : items.length) : active
      do {
        i += down ? 1 : -1
      } while (i >= 0 && i < items.length && !focusable(i))
      if (i < 0 || i >= items.length) return
      e.preventDefault()
      focusIndex(i)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }) // after every render: what can be focused changes with the list

  // the history of a row's item: its clock, or H on the focused row (never while typing or in a dialog)
  const [past, setPast] = useState<{ of: RowHistory; key: string } | null>(null)
  useEffect(() => {
    if (!history) return
    const on = (e: globalThis.KeyboardEvent) => {
      if (!matches(e, 'listHistory') || e.defaultPrevented || typing(e) || awaitingG() || dialogOpen()) return
      const key = (document.activeElement?.closest('.glist-row') as HTMLElement | null)?.dataset.key
      const it = key && box.current?.contains(document.activeElement) ? items.find((x) => x.type === 'row' && keyOf(x) === key) : null
      const of = it?.type === 'row' ? history(it.row) : null
      if (!it || !of || of.reviewed === false) return
      e.preventDefault()
      setPast({ of, key: keyOf(it) })
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [items, history]) // eslint-disable-line react-hooks/exhaustive-deps
  /** Every row in the order shown, with its group and its place in it; only while a history is open. */
  const line = useMemo(() => (past ? groups.flatMap((g) => g.rows.map((row, at) => ({ row, g, at, key: `r:${rowKey(row)}` }))) : []), [!past, groups]) // eslint-disable-line react-hooks/exhaustive-deps
  const among = (): Among | undefined => {
    const i = past ? line.findIndex((x) => x.key === past.key) : -1,
      now = line[i]
    return (
      now &&
      history && {
        place: { label: grouped ? now.g.label : undefined, at: now.at, of: now.g.rows.length, first: i === 0, last: i === line.length - 1 },
        near: [line[i + 1], line[i - 1]].filter((x) => x !== undefined).map((x) => history(x.row)),
        // from where it is by then: keys can come faster than it is drawn
        step: (by) =>
          setPast((p) => {
            const to = p && line[line.findIndex((x) => x.key === p.key) + by]
            return to ? { of: history(to.row), key: to.key } : p
          }),
      }
    )
  }
  // the row the focus goes to when the history closes: at once, or when its group, folded until now, has opened
  const [wanted, setWanted] = useState<string | null>(null)
  const closePast = () => {
    const at = line.find((x) => x.key === past?.key)
    setPast(null)
    if (!at) return
    if (grouped && !fold.isOpen(at.g.key)) fold.toggle(at.g.key)
    setWanted(at.key)
  }
  useEffect(() => {
    if (!wanted) return
    const i = items.findIndex((it) => keyOf(it) === wanted)
    if (i < 0) {
      if (!line.length && !groups.some((g) => g.rows.some((r) => `r:${rowKey(r)}` === wanted))) setWanted(null)
      return
    }
    setActive(i)
    if (virtual) virt.current?.scrollToIndex(i, { align: 'auto' })
    const row = () => box.current?.querySelector<HTMLElement>(`.glist-row[data-idx="${i}"]`)
    let frame = 0
    const land = () => {
      // in a group that unfolds it is there, and takes the focus, a few frames later
      const el = row()
      el?.focus({ preventScroll: false })
      if (!el || document.activeElement !== el) frame = window.requestAnimationFrame(land)
    }
    land()
    const t = window.setTimeout(() => {
      window.cancelAnimationFrame(frame)
      row()?.scrollIntoView?.({ block: 'nearest' })
      setWanted(null)
    }, MOTION.move + 40) // in view also once it has unfolded
    return () => {
      window.clearTimeout(t)
      window.cancelAnimationFrame(frame)
    }
  }, [wanted, items]) // eslint-disable-line react-hooks/exhaustive-deps
  const pastDialog = history && <Presence>{past && <HistoryModal item={past.of} among={among()} onClose={closePast} />}</Presence>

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
    if (virtual) virt.current?.scrollToIndex(i, { align: focusKey.startsWith('g:') ? 'start' : 'center' })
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

  const render = (it: Item<T>, i: number, style?: CSSProperties, measure?: (el: Element | null) => void, pageTop?: number) => {
    const tab = i === active || ((active < 0 || !focusable(active)) && i === firstStop) ? 0 : -1
    if (it.type === 'header') {
      const g = it.g
      if (inPanel)
        return (
          <div key={keyOf(it)} className="glist-head" role="row" data-group={g.key}>
            <span className="glist-toggle is-fixed" role="rowheader">
              <span className="glist-label">{g.label}</span>
              <span className="glist-count">{g.count}</span>
            </span>
          </div>
        )
      const open = fold.isOpen(g.key)
      return (
        <div key={keyOf(it)} className="glist-head" role="row" style={style} ref={measure} data-index={i} data-group={g.key}>
          <button
            type="button"
            className="glist-toggle"
            data-idx={i >= 0 ? i : undefined}
            tabIndex={i >= 0 ? tab : -1}
            aria-expanded={open}
            onFocus={() => setActive(i)}
            onClick={() => fold.toggle(g.key)}
            onKeyDown={(e) => {
              if (g.onHeaderKey?.(e)) e.preventDefault()
            }}
          >
            <span className={`chev${open ? ' open' : ''}`}>
              <Icon name="chevron-right" size={14} />
            </span>
            <span className="glist-label" data-widest={widestLabel}>
              {g.label}
            </span>
            <span className="glist-count" data-widest={widestCount}>
              {g.count}
            </span>
            {g.progress}
          </button>
          {g.extra && <div className="glist-extra">{g.extra}</div>}
        </div>
      )
    }
    if (it.type === 'summary') {
      return (
        <div key={keyOf(it)} className="glist-summary" role="row" style={style} ref={measure} data-index={i}>
          {it.g.summary}
        </div>
      )
    }
    if (it.type === 'spacer') {
      // the folding group's rows that are on screen, fading with the share of the height still there; not measured
      // (its height is the motion's), not focusable
      const top = pageTop ?? 0
      const first = Math.max(0, Math.floor((pageScrollTop() - top - (it.g.summary ? SUMMARY_H : 0)) / ROW_H))
      const shown = it.g.rows.slice(first, first + Math.ceil(pageViewHeight() / ROW_H) + 1)
      return (
        <div
          key={keyOf(it)}
          className="glist-spacer"
          aria-hidden="true"
          inert
          data-index={i}
          style={{ ...style, height: it.h, opacity: it.full ? it.h / it.full : 0 }}
        >
          <div style={{ transform: `translateY(${first * ROW_H + (it.g.summary ? SUMMARY_H : 0)}px)` }}>
            {shown.map((row) => render({ type: 'row', row, g: it.g }, -1))}
          </div>
        </div>
      )
    }
    const r = it.row
    const cls = ['glist-row', rowClass?.(r), flash === keyOf(it) ? 'is-new' : '', selected != null && selected === rowKey(r) ? 'is-selected' : '']
      .filter(Boolean)
      .join(' ')
    const common = {
      'data-key': keyOf(it),
      'aria-selected': selected != null ? selected === rowKey(r) : undefined,
      'data-idx': i >= 0 ? i : undefined,
      tabIndex: i >= 0 ? tab : -1,
      className: cls,
      role: 'row',
      onFocus: () => {
        setActive(i)
        onHover?.(r)
      },
      onPointerEnter: onHover ? () => onHover(r) : undefined,
      style: inPanel ? style : { ...style, gridTemplateColumns: template },
      ref: measure as never,
      'data-index': i,
    }
    const of = phone ? undefined : history?.(r)
    const drawn = renderRow(r, show, of && <HistoryButton of={of} onOpen={() => setPast({ of, key: keyOf(it) })} />)
    const cells = phone ? phoneRow(drawn) : drawn
    if (off?.(r))
      return (
        <div key={keyOf(it)} data-key={keyOf(it)} className={`${cls} is-off`} role="row" style={common.style}>
          {cells}
        </div>
      )
    return href ? (
      <a key={keyOf(it)} href={`#${href(r)}`} {...common}>
        {cells}
      </a>
    ) : (
      // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- its role, row, is in `common`
      <div
        key={keyOf(it)}
        {...common}
        onClick={() => onOpen?.(r)}
        onKeyDown={(e) => {
          if (matches(e, 'listOpen') || e.key === ' ') {
            e.preventDefault()
            onOpen?.(r)
          }
        }}
      >
        {cells}
      </div>
    )
  }

  if (!virtual && !grouped) {
    return (
      <div className={cls} role="grid" aria-label={label} ref={box} style={boxStyle}>
        {ruler}
        {colHead}
        {items.map((it, i) => render(it, i))}
        {pastDialog}
      </div>
    )
  }
  if (!virtual) {
    const index = new Map(items.map((it, i) => [keyOf(it), i]))
    const at = (it: Item<T>) => index.get(keyOf(it)) ?? -1
    return (
      <div className={cls} role="grid" aria-label={label} ref={box} style={boxStyle}>
        {ruler}
        {colHead}
        {groups.map((g) => {
          const head: Item<T> = { type: 'header', g }
          const open = fold.isOpen(g.key)
          return (
            <div key={g.key} className="glist-group" role="rowgroup">
              {render(head, at(head))}
              {inPanel ? (
                g.rows.map((row) => {
                  const it: Item<T> = { type: 'row', row, g }
                  return render(it, at(it))
                })
              ) : (
                <FoldBody open={open}>
                  {() => (
                    <>
                      {g.summary && render({ type: 'summary', g }, at({ type: 'summary', g }))}
                      {g.rows.map((row) => {
                        const it: Item<T> = { type: 'row', row, g }
                        return render(it, open ? at(it) : -1)
                      })}
                    </>
                  )}
                </FoldBody>
              )}
            </div>
          )
        })}
        {pastDialog}
      </div>
    )
  }
  return (
    <div className={`${cls} virtual`} role="grid" aria-label={label} ref={box} aria-rowcount={items.length} style={boxStyle}>
      {ruler}
      {colHead}
      <VirtualRows items={items} grouped={grouped} box={box} render={render} handle={virt} keyOf={keyOf} />
      {pastDialog}
    </div>
  )
}

type RowsProps<T> = {
  items: Item<T>[]
  grouped: boolean
  box: React.RefObject<HTMLDivElement | null>
  keyOf: (it: Item<T>) => string
  render: (it: Item<T>, i: number, style?: CSSProperties, measure?: (el: Element | null) => void, pageTop?: number) => ReactNode
  handle: React.MutableRefObject<{ scrollToIndex: (i: number, o: { align: 'auto' | 'start' | 'center' }) => void } | null>
}

/** The rows on screen of a long list, following whatever scrolls the page (scroll.ts): <main> from 760 px up, the
 *  window on a phone. Which one is known once <main> is in the page, so the rows wait for that (before the first
 *  paint), and start afresh when the screen crosses 760 px. */
function VirtualRows<T>(props: RowsProps<T>) {
  const phone = useMedia(PHONE)
  const [el, setEl] = useState<HTMLElement | null | undefined>(undefined)
  useLayoutEffect(() => setEl(scroller()), [phone])
  if (el === undefined) return null
  return el ? <ElementRows key="main" el={el} {...props} /> : <WindowRows key="window" {...props} />
}

/** The virtualiser's options for the list's items, below the list's top (`margin`, in the scroll area's terms). */
function rowOptions<T>({ items, keyOf }: RowsProps<T>, margin: number) {
  return {
    count: items.length,
    estimateSize: (i: number) => {
      const it = items[i]
      return it?.type === 'header' ? HEADER_H : it?.type === 'summary' ? SUMMARY_H : it?.type === 'spacer' ? it.h : ROW_H
    },
    // a folding spacer's key changes with its height, so each frame's height is taken afresh (never measured)
    getItemKey: (i: number) => {
      const it = items[i]
      if (!it) return i
      return it.type === 'spacer' ? `f:${it.g.key}:${it.h.toFixed(1)}` : keyOf(it)
    },
    overscan: 14,
    scrollMargin: margin,
  }
}

function WindowRows<T>(props: RowsProps<T>) {
  const { box, items } = props
  const [margin, setMargin] = useState(0)
  useLayoutEffect(() => {
    if (box.current) setMargin(box.current.getBoundingClientRect().top + window.scrollY)
  }, [box, items.length])
  const v = useWindowVirtualizer(rowOptions(props, margin))
  return <RowsOf v={v} margin={margin} {...props} />
}

function ElementRows<T>({ el, ...props }: RowsProps<T> & { el: HTMLElement }) {
  const { box, items } = props
  const [margin, setMargin] = useState(0)
  useLayoutEffect(() => {
    if (box.current) setMargin(box.current.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop)
  }, [box, items.length, el])
  const v = useVirtualizer({ ...rowOptions(props, margin), getScrollElement: () => el })
  return <RowsOf v={v} margin={margin} {...props} />
}

/** How much of the top of the screen a sticky list toolbar covers (a phone's; 0 where it scrolls with the page). */
function coveredTop(): number {
  const bar = document.querySelector<HTMLElement>('.list-toolbar')
  if (!bar) return 0
  const css = getComputedStyle(bar)
  return css.position === 'sticky' ? (parseFloat(css.top) || 0) + bar.offsetHeight : 0
}

function RowsOf<T>({
  v,
  margin,
  items,
  grouped,
  render,
  handle,
}: RowsProps<T> & {
  v: {
    scrollToIndex: (i: number, o: { align: 'auto' | 'start' | 'center' }) => void
    getVirtualItems: () => VirtualItem[]
    getTotalSize: () => number
    measureElement: (el: Element | null) => void
    scrollOffset: number | null
  }
  margin: number
}) {
  useEffect(() => {
    handle.current = v
    return () => {
      handle.current = null
    }
  }, [v, handle])
  const vis = v.getVirtualItems()
  // the header of the group at the top of the screen stays visible above the absolutely placed rows (on a phone: the
  // top of what the sticky toolbar leaves in view)
  const at = (v.scrollOffset ?? 0) + coveredTop()
  const top = vis.find((x) => x.start + x.size > at) ?? vis[0]
  const stickyGroup = grouped && top ? items[top.index]?.g : null
  return (
    <>
      {stickyGroup && items[top.index]?.type !== 'header' && (
        <div className="glist-sticky" aria-hidden="true">
          {render({ type: 'header', g: stickyGroup }, -1)}
        </div>
      )}
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {vis.map((x) =>
          render(
            items[x.index],
            x.index,
            {
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${x.start - margin}px)`,
            },
            items[x.index]?.type === 'spacer' ? undefined : v.measureElement,
            x.start,
          ),
        )}
      </div>
    </>
  )
}

/** The rows of a group: opening or closing, its height moves over 200 ms (the move curve) while the rows fade,
 *  so what is below moves with it; from wherever it is, when it turns round midway. Closed, the rows are not
 *  rendered (kept only while they fold away). Reduced motion: no height motion, the rows fade over 80 ms. */
export function FoldBody({ open, children }: { open: boolean; children: () => ReactNode }) {
  const [mounted, setMounted] = useState(open)
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  const want = useRef(open)
  want.current = open
  useLayoutEffect(() => {
    if (first.current) {
      // its first frame: closed is no height at all (set here, never by React, which would undo the motion's)
      first.current = false
      if (!open && outer.current) Object.assign(outer.current.style, { height: '0px', overflow: 'clip' })
      return
    }
    if (open && !mounted) {
      setMounted(true)
      return
    } // the rows first, then this runs again
    const box = outer.current
    const rows = inner.current
    if (!box || !rows) return
    const still = prefersReducedMotion()
    const from = box.getBoundingClientRect().height
    // from closed the rows were just mounted (fully shown): they start hidden, already this frame
    if (open && from < 0.5) rows.style.opacity = '0'
    const fade = Number(getComputedStyle(rows).opacity)
    box.style.overflow = 'clip'
    const end = () => {
      if (want.current !== open) return
      box.style.height = open ? '' : '0px'
      box.style.overflow = open ? '' : 'clip'
      if (!open) setMounted(false)
    }
    if (still) {
      box.style.height = open ? '' : '0px'
      const run = animate(rows, { opacity: open ? [fade, 1] : 0 }, tween(MOTION.reduced, EASE_IN_OUT))
      if (open) end()
      else run.finished.then(end, () => {})
      return
    }
    const to = open ? rows.offsetHeight : 0
    const t = tween(MOTION.move, EASE_IN_OUT)
    const runs = [animate(box, { height: [from, to] }, t), animate(rows, { opacity: open ? [fade, 1] : [fade, 0] }, t)]
    Promise.all(runs.map((r) => r.finished)).then(end, () => {})
  }, [open, mounted])
  return (
    <div ref={outer} className="fold-body" inert={!open || undefined}>
      <div ref={inner} className="fold-inner">
        {mounted && children()}
      </div>
    </div>
  )
}

/** A disclosure (a button with a chevron, then content that slides open) used where a <details> was. */
export function Disclosure({ title, children, className, initial = false }: { title: ReactNode; children: ReactNode; className?: string; initial?: boolean }) {
  const [open, setOpen] = useState(initial)
  return (
    // not `.disclosure` (an inline button style): the box is a full-width block in both states, the title never moves
    <div className={`disclosure-box${className ? ` ${className}` : ''}`}>
      <button type="button" className="disclosure-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {title}
      </button>
      <FoldBody open={open}>{() => <div className="disclosure-body">{children}</div>}</FoldBody>
    </div>
  )
}

/** A small status chip: a dot in the rating colour and the label (new: an empty dot). */
export function StatusChip({ status, label, tip }: { status: string; label: string; /** why it is so */ tip?: string }) {
  const chip = {
    className: `st-chip st-${status}`,
    children: (
      <>
        <span className="st-dot" aria-hidden="true" />
        {label}
      </>
    ),
  }
  return tip ? <Tipped tip={tip} describe {...chip} /> : <span {...chip} />
}
