/* Objects: the components of characters. Rows are read-only; Enter or a click opens the edit dialog. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, peek, mediaUrl, type Obj } from '../api'
import { GlyphSlot } from '../components/CardLayout'
import EmptyState from '../components/EmptyState'
import { type GifHandle } from '../components/GifPlayer'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import Icon from '../components/Icon'
import ItemDialog, { type DialogField } from '../components/ItemDialog'
import { linkBody, withLink } from '../components/ObjectLink'
import { LEVEL_AND_NOTES } from '../components/dialogFields'
import { ITEM_STATUS, itemDue, itemStatus, statusLabel } from '../components/ItemFilters'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import CreateDialog from '../components/CreateDialog'
import { NewButton } from '../components/ListTools'
import { compare, matches, useFoldState, useListView } from '../listState'
import { gifName, strokeGifFor, uploadMedia } from '../media'
import { useLabels } from '../settings'
import { loadStrokeData, strokeDataUrl } from '../strokes'
import { Presence } from '../components/Presence'
import { PeekPanel, usePeeked } from '../components/Peek'

const FILTER_KEYS = ['level', 'status', 'used', 'gif', 'linked']
const DEFAULTS = { group: 'level', sort: 'level' }

/** The fields of an object, editing and new. */
const OBJECT_FIELDS: DialogField[] = [
  { key: 'glyph', label: 'Glyph', required: true, className: 'glyph', lang: 'zh-CN', narrow: true },
  { key: 'meaning', label: 'Meaning', required: true },
  ...LEVEL_AND_NOTES,
]

export default function ObjectsPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const [rows, setRows] = useState<Obj[] | null>(() => peek('/api/content/objects'))
  const [err, setErr] = useState('')
  const [view, setView] = useListView('/library/objects', params, FILTER_KEYS, DEFAULTS)
  const fold = useFoldState(`objects-${view.group}`)
  const [editing, setEditing] = useState<number | null>(() => Number(params.get('open')) || null)
  // the address can name another object while the page is open ("Also an object" in the peek panel)
  const opened = Number(params.get('open')) || null
  useEffect(() => { if (opened) { setPeeked(null); setEditing(opened) } }, [opened])
  // a character chip in the dialog opens that character's panel here
  const [peeked, setPeeked] = usePeeked()
  const [focusKey, setFocusKey] = useState<string | null>(() => (params.get('highlight') ? `r:${params.get('highlight')}` : null))
  const [noData, setNoData] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState<number | null>(null)
  const load = useCallback(() => { api.get<Obj[]>('/api/content/objects').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])
  const [creating, setCreating] = useState(false)
  const created = (x: Obj, closing: boolean) => {
    load()
    // a GIF the same way as characters, when stroke data exists; the object is added even if this fails
    // (a linked object already has its character's)
    if (!x.stroke_gif_path) strokeGifFor(x.glyph).then((blob) => blob && uploadMedia('stroke', { object_id: x.id }, blob, gifName(x.glyph)).then(load)).catch(() => {})
    if (closing) { setView({ q: '', filters: {} }); setFocusKey(`r:${x.id}`) }
  }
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
    { key: 'linked', label: 'Linked to a character', values: [['yes', 'Yes'], ['no', 'No']] },
  ], [rows])
  const f = view.filters
  const shown = useMemo(() => (rows ?? []).filter((o) =>
    matches(view.q, [o.glyph, o.meaning, o.notes])
    && levelPasses(f.level, o.level_effective)
    && (!f.status || itemStatus(o) === f.status)
    && (!f.used || (f.used === 'used') === (o.used_by ?? 0) > 0)
    && (!f.linked || (f.linked === 'yes') === !!o.character)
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
        line={<>The components of characters: a glyph and its meaning. Each gets an {L.kind('object')} card and, with stroke data, a stroke-order GIF.</>} />
      {err && <p className="error">{err}</p>}
      {rows && (
        <ListToolbar view={view} setView={setView} fields={fields}
          groups={[{ id: 'none', label: 'None' }, { id: 'level', label: 'Level' }]}
          sorts={[{ id: 'level', label: 'Level' }, { id: 'meaning', label: 'Meaning' }, { id: 'glyph', label: 'Glyph' }, { id: 'used', label: 'Used by' }]}
          shown={shown.length} total={rows.length} noun={L.lc('object')} nouns={L.lc('objects')} placeholder="Search glyph, meaning or notes…"
          onFold={(all) => fold.setAll(all ? groups.map((x) => x.key) : [])} allFolded={groups.every((x) => !fold.isOpen(x.key))}
          actions={<>
            <NewButton label={`New ${L.lc('object')}`} onNew={() => setCreating(true)} />
          </>} />
      )}
      {!rows && !err && <ListSkeleton />}
      {rows && rows.length === 0 && <EmptyState title={`No ${L.lc('objects')} yet`}>Add one with New {L.lc('object')}, or import them in <a href="#/import">Import and backup</a>.</EmptyState>}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun={L.lc('objects')} onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList label={L.t('objects')} groups={groups} grouped={view.group !== 'none'} fold={fold}
          columns={[
            { key: 'glyph', width: '3rem' }, { key: 'meaning', width: 'minmax(8rem, 1.6fr)', label: 'Meaning' },
            { key: 'level', width: '4.5rem', label: 'Level' }, { key: 'used', width: '4.5rem', label: 'Used' },
            { key: 'due', width: 'var(--col-due)', label: 'Due' }, { key: 'status', width: 'var(--col-status)', label: 'Status' }, { key: 'gif', width: '28px' },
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
                <span className="cell-due">{itemDue(x)}</span>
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
          initial={{ glyph: o.glyph, meaning: o.meaning ?? '', level: o.level != null ? String(o.level) : '', notes: o.notes ?? '', character_id: o.character ? String(o.character.id) : '' }}
          fields={withLink(OBJECT_FIELDS, o, async () => { await api.put(`/api/content/objects/${o.id}`, { character_id: null }); load() })}
          extraBody={(v) => (o.character ? {} : linkBody(v))}
          deleteNote={o.character && <>The character <span lang="zh-CN">{o.character.hanzi}</span> stays as it is.</>}
          visual={(v) => (v.glyph.trim() === o.glyph
            ? <ObjectStrokes o={o} gifState={gifState(o)} busy={busy === o.id} onMakeGif={() => makeGif(o)} />
            : <StrokePreview glyph={v.glyph.trim()} />)}
          onOpenCharacter={(id) => { setEditing(null); setPeeked({ kind: 'character', id }) }} />
      )}</Presence>
      <Presence>{creating && (
        <CreateDialog<Obj> entity="objects" noun={L.lc('object')} fields={withLink(OBJECT_FIELDS, null)} toBody={linkBody} visual={(v) => <StrokePreview glyph={v.glyph.trim()} />}
          empty={{ glyph: '', meaning: '', level: '', notes: '', character_id: '' }} nameOf={(x) => x.glyph}
          onCreated={created} onUndone={load} onClose={() => setCreating(false)} />
      )}</Presence>
      {peeked && <PeekPanel item={peeked} onOpen={setPeeked} onClose={() => setPeeked(null)} />}
    </div>
  )
}

const PREVIEW_DELAY_MS = 200

/** The strokes of a glyph while it is typed (a new object, or another glyph for this one), from the local stroke
 *  data: the live animation with Replay, or a line saying why there is none. The GIF is made on saving. */
function StrokePreview({ glyph }: { glyph: string }) {
  const strokes = useRef<GifHandle>(null)
  // the glyph that was looked up last, and whether it has strokes
  const [found, setFound] = useState<{ glyph: string; has: boolean } | null>(null)
  useEffect(() => {
    if (!glyph) return
    let live = true
    const t = window.setTimeout(() => {
      loadStrokeData(strokeDataUrl(glyph)).then((d) => { if (live) setFound({ glyph, has: !!d?.strokes.length }) })
    }, PREVIEW_DELAY_MS)
    return () => { live = false; window.clearTimeout(t) }
  }, [glyph])
  const known = found?.glyph === glyph ? found : null
  return (
    <div className="dialog-visual">
      <div className="dialog-visual-box" aria-live="polite">
        {known?.has
          ? <>
              <GlyphSlot key={glyph} glyph={glyph} mode="animate" size={VISUAL_SIZE} ref={strokes} />
              <ReplayButton onClick={() => strokes.current?.restart()} />
            </>
          : <p className="dialog-visual-none">{!glyph ? 'Type a glyph to see its strokes' : known ? 'No stroke data for this glyph' : ''}</p>}
      </div>
    </div>
  )
}

/** The strokes in the dialog's 200 x 156 box. */
const VISUAL_SIZE = 154

function ReplayButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="btn ghost icon-btn dialog-replay" onClick={onClick} aria-label="Replay the stroke order" title="Replay">
      <Icon name="replay" size={14} />
    </button>
  )
}

/** The dialog's right column: the stroke order on the paper background, Replay in its corner, and what can be
 *  done about a missing GIF. */
function ObjectStrokes({ o, gifState, busy, onMakeGif }: { o: Obj; gifState: string; busy: boolean; onMakeGif: () => void }) {
  const strokes = useRef<GifHandle>(null)
  return (
    <div className="dialog-visual">
      <div className="dialog-visual-box">
        <GlyphSlot key={o.id} glyph={o.glyph} mode="animate" size={VISUAL_SIZE} ref={strokes} gif={o.stroke_gif_path ? mediaUrl(o.stroke_gif_path) : null} />
        <ReplayButton onClick={() => strokes.current?.restart()} />
      </div>
      {!o.stroke_gif_path && (gifState === 'na' || o.has_stroke_data === null
        ? <span className="muted tiny">{o.has_stroke_data === null ? 'Stroke data is not installed (Settings → Resources).' : `No stroke data for ${o.glyph}, so no GIF can be made.`}</span>
        : <button type="button" className="btn small" disabled={busy} onClick={onMakeGif}>Make the stroke GIF</button>)}
    </div>
  )
}
