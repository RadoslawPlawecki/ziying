import { useCallback, useEffect, useMemo, useState } from 'react'
import Field from '../components/Field'
import { api, peek, type CharRef, type Place } from '../api'
import { navigate, refreshCounts, setLeaveGuard } from '../App'
import { toneName } from '../components/Details'
import EditCell from '../components/EditCell'
import EmptyState from '../components/EmptyState'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import Icon, { BackLink } from '../components/Icon'
import { ITEM_STATUS, itemStatus, statusLabel } from '../components/ItemFilters'
import { DeleteDialog, DeleteMenuItem, MoreMenu, SuspendButton } from '../components/ItemActions'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import { AddField, useAddRow } from '../components/ListTools'
import { compare, matches, useFoldState, useListView } from '../listState'
import PatternSurface from '../components/PatternSurface'
import { showToast } from '../components/Toast'
import { plural } from '../format'
import { useLabels } from '../settings'
import { Presence } from '../components/Presence'
import { PeekPanel, type PeekItem } from '../components/Peek'
import { UsedByGrid } from '../components/UsedBy'

const FILTER_KEYS = ['level', 'status', 'used', 'spots']
const DEFAULTS = { group: 'level', sort: 'final' }

export default function PlacesPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const [rows, setRows] = useState<Place[] | null>(() => peek('/api/content/places'))
  const [err, setErr] = useState('')
  const [view, setView] = useListView('/library/places', params, FILTER_KEYS, DEFAULTS)
  const fold = useFoldState(`places-${view.group}`)
  const [focusKey, setFocusKey] = useState<string | null>(() => (params.get('highlight') ? `r:${params.get('highlight')}` : null))
  const load = useCallback(() => { api.get<Place[]>('/api/content/places').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])
  // the new place stays in the list (focused); its spots are named on its page, linked from the toast
  const add = useAddRow({ final: '', name: '', level: '' }, {
    toast: (p: Place) => `${L.t('place')} ${p.final} ${p.name ?? ''} added`.trim(),
    link: (p: Place) => ({ label: 'Open', href: `#/places/${p.id}` }),
    undo: (p: Place) => api.del(`/api/content/places/${p.id}`),
    onAdded: (p: Place) => { setView({ q: '', filters: {} }); setFocusKey(`r:${p.id}`); load(); refreshCounts() },
    onUndone: () => { load(); refreshCounts() },
  })
  const create = () => add.submit((v) => api.post<Place>('/api/content/places', { ...v, level: v.level ? Number(v.level) : null }))

  const fields: FilterField[] = useMemo(() => [
    levelField(rows ?? [], (p) => p.level_effective),
    { key: 'status', label: 'Status', values: ITEM_STATUS.map(([k, l]) => [k, l] as [string, string]) },
    { key: 'used', label: 'Used', values: [['used', 'Used by characters'], ['unused', 'Not used yet']] },
    { key: 'spots', label: L.t('spots'), values: [['unnamed', `A ${L.lc('spot')} in use has no name`], ['all-named', 'All five named']] },
  ], [rows, L])
  const f = view.filters
  const shown = useMemo(() => (rows ?? []).filter((p) =>
    matches(view.q, [p.final, p.name, p.notes, ...p.spots.map((s) => s.name)])
    && levelPasses(f.level, p.level_effective)
    && (!f.status || itemStatus(p) === f.status)
    && (!f.used || (f.used === 'used') === (p.used_by ?? 0) > 0)
    && (!f.spots || (f.spots === 'all-named' ? p.spots.every((s) => s.name) : p.spots.some((s) => !s.name && s.character_count)))), [rows, view.q, f])
  const sorted = useMemo(() => {
    const key: Record<string, (p: Place) => unknown> = {
      final: (p) => p.final, name: (p) => p.name, level: (p) => p.level_effective, used: (p) => p.used_by ?? 0,
    }
    const k = key[view.sort] ?? key.final
    return [...shown].sort((a, b) => compare(k(a), k(b), view.dir) || a.id - b.id)
  }, [shown, view.sort, view.dir])
  const groups: ListGroup<Place>[] = useMemo(() => (view.group === 'level'
    ? groupRows(sorted, (p) => String(p.level_effective ?? 'none'), (k) => (k === 'none' ? 'No level yet' : `Level ${k}`), levelOrder('asc'))
    : [{ key: 'all', label: '', count: sorted.length, rows: sorted }]), [sorted, view.group])

  return (
    <div className="page">
      <LibraryHeader title={L.t('places')}
        line={<>One {L.lc('place')} per pinyin final, with five {L.lc('spots')} inside, one per tone. A character’s {L.lc('spot')} comes from its {L.lc('place')} and tone.</>}
        primary={<button type="button" className="btn primary" onClick={() => add.first.current?.focus()}><Icon name="plus" />New {L.lc('place')}</button>} />
      {err && <p className="error">{err}</p>}
      {rows && rows.length > 0 && (
        <ListToolbar view={view} setView={setView} fields={fields}
          groups={[{ id: 'none', label: 'None' }, { id: 'level', label: 'Level' }]}
          sorts={[{ id: 'final', label: 'Final' }, { id: 'name', label: 'Name' }, { id: 'level', label: 'Level' }, { id: 'used', label: 'Used by' }]}
          shown={shown.length} total={rows.length} noun={L.lc('place')} nouns={L.lc('places')} placeholder={`Search final, name, notes or ${L.lc('spot')} names…`}
          onFold={(all) => fold.setAll(all ? groups.map((x) => x.key) : [])} allFolded={groups.every((x) => !fold.isOpen(x.key))} />
      )}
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
        <button className="btn" disabled={add.busy || !add.values.final.trim() || !add.values.name.trim()}>Add {L.lc('place')}</button>
        {add.errors.form && <p className="error add-form-error" role="alert">{add.errors.form}</p>}
      </form>
      {!rows && !err && <ListSkeleton />}
      {rows && rows.length === 0 && <EmptyState title={`No ${L.lc('places')} yet`}>Add one above, or import them in <a href="#/import">Import and backup</a>.</EmptyState>}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun={L.lc('places')} onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList label={L.t('places')} groups={groups} grouped={view.group !== 'none'} fold={fold}
          columns={[
            { key: 'final', width: '3.5rem', label: 'Final' }, { key: 'name', width: 'minmax(7rem, 1fr)', label: 'Name' },
            ...[1, 2, 3, 4, 5].map((t) => ({ key: `spot${t}`, width: '7rem', label: `${L.t('spot')} ${t}` })),
            { key: 'status', width: 'var(--col-status)', label: 'Status' },
          ]} statusLabels={ITEM_STATUS.map(([, l]) => l)} focusKey={focusKey} onFocusDone={() => setFocusKey(null)}
          rowKey={(p) => p.id} href={(p) => `/places/${p.id}`} rowClass={(p) => (p.card_suspended ? 'is-suspended' : undefined)}
          renderRow={(p) => {
            const st = itemStatus(p)
            return (
              <>
                <span className="cell-key k-place">{p.final}</span>
                <span className="cell-main">{p.name ?? <span className="muted">no name yet</span>}</span>
                {[1, 2, 3, 4, 5].map((tone) => {
                  // five equal columns, one per tone: a long name is cut short (full name in the tooltip), an empty spot is "—"
                  const s = p.spots.find((x) => x.tone === tone)
                  const name = s?.name ?? null
                  const used = s?.character_count ?? 0
                  return (
                    <span key={tone} className={`cell-spot${!name && used ? ' warn-text' : !name ? ' muted' : ''}`}
                          title={`${toneName(tone)}: ${name ?? 'not named'}${used ? ` (${plural(used, 'character')})` : ''}`}>
                      {name ?? '—'}
                    </span>
                  )
                })}
                <span className="cell-status"><StatusChip status={st} label={statusLabel(st)} /></span>
              </>
            )
          }} />
      )}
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
  // a character of a spot opens its peek panel here
  const [peeked, setPeeked] = useState<PeekItem | null>(null)
  const spotEdit = useSpotEdit(p, id, load)

  if (!p) return <div className="page"><p className={err ? 'error' : 'muted'}>{err || 'Loading…'}</p></div>
  return (
    <div className="page narrow">
      <PatternSurface as="header" className="page-band">
        <BackLink href="#/library/places">{L.t('places')}</BackLink>
        <h1>{L.t('place')} {p.final}</h1>
        {p.name && <p className="muted band-sub">{p.name}</p>}
      </PatternSurface>
      {err && <p className="error">{err}</p>}
      <div className="form-grid two">
        <Field label="Final"><EditCell className="" label="Final" value={p.final} onSave={(v) => save({ final: v })} /></Field>
        <Field label="Name"><EditCell className="" label="Name" value={p.name} onSave={(v) => save({ name: v })} invalid={p.missing.includes('name')} /></Field>
        <Field label="Level" optional hint="Empty: the lowest level of its characters.">
          <EditCell className="" label="Level" value={p.level != null ? String(p.level) : ''} onSave={(v) => save({ level: v ? Number(v) : null })} />
        </Field>
        <Field label="Notes" optional className="span2"><EditCell className="" label="Notes" value={p.notes} onSave={(v) => save({ notes: v })} /></Field>
      </div>
      <div className="used-head place-used-head">
        {/* every character is shown below, by spot: the heading alone, as in the dialogs when all of them fit */}
        <h3>{p.used_by.length ? `Used by ${plural(p.used_by.length, 'character')}, by ${L.lc('spot')}` : 'Not used by any character yet'}</h3>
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
            <div className="spot-used">
              {s.characters?.length
                ? <UsedByGrid rows={Infinity} data={s.characters.map((c) => ({ ...c, tone: s.tone }))} total={s.characters.length}
                              allHref={`#/library/characters?place_id=${p.id}`} onOpen={(cid) => setPeeked({ kind: 'character', id: cid })}
                              label={`Characters at the ${L.lc('spot')} for ${toneName(s.tone)}`} />
                : <span className="tiny muted">No characters here yet.</span>}
            </div>
          </section>
        ))}
      </div>
      <div className="button-row">
        <SuspendButton entity="places" id={p.id} suspended={!!p.card_suspended} onDone={load} />
        {p.card_suspended ? <span className="tiny muted">Its card is not reviewed.</span> : null}
        <MoreMenu label={`More actions for ${p.final}`}>
          {/* always active: in use, the next step says why it cannot go and offers Suspend */}
          <DeleteMenuItem onClick={() => setDeleting(true)} />
        </MoreMenu>
      </div>
      <Presence>{deleting && (
        <DeleteDialog what={`${L.lc('place')} ${p.final}`} keyText={p.final} suspended={!!p.card_suspended} usedBy={p.used_by.length} onClose={() => setDeleting(false)}
                      onSuspend={async () => { await api.post(`/api/content/places/${id}/suspend`, { suspended: true }); load() }}
                      onDelete={async () => { await api.del(`/api/content/places/${id}`); navigate('/library/places') }} />
      )}</Presence>
      {peeked && <PeekPanel item={peeked} onOpen={setPeeked} onClose={() => setPeeked(null)} />}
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
      showToast({ text: `Spots of ${p?.final ?? 'the place'} saved`, detail: `${draft.filter((d) => d.name.trim()).length} of 5 named` })
      reload()
    } catch (e) {
      setError((e as Error).message) // the changes stay, so they can be corrected
    } finally {
      setBusy(false)
    }
  }, [id, draft, reload, p])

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
