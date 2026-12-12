import CardsNav, { TabIntro } from '../components/CardsNav'
import EmptyState from '../components/EmptyState'
import { useCallback, useEffect, useState } from 'react'
import { api, CATEGORIES, type Category, type Guest } from '../api'
import EditCell, { LevelCell } from '../components/EditCell'
import { byLevel, FoldAll, GroupBySelect, GroupHeaderRow, useFolded, type Group, type GroupBy } from '../components/Groups'
import { DeleteDialog, DeleteMenuItem, MoreMenu, SuspendButton } from '../components/ItemActions'
import { emptyFilter, FilterBar, passes, StatusPill } from '../components/ItemFilters'
import { CategorySelect } from '../components/Pickers'
import { useLabels, useSettings } from '../settings'

export default function GuestsPage() {
  const L = useLabels()
  const { categoryLabel } = useSettings()
  const [rows, setRows] = useState<Guest[] | null>(null)
  const [f, setF] = useState(() => emptyFilter(['category']))
  const [groupBy, setGroupBy] = useState<GroupBy>('category-level')
  const folded = useFolded()
  const [err, setErr] = useState('')
  const [add, setAdd] = useState({ initial: '', name: '', category: '' as Category | '', level: '' })

  const load = useCallback(() => { api.get<Guest[]>('/api/content/guests').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])

  const update = async (g: Guest, patch: Record<string, unknown>) => {
    setErr('')
    try {
      await api.put(`/api/content/guests/${g.id}`, patch)
      load()
    } catch (e) { setErr(`${g.initial}: ${(e as Error).message}`); throw e }
  }
  const create = async () => {
    setErr('')
    try {
      await api.post('/api/content/guests', { ...add, level: add.level ? Number(add.level) : null })
      setAdd({ initial: '', name: '', category: '', level: add.level }) // the level stays for the next one
      load()
    } catch (e) { setErr((e as Error).message) }
  }
  const [deleting, setDeleting] = useState<Guest | null>(null)

  if (!rows) return <div className="page"><p className={err ? 'error' : 'muted'}>{err || 'Loading…'}</p></div>
  const shown = rows.filter((g) => passes(f, g, [g.initial, g.name, g.notes]) && (!f.category || (f.category === 'none' ? !g.category : g.category === f.category)))
  const byCategory = (list: Guest[]): Group<Guest>[] => [
    { key: 'none', title: 'No category yet (needs attention)', rows: list.filter((g) => !g.category) },
    ...CATEGORIES.map((c) => ({ key: c, title: categoryLabel(c) ?? c, rows: list.filter((g) => g.category === c) })),
  ].filter((g) => g.rows.length > 0)
  const levels = (list: Guest[]) => byLevel(list, (g) => g.level_effective)
  // outer groups, and (for the two-step choices) how each one is split again
  const [outer, inner]: [(l: Guest[]) => Group<Guest>[], ((l: Guest[]) => Group<Guest>[]) | null] =
    groupBy === 'category-level' ? [byCategory, levels]
      : groupBy === 'level-category' ? [levels, byCategory]
        : groupBy === 'category' ? [byCategory, null]
          : groupBy === 'level' ? [levels, null]
            : [(l) => [{ key: 'all', title: '', rows: l }], null]
  const groups = outer(shown)

  return (
    <div className="page">
      <CardsNav current="/guests" />
      <TabIntro>
      One {L.lc('guest')} per pinyin initial. Every {L.lc('guest')} needs an initial, a name and a category, and gets a{' '}
      {L.kind('guest')} card. The fourth category’s name is set in Settings.
      </TabIntro>
      {err && <p className="error">{err}</p>}
      <form className="add-row" onSubmit={(e) => { e.preventDefault(); create() }} aria-label={`Add a ${L.lc('guest')}`}>
        <input aria-label="Initial" placeholder="Initial (f-)" value={add.initial} onChange={(e) => setAdd({ ...add, initial: e.target.value })} />
        <input aria-label="Name" placeholder="Name" value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
        <CategorySelect value={add.category} onChange={(c) => setAdd({ ...add, category: c })} />
        <input aria-label="Level" className="narrow-input" inputMode="numeric" placeholder="Level" value={add.level}
               onChange={(e) => setAdd({ ...add, level: e.target.value.replace(/\D/g, '') })} />
        <button className="btn primary" disabled={!add.initial.trim() || !add.name.trim() || !add.category}>Add {L.lc('guest')}</button>
      </form>
      <FilterBar f={f} setF={setF} shown={shown.length} total={rows.length} noun={L.lc('guest')} nouns={L.lc('guests')}
                 placeholder="Search initial, name or notes…">
        <label>Category
          <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            <option value="">Any</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
            <option value="none">No category yet</option>
          </select>
        </label>
      </FilterBar>
      <div className="list-tools">
        <GroupBySelect value={groupBy} onChange={setGroupBy} options={[['category-level', 'Category, then level'], ['level-category', 'Level, then category'], ['category', 'Category'], ['level', 'Level'], ['none', 'Nothing']]} />
        {groupBy !== 'none' && <FoldAll groups={groups} folded={folded} />}
      </div>
      {shown.length === 0 && <EmptyState title={`No ${L.lc('guests')} match these filters`} />}
      <div className="table-scroll">
        <table className="data-table editable guests-table">
          <colgroup>
            <col className="w-key" /><col className="w-name" /><col className="w-category" /><col className="w-level" />
            <col className="w-used" /><col className="w-card" /><col className="w-actions" />
          </colgroup>
          <thead>
            <tr>
              <th>Initial</th><th>Name</th><th>Category</th><th>Level</th>
              <th className="num">Used by</th><th>Card</th><th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          {groups.map((grp) => (
            <tbody key={`${groupBy}-${grp.key}`} className="group">
              {groupBy !== 'none' && <GroupHeaderRow title={grp.title} n={grp.rows.length} cols={7} open={folded.isOpen(grp.key)} onToggle={() => folded.toggle(grp.key)} />}
              {folded.isOpen(grp.key) && (inner
                ? inner(grp.rows).map((sub) => {
                    const k = `${grp.key}:${sub.key}`
                    return [
                      <GroupHeaderRow key={k} sub title={sub.title} n={sub.rows.length} cols={7} open={folded.isOpen(k)} onToggle={() => folded.toggle(k)} />,
                      ...(folded.isOpen(k) ? sub.rows.map((g) => <Row key={g.id} g={g} update={update} load={load} onDelete={setDeleting} nested={2} />) : []),
                    ]
                  })
                : grp.rows.map((g) => <Row key={g.id} g={g} update={update} load={load} onDelete={setDeleting} nested={groupBy !== 'none' ? 1 : 0} />))}
            </tbody>
          ))}
        </table>
      </div>
      {deleting && (
        <DeleteDialog what={`${L.lc('guest')} ${deleting.initial}`} keyText={deleting.initial} suspended={!!deleting.card_suspended}
                      onClose={() => setDeleting(null)}
                      onSuspend={async () => { await api.post(`/api/content/guests/${deleting.id}/suspend`, { suspended: true }); load() }}
                      onDelete={async () => { await api.del(`/api/content/guests/${deleting.id}`); load() }} />
      )}
    </div>
  )
}

function Row({ g, update, load, onDelete, nested }: {
  g: Guest; update: (g: Guest, p: Record<string, unknown>) => Promise<void>; load: () => void; onDelete: (g: Guest) => void; nested: 0 | 1 | 2
}) {
  const used = g.used_by ?? 0
  return (
    <tr className={g.card_suspended ? 'is-suspended' : ''}>
      <td className={nested === 2 ? 'nested deep' : nested ? 'nested' : ''}><EditCell label={`Initial of ${g.initial}`} value={g.initial} onSave={(v) => update(g, { initial: v })} /></td>
      <td><EditCell label={`Name of ${g.initial}`} value={g.name} onSave={(v) => update(g, { name: v })} invalid={g.missing.includes('name')} /></td>
      <td>
        <CategorySelect className="cell-select" label={`Category of ${g.initial}`} value={g.category ?? ''} onChange={(c) => { update(g, { category: c }).catch(() => {}) }} />
      </td>
      <td><LevelCell item={g} name={g.initial} onSave={(level) => update(g, { level })} /></td>
      <td className="num">{used > 0 ? <a href={`#/characters?guest_id=${g.id}`} title="Show these characters">{used}</a> : used}</td>
      <td><StatusPill r={g} /></td>
      <td>
        <div className="row-actions">
          <SuspendButton entity="guests" id={g.id} suspended={!!g.card_suspended} onDone={load} small />
          <MoreMenu label={`More actions for ${g.initial}`}>
            <DeleteMenuItem onClick={() => onDelete(g)} disabledReason={used > 0 ? 'Used by characters' : undefined} />
          </MoreMenu>
        </div>
      </td>
    </tr>
  )
}
