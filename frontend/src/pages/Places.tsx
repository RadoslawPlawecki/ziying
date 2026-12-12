import CardsNav, { TabIntro } from '../components/CardsNav'
import { useCallback, useEffect, useState } from 'react'
import { api, type CharRef, type Place } from '../api'
import { navigate } from '../App'
import { toneName } from '../components/Details'
import EditCell from '../components/EditCell'
import EmptyState from '../components/EmptyState'
import { BackLink } from '../components/Icon'
import { emptyFilter, FilterBar, passes, StatusPill } from '../components/ItemFilters'
import { byLevel, FoldAll, GroupBySelect, GroupHeading, useFolded, type Group, type GroupBy } from '../components/Groups'
import { DeleteDialog, DeleteMenuItem, MoreMenu, SuspendButton } from '../components/ItemActions'
import PatternSurface from '../components/PatternSurface'
import { plural } from '../format'
import { useLabels } from '../settings'

export default function PlacesPage() {
  const L = useLabels()
  const [rows, setRows] = useState<Place[] | null>(null)
  const [err, setErr] = useState('')
  const [add, setAdd] = useState({ final: '', name: '', level: '' })
  const [f, setF] = useState(() => emptyFilter(['tone']))
  const [groupBy, setGroupBy] = useState<GroupBy>('level')
  const folded = useFolded()
  const load = useCallback(() => { api.get<Place[]>('/api/content/places').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])
  const create = async () => {
    setErr('')
    try {
      const p = await api.post<Place>('/api/content/places', { ...add, level: add.level ? Number(add.level) : null })
      setAdd({ final: '', name: '', level: '' })
      navigate(`/places/${p.id}`)
    } catch (e) { setErr((e as Error).message) }
  }

  if (!rows) return <div className="page"><p className={err ? 'error' : 'muted'}>{err || 'Loading…'}</p></div>
  const shown = rows.filter((p) => passes(f, p, [p.final, p.name, p.notes, ...p.spots.map((s) => s.name)]) && (
    !f.tone || (f.tone === 'all-named' ? p.spots.every((s) => s.name) : p.spots.some((s) => !s.name && s.character_count))))
  const groups: Group<Place>[] = groupBy === 'level' ? byLevel(shown, (p) => p.level_effective) : [{ key: 'all', title: '', rows: shown }]
  return (
    <div className="page">
      <CardsNav current="/places" />
      <TabIntro>
      One {L.lc('place')} per pinyin final. Inside each {L.lc('place')} there are five {L.lc('spots')}, one per tone (5 is the
      neutral tone), and they are different in every {L.lc('place')}. A character’s {L.lc('spot')} comes from its {L.lc('place')} and tone.
      </TabIntro>
      {err && <p className="error">{err}</p>}
      <form className="add-row" onSubmit={(e) => { e.preventDefault(); create() }} aria-label={`Add a ${L.lc('place')}`}>
        <input aria-label="Final" placeholder="Final (-ei)" value={add.final} onChange={(e) => setAdd({ ...add, final: e.target.value })} />
        <input aria-label="Name" placeholder="Name" value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
        <input aria-label="Level" className="narrow-input" inputMode="numeric" placeholder="Level" value={add.level}
               onChange={(e) => setAdd({ ...add, level: e.target.value.replace(/\D/g, '') })} />
        <button className="btn primary" disabled={!add.final.trim() || !add.name.trim()}>Add {L.lc('place')}</button>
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
        <GroupBySelect value={groupBy} onChange={setGroupBy} options={[['level', 'Level'], ['none', 'Nothing']]} />
        {groupBy !== 'none' && <FoldAll groups={groups} folded={folded} />}
      </div>
      {groups.map((grp) => {
        const grid = (
          <div className="place-grid">
            {grp.rows.map((p) => (
              <a key={p.id} className="place-card" href={`#/places/${p.id}`}>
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
  const saveSpot = async (tone: number, patch: Record<string, unknown>) => {
    setErr('')
    try { await api.put(`/api/content/places/${id}/spots/${tone}`, patch); load() } catch (e) { setErr((e as Error).message); throw e }
  }
  const [deleting, setDeleting] = useState(false)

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
      <h2>{L.t('spots')}</h2>
      <p className="tiny muted">Each {L.lc('spot')} belongs to this {L.lc('place')} only. A {L.lc('spot')} where characters are set must keep a name.</p>
      <div className="spots">
        {p.spots.map((s) => (
          <section key={s.tone} className="spot-card" aria-label={`${L.t('spot')} for ${toneName(s.tone)}`}>
            <div className="spot-head">
              <span className="tone-badge">Tone {s.tone}{s.tone === 5 ? ' (neutral)' : ''}</span>
              <EditCell className="spot-name" label={`Name of the ${L.lc('spot')} for ${toneName(s.tone)}`} value={s.name} placeholder="Name this spot…"
                        onSave={(v) => saveSpot(s.tone, { name: v })} />
            </div>
            <EditCell className="spot-notes" label={`Notes for the ${L.lc('spot')} for ${toneName(s.tone)}`} value={s.notes} placeholder="Notes"
                      onSave={(v) => saveSpot(s.tone, { notes: v })} />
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
