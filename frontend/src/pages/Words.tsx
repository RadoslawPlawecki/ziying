/* Words: multi-character items reviewed with one "word review" card each. A word stays locked until
   every character in it exists and has been introduced (or the rule chosen in Settings). */
import ErrorPage from '../components/ErrorPage'
import Field from '../components/Field'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, peek, type Word, type WordChip, type WordPreview, type WordStatus } from '../api'
import CardRows from '../components/CardRows'
import EmptyState from '../components/EmptyState'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type ListGroup } from '../components/GroupedList'
import { useLeaveForm, useLeaveQuestion } from '../components/LeaveForm'
import { NOT_FILLED_IN, useWaitingSave } from '../components/useWaitingSave'
import PageFoot from '../components/EditFoot'
import { DeleteDialog, suspendItem } from '../components/ItemActions'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { NoResults, type FilterField } from '../components/ListToolbar'
import NewWordDialog, { DictBox, hasTones, listed } from '../components/NewWordDialog'
import { isHanzi } from '../hanzi'
import { isWord, useWordFill } from '../components/useWordFill'
import { navigate } from '../App'
import ExistingCard from '../components/ExistingCard'
import { existingHref, goToKey, useExisting } from '../components/existing'
import { ReadHere } from '../components/OtherReadings'
import { NewButton } from '../components/ListTools'
import { compare, matches, useFoldState, useListView } from '../listState'
import { toastOf, showToast } from '../components/Toast'
import { PHONE, useMedia } from '../components/media'
import { dueColumn, endColumns, NAME } from '../components/tableColumns'
import { filledNote, formatDue } from '../format'
import { pinyinChange } from '../pinyinInput'
import { useLabels } from '../settings'
import { deleted, failed as notSaved, itemTitle, saved as savedText } from '../toastText'
import { forgetPeeked, PeekPanel, prefetchPeek, useListPeek } from '../components/Peek'
import { Presence } from '../components/Presence'
import { Tipped } from '../components/TipButton'

const STATUS: [WordStatus, string][] = [
  ['locked', 'Locked'],
  ['new', 'New'],
  ['learning', 'Learning'],
  ['review', 'In review'],
  ['mastered', 'Mastered'],
  ['suspended', 'Suspended'],
]
const statusLabel = (s: WordStatus) => STATUS.find(([k]) => k === s)?.[1] ?? s

/** The characters of a word as chips: hanzi + keyword, or greyed with "Create character card". */
export function CharChips({ chars, compact }: { chars: WordChip[]; compact?: boolean }) {
  return (
    <span className={compact ? 'word-chips compact' : 'word-chips'}>
      {chars.map((c, i) =>
        c.missing ? (
          <Tipped
            as="a"
            key={i}
            className="word-chip missing"
            href={`#/characters/new?hanzi=${encodeURIComponent(c.hanzi)}`}
            tip={`${c.hanzi} is not in your characters yet: create its character card`}
            describe
          >
            <span className="hanzi" lang="zh-CN">
              {c.hanzi}
            </span>
            {!compact && <span className="chip-text">Create character card</span>}
          </Tipped>
        ) : (
          <Tipped as="a" key={i} className="word-chip" href={`#/characters/${c.character_id}`} tip={`Open ${c.hanzi} in the editor`} describe>
            <span className="hanzi" lang="zh-CN">
              {c.hanzi}
            </span>
            {c.reading && <span className="chip-reading">{c.reading}</span>}
            <span className="chip-text">{c.reading ? c.reading_meaning : c.keyword}</span>
          </Tipped>
        ),
      )}
    </span>
  )
}

function WordStatusPill({ w }: { w: Word }) {
  return <StatusChip status={w.status} label={statusLabel(w.status)} tip={w.locked ? `${w.reason}. ${w.hint}` : undefined} />
}

// ------------------------------------------------------------------------ list
const FILTER_KEYS = ['level', 'status', 'missing']
const DEFAULTS = { group: 'level', sort: 'level' }
const STATUS_ORDER: WordStatus[] = ['learning', 'review', 'mastered', 'new', 'locked', 'suspended']

/** What the toast says about a saved word's card: ready, or what it waits for. */

export default function WordsPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const [rows, setRows] = useState<Word[] | null>(() => peek('/api/content/words'))
  const [failed, setFailed] = useState<unknown>(null)
  const [view, setView] = useListView('/library/words', params, FILTER_KEYS, DEFAULTS)
  const fold = useFoldState(`words-${view.group}`)
  const [focusKey, setFocusKey] = useState<string | null>(() => (params.get('highlight') ? `r:${params.get('highlight')}` : null))
  const load = useCallback(() => {
    api
      .get<Word[]>('/api/content/words')
      .then((r) => {
        setRows(r)
        setFailed(null)
      })
      .catch(setFailed)
  }, [])
  useEffect(load, [load])
  // the peek panel: opened by a click or Enter, it follows J/K
  const { peeked, setPeeked, peekId, follow, openRow, closePeek } = useListPeek('word')
  const onActive = useCallback(
    (w: Word | null) => {
      if (w) follow(w.id)
    },
    [follow],
  )
  const [creating, setCreating] = useState(() => params.get('new') === '1') // ?new=1: the palette's New
  const created = (x: Word, closing: boolean) => {
    load()
    if (closing) {
      setView({ q: '', filters: {} })
      setFocusKey(`r:${x.id}`)
    }
  }

  const fields: FilterField[] = useMemo(
    () => [
      levelField(rows ?? [], (w) => w.level),
      { key: 'status', label: 'Status', values: STATUS.map(([k, l]) => [k, l] as [string, string]) },
      {
        key: 'missing',
        label: 'Characters',
        values: [
          ['yes', 'Has missing characters'],
          ['no', 'All characters known'],
        ],
      },
    ],
    [rows],
  )
  const f = view.filters
  const phone = useMedia(PHONE)
  const shown = useMemo(
    () =>
      (rows ?? []).filter(
        (w) =>
          matches(view.q, [w.text, w.pinyin, w.meaning]) &&
          levelPasses(f.level, w.level) &&
          (!f.status || w.status === f.status) &&
          (!f.missing || (f.missing === 'yes') === w.chars.some((c) => c.missing)),
      ),
    [rows, view.q, f],
  )
  const sorted = useMemo(() => {
    const key: Record<string, (w: Word) => unknown> = {
      level: (w) => w.level * 10000000 + w.id /* within a level: the order they were added in */,
      pinyin: (w) => w.pinyin,
      meaning: (w) => w.meaning,
      due: (w) => (w.card?.due_at && !w.locked ? w.card.due_at : null),
      status: (w) => STATUS_ORDER.indexOf(w.status),
    }
    const k = Object.hasOwn(key, view.sort) ? key[view.sort] : key.level
    return [...shown].sort((a, b) => compare(k(a), k(b), view.dir) || a.id - b.id)
  }, [shown, view.sort, view.dir])
  const groups: ListGroup<Word>[] = useMemo(() => {
    if (view.group === 'level')
      return groupRows(
        sorted,
        (w) => String(w.level),
        (k) => `Level ${k}`,
        levelOrder(view.sort === 'level' ? view.dir : 'asc'),
      )
    if (view.group === 'status')
      return groupRows(
        sorted,
        (w) => w.status,
        (k) => statusLabel(k as WordStatus),
        (a, b) => STATUS_ORDER.indexOf(a as WordStatus) - STATUS_ORDER.indexOf(b as WordStatus),
      )
    return [{ key: 'all', label: '', count: sorted.length, rows: sorted }]
  }, [sorted, view.group, view.sort, view.dir])

  if (failed && !rows) return <ErrorPage error={failed} retry={load} />
  return (
    <div className="page">
      <LibraryHeader
        title={L.t('words')}
        line={
          <>
            {L.t('words')} of two or more characters, one {L.kind('word_read')} card each; locked until every character in it has been introduced.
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
            { id: 'status', label: 'Status' },
          ]}
          sorts={[
            { id: 'level', label: 'Level' },
            { id: 'pinyin', label: 'Pinyin' },
            { id: 'meaning', label: 'Meaning' },
            { id: 'due', label: 'Due' },
            { id: 'status', label: 'Status' },
          ]}
          shown={shown.length}
          total={rows.length}
          noun={L.lc('word')}
          nouns={L.lc('words')}
          placeholder={`Search ${L.lc('word')}, pinyin or meaning…`}
          onFold={(all) => fold.setAll(all ? groups.map((x) => x.key) : [])}
          allFolded={groups.every((x) => !fold.isOpen(x.key))}
          actions={<NewButton label={`New ${L.lc('word')}`} onNew={() => setCreating(true)} />}
        />
      )}
      {!rows && <ListSkeleton />}
      {rows && rows.length === 0 && (
        <EmptyState title={`No ${L.lc('words')} yet`}>
          Add one with New {L.lc('word')}, or import them in <a href="#/import">Import and backup</a>.
        </EmptyState>
      )}
      {rows && rows.length > 0 && shown.length === 0 && <NoResults noun={L.lc('words')} onClear={() => setView({ q: '', filters: {} })} />}
      {shown.length > 0 && (
        <GroupedList
          label={L.t('words')}
          groups={groups}
          grouped={view.group !== 'none'}
          fold={fold}
          table
          columns={[
            { key: 'word', width: 'max(14%, 7.5rem)', lead: '5.5rem', label: L.t('word') },
            { key: 'meaning', width: NAME, label: 'Meaning' },
            { key: 'pinyin', width: (show) => (show('due') ? 'min(20%, 60% - 19rem)' : '18%'), label: 'Pinyin' },
            dueColumn('14%', 760),
            ...endColumns(),
          ]}
          focusKey={focusKey}
          onFocusDone={() => setFocusKey(null)}
          onHover={(w) => prefetchPeek({ kind: 'word', id: w.id })}
          rowKey={(w) => w.id}
          onOpen={(w) => openRow(w.id)}
          onActive={onActive}
          selected={peekId}
          rowClass={(w) => (w.card?.suspended ? 'is-suspended' : undefined)}
          history={(w) => ({ entity: 'words', id: w.id, name: w.text, noun: L.lc('word'), reviewed: w.card ? w.card.reviewed : false })}
          renderRow={(w, show, clock) => {
            const missing = w.chars.filter((c) => c.missing).length
            return (
              <>
                <span className="cell-hanzi" lang="zh-CN">
                  {w.text}
                </span>
                <span className="cell-main">{w.meaning}</span>
                {show('pinyin') && <span className="cell-pinyin">{w.pinyin}</span>}
                {show('due') && <span className="cell-due">{formatDue(w.card?.due_at && !w.locked ? w.card.due_at : null, phone)}</span>}
                {show('status') && (
                  <span className="cell-status">
                    <WordStatusPill w={w} />
                  </span>
                )}
                {show('actions') && (
                  <span className="cell-actions">
                    {missing > 0 && <span className="cell-num warn-text">{missing} missing</span>}
                    {clock}
                  </span>
                )}
              </>
            )
          }}
        />
      )}
      <Presence>{creating && <NewWordDialog onCreated={created} onUndone={load} onClose={() => setCreating(false)} />}</Presence>
      <Presence>{peeked && <PeekPanel item={peeked} onOpen={setPeeked} onClose={closePeek} onChange={load} listKind="word" />}</Presence>
    </div>
  )
}

// ------------------------------------------------------------------------ editor
interface WordForm {
  text: string
  pinyin: string
  meaning: string
  level: string
  notes: string
}
const EMPTY: WordForm = { text: '', pinyin: '', meaning: '', level: '', notes: '' }
/** What still has to be filled in before Save is enabled. */
export function wordMissing(f: WordForm): string[] {
  const text = f.text.replace(/\s+/g, '')
  const out: string[] = []
  if (!text) out.push('word')
  else if (!isHanzi(text)) out.push('word (hanzi only)')
  else if ([...text].length < 2) out.push('word (at least 2 hanzi)')
  if (!f.pinyin.trim()) out.push('pinyin')
  else if (!hasTones(f.pinyin)) out.push('pinyin (with tone marks)')
  if (!f.meaning.trim()) out.push('meaning')
  if (!f.level.trim()) out.push('level')
  return out
}

/** The page of a saved word: every field of New word, its notes, what locks it, Suspend and Delete. */
export function WordEditor({ id }: { id: number }) {
  const L = useLabels()
  const [w, setW] = useState<Word | null>(null)
  const [form, setForm] = useState<WordForm>(EMPTY)
  const [preview, setPreview] = useState<WordPreview | null>(null)
  /** what the form held before anything was changed, to know whether leaving loses something */
  const start = useRef<WordForm>(EMPTY)
  const [saved, setSaved] = useState<WordForm | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(() => {
    api
      .get<Word>(`/api/content/words/${id}`)
      .then((x) => {
        setW(x)
        start.current = { text: x.text, pinyin: x.pinyin, meaning: x.meaning, level: String(x.level), notes: x.notes ?? '' }
        setForm(start.current)
        setSaved(start.current)
        setFailed(null)
      })
      .catch(setFailed)
  }, [id])
  useEffect(load, [load])

  const text = form.text.replace(/\s+/g, '')
  // another word has this text: its card, and nothing is filled in or sent (existing.ts)
  const existing = useExisting('words', saved && text !== saved.text ? text : '', id)
  const taken = existing.item,
    hold = !!taken || !existing.known
  const wordInput = useRef<HTMLInputElement>(null)
  // chips and lock status follow the typed word, the readings in the chips its pinyin
  useEffect(() => {
    if (hold || [...text].length < 2 || !isHanzi(text)) {
      setPreview(null)
      return
    }
    let on = true
    const t = window.setTimeout(() => {
      const q = new URLSearchParams({ text, pinyin: form.pinyin, meaning: form.meaning })
      api
        .get<WordPreview>(`/api/words/preview?${q}`)
        .then((p) => {
          if (on) setPreview(p)
        })
        .catch(() => {})
    }, 150)
    return () => {
      on = false
      window.clearTimeout(t)
    }
  }, [text, form.pinyin, form.meaning, hold])
  // the dictionary's entries follow the typed word; the values they give, and those of the saved word that they gave, follow with them
  const fill = useWordFill({
    hold,
    text,
    values: form,
    patch: (p) => setForm((f) => ({ ...f, ...p })),
    start: saved ? { text: saved.text, values: saved, saved: true } : undefined,
  })

  const missing = wordMissing(form)
  const set = (k: keyof WordForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const fc = (k: 'pinyin' | 'meaning') => (fill.auto.includes(k) ? 'auto' : undefined)
  const question = useLeaveQuestion()
  const { waiting: queued, wait } = useWaitingSave<'save'>({
    ready: !!taken || !(fill.settling || !existing.known),
    lost: () => !taken && fill.lost,
    hold: !!question[0],
    save: () => void save(),
    giveUp: () => setErr(NOT_FILLED_IN),
  })
  const { leave, stillOpen, go, back, dialog } = useLeaveForm({
    list: '/library/words',
    busy: saving,
    save,
    dirty: queued || (Object.keys(form) as (keyof WordForm)[]).some((k) => form[k] !== start.current[k]),
    question,
    onAsk: () => setDeleting(false),
    unsaved: `What you changed in ${w?.text ?? `this ${L.lc('word')}`} is not saved.`,
  })
  async function save() {
    if (taken) {
      goToKey(wordInput.current)
      return
    }
    if (fill.settling || !existing.known) {
      setErr('')
      wait('save')
      return
    } // the values of the word just typed are on their way
    if (missing.length || saving) return
    setSaving(true)
    setErr('')
    const body = { text, pinyin: form.pinyin, meaning: form.meaning, level: Number(form.level), notes: form.notes || null } // never lesson_order: a stored one stays as it is
    try {
      const saved = await api.put<Word>(`/api/content/words/${id}`, body)
      showToast({
        id: toastOf('item', `words/${saved.id}`),
        text: savedText(itemTitle(saved.text, saved.pinyin)),
        link: { label: 'Open', href: `#/words/${saved.id}` },
      })
      leave()
    } catch (e) {
      const taken = stillOpen() && e instanceof ApiError && e.field === 'text' && !!(await existing.check())
      const why = e instanceof ApiError && e.problems?.length ? e.problems.join('; ') : (e as Error).message
      if (!stillOpen()) showToast({ kind: 'error', text: notSaved.save(itemTitle(text, form.pinyin), why) })
      else if (taken) goToKey(wordInput.current)
      else setErr(why)
    } finally {
      setSaving(false)
    }
  }
  const chips = taken ? [] : (preview?.chars ?? w?.chars ?? [])
  // what keeps it out of the reviews: the characters not added yet, and those the word_unlock setting still waits for
  const waiting = (preview ?? w)?.locked ? [...new Set(chips.filter((c) => c.missing || !c.unlocks).map((c) => c.hanzi))] : []

  if (failed && !w) return <ErrorPage error={failed} retry={load} gone={{ what: L.lc('word'), list: L.t('words'), href: '/library/words' }} />
  return (
    <div className="page narrow">
      <header className="edit-head">
        {back}
        <h1>
          {'Edit '}
          <span className="hanzi-title" lang="zh-CN">
            {w?.text}
          </span>
        </h1>
      </header>
      {err && <p className="error">{err}</p>}
      <form
        className="form-section"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <div className="field-row word-row">
          <Field label={L.t('word')} errorId={taken ? 'word-taken' : undefined}>
            <input
              ref={wordInput}
              className="hanzi-input word-input"
              lang="zh-CN"
              value={form.text}
              onChange={set('text')}
              aria-invalid={!!taken || undefined}
            />
          </Field>
          <Field label="Level" off={!!taken}>
            <input
              inputMode="numeric"
              className="level-input"
              value={form.level}
              onChange={(e) => setForm((f) => ({ ...f, level: e.target.value.replace(/\D/g, '') }))}
            />
          </Field>
        </div>
        {taken && (
          <ExistingCard
            id="word-taken"
            entity="words"
            item={taken}
            onAction={() =>
              go(
                () => navigate(existingHref('words', taken.id)),
                (Object.keys(form) as (keyof WordForm)[]).some((k) => k !== 'text' && !(k in fill.filledNow) && form[k] !== start.current[k]),
              )
            }
          />
        )}

        {chips.length > 0 && (
          <div className="word-preview">
            <div className="muted tiny">Characters</div>
            <CharChips chars={chips} />
            <ReadHere chars={chips} />
            {waiting.length > 0 && (
              <p className="lock-line muted">
                Waiting for <span lang="zh-CN">{listed(waiting)}</span>
              </p>
            )}
          </div>
        )}

        {fill.dict && isWord(text) && <DictBox text={text} dict={fill.dict} picked={fill.picked} onPick={fill.pick} />}

        {fill.note}
        {fill.auto.length > 0 && (
          <p className="auto-hint" role="status">
            {filledNote(fill.auto)}
          </p>
        )}
        <div className={`field-row word-meaning-row${taken ? ' is-dimmed' : ''}`} inert={!!taken || undefined}>
          <Field label="Pinyin" className={fc('pinyin')}>
            <input
              value={form.pinyin}
              placeholder="Tone marks or numbers (ren2kou3 → rénkǒu)"
              onChange={(e) => pinyinChange(e, (pinyin) => setForm((f) => ({ ...f, pinyin })))}
            />
          </Field>
          <Field label="Meaning" className={fc('meaning')}>
            <input value={form.meaning} onChange={set('meaning')} />
          </Field>
        </div>
        <Field label="Notes" optional off={!!taken}>
          <textarea rows={3} value={form.notes} onChange={set('notes')} />
        </Field>

        {w?.card && (
          <section className="field-cards" aria-labelledby="word-cards">
            <h2 id="word-cards" className="field-label">
              Status
            </h2>
            <CardRows cards={[{ kind: 'word_read', status: w.status, ...w.card }]} of={w.text} onChange={load} />
          </section>
        )}

        {missing.length > 0 && !taken && <p className="muted tiny">To save, fill in: {missing.join(', ')}.</p>}
        <PageFoot onDelete={w ? () => setDeleting(true) : undefined} save={{ disabled: !taken && (missing.length > 0 || saving) }} />
      </form>
      {dialog}
      <Presence>
        {deleting && w && (
          <DeleteDialog
            what={`${L.lc('word')} ${w.text}`}
            keyText={w.text}
            suspended={!!w.card?.suspended}
            onClose={() => setDeleting(false)}
            onSuspend={() => suspendItem('words', w.id, true, itemTitle(w.text, w.pinyin), load)}
            onDelete={async () => {
              await api.del(`/api/content/words/${w.id}`)
              showToast({ id: toastOf('item', `words/${w.id}`), text: deleted(itemTitle(w.text, w.pinyin)) })
              forgetPeeked('word', w.id)
              leave()
            }}
          />
        )}
      </Presence>
    </div>
  )
}
