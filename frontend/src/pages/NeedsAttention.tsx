import ErrorPage from '../components/ErrorPage'
import Field from '../components/Field'
import Select, { TONE_OPTIONS } from '../components/Select'
import { useCallback, useEffect, useRef, useState } from 'react'
import { PageSkeleton } from '../components/Skeleton'
import { api, peek, type AttentionRow, type Match, type NeedsAttention } from '../api'
import { toneName } from '../components/Details'
import { EntityPicker, ObjectTokens } from '../components/Pickers'
import { useTried } from '../components/useTried'
import { characterProblems } from '../characterProblems'
import { useLabels } from '../settings'
import { failed as notDone, itemTitle } from '../toastText'
import { useLeaveAsk } from '../components/LeaveForm'
import { useSayFailed } from '../components/useSayFailed'
import MoreBack from '../components/MoreBack'

type Entity = 'guests' | 'places' | 'objects' | 'characters'

/** Incomplete items, each with a small form for exactly what it misses. Their cards are paused until
 *  they are complete; saving one brings its cards back at once. */
export default function NeedsAttentionPage() {
  const L = useLabels()
  const [d, setD] = useState<NeedsAttention | null>(() => peek('/api/needs-attention'))
  const [failed, setFailed] = useState<unknown>(null)
  const [fixed, setFixed] = useState(0)
  const load = useCallback(() => {
    api
      .get<NeedsAttention>('/api/needs-attention')
      .then((r) => {
        setD(r)
        setFailed(null)
        window.dispatchEvent(new Event('ziying:attention')) // the sidebar count follows
      })
      .catch(setFailed)
  }, [])
  useEffect(load, [load])
  // what is typed in any of the small forms: every way out asks first
  const [typedIn, setTypedIn] = useState<string[]>([])
  const unsavedIn = useCallback((form: string, on: boolean) => setTypedIn((t) => [...t.filter((x) => x !== form), ...(on ? [form] : [])]), [])
  const { dialog } = useLeaveAsk({ dirty: typedIn.length > 0, unsaved: 'What you filled in here is not saved.' })
  if (failed && !d) return <ErrorPage error={failed} retry={load} />
  if (!d) return <PageSkeleton title="Needs attention" />
  const done = () => {
    setFixed((n) => n + 1)
    load()
  }

  if (d.total === 0)
    return (
      <div className="page narrow">
        <MoreBack />
        <h1>Needs attention</h1>
        <p>
          {fixed ? 'All done: everything is complete and back in review.' : 'Everything is complete.'} <a href="#/">Back to the dashboard</a>.
        </p>
      </div>
    )

  const section = (entity: Entity, title: string, rows: AttentionRow[]) =>
    rows.length > 0 && (
      <section className="attention-section">
        <h2 className="count-title">
          {title} <span className="count-chip">{rows.length}</span>
        </h2>
        {rows.map((r) => (
          <Fixer key={`${entity}-${r.id}-${r.fields.join()}`} entity={entity} row={r} onUnsaved={unsavedIn} onDone={done} />
        ))}
      </section>
    )

  return (
    <div className="page narrow">
      {dialog}
      <MoreBack />
      <h1>Needs attention</h1>
      <p className="muted measure">
        These items are missing something they need. Fill it in right here: their cards are paused (the review history is kept) and come back as soon as an item
        is complete.
      </p>
      {fixed > 0 && (
        <p className="ok" role="status">
          {fixed} fixed. {d.total} to go.
        </p>
      )}
      {section('characters', 'Characters', d.characters)}
      {section('guests', L.t('guests'), d.guests)}
      {section('places', L.t('places'), d.places)}
      {section('objects', L.t('objects'), d.objects)}
    </div>
  )
}

const EDIT_LINK: Record<Entity, (r: AttentionRow) => string> = {
  characters: (r) => `#/characters/${r.id}`,
  guests: () => '#/guests',
  places: (r) => `#/places/${r.id}`,
  objects: () => '#/objects',
}

function Fixer({ entity, row, onUnsaved, onDone }: { entity: Entity; row: AttentionRow; onUnsaved: (form: string, on: boolean) => void; onDone: () => void }) {
  const L = useLabels()
  const has = (f: string) => row.fields.includes(f)
  const start = (k: string) => (row.values[k] == null ? '' : String(row.values[k]))
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(row.fields.map((f) => [f, start(f)])))
  const [spotName, setSpotName] = useState('')
  const [guest, setGuest] = useState<Match | null>(null)
  const [place, setPlace] = useState<Match | null>(null)
  const [objects, setObjects] = useState<Match[]>([])
  const [err, setErr] = useState('')
  const sayFailed = useSayFailed(setErr)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false) // saved, and the page is being loaded again
  const form = `${entity}-${row.id}`
  const typed = row.fields.some((f) => (v[f] ?? '').trim() !== start(f).trim()) || !!spotName.trim() || !!guest || !!place || objects.length > 0
  const unsaved = typed && !busy && !done
  useEffect(() => {
    onUnsaved(form, unsaved)
    return () => onUnsaved(form, false)
  }, [form, unsaved, onUnsaved])
  const root = useRef<HTMLFormElement>(null)

  // what to do in each field that is still wrong, the same sentences as in the forms (characterProblems.ts)
  const value = (k: string) => (has(k) ? (v[k] ?? '') : start(k))
  const all: Record<string, string | undefined> =
    entity === 'characters'
      ? characterProblems(
          {
            hanzi: row.key,
            keyword: value('keyword'),
            pinyin: value('pinyin'),
            tone: value('tone'),
            level: value('level'),
            guest: !!guest,
            place: !!place,
            objects: objects.length,
            spotNamed: !row.spot || spotName.trim() !== '',
          },
          L.lc,
        )
      : { initial: 'Add an initial, such as f-', final: 'Add a final, such as -ei', name: 'Add a name', glyph: 'Add a glyph', meaning: 'Add a meaning' }
  const problems = Object.fromEntries(row.fields.filter((f) => f !== 'hanzi' && (entity === 'characters' || !(v[f] ?? '').trim())).map((f) => [f, all[f]]))
  const { wrong, check } = useTried(root, problems)

  const text = (k: string, label: string, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) => (
    <Field key={k} label={label} error={wrong(k)}>
      <input value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} aria-invalid={!!wrong(k) || undefined} {...extra} />
    </Field>
  )
  const picker = (k: 'guest' | 'place', at: Match | null, set: (m: Match | null) => void) => (
    <Field key={k} as="div" label={L.t(k)} error={wrong(k)}>
      <EntityPicker type={k} value={at} onChange={set} invalid={!!wrong(k)} level={start('level')} />
    </Field>
  )

  const fields: React.ReactNode[] = []
  if (entity === 'guests') {
    if (has('initial')) fields.push(text('initial', 'Initial', { placeholder: 'f-' }))
    if (has('name')) fields.push(text('name', 'Name'))
  } else if (entity === 'places') {
    if (has('final')) fields.push(text('final', 'Final', { placeholder: '-ei' }))
    if (has('name')) fields.push(text('name', 'Name'))
  } else if (entity === 'objects') {
    if (has('glyph')) fields.push(text('glyph', 'Glyph', { lang: 'zh-CN', className: 'glyph' }))
    if (has('meaning')) fields.push(text('meaning', 'Meaning'))
  } else {
    if (has('keyword')) fields.push(text('keyword', 'Keyword'))
    if (has('pinyin')) fields.push(text('pinyin', 'Pinyin (with tone mark)', { placeholder: 'tǔ' }))
    if (has('tone'))
      fields.push(
        <Field key="tone" label="Tone" error={wrong('tone')}>
          <Select value={v.tone ?? ''} onChange={(tone) => setV({ ...v, tone })} options={TONE_OPTIONS} invalid={!!wrong('tone')} />
        </Field>,
      )
    if (has('level')) fields.push(text('level', 'Level', { inputMode: 'numeric' }))
    if (has('guest')) fields.push(picker('guest', guest, setGuest))
    if (has('place')) fields.push(picker('place', place, setPlace))
    if (has('objects'))
      fields.push(
        <Field key="objects" as="div" className="span-all" label={L.t('objects')} error={wrong('objects')}>
          <ObjectTokens value={objects} onChange={setObjects} invalid={!!wrong('objects')} level={start('level')} />
        </Field>,
      )
    if (has('spot') && row.spot)
      fields.push(
        <Field
          key="spot"
          className="span-all"
          error={wrong('spot')}
          label={
            <>
              Name the {L.lc('spot')} for {toneName(row.spot.tone)} in {L.lc('place')} {row.spot.place}
              {row.spot.place_name ? ` (${row.spot.place_name})` : ''}
            </>
          }
        >
          <input
            value={spotName}
            onChange={(e) => setSpotName(e.target.value)}
            aria-invalid={!!wrong('spot') || undefined}
            placeholder={`Every character in this ${L.lc('place')} with this tone uses it`}
          />
        </Field>,
      )
  }

  const save = async () => {
    if (busy || !check()) return
    setBusy(true)
    setErr('')
    try {
      if (entity === 'characters') {
        if (has('spot') && row.spot) await api.put(`/api/content/places/${row.spot.place_id}/spots/${row.spot.tone}`, { name: spotName })
        const body: Record<string, unknown> = {}
        for (const f of ['keyword', 'pinyin', 'tone', 'level']) if (has(f)) body[f] = f === 'tone' || f === 'level' ? Number(v[f]) : v[f]
        if (guest) body.guest_id = guest.id
        if (place) body.place_id = place.id
        if (objects.length) body.object_ids = objects.map((o) => o.id)
        if (Object.keys(body).length) await api.put(`/api/content/characters/${row.id}`, body)
      } else {
        await api.put(`/api/content/${entity}/${row.id}`, Object.fromEntries(row.fields.map((f) => [f, v[f]])))
      }
      setDone(true)
      onDone()
    } catch (e) {
      sayFailed(e, (why) => notDone.save(itemTitle(row.key, row.name), why))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      ref={root}
      className="fixer"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      aria-label={`Complete ${row.key}`}
    >
      <div className="fixer-head">
        <span className={entity === 'places' || entity === 'guests' ? 'fixer-key' : 'fixer-key glyph'} lang="zh-CN">
          {row.key}
        </span>
        <span>{row.name ?? <span className="muted">no name yet</span>}</span>
        {row.level != null && <span className="muted tiny">Level {row.level}</span>}
        <span className="spacer" />
        <a className="tiny" href={EDIT_LINK[entity](row)}>
          Open
        </a>
      </div>
      <ul className="problems">
        {row.problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <div className="fixer-fields">{fields}</div>
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      <div className="button-row">
        <button className="btn primary small" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  )
}
