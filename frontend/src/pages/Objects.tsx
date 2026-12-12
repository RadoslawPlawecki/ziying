import CardsNav, { TabIntro } from '../components/CardsNav'
import EmptyState from '../components/EmptyState'
import { useCallback, useEffect, useState } from 'react'
import { api, mediaUrl, type Obj } from '../api'
import EditCell, { LevelCell } from '../components/EditCell'
import { byLevel, FoldAll, GroupBySelect, GroupHeaderRow, useFolded, type Group, type GroupBy } from '../components/Groups'
import { emptyFilter, FilterBar, passes, StatusPill } from '../components/ItemFilters'
import { DeleteDialog, DeleteMenuItem, MoreMenu, SuspendButton } from '../components/ItemActions'
import { AddField, LevelHeader, LevelSortSelect, sortByLevel, sortLevelGroups, useAddRow, useHighlight, useLevelSort } from '../components/ListTools'
import { gifName, strokeGifFor, uploadMedia } from '../media'
import { useLabels } from '../settings'

export default function ObjectsPage() {
  const L = useLabels()
  const [rows, setRows] = useState<Obj[] | null>(null)
  const [f, setF] = useState(() => emptyFilter(['gif']))
  const [groupBy, setGroupBy] = useState<GroupBy>('level')
  const folded = useFolded()
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<number | null>(null)
  const [sort, setSort, toggleSort] = useLevelSort('objects')
  const hl = useHighlight(rows !== null)
  const load = useCallback(() => { api.get<Obj[]>('/api/content/objects').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])
  const add = useAddRow({ glyph: '', meaning: '', level: '' }, {
    toast: (o: Obj) => `${L.t('object')} ${o.glyph} ${o.meaning ?? ''} added`.trim(),
    undo: (o: Obj) => api.del(`/api/content/objects/${o.id}`),
    onAdded: (o: Obj) => { setF(emptyFilter(['gif'])); hl.flash(o.id); load() }, // filters cleared, so the new row shows
    onUndone: () => load(),
  })

  const update = async (o: Obj, patch: Record<string, unknown>) => {
    setErr('')
    try { await api.put(`/api/content/objects/${o.id}`, patch); load() } catch (e) { setErr(`${o.glyph}: ${(e as Error).message}`); throw e }
  }
  const create = () => add.submit(async (v) => {
    const o = await api.post<Obj>('/api/content/objects', { ...v, level: v.level ? Number(v.level) : null })
    // a GIF the same way as characters, when stroke data exists; the object is added even if this fails
    strokeGifFor(o.glyph).then((blob) => blob && uploadMedia('stroke', { object_id: o.id }, blob, gifName(o.glyph)).then(load)).catch(() => {})
    return o
  })
  const [noData, setNoData] = useState<Set<number>>(new Set())
  const makeGif = async (o: Obj) => {
    setBusy(o.id)
    try {
      const blob = await strokeGifFor(o.glyph)
      if (!blob) setNoData((n) => new Set(n).add(o.id))
      else { await uploadMedia('stroke', { object_id: o.id }, blob, gifName(o.glyph)); load() }
    } finally { setBusy(null) }
  }
  const [deleting, setDeleting] = useState<Obj | null>(null)

  if (!rows) return <div className="page"><p className={err ? 'error' : 'muted'}>{err || 'Loading…'}</p></div>
  const shown = rows.filter((o) => passes(f, o, [o.glyph, o.meaning, o.notes]) && (!f.gif || f.gif === gifState(o)))
  // a GIF it has, one that can still be made, or none possible (no stroke data for the glyph)
  const gifState = (o: Obj) => o.stroke_gif_path ? 'yes' : (o.has_stroke_data === false || noData.has(o.id)) ? 'na' : 'no'
  const groups: Group<Obj>[] = groupBy === 'level'
    ? sortLevelGroups(byLevel(shown, (o) => o.level_effective), sort)
    : [{ key: 'all', title: '', rows: sortByLevel(shown, (o) => o.level_effective, sort) }]
  return (
    <div className="page">
      <CardsNav current="/objects" />
      <TabIntro>
      {L.t('objects')} are the components of characters: a glyph and its meaning. Every {L.lc('object')} gets an{' '}
      {L.kind('object')} card; when stroke data is installed it also gets a stroke-order GIF and the writing quiz.
      </TabIntro>
      {err && <p className="error">{err}</p>}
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
        <button className="btn primary" disabled={add.busy || !add.values.glyph.trim() || !add.values.meaning.trim()}>Add {L.lc('object')}</button>
        {add.errors.form && <p className="error add-form-error" role="alert">{add.errors.form}</p>}
      </form>
      <FilterBar f={f} setF={setF} shown={shown.length} total={rows.length} noun={L.lc('object')} nouns={L.lc('objects')}
                 placeholder="Search glyph, meaning or notes…">
        <label>Stroke GIF
          <select value={f.gif} onChange={(e) => setF({ ...f, gif: e.target.value })}>
            <option value="">Any</option>
            <option value="yes">Has a GIF</option>
            <option value="no">No GIF yet</option>
            <option value="na">N/A (no stroke data)</option>
          </select>
        </label>
      </FilterBar>
      <div className="list-tools">
        <GroupBySelect value={groupBy} onChange={setGroupBy} options={[['level', 'Level'], ['none', 'None']]} />
        <LevelSortSelect value={sort} onChange={setSort} />
        {groupBy !== 'none' && <FoldAll groups={groups} folded={folded} />}
      </div>
      {shown.length === 0 && <EmptyState title={`No ${L.lc('objects')} match these filters`} />}
      <div className="table-scroll">
        <table className="data-table editable objects-table">
          <colgroup>
            <col className="w-glyph" /><col className="w-meaning" /><col className="w-level" />
            <col className="w-gif" /><col className="w-used" /><col className="w-card" /><col className="w-actions" />
          </colgroup>
          <thead>
            <tr>
              <th>Glyph</th><th>Meaning</th><LevelHeader dir={sort} onToggle={toggleSort} /><th>GIF</th><th className="num">Used by</th><th>Card</th>
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          {groups.map((grp) => (
          <tbody key={`${groupBy}-${grp.key}`} className="group">
            {groupBy !== 'none' && <GroupHeaderRow title={grp.title} n={grp.rows.length} cols={7} open={folded.isOpen(grp.key)} onToggle={() => folded.toggle(grp.key)} />}
            {folded.isOpen(grp.key) && grp.rows.map((o) => (
              <tr key={o.id} ref={hl.ref(o.id)} className={[o.card_suspended ? 'is-suspended' : '', hl.cls(o.id)].filter(Boolean).join(' ') || undefined}>
                <td className={groupBy !== 'none' ? 'hanzi-cell nested' : 'hanzi-cell'}><span lang="zh-CN">{o.glyph}</span></td>
                <td><EditCell label={`Meaning of ${o.glyph}`} value={o.meaning} onSave={(v) => update(o, { meaning: v })} invalid={o.missing.includes('meaning')} /></td>
                <td><LevelCell item={o} name={o.glyph} onSave={(level) => update(o, { level })} /></td>
                <td>
                  {o.stroke_gif_path
                    ? <img className="gif-thumb" src={mediaUrl(o.stroke_gif_path)} alt={`Stroke order of ${o.glyph}`} width={44} height={44} />
                    : o.has_stroke_data === false || noData.has(o.id)
                      ? <span className="muted na" title={`There is no stroke data for ${o.glyph}, so no stroke-order GIF can be made`}>N/A</span>
                      : o.has_stroke_data === null
                        ? <span className="muted na" title="Stroke data is not installed (Settings → Resources)">N/A</span>
                        : <button className="btn small ghost" disabled={busy === o.id} onClick={() => makeGif(o)}>Make</button>}
                </td>
                <td className="num">{(o.used_by ?? 0) > 0 ? <a href={`#/characters?object_id=${o.id}`} title="Show these characters">{o.used_by}</a> : 0}</td>
                <td><StatusPill r={o} /></td>
                <td>
                  <div className="row-actions">
                    <SuspendButton entity="objects" id={o.id} suspended={!!o.card_suspended} onDone={load} small />
                    <MoreMenu label={`More actions for ${o.glyph}`}>
                      <DeleteMenuItem onClick={() => setDeleting(o)} disabledReason={(o.used_by ?? 0) > 0 ? 'Used by characters' : undefined} />
                    </MoreMenu>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          ))}
        </table>
      </div>
      {deleting && (
        <DeleteDialog what={`${L.lc('object')} ${deleting.glyph}`} keyText={deleting.glyph} suspended={!!deleting.card_suspended}
                      onClose={() => setDeleting(null)}
                      onSuspend={async () => { await api.post(`/api/content/objects/${deleting.id}/suspend`, { suspended: true }); load() }}
                      onDelete={async () => { await api.del(`/api/content/objects/${deleting.id}`); load() }} />
      )}
    </div>
  )
}
