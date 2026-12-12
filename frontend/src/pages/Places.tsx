import CardsNav, { TabIntro } from '../components/CardsNav'
import { useCallback, useEffect, useState } from 'react'
import { api, type CharRef, type Place } from '../api'
import { navigate, setLeaveGuard } from '../App'
import { toneName } from '../components/Details'
import EditCell from '../components/EditCell'
import EmptyState from '../components/EmptyState'
import { BackLink } from '../components/Icon'
import { emptyFilter, FilterBar, passes, StatusPill } from '../components/ItemFilters'
import { byLevel, FoldAll, GroupBySelect, GroupHeading, useFolded, type Group, type GroupBy } from '../components/Groups'
import { DeleteDialog, DeleteMenuItem, MoreMenu, SuspendButton } from '../components/ItemActions'
import { AddField, LevelSortSelect, sortByLevel, sortLevelGroups, useAddRow, useHighlight, useLevelSort } from '../components/ListTools'
import PatternSurface from '../components/PatternSurface'
import { showToast } from '../components/Toast'
import { plural } from '../format'
import { useLabels } from '../settings'

export default function PlacesPage() {
  const L = useLabels()
  const [rows, setRows] = useState<Place[] | null>(null)
  const [err, setErr] = useState('')
  const [f, setF] = useState(() => emptyFilter(['tone']))
  const [groupBy, setGroupBy] = useState<GroupBy>('level')
  const [sort, setSort] = useLevelSort('places')
  const folded = useFolded()
  const hl = useHighlight(rows !== null)
  const load = useCallback(() => { api.get<Place[]>('/api/content/places').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])
  // the new place stays in the list (highlighted); its spots are named on its page, linked from the toast
  const add = useAddRow({ final: '', name: '', level: '' }, {
    toast: (p: Place) => `${L.t('place')} ${p.final} ${p.name ?? ''} added`.trim(),
    link: (p: Place) => ({ label: 'Open', href: `#/places/${p.id}` }),
    undo: (p: Place) => api.del(`/api/content/places/${p.id}`),
    onAdded: (p: Place) => { setF(emptyFilter(['tone'])); hl.flash(p.id); load() },
    onUndone: () => load(),
  })
  const create = () => add.submit((v) => api.post<Place>('/api/content/places', { ...v, level: v.level ? Number(v.level) : null }))

  if (!rows) return <div className="page"><p className={err ? 'error' : 'muted'}>{err || 'Loading…'}</p></div>
  const shown = rows.filter((p) => passes(f, p, [p.final, p.name, p.notes, ...p.spots.map((s) => s.name)]) && (
    !f.tone || (f.tone === 'all-named' ? p.spots.every((s) => s.name) : p.spots.some((s) => !s.name && s.character_count))))
  const groups: Group<Place>[] = groupBy === 'level'
    ? sortLevelGroups(byLevel(shown, (p) => p.level_effective), sort)
    : [{ key: 'all', title: '', rows: sortByLevel(shown, (p) => p.level_effective, sort) }]
  return (
    <div className="page">
      <CardsNav current="/places" />
      <TabIntro>
      One {L.lc('place')} per pinyin final. Inside each {L.lc('place')} there are five {L.lc('spots')}, one per tone (5 is the
      neutral tone), and they are different in every {L.lc('place')}. A character’s {L.lc('spot')} comes from its {L.lc('place')} and tone.
      </TabIntro>
      {err && <p className="error">{err}</p>}
      <form className="add-row" onSubmit={(e) => { e.preventDefault(); create() }} aria-label={`Add a ${L.lc('place')}`}>
        <AddField name="final" error={add.errors.final}>
          <input ref={add.first} {...add.input('final', 'Final')} placeholder="Final (-ei)" onChange={(e) => add.set('final', e.target.value)} />
        </AddField>
        <AddField name="name" error={add.errors.name}>
          <input {...add.input('name', 'Name')} placeholder="Name" onChange={(e) => add.set('name', e.target.value)} />
        </AddField>
        <AddField name="level" error={add.errors.level} className="narrow">
          <input {...add.input('level', 'Level')} inputMode="numeric" placeholder="Level" onChange={(e) => add.set('level', e.target.value.replace(/\D/g, ''))} />
        </AddField>
        <button className="btn primary" disabled={add.busy || !add.values.final.trim() || !add.values.name.trim()}>Add {L.lc('place')}</button>
        {add.errors.form && <p className="error add-form-error" role="alert">{add.errors.form}</p>}
      </form>
      {rows.length === 0 ? <EmptyState title={`No ${L.lc('places')} yet`}>Add one above, or import them in <a href="#/import">Import and backup</a>.</EmptyState> : (
        <FilterBar f={f} setF={setF} shown={shown.length} total={rows.length} noun={L.lc('place')} nouns={L.lc('places')}
                   placeholder={`Search final, name, notes or ${L.lc('spot')} names…`}>
          <label>{L.t('spots')}
            <select value={f.tone} onChange={(e) => setF({ ...f, tone: e.target.value })}>
              <option value="">Any</option>
              <option value="unnamed">A {L.lc('spot')} in use has no name</option>
              <option value="all-named">All five named</option>
            </select>
          </label>
        </FilterBar>
      )}
      {rows.length > 0 && shown.length === 0 && <p className="muted">No {L.lc('places')} match these filters.</p>}
      <div className="list-tools">
        <GroupBySelect value={groupBy} onChange={setGroupBy} options={[['level', 'Level'], ['none', 'None']]} />
        <LevelSortSelect value={sort} onChange={setSort} />
        {groupBy !== 'none' && <FoldAll groups={groups} folded={folded} />}
      </div>
      {groups.map((grp) => {
        const grid = (
          <div className="place-grid">
            {grp.rows.map((p) => (
              <a key={p.id} ref={hl.ref(p.id)} className={`place-card ${hl.cls(p.id)}`.trim()} href={`#/places/${p.id}`}>
                <div className="place-title">
                  <span className="place-name"><b>{p.final}</b> {p.name ?? <span className="muted">no name yet</span>}</span>
                  <StatusPill r={p} />
                </div>
                <ul className="spot-lines">
                  {p.spots.map((s) => (
                    <li key={s.tone}>
                      <span className="muted tone-label">{s.tone}</span>
                      <span className={s.name ? '' : 'muted'}>{s.name ?? 'not named'}</span>
                      <span className="muted tiny spot-count">{s.character_count ? plural(s.character_count, 'character') : ''}</span>
                    </li>
                  ))}
                </ul>
                {p.missing.length > 0 && <div className="tiny warn-text">Needs attention</div>}
              </a>
            ))}
          </div>
        )
        return groupBy === 'none'
          ? <div key="all">{grid}</div>
          : <GroupHeading key={grp.key} title={grp.title} n={grp.rows.length} open={folded.isOpen(grp.key)} onToggle={() => folded.toggle(grp.key)}>{grid}</GroupHeading>
      })}
    </div>
  )
}

export function PlaceDetail({ id }: { id: number }) {
  const L = useLabels()
  const [p, setP] = useState<(Place & { used_by: CharRef[] }) | null>(null)
  const [err, setErr] = useState('')
  const load = useCallback(() => { api.get<Place & { used_by: CharRef[] }>(`/api/content/places/${id}`).then(setP).catch((e) => setErr(e.message)) }, [id])
  useEffect(load, [load])

  const save = async (patch: Record<string, unknown>) => {
    setErr('')
    try { await api.put(`/api/content/places/${id}`, patch); load() } catch (e) { setErr((e as Error).message); throw e }
  }
  const [deleting, setDeleting] = useState(false)
  const spotEdit = useSpotEdit(p, id, load)

  if (!p) return <div className="page"><p className={err ? 'error' : 'muted'}>{err || 'Loading…'}</p></div>
  return (
    <div className="page narrow">
      <PatternSurface as="header" className="page-band">
        <BackLink href="#/places">{L.t('places')}</BackLink>
        <h1>{L.t('place')} {p.final}</h1>
        {p.name && <p className="muted band-sub">{p.name}</p>}
      </PatternSurface>
      {err && <p className="error">{err}</p>}
      <div className="form-grid two">
        <label>Final<EditCell className="" label="Final" value={p.final} onSave={(v) => save({ final: v })} /></label>
        <label>Name<EditCell className="" label="Name" value={p.name} onSave={(v) => save({ name: v })} invalid={p.missing.includes('name')} /></label>
        <label>Level<EditCell className="" label="Level" value={p.level != null ? String(p.level) : ''} onSave={(v) => save({ level: v ? Number(v) : null })} />
          <span className="tiny muted">Empty: the lowest level of its characters.</span></label>
        <label className="span2">Notes<EditCell className="" label="Notes" value={p.notes} onSave={(v) => save({ notes: v })} /></label>
      </div>
      <div className="block-head spots-head">
        <h2>{L.t('spots')}</h2>
        <div className="spot-edit-bar">
          {spotEdit.editing ? (
            <>
              {spotEdit.dirty && <span className="unsaved" role="status">Unsaved changes</span>}
              <button type="button" className="btn ghost" onClick={spotEdit.cancel} title="Esc">Cancel</button>
              <button type="button" className="btn primary" onClick={spotEdit.save} disabled={spotEdit.busy} title="Ctrl+Enter">Save {L.lc('spots')}</button>
            </>
          ) : (
            <button type="button" className="btn" onClick={spotEdit.start}>Edit {L.lc('spots')}</button>
          )}
        </div>
      </div>
      <p className="tiny muted">
        Each {L.lc('spot')} belongs to this {L.lc('place')} only. A {L.lc('spot')} where characters are set must keep a name.
        {spotEdit.editing && ' Ctrl+Enter saves all five, Esc cancels.'}
      </p>
      {spotEdit.error && <p className="error" role="alert">{spotEdit.error}</p>}
      <div className={spotEdit.editing ? 'spots editing' : 'spots'}>
        {p.spots.map((s, i) => (
          <section key={s.tone} className="spot-card" aria-label={`${L.t('spot')} for ${toneName(s.tone)}`}>
            <div className="spot-head">
              <span className="tone-badge">Tone {s.tone}{s.tone === 5 ? ' (neutral)' : ''}</span>
              {spotEdit.editing
                ? <input className="spot-name" aria-label={`Name of the ${L.lc('spot')} for ${toneName(s.tone)}`} placeholder="Name this spot…"
                         value={spotEdit.draft[i]?.name ?? ''} onChange={(e) => spotEdit.change(i, 'name', e.target.value)}
                         autoFocus={i === 0} />
                : <span className={s.name ? 'spot-name' : 'spot-name muted'}>{s.name ?? 'Not named yet'}</span>}
            </div>
            {spotEdit.editing
              ? <textarea className="spot-notes" rows={2} aria-label={`Notes for the ${L.lc('spot')} for ${toneName(s.tone)}`} placeholder="Notes"
                          value={spotEdit.draft[i]?.notes ?? ''} onChange={(e) => spotEdit.change(i, 'notes', e.target.value)} />
              : s.notes ? <p className="spot-notes notes-text">{s.notes}</p> : null}
            <div className="used-by">
              {(s.characters ?? []).map((c) => (
                <a key={c.id} className="chip" href={`#/characters/${c.id}`} title={`${c.keyword ?? ''} · Level ${c.level}`}>
                  <span className="glyph" lang="zh-CN">{c.hanzi}</span> {c.keyword}
                </a>
              ))}
              {!s.characters?.length && <span className="tiny muted">No characters here yet.</span>}
            </div>
          </section>
        ))}
      </div>
      <div className="button-row">
        <SuspendButton entity="places" id={p.id} suspended={!!p.card_suspended} onDone={load} />
        {p.card_suspended ? <span className="tiny muted">Its card is not reviewed.</span> : null}
        <MoreMenu label={`More actions for ${p.final}`}>
          <DeleteMenuItem onClick={() => setDeleting(true)} disabledReason={p.used_by.length ? 'Used by characters' : undefined} />
        </MoreMenu>
      </div>
      {deleting && (
        <DeleteDialog what={`${L.lc('place')} ${p.final}`} keyText={p.final} suspended={!!p.card_suspended} onClose={() => setDeleting(false)}
                      onSuspend={async () => { await api.post(`/api/content/places/${id}/suspend`, { suspended: true }); load() }}
                      onDelete={async () => { await api.del(`/api/content/places/${id}`); navigate('/places') }} />
      )}
    </div>
  )
}

type SpotDraft = { tone: number; name: string; notes: string }
const draftOf = (p: Place | null): SpotDraft[] => (p?.spots ?? []).map((s) => ({ tone: s.tone, name: s.name ?? '', notes: s.notes ?? '' }))

/** The spots of a place view: read only until Edit spots; then Save stores all five at once (or none, on an
 *  error), Cancel or Esc discards, Ctrl+Enter saves. Leaving with unsaved changes asks first. No autosave. */
export function useSpotEdit(p: Place | null, id: number, reload: () => void) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<SpotDraft[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const saved = draftOf(p)
  const dirty = editing && draft.some((d, i) => d.name !== saved[i]?.name || d.notes !== saved[i]?.notes)

  const start = () => { setDraft(draftOf(p)); setError(''); setEditing(true) }
  const cancel = useCallback(() => { setEditing(false); setError(''); setDraft([]) }, [])
  const change = (i: number, k: 'name' | 'notes', v: string) => setDraft((d) => d.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
  const save = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      await api.put(`/api/content/places/${id}/spots`, { spots: draft })
      setEditing(false)
      showToast({ text: 'Spots saved' })
      reload()
    } catch (e) {
      setError((e as Error).message) // the changes stay, so they can be corrected
    } finally {
      setBusy(false)
    }
  }, [id, draft, reload])

  useEffect(() => {
    if (!editing) return
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); cancel() }
      else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); save() }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [editing, cancel, save])

  useEffect(() => {
    if (!dirty) return
    setLeaveGuard(() => window.confirm('The spots have unsaved changes. Leave without saving them?'))
    return () => setLeaveGuard(null)
  }, [dirty])

  return { editing, draft, dirty, error, busy, start, cancel, change, save }
}
