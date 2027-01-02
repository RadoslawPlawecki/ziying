/* Objects: the components of characters. Rows are read-only; Enter or a click opens the edit dialog. */
import ErrorPage, { GonePage } from '../components/ErrorPage'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, peek, type Obj } from '../api'
import EmptyState from '../components/EmptyState'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import Icon from '../components/Icon'
import ObjectDialog, { OBJECT_FIELDS, StrokePreview } from '../components/ObjectDialog'
import { ITEM_STATUS, itemDue, itemStatus, statusLabel } from '../components/ItemFilters'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import CreateDialog from '../components/CreateDialog'
import { NewButton } from '../components/ListTools'
import { PHONE, useMedia } from '../components/media'
import { dueColumn, endColumns, itemColumn, levelColumn, NAME } from '../components/tableColumns'
import { compare, matches, useFoldState, useListView } from '../listState'
import { gifName, strokeGifFor, uploadMedia } from '../media'
import { useLabels } from '../settings'
import { itemTitle } from '../toastText'
import { Presence } from '../components/Presence'
import { TipSpan } from '../components/TipButton'
import { PeekPanel, usePeeked } from '../components/Peek'

const FILTER_KEYS = ['level', 'status', 'used', 'gif', 'linked']
const DEFAULTS = { group: 'level', sort: 'level' }

export default function ObjectsPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const [rows, setRows] = useState<Obj[] | null>(() => peek('/api/content/objects'))
  const [failed, setFailed] = useState<unknown>(null)
  const [gone, setGone] = useState(false) // the address names one that was deleted
  const [view, setView] = useListView('/library/objects', params, FILTER_KEYS, DEFAULTS)
  const fold = useFoldState(`objects-${view.group}`)
  const [editing, setEditing] = useState<number | null>(() => Number(params.get('open')) || null)
  // a character chip in the dialog opens that character's panel here
  const [peeked, setPeeked] = usePeeked()
  // the address can name another object while the page is open (a link to the object, as the character form has)
  const opened = Number(params.get('open')) || null
  useEffect(() => {
    if (opened) {
      setPeeked(null)
      setEditing(opened)
    }
  }, [opened, setPeeked])
  const [focusKey, setFocusKey] = useState<string | null>(() => (params.get('highlight') ? `r:${params.get('highlight')}` : null))
  const load = useCallback(
    () =>
      api
        .get<Obj[]>('/api/content/objects')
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
  const created = (x: Obj, closing: boolean) => {
    load()
    // a GIF the same way as characters, when stroke data exists; the object is added even if this fails
    // (a linked object already has its character's)
    if (!x.stroke_gif_path)
      strokeGifFor(x.glyph)
        .then((blob) => blob && uploadMedia('stroke', { object_id: x.id }, blob, gifName(x.glyph)).then(load))
        .catch(() => {})
    if (closing) {
      setView({ q: '', filters: {} })
      setFocusKey(`r:${x.id}`)
    }
  }
  // a GIF it has, one that can still be made, or none possible (no stroke data for the glyph)
  const gifState = (o: Obj) => (o.stroke_gif_path ? 'yes' : o.has_stroke_data === false ? 'na' : 'no')

  const fields: FilterField[] = useMemo(
    () => [
      levelField(rows ?? [], (o) => o.level_effective),
      { key: 'status', label: 'Status', values: ITEM_STATUS.map(([k, l]) => [k, l] as [string, string]) },
      {
        key: 'used',
        label: 'Used',
        values: [
          ['used', 'Used by characters'],
          ['unused', 'Not used yet'],
        ],
      },
      {
        key: 'gif',
        label: 'Stroke GIF',
        values: [
          ['yes', 'Has a GIF'],
          ['no', 'No GIF yet'],
          ['na', 'N/A (no stroke data)'],
        ],
      },
      {
        key: 'linked',
        label: 'Linked to a character',
        values: [
          ['yes', 'Yes'],
          ['no', 'No'],
        ],
      },
    ],
    [rows],
  )
  const f = view.filters
  const phone = useMedia(PHONE)
  const shown = useMemo(
    () =>
      (rows ?? []).filter(
        (o) =>
          matches(view.q, [o.glyph, o.meaning, o.notes]) &&
          levelPasses(f.level, o.level_effective) &&
          (!f.status || itemStatus(o) === f.status) &&
          (!f.used || (f.used === 'used') === (o.used_by ?? 0) > 0) &&
          (!f.linked || (f.linked === 'yes') === !!o.character) &&
          (!f.gif || gifState(o) === f.gif),
      ),
    [rows, view.q, f],
  )
  const sorted = useMemo(() => {
    const key: Record<string, (o: Obj) => unknown> = {
      level: (o) => o.level_effective,
      meaning: (o) => o.meaning,
      glyph: (o) => o.glyph,
      used: (o) => o.used_by ?? 0,
    }
    const k = Object.hasOwn(key, view.sort) ? key[view.sort] : key.level
    return [...shown].sort((a, b) => compare(k(a), k(b), view.dir) || a.id - b.id)
  }, [shown, view.sort, view.dir])
  const groups: ListGroup<Obj>[] = useMemo(
    () =>
      view.group === 'level'
        ? groupRows(
            sorted,
            (o) => String(o.level_effective ?? 'none'),
            (k) => (k === 'none' ? 'No level yet' : `Level ${k}`),
            levelOrder(view.sort === 'level' ? view.dir : 'asc'),
          )
        : [{ key: 'all', label: '', count: sorted.length, rows: sorted }],
    [sorted, view.group, view.sort, view.dir],
  )

  const o = rows?.find((x) => x.id === editing)
  if (failed && !rows) return <ErrorPage error={failed} retry={load} />
  if (gone)
    return (
      <GonePage
        what={L.lc('object')}
        list={L.t('objects')}
        href="/library/objects"
        onLeave={() => {
          setGone(false)
          setEditing(null)
        }}
      />
    )
  return (
    <div className="page">
      <LibraryHeader
        title={L.t('objects')}
        line={<>The components of characters: a glyph and its meaning. Each gets an {L.kind('object')} card and, with stroke data, a stroke-order GIF.</>}
      />
      {rows && (
        <ListToolbar
          view={view}
          setView={setView}
          fields={fields}
          groups={[
            { id: 'none', label: 'None' },
            { id: 'level', label: 'Level' },
          ]}
          sorts={[
            { id: 'level', label: 'Level' },
            { id: 'meaning', label: 'Meaning' },
            { id: 'glyph', label: 'Glyph' },
            { id: 'used', label: 'Used by' },
          ]}
          shown={shown.length}
          total={rows.length}
          noun={L.lc('object')}
          nouns={L.lc('objects')}
          placeholder="Search glyph, meaning or notes…"
          onFold={(all) => fold.setAll(all ? groups.map((x) => x.key) : [])}
          allFolded={groups.every((x) => !fold.isOpen(x.key))}
          actions={
            <>
              <NewButton label={`New ${L.lc('object')}`} onNew={() => setCreating(true)} />
            </>
          }
        />
      )}
      {!rows && <ListSkeleton />}
      {rows && rows.length === 0 && (
        <EmptyState title={`No ${L.lc('objects')} yet`}>
          Add one with New {L.lc('object')}, or import them in <a href="#/import">Import and backup</a>.
        </EmptyState>
      )}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun={L.lc('objects')} onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList
          label={L.t('objects')}
          groups={groups}
          grouped={view.group !== 'none'}
          fold={fold}
          table
          columns={[
            itemColumn('glyph', '3rem'),
            { key: 'meaning', width: NAME, label: 'Meaning' },
            levelColumn(view.group === 'level'),
            { key: 'used', width: '16%', label: 'Used in', hideBelow: 700 },
            dueColumn('18%'),
            ...endColumns(),
          ]}
          focusKey={focusKey}
          onFocusDone={() => setFocusKey(null)}
          rowKey={(x) => x.id}
          onOpen={(x) => setEditing(x.id)}
          rowClass={(x) => (x.card_suspended ? 'is-suspended' : undefined)}
          history={(x) => ({ entity: 'objects', id: x.id, name: x.glyph, noun: L.lc('object'), reviewed: x.reviewed })}
          renderRow={(x, show, clock) => {
            const st = itemStatus(x)
            const gif = gifState(x)
            return (
              <>
                <span className="cell-hanzi" lang="zh-CN">
                  {x.glyph}
                </span>
                <span className="cell-main">{x.meaning ?? <span className="muted">no meaning yet</span>}</span>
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
                {show('actions') && (
                  <span className="cell-actions">
                    <TipSpan
                      className={gif === 'yes' ? 'media-on' : 'media-off'}
                      label={gif === 'yes' ? 'Has a stroke GIF' : gif === 'na' ? 'No stroke data for a GIF' : 'No stroke GIF yet'}
                      tip={gif === 'yes' ? 'Has a stroke GIF' : gif === 'na' ? 'No stroke data for a GIF' : 'No stroke GIF yet'}
                    >
                      <Icon name="gif" size={14} />
                    </TipSpan>
                    {clock}
                  </span>
                )}
              </>
            )
          }}
        />
      )}
      <Presence>
        {o && (
          <ObjectDialog
            key={o.id}
            o={o}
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
          <CreateDialog<Obj>
            entity="objects"
            noun={L.lc('object')}
            fields={OBJECT_FIELDS}
            visual={(v) => <StrokePreview glyph={v.glyph.trim()} />}
            empty={{ glyph: '', meaning: '', level: '', notes: '' }}
            nameOf={(x) => itemTitle(x.glyph, x.meaning)}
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
