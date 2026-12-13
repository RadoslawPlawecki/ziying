/* Objects: the components of characters. Rows are read-only; Enter or a click opens the edit dialog. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, peek, mediaUrl, type Obj } from '../api'
import { refreshCounts } from '../App'
import { GlyphSlot } from '../components/CardLayout'
import EmptyState from '../components/EmptyState'
import { type GifHandle } from '../components/GifPlayer'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import Icon from '../components/Icon'
import ItemDialog from '../components/ItemDialog'
import { ITEM_STATUS, itemStatus, statusLabel } from '../components/ItemFilters'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import { AddField, useAddRow } from '../components/ListTools'
import { compare, matches, useFoldState, useListView } from '../listState'
import { gifName, strokeGifFor, uploadMedia } from '../media'
import { useLabels } from '../settings'
import { Presence } from '../components/Presence'
import { PeekPanel, type PeekItem } from '../components/Peek'

const FILTER_KEYS = ['level', 'status', 'used', 'gif']
const DEFAULTS = { group: 'level', sort: 'level' }

export default function ObjectsPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const [rows, setRows] = useState<Obj[] | null>(() => peek('/api/content/objects'))
  const [err, setErr] = useState('')
  const [view, setView] = useListView('/library/objects', params, FILTER_KEYS, DEFAULTS)
  const fold = useFoldState(`objects-${view.group}`)
  const [editing, setEditing] = useState<number | null>(() => Number(params.get('open')) || null)
  // a character chip in the dialog opens that character's panel here
  const [peeked, setPeeked] = useState<PeekItem | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(() => (params.get('highlight') ? `r:${params.get('highlight')}` : null))
  const [noData, setNoData] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState<number | null>(null)
  const load = useCallback(() => { api.get<Obj[]>('/api/content/objects').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])
  const add = useAddRow({ glyph: '', meaning: '', level: '' }, {
    toast: (o: Obj) => `${L.t('object')} ${o.glyph} ${o.meaning ?? ''} added`.trim(),
    undo: (o: Obj) => api.del(`/api/content/objects/${o.id}`),
    onAdded: (o: Obj) => { setView({ q: '', filters: {} }); setFocusKey(`r:${o.id}`); load(); refreshCounts() },
    onUndone: () => { load(); refreshCounts() },
  })
  const create = () => add.submit(async (v) => {
    const o = await api.post<Obj>('/api/content/objects', { ...v, level: v.level ? Number(v.level) : null })
    // a GIF the same way as characters, when stroke data exists; the object is added even if this fails
    strokeGifFor(o.glyph).then((blob) => blob && uploadMedia('stroke', { object_id: o.id }, blob, gifName(o.glyph)).then(load)).catch(() => {})
    return o
  })
  const makeGif = async (o: Obj) => {
    setBusy(o.id)
    try {
      const blob = await strokeGifFor(o.glyph)
      if (!blob) setNoData((n) => new Set(n).add(o.id))
      else { await uploadMedia('stroke', { object_id: o.id }, blob, gifName(o.glyph)); load() }
    } finally { setBusy(null) }
  }
  // a GIF it has, one that can still be made, or none possible (no stroke data for the glyph)
  const gifState = (o: Obj) => (o.stroke_gif_path ? 'yes' : o.has_stroke_data === false || noData.has(o.id) ? 'na' : 'no')

  const fields: FilterField[] = useMemo(() => [
    levelField(rows ?? [], (o) => o.level_effective),
    { key: 'status', label: 'Status', values: ITEM_STATUS.map(([k, l]) => [k, l] as [string, string]) },
    { key: 'used', label: 'Used', values: [['used', 'Used by characters'], ['unused', 'Not used yet']] },
    { key: 'gif', label: 'Stroke GIF', values: [['yes', 'Has a GIF'], ['no', 'No GIF yet'], ['na', 'N/A (no stroke data)']] },
  ], [rows])
  const f = view.filters
  const shown = useMemo(() => (rows ?? []).filter((o) =>
    matches(view.q, [o.glyph, o.meaning, o.notes])
    && levelPasses(f.level, o.level_effective)
    && (!f.status || itemStatus(o) === f.status)
    && (!f.used || (f.used === 'used') === (o.used_by ?? 0) > 0)
    && (!f.gif || gifState(o) === f.gif)), [rows, view.q, f, noData]) // eslint-disable-line react-hooks/exhaustive-deps
  const sorted = useMemo(() => {
    const key: Record<string, (o: Obj) => unknown> = {
      level: (o) => o.level_effective, meaning: (o) => o.meaning, glyph: (o) => o.glyph, used: (o) => o.used_by ?? 0,
    }
    const k = key[view.sort] ?? key.level
    return [...shown].sort((a, b) => compare(k(a), k(b), view.dir) || a.id - b.id)
  }, [shown, view.sort, view.dir])
  const groups: ListGroup<Obj>[] = useMemo(() => (view.group === 'level'
    ? groupRows(sorted, (o) => String(o.level_effective ?? 'none'), (k) => (k === 'none' ? 'No level yet' : `Level ${k}`), levelOrder(view.sort === 'level' ? view.dir : 'asc'))
    : [{ key: 'all', label: '', count: sorted.length, rows: sorted }]), [sorted, view.group, view.sort, view.dir])

  const o = rows?.find((x) => x.id === editing)
  return (
    <div className="page">
      <LibraryHeader title={L.t('objects')}
        line={<>The components of characters: a glyph and its meaning. Each gets an {L.kind('object')} card and, with stroke data, a stroke-order GIF.</>}
        primary={<button type="button" className="btn primary" onClick={() => add.first.current?.focus()}><Icon name="plus" />New {L.lc('object')}</button>} />
      {err && <p className="error">{err}</p>}
      {rows && rows.length > 0 && (
        <ListToolbar view={view} setView={setView} fields={fields}
          groups={[{ id: 'none', label: 'None' }, { id: 'level', label: 'Level' }]}
          sorts={[{ id: 'level', label: 'Level' }, { id: 'meaning', label: 'Meaning' }, { id: 'glyph', label: 'Glyph' }, { id: 'used', label: 'Used by' }]}
          shown={shown.length} total={rows.length} noun={L.lc('object')} nouns={L.lc('objects')} placeholder="Search glyph, meaning or notes…"
          onFold={(all) => fold.setAll(all ? groups.map((x) => x.key) : [])} allFolded={groups.every((x) => !fold.isOpen(x.key))} />
      )}
      <form className="add-row" onSubmit={(e) => { e.preventDefault(); create() }} aria-label={`Add an ${L.lc('object')}`}>
        <AddField name="glyph" error={add.errors.glyph}>
          <input ref={add.first} {...add.input('glyph', 'Glyph')} className="glyph" lang="zh-CN" placeholder="Glyph" onChange={(e) => add.set('glyph', e.target.value)} />
        </AddField>
        <AddField name="meaning" error={add.errors.meaning}>
          <input {...add.input('meaning', 'Meaning')} placeholder="Meaning" onChange={(e) => add.set('meaning', e.target.value)} />
        </AddField>
        <AddField name="level" error={add.errors.level} className="narrow">
          <input {...add.input('level', 'Level')} inputMode="numeric" placeholder="Level" onChange={(e) => add.set('level', e.target.value.replace(/\D/g, ''))} />
        </AddField>
        <button className="btn" disabled={add.busy || !add.values.glyph.trim() || !add.values.meaning.trim()}>Add {L.lc('object')}</button>
        {add.errors.form && <p className="error add-form-error" role="alert">{add.errors.form}</p>}
      </form>
      {!rows && !err && <ListSkeleton />}
      {rows && rows.length === 0 && <EmptyState title={`No ${L.lc('objects')} yet`}>Add one above, or import them in <a href="#/import">Import and backup</a>.</EmptyState>}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun={L.lc('objects')} onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList label={L.t('objects')} groups={groups} grouped={view.group !== 'none'} fold={fold}
          columns={[
            { key: 'glyph', width: '3rem' }, { key: 'meaning', width: 'minmax(8rem, 1.6fr)', label: 'Meaning' },
            { key: 'level', width: '4.5rem', label: 'Level' }, { key: 'used', width: '4.5rem', label: 'Used' },
            { key: 'status', width: 'var(--col-status)', label: 'Status' }, { key: 'gif', width: '28px' },
          ]} statusLabels={ITEM_STATUS.map(([, l]) => l)} focusKey={focusKey} onFocusDone={() => setFocusKey(null)}
          rowKey={(x) => x.id} onOpen={(x) => setEditing(x.id)} rowClass={(x) => (x.card_suspended ? 'is-suspended' : undefined)}
          renderRow={(x) => {
            const st = itemStatus(x)
            const gif = gifState(x)
            return (
              <>
                <span className="cell-hanzi" lang="zh-CN">{x.glyph}</span>
                <span className="cell-main">{x.meaning ?? <span className="muted">no meaning yet</span>}</span>
                <span className="cell-num">{x.level_effective != null ? `Level ${x.level_effective}` : '—'}</span>
                <span className="cell-num">{x.used_by ?? 0} used</span>
                <span className="cell-status"><StatusChip status={st} label={statusLabel(st)} /></span>
                <span className="cell-icon">
                  <span className={gif === 'yes' ? 'media-on' : 'media-off'} role="img"
                        aria-label={gif === 'yes' ? 'Has a stroke GIF' : gif === 'na' ? 'No stroke data for a GIF' : 'No stroke GIF yet'}
                        title={gif === 'yes' ? 'Has a stroke GIF' : gif === 'na' ? 'No stroke data for a GIF' : 'No stroke GIF yet'}><Icon name="gif" size={14} /></span>
                </span>
              </>
            )
          }} />
      )}
      <Presence>{o && (
        <ItemDialog entity="objects" id={o.id} title={`${L.lc('object')} ${o.glyph}`} keyText={o.glyph} suspended={!!o.card_suspended}
          heading={<>Edit {L.lc('object')} <span className="title-glyph" lang="zh-CN">{o.glyph}</span></>}
          usedBy={o.used_by ?? 0} usedHref={`#/library/characters?object_id=${o.id}`} onClose={() => setEditing(null)} onSaved={load}
          initial={{ glyph: o.glyph, meaning: o.meaning ?? '', level: o.level != null ? String(o.level) : '', notes: o.notes ?? '' }}
          fields={[
            { key: 'glyph', label: 'Glyph', required: true, className: 'glyph', lang: 'zh-CN', narrow: true },
            { key: 'meaning', label: 'Meaning', required: true },
            { key: 'level', label: 'Level', kind: 'level', hint: o.level_from_characters != null ? `From its characters: ${o.level_from_characters}` : undefined },
            { key: 'notes', label: 'Notes', kind: 'notes' },
          ]}
          visual={<ObjectStrokes o={o} gifState={gifState(o)} busy={busy === o.id} onMakeGif={() => makeGif(o)} />}
          onOpenCharacter={(id) => { setEditing(null); setPeeked({ kind: 'character', id }) }} />
      )}</Presence>
      {peeked && <PeekPanel item={peeked} onOpen={setPeeked} onClose={() => setPeeked(null)} />}
    </div>
  )
}

/** The dialog's right column: the stroke order at 160 × 160 on the paper background, Replay in its corner, and
 *  what can be done about a missing GIF. */
function ObjectStrokes({ o, gifState, busy, onMakeGif }: { o: Obj; gifState: string; busy: boolean; onMakeGif: () => void }) {
  const strokes = useRef<GifHandle>(null)
  return (
    <div className="dialog-visual">
      <div className="dialog-visual-box">
        <GlyphSlot key={o.id} glyph={o.glyph} mode="animate" size={160} ref={strokes} gif={o.stroke_gif_path ? mediaUrl(o.stroke_gif_path) : null} />
        <button type="button" className="btn ghost icon-btn dialog-replay" onClick={() => strokes.current?.restart()}
                aria-label="Replay the stroke order" title="Replay">
          <Icon name="replay" size={14} />
        </button>
      </div>
      {!o.stroke_gif_path && (gifState === 'na' || o.has_stroke_data === null
        ? <span className="muted tiny">{o.has_stroke_data === null ? 'Stroke data is not installed (Settings → Resources).' : `No stroke data for ${o.glyph}, so no GIF can be made.`}</span>
        : <button type="button" className="btn small" disabled={busy} onClick={onMakeGif}>Make the stroke GIF</button>)}
    </div>
  )
}
