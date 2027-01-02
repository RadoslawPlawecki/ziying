/* New word: the same dialog from the Words page and from the Dashboard's suggestions, which open it filled in (`initial`). */
import { useEffect, useRef, useState } from 'react'
import { api, type Word, type WordDictEntry } from '../api'
import { filledNote } from '../format'
import { useLabels } from '../settings'
import { itemTitle } from '../toastText'
import CreateDialog from './CreateDialog'
import type { Help } from './HelpTip'
import { ReadingList, ReadingRow } from './ReadingRows'
import { isHanzi } from '../hanzi'
import { isWord, useWordFill, type Dict } from './useWordFill'

/** Pinyin with at least one tone mark, or with tone numbers (stored as marks). */
export const hasTones = (p: string) => /[̀́̌̀̄]/.test(p.normalize('NFD')) || /[a-zü:]+[1-5]/i.test(p)

/** What is wrong with each field of a new word (an empty one is reported by the dialog itself). */
export function wordErrors(v: Record<string, string>): Record<string, string> {
  const text = v.text.replace(/\s+/g, '')
  const out: Record<string, string> = {}
  if (text && !isHanzi(text)) out.text = 'Hanzi only'
  else if (text && [...text].length < 2) out.text = 'At least 2 hanzi'
  if (v.pinyin.trim() && !hasTones(v.pinyin)) out.pinyin = 'Add the tone marks (or tone numbers)'
  return out
}

/** The CC-CEDICT entries of the typed word: one, or several to choose from. */
export function DictBox({ text, dict, picked, onPick }: { text: string; dict: Dict; picked: number | null; onPick: (i: number, e: WordDictEntry) => void }) {
  const L = useLabels()
  return (
    <div className="dict-box" aria-label="Dictionary suggestions">
      {!dict.available && (
        <p className="muted tiny">The dictionary has no {L.lc('words')} yet (reinstall CC-CEDICT in Settings → Resources). Type pinyin and meaning yourself.</p>
      )}
      {dict.available && dict.entries.length === 0 && <p className="muted tiny">No dictionary entry for {text}: type pinyin and meaning yourself.</p>}
      {dict.entries.length > 0 && (
        <>
          <div className="muted tiny">
            {dict.entries.length === 1
              ? 'Dictionary (CC-CEDICT)'
              : `${text} has ${dict.entries.length} dictionary entries (CC-CEDICT). ${dict.entries[0].chosen ? 'Choose another one if you mean that' : 'Choose one to fill in the pinyin and meaning'}:`}
          </div>
          {/* the rows of the character form's Audio card (ReadingRows.tsx), without the play column; one entry is
              filled in by itself, so it has no Use */}
          <ReadingList play={false} label="Dictionary entries">
            {dict.entries.map((e, i) => (
              <ReadingRow
                key={i}
                pinyin={e.marked}
                gloss={e.readable ?? e.gloss.split('/').join('; ')}
                chosen={dict.entries.length > 1 && picked === i}
                onUse={dict.entries.length > 1 ? () => onPick(i, e) : undefined}
              />
            ))}
          </ReadingList>
        </>
      )}
    </div>
  )
}

/** New word: the dictionary's entries under the typed word, and what they filled in (useWordFill.tsx). */
function WordSuggestions({
  values,
  patch,
  hold,
  initial,
  onSettling,
}: {
  values: Record<string, string>
  patch: (p: Record<string, string>, auto?: boolean) => void
  hold: boolean
  initial?: { text: string; pinyin: string; meaning: string }
  /** `lost`: the server did not answer */ onSettling: (on: boolean, lost: boolean) => void
}) {
  const text = wordOf(values)
  const fill = useWordFill({
    hold,
    text,
    values: values as { pinyin: string; meaning: string; notes: string },
    patch: patch as Parameters<typeof useWordFill>[0]['patch'],
    start: initial && { text: initial.text, values: { pinyin: initial.pinyin, meaning: initial.meaning, notes: '' }, saved: false },
  })
  useEffect(() => {
    onSettling(fill.settling, fill.lost)
  }, [fill.settling, fill.lost]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {fill.dict && text && <DictBox text={text} dict={fill.dict} picked={fill.picked} onPick={fill.pick} />}
      {fill.note}
      {fill.auto.length > 0 && (
        <p className="auto-hint" role="status">
          {filledNote(fill.auto)}
        </p>
      )}
    </>
  )
}

/** The level a word gets (content.word_level() on the server): the highest of its characters', those not added yet left out. */
export interface WordLevel {
  text: string
  level: number | null
  from: string | null
  missing: string[]
}
const wordOf = (v: Record<string, string>) => v.text.replace(/\s+/g, '')
export const listed = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : (xs[0] ?? ''))

const current = (auto: WordLevel | null, v: Record<string, string>) => (auto && auto.text === wordOf(v) ? auto : null)

/** Under the Level field: the characters not added yet ("总 is not added yet"). */
export function levelHint(auto: WordLevel | null, v: Record<string, string>): string | undefined {
  const missing = current(auto, v)?.missing ?? []
  return missing.length ? `${listed(missing)} ${missing.length > 1 ? 'are' : 'is'} not added yet` : undefined
}

/** The "?" after the label Level: whose level it is, or, once another one is typed, which one was worked out. */
export function levelHelp(auto: WordLevel | null, v: Record<string, string>): Help | undefined {
  const a = current(auto, v)
  if (a?.level == null) return undefined
  const whose = `${a.from}, the character with the highest level.`
  return {
    name: 'How the level was chosen',
    text: v.level === String(a.level) ? `Taken from ${whose} You can change it.` : `Suggested: ${a.level}, from ${whose}`,
  }
}

/** Fills in the level as soon as the word is typed or changed (and when the dialog opens with one): the word changing
 *  replaces it, a level typed by hand stays while the word does. */
function LevelFill({
  values,
  patch,
  hold,
  auto,
  setAuto,
  onFilled,
  at,
  lost,
}: {
  values: Record<string, string>
  patch: (p: Record<string, string>, auto?: boolean) => void
  hold: boolean
  auto: WordLevel | null
  setAuto: (a: WordLevel | null) => void
  onFilled: () => void
  /** the level there was when the word changed: another one since was typed for this word */ at: { current: string | null }
  /** the server did not answer for this word */ lost: { current: boolean }
}) {
  const text = wordOf(values)
  const latest = useRef({ values, auto })
  latest.current = { values, auto }
  useEffect(() => {
    if (hold) return
    const { values: v, auto: was } = latest.current
    at.current = v.level
    lost.current = false
    const typed = () => latest.current.values.level !== v.level
    const filledByUs = !!was && was.level != null && v.level === String(was.level)
    if ([...text].length < 2 || !isHanzi(text)) {
      setAuto(null)
      if (filledByUs) patch({ level: '' }, true)
      return
    }
    let gone = false
    const t = window.setTimeout(() => {
      api
        .get<Partial<Omit<WordLevel, 'text'>>>(`/api/words/level?text=${encodeURIComponent(text)}`)
        .then((got) => {
          if (gone) return
          const r = {
            level: typeof got?.level === 'number' ? got.level : null,
            from: got?.from ?? null,
            missing: Array.isArray(got?.missing) ? got.missing : [],
          }
          if (typed()) {
            /* it stays */
          } else if (r.level != null) patch({ level: String(r.level) }, true)
          else if (filledByUs) patch({ level: '' }, true)
          setAuto({ text, ...r })
          if (r.level != null) onFilled()
        })
        .catch(() => {
          // no answer: the level of the word before is not this one's
          if (gone) return
          lost.current = true
          if (filledByUs && !typed()) patch({ level: '' }, true)
          setAuto({ text, level: null, from: null, missing: [] })
        })
    }, 150)
    return () => {
      gone = true
      window.clearTimeout(t)
    }
  }, [text, hold]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

export default function NewWordDialog({
  initial,
  onCreated,
  onUndone,
  onClose,
}: {
  /** what a suggestion fills in: the word, its pinyin and meaning from the dictionary; the level follows (LevelFill) */
  initial?: { text: string; pinyin: string; meaning: string }
  onCreated: (w: Word, closing: boolean) => void
  onUndone: () => void
  onClose: () => void
}) {
  const L = useLabels()
  const [auto, setAuto] = useState<WordLevel | null>(null)
  // opened filled in: once the level is there too, the focus moves on to what is still empty, or to Create
  const [refocus, setRefocus] = useState(0)
  const opened = useRef(!!initial)
  const [settling, setSettling] = useState(false)
  const wordLost = useRef(false)
  const levelLost = useRef(false)
  const levelAt = useRef<string | null>(null)
  const filled = () => {
    if (opened.current) {
      opened.current = false
      setRefocus((n) => n + 1)
    }
  }
  return (
    <CreateDialog<Word>
      entity="words"
      noun={L.lc('word')}
      nameOf={(x) => itemTitle(x.text, x.pinyin)}
      validate={wordErrors}
      empty={{ text: '', pinyin: '', meaning: '', level: '', notes: '' }}
      initial={initial}
      sticky={[]}
      refocus={refocus}
      settling={(v) => settling || (isWord(wordOf(v)) && auto?.text !== wordOf(v) && v.level === (levelAt.current ?? v.level))}
      lost={() => wordLost.current || levelLost.current}
      fields={[
        {
          key: 'text',
          label: L.t('word'),
          required: true,
          className: 'word-input',
          lang: 'zh-CN',
          after: (form) => (
            <>
              <WordSuggestions
                {...form}
                initial={initial}
                onSettling={(on, lost) => {
                  wordLost.current = lost
                  setSettling(on)
                }}
              />
              <LevelFill {...form} auto={auto} setAuto={setAuto} onFilled={filled} at={levelAt} lost={levelLost} />
            </>
          ),
        },
        { key: 'pinyin', label: 'Pinyin', required: true, kind: 'pinyin', placeholder: 'Tone marks or numbers (ren2kou3 → rénkǒu)' },
        { key: 'meaning', label: 'Meaning', required: true },
        { key: 'level', label: 'Level', required: true, kind: 'level', hint: (v) => levelHint(auto, v), help: (v) => levelHelp(auto, v) },
        { key: 'notes', label: 'Notes', kind: 'notes' },
      ]}
      onCreated={onCreated}
      onUndone={onUndone}
      onClose={onClose}
    />
  )
}
