/* Characters: the library list. Filters, grouping and sort live in the address (listState.ts). */
import { useEffect, useMemo, useState } from 'react'
import { api, type CharacterRow, type Guest, type Obj, type Place } from '../api'
import EmptyState from '../components/EmptyState'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import Icon from '../components/Icon'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import { Modal } from '../components/Pickers'
import { formatNumber, plural } from '../format'
import { compare, matches, useFoldState, useListView } from '../listState'
import { gifName, strokeGifFor, uploadMedia } from '../media'
import { useLabels } from '../settings'

export const STATUS: [CharacterRow['status'], string][] = [
  ['new', 'New'], ['learning', 'Learning'], ['review', 'In review'], ['mastered', 'Mastered'],
  ['suspended', 'Suspended'], ['attention', 'Needs attention'],
]
const STATUS_ORDER: CharacterRow['status'][] = ['attention', 'learning', 'review', 'mastered', 'new', 'suspended']
const MEDIA: [string, string][] = [['no-audio', 'No audio'], ['no-gif', 'No stroke GIF'], ['audio', 'Has audio'], ['gif', 'Has stroke GIF']]
const FILTER_KEYS = ['level', 'tone', 'guest_id', 'place_id', 'object_id', 'status', 'media']
const DEFAULTS = { group: 'level', sort: 'level' }
const COLUMNS = [
  { id: 'keyword', label: 'Keyword' }, { id: 'pinyin', label: 'Pinyin' }, { id: 'level', label: 'Level' },
  { id: 'scene', label: 'Guest · Place' }, { id: 'objects', label: 'Objects' }, { id: 'status', label: 'Status' }, { id: 'media', label: 'Audio and GIF' },
]
const DEFAULT_COLS = ['keyword', 'pinyin', 'scene', 'objects', 'status', 'media']

export const statusLabel = (st: CharacterRow['status']) => STATUS.find(([k]) => k === st)?.[1] ?? st

function passesMedia(want: string | undefined, r: CharacterRow) {
  if (!want) return true
  if (want === 'audio') return r.audio_count > 0
  if (want === 'no-audio') return r.audio_count === 0
  if (want === 'gif') return !!r.has_gif
  return !r.has_gif
}

export default function CharactersPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const [rows, setRows] = useState<CharacterRow[] | null>(null)
  const [guests, setGuests] = useState<Guest[]>([])
  const [places, setPlaces] = useState<Place[]>([])
  const [objects, setObjects] = useState<Obj[]>([])
  const [bulk, setBulk] = useState(false)
  const [err, setErr] = useState('')
  const [view, setView] = useListView('/library/characters', params, FILTER_KEYS, DEFAULTS)
  const fold = useFoldState(`characters-${view.group}`)
  const load = () => { api.get<CharacterRow[]>('/api/content/characters').then(setRows).catch((e) => setErr(e.message)) }
  useEffect(() => {
    load()
    api.get<Guest[]>('/api/content/guests').then(setGuests).catch(() => {})
    api.get<Place[]>('/api/content/places').then(setPlaces).catch(() => {})
    api.get<Obj[]>('/api/content/objects').then(setObjects).catch(() => {})
  }, [])

  const fields: FilterField[] = useMemo(() => [
    levelField(rows ?? [], (r) => r.level),
    { key: 'tone', label: 'Tone', values: [1, 2, 3, 4, 5].map((t) => [String(t), t === 5 ? '5 (neutral)' : String(t)] as [string, string]) },
    { key: 'guest_id', label: L.t('guest'), values: guests.map((g) => [String(g.id), `${g.initial}${g.name ? ` ${g.name}` : ''}`] as [string, string]) },
    { key: 'place_id', label: L.t('place'), values: places.map((p) => [String(p.id), `${p.final}${p.name ? ` ${p.name}` : ''}`] as [string, string]) },
    { key: 'object_id', label: L.t('object'), values: objects.map((o) => [String(o.id), `${o.glyph}${o.meaning ? ` ${o.meaning}` : ''}`] as [string, string]) },
    { key: 'status', label: 'Status', values: STATUS.map(([k, l]) => [k, l] as [string, string]) },
    { key: 'media', label: 'Media', values: MEDIA },
  ], [rows, guests, places, objects, L])

  const f = view.filters
  const shown = useMemo(() => (rows ?? []).filter((r) =>
    matches(view.q, [r.hanzi, r.keyword, r.pinyin])
    && levelPasses(f.level, r.level)
    && (!f.tone || String(r.tone ?? '') === f.tone)
    && (!f.guest_id || String(r.guest_id ?? '') === f.guest_id)
    && (!f.place_id || String(r.place_id ?? '') === f.place_id)
    && (!f.object_id || (r.object_ids ?? '').split(',').includes(f.object_id))
    && (!f.status || r.status === f.status)
    && passesMedia(f.media, r)), [rows, view.q, f])

  const sorted = useMemo(() => {
    const key: Record<string, (r: CharacterRow) => unknown> = {
      level: (r) => r.level * 100000 + (r.lesson_order ?? 99999),
      pinyin: (r) => r.pinyin, keyword: (r) => r.keyword, hanzi: (r) => r.hanzi,
      status: (r) => STATUS_ORDER.indexOf(r.status),
    }
    const k = key[view.sort] ?? key.level
    return [...shown].sort((a, b) => compare(k(a), k(b), view.dir) || a.id - b.id)
  }, [shown, view.sort, view.dir])

  const groups: ListGroup<CharacterRow>[] = useMemo(() => {
    const guestName = (id: string) => { const g = guests.find((x) => String(x.id) === id); return g ? `${g.initial}${g.name ? ` ${g.name}` : ''}` : 'No guest yet' }
    const placeName = (id: string) => { const p = places.find((x) => String(x.id) === id); return p ? `${p.final}${p.name ? ` ${p.name}` : ''}` : 'No place yet' }
    switch (view.group) {
      case 'level': return groupRows(sorted, (r) => String(r.level), (k) => `Level ${k}`, levelOrder(view.sort === 'level' ? view.dir : 'asc'))
      case 'guest': return groupRows(sorted, (r) => String(r.guest_id ?? 'none'), (k) => (k === 'none' ? `No ${L.lc('guest')} yet` : guestName(k)))
      case 'place': return groupRows(sorted, (r) => String(r.place_id ?? 'none'), (k) => (k === 'none' ? `No ${L.lc('place')} yet` : placeName(k)))
      case 'status': return groupRows(sorted, (r) => r.status, (k) => statusLabel(k as CharacterRow['status']),
        (a, b) => STATUS_ORDER.indexOf(a as CharacterRow['status']) - STATUS_ORDER.indexOf(b as CharacterRow['status']))
      default: return [{ key: 'all', label: '', count: sorted.length, rows: sorted }]
    }
  }, [sorted, view.group, view.sort, view.dir, guests, places, L])

  const cols = view.cols ?? DEFAULT_COLS
  const has = (c: string) => cols.includes(c)
  const template = ['3rem', has('keyword') && 'minmax(8rem, 1.2fr)', has('pinyin') && 'minmax(5rem, 0.8fr)', has('level') && '4.5rem', 'minmax(0, 2fr)'].filter(Boolean).join(' ')

  return (
    <div className="page">
      <LibraryHeader title="Characters"
        line={<>Each character has two cards: {L.kind('scene_read')} (hanzi → keyword and pinyin) and {L.kind('scene_write')} (keyword → hanzi).</>}
        primary={<a className="btn primary" href="#/characters/new"><Icon name="plus" />New character</a>}
        menu={<button type="button" role="menuitem" className="menu-item" onClick={() => setBulk(true)}>Generate missing audio and GIFs…</button>} />
      {err && <p className="error">{err}</p>}
      {rows && rows.length > 0 && (
        <ListToolbar view={view} setView={setView} fields={fields}
          groups={[{ id: 'none', label: 'None' }, { id: 'level', label: 'Level' }, { id: 'guest', label: L.t('guest') }, { id: 'place', label: L.t('place') }, { id: 'status', label: 'Status' }]}
          sorts={[{ id: 'level', label: 'Level and lesson order' }, { id: 'pinyin', label: 'Pinyin' }, { id: 'keyword', label: 'Keyword' }, { id: 'hanzi', label: 'Hanzi' }, { id: 'status', label: 'Status' }]}
          columns={COLUMNS} defaultCols={DEFAULT_COLS}
          shown={shown.length} total={rows.length} noun="character" nouns="characters" placeholder="Search hanzi, keyword or pinyin…"
          onFold={(all) => fold.setAll(all ? groups.map((g) => g.key) : [])} allFolded={groups.every((g) => !fold.isOpen(g.key))} />
      )}
      {!rows && !err && <p className="muted">Loading…</p>}
      {rows && rows.length === 0 && <EmptyState title="No characters yet">Add one with New character, or import a file in <a href="#/import">Import and backup</a>.</EmptyState>}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun="characters" onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList label="Characters" groups={groups} grouped={view.group !== 'none'} fold={fold} columns={template}
          rowKey={(r) => r.id} href={(r) => `/characters/${r.id}`}
          rowClass={(r) => (r.status === 'suspended' ? 'is-suspended' : undefined)}
          renderRow={(r) => (
            <>
              <span className="cell-hanzi" lang="zh-CN">{r.hanzi}</span>
              {has('keyword') && <span className="cell-main">{r.keyword ?? <span className="muted">no keyword</span>}</span>}
              {has('pinyin') && <span className="cell-pinyin">{r.pinyin}</span>}
              {has('level') && <span className="cell-level muted">L{r.level}{r.lesson_order != null && `·${r.lesson_order}`}</span>}
              <span className="cell-meta">
                {has('scene') && (r.guest || r.place) && (
                  <span className="meta-chip" title={[r.guest_name, r.place_name, r.spot].filter(Boolean).join(' · ')}>
                    {r.guest && <span className="k-guest">{r.guest}</span>}
                    {r.guest && r.place && <span className="muted" aria-hidden="true">·</span>}
                    {r.place && <span className="k-place">{r.place}</span>}
                    {r.place && r.spot && <span className="chip-spot muted">{r.spot}</span>}
                  </span>
                )}
                {has('objects') && r.objects && <span className="meta-chip k-object" lang="zh-CN">{r.objects}</span>}
                {has('status') && <StatusChip status={r.status} label={statusLabel(r.status)} />}
                {has('media') && (
                  <span className="media-icons">
                    <span className={r.audio_count ? 'media-on' : 'media-off'} role="img" aria-label={r.audio_count ? 'Has audio' : 'No audio'} title={r.audio_count ? 'Has audio' : 'No audio'}><Icon name="audio" size={14} /></span>
                    <span className={r.has_gif ? 'media-on' : 'media-off'} role="img" aria-label={r.has_gif ? 'Has a stroke GIF' : 'No stroke GIF'} title={r.has_gif ? 'Has a stroke GIF' : 'No stroke GIF'}><Icon name="gif" size={14} /></span>
                  </span>
                )}
              </span>
            </>
          )} />
      )}
      {bulk && <BulkMedia onClose={() => { setBulk(false); load() }} />}
    </div>
  )
}

interface BulkPreview {
  applied: boolean
  audio: { id: number; hanzi: string; pinyin: string; syllable: string }[]
  no_recording: { id: number; hanzi: string; pinyin: string; syllable: string | null }[]
  skipped_needs_reading: { id: number; hanzi: string; readings: string[] }[]
  skipped_no_pinyin: { id: number; hanzi: string }[]
  gifs: { type: 'character' | 'object'; id: number; glyph: string }[]
  no_stroke_data: string[]
}

/** Preview, then fill in the recordings and stroke GIFs that are missing. 多音字 are skipped. */
function BulkMedia({ onClose }: { onClose: () => void }) {
  const L = useLabels()
  const [p, setP] = useState<BulkPreview | null>(null)
  const [state, setState] = useState<'preview' | 'running' | 'done'>('preview')
  const [progress, setProgress] = useState('')
  const [failed, setFailed] = useState<string[]>([])
  const [err, setErr] = useState('')
  useEffect(() => { api.post<BulkPreview>('/api/bulk/missing-media', { apply: false }).then(setP).catch((e) => setErr(e.message)) }, [])

  const run = async () => {
    if (!p) return
    setState('running')
    const bad: string[] = []
    try {
      if (p.audio.length) {
        setProgress('Attaching recordings…')
        await api.post('/api/bulk/missing-media', { apply: true })
      }
      for (const [i, g] of p.gifs.entries()) {
        setProgress(`Making stroke GIFs: ${i + 1} of ${p.gifs.length} (${g.glyph})`)
        const blob = await strokeGifFor(g.glyph)
        if (!blob) { bad.push(g.glyph); continue }
        await uploadMedia('stroke', g.type === 'character' ? { character_id: g.id } : { object_id: g.id }, blob, gifName(g.glyph))
      }
    } catch (e) {
      setErr((e as Error).message)
    }
    setFailed(bad)
    setState('done')
    setProgress('')
  }

  const list = (items: string[]) => <span lang="zh-CN" className="glyph-list">{items.join(' ')}</span>
  return (
    <Modal title="Generate missing audio and GIFs" onClose={onClose} wide>
      {err && <p className="error">{err}</p>}
      {!p && !err && <p className="muted">Checking…</p>}
      {p && (
        <div className="bulk">
          <p>
            {plural(p.audio.length, 'recording')} to attach{p.audio.length ? ': ' : '.'}
            {p.audio.length > 0 && list(p.audio.map((a) => a.hanzi))}
          </p>
          <p>
            {plural(p.gifs.length, 'stroke GIF')} to make{p.gifs.length ? ': ' : '.'}
            {p.gifs.length > 0 && list(p.gifs.map((g) => g.glyph))}
            {p.gifs.some((g) => g.type === 'object') && <span className="muted"> (including {L.lc('objects')})</span>}
          </p>
          {p.skipped_needs_reading.length > 0 && (
            <div className="callout">
              <b>Skipped: these have several readings (多音字) and need your choice.</b> Open each one and pick its reading.
              <ul className="plain-list">
                {p.skipped_needs_reading.map((s) => (
                  <li key={s.id}><a href={`#/characters/${s.id}`} lang="zh-CN">{s.hanzi}</a> <span className="muted">{s.readings.join(' / ')}</span></li>
                ))}
              </ul>
            </div>
          )}
          {p.skipped_no_pinyin.length > 0 && <p className="muted">No pinyin yet, skipped: {list(p.skipped_no_pinyin.map((s) => s.hanzi))}</p>}
          {p.no_recording.length > 0 && <p className="muted">No recording for the syllable: {list(p.no_recording.map((s) => `${s.hanzi} ${s.syllable ?? ''}`))}</p>}
          {p.no_stroke_data.length > 0 && <p className="muted">No stroke data: {list(p.no_stroke_data)}</p>}
          {progress && <p aria-live="polite">{progress}</p>}
          {state === 'done' && (
            <p className="ok" role="status">
              Done.{failed.length ? ` ${formatNumber(failed.length)} GIFs could not be made: ${failed.join(' ')}.` : ''}
            </p>
          )}
          <div className="row-end">
            <button className="btn ghost" onClick={onClose}>{state === 'done' ? 'Close' : 'Cancel'}</button>
            {state !== 'done' && (
              <button className="btn primary" disabled={state === 'running' || (p.audio.length === 0 && p.gifs.length === 0)} onClick={run}>
                Attach and generate
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
