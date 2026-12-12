import CardsNav, { TabIntro } from '../components/CardsNav'
import { useCallback, useEffect, useState } from 'react'
import { api, type CharacterRow, type Guest, type Obj, type Place } from '../api'
import { navigate } from '../App'
import EmptyState from '../components/EmptyState'
import { byLevel, FoldAll, GroupBySelect, GroupHeaderRow, useFolded, type Group, type GroupBy } from '../components/Groups'
import { LevelHeader, LevelSortSelect, sortByLevel, sortLevelGroups, useLevelSort } from '../components/ListTools'
import { Modal } from '../components/Pickers'
import { formatNumber, plural } from '../format'
import { gifName, strokeGifFor, uploadMedia } from '../media'
import { useLabels } from '../settings'

const FILTERS = ['q', 'level', 'tone', 'guest_id', 'place_id', 'object_id', 'status', 'media'] as const
type Filters = Record<(typeof FILTERS)[number], string>

export const STATUS: [CharacterRow['status'], string][] = [
  ['new', 'New'], ['learning', 'Learning'], ['review', 'In review'], ['mastered', 'Mastered'],
  ['suspended', 'Suspended'], ['attention', 'Needs attention'],
]
const MEDIA: [string, string][] = [['no-audio', 'No audio'], ['no-gif', 'No stroke GIF'], ['audio', 'Has audio'], ['gif', 'Has stroke GIF']]

/** Filters → API query (media becomes audio=/gif=). */
function query(f: Filters): URLSearchParams {
  const p = new URLSearchParams()
  for (const k of FILTERS) {
    const v = f[k].trim()
    if (!v) continue
    if (k === 'media') p.set(v.endsWith('audio') ? 'audio' : 'gif', v.startsWith('no-') ? 'false' : 'true')
    else p.set(k, v)
  }
  return p
}

export default function CharactersPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const [rows, setRows] = useState<CharacterRow[] | null>(null)
  const [f, setF] = useState<Filters>(() => Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Filters)
  const [guests, setGuests] = useState<Guest[]>([])
  const [places, setPlaces] = useState<Place[]>([])
  const [objects, setObjects] = useState<Obj[]>([])
  const [bulk, setBulk] = useState(false)
  const [groupBy, setGroupBy] = useState<GroupBy>('level')
  const [sort, setSort, toggleSort] = useLevelSort('characters')
  const folded = useFolded()
  const [err, setErr] = useState('')
  const set = (k: keyof Filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((x) => ({ ...x, [k]: k === 'level' ? e.target.value.replace(/\D/g, '') : e.target.value }))
  const active = FILTERS.filter((k) => k !== 'q' && f[k]).length + (f.q.trim() ? 1 : 0)

  useEffect(() => {
    api.get<Guest[]>('/api/content/guests').then(setGuests).catch(() => {})
    api.get<Place[]>('/api/content/places').then(setPlaces).catch(() => {})
    api.get<Obj[]>('/api/content/objects').then(setObjects).catch(() => {})
  }, [])

  const load = useCallback(() => {
    api.get<CharacterRow[]>(`/api/content/characters?${query(f)}`).then(setRows).catch((e) => setErr(e.message))
    // keep the filters in the address, so a filtered list can be bookmarked or linked to
    const url = new URLSearchParams(FILTERS.filter((k) => f[k].trim()).map((k) => [k, f[k].trim()]))
    window.history?.replaceState?.(null, '', `#/characters${url.size ? `?${url}` : ''}`)
  }, [f])
  useEffect(() => { const t = window.setTimeout(load, 150); return () => window.clearTimeout(t) }, [load])

  const statusLabel = (st: CharacterRow['status']) => STATUS.find(([k]) => k === st)?.[1] ?? st
  const groups: Group<CharacterRow>[] = !rows ? []
    : groupBy === 'level' ? sortLevelGroups(byLevel(rows, (r) => r.level), sort)
      : [{ key: 'all', title: '', rows: sortByLevel(rows, (r) => r.level, sort) }]
  return (
    <div className="page">
      <CardsNav current="/characters" />
      <TabIntro actions={<>
        <button className="btn" onClick={() => setBulk(true)}>Generate missing audio and GIFs…</button>
        <a className="btn primary" href="#/characters/new">New character</a>
      </>}>
        Each character has two cards: {L.kind('scene_read')} (the hanzi → keyword and pinyin) and {L.kind('scene_write')} (the keyword → the hanzi).
      </TabIntro>
      <div className="filters" role="search" aria-label="Filter characters">
        <input type="search" className="filter-search" aria-label="Search characters" placeholder="Search hanzi, keyword or pinyin…" value={f.q} onChange={set('q')} />
        <label>Level<input className="narrow-input" inputMode="numeric" value={f.level} onChange={set('level')} placeholder="Any" /></label>
        <label>Tone
          <select value={f.tone} onChange={set('tone')}>
            <option value="">Any</option>
            {[1, 2, 3, 4, 5].map((t) => <option key={t} value={t}>{t === 5 ? '5 (neutral)' : t}</option>)}
          </select>
        </label>
        <label>{L.t('guest')}
          <select value={f.guest_id} onChange={set('guest_id')}>
            <option value="">Any</option>
            {guests.map((g) => <option key={g.id} value={g.id}>{g.initial}{g.name ? ` ${g.name}` : ''}</option>)}
          </select>
        </label>
        <label>{L.t('place')}
          <select value={f.place_id} onChange={set('place_id')}>
            <option value="">Any</option>
            {places.map((p) => <option key={p.id} value={p.id}>{p.final}{p.name ? ` ${p.name}` : ''}</option>)}
          </select>
        </label>
        <label>{L.t('object')}
          <select value={f.object_id} onChange={set('object_id')}>
            <option value="">Any</option>
            {objects.map((o) => <option key={o.id} value={o.id}>{o.glyph}{o.meaning ? ` ${o.meaning}` : ''}</option>)}
          </select>
        </label>
        <label>Status
          <select value={f.status} onChange={set('status')}>
            <option value="">Any</option>
            {STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label>Media
          <select value={f.media} onChange={set('media')}>
            <option value="">Any</option>
            {MEDIA.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <div className="filter-summary">
          {rows && <span className="muted">{plural(rows.length, 'character')}</span>}
          {active > 0 && (
            <button type="button" className="btn small ghost" onClick={() => setF(Object.fromEntries(FILTERS.map((k) => [k, ''])) as Filters)}>
              Clear {active > 1 ? `${active} filters` : 'filter'}
            </button>
          )}
        </div>
      </div>
      <div className="list-tools">
        <GroupBySelect value={groupBy} onChange={setGroupBy} options={[['level', 'Level'], ['none', 'None']]} />
        <LevelSortSelect value={sort} onChange={setSort} />
        {groupBy !== 'none' && <FoldAll groups={groups} folded={folded} />}
      </div>
      {err && <p className="error">{err}</p>}
      {rows && rows.length === 0 && <EmptyState title={`No characters${active ? ' match these filters' : ' yet'}`} />}
      {rows && rows.length > 0 && (
        <div className="table-scroll">
          <table className="data-table clickable">
            <thead>
              <tr>
                <th>Hanzi</th><th>Keyword</th><th>Pinyin</th><LevelHeader dir={sort} onToggle={toggleSort} /><th>{L.t('guest')}</th><th>{L.t('place')} · {L.t('spot')}</th>
                <th>{L.t('objects')}</th><th>Status</th><th>Audio</th><th>GIF</th>
              </tr>
            </thead>
            {groups.map((grp) => (
            <tbody key={`${groupBy}-${grp.key}`} className="group">
              {groupBy !== 'none' && <GroupHeaderRow title={grp.title} n={grp.rows.length} cols={10} open={folded.isOpen(grp.key)} onToggle={() => folded.toggle(grp.key)} />}
              {folded.isOpen(grp.key) && grp.rows.map((r) => (
                <tr key={r.id} onClick={() => navigate(`/characters/${r.id}`)} className={r.status === 'suspended' ? 'is-suspended' : ''}>
                  <td className={groupBy !== 'none' ? 'hanzi-cell nested' : 'hanzi-cell'} lang="zh-CN"><a href={`#/characters/${r.id}`}>{r.hanzi}</a></td>
                  <td>{r.keyword}</td>
                  <td>{r.pinyin}</td>
                  <td>{r.level}{r.lesson_order != null && <span className="muted"> · {r.lesson_order}</span>}</td>
                  <td>{r.guest && <>{r.guest}</>}</td>
                  <td>{r.place && <>{r.place}{r.spot ? ` · ${r.spot}` : ''}</>}</td>
                  <td className="glyph" lang="zh-CN">{r.objects}</td>
                  <td><span className={`status status-${r.status}`}>{statusLabel(r.status)}</span></td>
                  <td>{r.audio_count ? 'Yes' : <span className="muted">No</span>}</td>
                  <td>{r.has_gif ? 'Yes' : <span className="muted">No</span>}</td>
                </tr>
              ))}
            </tbody>
            ))}
          </table>
        </div>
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
