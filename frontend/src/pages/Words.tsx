/* Words: multi-character items reviewed with one "word review" card each. A word stays locked until
   every character in it exists and has been introduced (or the rule chosen in Settings). */
import Field from '../components/Field'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, peek, type Word, type WordChip, type WordDictEntry, type WordPreview, type WordStatus } from '../api'
import EmptyState from '../components/EmptyState'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import { useLeaveForm } from '../components/LeaveForm'
import { replaceWith } from '../entry'
import { KEY_SUBMIT, KEY_SUBMIT_ANOTHER } from '../keys'
import { DeleteDialog, DeleteMenuItem, MoreMenu, SuspendButton, suspendItem } from '../components/ItemActions'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import CreateDialog from '../components/CreateDialog'
import { NewButton } from '../components/ListTools'
import { compare, matches, useFoldState, useListView } from '../listState'
import { showToast } from '../components/Toast'
import { filledNote, formatDue } from '../format'
import { pinyinChange } from '../pinyinInput'
import { useLabels } from '../settings'
import { PeekPanel, prefetchPeek, useListPeek } from '../components/Peek'
import { Presence } from '../components/Presence'
import { ReadingList, ReadingRow } from '../components/ReadingRows'

const STATUS: [WordStatus, string][] = [
  ['locked', 'Locked'], ['new', 'New'], ['learning', 'Learning'], ['review', 'In review'], ['mastered', 'Mastered'], ['suspended', 'Suspended'],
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
const STATUS_ORDER: WordStatus[] = ['learning', 'review', 'mastered', 'new', 'locked', 'suspended']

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
  const { peeked, setPeeked, peekId, follow, openRow, closePeek } = useListPeek('word')
  const onActive = useCallback((w: Word | null) => { if (w) follow(w.id) }, [follow])
  const [creating, setCreating] = useState(false)
  const created = (x: Word, closing: boolean) => {
    load()
    if (closing) { setView({ q: '', filters: {} }); setFocusKey(`r:${x.id}`) }
  }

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
      level: (w) => w.level * 10000000 + w.id /* within a level: the order they were added in */, pinyin: (w) => w.pinyin, meaning: (w) => w.meaning,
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
        line={<>{L.t('words')} of two or more characters, one {L.kind('word_read')} card each; locked until every character in it has been introduced.</>} />
      {err && <p className="error">{err}</p>}
      {rows && (
        <ListToolbar view={view} setView={setView} fields={fields}
          groups={[{ id: 'none', label: 'None' }, { id: 'level', label: 'Level' }, { id: 'status', label: 'Status' }]}
          sorts={[{ id: 'level', label: 'Level' }, { id: 'pinyin', label: 'Pinyin' }, { id: 'meaning', label: 'Meaning' }, { id: 'due', label: 'Due' }, { id: 'status', label: 'Status' }]}
          shown={shown.length} total={rows.length} noun={L.lc('word')} nouns={L.lc('words')} placeholder={`Search ${L.lc('word')}, pinyin or meaning…`}
          onFold={(all) => fold.setAll(all ? groups.map((x) => x.key) : [])} allFolded={groups.every((x) => !fold.isOpen(x.key))}
          actions={<>
            <NewButton label={`New ${L.lc('word')}`} onNew={() => setCreating(true)} />
            <MoreMenu label={`More actions for ${L.lc('words')}`}>
              <a role="menuitem" className="menu-item" href="#/words/new">New {L.lc('word')} with details…</a>
            </MoreMenu>
          </>} />
      )}
      {!rows && !err && <ListSkeleton />}
      {rows && rows.length === 0 && <EmptyState title={`No ${L.lc('words')} yet`}>Add one with New {L.lc('word')}, or import a words.csv.</EmptyState>}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun={L.lc('words')} onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList label={L.t('words')} groups={groups} grouped={view.group !== 'none'} fold={fold}
          columns={[
            { key: 'word', width: '5.5rem', label: L.t('word') }, { key: 'meaning', width: 'minmax(8rem, 1.3fr)', label: 'Meaning' },
            { key: 'pinyin', width: 'minmax(6rem, 1fr)', label: 'Pinyin' }, { key: 'missing', width: '6rem', hideBelow: 760 },
            { key: 'due', width: 'var(--col-due)', label: 'Due' }, { key: 'status', width: 'var(--col-status)', label: 'Status' },
          ]} statusLabels={STATUS_ORDER.map((st) => statusLabel(st))} focusKey={focusKey} onFocusDone={() => setFocusKey(null)}
          onHover={(w) => prefetchPeek({ kind: 'word', id: w.id })}
          rowKey={(w) => w.id} onOpen={(w) => openRow(w.id)} onActive={onActive} selected={peekId} rowClass={(w) => (w.card?.suspended ? 'is-suspended' : undefined)}
          renderRow={(w, show) => {
            const missing = w.chars.filter((c) => c.missing).length
            return (
              <>
                <span className="cell-hanzi" lang="zh-CN">{w.text}</span>
                <span className="cell-main">{w.meaning}</span>
                {show('pinyin') && <span className="cell-pinyin">{w.pinyin}</span>}
                {show('missing') && <span className="cell-num warn-text">{missing > 0 ? `${missing} missing` : ''}</span>}
                {show('due') && <span className="cell-due">{formatDue(w.card?.due_at && !w.locked ? w.card.due_at : null)}</span>}
                {show('status') && <span className="cell-status"><WordStatusPill w={w} /></span>}
              </>
            )
          }} />
      )}
      <Presence>{creating && (
        <CreateDialog<Word> entity="words" noun={L.lc('word')} nameOf={(x) => x.text} validate={wordErrors}
          empty={{ text: '', pinyin: '', meaning: '', level: '', notes: '' }}
          fields={[
            { key: 'text', label: L.t('word'), required: true, className: 'word-input', lang: 'zh-CN', after: (form) => <WordSuggestions {...form} /> },
            { key: 'pinyin', label: 'Pinyin', required: true, kind: 'pinyin', placeholder: 'Tone marks or numbers (ren2kou3 → rénkǒu)' },
            { key: 'meaning', label: 'Meaning', required: true },
            { key: 'level', label: 'Level', required: true, kind: 'level' },
            { key: 'notes', label: 'Notes', kind: 'notes' },
          ]}
          onCreated={created} onUndone={load} onClose={() => setCreating(false)} />
      )}</Presence>
      <Presence>{peeked && <PeekPanel item={peeked} onOpen={setPeeked} onClose={closePeek} listKind="word" />}</Presence>
    </div>
  )
}

// ------------------------------------------------------------------------ editor
interface WordForm { text: string; pinyin: string; meaning: string; level: string; notes: string }
const EMPTY: WordForm = { text: '', pinyin: '', meaning: '', level: '', notes: '' }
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

/** What is wrong with each field of a new word (an empty one is reported by the dialog itself). */
export function wordErrors(v: Record<string, string>): Record<string, string> {
  const text = v.text.replace(/\s+/g, '')
  const out: Record<string, string> = {}
  if (text && !HANZI.test(text)) out.text = 'Hanzi only'
  else if (text && [...text].length < 2) out.text = 'At least 2 hanzi'
  if (v.pinyin.trim() && !hasTones(v.pinyin)) out.pinyin = 'Add the tone marks (or tone numbers)'
  return out
}

type Dict = { available: boolean; entries: WordDictEntry[] }

/** The CC-CEDICT entries of the typed word: one, or several to choose from. */
function DictBox({ text, dict, picked, onPick }: { text: string; dict: Dict; picked: number | null; onPick: (i: number, e: WordDictEntry) => void }) {
  const L = useLabels()
  return (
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
          {/* the rows of the character form's Audio card (ReadingRows.tsx), without the play column; one entry is
              filled in by itself, so it has no Use */}
          <ReadingList play={false} label="Dictionary entries">
            {dict.entries.map((e, i) => (
              <ReadingRow key={i} pinyin={e.marked} gloss={e.readable ?? e.gloss.split('/').join('; ')}
                          chosen={dict.entries.length > 1 && picked === i} onUse={dict.entries.length > 1 ? () => onPick(i, e) : undefined} />
            ))}
          </ReadingList>
        </>
      )}
    </div>
  )
}

/** New word: the dictionary's entries under the typed word. A single one fills the pinyin and meaning, where
 *  they are empty or still hold an earlier suggestion; a click on an entry always sets its pinyin. */
function WordSuggestions({ values, patch }: { values: Record<string, string>; patch: (p: Record<string, string>) => void }) {
  const text = values.text.replace(/\s+/g, '')
  const [dict, setDict] = useState<Dict | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const [filled, setFilled] = useState<Record<string, string>>({}) // what was filled in here, by field
  const latest = useRef({ values, filled })
  latest.current = { values, filled }
  const apply = (i: number | null, e: WordDictEntry | null, clicked: boolean) => {
    const { values: v, filled: was } = latest.current
    const free = (k: string) => !v[k].trim() || v[k] === was[k]
    const next: Record<string, string> = {}
    if (e ? clicked || free('pinyin') : !!was.pinyin && free('pinyin')) next.pinyin = e?.marked ?? ''
    if (e ? free('meaning') && !!e.short_gloss : !!was.meaning && free('meaning')) next.meaning = e?.short_gloss ?? ''
    setPicked(i)
    setFilled(e ? { ...was, ...next } : {})
    if (Object.keys(next).length) patch(next)
  }
  useEffect(() => {
    setPicked(null)
    if ([...text].length < 2 || !HANZI.test(text)) { setDict(null); return }
    let gone = false
    const t = window.setTimeout(() => {
      api.get<Dict>(`/api/words/dictionary?text=${encodeURIComponent(text)}`).then((d) => {
        if (gone) return
        setDict(d)
        if (d.entries.length === 1) apply(0, d.entries[0], false)
        else apply(null, null, false) // suggestions for the previous word no longer fit
      }).catch(() => {})
    }, 150)
    return () => { gone = true; window.clearTimeout(t) }
  }, [text]) // eslint-disable-line react-hooks/exhaustive-deps
  const auto = ['pinyin', 'meaning'].filter((k) => filled[k] && values[k] === filled[k])
  return (
    <>
      {dict && text && <DictBox text={text} dict={dict} picked={picked} onPick={(i, e) => apply(i, e, true)} />}
      {auto.length > 0 && <p className="auto-hint" role="status">{filledNote(auto)}</p>}
    </>
  )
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
  /** what the form held before anything was changed, to know whether leaving loses something */
  const start = useRef<WordForm>(EMPTY)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const textInput = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    setAuto([])
    if (id === null) { setW(null); setForm(EMPTY); start.current = EMPTY; setPicked(null); loadedText.current = ''; return }
    api.get<Word>(`/api/content/words/${id}`).then((x) => {
      setW(x)
      loadedText.current = x.text
      start.current = { text: x.text, pinyin: x.pinyin, meaning: x.meaning, level: String(x.level), notes: x.notes ?? '' }
      setForm(start.current)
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

  const duplicate = preview?.existing_id != null && preview.existing_id !== id
  const { leave, back, dialog } = useLeaveForm({
    list: '/library/words', busy: saving, save: (another) => save(another ? 'next' : 'close'),
    dirty: (Object.keys(form) as (keyof WordForm)[]).some((k) => form[k] !== start.current[k]),
    unsaved: id === null ? `${text || `The new ${L.lc('word')}`} has not been added yet.` : `What you changed in ${w?.text ?? `this ${L.lc('word')}`} is not saved.`,
  })
  async function save(then: 'next' | 'close') {
    if (missing.length || saving || duplicate) return
    setSaving(true); setErr('')
    const body = { text, pinyin: form.pinyin, meaning: form.meaning, level: Number(form.level), notes: form.notes || null } // never lesson_order: a stored one stays as it is
    try {
      const saved = id === null ? await api.post<Word>('/api/content/words', body) : await api.put<Word>(`/api/content/words/${id}`, body)
      showToast({
        text: id === null ? `${saved.text} added to Level ${saved.level}` : `${saved.text} updated in Level ${saved.level}`,
        detail: saved.locked ? `Locked for now: ${saved.reason}. ${saved.hint}` : id === null ? '1 card ready for review' : 'Changes show from its next review',
        link: { label: 'Open', href: `#/words/${saved.id}` },
      })
      if (then === 'close') leave()
      else if (id === null) {
        start.current = { ...EMPTY, level: form.level }
        setForm(start.current); setPicked(null); setAuto([]); setDict(null); textInput.current?.focus()
      } else replaceWith('/words/new')
    } catch (e) {
      setErr(e instanceof ApiError && e.problems?.length ? e.problems.join('; ') : (e as Error).message)
    } finally { setSaving(false) }
  }
  const chips = preview?.chars ?? w?.chars ?? []
  const lock = useMemo(() => (preview ?? w), [preview, w])

  return (
    <div className="page narrow">
      <header className="edit-head">
        {back}
        <h1>{id === null ? `New ${L.lc('word')}` : <>Edit <span className="hanzi-title" lang="zh-CN">{w?.text}</span></>}</h1>
      </header>
      {err && <p className="error">{err}</p>}
      <form className="form-section" onSubmit={(e) => { e.preventDefault(); save('close') }}>
        <div className="field-row word-row">
          <Field label={L.t('word')}>
            <input ref={textInput} className="hanzi-input word-input" lang="zh-CN" value={form.text} onChange={set('text')} autoFocus={id === null} />
          </Field>
          <Field label="Level">
            <input inputMode="numeric" className="level-input" value={form.level} onChange={(e) => setForm((f) => ({ ...f, level: e.target.value.replace(/\D/g, '') }))} />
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

        {dict && [...text].length >= 2 && <DictBox text={text} dict={dict} picked={picked} onPick={(i, e) => apply(i, e, true)} />}

        {auto.length > 0 && (
          <p className="auto-hint" role="status">
            {filledNote(auto)}
          </p>
        )}
        <div className="field-row word-meaning-row">
          <Field label="Pinyin" className={fc('pinyin')}><input value={form.pinyin} placeholder="Tone marks or numbers (ren2kou3 → rénkǒu)"
                 onChange={(e) => { setAuto((a) => a.filter((x) => x !== 'pinyin')); pinyinChange(e, (pinyin) => setForm((f) => ({ ...f, pinyin }))) }} /></Field>
          <Field label="Meaning" className={fc('meaning')}><input value={form.meaning} onChange={set('meaning')} /></Field>
        </div>
        <Field label="Notes" optional><textarea rows={3} value={form.notes} onChange={set('notes')} /></Field>

        {missing.length > 0 && <p className="muted tiny">To save, fill in: {missing.join(', ')}.</p>}
        <div className="row-end form-save">
          {w && <SuspendButton entity="words" id={w.id} name={w.text} suspended={!!w.card?.suspended} onDone={load} />}
          {w && <MoreMenu label={`More actions for ${w.text}`}><DeleteMenuItem onClick={() => setDeleting(true)} /></MoreMenu>}
          <button type="button" className="btn" disabled={missing.length > 0 || saving || duplicate} onClick={() => save('next')} aria-keyshortcuts="Control+Shift+Enter">
            Save and add next<kbd aria-hidden="true">{KEY_SUBMIT_ANOTHER}</kbd>
          </button>
          <button className="btn primary" disabled={missing.length > 0 || saving || duplicate} aria-keyshortcuts="Control+Enter">Save<kbd aria-hidden="true">{KEY_SUBMIT}</kbd></button>
        </div>
      </form>
      {dialog}
      <Presence>{deleting && w && (
        <DeleteDialog what={`${L.lc('word')} ${w.text}`} keyText={w.text} suspended={!!w.card?.suspended} onClose={() => setDeleting(false)}
                      onSuspend={() => suspendItem('words', w.id, true, w.text, load)}
                      onDelete={async () => { await api.del(`/api/content/words/${w.id}`); navigate('/library/words') }} />
      )}</Presence>
    </div>
  )
}
