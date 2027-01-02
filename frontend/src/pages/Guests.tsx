/* Guests: one per pinyin initial. Rows are read-only; Enter or a click opens the edit dialog. */
import ErrorPage, { GonePage } from '../components/ErrorPage'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, peek, type Guest } from '../api'
import EmptyState from '../components/EmptyState'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import GuestDialog, { GUEST_FIELDS } from '../components/GuestDialog'
import { ITEM_STATUS, itemDue, itemStatus, statusLabel } from '../components/ItemFilters'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import CreateDialog from '../components/CreateDialog'
import { NewButton } from '../components/ListTools'
import { NO_CATEGORY } from '../components/Pickers'
import { PHONE, useMedia } from '../components/media'
import { dueColumn, endColumns, itemColumn, levelColumn, NAME } from '../components/tableColumns'
import { compare, matches, useFoldState, useListView } from '../listState'
import { useLabels, useSettings } from '../settings'
import { itemTitle } from '../toastText'
import { Presence } from '../components/Presence'
import { PeekPanel, usePeeked } from '../components/Peek'

const FILTER_KEYS = ['level', 'status', 'category', 'used']
const DEFAULTS = { group: 'category', sort: 'initial' }
const USED: [string, string][] = [
  ['used', 'Used by characters'],
  ['unused', 'Not used yet'],
]

export default function GuestsPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const { categories } = useSettings()
  const [rows, setRows] = useState<Guest[] | null>(() => peek('/api/content/guests'))
  const [failed, setFailed] = useState<unknown>(null)
  const [gone, setGone] = useState(false) // the address names one that was deleted
  const [asked, setView] = useListView('/library/guests', params, FILTER_KEYS, DEFAULTS)
  // by the categories there are: without any there is nothing to group or filter by, and a deleted one filters nothing
  const view = useMemo(() => {
    const at = asked.filters.category
    const known = !at || (categories.length > 0 && (at === 'none' || categories.some((c) => String(c.id) === at)))
    const group = asked.group === 'category' && !categories.length ? 'none' : asked.group
    return known && group === asked.group ? asked : { ...asked, group, filters: known ? asked.filters : { ...asked.filters, category: '' } }
  }, [asked, categories])
  const fold = useFoldState(`guests-${view.group}`)
  const [editing, setEditing] = useState<number | null>(() => Number(params.get('open')) || null)
  // the address can name another guest while the page is open
  const opened = Number(params.get('open')) || null
  useEffect(() => {
    if (opened) {
      setPeeked(null)
      setEditing(opened)
    }
  }, [opened]) // eslint-disable-line react-hooks/exhaustive-deps
  // a character of the dialog's "Used by" opens that character's panel here
  const [peeked, setPeeked] = usePeeked()
  const [focusKey, setFocusKey] = useState<string | null>(() => (params.get('highlight') ? `r:${params.get('highlight')}` : null))
  const load = useCallback(
    () =>
      api
        .get<Guest[]>('/api/content/guests')
        .then((r) => {
          setRows(r)
          setFailed(null)
          return r
        })
        .catch((e) => {
          setFailed(e)
          return null
        }),
    [],
  )
  useEffect(() => {
    const asked = Number(params.get('open')) || null
    void load().then((r) => {
      if (r && asked && !r.some((x) => x.id === asked)) setGone(true)
    })
  }, [load]) // eslint-disable-line react-hooks/exhaustive-deps
  /** Open on the card of one the user already has: its dialog in place of this one, here */
  const openExisting = (x: number) => {
    void load()
    setEditing(x)
  }
  const [creating, setCreating] = useState(() => params.get('new') === '1') // ?new=1: the palette's New
  const created = (x: Guest, closing: boolean) => {
    load()
    if (closing) {
      setView({ q: '', filters: {} })
      setFocusKey(`r:${x.id}`)
    }
  }

  const fields: FilterField[] = useMemo(
    () => [
      levelField(rows ?? [], (g) => g.level_effective),
      ...(categories.length
        ? [
            {
              key: 'category',
              label: 'Category',
              values: [...categories.map((c) => [String(c.id), c.name] as [string, string]), ['none', NO_CATEGORY] as [string, string]],
            },
          ]
        : []),
      { key: 'status', label: 'Status', values: ITEM_STATUS.map(([k, l]) => [k, l] as [string, string]) },
      { key: 'used', label: 'Used', values: USED },
    ],
    [rows, categories],
  )
  const f = view.filters
  const phone = useMedia(PHONE)
  const shown = useMemo(
    () =>
      (rows ?? []).filter(
        (g) =>
          matches(view.q, [g.initial, g.name, g.notes]) &&
          levelPasses(f.level, g.level_effective) &&
          (!f.category || (f.category === 'none' ? g.category_id == null : String(g.category_id) === f.category)) &&
          (!f.status || itemStatus(g) === f.status) &&
          (!f.used || (f.used === 'used') === (g.used_by ?? 0) > 0),
      ),
    [rows, view.q, f],
  )
  const sorted = useMemo(() => {
    const key: Record<string, (g: Guest) => unknown> = {
      initial: (g) => g.initial,
      name: (g) => g.name,
      level: (g) => g.level_effective,
      used: (g) => g.used_by ?? 0,
    }
    const k = Object.hasOwn(key, view.sort) ? key[view.sort] : key.initial
    return [...shown].sort((a, b) => compare(k(a), k(b), view.dir) || a.id - b.id)
  }, [shown, view.sort, view.dir])
  const groups: ListGroup<Guest>[] = useMemo(() => {
    if (view.group === 'category') {
      const order = [...categories.map((c) => String(c.id)), 'none']
      const name = (k: string) => categories.find((c) => String(c.id) === k)?.name ?? NO_CATEGORY
      return groupRows(
        sorted,
        (g) => String(g.category_id ?? 'none'),
        name,
        (a, b) => order.indexOf(a) - order.indexOf(b),
      )
    }
    if (view.group === 'level')
      return groupRows(
        sorted,
        (g) => String(g.level_effective ?? 'none'),
        (k) => (k === 'none' ? 'No level yet' : `Level ${k}`),
        levelOrder('asc'),
      )
    return [{ key: 'all', label: '', count: sorted.length, rows: sorted }]
  }, [sorted, view.group, categories])

  const g = rows?.find((x) => x.id === editing)
  if (failed && !rows) return <ErrorPage error={failed} retry={load} />
  if (gone)
    return (
      <GonePage
        what={L.lc('guest')}
        list={L.t('guests')}
        href="/library/guests"
        onLeave={() => {
          setGone(false)
          setEditing(null)
        }}
      />
    )
  return (
    <div className="page">
      <LibraryHeader
        title={L.t('guests')}
        line={
          <>
            One {L.lc('guest')} per pinyin initial, with a name. Each gets a {L.kind('guest')} card.
          </>
        }
      />
      {rows && (
        <ListToolbar
          view={view}
          setView={setView}
          fields={fields}
          groups={[{ id: 'none', label: 'None' }, ...(categories.length ? [{ id: 'category', label: 'Category' }] : []), { id: 'level', label: 'Level' }]}
          sorts={[
            { id: 'initial', label: 'Initial' },
            { id: 'name', label: 'Name' },
            { id: 'level', label: 'Level' },
            { id: 'used', label: 'Used by' },
          ]}
          shown={shown.length}
          total={rows.length}
          noun={L.lc('guest')}
          nouns={L.lc('guests')}
          placeholder="Search initial, name or notes…"
          onFold={(all) => fold.setAll(all ? groups.map((x) => x.key) : [])}
          allFolded={groups.every((x) => !fold.isOpen(x.key))}
          actions={
            <>
              <NewButton label={`New ${L.lc('guest')}`} onNew={() => setCreating(true)} />
            </>
          }
        />
      )}
      {!rows && <ListSkeleton />}
      {rows && rows.length === 0 && (
        <EmptyState title={`No ${L.lc('guests')} yet`}>
          Add one with New {L.lc('guest')}, or import them in <a href="#/import">Import and backup</a>.
        </EmptyState>
      )}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun={L.lc('guests')} onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList
          label={L.t('guests')}
          groups={groups}
          grouped={view.group !== 'none'}
          fold={fold}
          table
          columns={[
            itemColumn('initial', '3.5rem', 'Initial'),
            { key: 'name', width: NAME, label: 'Name' },
            ...(view.group === 'category' || !categories.length ? [] : [{ key: 'category', width: '14%', label: 'Category', hideBelow: 900 }]),
            levelColumn(view.group === 'level'),
            { key: 'used', width: '12%', label: 'Used in', hideBelow: 700 },
            dueColumn('18%'),
            ...endColumns(),
          ]}
          focusKey={focusKey}
          onFocusDone={() => setFocusKey(null)}
          rowKey={(x) => x.id}
          onOpen={(x) => setEditing(x.id)}
          rowClass={(x) => (x.card_suspended ? 'is-suspended' : undefined)}
          history={(x) => ({ entity: 'guests', id: x.id, name: x.initial, noun: L.lc('guest'), reviewed: x.reviewed })}
          renderRow={(x, show, clock) => {
            const st = itemStatus(x)
            return (
              <>
                <span className="cell-key k-guest">{x.initial}</span>
                <span className="cell-main">{x.name ?? <span className="muted">no name yet</span>}</span>
                {show('category') && <span className="cell-sub muted">{x.category ?? NO_CATEGORY}</span>}
                {show('level') && (
                  <span className="cell-num">
                    {x.level_effective != null ? (
                      <>
                        <span className="cell-word">Level </span>
                        {x.level_effective}
                      </>
                    ) : (
                      '—'
                    )}
                  </span>
                )}
                {show('used') && <span className="cell-num">{x.used_by ?? 0}</span>}
                {show('due') && <span className="cell-due">{itemDue(x, phone)}</span>}
                {show('status') && (
                  <span className="cell-status">
                    <StatusChip status={st} label={statusLabel(st)} />
                  </span>
                )}
                {show('actions') && <span className="cell-actions">{clock}</span>}
              </>
            )
          }}
        />
      )}
      <Presence>
        {g && (
          <GuestDialog
            key={g.id}
            g={g}
            onClose={() => setEditing(null)}
            onOpenExisting={openExisting}
            onSaved={load}
            onOpenCharacter={(id) => {
              setEditing(null)
              setPeeked({ kind: 'character', id })
            }}
          />
        )}
      </Presence>
      <Presence>
        {creating && (
          <CreateDialog<Guest>
            entity="guests"
            noun={L.lc('guest')}
            fields={GUEST_FIELDS}
            sticky={['level', 'category_id']}
            empty={{ initial: '', name: '', category_id: '', level: '', notes: '' }}
            nameOf={(x) => itemTitle(x.initial, x.name)}
            onCreated={created}
            onUndone={load}
            onClose={() => setCreating(false)}
            onOpenExisting={openExisting}
          />
        )}
      </Presence>
      <Presence>{peeked && <PeekPanel item={peeked} onOpen={setPeeked} onClose={() => setPeeked(null)} onChange={load} />}</Presence>
    </div>
  )
}
