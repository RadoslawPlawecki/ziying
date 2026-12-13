/* The toolbar of a library list: search, the Filter popover (field → value → a removable chip), the Display
   popover (group by, sort, visible columns, fold/unfold all), the result count and the empty-result line.
   Both popovers share one layout: a grid of 32 px rows, labels in an 80 px column and controls in a 220 px one,
   12 px padding and the same width every time; they open and close with the animation of components/Presence. */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ListView } from '../listState'
import { formatNumber } from '../format'
import Icon from './Icon'
import { PopPanel, Presence } from './Presence'

/** A filter: its values as [id, label]. With `chipOnly`, the chip shows the value's label alone ("2+ misses,
 *  30 days"), when the label would only repeat it. */
export interface FilterField { key: string; label: string; values: [string, string][]; chipOnly?: boolean }
export interface Choice { id: string; label: string }

function usePopover() {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const click = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); (box.current?.querySelector('.pop-trigger') as HTMLElement | null)?.focus() }
    }
    document.addEventListener('mousedown', click)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key, true) }
  }, [open])
  return { open, setOpen, box }
}

/** A list of choices with a narrowing field: ↑/↓ move, Enter picks, Backspace in an empty field goes back. */
function PickList({ items, onPick, onBack, placeholder, label, caption }: {
  items: [string, string][]; onPick: (v: string) => void; onBack?: () => void; placeholder: string; label: string; caption: string
}) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus() }, [])
  const shown = items.filter(([, l]) => l.toLowerCase().includes(q.trim().toLowerCase()))
  useEffect(() => { setAt(0) }, [q])
  return (
    <div className="pop-grid pick">
      <span className="pop-label" aria-hidden="true">{caption}</span>
      <input ref={input} className="pick-input pop-control" value={q} placeholder={placeholder} aria-label={label}
             role="combobox" aria-expanded="true" aria-controls={`pick-${label}`} aria-activedescendant={shown[at] ? `pick-${label}-${at}` : undefined}
             onChange={(e) => setQ(e.target.value)}
             onKeyDown={(e) => {
               if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(shown.length - 1, a + 1)) }
               else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)) }
               else if (e.key === 'Enter') { e.preventDefault(); if (shown[at]) onPick(shown[at][0]) }
               else if (e.key === 'Backspace' && !q && onBack) { e.preventDefault(); onBack() }
             }} />
      <div className="pick-list pop-control-col" role="listbox" id={`pick-${label}`} aria-label={label}>
        {shown.length === 0 && <div className="pick-empty muted">No match</div>}
        {shown.map(([v, l], i) => (
          <div key={v} id={`pick-${label}-${i}`} role="option" aria-selected={i === at} className="pick-option"
               onMouseMove={() => setAt(i)} onMouseDown={(e) => { e.preventDefault(); onPick(v) }}>{l}</div>
        ))}
      </div>
    </div>
  )
}

function FilterButton({ fields, view, setView, editing, setEditing }: {
  fields: FilterField[]; view: ListView; setView: (p: Partial<ListView>) => void
  editing: string | null; setEditing: (k: string | null) => void
}) {
  const pop = usePopover()
  const [field, setField] = useState<string | null>(null)
  useEffect(() => { if (editing) { setField(editing); pop.setOpen(true); setEditing(null) } }, [editing]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!pop.open) setField(null) }, [pop.open])
  const f = fields.find((x) => x.key === field)
  return (
    <div className="pop" ref={pop.box}>
      <button type="button" className="btn small pop-trigger" aria-haspopup="dialog" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        <Icon name="filter" />Filter
      </button>
      <Presence>
        {pop.open && (
          <PopPanel className="popover filter-pop" role="dialog" aria-label={f ? `Filter by ${f.label}` : 'Filter'}>
            {!f
              ? <PickList key="fields" label="Filter field" caption="Field" placeholder="Filter by…" items={fields.map((x) => [x.key, x.label])} onPick={setField} />
              : <PickList key={f.key} label={f.label} caption={f.label} placeholder={`${f.label}…`} items={f.values} onBack={() => setField(null)}
                          onPick={(v) => { setView({ filters: { ...view.filters, [f.key]: v } }); pop.setOpen(false) }} />}
          </PopPanel>
        )}
      </Presence>
    </div>
  )
}

function DisplayButton({ view, setView, groups, sorts, columns, defaultCols, onFold, allFolded }: {
  view: ListView; setView: (p: Partial<ListView>) => void; groups: Choice[]; sorts: Choice[]
  columns: Choice[]; defaultCols: string[]; onFold?: (fold: boolean) => void; allFolded?: boolean
}) {
  const pop = usePopover()
  const id = useId()
  const cols = view.cols ?? defaultCols
  const asc = view.dir === 'asc'
  const toggleCol = (id: string) => setView({ cols: cols.includes(id) ? cols.filter((c) => c !== id) : columns.map((c) => c.id).filter((c) => c === id || cols.includes(c)) })
  return (
    <div className="pop" ref={pop.box}>
      <button type="button" className="btn small pop-trigger" aria-haspopup="dialog" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        <Icon name="display" />Display
      </button>
      <Presence>
        {pop.open && (
          <PopPanel className="popover display-pop" role="dialog" aria-label="Display">
            <div className="pop-grid">
              {groups.length > 1 && (
                <>
                  <label className="pop-label" htmlFor={`${id}-group`}>Group by</label>
                  <select id={`${id}-group`} className="pop-control" value={view.group} onChange={(e) => setView({ group: e.target.value })}>
                    {groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                  </select>
                </>
              )}
              <label className="pop-label" htmlFor={`${id}-sort`}>Sort</label>
              <div className="pop-control pop-sort">
                <select id={`${id}-sort`} value={view.sort} onChange={(e) => setView({ sort: e.target.value })}>
                  {sorts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
                <button type="button" className="btn pop-dir" title={asc ? 'Ascending' : 'Descending'}
                        aria-label={asc ? 'Ascending, click for descending' : 'Descending, click for ascending'}
                        onClick={() => setView({ dir: asc ? 'desc' : 'asc' })}>
                  <Icon name={asc ? 'arrow-up' : 'arrow-down'} />
                </button>
              </div>
              {columns.length > 0 && (
                <>
                  <span className="pop-label pop-label-top" id={`${id}-cols`}>Columns</span>
                  <div className="pop-control-col pop-cols" role="group" aria-labelledby={`${id}-cols`}>
                    {columns.map((c) => (
                      <label key={c.id} className="pop-check"><input type="checkbox" checked={cols.includes(c.id)} onChange={() => toggleCol(c.id)} />{c.label}</label>
                    ))}
                  </div>
                </>
              )}
            </div>
            {onFold && view.group !== 'none' && (
              <>
                <hr className="pop-sep" />
                <div className="pop-actions">
                  <button type="button" className="btn" onClick={() => onFold(true)} disabled={allFolded}>Fold all</button>
                  <button type="button" className="btn" onClick={() => onFold(false)}>Unfold all</button>
                </div>
              </>
            )}
          </PopPanel>
        )}
      </Presence>
    </div>
  )
}

export default function ListToolbar({
  view, setView, fields, groups, sorts, columns = [], defaultCols = [], shown, total, noun, nouns, placeholder, onFold, allFolded, children,
}: {
  view: ListView; setView: (p: Partial<ListView>) => void; fields: FilterField[]; groups: Choice[]; sorts: Choice[]
  columns?: Choice[]; defaultCols?: string[]; shown: number; total: number; noun: string; nouns: string; placeholder: string
  onFold?: (fold: boolean) => void; allFolded?: boolean; children?: ReactNode
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const chips = useMemo(() => Object.entries(view.filters).filter(([, v]) => v).map(([k, v]) => {
    const f = fields.find((x) => x.key === k)
    return { key: k, label: f?.label ?? k, value: f?.values.find(([id]) => id === v)?.[1] ?? v, bare: !!f?.chipOnly }
  }), [view.filters, fields])
  const search = useRef<HTMLInputElement>(null)
  return (
    <div className="list-toolbar">
      <div className="toolbar-row" role="search" aria-label={`Filter ${nouns}`}>
        <span className="toolbar-search">
          <Icon name="search" />
          <input ref={search} type="search" aria-label={`Search ${nouns}`} placeholder={placeholder} value={view.q}
                 onChange={(e) => setView({ q: e.target.value })}
                 onKeyDown={(e) => { if (e.key === 'Escape' && view.q) { e.preventDefault(); setView({ q: '' }) } }} />
        </span>
        <FilterButton fields={fields} view={view} setView={setView} editing={editing} setEditing={setEditing} />
        <DisplayButton view={view} setView={setView} groups={groups} sorts={sorts} columns={columns} defaultCols={defaultCols} onFold={onFold} allFolded={allFolded} />
        {children}
        <span className="toolbar-count muted" aria-live="polite">
          {shown === total ? `${formatNumber(total)} ${total === 1 ? noun : nouns}` : `${formatNumber(shown)} of ${formatNumber(total)} ${total === 1 ? noun : nouns}`}
        </span>
      </div>
      {chips.length > 0 && (
        <div className="chip-row" aria-label="Active filters">
          {chips.map((c) => (
            <span key={c.key} className="filter-chip">
              <button type="button" className="filter-chip-main" onClick={() => setEditing(c.key)} title="Change this filter">
                {c.bare ? c.value : <><span className="muted">{c.label}</span> {c.value}</>}
              </button>
              <button type="button" className="filter-chip-x" aria-label={`Remove the ${c.label} filter`}
                      onClick={() => { const { [c.key]: _, ...rest } = view.filters; setView({ filters: rest }) }}>
                <Icon name="close" size={12} />
              </button>
            </span>
          ))}
          {chips.length > 1 && <button type="button" className="btn small ghost" onClick={() => setView({ filters: {} })}>Clear all</button>}
        </div>
      )}
    </div>
  )
}

/** The line shown when filters hide every row. */
export function NoResults({ noun, onClear }: { noun: string; onClear: () => void }) {
  return (
    <p className="no-results">
      <span className="muted">No {noun} match these filters.</span>{' '}
      <button type="button" className="btn small ghost" onClick={onClear}>Clear filters</button>
    </p>
  )
}
