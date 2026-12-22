/* Guests: one per pinyin initial. Rows are read-only; Enter or a click opens the edit dialog. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, peek, CATEGORIES, type Category, type Guest } from '../api'
import EmptyState from '../components/EmptyState'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import ItemDialog, { type DialogField } from '../components/ItemDialog'
import { LEVEL_AND_NOTES } from '../components/dialogFields'
import { ITEM_STATUS, itemDue, itemStatus, statusLabel } from '../components/ItemFilters'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import CreateDialog from '../components/CreateDialog'
import { NewButton } from '../components/ListTools'
import { CategorySelect, useCustomLabel } from '../components/Pickers'
import { compare, matches, useFoldState, useListView } from '../listState'
import { useLabels, useSettings } from '../settings'
import { Presence } from '../components/Presence'
import { PeekPanel, usePeeked } from '../components/Peek'

const FILTER_KEYS = ['level', 'status', 'category', 'used']
const DEFAULTS = { group: 'category', sort: 'initial' }
const USED: [string, string][] = [['used', 'Used by characters'], ['unused', 'Not used yet']]

/** The fields of a guest, editing and new. For Custom, the category's own name is edited under it (custom_label). */
const GUEST_FIELDS: DialogField[] = [
  { key: 'initial', label: 'Initial', required: true, narrow: true },
  { key: 'name', label: 'Name', required: true },
  { key: 'category', label: 'Category', required: true, render: (v, set, { values, patch, invalid }) => (
    <CategorySelect value={v as Category | ''} onChange={set} invalid={invalid} customLabel={values.custom_label} onCustomLabel={(custom_label) => patch({ custom_label })} />
  ) },
  ...LEVEL_AND_NOTES,
]

export default function GuestsPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const { categoryLabel } = useSettings()
  const [rows, setRows] = useState<Guest[] | null>(() => peek('/api/content/guests'))
  const [err, setErr] = useState('')
  const [view, setView] = useListView('/library/guests', params, FILTER_KEYS, DEFAULTS)
  const fold = useFoldState(`guests-${view.group}`)
  const [editing, setEditing] = useState<number | null>(() => Number(params.get('open')) || null)
  // a character of the dialog's "Used by" opens that character's panel here
  const [peeked, setPeeked] = usePeeked()
  const [focusKey, setFocusKey] = useState<string | null>(() => (params.get('highlight') ? `r:${params.get('highlight')}` : null))
  const load = useCallback(() => { api.get<Guest[]>('/api/content/guests').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])
  const [creating, setCreating] = useState(() => params.get('new') === '1') // ?new=1: the palette's New
  const custom = useCustomLabel()
  const saveCustom = (v: Record<string, string>) => custom.save(v.category, v.custom_label)
  const created = (x: Guest, closing: boolean) => {
    load()
    if (closing) { setView({ q: '', filters: {} }); setFocusKey(`r:${x.id}`) }
  }

  const catName = (c: string) => (c === 'none' ? 'No category yet' : categoryLabel(c as Category) ?? c)
  const fields: FilterField[] = useMemo(() => [
    levelField(rows ?? [], (g) => g.level_effective),
    { key: 'category', label: 'Category', values: [...CATEGORIES.map((c) => [c, categoryLabel(c) ?? c] as [string, string]), ['none', 'No category yet']] },
    { key: 'status', label: 'Status', values: ITEM_STATUS.map(([k, l]) => [k, l] as [string, string]) },
    { key: 'used', label: 'Used', values: USED },
  ], [rows, categoryLabel])
  const f = view.filters
  const shown = useMemo(() => (rows ?? []).filter((g) =>
    matches(view.q, [g.initial, g.name, g.notes])
    && levelPasses(f.level, g.level_effective)
    && (!f.category || (f.category === 'none' ? !g.category : g.category === f.category))
    && (!f.status || itemStatus(g) === f.status)
    && (!f.used || (f.used === 'used') === (g.used_by ?? 0) > 0)), [rows, view.q, f])
  const sorted = useMemo(() => {
    const key: Record<string, (g: Guest) => unknown> = {
      initial: (g) => g.initial, name: (g) => g.name, level: (g) => g.level_effective, used: (g) => g.used_by ?? 0,
    }
    const k = key[view.sort] ?? key.initial
    return [...shown].sort((a, b) => compare(k(a), k(b), view.dir) || a.id - b.id)
  }, [shown, view.sort, view.dir])
  const groups: ListGroup<Guest>[] = useMemo(() => {
    if (view.group === 'category') {
      const order = ['none', ...CATEGORIES]
      return groupRows(sorted, (g) => g.category ?? 'none', catName, (a, b) => order.indexOf(a) - order.indexOf(b))
    }
    if (view.group === 'level') return groupRows(sorted, (g) => String(g.level_effective ?? 'none'), (k) => (k === 'none' ? 'No level yet' : `Level ${k}`), levelOrder('asc'))
    return [{ key: 'all', label: '', count: sorted.length, rows: sorted }]
  }, [sorted, view.group]) // eslint-disable-line react-hooks/exhaustive-deps

  const g = rows?.find((x) => x.id === editing)
  return (
    <div className="page">
      <LibraryHeader title={L.t('guests')}
        line={<>One {L.lc('guest')} per pinyin initial, with a name and a category. Each gets a {L.kind('guest')} card.</>} />
      {err && <p className="error">{err}</p>}
      {rows && (
        <ListToolbar view={view} setView={setView} fields={fields}
          groups={[{ id: 'none', label: 'None' }, { id: 'category', label: 'Category' }, { id: 'level', label: 'Level' }]}
          sorts={[{ id: 'initial', label: 'Initial' }, { id: 'name', label: 'Name' }, { id: 'level', label: 'Level' }, { id: 'used', label: 'Used by' }]}
          shown={shown.length} total={rows.length} noun={L.lc('guest')} nouns={L.lc('guests')} placeholder="Search initial, name or notes…"
          onFold={(all) => fold.setAll(all ? groups.map((x) => x.key) : [])} allFolded={groups.every((x) => !fold.isOpen(x.key))}
          actions={<>
            <NewButton label={`New ${L.lc('guest')}`} onNew={() => setCreating(true)} />
          </>} />
      )}
      {!rows && !err && <ListSkeleton />}
      {rows && rows.length === 0 && <EmptyState title={`No ${L.lc('guests')} yet`}>Add one with New {L.lc('guest')}, or import them in <a href="#/import">Import and backup</a>.</EmptyState>}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun={L.lc('guests')} onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList label={L.t('guests')} groups={groups} grouped={view.group !== 'none'} fold={fold}
          columns={[
            { key: 'initial', width: '3.5rem', label: 'Initial' }, { key: 'name', width: 'minmax(8rem, 1.4fr)', label: 'Name' },
            { key: 'category', width: 'minmax(6rem, 1fr)', label: 'Category' }, { key: 'level', width: '4.5rem', label: 'Level' },
            { key: 'used', width: '4.5rem', label: 'Used' }, { key: 'due', width: 'var(--col-due)', label: 'Due' },
            { key: 'status', width: 'var(--col-status)', label: 'Status' },
          ]} statusLabels={ITEM_STATUS.map(([, l]) => l)} focusKey={focusKey} onFocusDone={() => setFocusKey(null)}
          rowKey={(x) => x.id} onOpen={(x) => setEditing(x.id)} rowClass={(x) => (x.card_suspended ? 'is-suspended' : undefined)}
          renderRow={(x, show) => {
            const st = itemStatus(x)
            return (
              <>
                <span className="cell-key k-guest">{x.initial}</span>
                <span className="cell-main">{x.name ?? <span className="muted">no name yet</span>}</span>
                {show('category') && <span className="cell-sub muted">{x.category ? categoryLabel(x.category) : 'No category'}</span>}
                {show('level') && <span className="cell-num">{x.level_effective != null ? `Level ${x.level_effective}` : '—'}</span>}
                {show('used') && <span className="cell-num">{x.used_by ?? 0} used</span>}
                {show('due') && <span className="cell-due">{itemDue(x)}</span>}
                {show('status') && <span className="cell-status"><StatusChip status={st} label={statusLabel(st)} /></span>}
              </>
            )
          }} />
      )}
      <Presence>{g && (
        <ItemDialog entity="guests" id={g.id} title={`${L.lc('guest')} ${g.initial}`} keyText={g.initial} suspended={!!g.card_suspended}
          usedBy={g.used_by ?? 0} usedHref={`#/library/characters?guest_id=${g.id}`} onClose={() => setEditing(null)} onSaved={load}
          initial={{ initial: g.initial, name: g.name ?? '', category: g.category ?? '', level: g.level != null ? String(g.level) : '', notes: g.notes ?? '', custom_label: custom.current }}
          fields={GUEST_FIELDS} afterSave={saveCustom}
          onOpenCharacter={(id) => { setEditing(null); setPeeked({ kind: 'character', id }) }} />
      )}</Presence>
      <Presence>{creating && (
        <CreateDialog<Guest> entity="guests" noun={L.lc('guest')} fields={GUEST_FIELDS} sticky={['level', 'category', 'custom_label']} afterSave={saveCustom}
          empty={{ initial: '', name: '', category: '', level: '', notes: '', custom_label: custom.current }} nameOf={(x) => x.initial}
          onCreated={created} onUndone={load} onClose={() => setCreating(false)} />
      )}</Presence>
      <Presence>{peeked && <PeekPanel item={peeked} onOpen={setPeeked} onClose={() => setPeeked(null)} />}</Presence>
    </div>
  )
}
