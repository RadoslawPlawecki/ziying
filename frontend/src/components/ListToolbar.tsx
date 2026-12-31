/* The toolbar of a library list: search, the Filter popover (field → value → a removable chip), the Display
   popover (group by, sort, visible columns, fold/unfold all), and the empty-result line. Under it, while a search or
   filter is on, one row: the active filters as chips at the left, the result count ("12 characters") or the page's own
   control (`side`: Characters' Added | Missing) at the right. The Filter popover is a command list (a search field over the choices, as in
   Linear); Display is a grid of 32 px rows, labels in an 80 px column and controls in a 220 px one. Both are
   the same width every time and open and close with the animation of components/Presence.
   On a phone the toolbar stays under the lists' tab strip (sticky): the search across the width, Filter and Display
   as icon buttons opening a bottom sheet with the same choices, the active filters in one row that scrolls
   sideways, and the page's New button and ⋯ menu beside its title (LibraryHeader's slot). */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ListView } from '../listState'
import { formatNumber } from '../format'
import Icon, { BackIcon } from './Icon'
import { PopPanel, Presence } from './Presence'
import { focusables, inFloating } from './anchor'
import Select, { selectOpen } from './Select'
import Checkbox from './Checkbox'
import { PHONE, useMedia } from './media'
import Sheet from './Sheet'
import TipButton from './TipButton'

/** A filter: its values as [id, label]. With `chipOnly`, the chip shows the value's label alone ("2+ misses,
 *  30 days"), when the label would only repeat it. With `multi`, a value picked again is taken away, another one
 *  added ("1,2"): the rows match any of them (`filterValues()`). */
export interface FilterField {
  key: string
  label: string
  values: [string, string][]
  chipOnly?: boolean
  multi?: boolean
}

/** A filter's values: one, or several for a `multi` field ("1,2"). */
export const filterValues = (v: string | undefined) => (v ? v.split(',').filter(Boolean) : [])
/** A `multi` field's value with `v` added or taken away, in the order of the field's values; '' when none is left. */
function toggled(f: FilterField, now: string | undefined, v: string) {
  const had = filterValues(now)
  const next = had.includes(v) ? had.filter((x) => x !== v) : [...had, v]
  return f.values
    .map(([id]) => id)
    .filter((id) => next.includes(id))
    .join(',')
}
export interface Choice {
  id: string
  label: string
}

/** A popover's state; on a phone it is a sheet, which closes itself (DialogFrame), so no outside press or Esc here. */
function usePopover(phone: boolean) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open || phone) return
    // a press outside closes it. Checked in the capture phase and on the event's path: a choice inside it may
    // re-render the popover while the press is handled (the field list gives way to the values), and the
    // pressed option is then no longer in the document by the time the press bubbles up here
    const click = (e: MouseEvent) => {
      const el = box.current
      // (its box, and the list of a select in it, are drawn over the page, outside the button's element)
      if (el && !e.composedPath().includes(el) && !inFloating(e)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !selectOpen()) {
        e.stopPropagation()
        setOpen(false)
      } // the focus goes back to its button (PopPanel)
    }
    document.addEventListener('mousedown', click, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('mousedown', click, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open, phone])
  return { open, setOpen, box, btn }
}

/** A command list: a field that narrows the choices under it; ↑/↓ move, Enter or a click picks. In a value list
 *  a back arrow (or Backspace in the empty field) returns to the fields. */
function PickList({
  items,
  onPick,
  onBack,
  placeholder,
  label,
  title,
  focus = true,
}: {
  items: [string, string][]
  onPick: (v: string) => void
  onBack?: () => void
  placeholder: string
  label: string
  title?: string
  /** the field takes the focus (not on a phone: the keyboard would cover the choices) */
  focus?: boolean
}) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  useEffect(() => {
    if (focus) input.current?.focus()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = items.filter(([, l]) => l.toLowerCase().includes(q.trim().toLowerCase()))
  useEffect(() => {
    setAt(0)
  }, [q])
  return (
    <div className="cmd">
      {onBack && (
        <div className="cmd-head">
          <TipButton className="cmd-back" aria-label="Back to the filter fields" tip="Back (Backspace)" onClick={onBack}>
            <BackIcon size={14} />
          </TipButton>
          <span className="cmd-title">{title}</span>
        </div>
      )}
      <input
        ref={input}
        className="cmd-input"
        value={q}
        placeholder={placeholder}
        aria-label={label}
        role="combobox"
        aria-expanded="true"
        aria-controls={`${id}-list`}
        aria-activedescendant={shown[at] ? `${id}-${at}` : undefined}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setAt((a) => Math.min(shown.length - 1, a + 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setAt((a) => Math.max(0, a - 1))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (shown[at]) onPick(shown[at][0])
          } else if (e.key === 'Backspace' && !q && onBack) {
            e.preventDefault()
            onBack()
          }
        }}
      />
      <div className="cmd-list" role="listbox" id={`${id}-list`} aria-label={label}>
        {shown.length === 0 && <div className="pick-empty muted">Nothing matches “{q.trim()}”.</div>}
        {shown.map(([v, l], i) => (
          // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- the focus stays outside: aria-activedescendant names it, Enter chooses it
          <div
            key={v}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === at}
            className="pick-option"
            data-value={v}
            onMouseMove={() => setAt(i)}
            onMouseDown={(e) => e.preventDefault() /* keep the focus in the field */}
            onClick={() => onPick(v)}
          >
            {l}
          </div>
        ))}
      </div>
    </div>
  )
}

function FilterButton({
  fields,
  view,
  setView,
  editing,
  setEditing,
}: {
  fields: FilterField[]
  view: ListView
  setView: (p: Partial<ListView>) => void
  editing: string | null
  setEditing: (k: string | null) => void
}) {
  const phone = useMedia(PHONE)
  const pop = usePopover(phone)
  const [field, setField] = useState<string | null>(null)
  useEffect(() => {
    if (editing) {
      setField(editing)
      pop.setOpen(true)
      setEditing(null)
    }
  }, [editing]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pop.open) setField(null)
  }, [pop.open])
  const f = fields.find((x) => x.key === field)
  return (
    <div className="pop" ref={pop.box}>
      <button
        ref={pop.btn}
        type="button"
        className="btn small pop-trigger"
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        aria-label="Filter"
        onClick={() => pop.setOpen(!pop.open)}
      >
        <Icon name="filter" />
        <span className="pop-trigger-label">Filter</span>
      </button>
      <Presence>
        {pop.open &&
          (() => {
            const body = !f ? (
              <PickList
                key="fields"
                label="Filter field"
                placeholder="Filter by…"
                items={fields.map((x) => [x.key, x.label])}
                onPick={setField}
                focus={!phone}
              />
            ) : (
              <PickList
                key={f.key}
                label={f.label}
                title={f.label}
                placeholder={`${f.label}…`}
                onBack={() => setField(null)}
                focus={!phone}
                items={f.multi ? f.values.map(([v, l]) => [v, filterValues(view.filters[f.key]).includes(v) ? `${l} ✓` : l]) : f.values}
                onPick={(v) => {
                  const value = f.multi ? toggled(f, view.filters[f.key], v) : v
                  const { [f.key]: _, ...rest } = view.filters
                  setView({ filters: value ? { ...rest, [f.key]: value } : rest })
                  pop.setOpen(false)
                }}
              />
            )
            return (
              <ToolPanel phone={phone} anchor={pop.btn} label={f ? `Filter by ${f.label}` : 'Filter'} className="filter-pop" onClose={() => pop.setOpen(false)}>
                {body}
              </ToolPanel>
            )
          })()}
      </Presence>
    </div>
  )
}

function DisplayButton({
  view,
  setView,
  groups,
  sorts,
  columns,
  defaultCols,
  onFold,
  allFolded,
}: {
  view: ListView
  setView: (p: Partial<ListView>) => void
  groups: Choice[]
  sorts: Choice[]
  columns: Choice[]
  defaultCols: string[]
  onFold?: (fold: boolean) => void
  allFolded?: boolean
}) {
  const phone = useMedia(PHONE)
  const pop = usePopover(phone)
  const id = useId()
  const cols = view.cols ?? defaultCols
  const asc = view.dir === 'asc'
  const toggleCol = (id: string) =>
    setView({ cols: cols.includes(id) ? cols.filter((c) => c !== id) : columns.map((c) => c.id).filter((c) => c === id || cols.includes(c)) })
  return (
    <div className="pop" ref={pop.box}>
      <button
        ref={pop.btn}
        type="button"
        className="btn small pop-trigger"
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        aria-label="Display"
        onClick={() => pop.setOpen(!pop.open)}
      >
        <Icon name="display" />
        <span className="pop-trigger-label">Display</span>
      </button>
      <Presence>
        {pop.open && (
          <ToolPanel phone={phone} anchor={pop.btn} label="Display" className="display-pop" onClose={() => pop.setOpen(false)}>
            <div className="pop-grid">
              {groups.length > 1 && (
                <>
                  <label className="pop-label" htmlFor={`${id}-group`}>
                    Group by
                  </label>
                  <Select
                    id={`${id}-group`}
                    className="pop-control"
                    value={view.group}
                    onChange={(group) => setView({ group })}
                    options={groups.map((g) => [g.id, g.label])}
                  />
                </>
              )}
              <label className="pop-label" htmlFor={`${id}-sort`}>
                Sort
              </label>
              <div className="pop-control pop-sort">
                <Select id={`${id}-sort`} value={view.sort} onChange={(sort) => setView({ sort })} options={sorts.map((s) => [s.id, s.label])} />
                <TipButton
                  className="btn pop-dir"
                  tip={asc ? 'Ascending' : 'Descending'}
                  aria-label={asc ? 'Ascending, click for descending' : 'Descending, click for ascending'}
                  onClick={() => setView({ dir: asc ? 'desc' : 'asc' })}
                >
                  <Icon name={asc ? 'arrow-up' : 'arrow-down'} />
                </TipButton>
              </div>
              {columns.length > 0 && (
                <>
                  <span className="pop-label pop-label-top" id={`${id}-cols`}>
                    Columns
                  </span>
                  <div className="pop-control-col pop-cols" role="group" aria-labelledby={`${id}-cols`}>
                    {columns.map((c) => (
                      <Checkbox key={c.id} className="pop-check" checked={cols.includes(c.id)} onChange={() => toggleCol(c.id)}>
                        {c.label}
                      </Checkbox>
                    ))}
                  </div>
                </>
              )}
            </div>
            {onFold && view.group !== 'none' && (
              <>
                <hr className="pop-sep" />
                <div className="pop-actions">
                  <button type="button" className="btn" onClick={() => onFold(true)} disabled={allFolded}>
                    Fold all
                  </button>
                  <button type="button" className="btn" onClick={() => onFold(false)}>
                    Unfold all
                  </button>
                </div>
              </>
            )}
          </ToolPanel>
        )}
      </Presence>
    </div>
  )
}

/** Filter's or Display's box: a popover under its button, or on a phone a sheet at the bottom of the screen. */
function ToolPanel({
  phone,
  anchor,
  label,
  className,
  onClose,
  children,
}: {
  phone: boolean
  anchor: RefObject<HTMLButtonElement | null>
  label: string
  className: string
  onClose: () => void
  children: ReactNode
}) {
  // Tab past either end closes it and goes on from its button, as if the box still stood beside it
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || e.defaultPrevented) return
    const items = focusables(e.currentTarget)
    if (document.activeElement !== (e.shiftKey ? items[0] : items[items.length - 1])) return
    if (e.shiftKey) e.preventDefault() // back onto the button itself
    anchor.current?.focus({ preventScroll: true })
    onClose()
  }
  return phone ? (
    <Sheet label={label} className="tool-sheet" onClose={onClose}>
      {children}
    </Sheet>
  ) : (
    <PopPanel className={`popover ${className}`} role="dialog" aria-label={label} anchoring={{ anchor, onClose }} focus onKeyDown={onKeyDown}>
      {children}
    </PopPanel>
  )
}

export default function ListToolbar({
  view,
  setView,
  fields,
  groups,
  sorts,
  columns = [],
  defaultCols = [],
  shown,
  total,
  noun,
  nouns,
  placeholder,
  onFold,
  allFolded,
  children,
  actions,
  side,
  offChips = [],
  offReason,
  display = true,
}: {
  view: ListView
  setView: (p: Partial<ListView>) => void
  fields: FilterField[]
  groups: Choice[]
  sorts: Choice[]
  columns?: Choice[]
  defaultCols?: string[]
  shown: number
  total: number
  noun: string
  nouns: string
  placeholder: string
  onFold?: (fold: boolean) => void
  allFolded?: boolean
  children?: ReactNode
  /** the page's New button and its ⋯ menu, at the right end of the row (alone while the list is empty) */
  actions?: ReactNode
  /** in place of the count at the right of the filters' row, which it brings even without a filter */
  side?: ReactNode
  /** filters that do not apply to what is shown: their chips greyed out, `offReason` in their tooltip */
  offChips?: string[]
  offReason?: string
  /** Display is there (not for Characters' Missing tiles) */
  display?: boolean
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const uid = useId()
  // (a key no field offers, such as Characters' show=, is no filter)
  const chips = useMemo(
    () =>
      Object.entries(view.filters)
        .filter(([k, v]) => v && fields.some((x) => x.key === k))
        .map(([k, v]) => {
          const f = fields.find((x) => x.key === k)
          const names = filterValues(v).map((x) => f?.values.find(([id]) => id === x)?.[1] ?? x)
          return { key: k, label: f?.label ?? k, value: names.join(', '), bare: !!f?.chipOnly }
        }),
    [view.filters, fields],
  )
  const search = useRef<HTMLInputElement>(null)
  const filtering = view.q.trim() !== '' || chips.length > 0
  // on a phone: the page's New and ⋯ beside its title (LibraryHeader's slot), and the toolbar's height for the group
  // headers that stick under it
  const phone = useMedia(PHONE)
  const bar = useRef<HTMLDivElement>(null)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const el = bar.current
    setSlot(phone ? (el?.closest('.page')?.querySelector<HTMLElement>('.lib-head-actions') ?? null) : null)
    const page = el?.closest<HTMLElement>('.page')
    if (!phone || !el || !page || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => page.style.setProperty('--toolbar-h', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => {
      ro.disconnect()
      page.style.removeProperty('--toolbar-h')
    }
  }, [phone])
  const actionsBox = actions && <div className="toolbar-actions">{actions}</div>
  return (
    <div className="list-toolbar" ref={bar}>
      <div className="toolbar-row">
        {total > 0 && (
          <div className="toolbar-tools" role="search" aria-label={`Filter ${nouns}`}>
            <span className="toolbar-search">
              <Icon name="search" />
              <input
                ref={search}
                type="search"
                aria-label={`Search ${nouns}`}
                placeholder={placeholder}
                value={view.q}
                onChange={(e) => setView({ q: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && view.q) {
                    e.preventDefault()
                    setView({ q: '' })
                  } else if (e.key === 'Backspace' && !view.q && chips.length) {
                    // the last chip goes
                    e.preventDefault()
                    const { [chips[chips.length - 1].key]: _, ...rest } = view.filters
                    setView({ filters: rest })
                  }
                }}
              />
            </span>
            <FilterButton fields={fields} view={view} setView={setView} editing={editing} setEditing={setEditing} />
            <span className={`tool-fade${display ? '' : ' is-off'}`} inert={!display || undefined}>
              <DisplayButton
                view={view}
                setView={setView}
                groups={groups}
                sorts={sorts}
                columns={columns}
                defaultCols={defaultCols}
                onFold={onFold}
                allFolded={allFolded}
              />
            </span>
            {children}
          </div>
        )}
        {slot ? createPortal(actionsBox, slot) : actionsBox}
      </div>
      {/* the sidebar already gives the total: a count only while a search or filter narrows the list (its live
          region always there, so the count is announced when it appears) */}
      <div className={`filter-row${filtering || side ? '' : ' is-empty'}`}>
        {chips.length > 0 && (
          <div className="chip-row" aria-label="Active filters">
            {chips.map((c) => {
              const off = offChips.includes(c.key)
              return (
                <span key={c.key} className={`filter-chip${off ? ' is-off' : ''}`}>
                  <TipButton
                    className="filter-chip-main"
                    onClick={() => setEditing(c.key)}
                    tip={off ? offReason : 'Change this filter'}
                    describe={!off}
                    aria-describedby={off ? `${uid}-off` : undefined}
                  >
                    {c.bare ? (
                      c.value
                    ) : (
                      <>
                        <span className="muted">{c.label}</span> {c.value}
                      </>
                    )}
                  </TipButton>
                  <button
                    type="button"
                    className="filter-chip-x"
                    aria-label={`Remove the ${c.label} filter`}
                    onClick={() => {
                      const { [c.key]: _, ...rest } = view.filters
                      setView({ filters: rest })
                    }}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </span>
              )
            })}
            {chips.length > 1 && (
              <button type="button" className="btn small ghost" onClick={() => setView({ filters: {} })}>
                Clear all
              </button>
            )}
          </div>
        )}
        {offReason && (
          <span id={`${uid}-off`} hidden>
            {offReason}
          </span>
        )}
        <div className="filter-side" aria-live="polite">
          {side ?? (filtering && <span className="toolbar-count muted">{`${formatNumber(shown)} ${shown === 1 ? noun : nouns}`}</span>)}
        </div>
      </div>
    </div>
  )
}

/** The line shown when filters hide every row. */
export function NoResults({ noun, onClear }: { noun: string; onClear: () => void }) {
  return (
    <p className="no-results">
      <span className="muted">No {noun} match these filters.</span>{' '}
      <button type="button" className="btn small ghost" onClick={onClear}>
        Clear filters
      </button>
    </p>
  )
}
