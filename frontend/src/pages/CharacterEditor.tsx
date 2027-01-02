import ErrorPage from '../components/ErrorPage'
import Select, { TONE_OPTIONS } from '../components/Select'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { characterProblems, type CharacterField } from '../characterProblems'
import { isCharacter } from '../hanzi'
import { api, ApiError, type Character, type DictionaryEntry, type Match, type Reading, type ResolvedSpot } from '../api'
import { isOwnGif, keywordOf, mainReadingOf, NOTHING_AUTO, readingOf, savedAuto, type SavedAuto } from '../autoFill'
import { replaceWith } from '../entry'
import { KEY_SUBMIT_ANOTHER } from '../keys'
import { toneName } from '../components/Details'
import GifPlayer from '../components/GifPlayer'
import { useLeaveForm, useLeaveQuestion } from '../components/LeaveForm'
import { NOT_FILLED_IN, useWaitingSave } from '../components/useWaitingSave'
import { toastOf, showToast, showUndoToast } from '../components/Toast'
import CardRows from '../components/CardRows'
import { OtherReadings } from '../components/OtherReadings'
import Field from '../components/Field'
import LevelLine from '../components/LevelLine'
import StayedNote from '../components/StayedNote'
import { navigate } from '../App'
import ExistingCard from '../components/ExistingCard'
import { goToKey, useExisting } from '../components/existing'
import SceneField, { sceneNames } from '../components/SceneField'
import { LinkRow, useGlyphMatches } from '../components/ObjectLink'
import PageFoot from '../components/EditFoot'
import { forgetPeeked } from '../components/Peek'
import { DeleteDialog, suspendItem } from '../components/ItemActions'
import { EntityPicker, guestMatch, objectMatches, ObjectTokens, placeMatch } from '../components/Pickers'
import { useMedia } from '../components/media'
import { useTried } from '../components/useTried'
import { hskLabel } from '../hsk'
import { filledNote, withArticle } from '../format'
import { isPinyinSyllable, pinyinChange, toneFromPinyin } from '../pinyinInput'
import { gifName, strokeGifFor, uploadMedia } from '../media'
import { ADD_FILE } from '../components/MissingMedia'
import { useLabels } from '../settings'
import { added, cleared, deleted, failed as notSaved, itemTitle, saved as savedText } from '../toastText'
import { strokeDataUrl } from '../strokes'
import { Presence } from '../components/Presence'
import Checkbox from '../components/Checkbox'
import { invalidFields } from '../components/invalidFields'
import { ReadingList, ReadingRow } from '../components/ReadingRows'
import { Tipped, whenCut } from '../components/TipButton'
import { isWebAddress, NO_WEB_ADDRESS } from '../webAddress'

interface Form {
  hanzi: string
  keyword: string
  pinyin: string
  tone: string
  level: string
  scene: string
  notes: string
  source_url: string
}
const EMPTY: Form = { hanzi: '', keyword: '', pinyin: '', tone: '', level: '', scene: '', notes: '', source_url: '' }
const LAST_LEVEL = 'ziying-last-level'
/** A new character starts at the level of the last one saved. */
const lastLevel = () => {
  try {
    return window.localStorage?.getItem(LAST_LEVEL) ?? ''
  } catch {
    return ''
  }
}
/** The audio this character will have after saving. */
interface AudioState {
  /** a syllable recording to attach on save (undefined: leave the audio as it is) */
  auto?: string | null
  autoUrl: string | null
  /** your own file, uploaded after saving */
  file: File | null
  remove: boolean
  /** what "Remove the recording" took away, for "Add the recording again" */
  removed?: AudioState
}
const NO_AUDIO: AudioState = { autoUrl: null, file: null, remove: false }

interface GifState {
  blob: Blob | null
  url: string | null
  state: 'none' | 'making' | 'ready' | 'missing' | 'existing'
  /** the user's own file */ own?: boolean
}
const NO_GIF: GifState = { blob: null, url: null, state: 'none' }

interface Palace {
  guest: Parameters<typeof guestMatch>[0]
  place: Parameters<typeof placeMatch>[0]
}
const NO_PALACE: Palace = { guest: null, place: null }
/** The existing guest and place a syllable points to; null when the server did not answer. */
const palaceOf = (pinyin: string): Promise<Palace | null> =>
  isPinyinSyllable(pinyin.trim())
    ? api
        .get<Partial<Palace>>(`/api/suggest/palace?pinyin=${encodeURIComponent(pinyin.trim())}`)
        .then((r) => ({ guest: r.guest ?? null, place: r.place ?? null }))
        .catch(() => null)
    : Promise.resolve(NO_PALACE)
const dictionaryOf = (hanzi: string) => api.get<DictionaryEntry>(`/api/dictionary/${encodeURIComponent(hanzi)}`)

/** The values of the user's own that stay when another hanzi is typed; the line above the fields names them (StayedNote.tsx). */
type Own = 'keyword' | 'guest' | 'place' | 'objects' | 'objectName' | 'scene' | 'notes' | 'source_url' | 'audio' | 'gif'
const OWN: Own[] = ['keyword', 'guest', 'place', 'objects', 'objectName', 'scene', 'notes', 'source_url', 'audio', 'gif']
/** Everything those values are, to put them back. */
interface Held {
  form: Form
  guest: Match | null
  place: Match | null
  objects: Match[]
  asObject: boolean
  objectName: string | null
  audio: AudioState
  gif: GifState
}

/** The stroke GIF a character was saved with. */
const savedGif = (c: Character): GifState =>
  c.stroke_gif_url ? { blob: null, url: c.stroke_gif_url, state: 'existing', own: isOwnGif(c.stroke_gif_path) } : NO_GIF

/** `prefill`: a hanzi to start a new character with ("Create character card" from a word); `mainReading`: with the reading and
 *  the meaning of its tile too (Characters, Missing). A word's character waits for a choice: the word may read it differently.
 *
 *  What is filled in belongs to one hanzi (`owner`). Another one starts again from its own readings: every value filled in here, and in a
 *  saved character every value that is what its old hanzi gave (autoFill.ts), follows it at once, in one step when the answers are here;
 *  Save waits for them. The user's own values stay and are named. Back at the saved hanzi, all the saved values are back. */
export default function CharacterEditor({ id, prefill, mainReading = false }: { id: number | null; prefill?: string; mainReading?: boolean }) {
  const L = useLabels()
  const stacked = useMedia('(max-width: 640px)') // .hanzi-row in index.css
  const [ch, setCh] = useState<Character | null>(null)
  const [form, setForm] = useState<Form>(EMPTY)
  const [guest, setGuest] = useState<Match | null>(null)
  const [place, setPlace] = useState<Match | null>(null)
  const [objects, setObjects] = useState<Match[]>([])
  /** Also use as an object, and the name typed for it (null or blank: the object's own name, else the keyword) */
  const [asObject, setAsObject] = useState(false)
  const [objectName, setObjectName] = useState<string | null>(null)
  const [spot, setSpot] = useState<ResolvedSpot | null>(null)
  const [dict, setDict] = useState<DictionaryEntry | null>(null)
  /** the hanzi the dictionary has answered for */
  const [looked, setLooked] = useState('')
  const [reading, setReading] = useState<Reading | null>(null)
  const [audio, setAudio] = useState<AudioState>(NO_AUDIO)
  const [gif, setGif] = useState<GifState>(NO_GIF)
  const [serverMissing, setServerMissing] = useState<string[]>([])
  const [problems, setProblems] = useState<string[]>([])
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [saving, setSaving] = useState(false)
  /** Save was pressed with fields missing: only then are they marked. */
  const [tried, setTried] = useState(false)
  // a failed Save: each invalid field shakes once and the first takes the focus, once the errors are drawn
  const [failed, setFailed] = useState(0)
  const pageRoot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (failed) invalidFields(pageRoot.current)
  }, [failed])
  /** fields filled in automatically and not touched since: shown so they get checked */
  const [auto, setAuto] = useState<string[]>([])
  /** the pinyin or the tone was just typed: the recording, guest and place follow it */
  const pinyinTouched = useRef(false)
  /** the pinyin was typed or its reading chosen, not filled in: another hanzi keeps it only when it can be read that way */
  const pinyinChosen = useRef(false)
  /** the hanzi in the field when it was */
  const pinyinFor = useRef('')
  /** the hanzi the values belong to ('': none yet) */
  const [owner, setOwner] = useState('')
  /** the hanzi each value of the user's own was chosen for */
  const [chosenFor, setChosenFor] = useState<Partial<Record<Own, string>>>({})
  /** what was typed for a hanzi before the saved one came back, in case it is typed again */
  const held = useRef(new Map<string, Held>())
  /** which saved values are what the saved hanzi gives by itself, once known */
  const savedIs = useRef<SavedAuto>(NOTHING_AUTO)
  const savedKnown = useRef<Promise<void>>(Promise.resolve())
  /** the newest question for a guest and a place: an older answer is dropped */
  const asked = useRef(0)
  /** what the form held before anything was changed, to know whether leaving loses something */
  const start = useRef<{ form: Form; guest?: number; place?: number; objects: number[] }>({ form: EMPTY, objects: [] })
  /** a reading or a GIF chosen here (not the automatic ones) */
  const [chosenMedia, setChosenMedia] = useState(false)

  // ------------------------------------------------------------------ load
  const fill = useCallback((c: Character) => {
    setCh(c)
    setOwner(c.hanzi)
    setChosenFor({})
    held.current.clear()
    asked.current++
    savedIs.current = NOTHING_AUTO
    const known = Promise.all([dictionaryOf(c.hanzi).catch(() => null), palaceOf(c.pinyin ?? '')]).then(([d, p]) => {
      if (savedKnown.current !== known) return // another character was opened here since
      savedIs.current = savedAuto(c, d?.readings ? d : null, p)
      pinyinChosen.current ||= !savedIs.current.pinyin
    })
    savedKnown.current = known
    const loaded: Form = {
      hanzi: c.hanzi,
      keyword: c.keyword ?? '',
      pinyin: c.pinyin ?? '',
      tone: c.tone ? String(c.tone) : '',
      level: String(c.level),
      scene: c.scene ?? '',
      notes: c.notes ?? '',
      source_url: c.source_url ?? '',
    }
    setForm(loaded)
    start.current = { form: loaded, guest: c.guest?.id, place: c.place?.id, objects: c.objects.map((o) => o.id) }
    setChosenMedia(false)
    setGuest(guestMatch(c.guest))
    setPlace(placeMatch(c.place))
    setObjects(objectMatches(c.objects))
    setAsObject(false)
    setObjectName(null)
    setSpot(c.spot)
    setAudio(NO_AUDIO)
    setGif(savedGif(c))
    setServerMissing(c.missing)
    setProblems(c.problems)
    setTried(false)
    pinyinTouched.current = false
    pinyinChosen.current = false
  }, [])

  const hanziInput = useRef<HTMLInputElement>(null)
  /** An empty form for the next character (keeps the level of the last one saved). */
  const blank = useCallback((hanzi = '') => {
    setCh(null)
    const empty = { ...EMPTY, hanzi, level: lastLevel() }
    setForm(empty)
    start.current = { form: empty, objects: [] }
    setChosenMedia(false)
    setAuto(lastLevel() ? ['level'] : [])
    setGuest(null)
    setPlace(null)
    setObjects([])
    setSpot(null)
    setAsObject(false)
    setObjectName(null)
    setDict(null)
    setReading(null)
    setAudio(NO_AUDIO)
    setGif(NO_GIF)
    setOwner('')
    setChosenFor({})
    held.current.clear()
    asked.current++
    savedIs.current = NOTHING_AUTO
    savedKnown.current = Promise.resolve()
    setServerMissing([])
    setProblems([])
    setErr('')
    setMsg('')
    setTried(false)
    pinyinTouched.current = false
    pinyinChosen.current = false
    window.setTimeout(() => hanziInput.current?.focus(), 0)
  }, [])

  const [failure, setFailure] = useState<unknown>(null)
  const load = useCallback(() => {
    if (id === null) return
    api
      .get<Character>(`/api/content/characters/${id}`)
      .then((c) => {
        fill(c)
        setFailure(null)
      })
      .catch(setFailure)
  }, [id, fill])
  useEffect(() => {
    if (id === null) blank(prefill)
    else load()
  }, [id, load, blank, prefill])

  const glyph = [...form.hanzi.trim()].length === 1 ? form.hanzi.trim() : ''
  /** a value was chosen or typed by hand, for the hanzi in the field now */
  const touched = (k: string) => {
    setAuto((a) => (a.includes(k) ? a.filter((x) => x !== k) : a))
    if ((OWN as string[]).includes(k)) setChosenFor((c) => ({ ...c, [k]: glyph }))
  }
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    touched(k)
    setForm((f) => ({ ...f, [k]: e.target.value }))
  }

  // ------------------------------------------------------------------ live spot preview
  useEffect(() => {
    if (!place || !form.tone) {
      setSpot(null)
      return
    }
    let live = true
    api
      .get<{ spot: ResolvedSpot }>(`/api/spot?place_id=${place.id}&tone=${form.tone}`)
      .then((r) => {
        if (live) setSpot(r.spot)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [place, form.tone])

  // ------------------------------------------------------------------ dictionary, audio and GIF as the hanzi is typed
  const linkedObject = ch?.linked_object ?? null
  const linkedTo = ch?.id
  const shown = useRef(linkedTo)
  shown.current = linkedTo
  const sameGlyph = useGlyphMatches(linkedObject ? '' : glyph)?.object ?? null
  // an object with this glyph is linked on Save by itself, unless the two were unlinked by hand (link_same_glyph)
  const willLink = !!sameGlyph && !sameGlyph.unlinked
  // the name field is empty with the name it gets as its placeholder: the object's own while it has one, else the
  // keyword; left empty it takes that one on Save (save_linked_object), a name typed here replaces it
  const objectNamePlaceholder = sameGlyph?.meaning ?? form.keyword
  const objectNameTyped = objectName?.trim() ?? ''
  /** What is in the form now, for an answer that comes later. */
  const now = useRef({ dict, form, auto, guest, place, objects, asObject, objectName, audio, gif })
  now.current = { dict, form, auto, guest, place, objects, asObject, objectName, audio, gif }
  /** Your recording: one chosen here, or the saved one while it is not removed. */
  const savedOwn = !!ch?.audio.some((a) => a.source === 'user')
  const ownAudio = !!audio.file || (!audio.remove && savedOwn)
  const ownGif = !!gif.own
  const own = useRef({ ownAudio, ownGif })
  own.current = { ownAudio, ownGif }

  /** Nothing of the user's own is in it: it is empty, was filled in here, or is what the saved hanzi gave and was not changed. */
  function free(k: 'keyword' | 'guest' | 'place'): boolean {
    const n = now.current,
      was = start.current
    if (k === 'keyword') return !n.form.keyword.trim() || n.auto.includes(k) || (savedIs.current.keyword && n.form.keyword === was.form.keyword)
    return !n[k] || n.auto.includes(k) || (savedIs.current[k] && n[k]!.id === was[k])
  }
  /** Put values in that follow the hanzi or the pinyin: what is given replaces a free field, empty when there is nothing for it. */
  function fillIn(v: Partial<Pick<Form, 'keyword' | 'pinyin' | 'tone'>> & Partial<Palace>) {
    const { keyword, pinyin, tone, guest: g, place: p } = v
    const texts = Object.fromEntries(Object.entries({ keyword, pinyin, tone }).filter(([, x]) => x !== undefined)) as Partial<Form>
    if (Object.keys(texts).length) setForm((f) => ({ ...f, ...texts }))
    if (g !== undefined) setGuest(guestMatch(g))
    if (p !== undefined) setPlace(placeMatch(p))
    setAuto((a) => [...a.filter((k) => !(k in v)), ...Object.keys(v).filter((k) => v[k as keyof typeof v])])
  }

  /** another character has this hanzi: its card, and nothing is filled in, made or sent (existing.ts). `owner` stays, so do the values */
  const existing = useExisting('characters', isCharacter(glyph) && glyph !== ch?.hanzi ? glyph : '', id)
  const taken = existing.item,
    hold = !!taken || !existing.known
  /** a question for the values of the hanzi or the pinyin in the field got no answer */
  const lost = useRef(false)
  /** the hanzi the GIF made here is of */
  const gifOf = useRef('')
  const settling = isCharacter(glyph) && glyph !== owner
  useEffect(() => {
    setDict(null)
    if (!isCharacter(glyph) || hold) return
    let live = true
    lost.current = false
    dictionaryOf(glyph)
      .catch(() => {
        if (live) lost.current = true
        return null
      })
      .then((d) => {
        if (!live) return
        setDict(d?.readings ? d : null)
        setLooked(glyph)
        if (glyph === owner) setReading(readingOf(d, now.current.form.pinyin))
        else return follow(glyph, d?.readings ? d : null, () => live)
      })
    return () => {
      live = false
    }
  }, [glyph, hold]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Another hanzi: its own values take the place of those that belonged to the one before. */
  async function follow(hanzi: string, d: DictionaryEntry | null, live: () => boolean) {
    if (hanzi === ch?.hanzi) {
      bringBack(ch, d)
      return
    }
    await savedKnown.current
    if (!live()) return
    const typed = now.current.form.pinyin
    const waits = hanzi === prefill && !mainReading && (d?.readings.length ?? 0) > 1
    const kept = pinyinChosen.current ? readingOf(d, typed) : null
    const before = pinyinChosen.current && !!typed.trim() && (!owner || pinyinFor.current === hanzi) // typed before any hanzi, or since this one was: it is this one's
    const r = kept ?? (before || waits ? null : mainReadingOf(d))
    const pinyin = r?.pinyin ?? (before ? typed : '')
    const found = await palaceOf(pinyin),
      palace = found ?? NO_PALACE
    if (!live()) return
    if (!found) lost.current = true
    asked.current++
    fillIn({
      ...(kept || before ? {} : { pinyin, tone: r ? String(r.tone) : '' }),
      ...(kept && now.current.form.tone !== String(kept.tone) ? { tone: String(kept.tone) } : {}),
      ...(free('keyword') ? { keyword: keywordOf(d, r, mainReading && hanzi === prefill) } : {}),
      ...(free('guest') ? { guest: palace.guest } : {}),
      ...(free('place') ? { place: palace.place } : {}),
    })
    if (!kept && !before) pinyinChosen.current = false
    if (!before) {
      pinyinTouched.current = false
      setAudio((a) => ({ file: a.file, remove: a.remove && savedOwn, ...recordingOf(r) }))
    }
    setReading(r)
    setChosenFor((c) => Object.fromEntries(OWN.map((k) => [k, c[k] === undefined ? owner || hanzi : c[k] || hanzi])))
    const back = held.current.get(hanzi)
    if (back) {
      putBack(
        back,
        OWN.filter((k) => !isEmpty(k, back)),
      )
      setChosenFor((c) => ({ ...c, ...Object.fromEntries(OWN.filter((k) => !isEmpty(k, back)).map((k) => [k, hanzi])) }))
    }
    held.current.delete(hanzi)
    setOwner(hanzi)
  }

  /** The recording of a reading, unless the user's own is there: that one stays. */
  const recordingOf = (r: Reading | null): Pick<AudioState, 'auto' | 'autoUrl'> =>
    own.current.ownAudio
      ? { auto: undefined, autoUrl: null }
      : r
        ? { auto: r.audio_url ? r.syllable : null, autoUrl: r.audio_url }
        : { auto: ch ? null : undefined, autoUrl: null }

  /** The saved hanzi again: every saved value is back. What was typed for the other one is kept for when it is typed again. */
  function bringBack(c: Character, d: DictionaryEntry | null) {
    const n = now.current
    const other = (k: Own) => !!chosenFor[k] && chosenFor[k] !== c.hanzi
    const mine = OWN.filter((k) => other(k) && !n.auto.includes(k))
    const s = start.current.form
    if (mine.length) {
      const none: Held = { form: EMPTY, guest: null, place: null, objects: [], asObject: false, objectName: null, audio: NO_AUDIO, gif: NO_GIF }
      held.current.set(owner, take(n, mine, none))
    }
    const follows = (k: 'keyword' | 'guest' | 'place') => other(k) || n.auto.includes(k)
    setForm((f) => ({
      ...f,
      pinyin: s.pinyin,
      tone: s.tone,
      ...(follows('keyword') ? { keyword: s.keyword } : {}),
      ...(other('scene') ? { scene: s.scene } : {}),
      ...(other('notes') ? { notes: s.notes } : {}),
      ...(other('source_url') ? { source_url: s.source_url } : {}),
    }))
    if (follows('guest')) setGuest(guestMatch(c.guest))
    if (follows('place')) setPlace(placeMatch(c.place))
    if (other('objects')) setObjects(objectMatches(c.objects))
    if (other('objectName')) {
      setAsObject(false)
      setObjectName(null)
    }
    setAudio((a) => (a.file && !other('audio') ? { ...NO_AUDIO, file: a.file } : NO_AUDIO))
    setGif((g) => (g.own && g.blob && !other('gif') ? g : savedGif(c)))
    setChosenMedia(gif.own === true && !!gif.blob && !other('gif'))
    setAuto([])
    setChosenFor((x) => Object.fromEntries(Object.entries(x).filter(([, h]) => h === c.hanzi)))
    asked.current++
    pinyinTouched.current = false
    pinyinChosen.current = !savedIs.current.pinyin
    setReading(readingOf(d, s.pinyin))
    setOwner(c.hanzi)
  }

  const isEmpty = (k: Own, v: Held) =>
    k === 'guest' || k === 'place'
      ? !v[k]
      : k === 'objects'
        ? !v.objects.length
        : k === 'objectName'
          ? !v.objectName?.trim()
          : k === 'audio'
            ? !v.audio.file
            : k === 'gif'
              ? !v.gif.own
              : !v.form[k].trim()
  /** `into` with these values of `from`. */
  const take = (from: Held, keys: Own[], into: Held): Held =>
    keys.reduce<Held>(
      (v, k) =>
        k === 'objectName'
          ? { ...v, asObject: from.asObject, objectName: from.objectName }
          : k === 'guest' || k === 'place' || k === 'objects' || k === 'audio' || k === 'gif'
            ? { ...v, [k]: from[k] }
            : { ...v, form: { ...v.form, [k]: from.form[k] } },
      into,
    )
  function putBack(v: Held, keys: Own[]) {
    const has = (k: Own) => keys.includes(k)
    setForm(
      (f) =>
        take(
          v,
          keys.filter((k) => k in f),
          { ...v, form: f },
        ).form,
    )
    if (has('guest')) setGuest(v.guest)
    if (has('place')) setPlace(v.place)
    if (has('objects')) setObjects(v.objects)
    if (has('objectName')) {
      setAsObject(v.asObject)
      setObjectName(v.objectName)
    }
    if (has('audio')) setAudio(v.audio)
    if (has('gif')) setGif(v.gif)
    setAuto((a) => a.filter((k) => !has(k as Own)))
  }

  /** The user's own values that were chosen for another hanzi than the one in the field. */
  const stayed =
    settling || hold || !glyph
      ? []
      : OWN.filter((k) => {
          if (!chosenFor[k] || chosenFor[k] === glyph || auto.includes(k)) return false
          return k === 'audio' ? ownAudio : k === 'gif' ? ownGif : k === 'objectName' ? asObject && !!objectName?.trim() : !isEmpty(k, now.current)
        })
  /** Clear: those values start from this hanzi too, filled in where there is something for them. Undo puts them back. */
  async function clearStayed() {
    const keys = stayed,
      was: Held = { form, guest, place, objects, asObject, objectName, audio, gif },
      wasFor = chosenFor,
      hanzi = glyph
    const has = (k: Own) => keys.includes(k)
    hanziInput.current?.focus()
    setForm((f) => ({ ...f, ...(has('scene') ? { scene: '' } : {}), ...(has('notes') ? { notes: '' } : {}), ...(has('source_url') ? { source_url: '' } : {}) }))
    if (has('objects')) setObjects([])
    if (has('objectName')) setObjectName(null)
    if (has('gif')) setGif(NO_GIF)
    if (has('audio')) {
      own.current = { ...own.current, ownAudio: false }
      setAudio({ ...NO_AUDIO, ...recordingOf(reading), remove: savedOwn })
    }
    fillIn({
      ...(has('keyword') ? { keyword: keywordOf(dict, reading) } : {}),
      ...(has('guest') ? { guest: null } : {}),
      ...(has('place') ? { place: null } : {}),
    })
    setChosenFor((c) => ({ ...c, ...Object.fromEntries(keys.map((k) => [k, hanzi])) }))
    showUndoToast(toastOf('cleared', hanzi), cleared(keys.map((k) => ownNames[k].name)), () => {
      if (shownGlyph.current !== hanzi) return // another hanzi since: these are not its values
      putBack(was, keys)
      setChosenFor((c) => ({ ...c, ...Object.fromEntries(keys.map((k) => [k, wasFor[k]])) }))
    })
    if (has('guest') || has('place')) suggestPalace(form.pinyin)
  }
  const shownGlyph = useRef(glyph)
  shownGlyph.current = glyph

  useEffect(() => {
    if (hold || ownGif || !isCharacter(glyph) || glyph === ch?.hanzi || (gif.state === 'ready' && gifOf.current === glyph)) return
    let live = true
    setGif({ blob: null, url: null, state: 'making' })
    strokeGifFor(glyph, strokeDataUrl(glyph))
      .then((blob) => {
        if (!live) return
        gifOf.current = glyph
        setGif(blob ? { blob, url: URL.createObjectURL(blob), state: 'ready' } : { blob: null, url: null, state: 'missing' })
      })
      .catch(() => live && setGif({ blob: null, url: null, state: 'missing' }))
    return () => {
      live = false
    }
  }, [glyph, hold, ownGif, ch?.hanzi]) // eslint-disable-line react-hooks/exhaustive-deps

  /** A reading the user chose: its pinyin, tone and recording, and the keyword, guest and place where they are not the user's own. */
  function chooseReading(r: Reading) {
    pinyinChosen.current = true
    pinyinFor.current = glyph
    pinyinTouched.current = false
    setChosenMedia(true)
    setReading(r)
    const keyword = keywordOf(dict, r)
    fillIn({ pinyin: r.pinyin, tone: String(r.tone), ...(free('keyword') && keyword ? { keyword } : {}) })
    suggestPalace(r.pinyin)
    setAudio((a) => ({ file: a.file, remove: a.remove && savedOwn, ...recordingOf(r) }))
  }

  // pinyin or tone changed by hand: the attached recording follows
  const reattach = async (pinyin: string, tone: string) => {
    if (!pinyin.trim() || !tone || own.current.ownAudio) return
    try {
      const r = await api.get<{ syllable: string | null; audio_url: string | null }>(`/api/recording?pinyin=${encodeURIComponent(pinyin.trim())}&tone=${tone}`)
      if (now.current.form.pinyin !== pinyin || now.current.form.tone !== tone || own.current.ownAudio) return // typed on since
      setAudio((a) => ({ file: a.file, remove: a.remove && savedOwn, auto: r.audio_url ? r.syllable : null, autoUrl: r.audio_url }))
    } catch {
      lost.current = true // keep as is
    }
  }

  /** The guest and the place follow the pinyin, where they are not the user's own; a syllable without one empties its field. */
  const suggestPalace = (pinyin: string) => {
    if (!isPinyinSyllable(pinyin.trim())) return Promise.resolve()
    const turn = ++asked.current
    return palaceOf(pinyin).then((p) => {
      if (!p) lost.current = true
      if (!p || turn !== asked.current) return
      fillIn({ ...(free('guest') ? { guest: p.guest } : {}), ...(free('place') ? { place: p.place } : {}) })
    })
  }

  const onPinyin = (e: React.ChangeEvent<HTMLInputElement>) => {
    pinyinTouched.current = pinyinChosen.current = true
    pinyinFor.current = glyph
    touched('pinyin')
    // tu3 -> tǔ while typing; the tone follows the tone mark (it can still be changed by hand afterwards)
    pinyinChange(e, (pinyin) =>
      setForm((f) => {
        const tone = toneFromPinyin(pinyin)
        return { ...f, pinyin, tone: tone ? String(tone) : f.tone }
      }),
    )
  }
  /** the pinyin or tone just typed: its recording, guest and place are not here yet */
  const [following, setFollowing] = useState(false)
  useEffect(() => {
    setFollowing(pinyinTouched.current)
    if (!pinyinTouched.current) return
    let live = true
    const t = window.setTimeout(() => {
      lost.current = false
      const d = now.current.dict,
        r = readingOf(d, form.pinyin)
      setReading(r)
      if (r && free('keyword')) fillIn({ keyword: keywordOf(d, r) })
      void Promise.all([reattach(form.pinyin, form.tone), suggestPalace(form.pinyin)]).then(() => {
        if (live) setFollowing(false)
      })
    }, 300)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [form.pinyin, form.tone]) // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------------ completeness
  const missing: string[] = []
  if (!glyph) missing.push('hanzi')
  if (!form.keyword.trim()) missing.push('keyword')
  if (!form.pinyin.trim()) missing.push('pinyin')
  if (!form.tone) missing.push('tone')
  if (!form.level.trim()) missing.push('level')
  if (!guest) missing.push('guest')
  if (!place) missing.push('place')
  if (place && form.tone && spot && !spot.named) missing.push('spot')
  if (objects.length === 0) missing.push('objects')
  /** what to do about each wrong field, under it once Save was pressed, or when the server has it as incomplete */
  const problemsNow = characterProblems(
    { ...form, guest: !!guest, place: !!place, objects: objects.length, spotNamed: place && form.tone && spot ? spot.named : null },
    L.lc,
    ch?.hanzi,
  )
  const fieldName = (f: string) =>
    ({ guest: L.lc('guest'), place: L.lc('place'), spot: `named ${L.lc('spot')}`, objects: `at least one ${L.lc('object')}` } as Record<string, string>)[f] ?? f
  const source = form.source_url.trim()
  // the one it came with stays as it is
  const sourceWrong = !!source && !isWebAddress(source) && source !== start.current.form.source_url.trim()
  const wrong = (f: CharacterField) => (tried || serverMissing.includes(f) ? problemsNow[f] : undefined)
  const invalid = (f: CharacterField) => !!wrong(f)
  /** class of a field: marked when missing (after Save) or filled in automatically */
  const fc = (...fs: CharacterField[]) => [fs.some(invalid) ? 'invalid' : '', fs.some((f) => auto.includes(f)) ? 'auto' : ''].filter(Boolean).join(' ')
  const autoNames: Record<string, string> = { keyword: 'keyword', pinyin: 'pinyin', tone: 'tone', level: 'level', guest: L.lc('guest'), place: L.lc('place') }

  const ownNames: Record<Own, { name: string; many?: boolean }> = {
    keyword: { name: 'keyword' },
    guest: { name: L.lc('guest') },
    place: { name: L.lc('place') },
    objects: { name: L.lc('objects'), many: true },
    objectName: { name: `${L.lc('object')} name` },
    scene: { name: L.lc('scene') },
    notes: { name: 'notes', many: true },
    source_url: { name: 'source link' },
    audio: { name: 'your recording' },
    gif: { name: 'your stroke GIF' },
  }

  // ------------------------------------------------------------------ save
  // fields filled in automatically are no change of the user's: they come with the hanzi or pinyin typed here
  const besides =
    (Object.keys(form) as (keyof Form)[]).some((k) => k !== 'hanzi' && !auto.includes(k) && form[k] !== start.current.form[k]) ||
    (!auto.includes('guest') && guest?.id !== start.current.guest) ||
    (!auto.includes('place') && place?.id !== start.current.place) ||
    objects.map((o) => o.id).join() !== start.current.objects.join() ||
    asObject ||
    !!audio.file ||
    audio.remove ||
    chosenMedia
  const changed = besides || form.hanzi !== start.current.form.hanzi
  /** then = 'next': an empty form for the next character; 'close': back to where the page was opened from. */
  const save = async (then: 'next' | 'close') => {
    if (saving) return
    if (taken) {
      goToKey(hanziInput.current)
      return
    }
    if (settling || !existing.known || following) {
      setErr('')
      wait(then)
      return
    } // the values of the hanzi or pinyin just typed are on their way
    if (Object.keys(problemsNow).length || sourceWrong) {
      setTried(true)
      setFailed((n) => n + 1)
      return
    }
    setErr('')
    setMsg('')
    setSaving(true)
    const body: Record<string, unknown> = {
      hanzi: glyph,
      keyword: form.keyword,
      pinyin: form.pinyin,
      tone: Number(form.tone),
      level: Number(form.level),
      scene: form.scene || null,
      notes: form.notes || null,
      source_url: form.source_url || null,
      guest_id: guest!.id,
      place_id: place!.id,
      object_ids: objects.map((o) => o.id),
    }
    if (asObject && !linkedObject && !willLink) {
      body.as_object = true
      if (objectNameTyped) body.object_name = objectNameTyped
    }
    if (reading) body.reading = reading.numbered
    else if (ch && (glyph !== ch.hanzi || form.pinyin !== start.current.form.pinyin)) body.reading = null
    if (ch && glyph !== ch.hanzi && !ownGif && gif.state !== 'ready') body.stroke_gif_path = null // never the strokes of the old hanzi
    if (audio.remove) body.audio_remove = true
    if (audio.auto !== undefined && !audio.file) body.audio_auto = audio.auto
    let saved: Character | null = null, // its recording and strokes come after it
      file = ''
    try {
      saved = id === null ? await api.post<Character>('/api/content/characters', body) : await api.put<Character>(`/api/content/characters/${id}`, body)
      file = 'The recording'
      if (audio.file) saved = (await uploadMedia('audio', { character_id: saved.id }, audio.file, audio.file.name)) as Character
      file = 'The stroke GIF'
      if (gif.blob && gif.state === 'ready') saved = (await uploadMedia('stroke', { character_id: saved.id }, gif.blob, gifName(saved.hanzi))) as Character
      setServerMissing([])
      setProblems([])
      setAuto([])
      try {
        window.localStorage?.setItem(LAST_LEVEL, String(saved.level))
      } catch {
        /* private mode */
      }
      showToast({
        id: toastOf('item', `characters/${saved.id}`),
        text: id === null ? added(itemTitle(saved.hanzi, saved.pinyin), saved.level) : savedText(itemTitle(saved.hanzi, saved.pinyin)),
        link: { label: 'Open', href: `#/characters/${saved.id}` },
      })
      if (!stillOpen()) return
      if (then === 'close') leave()
      else if (id === null) blank()
      else {
        release()
        replaceWith('/characters/new')
      }
    } catch (e) {
      const taken = stillOpen() && e instanceof ApiError && e.status === 409 && e.field === 'hanzi' && !!(await existing.check())
      if (!stillOpen()) {
        const item = itemTitle(glyph, form.pinyin),
          why = (e as Error).message
        showToast({ kind: 'error', text: saved ? notSaved.file(file, item, why) : notSaved.save(item, why) })
        return
      }
      if (taken) {
        goToKey(hanziInput.current)
        return
      }
      if (e instanceof ApiError) {
        setServerMissing(e.missing)
        setProblems(e.problems)
        if (e.missing.length) setFailed((n) => n + 1)
      }
      setErr((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const [deleting, setDeleting] = useState(false)
  /** typed in "Name this spot" and not kept yet */
  const [spotTyped, setSpotTyped] = useState('')
  const question = useLeaveQuestion()
  const { waiting, wait } = useWaitingSave<'next' | 'close'>({
    ready: !!taken || !(settling || !existing.known || following),
    lost: () => !taken && lost.current,
    hold: !!question[0],
    save: (then) => void save(then),
    giveUp: () => setErr(NOT_FILLED_IN),
  })
  const { leave, stillOpen, release, go, back, dialog } = useLeaveForm({
    list: '/library/characters',
    dirty: changed || waiting || !!spotTyped.trim(),
    busy: saving,
    question,
    onAsk: () => setDeleting(false),
    save: (another) => save(another ? 'next' : 'close'),
    unsaved: taken
      ? 'What you typed here has not been saved.'
      : id === null
        ? `${glyph || 'The new character'} has not been added yet.`
        : `What you changed in ${ch?.hanzi ?? 'this character'} is not saved.`,
  })

  // the HSK level of the hanzi in the field, unless it is the saved one
  const [hsk, setHsk] = useState<number | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    setHsk(undefined)
    if (glyph && glyph !== ch?.hanzi)
      api
        .get<{ hsk: number | null }>(`/api/hsk/characters/${encodeURIComponent(glyph)}`)
        .then((r) => {
          if (live) setHsk(r.hsk)
        })
        .catch(() => {})
    return () => {
      live = false
    }
  }, [glyph, ch?.hanzi])
  const reloadCards = () => {
    if (id !== null)
      api
        .get<Character>(`/api/content/characters/${id}`)
        .then((c) => setCh(c))
        .catch(() => {})
  }
  const allSuspended = !!ch && ch.cards.length > 0 && ch.cards.every((c) => c.suspended)
  const nameSpot = async (name: string) => {
    if (!place || !form.tone || !name.trim()) return
    await api.put(`/api/content/places/${place.id}/spots/${form.tone}`, { name })
    const r = await api.get<{ spot: ResolvedSpot }>(`/api/spot?place_id=${place.id}&tone=${form.tone}`)
    setSpot(r.spot)
  }

  const currentAudio = ch?.audio.filter(() => !audio.remove) ?? []

  // ------------------------------------------------------------------ the right-hand cards
  // the Audio card (ReadingRows.tsx): one row for each reading; the chosen one plays what the character has or will have. A pinyin that
  // is no reading of the dictionary has a row of its own, and so has a file added before there is any pinyin
  const savedFile = currentAudio.find((a) => a.source === 'user')
  const ownFile =
    audio.file?.name ??
    (audio.auto === undefined && savedFile
      ? savedFile.label ||
        savedFile.path
          .split('/')
          .at(-1)!
          .replace(/^[0-9a-f]{8}-/, '')
      : null)
  const fileUrl = useMemo(() => (audio.file ? URL.createObjectURL(audio.file) : null), [audio.file])
  useEffect(
    () => () => {
      if (fileUrl) URL.revokeObjectURL(fileUrl)
    },
    [fileUrl],
  )
  const playing = audio.file ? fileUrl : audio.auto !== undefined ? audio.autoUrl : (currentAudio[0]?.url ?? null)
  const readings = dict?.readings ?? []
  const typedPinyin = form.pinyin.trim()
  const ownRow = !reading && !settling && !taken && (!isCharacter(glyph) || looked === glyph) && (typedPinyin || playing) ? typedPinyin : null
  const choice = readings.length + (ownRow === null ? 0 : 1) > 1
  const addable =
    !playing && !audio.file
      ? (audio.removed ?? (reading?.audio_url ? { ...NO_AUDIO, auto: reading.syllable, autoUrl: reading.audio_url, remove: audio.remove } : null))
      : null
  const why = (pinyin: string, has: boolean) =>
    has
      ? 'The recording is removed'
      : dict && !dict.audio_installed
        ? 'The recordings are not installed. See Settings → Resources.'
        : `There is no recording of ${pinyin}`
  const removeFile = () => {
    touched('audio')
    if (audio.file && savedOwn && !audio.remove) {
      setAudio(NO_AUDIO)
      return
    } // back to the saved file: it goes only when it is removed itself
    own.current = { ...own.current, ownAudio: false }
    const saved = ch && !savedOwn && form.pinyin === start.current.form.pinyin && form.tone === start.current.form.tone && glyph === ch.hanzi
    setAudio(saved ? NO_AUDIO : { ...NO_AUDIO, ...recordingOf(reading), remove: savedOwn })
    if (!saved && !reading) void reattach(form.pinyin, form.tone)
  }
  const off = taken ? ' is-dimmed' : ''
  const audioCard = (
    <section className={`panel ed-right audio-card${off}`} inert={!!taken || undefined} aria-labelledby="sec-audio">
      <h2 id="sec-audio">Audio</h2>
      <div className="audio-body">
        {!glyph && <p className="muted tiny">Type a hanzi to look up its readings.</p>}
        {glyph && dict && !dict.dictionary_installed && (
          <p className="tiny muted">The dictionary is not installed: readings are not suggested. See Settings → Resources.</p>
        )}
        {glyph && dict && dict.dictionary_installed && dict.readings.length === 0 && <p className="tiny muted">No dictionary entry for {glyph}.</p>}
        {readings.length > 1 && (
          <p className="tiny muted">
            <span lang="zh-CN">{glyph}</span> has several readings. Choose the one in your {L.lc('scene')}.
          </p>
        )}
        {(readings.length > 0 || ownRow !== null) && (
          <ReadingList label="Readings" choice={choice}>
            {readings.map((r) => {
              const mine = reading?.numbered === r.numbered
              return (
                <ReadingRow
                  key={r.numbered}
                  pinyin={r.pinyin}
                  gloss={r.short_gloss}
                  chosen={mine}
                  audio={mine ? playing : r.audio_url}
                  file={mine ? ownFile : null}
                  why={why(r.pinyin, mine && !!addable)}
                  onUse={choice ? () => chooseReading(r) : undefined}
                />
              )
            })}
            {ownRow !== null && (
              <ReadingRow
                pinyin={ownRow}
                gloss={null}
                chosen
                audio={playing}
                file={ownFile}
                why={why(ownRow, !!addable)}
                onUse={choice ? () => {} : undefined}
              />
            )}
          </ReadingList>
        )}
        <div className="button-row">
          <label className="btn small file-btn">
            {playing || addable ? 'Use my own file…' : ADD_FILE}
            <input
              type="file"
              accept="audio/*"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = '' // the same file again is a change too
                if (f) {
                  touched('audio')
                  setAudio((a) => ({ autoUrl: null, file: f, remove: a.remove && savedOwn }))
                }
              }}
            />
          </label>
          {ownFile ? (
            <button type="button" className="btn small ghost" onClick={removeFile}>
              Remove my file
            </button>
          ) : playing ? (
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setAudio((a) => ({ auto: null, autoUrl: null, file: null, remove: true, removed: a }))}
            >
              Remove the recording
            </button>
          ) : (
            addable && (
              <button type="button" className="btn small ghost" onClick={() => setAudio(addable)}>
                Add the recording again
              </button>
            )
          )}
        </div>
      </div>
    </section>
  )
  const gifCard = (
    <section className={`panel ed-right${off}`} inert={!!taken || undefined} aria-labelledby="sec-gif">
      <h2 id="sec-gif">Stroke GIF</h2>
      {/* 200 × 200 in the same frame as every stroke box (radius, hairline); a GIF's own paper stays inside it */}
      <div className="stroke-frame">
        {gif.url ? (
          <GifPlayer key={gif.url} src={gif.url} file={gif.blob} autoplay loop size={200} label={`Stroke order of ${glyph || ch?.hanzi}`} />
        ) : (
          <span className="muted tiny stroke-frame-note">
            {taken ? '' : gif.state === 'making' ? 'Making the stroke-order GIF…' : glyph ? '' : 'Type a hanzi to make its stroke-order GIF.'}
          </span>
        )}
      </div>
      {gif.state === 'missing' && (
        <p className="tiny muted">
          No stroke data for {glyph}
          {dict && !dict.strokes_installed ? ' (stroke data not installed: Settings → Resources)' : ''}. You can upload a GIF.
        </p>
      )}
      <div className="button-row card-actions">
        {glyph && gif.state === 'existing' && (
          <button
            className="btn small"
            onClick={() => {
              setGif({ blob: null, url: null, state: 'making' })
              setChosenMedia(true)
              strokeGifFor(glyph).then((blob) =>
                setGif(blob ? { blob, url: URL.createObjectURL(blob), state: 'ready' } : { blob: null, url: ch?.stroke_gif_url ?? null, state: 'existing' }),
              )
            }}
          >
            Regenerate
          </button>
        )}
        <label className="btn small file-btn">
          Upload a GIF…
          <input
            type="file"
            accept="image/gif"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) {
                touched('gif')
                setGif({ blob: f, url: URL.createObjectURL(f), state: 'ready', own: true })
                setChosenMedia(true)
              }
            }}
          />
        </label>
      </div>
    </section>
  )
  const cardsPanel = ch ? (
    <section className="panel ed-right cards-tile" aria-labelledby="sec-cards">
      <h2 id="sec-cards">Cards</h2>
      <CardRows cards={ch.cards} of={ch.hanzi} onChange={reloadCards} />
    </section>
  ) : (
    <div className="ed-right" aria-hidden="true" />
  )

  if (failure && !ch) return <ErrorPage error={failure} retry={load} gone={{ what: 'character', list: 'Characters', href: '/library/characters' }} />
  // under the row of the Hanzi field; where that row is one field a line, right under the field itself
  const takenCard = taken && (
    <ExistingCard
      id="hanzi-taken"
      entity="characters"
      item={taken}
      onAction={() => go(() => (id === null ? replaceWith : navigate)(`/characters/${taken.id}`), besides)}
    />
  )
  return (
    <div className="page editor-page" ref={pageRoot}>
      <header className="edit-head">
        {back}
        <div className="editor-head">
          <h1>
            {id === null ? (
              'New character'
            ) : (
              <>
                {'Edit '}
                <span className="title-glyph" lang="zh-CN">
                  {ch?.hanzi}
                </span>
              </>
            )}
          </h1>
        </div>
      </header>
      {problems.length > 0 && (
        <div className="callout">
          <b>This character needs attention.</b>
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {/* one grid, rows of paired cards (Character | Audio, Memory palace | Stroke GIF, Notes | Cards) that start
          and end at the same y; below 1100 px the right-hand cards go under the left-hand ones */}
      <div className="editor-grid">
        {ch && <LevelLine level={ch.level} hsk={(glyph && glyph !== ch.hanzi ? hsk : ch.hsk) ?? null} className="ed-left" />}
        <section className="form-section ed-left" aria-labelledby="sec-character">
          <h2 id="sec-character">Character</h2>
          <StayedNote names={stayed.map((k) => ownNames[k])} hanzi={[...new Set(stayed.map((k) => chosenFor[k]!))]} onClear={clearStayed} />
          {auto.length > 0 && !taken && (
            <p className="auto-hint" role="status">
              {filledNote(auto.map((k) => autoNames[k] ?? k))}
            </p>
          )}
          <div className="field-row hanzi-row">
            <Field
              label="Hanzi"
              className={taken ? 'invalid' : fc('hanzi')}
              error={wrong('hanzi')}
              errorId={taken ? 'hanzi-taken' : undefined}
              hint={id === null && hsk !== undefined ? hskLabel(hsk) : undefined}
            >
              <input
                ref={hanziInput}
                className="hanzi-input"
                lang="zh-CN"
                value={form.hanzi}
                onChange={set('hanzi')}
                aria-invalid={!!taken || invalid('hanzi') || undefined}
                autoFocus={id === null}
              />
            </Field>
            {stacked && takenCard}
            <Field
              label="Keyword"
              off={!!taken}
              className={fc('keyword')}
              error={wrong('keyword')}
              hint={reading?.short_gloss ? `Dictionary: ${reading.short_gloss}` : undefined}
            >
              <input value={form.keyword} onChange={set('keyword')} aria-invalid={invalid('keyword') || undefined} />
            </Field>
          </div>
          {!stacked && takenCard}
          <div className={`field-row reading-row${off}`} inert={!!taken || undefined}>
            <Field
              label="Pinyin"
              className={fc('pinyin')}
              error={wrong('pinyin')}
              hint={wrong('pinyin') ? undefined : `With tone marks, e.g. ${reading?.pinyin ?? 'gān'}`}
            >
              <input value={form.pinyin} onChange={onPinyin} aria-invalid={invalid('pinyin') || undefined} placeholder="tǔ or tu3" />
            </Field>
            <Field label="Tone" className={fc('tone')} error={wrong('tone')}>
              <Select
                value={form.tone}
                options={TONE_OPTIONS}
                invalid={invalid('tone')}
                onChange={(tone) => {
                  pinyinTouched.current = pinyinChosen.current = true
                  pinyinFor.current = glyph
                  touched('tone')
                  setForm((f) => ({ ...f, tone }))
                }}
              />
            </Field>
            <Field label="Level" className={fc('level')} error={wrong('level')}>
              <input
                inputMode="numeric"
                value={form.level}
                onChange={(e) => {
                  touched('level')
                  setForm((f) => ({ ...f, level: e.target.value.replace(/\D/g, '') }))
                }}
                aria-invalid={invalid('level') || undefined}
              />
            </Field>
          </div>
          {!!ch?.other_readings?.length && (
            <div className="field-cards" aria-labelledby="sec-readings" role="group">
              <h3 id="sec-readings" className="field-label">
                Other readings
              </h3>
              <OtherReadings readings={ch.other_readings} />
            </div>
          )}
        </section>

        {audioCard}

        <section className={`form-section ed-left${off}`} inert={!!taken || undefined} aria-labelledby="sec-palace">
          <h2 id="sec-palace">Memory palace</h2>
          <div className="field-row two">
            <Field as="div" label={L.t('guest')} className={fc('guest')} error={wrong('guest')}>
              <EntityPicker
                type="guest"
                value={guest}
                onChange={(m) => {
                  touched('guest')
                  setGuest(m)
                }}
                invalid={invalid('guest')}
                level={form.level}
              />
            </Field>
            <Field as="div" label={L.t('place')} className={fc('place')} error={wrong('place')}>
              <EntityPicker
                type="place"
                value={place}
                onChange={(m) => {
                  touched('place')
                  setPlace(m)
                }}
                invalid={invalid('place')}
                level={form.level}
              />
            </Field>
          </div>
          {/* always there, at a reserved height: picking a place or a tone never moves the form */}
          <div className="spot-preview" aria-live="polite">
            <span className="spot-label">{L.t('spot')}</span>
            {place && form.tone && spot ? (
              spot.named ? (
                <>
                  <Tipped className="spot-line" tip={whenCut()}>
                    {spot.name}, {toneName(spot.tone)}
                  </Tipped>
                  <a className="btn ghost small spot-edit" href={`#/places/${place.id}`}>
                    Edit
                  </a>
                </>
              ) : (
                <SpotNamer label={`Not named yet (${toneName(spot.tone)} in ${place.key})`} onSave={nameSpot} onTyped={setSpotTyped} error={wrong('spot')} />
              )
            ) : (
              <span className="spot-line muted">{place ? 'Choose the tone to see it' : `Choose a ${L.lc('place')} to see it`}</span>
            )}
          </div>
          <Field
            as="div"
            label={L.t('objects')}
            className={invalid('objects') ? 'invalid' : undefined}
            error={wrong('objects')}
            hint={`Order is the position in the ${L.lc('scene')}. Backspace removes the last ${L.lc('object')}.`}
          >
            <ObjectTokens
              value={objects}
              onChange={(o) => {
                touched('objects')
                setObjects(o)
              }}
              invalid={invalid('objects')}
              level={form.level}
            />
          </Field>
          {linkedObject ? (
            <LinkRow
              objectId={linkedObject.id}
              glyph={linkedObject.glyph}
              name={linkedObject.meaning ?? linkedObject.glyph}
              onChange={(linked) => {
                if (shown.current !== linkedTo) return // Undo after another character was opened here
                setAsObject(false)
                setCh((c) => c && { ...c, linked_object: linked ? linkedObject : null })
              }}
            >
              Also {withArticle(L.lc('object'))}: <a href={`#/library/objects?open=${linkedObject.id}`}>{linkedObject.meaning ?? linkedObject.glyph}</a>
            </LinkRow>
          ) : willLink ? (
            <p className="link-row">
              <span>
                Also {withArticle(L.lc('object'))}: {sameGlyph!.meaning ?? sameGlyph!.glyph}, linked on Save.
              </span>
            </p>
          ) : (
            <Checkbox checked={asObject} onChange={setAsObject}>
              Also use as {withArticle(L.lc('object'))}
            </Checkbox>
          )}
          {asObject && !linkedObject && !willLink && (
            <Field
              label={`${L.t('object')} name`}
              hint={sameGlyph ? `The ${L.lc('object')} ${sameGlyph.glyph} exists already: it is linked on Save and keeps its card.` : undefined}
            >
              <input
                value={objectName ?? ''}
                onChange={(e) => {
                  touched('objectName')
                  setObjectName(e.target.value)
                }}
                placeholder={objectNamePlaceholder}
              />
            </Field>
          )}
          <Field label={L.t('scene')} optional>
            <SceneField
              value={form.scene}
              onChange={(scene) => {
                touched('scene')
                setForm((f) => ({ ...f, scene }))
              }}
              names={sceneNames(guest, place, objects, form.keyword)}
            />
          </Field>
        </section>

        {gifCard}

        <section className={`form-section ed-left${off}`} inert={!!taken || undefined} aria-labelledby="sec-level">
          <h2 id="sec-level">Notes and source</h2>
          <Field label="Notes" optional>
            <textarea rows={2} value={form.notes} onChange={set('notes')} />
          </Field>
          <Field label="Source link" optional className={tried && sourceWrong ? 'invalid' : ''} error={tried && sourceWrong ? NO_WEB_ADDRESS : undefined}>
            <input value={form.source_url} onChange={set('source_url')} placeholder="https://…" />
          </Field>
        </section>

        {cardsPanel}
        <div className="editor-foot">
          {/* after a failed Save each field says it itself */}
          {missing.length > 0 && !tried && !taken && (
            <p className="missing quiet" role="status">
              Still to fill in: {missing.map(fieldName).join(', ')}.
            </p>
          )}
          {err && <p className="error">{err}</p>}
          {msg && (
            <p className="ok" role="status">
              {msg}
            </p>
          )}
          <PageFoot onDelete={ch ? () => setDeleting(true) : undefined} save={{ disabled: saving, onClick: () => save('close') }}>
            <button type="button" className="btn" disabled={saving} aria-keyshortcuts="Control+Shift+Enter" onClick={() => save('next')}>
              <span className="key-label">Save and add next</span>
              <kbd aria-hidden="true">{KEY_SUBMIT_ANOTHER}</kbd>
            </button>
          </PageFoot>
        </div>
      </div>
      {dialog}
      <Presence>
        {deleting && ch && (
          <DeleteDialog
            what={ch.hanzi}
            keyText={ch.hanzi}
            suspended={allSuspended}
            linked={linkedObject}
            onClose={() => setDeleting(false)}
            onSuspend={() => suspendItem('characters', ch.id, true, itemTitle(ch.hanzi, ch.pinyin), reloadCards)}
            onDelete={async (withObject) => {
              await api.del(`/api/content/characters/${ch.id}?with_object=${withObject}`)
              showToast({ id: toastOf('item', `characters/${ch.id}`), text: deleted(itemTitle(ch.hanzi, ch.pinyin)) })
              forgetPeeked('character', ch.id)
              leave()
            }}
          />
        )}
      </Presence>
    </div>
  )
}

function SpotNamer({ label, onSave, onTyped, error }: { label: string; onSave: (name: string) => void; onTyped: (name: string) => void; error?: string }) {
  const L = useLabels()
  const [v, setV] = useState('')
  useEffect(() => {
    onTyped(v)
    return () => onTyped('')
  }, [v, onTyped])
  const root = useRef<HTMLSpanElement>(null)
  const { wrong, check } = useTried(root, { name: v.trim() ? undefined : `Name the ${L.lc('spot')}` })
  // a name typed but not kept yet: once the form was refused for it, how to keep it
  const say = v.trim() ? (error ? 'Press Save name to keep it' : undefined) : (error ?? wrong('name'))
  const errId = useId()
  const save = () => {
    if (check()) onSave(v)
  }
  return (
    <span className="spot-namer" ref={root}>
      <span className="warn-text">{label}.</span>
      <input
        aria-label="Name this spot"
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder="Name it…"
        aria-invalid={say ? true : undefined}
        aria-describedby={say ? errId : undefined}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            save()
          }
        }}
      />
      <button type="button" className="btn small" onClick={save}>
        Save name
      </button>
      {say && (
        <span className="field-error" id={errId} role="alert">
          {say}
        </span>
      )}
    </span>
  )
}
