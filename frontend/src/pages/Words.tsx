/* Words: multi-character items reviewed with one "word review" card each. A word stays locked until
   every character in it exists and has been introduced (or the rule chosen in Settings). */
import Field from '../components/Field'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, peek, type Word, type WordChip, type WordDictEntry, type WordPreview, type WordStatus } from '../api'
import { refreshCounts } from '../App'
import EmptyState from '../components/EmptyState'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import Icon, { BackLink } from '../components/Icon'
import { DeleteDialog, DeleteMenuItem, MoreMenu, SuspendButton } from '../components/ItemActions'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import { AddField, useAddRow } from '../components/ListTools'
import { compare, matches, useFoldState, useListView } from '../listState'
import { showToast } from '../components/Toast'
import { formatDate } from '../format'
import { pinyinChange } from '../pinyinInput'
import { useLabels } from '../settings'
import { focusRow, PeekPanel, type PeekItem } from '../components/Peek'
import { Presence } from '../components/Presence'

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
  return <StatusChip status={w.status} label={statusLabel(w.status)} title={w.locked ? `${w.reason}. ${w.hint}` : undefined} />
}

// ------------------------------------------------------------------------ list
const FILTER_KEYS = ['level', 'status', 'missing']
const DEFAULTS = { group: 'level', sort: 'level' }
const STATUS_ORDER: WordStatus[] = ['learning', 'review', 'new', 'locked', 'suspended']

export default function WordsPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const [rows, setRows] = useState<Word[] | null>(() => peek('/api/content/words'))
  const [err, setErr] = useState('')
  const [view, setView] = useListView('/library/words', params, FILTER_KEYS, DEFAULTS)
  const fold = useFoldState(`words-${view.group}`)
  const [focusKey, setFocusKey] = useState<string | null>(() => (params.get('highlight') ? `r:${params.get('highlight')}` : null))
  const load = useCallback(() => { api.get<Word[]>('/api/content/words').then(setRows).catch((e) => setErr(e.message)) }, [])
  useEffect(load, [load])
  // the peek panel: opened by a click or Enter, it follows J/K
  const [peeked, setPeeked] = useState<PeekItem | null>(null)
  const lastRow = useRef<number | null>(null)
  const onActive = useCallback((w: Word | null) => { if (w) setPeeked((p) => (p == null ? p : (lastRow.current = w.id, { kind: 'word', id: w.id }))) }, [])
  const closePeek = useCallback(() => {
    const id = lastRow.current
    setPeeked(null)
    if (id != null) window.requestAnimationFrame(() => focusRow(`r:${id}`))
  }, [])
  const peekId = peeked?.kind === 'word' ? peeked.id : null
  const add = useAddRow({ text: '', pinyin: '', meaning: '', level: '' }, {
    toast: (w: Word) => `${L.t('word')} ${w.text} ${w.meaning} added`,
    link: (w: Word) => ({ label: 'Open', href: `#/words/${w.id}` }),
    undo: (w: Word) => api.del(`/api/content/words/${w.id}`),
    onAdded: (w: Word) => { setView({ q: '', filters: {} }); setFocusKey(`r:${w.id}`); load(); refreshCounts() },
    onUndone: () => { load(); refreshCounts() },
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

  const fields: FilterField[] = useMemo(() => [
    levelField(rows ?? [], (w) => w.level),
    { key: 'status', label: 'Status', values: STATUS.map(([k, l]) => [k, l] as [string, string]) },
    { key: 'missing', label: 'Characters', values: [['yes', 'Has missing characters'], ['no', 'All characters known']] },
  ], [rows])
  const f = view.filters
  const shown = useMemo(() => (rows ?? []).filter((w) =>
    matches(view.q, [w.text, w.pinyin, w.meaning])
    && levelPasses(f.level, w.level)
    && (!f.status || w.status === f.status)
    && (!f.missing || (f.missing === 'yes') === w.chars.some((c) => c.missing))), [rows, view.q, f])
  const sorted = useMemo(() => {
    const key: Record<string, (w: Word) => unknown> = {
      level: (w) => w.level * 100000 + (w.lesson_order ?? 99999), pinyin: (w) => w.pinyin, meaning: (w) => w.meaning,
      due: (w) => (w.card?.due_at && !w.locked ? w.card.due_at : null), status: (w) => STATUS_ORDER.indexOf(w.status),
    }
    const k = key[view.sort] ?? key.level
    return [...shown].sort((a, b) => compare(k(a), k(b), view.dir) || a.id - b.id)
  }, [shown, view.sort, view.dir])
  const groups: ListGroup<Word>[] = useMemo(() => {
    if (view.group === 'level') return groupRows(sorted, (w) => String(w.level), (k) => `Level ${k}`, levelOrder(view.sort === 'level' ? view.dir : 'asc'))
    if (view.group === 'status') return groupRows(sorted, (w) => w.status, (k) => statusLabel(k as WordStatus), (a, b) => STATUS_ORDER.indexOf(a as WordStatus) - STATUS_ORDER.indexOf(b as WordStatus))
    return [{ key: 'all', label: '', count: sorted.length, rows: sorted }]
  }, [sorted, view.group, view.sort, view.dir])

  return (
    <div className="page">
      <LibraryHeader title={L.t('words')}
        line={<>{L.t('words')} of two or more characters, one {L.kind('word_read')} card each; locked until every character in it has been introduced.</>}
        primary={<a className="btn primary" href="#/words/new"><Icon name="plus" />New {L.lc('word')}</a>} />
      {err && <p className="error">{err}</p>}
      {rows && rows.length > 0 && (
        <ListToolbar view={view} setView={setView} fields={fields}
          groups={[{ id: 'none', label: 'None' }, { id: 'level', label: 'Level' }, { id: 'status', label: 'Status' }]}
          sorts={[{ id: 'level', label: 'Level and lesson order' }, { id: 'pinyin', label: 'Pinyin' }, { id: 'meaning', label: 'Meaning' }, { id: 'due', label: 'Due' }, { id: 'status', label: 'Status' }]}
          shown={shown.length} total={rows.length} noun={L.lc('word')} nouns={L.lc('words')} placeholder={`Search ${L.lc('word')}, pinyin or meaning…`}
          onFold={(all) => fold.setAll(all ? groups.map((x) => x.key) : [])} allFolded={groups.every((x) => !fold.isOpen(x.key))} />
      )}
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
        <button className="btn" disabled={add.busy || [...add.values.text.trim()].length < 2 || !add.values.pinyin.trim() || !add.values.meaning.trim() || !add.values.level}>
          Add {L.lc('word')}
        </button>
        {add.errors.form && <p className="error add-form-error" role="alert">{add.errors.form}</p>}
      </form>
      {!rows && !err && <ListSkeleton />}
      {rows && rows.length === 0 && <EmptyState title={`No ${L.lc('words')} yet`}><a href="#/words/new">Add the first one</a>, or import a words.csv.</EmptyState>}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun={L.lc('words')} onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList label={L.t('words')} groups={groups} grouped={view.group !== 'none'} fold={fold}
          columns={[
            { key: 'word', width: '5.5rem', label: L.t('word') }, { key: 'meaning', width: 'minmax(8rem, 1.3fr)', label: 'Meaning' },
            { key: 'pinyin', width: 'minmax(6rem, 1fr)', label: 'Pinyin' }, { key: 'missing', width: '6rem', hideBelow: 760 },
            { key: 'due', width: '9.5rem', label: 'Due' }, { key: 'status', width: 'var(--col-status)', label: 'Status' },
          ]} statusLabels={STATUS_ORDER.map((st) => statusLabel(st))} focusKey={focusKey} onFocusDone={() => setFocusKey(null)}
          rowKey={(w) => w.id} onOpen={(w) => { lastRow.current = w.id; setPeeked({ kind: 'word', id: w.id }) }} onActive={onActive} selected={peekId} rowClass={(w) => (w.card?.suspended ? 'is-suspended' : undefined)}
          renderRow={(w, show) => {
            const missing = w.chars.filter((c) => c.missing).length
            return (
              <>
                <span className="cell-hanzi" lang="zh-CN">{w.text}</span>
                <span className="cell-main">{w.meaning}</span>
                <span className="cell-pinyin">{w.pinyin}</span>
                {show('missing') && <span className="cell-num warn-text">{missing > 0 ? `${missing} missing` : ''}</span>}
                <span className="cell-num">{w.card?.due_at && !w.locked ? formatDate(w.card.due_at) : ''}</span>
                <span className="cell-status"><WordStatusPill w={w} /></span>
              </>
            )
          }} />
      )}
      {peeked && <PeekPanel item={peeked} onOpen={setPeeked} onClose={closePeek} listKind="word" />}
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
        text: id === null ? `${saved.text} added to Level ${saved.level}` : `${saved.text} updated in Level ${saved.level}`,
        detail: saved.locked ? `Locked for now: ${saved.reason}. ${saved.hint}` : id === null ? '1 card ready for review' : 'Changes show from its next review',
        link: { label: 'Open', href: `#/words/${saved.id}` },
      })
      if (then === 'close') navigate('/library/words')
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
      else if (e.key === 'Escape' && !deleting) navigate('/library/words')
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [deleting])

  const duplicate = preview?.existing_id != null && preview.existing_id !== id
  const chips = preview?.chars ?? w?.chars ?? []
  const lock = useMemo(() => (preview ?? w), [preview, w])

  return (
    <div className="page narrow">
      <BackLink href="#/library/words">{L.t('words')}</BackLink>
      <h1>{id === null ? `New ${L.lc('word')}` : <>Edit <span className="hanzi-title" lang="zh-CN">{w?.text}</span></>}</h1>
      {err && <p className="error">{err}</p>}
      <form className="form-section" onSubmit={(e) => { e.preventDefault(); save('close') }}>
        <div className="field-row word-row">
          <Field label={L.t('word')}>
            <input ref={textInput} className="hanzi-input word-input" lang="zh-CN" value={form.text} onChange={set('text')} autoFocus={id === null} />
          </Field>
          <Field label="Level">
            <input inputMode="numeric" className="narrow-input" value={form.level} onChange={(e) => setForm((f) => ({ ...f, level: e.target.value.replace(/\D/g, '') }))} />
          </Field>
          <Field label="Order in level" optional>
            <input inputMode="numeric" className="narrow-input" value={form.order} onChange={(e) => setForm((f) => ({ ...f, order: e.target.value.replace(/\D/g, '') }))} />
          </Field>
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
          <Field label="Pinyin" className={fc('pinyin')}><input value={form.pinyin} placeholder="Tone marks or numbers (ren2kou3 → rénkǒu)"
                 onChange={(e) => { setAuto((a) => a.filter((x) => x !== 'pinyin')); pinyinChange(e, (pinyin) => setForm((f) => ({ ...f, pinyin }))) }} /></Field>
          <Field label="Meaning" className={fc('meaning')}><input value={form.meaning} onChange={set('meaning')} /></Field>
        </div>
        <Field label="Notes" optional><textarea rows={3} value={form.notes} onChange={set('notes')} /></Field>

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
      <Presence>{deleting && w && (
        <DeleteDialog what={`${L.lc('word')} ${w.text}`} keyText={w.text} suspended={!!w.card?.suspended} onClose={() => setDeleting(false)}
                      onSuspend={async () => { await api.post(`/api/content/words/${w.id}/suspend`, { suspended: true }); load() }}
                      onDelete={async () => { await api.del(`/api/content/words/${w.id}`); navigate('/library/words') }} />
      )}</Presence>
    </div>
  )
}
