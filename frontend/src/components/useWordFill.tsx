/* What the dictionary fills in for a word, the same in New word and on a word's page: its pinyin and meaning. They belong to one word
   (`owner`): another one starts again from its own entries, in one step when the answer is here, and what the user typed for the word
   before stays and is named (StayedNote.tsx), except a pinyin the new word cannot have. Back at the saved word (`saved`), the saved
   values are back. A late answer for another word is dropped. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, type WordDictEntry } from '../api'
import { cleared } from '../toastText'
import StayedNote from './StayedNote'
import { showUndoToast, toastOf } from './Toast'

export type Dict = { available: boolean; entries: WordDictEntry[] }
/** Whether the first entry fills the fields by itself: the only one, or the one chosen for a word with several pinyin. */
export const fillsIn = (d: Dict) => d.entries.length === 1 || !!d.entries[0]?.chosen

export const HANZI = /^[㐀-䶿一-鿿豈-﫿\u{20000}-\u{3134f}]+$/u
export const isWord = (text: string) => [...text].length > 1 && HANZI.test(text)

type Key = 'pinyin' | 'meaning' | 'notes'
type Values = Record<Key, string>
const KEYS: Key[] = ['pinyin', 'meaning', 'notes']
const NAMES = { pinyin: { name: 'pinyin' }, meaning: { name: 'meaning' }, notes: { name: 'notes', many: true } }
const DELAY_MS = 150
const same = (a: string, b: string) => a.trim().normalize('NFC') === b.trim().normalize('NFC')

/** `start`: the word the values given at first belong to, and whether they came from the dictionary (a suggestion) or were saved. */
export function useWordFill({
  text,
  values,
  patch,
  start,
  hold = false,
}: {
  /** the word may be one the user already has: nothing is asked or filled in */ hold?: boolean
  text: string
  values: Values
  /** `auto`: filled in, not typed */ patch: (p: Partial<Values>, auto?: boolean) => void
  start?: { text: string; values: Values; saved: boolean }
}): {
  dict: Dict | null
  picked: number | null
  pick: (i: number, e: WordDictEntry) => void
  auto: Key[]
  /** the fields that hold what was filled in */ filledNow: Partial<Record<string, true>>
  settling: boolean
  /** the dictionary was not asked successfully for this word: the server did not answer */
  lost: boolean
  note: ReactNode
} {
  const [dict, setDict] = useState<Dict | null>(null)
  const [lost, setLost] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  const [owner, setOwner] = useState(start?.text ?? '')
  /** what was filled in here, by field: a value still the same follows the word */
  const [filled, setFilled] = useState<Partial<Values>>(start && !start.saved ? { pinyin: start.values.pinyin, meaning: start.values.meaning } : {})
  /** the word each value of the user's own was typed for */
  const [typedFor, setTypedFor] = useState<Partial<Record<Key, string>>>({})
  const held = useRef(new Map<string, Partial<Values>>())
  const now = useRef({ values, filled, typedFor, owner, text })
  now.current = { values, filled, typedFor, owner, text }

  // another item was loaded into the page
  const from = start?.text
  const opened = useRef(from)
  useEffect(() => {
    if (opened.current === from) return
    opened.current = from
    setOwner(from ?? '')
    setFilled({})
    setTypedFor({})
    held.current.clear()
  }, [from])

  // a value that is not what was filled in here was typed, for the word in the field now
  const before = useRef(values)
  useEffect(() => {
    const was = before.current
    before.current = values
    const typed = KEYS.filter(
      (k) =>
        values[k] !== was[k] && values[k] !== now.current.filled[k] && !(start?.saved && now.current.owner === start.text && values[k] === start.values[k]),
    )
    if (typed.length) setTypedFor((t) => ({ ...t, ...Object.fromEntries(typed.map((k) => [k, isWord(now.current.text) ? now.current.text : ''])) }))
  }, [values.pinyin, values.meaning, values.notes]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (p: Partial<Values>, fill: Partial<Values>) => {
    setFilled((f) => ({ ...f, ...fill }))
    now.current = { ...now.current, filled: { ...now.current.filled, ...fill } } // before the values change: they are not typed
    if (Object.keys(p).length) patch(p, true)
  }

  // nothing to wait for once both were typed for this word
  const settling = isWord(text) && text !== owner && !(['pinyin', 'meaning'] as Key[]).every((k) => values[k].trim() && typedFor[k] === text)
  useEffect(() => {
    setPicked(null)
    setLost(false)
    if (!isWord(text) || hold) {
      setDict(null)
      return
    }
    let live = true
    const t = window.setTimeout(() => {
      api
        .get<Dict>(`/api/words/dictionary?text=${encodeURIComponent(text)}`)
        .catch(() => null)
        .then(async (got) => {
          const d = got?.entries ? got : null
          if (!live) return
          setLost(!got)
          if (now.current.owner !== text) {
            const own = start?.saved && now.current.owner === start.text ? await savedOwn(start) : null
            if (!live) return
            follow(d, own)
          } else if (d) {
            const i = d.entries.findIndex((e) => same(e.marked, now.current.values.pinyin))
            setPicked(i < 0 ? null : i)
          }
          setDict(d)
        })
    }, DELAY_MS)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [text, hold]) // eslint-disable-line react-hooks/exhaustive-deps

  function follow(d: Dict | null, savedAuto: Partial<Values> | null) {
    const { values: v, filled: f0, typedFor: t, owner: was } = now.current
    const f = { ...savedAuto, ...f0 }
    if (start?.saved && text === start.text) {
      bringBack(start.values)
      return
    }
    const free = (k: Key) => !v[k].trim() || v[k] === f[k]
    const kept = free('pinyin') ? -1 : (d?.entries.findIndex((e) => same(e.marked, v.pinyin)) ?? -1)
    const first = !free('pinyin') && (!was || t.pinyin === text) // typed before any word, or since this one was: it is this one's
    const i = kept >= 0 ? kept : !first && d && fillsIn(d) ? 0 : null
    const e = i === null ? null : d!.entries[i]
    const next: Partial<Values> = {}
    if (kept < 0 && !first) next.pinyin = e?.marked ?? ''
    if (free('meaning')) next.meaning = e?.short_gloss ?? ''
    set(next, { pinyin: undefined, meaning: undefined, ...next })
    setPicked(i)
    setTypedFor(Object.fromEntries(KEYS.map((k) => [k, t[k] === undefined ? was || text : t[k] || text])))
    const back = held.current.get(text)
    if (back) {
      patch(back)
      held.current.delete(text)
    }
    setOwner(text)
  }

  /** The saved word again. What was typed for the other one is kept for when it is typed again. */
  function bringBack(saved: Values) {
    const { values: v, filled: f, typedFor: t, owner: was } = now.current
    const other = KEYS.filter((k) => (t[k] && t[k] !== text) || (v[k] === f[k] && f[k] !== undefined))
    const mine = other.filter((k) => v[k].trim() && v[k] !== f[k])
    if (mine.length) held.current.set(was, Object.fromEntries(mine.map((k) => [k, v[k]])))
    const back = Object.fromEntries([...new Set<Key>(['pinyin', ...other])].map((k) => [k, saved[k]]))
    set(back, back)
    setFilled({})
    setTypedFor((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !(k in back))))
    setOwner(text)
  }

  const pick = (i: number, e: WordDictEntry) => {
    const { values: v, filled: f } = now.current
    const next: Partial<Values> = { pinyin: e.marked, ...((!v.meaning.trim() || v.meaning === f.meaning) && e.short_gloss ? { meaning: e.short_gloss } : {}) }
    setPicked(i)
    set(next, next)
  }

  const auto = hold
    ? []
    : (['pinyin', 'meaning'] as Key[]).filter((k) => filled[k] && values[k] === filled[k] && !(start && owner === start.text && values[k] === start.values[k]))
  const stayed = settling || hold || !isWord(text) ? [] : KEYS.filter((k) => typedFor[k] && typedFor[k] !== text && values[k].trim() && values[k] !== filled[k])
  /** Clear: they start from this word too. Undo puts them back. */
  const clear = () => {
    const keys = stayed,
      was = values,
      wasFor = typedFor,
      e = picked === null ? null : dict?.entries[picked]
    const next: Partial<Values> = Object.fromEntries(keys.map((k) => [k, k === 'pinyin' ? (e?.marked ?? '') : k === 'meaning' ? (e?.short_gloss ?? '') : '']))
    set(next, next)
    setTypedFor((t) => ({ ...t, ...Object.fromEntries(keys.map((k) => [k, text])) }))
    showUndoToast(toastOf('cleared', text), cleared(keys.map((k) => NAMES[k].name)), () => {
      if (now.current.text !== text) return // another word since: these are not its values
      patch(Object.fromEntries(keys.map((k) => [k, was[k]])))
      window.setTimeout(() => setTypedFor((t) => ({ ...t, ...Object.fromEntries(keys.map((k) => [k, wasFor[k]])) })))
    })
  }
  const filledNow = Object.fromEntries(KEYS.filter((k) => filled[k] !== undefined && values[k] === filled[k]).map((k) => [k, true as const]))
  return {
    dict,
    picked,
    pick,
    auto,
    filledNow,
    settling,
    lost,
    note: <StayedNote names={stayed.map((k) => NAMES[k])} hanzi={[...new Set(stayed.map((k) => typedFor[k]!))]} onClear={clear} />,
  }
}

/** Which of the saved values are what the saved word's own entries give: those follow another word. */
async function savedOwn({ text, values }: { text: string; values: Values }): Promise<Partial<Values>> {
  const d = await api.get<Dict>(`/api/words/dictionary?text=${encodeURIComponent(text)}`).catch(() => null)
  const e = d?.entries?.find((x) => same(x.marked, values.pinyin))
  return { pinyin: values.pinyin, ...(e?.short_gloss && same(e.short_gloss, values.meaning) ? { meaning: values.meaning } : {}) }
}
