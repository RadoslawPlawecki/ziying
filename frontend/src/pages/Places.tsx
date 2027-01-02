import ErrorPage from '../components/ErrorPage'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Field from '../components/Field'
import { api, ApiError, peek, type CharRef, type Place } from '../api'
import { navigate } from '../App'
import { useStillOpen } from '../entry'
import { toneName } from '../components/Details'
import CardRows, { ownCard } from '../components/CardRows'
import EditCell from '../components/EditCell'
import { toDialog } from '../components/DialogFrame'
import EmptyState from '../components/EmptyState'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import { useLeaveForm } from '../components/LeaveForm'
import { KEY_SUBMIT } from '../keys'
import { ITEM_STATUS, itemDue, itemStatus, statusLabel } from '../components/ItemFilters'
import PageFoot from '../components/EditFoot'
import { DeleteDialog, suspendItem } from '../components/ItemActions'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import CreateDialog from '../components/CreateDialog'
import ExistingCard from '../components/ExistingCard'
import { existingHref, useExisting } from '../components/existing'
import { LEVEL_AND_NOTES } from '../components/dialogFields'
import { NewButton } from '../components/ListTools'
import { historyColumn } from '../components/tableColumns'
import { compare, matches, useFoldState, useListView } from '../listState'
import PatternSurface from '../components/PatternSurface'
import { toastOf, showToast } from '../components/Toast'
import { PHONE, useMedia } from '../components/media'
import { plural } from '../format'
import { useLabels } from '../settings'
import { deleted, failed as notSaved, itemTitle, spotsSaved } from '../toastText'
import { Presence } from '../components/Presence'
import { PeekPanel, usePeeked } from '../components/Peek'
import { UsedByGrid } from '../components/UsedBy'
import { Tipped } from '../components/TipButton'

const FILTER_KEYS = ['level', 'status', 'used', 'spots']
const DEFAULTS = { group: 'level', sort: 'final' }

const TONES = [1, 2, 3, 4, 5]
/** One share of what the final, Due and Status leave to the name and the spots shown, in a narrow list less: what is over when the
 *  name has its least width and the history icon its room. */
const spotWidth = (show: (key: string) => boolean) => {
  const n = TONES.filter((t) => show(`spot${t}`)).length
  const due = show('due') ? 'var(--col-due)' : '0px',
    gaps = show('due') ? 4 : 3
  const left = `100% - 3.5rem - ${due} - var(--col-status)`
  return `max(3.5rem, min(calc((${left} - ${n + gaps - 1} * var(--space-3)) / ${n + 1}), calc((${left} - ${NAME_LEAST} - ${historyColumn.width} - ${n + gaps} * var(--space-3)) / ${n})))`
}
const NAME_LEAST = '7rem'
/** The list's width from which each spot shows: all of it fits, each spot 3.5rem at least, also in rows indented under a level.
 *  Spots 4 and 5 go first; where not even three fit, none shows. */
const SPOT_FROM: Record<number, number> = { 1: 760, 2: 760, 3: 760, 4: 890, 5: 890 }

export default function PlacesPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const [rows, setRows] = useState<Place[] | null>(() => peek('/api/content/places'))
  const [failed, setFailed] = useState<unknown>(null)
  const [view, setView] = useListView('/library/places', params, FILTER_KEYS, DEFAULTS)
  const fold = useFoldState(`places-${view.group}`)
  const [focusKey, setFocusKey] = useState<string | null>(() => (params.get('highlight') ? `r:${params.get('highlight')}` : null))
  const load = useCallback(() => {
    api
      .get<Place[]>('/api/content/places')
      .then((r) => {
        setRows(r)
        setFailed(null)
      })
      .catch(setFailed)
  }, [])
  useEffect(load, [load])
  const [creating, setCreating] = useState(() => params.get('new') === '1') // ?new=1: the palette's New
  const created = (x: Place, closing: boolean) => {
    load()
    if (closing) {
      setView({ q: '', filters: {} })
      setFocusKey(`r:${x.id}`)
    }
  }

  const fields: FilterField[] = useMemo(
    () => [
      levelField(rows ?? [], (p) => p.level_effective),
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
        key: 'spots',
        label: L.t('spots'),
        values: [
          ['unnamed', `Unnamed ${L.lc('spots')} in use`],
          ['all-named', 'All five named'],
        ],
      },
    ],
    [rows, L],
  )
  const f = view.filters
  const phone = useMedia(PHONE)
  const shown = useMemo(
    () =>
      (rows ?? []).filter(
        (p) =>
          matches(view.q, [p.final, p.name, p.notes, ...p.spots.map((s) => s.name)]) &&
          levelPasses(f.level, p.level_effective) &&
          (!f.status || itemStatus(p) === f.status) &&
          (!f.used || (f.used === 'used') === (p.used_by ?? 0) > 0) &&
          (!f.spots || (f.spots === 'all-named' ? p.spots.every((s) => s.name) : p.spots.some((s) => !s.name && s.character_count))),
      ),
    [rows, view.q, f],
  )
  const sorted = useMemo(() => {
    const key: Record<string, (p: Place) => unknown> = {
      final: (p) => p.final,
      name: (p) => p.name,
      level: (p) => p.level_effective,
      used: (p) => p.used_by ?? 0,
    }
    const k = Object.hasOwn(key, view.sort) ? key[view.sort] : key.final
    return [...shown].sort((a, b) => compare(k(a), k(b), view.dir) || a.id - b.id)
  }, [shown, view.sort, view.dir])
  const groups: ListGroup<Place>[] = useMemo(
    () =>
      view.group === 'level'
        ? groupRows(
            sorted,
            (p) => String(p.level_effective ?? 'none'),
            (k) => (k === 'none' ? 'No level yet' : `Level ${k}`),
            levelOrder('asc'),
          )
        : [{ key: 'all', label: '', count: sorted.length, rows: sorted }],
    [sorted, view.group],
  )
  if (failed && !rows) return <ErrorPage error={failed} retry={load} />
  return (
    <div className="page">
      <LibraryHeader
        title={L.t('places')}
        line={
          <>
            One {L.lc('place')} per pinyin final, with five {L.lc('spots')} inside, one per tone. Each character’s {L.lc('spot')} comes from its {L.lc('place')}
            {' and tone.'}
          </>
        }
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
            { id: 'final', label: 'Final' },
            { id: 'name', label: 'Name' },
            { id: 'level', label: 'Level' },
            { id: 'used', label: 'Used by' },
          ]}
          shown={shown.length}
          total={rows.length}
          noun={L.lc('place')}
          nouns={L.lc('places')}
          placeholder={`Search final, name, notes or ${L.lc('spot')} names…`}
          onFold={(all) => fold.setAll(all ? groups.map((x) => x.key) : [])}
          allFolded={groups.every((x) => !fold.isOpen(x.key))}
          actions={
            <>
              <NewButton label={`New ${L.lc('place')}`} onNew={() => setCreating(true)} />
            </>
          }
        />
      )}
      {!rows && <ListSkeleton />}
      {rows && rows.length === 0 && (
        <EmptyState title={`No ${L.lc('places')} yet`}>
          Add one with New {L.lc('place')}, or import them in <a href="#/import">Import and backup</a>.
        </EmptyState>
      )}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun={L.lc('places')} onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList
          label={L.t('places')}
          groups={groups}
          grouped={view.group !== 'none'}
          fold={fold}
          columns={[
            { key: 'final', width: '3.5rem', label: 'Final' },
            { key: 'name', width: `minmax(${NAME_LEAST}, 1fr)`, label: 'Name' },
            // five equal, narrower spot columns (a long name is cut short, the whole of it in the tooltip); in a
            // narrow list spots 4 and 5 go first, then the other three together, then Due
            ...[1, 2, 3, 4, 5].map((t) => ({ key: `spot${t}`, width: spotWidth, label: `${L.t('spot')} ${t}`, hideBelow: SPOT_FROM[t] })),
            { key: 'due', width: 'var(--col-due)', label: 'Due', hideBelow: 550 },
            { key: 'status', width: 'var(--col-status)', label: 'Status' },
            historyColumn,
          ]}
          statusLabels={ITEM_STATUS.map(([, l]) => l)}
          focusKey={focusKey}
          onFocusDone={() => setFocusKey(null)}
          rowKey={(p) => p.id}
          href={(p) => `/places/${p.id}`}
          rowClass={(p) => (p.card_suspended ? 'is-suspended' : undefined)}
          history={(p) => ({ entity: 'places', id: p.id, name: p.final, noun: L.lc('place'), reviewed: p.reviewed })}
          renderRow={(p, show, clock) => {
            const st = itemStatus(p)
            return (
              <>
                <span className="cell-key k-place">{p.final}</span>
                <span className="cell-main">{p.name ?? <span className="muted">no name yet</span>}</span>
                {[1, 2, 3, 4, 5]
                  .filter((tone) => show(`spot${tone}`))
                  .map((tone) => {
                    // five equal columns, one per tone: a long name is cut short (full name in the tooltip), an empty spot is "—"
                    const s = p.spots.find((x) => x.tone === tone)
                    const name = s?.name ?? null
                    const used = s?.character_count ?? 0
                    return (
                      <Tipped
                        key={tone}
                        className={`cell-spot${!name && used ? ' warn-text' : !name ? ' muted' : ''}`}
                        tip={`${toneName(tone)}: ${name ?? 'not named'}${used ? ` (${plural(used, 'character')})` : ''}`}
                        describe
                      >
                        {name ?? '—'}
                      </Tipped>
                    )
                  })}
                {show('due') && <span className="cell-due">{itemDue(p, phone)}</span>}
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
        {creating && (
          <CreateDialog<Place>
            entity="places"
            noun={L.lc('place')}
            nameOf={(x) => itemTitle(x.final, x.name)}
            empty={{ final: '', name: '', ...Object.fromEntries(TONES.map((t) => [`spot${t}`, ''])), level: '', notes: '' }}
            fields={[
              { key: 'final', label: 'Final', required: true, narrow: true },
              { key: 'name', label: 'Name', required: true },
              {
                key: 'spots',
                label: L.t('spots'),
                hint: 'One per tone (5 is the neutral tone).',
                render: (_v, _set, { values, patch }) => (
                  <div className="spot-inputs" role="group" aria-label={L.t('spots')}>
                    {TONES.map((t) => (
                      <span key={t}>
                        <span className="tone-no" aria-hidden="true">
                          {t}
                        </span>
                        <input aria-label={`${L.t('spot')} ${t}`} value={values[`spot${t}`]} onChange={(e) => patch({ [`spot${t}`]: e.target.value })} />
                      </span>
                    ))}
                  </div>
                ),
              },
              ...LEVEL_AND_NOTES,
            ]}
            toBody={(v) => ({ spots: TONES.map((t) => ({ tone: t, name: v[`spot${t}`].trim() || null })) })}
            onCreated={created}
            onUndone={load}
            onClose={() => setCreating(false)}
          />
        )}
      </Presence>
    </div>
  )
}

export function PlaceDetail({ id }: { id: number }) {
  const L = useLabels()
  const [p, setP] = useState<(Place & { used_by: CharRef[] }) | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [err, setErr] = useState('')
  const load = useCallback(() => {
    api
      .get<Place & { used_by: CharRef[] }>(`/api/content/places/${id}`)
      .then((x) => {
        setP(x)
        setFailed(null)
      })
      .catch(setFailed)
  }, [id])
  useEffect(load, [load])

  const stillOpen = useStillOpen()
  // a field saves itself when it is left, also by leaving the page: what fails then is said in a toast
  const sayNotSaved = (why: string) => showToast({ kind: 'error', text: notSaved.save(itemTitle(p?.final ?? '', p?.name), why) })
  const save = async (patch: Record<string, unknown>) => {
    if (released()) return
    setErr('')
    try {
      await api.put(`/api/content/places/${id}`, patch)
      load()
    } catch (e) {
      if (stillOpen()) setErr((e as Error).message)
      else sayNotSaved((e as Error).message)
      throw e
    }
  }
  // the final typed now: one that another place has is not saved, its card is shown instead
  const [final, setFinal] = useState('')
  const existing = useExisting('places', p && final.trim() !== p.final ? final.trim() : '', id)
  const taken = existing.item
  const saveFinal = async (v: string) => {
    if (released()) return
    if (await existing.check(v.trim())) {
      if (!stillOpen()) sayNotSaved(`${v.trim()} already exists`)
      return false
    }
    try {
      await save({ final: v })
    } catch (e) {
      if (!(stillOpen() && e instanceof ApiError && e.field === 'final' && (await existing.check(v.trim())))) throw e
      setErr('')
      return false
    }
  }
  const [deleting, setDeleting] = useState(false)
  // a character of a spot opens its peek panel here
  const [peeked, setPeeked] = usePeeked()
  const spotEdit = useSpotEdit(p, id, load)
  // the other fields save by themselves when they are left; what one still holds is unsaved too
  const [typedIn, setTypedIn] = useState<Record<string, boolean>>({})
  const unsavedIn = (field: string) => (on: boolean) => setTypedIn((t) => (!!t[field] === on ? t : { ...t, [field]: on }))
  const typed = Object.values(typedIn).some(Boolean)
  const spots = spotEdit.dirty && !spotEdit.busy
  // while the spots are edited, Esc ends that first
  const { leave, released, go, back, dialog } = useLeaveForm({
    list: '/library/places',
    dirty: spots || typed,
    busy: spotEdit.busy && !typed,
    onAsk: () => setDeleting(false),
    unsaved: typed ? `What you changed in ${p?.final ?? ''} is not saved.` : `What you changed in the ${L.lc('spots')} of ${p?.final ?? ''} is not saved.`,
    save: spotEdit.editing
      ? () => {
          void spotEdit.save()
        }
      : undefined,
    stop: spotEdit.editing ? spotEdit.cancel : undefined,
  })

  if (!p && failed) return <ErrorPage error={failed} retry={load} gone={{ what: L.lc('place'), list: L.t('places'), href: '/library/places' }} />
  if (!p)
    return (
      <div className="page">
        <p className="muted">Loading…</p>
      </div>
    )
  return (
    <div className="page narrow">
      <PatternSurface as="header" className="page-band">
        {back}
        <h1>
          {L.t('place')} {p.final}
        </h1>
        {p.name && <p className="muted band-sub">{p.name}</p>}
      </PatternSurface>
      {err && <p className="error">{err}</p>}
      <div className="form-grid two">
        <Field label="Final">
          <EditCell
            className=""
            label="Final"
            value={p.final}
            onSave={saveFinal}
            onTyped={setFinal}
            onUnsaved={unsavedIn('final')}
            invalid={!!taken}
            describedBy={taken ? 'place-taken' : undefined}
          />
        </Field>
        <Field label="Name" off={!!taken}>
          <EditCell
            className=""
            label="Name"
            value={p.name}
            onSave={(v) => save({ name: v })}
            onUnsaved={unsavedIn('name')}
            invalid={p.missing.includes('name')}
          />
        </Field>
        {taken && (
          <ExistingCard id="place-taken" entity="places" item={taken} onAction={() => go(() => navigate(existingHref('places', taken.id)), spotEdit.dirty)} />
        )}
        <Field label="Level" optional off={!!taken} hint="Empty: the lowest level of its characters.">
          <EditCell
            className=""
            label="Level"
            value={p.level != null ? String(p.level) : ''}
            onSave={(v) => save({ level: v ? Number(v) : null })}
            onUnsaved={unsavedIn('level')}
          />
        </Field>
        <Field label="Notes" optional className="span2" off={!!taken}>
          <EditCell className="" label="Notes" value={p.notes} onSave={(v) => save({ notes: v })} onUnsaved={unsavedIn('notes')} />
        </Field>
      </div>
      <div className="used-head place-used-head">
        {/* every character is shown below, by spot: the heading alone, as in the dialogs when all of them fit */}
        <h3>{p.used_by.length ? `Used by ${plural(p.used_by.length, 'character')}, by ${L.lc('spot')}` : 'Not used by any character yet'}</h3>
      </div>
      <div className="block-head spots-head">
        <h2>{L.t('spots')}</h2>
        <div className="spot-edit-bar form-save">
          {spotEdit.editing ? (
            <>
              {spotEdit.dirty && (
                <span className="unsaved" role="status">
                  Unsaved changes
                </span>
              )}
              <button type="button" className="btn ghost" onClick={spotEdit.cancel}>
                Cancel
              </button>
              <button type="button" className="btn primary" onClick={spotEdit.save} disabled={spotEdit.busy} aria-keyshortcuts="Control+Enter">
                <span className="key-label">Save {L.lc('spots')}</span>
                <kbd aria-hidden="true">{KEY_SUBMIT}</kbd>
              </button>
            </>
          ) : (
            <button type="button" className="btn" onClick={spotEdit.start}>
              Edit {L.lc('spots')}
            </button>
          )}
        </div>
      </div>
      <p className="tiny muted">
        Each {L.lc('spot')} belongs to this {L.lc('place')} only. {L.t('spots')} where characters are set must keep a name.
      </p>
      {spotEdit.error && (
        <p className="error" role="alert">
          {spotEdit.error}
        </p>
      )}
      <div className={spotEdit.editing ? 'spots editing' : 'spots'}>
        {p.spots.map((s, i) => (
          <section key={s.tone} className="spot-card" aria-label={`${L.t('spot')} for ${toneName(s.tone)}`}>
            <div className="spot-head">
              <span className="tone-badge">
                Tone {s.tone}
                {s.tone === 5 ? ' (neutral)' : ''}
              </span>
              {spotEdit.editing ? (
                <input
                  className="spot-name"
                  aria-label={`Name of the ${L.lc('spot')} for ${toneName(s.tone)}`}
                  placeholder="Name this spot…"
                  value={spotEdit.draft[i]?.name ?? ''}
                  onChange={(e) => spotEdit.change(i, 'name', e.target.value)}
                  autoFocus={i === 0}
                />
              ) : s.name ? (
                <span className="spot-name">{s.name}</span>
              ) : (
                <AddSpotName
                  spot={`the ${L.lc('spot')} for ${toneName(s.tone)}`}
                  onSave={async (name) => {
                    if (released()) return
                    await api.put(`/api/content/places/${id}/spots/${s.tone}`, { name })
                    load()
                  }}
                  onUnsaved={unsavedIn(`spot ${s.tone}`)}
                />
              )}
            </div>
            {spotEdit.editing ? (
              <textarea
                className="spot-notes"
                rows={2}
                aria-label={`Notes for the ${L.lc('spot')} for ${toneName(s.tone)}`}
                placeholder="Notes"
                value={spotEdit.draft[i]?.notes ?? ''}
                onChange={(e) => spotEdit.change(i, 'notes', e.target.value)}
              />
            ) : s.notes ? (
              <p className="spot-notes notes-text">{s.notes}</p>
            ) : null}
            <div className="spot-used">
              {s.characters?.length ? (
                <UsedByGrid
                  rows={Infinity}
                  data={s.characters.map((c) => ({ ...c, tone: s.tone }))}
                  total={s.characters.length}
                  allHref={`#/library/characters?place_id=${p.id}`}
                  onOpen={(cid) => setPeeked({ kind: 'character', id: cid })}
                  label={`Characters at the ${L.lc('spot')} for ${toneName(s.tone)}`}
                />
              ) : (
                <span className="tiny muted">No characters here yet.</span>
              )}
            </div>
          </section>
        ))}
      </div>
      <section className="block-cards" aria-labelledby="place-cards">
        <h2 id="place-cards">Status</h2>
        <CardRows cards={ownCard('place', p)} of={p.final} onChange={load} />
      </section>
      {/* no Save: the fields save themselves, and the spots have theirs beside them */}
      <PageFoot onDelete={() => setDeleting(true)} />
      <Presence>
        {deleting && (
          <DeleteDialog
            what={`${L.lc('place')} ${p.final}`}
            keyText={p.final}
            suspended={!!p.card_suspended}
            usedBy={p.used_by.length}
            onClose={() => setDeleting(false)}
            onSuspend={() => suspendItem('places', p.id, true, itemTitle(p.final, p.name), load)}
            onDelete={async () => {
              await api.del(`/api/content/places/${id}`)
              showToast({ id: toastOf('item', `places/${id}`), text: deleted(itemTitle(p.final, p.name)) })
              leave()
            }}
          />
        )}
      </Presence>
      {dialog}
      <Presence>{peeked && <PeekPanel item={peeked} onOpen={setPeeked} onClose={() => setPeeked(null)} onChange={load} />}</Presence>
    </div>
  )
}

/** A spot without a name: a quiet "Add a name", which opens the field for that one name. Enter, or leaving the field, saves it like
 *  the fields above; empty or on Esc it closes again. Enter goes on to the next spot without a name. */
function AddSpotName({ spot, onSave, onUnsaved }: { spot: string; onSave: (name: string) => Promise<unknown>; onUnsaved: (on: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState('')
  const button = useRef<HTMLButtonElement>(null)
  const busy = useRef(false) // being saved, or saved: the name takes this field's place in a moment
  const [sent, setSent] = useState(false) // the same, drawn
  const unsaved = open && !!v.trim() && !sent
  useEffect(() => {
    onUnsaved(unsaved)
    return () => onUnsaved(false)
  }, [unsaved]) // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => {
    setV('')
    setOpen(false)
    requestAnimationFrame(() => button.current?.focus())
  }
  const save = async (byEnter = false) => {
    if (busy.current) return
    if (!v.trim()) {
      if (byEnter) close()
      else setOpen(false)
      return
    }
    busy.current = true
    setSent(true)
    try {
      await onSave(v.trim())
      if (byEnter) requestAnimationFrame(() => document.querySelector<HTMLElement>('.spots .spot-add, .spots-head .btn')?.focus())
    } catch (e) {
      busy.current = false
      setSent(false)
      showToast({ kind: 'error', text: notSaved.other((e as Error).message) }) // the name stays, so it can be saved again
    }
  }
  if (!open)
    return (
      <button ref={button} type="button" className="spot-name spot-add" aria-label={`Add a name to ${spot}`} onClick={() => setOpen(true)}>
        Add a name
      </button>
    )
  return (
    <input
      className="spot-name is-adding"
      autoFocus
      aria-label={`Name of ${spot}`}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={(e) => {
        if (!toDialog(e)) void save()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          void save(true)
        }
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
    />
  )
}

type SpotDraft = { tone: number; name: string; notes: string }
const draftOf = (p: Place | null): SpotDraft[] => (p?.spots ?? []).map((s) => ({ tone: s.tone, name: s.name ?? '', notes: s.notes ?? '' }))

/** The spots of a place view: read only until Edit spots; then Save stores all five at once (or none, on an
 *  error) and Cancel discards. Its keys and the question before leaving are the page's (useLeaveForm). No autosave. */
export function useSpotEdit(p: Place | null, id: number, reload: () => void) {
  const L = useLabels()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<SpotDraft[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const stillOpen = useStillOpen()
  const saved = draftOf(p)
  const dirty = editing && draft.some((d, i) => d.name !== saved[i]?.name || d.notes !== saved[i]?.notes)

  const start = () => {
    setDraft(draftOf(p))
    setError('')
    setEditing(true)
  }
  const cancel = useCallback(() => {
    setEditing(false)
    setError('')
    setDraft([])
  }, [])
  const change = (i: number, k: 'name' | 'notes', v: string) => setDraft((d) => d.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
  const save = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      await api.put(`/api/content/places/${id}/spots`, { spots: draft })
      setEditing(false)
      showToast({ text: spotsSaved(L.t('spots'), p ? itemTitle(p.final, p.name) : `this ${L.lc('place')}`) })
      reload()
    } catch (e) {
      const why = (e as Error).message
      if (stillOpen()) setError(why) // the changes stay, so they can be corrected
      else showToast({ kind: 'error', text: notSaved.save(itemTitle(p?.final ?? '', p?.name), why) })
    } finally {
      setBusy(false)
    }
  }, [id, draft, reload, p, L, stillOpen])

  return { editing, draft, dirty, error, busy, start, cancel, change, save }
}
