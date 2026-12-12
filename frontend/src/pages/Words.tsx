/* Words: multi-character items reviewed with one "word review" card each. A word stays locked until
   every character in it exists and has been introduced (or the rule chosen in Settings). */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, type Word, type WordChip, type WordDictEntry, type WordPreview, type WordStatus } from '../api'
import CardsNav, { TabIntro } from '../components/CardsNav'
import EmptyState from '../components/EmptyState'
import { byLevel, FoldAll, GroupBySelect, GroupHeaderRow, useFolded, type Group, type GroupBy } from '../components/Groups'
import { BackLink } from '../components/Icon'
import { DeleteDialog, DeleteMenuItem, MoreMenu, SuspendButton } from '../components/ItemActions'
import { AddField, LevelHeader, LevelSortSelect, sortByLevel, sortLevelGroups, useAddRow, useHighlight, useLevelSort } from '../components/ListTools'
import { showToast } from '../components/Toast'
import { formatDate, plural } from '../format'
import { pinyinChange } from '../pinyinInput'
import { useLabels } from '../settings'

const STATUS: [WordStatus, string][] = [
  ['locked', 'Locked'], ['new', 'New'], ['learning', 'Learning'], ['review', 'In review'], ['suspended', 'Suspended'],
]
const statusLabel = (s: WordStatus) => STATUS.find(([k]) => k === s)?.[1] ?? s
const navigate = (to: string) => { window.location.hash = `#${to}` }

/** The characters of a word as chips: hanzi + keyword, or greyed with "Create character card". */
export function CharChips({ chars, compact }: { chars: WordChip[]; compact?: boolean }) {
  return (
    <span className={compact ? 'word-chips compact' : 'word-chips'}>
      {chars.map((c, i) => c.missing
        ? (
          <a key={i} className="word-chip missing" href={`#/characters/new?hanzi=${encodeURIComponent(c.hanzi)}`}
             title={`${c.hanzi} is not in your characters yet: create its character card`}>
            <span className="hanzi" lang="zh-CN">{c.hanzi}</span>
            {!compact && <span className="chip-text">Create character card</span>}
          </a>
        ) : (
          <a key={i} className="word-chip" href={`#/characters/${c.character_id}`} title={`Open ${c.hanzi} in the editor`}>
            <span className="hanzi" lang="zh-CN">{c.hanzi}</span>
            <span className="chip-text">{c.keyword}</span>
          </a>
        ))}
    </span>
  )
}

function WordStatusPill({ w }: { w: Word }) {
  return (
    <span className={`status status-${w.status === 'locked' ? 'attention' : w.status}`} title={w.locked ? `${w.reason}. ${w.hint}` : undefined}>
      {statusLabel(w.status)}
    </span>
  )
}

// ------------------------------------------------------------------------ list
export default function WordsPage() {
  const L = useLabels()
  const [rows, setRows] = useState<Word[] | null>(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [level, setLevel] = useState('')
  const [status, setStatus] = useState('')
  const [missingOnly, setMissingOnly] = useState('')
  const [groupBy, setGroupBy] = useState<GroupBy>('level')
  const folded = useFolded()
  const [deleting, setDeleting] = useState<Word | null>(null)
  const [sort, setSort, toggleSort] = useLevelSort('words')
  const hl = useHighlight(rows !== null)
  const load = useCallback(() => { api.get<Word[]>('/api/content/words').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])
  const add = useAddRow({ text: '', pinyin: '', meaning: '', level: '' }, {
    toast: (w: Word) => `${L.t('word')} ${w.text} ${w.meaning} added`,
    link: (w: Word) => ({ label: 'Open', href: `#/words/${w.id}` }),
    undo: (w: Word) => api.del(`/api/content/words/${w.id}`),
    onAdded: (w: Word) => { setQ(''); setLevel(''); setStatus(''); setMissingOnly(''); hl.flash(w.id); load() },
    onUndone: () => load(),
  })
  const create = () => add.submit((v) => api.post<Word>('/api/content/words', { ...v, text: v.text.trim(), level: v.level ? Number(v.level) : null }))
  // like the word editor: a single dictionary entry fills pinyin and meaning, where they are empty or were filled before
  const autoFilled = useRef<{ pinyin: string; meaning: string }>({ pinyin: '', meaning: '' })
  useEffect(() => {
    const text = add.values.text.trim()
    if ([...text].length < 2) return
    const t = window.setTimeout(() => {
      api.get<{ available: boolean; entries: WordDictEntry[] }>(`/api/words/dictionary?text=${encodeURIComponent(text)}`).then((d) => {
        if (d.entries.length !== 1) return
        const e = d.entries[0]
        if (!add.values.pinyin || add.values.pinyin === autoFilled.current.pinyin) add.set('pinyin', e.marked)
        if (!add.values.meaning || add.values.meaning === autoFilled.current.meaning) add.set('meaning', e.short_gloss)
        autoFilled.current = { pinyin: e.marked, meaning: e.short_gloss }
      }).catch(() => {})
    }, 250)
    return () => window.clearTimeout(t)
  }, [add.values.text]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!rows) return <div className="page"><CardsNav current="/words" /><p className={err ? 'error' : 'muted'}>{err || 'Loading…'}</p></div>
  const needle = q.trim().toLowerCase()
  const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const shown = rows.filter((w) =>
    (!needle || w.text.includes(q.trim()) || fold(w.pinyin).includes(fold(needle)) || w.meaning.toLowerCase().includes(needle))
    && (!level || String(w.level) === level)
    && (!status || w.status === status)
    && (!missingOnly || (missingOnly === 'yes') === w.chars.some((c) => c.missing)))
  const active = [q, level, status, missingOnly].filter((v) => v.trim()).length
  const groups: Group<Word>[] = groupBy === 'level'
    ? sortLevelGroups(byLevel(shown, (w) => w.level), sort)
    : [{ key: 'all', title: '', rows: sortByLevel(shown, (w) => w.level, sort) }]

  return (
    <div className="page">
      <CardsNav current="/words" />
      <TabIntro actions={<a className="btn primary" href="#/words/new">New {L.lc('word')}</a>}>
        {L.t('words')} of two or more characters, with one {L.kind('word_read')} card each. A {L.lc('word')} stays locked
        until every character in it is in your characters and has been introduced.
      </TabIntro>
      {err && <p className="error">{err}</p>}
      <form className="add-row" onSubmit={(e) => { e.preventDefault(); create() }} aria-label={`Add a ${L.lc('word')}`}>
        <AddField name="text" error={add.errors.text}>
          <input ref={add.first} {...add.input('text', L.t('word'))} className="glyph" lang="zh-CN" placeholder={`${L.t('word')} (人口)`}
                 onChange={(e) => add.set('text', e.target.value)} />
        </AddField>
        <AddField name="pinyin" error={add.errors.pinyin}>
          <input {...add.input('pinyin', 'Pinyin')} placeholder="Pinyin (ren2kou3)" onChange={(e) => pinyinChange(e, (v) => add.set('pinyin', v))} />
        </AddField>
        <AddField name="meaning" error={add.errors.meaning}>
          <input {...add.input('meaning', 'Meaning')} placeholder="Meaning" onChange={(e) => add.set('meaning', e.target.value)} />
        </AddField>
        <AddField name="level" error={add.errors.level} className="narrow">
          <input {...add.input('level', 'Level')} inputMode="numeric" placeholder="Level" onChange={(e) => add.set('level', e.target.value.replace(/\D/g, ''))} />
        </AddField>
        <button className="btn primary" disabled={add.busy || [...add.values.text.trim()].length < 2 || !add.values.pinyin.trim() || !add.values.meaning.trim() || !add.values.level}>
          Add {L.lc('word')}
        </button>
        {add.errors.form && <p className="error add-form-error" role="alert">{add.errors.form}</p>}
      </form>
      <div className="filters" role="search" aria-label={`Filter ${L.lc('words')}`}>
        <input type="search" className="filter-search" aria-label={`Search ${L.lc('words')}`} placeholder={`Search ${L.lc('word')}, pinyin or meaning…`}
               value={q} onChange={(e) => setQ(e.target.value)} />
        <label>Level<input inputMode="numeric" value={level} onChange={(e) => setLevel(e.target.value.replace(/\D/g, ''))} placeholder="Any" /></label>
        <label>Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any</option>
            {STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label>Missing characters
          <select value={missingOnly} onChange={(e) => setMissingOnly(e.target.value)}>
            <option value="">Any</option>
            <option value="yes">Has missing characters</option>
            <option value="no">All characters known</option>
          </select>
        </label>
        <div className="filter-summary">
          <span className="muted">{shown.length === rows.length ? plural(rows.length, L.lc('word'), L.lc('words')) : `${shown.length} of ${plural(rows.length, L.lc('word'), L.lc('words'))}`}</span>
          {active > 0 && <button type="button" className="btn small ghost" onClick={() => { setQ(''); setLevel(''); setStatus(''); setMissingOnly('') }}>
            Clear {active > 1 ? `${active} filters` : 'filter'}</button>}
        </div>
      </div>
      <div className="list-tools">
        <GroupBySelect value={groupBy} onChange={setGroupBy} options={[['level', 'Level'], ['none', 'None']]} />
        <LevelSortSelect value={sort} onChange={setSort} />
        {groupBy !== 'none' && <FoldAll groups={groups} folded={folded} />}
      </div>
      {rows.length === 0 && <EmptyState title={`No ${L.lc('words')} yet`}><a href="#/words/new">Add the first one</a>, or import a words.csv.</EmptyState>}
      {rows.length > 0 && shown.length === 0 && <p className="muted">No {L.lc('words')} match these filters.</p>}
      {shown.length > 0 && (
        <div className="table-scroll">
          <table className="data-table words-table">
            <colgroup>
              <col className="w-word" /><col className="w-pinyin" /><col /><col className="w-level" /><col className="w-chars" />
              <col className="w-status" /><col className="w-due" /><col className="w-actions" />
            </colgroup>
            <thead>
              <tr>
                <th>{L.t('word')}</th><th>Pinyin</th><th>Meaning</th><LevelHeader dir={sort} onToggle={toggleSort} /><th>Characters</th><th>Status</th><th>Due</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            {groups.map((grp) => (
              <tbody key={`${groupBy}-${grp.key}`} className="group">
                {groupBy !== 'none' && <GroupHeaderRow title={grp.title} n={grp.rows.length} cols={8} open={folded.isOpen(grp.key)} onToggle={() => folded.toggle(grp.key)} />}
                {folded.isOpen(grp.key) && grp.rows.map((w) => (
                  <tr key={w.id} ref={hl.ref(w.id)} className={[w.card?.suspended ? 'is-suspended' : '', hl.cls(w.id)].filter(Boolean).join(' ') || undefined}>
                    <td className="hanzi-cell word-cell" lang="zh-CN"><a href={`#/words/${w.id}`}>{w.text}</a></td>
                    <td>{w.pinyin}</td>
                    <td>{w.meaning}</td>
                    <td className="num">{w.level}</td>
                    <td><CharChips chars={w.chars} compact /></td>
                    <td>
                      <WordStatusPill w={w} />
                      {w.locked && <div className="tiny muted lock-reason">{w.reason}</div>}
                    </td>
                    <td className="muted">{w.card?.due_at && !w.locked ? formatDate(w.card.due_at) : '—'}</td>
                    <td>
                      <div className="row-actions">
                        <SuspendButton entity="words" id={w.id} suspended={!!w.card?.suspended} onDone={load} small />
                        <MoreMenu label={`More actions for ${w.text}`}>
                          <DeleteMenuItem onClick={() => setDeleting(w)} />
                        </MoreMenu>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {deleting && (
        <DeleteDialog what={`${L.lc('word')} ${deleting.text}`} keyText={deleting.text} suspended={!!deleting.card?.suspended}
                      onClose={() => setDeleting(null)}
                      onSuspend={async () => { await api.post(`/api/content/words/${deleting.id}/suspend`, { suspended: true }); load() }}
                      onDelete={async () => { await api.del(`/api/content/words/${deleting.id}`); load() }} />
      )}
    </div>
  )
}

// ------------------------------------------------------------------------ editor
interface WordForm { text: string; pinyin: string; meaning: string; level: string; order: string; notes: string }
const EMPTY: WordForm = { text: '', pinyin: '', meaning: '', level: '', order: '', notes: '' }
const HANZI = /^[㐀-䶿一-鿿豈-﫿\u{20000}-\u{3134f}]+$/u
/** Pinyin with at least one tone mark, or with tone numbers (stored as marks). */
const hasTones = (p: string) => /[̀́̌̀̄]/.test(p.normalize('NFD')) || /[a-zü:]+[1-5]/i.test(p)

/** What still has to be filled in before Save is enabled. */
export function wordMissing(f: WordForm): string[] {
  const text = f.text.replace(/\s+/g, '')
  const out: string[] = []
  if (!text) out.push('word')
  else if (!HANZI.test(text)) out.push('word (hanzi only)')
  else if ([...text].length < 2) out.push('word (at least 2 hanzi)')
  if (!f.pinyin.trim()) out.push('pinyin')
  else if (!hasTones(f.pinyin)) out.push('pinyin (with tone marks)')
  if (!f.meaning.trim()) out.push('meaning')
  if (!f.level.trim()) out.push('level')
  return out
}

export function WordEditor({ id }: { id: number | null }) {
  const L = useLabels()
  const [w, setW] = useState<Word | null>(null)
  const [form, setForm] = useState<WordForm>(EMPTY)
  const [preview, setPreview] = useState<WordPreview | null>(null)
  const [dict, setDict] = useState<{ available: boolean; entries: WordDictEntry[] } | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  /** Fields filled in from the dictionary and not changed by hand since (marked like in the character editor). */
  const [auto, setAuto] = useState<string[]>([])
  const autoRef = useRef<string[]>([])
  autoRef.current = auto
  const formRef = useRef(form)
  formRef.current = form
  const loadedText = useRef('')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const textInput = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    setAuto([])
    if (id === null) { setW(null); setForm(EMPTY); setPicked(null); loadedText.current = ''; return }
    api.get<Word>(`/api/content/words/${id}`).then((x) => {
      setW(x)
      loadedText.current = x.text
      setForm({ text: x.text, pinyin: x.pinyin, meaning: x.meaning, level: String(x.level), order: x.lesson_order != null ? String(x.lesson_order) : '', notes: x.notes ?? '' })
    }).catch((e) => setErr(e.message))
  }, [id])
  useEffect(load, [load])

  const text = form.text.replace(/\s+/g, '')
  // chips, lock status and dictionary entries follow the typed word
  useEffect(() => {
    if ([...text].length < 2 || !HANZI.test(text)) { setPreview(null); setDict(null); return }
    const t = window.setTimeout(() => {
      api.get<WordPreview>(`/api/words/preview?text=${encodeURIComponent(text)}`).then(setPreview).catch(() => {})
      api.get<{ available: boolean; entries: WordDictEntry[] }>(`/api/words/dictionary?text=${encodeURIComponent(text)}`).then((d) => {
        setDict(d)
        setPicked(null)
        if (text === loadedText.current) return  // an existing word keeps what was saved
        if (d.entries.length === 1) apply(0, d.entries[0], false)
        else clearAuto()  // suggestions for the previous word no longer fit
      }).catch(() => {})
    }, 150)
    return () => window.clearTimeout(t)
  }, [text])

  const missing = wordMissing(form)
  const set = (k: keyof WordForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setAuto((a) => a.filter((x) => x !== k))
    setForm((f) => ({ ...f, [k]: e.target.value }))
  }
  /** A dictionary entry as a suggestion: fills what is empty or was suggested before; a click also replaces the pinyin. */
  function apply(i: number, e: WordDictEntry, clicked: boolean) {
    setPicked(i)
    const a = autoRef.current
    const f = formRef.current
    const pinyin = clicked || !f.pinyin.trim() || a.includes('pinyin')
    const meaning = (!f.meaning.trim() || a.includes('meaning')) && !!e.short_gloss
    setAuto([...new Set([...a, ...(pinyin ? ['pinyin'] : []), ...(meaning ? ['meaning'] : [])])])
    setForm((g) => ({ ...g, ...(pinyin ? { pinyin: e.marked } : {}), ...(meaning ? { meaning: e.short_gloss } : {}) }))
  }
  function clearAuto() {
    const a = autoRef.current
    if (!a.length) return
    setForm((f) => ({ ...f, ...(a.includes('pinyin') ? { pinyin: '' } : {}), ...(a.includes('meaning') ? { meaning: '' } : {}) }))
    setAuto([])
  }
  const fc = (k: string) => (auto.includes(k) ? 'auto' : undefined)

  const save = async (then: 'next' | 'close') => {
    if (missing.length || saving) return
    setSaving(true); setErr('')
    const body = { text, pinyin: form.pinyin, meaning: form.meaning, level: Number(form.level), lesson_order: form.order ? Number(form.order) : null, notes: form.notes || null }
    try {
      const saved = id === null ? await api.post<Word>('/api/content/words', body) : await api.put<Word>(`/api/content/words/${id}`, body)
      showToast({
        text: id === null ? `${saved.text} added to level ${saved.level}` : `${saved.text} updated (level ${saved.level})`,
        detail: saved.locked ? `Locked for now. ${saved.reason}. ${saved.hint}` : id === null ? 'Its card is ready for review.' : 'The changes show from its next review.',
        link: { label: 'Open', href: `#/words/${saved.id}` },
      })
      if (then === 'close') navigate('/words')
      else if (id === null) { setForm({ ...EMPTY, level: form.level }); setPicked(null); setAuto([]); setDict(null); textInput.current?.focus() }
      else navigate('/words/new')
    } catch (e) {
      setErr(e instanceof ApiError && e.problems?.length ? e.problems.join('; ') : (e as Error).message)
    } finally { setSaving(false) }
  }
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key === 'Enter') { e.preventDefault(); saveRef.current('next') }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveRef.current('close') }
      else if (e.key === 'Escape' && !deleting) navigate('/words')
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [deleting])

  const duplicate = preview?.existing_id != null && preview.existing_id !== id
  const chips = preview?.chars ?? w?.chars ?? []
  const lock = useMemo(() => (preview ?? w), [preview, w])

  return (
    <div className="page narrow">
      <BackLink href="#/words">{L.t('words')}</BackLink>
      <h1>{id === null ? `New ${L.lc('word')}` : <>Edit <span className="hanzi-title" lang="zh-CN">{w?.text}</span></>}</h1>
      {err && <p className="error">{err}</p>}
      <form className="form-section" onSubmit={(e) => { e.preventDefault(); save('close') }}>
        <div className="field-row word-row">
          <label>{L.t('word')}
            <input ref={textInput} className="hanzi-input word-input" lang="zh-CN" value={form.text} onChange={set('text')} autoFocus={id === null} />
          </label>
          <label>Level
            <input inputMode="numeric" className="narrow-input" value={form.level} onChange={(e) => setForm((f) => ({ ...f, level: e.target.value.replace(/\D/g, '') }))} />
          </label>
          <label>Order in level
            <input inputMode="numeric" className="narrow-input" value={form.order} onChange={(e) => setForm((f) => ({ ...f, order: e.target.value.replace(/\D/g, '') }))} />
          </label>
        </div>
        {duplicate && <p className="error">This {L.lc('word')} already exists: <a href={`#/words/${preview!.existing_id}`}>open it</a>.</p>}

        {chips.length > 0 && (
          <div className="word-preview">
            <div className="muted tiny">Characters</div>
            <CharChips chars={chips} />
            {lock && (lock.locked
              ? <p className="lock-line"><span className="warn-text">Locked. {lock.reason}.</span> <span className="muted">{lock.hint}</span></p>
              : <p className="lock-line ok-text">Unlocked: it comes into your reviews as a new card.</p>)}
          </div>
        )}

        {dict && [...text].length >= 2 && (
          <div className="dict-box" aria-label="Dictionary suggestions">
            {!dict.available && <p className="muted tiny">The dictionary has no {L.lc('words')} yet (reinstall CC-CEDICT in Settings → Resources). Type pinyin and meaning yourself.</p>}
            {dict.available && dict.entries.length === 0 && <p className="muted tiny">No dictionary entry for {text}: type pinyin and meaning yourself.</p>}
            {dict.entries.length > 0 && (
              <>
                <div className="muted tiny">
                  {dict.entries.length === 1
                    ? 'Dictionary (CC-CEDICT):'
                    : `${text} has ${dict.entries.length} dictionary entries (CC-CEDICT). Choose one to fill in the pinyin and meaning:`}
                </div>
                <ul className="dict-entries">
                  {dict.entries.map((e, i) => (
                    <li key={i}>
                      <button type="button" className={`btn small${picked === i ? ' primary' : ''}`} onClick={() => apply(i, e, true)} aria-pressed={picked === i}>
                        {e.marked}
                      </button>
                      {dict.entries.length > 1 && <span className="tiny muted">{picked === i ? 'Chosen' : ''}</span>}
                      <span className="muted">{e.gloss.split('/').join('; ')}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        {auto.length > 0 && (
          <p className="auto-hint" role="status">
            Filled in automatically: {auto.join(', ')}. Check them and correct anything that is wrong.
          </p>
        )}
        <div className="field-row word-meaning-row">
          <label className={fc('pinyin')}>Pinyin<input value={form.pinyin} placeholder="Tone marks or numbers (ren2kou3 → rénkǒu)"
                 onChange={(e) => { setAuto((a) => a.filter((x) => x !== 'pinyin')); pinyinChange(e, (pinyin) => setForm((f) => ({ ...f, pinyin }))) }} /></label>
          <label className={fc('meaning')}>Meaning<input value={form.meaning} onChange={set('meaning')} /></label>
        </div>
        <label>Notes<textarea rows={3} value={form.notes} onChange={set('notes')} /></label>

        {missing.length > 0 && <p className="muted tiny">To save, fill in: {missing.join(', ')}.</p>}
        <div className="row-end">
          {w && <SuspendButton entity="words" id={w.id} suspended={!!w.card?.suspended} onDone={load} />}
          {w && <MoreMenu label={`More actions for ${w.text}`}><DeleteMenuItem onClick={() => setDeleting(true)} /></MoreMenu>}
          <button type="button" className="btn" disabled={missing.length > 0 || saving || duplicate} onClick={() => save('next')} title="Ctrl+Enter">
            Save and add next
          </button>
          <button className="btn primary" disabled={missing.length > 0 || saving || duplicate} title="Ctrl+S">Save and close</button>
        </div>
      </form>
      {deleting && w && (
        <DeleteDialog what={`${L.lc('word')} ${w.text}`} keyText={w.text} suspended={!!w.card?.suspended} onClose={() => setDeleting(false)}
                      onSuspend={async () => { await api.post(`/api/content/words/${w.id}/suspend`, { suspended: true }); load() }}
                      onDelete={async () => { await api.del(`/api/content/words/${w.id}`); navigate('/words') }} />
      )}
    </div>
  )
}
