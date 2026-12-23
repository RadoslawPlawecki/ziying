import Select, { TONE_OPTIONS } from '../components/Select'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  api, ApiError, type Character, type DictionaryEntry, type Match, type Reading, type ResolvedSpot,
} from '../api'
import { navigate } from '../App'
import { replaceWith } from '../entry'
import { KEY_SUBMIT, KEY_SUBMIT_ANOTHER } from '../keys'
import { toneName } from '../components/Details'
import GifPlayer from '../components/GifPlayer'
import Icon from '../components/Icon'
import { useLeaveForm } from '../components/LeaveForm'
import { characterAdded } from '../components/Peek'
import { showToast } from '../components/Toast'
import HistoryModal from '../components/History'
import Field from '../components/Field'
import { useGlyphMatches } from '../components/ObjectLink'
import { DeleteDialog, DeleteMenuItem, MoreMenu, SuspendButton, suspendCard, suspendItem } from '../components/ItemActions'
import { EntityPicker, guestMatch, objectMatches, ObjectTokens, placeMatch } from '../components/Pickers'
import { filledNote, formatDateTime, withArticle } from '../format'
import { markSyllable, pinyinChange, toneFromPinyin } from '../pinyinInput'
import { gifName, strokeGifFor, uploadMedia } from '../media'
import { useLabels } from '../settings'
import { strokeDataUrl } from '../strokes'
import { Presence } from '../components/Presence'
import Checkbox from '../components/Checkbox'
import { invalidFields } from '../components/invalidFields'


interface Form {
  hanzi: string; keyword: string; pinyin: string; tone: string; level: string; order: string; scene: string; notes: string; source_url: string
}
const EMPTY: Form = { hanzi: '', keyword: '', pinyin: '', tone: '', level: '', order: '', scene: '', notes: '', source_url: '' }
const LAST_LEVEL = 'ziying-last-level'
/** A new character starts at the level of the last one saved. */
const lastLevel = () => { try { return window.localStorage?.getItem(LAST_LEVEL) ?? '' } catch { return '' } }
/** The keyword suggested by the dictionary: its first meaning ('earth; soil' -> 'earth'). */
const firstMeaning = (gloss: string) => {
  const parts = gloss.split(/[;/]/).map((x) => x.replace(/\(.*?\)/g, '').trim()).filter(Boolean)
  // skip proper names ('Tu ethnic group'), surnames and cross-references
  const plain = parts.find((x) => !/^[A-Z]/.test(x) && !/surname|variant of|used in|^see |^CL:/i.test(x))
  return (plain ?? parts[0] ?? '').split(',')[0].trim()
}

/** The audio this character will have after saving. */
interface AudioState {
  /** a syllable recording to attach on save (undefined: leave the audio as it is) */
  auto?: string | null
  autoUrl: string | null
  /** your own file, uploaded after saving */
  file: File | null
  remove: boolean
  note: string
}

/** `prefill`: a hanzi to start a new character with ("Create character card" from a word). */
export default function CharacterEditor({ id, prefill }: { id: number | null; prefill?: string }) {
  const L = useLabels()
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
  const [reading, setReading] = useState<Reading | null>(null)
  const [audio, setAudio] = useState<AudioState>({ autoUrl: null, file: null, remove: false, note: '' })
  const [gif, setGif] = useState<{ blob: Blob | null; url: string | null; state: 'none' | 'making' | 'ready' | 'missing' | 'existing' }>({ blob: null, url: null, state: 'none' })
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
  useEffect(() => { if (failed) invalidFields(pageRoot.current) }, [failed])
  /** fields filled in automatically and not touched since: shown so they get checked */
  const [auto, setAuto] = useState<string[]>([])
  const [history, setHistory] = useState<number | null>(null)
  const pinyinTouched = useRef(false)
  const guestRef = useRef<Match | null>(null)
  const placeRef = useRef<Match | null>(null)
  guestRef.current = guest
  placeRef.current = place
  const loadedHanzi = useRef<string | null>(null)
  /** what the form held before anything was changed, to know whether leaving loses something */
  const start = useRef<{ form: Form; guest?: number; place?: number; objects: number[]; asObject: boolean }>({ form: EMPTY, objects: [], asObject: false })
  /** a reading or a GIF chosen here (not the automatic ones) */
  const [chosenMedia, setChosenMedia] = useState(false)

  // ------------------------------------------------------------------ load
  const fill = useCallback((c: Character) => {
    setCh(c)
    loadedHanzi.current = c.hanzi
    const loaded: Form = {
      hanzi: c.hanzi, keyword: c.keyword ?? '', pinyin: c.pinyin ?? '', tone: c.tone ? String(c.tone) : '', level: String(c.level),
      order: c.lesson_order != null ? String(c.lesson_order) : '', scene: c.scene ?? '', notes: c.notes ?? '', source_url: c.source_url ?? '',
    }
    setForm(loaded)
    start.current = { form: loaded, guest: c.guest?.id, place: c.place?.id, objects: c.objects.map((o) => o.id), asObject: !!c.linked_object }
    setChosenMedia(false)
    setGuest(guestMatch(c.guest))
    setPlace(placeMatch(c.place))
    setObjects(objectMatches(c.objects))
    setAsObject(!!c.linked_object)
    setObjectName(null)
    setSpot(c.spot)
    setAudio({ autoUrl: null, file: null, remove: false, note: '' })
    setGif(c.stroke_gif_url ? { blob: null, url: c.stroke_gif_url, state: 'existing' } : { blob: null, url: null, state: 'none' })
    setServerMissing(c.missing)
    setProblems(c.problems)
    setTried(false)
    pinyinTouched.current = false
  }, [])

  const hanziInput = useRef<HTMLInputElement>(null)
  /** An empty form for the next character (keeps the level of the last one saved). */
  const blank = useCallback((hanzi = '') => {
    setCh(null)
    const empty = { ...EMPTY, hanzi, level: lastLevel() }
    setForm(empty)
    start.current = { form: empty, objects: [], asObject: false }
    setChosenMedia(false)
    setAuto(lastLevel() ? ['level'] : [])
    setGuest(null); setPlace(null); setObjects([]); setSpot(null)
    setAsObject(false); setObjectName(null)
    setDict(null); setReading(null)
    setAudio({ autoUrl: null, file: null, remove: false, note: '' })
    setGif({ blob: null, url: null, state: 'none' })
    setServerMissing([]); setProblems([]); setErr(''); setMsg('')
    setTried(false)
    pinyinTouched.current = false
    loadedHanzi.current = null
    window.setTimeout(() => hanziInput.current?.focus(), 0)
  }, [])

  useEffect(() => {
    if (id === null) {
      blank(prefill)
      return
    }
    api.get<Character>(`/api/content/characters/${id}`).then(fill).catch((e) => setErr(e.message))
  }, [id, fill, blank, prefill])

  const touched = (k: string) => setAuto((a) => (a.includes(k) ? a.filter((x) => x !== k) : a))
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    touched(k)
    setForm((f) => ({ ...f, [k]: e.target.value }))
  }

  // ------------------------------------------------------------------ live spot preview
  useEffect(() => {
    if (!place || !form.tone) { setSpot(null); return }
    api.get<{ spot: ResolvedSpot }>(`/api/spot?place_id=${place.id}&tone=${form.tone}`).then((r) => setSpot(r.spot)).catch(() => {})
  }, [place, form.tone])

  // ------------------------------------------------------------------ dictionary, audio and GIF as the hanzi is typed
  const glyph = [...form.hanzi.trim()].length === 1 ? form.hanzi.trim() : ''
  const linkedObject = ch?.linked_object ?? null
  const sameGlyph = useGlyphMatches(linkedObject ? '' : glyph)?.object ?? null
  // the name field is empty with the name it gets as its placeholder: the object's own while it has one, else the
  // keyword; left empty it takes that one on Save (save_linked_object), a name typed here replaces it
  const objectNamePlaceholder = (linkedObject ?? sameGlyph)?.meaning ?? form.keyword
  const objectNameTyped = objectName?.trim() ?? ''
  const isNewGlyph = glyph !== '' && glyph !== loadedHanzi.current

  useEffect(() => {
    setDict(null)
    setReading(null)
    if (!glyph) return
    let live = true
    const t = window.setTimeout(() => {
      api.get<DictionaryEntry>(`/api/dictionary/${encodeURIComponent(glyph)}`).then((d) => {
        if (!live) return
        setDict(d)
        if (!isNewGlyph) {
          const r = d.readings.find((x) => x.pinyin === form.pinyin)
          setReading(r ?? null)
          return
        }
        if (d.readings.length === 1) chooseReading(d.readings[0], true)
        else if (d.readings.length > 1) setAudio((a) => ({ ...a, auto: undefined, autoUrl: null, note: '' }))
      }).catch(() => {})
    }, 250)
    return () => { live = false; window.clearTimeout(t) }
  }, [glyph]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!glyph || !isNewGlyph) return
    let live = true
    setGif({ blob: null, url: null, state: 'making' })
    strokeGifFor(glyph, strokeDataUrl(glyph)).then((blob) => {
      if (!live) return
      setGif(blob ? { blob, url: URL.createObjectURL(blob), state: 'ready' } : { blob: null, url: null, state: 'missing' })
    }).catch(() => live && setGif({ blob: null, url: null, state: 'missing' }))
    return () => { live = false }
  }, [glyph, isNewGlyph])

  /** A reading from the dictionary: fills pinyin and tone (as a suggestion) and attaches its recording. */
  function chooseReading(r: Reading, single = false) {
    setReading(r)
    const keep = single && form.pinyin && pinyinTouched.current
    const meaning = firstMeaning(r.gloss || r.short_gloss || '')
    setForm((f) => ({
      ...f,
      ...(keep ? {} : { pinyin: r.pinyin, tone: String(r.tone) }),
      ...(!f.keyword.trim() && meaning ? { keyword: meaning } : {}),
    }))
    setAuto((a) => [...new Set([...a, ...(keep ? [] : ['pinyin', 'tone']), ...(!form.keyword.trim() && meaning ? ['keyword'] : [])])])
    if (!keep) suggestPalace(r.pinyin)
    setAudio((a) => ({
      ...a, auto: r.audio_url ? r.syllable : undefined, autoUrl: r.audio_url, remove: false,
      note: r.audio_url ? '' : `No recording for ${r.numbered}.`,
    }))
  }

  // pinyin or tone changed by hand: the attached recording follows
  const reattach = useCallback(async (pinyin: string, tone: string) => {
    if (!pinyin.trim() || !tone) return
    const hasOwn = (ch?.audio.some((a) => a.source === 'user') && !audio.remove) || audio.file
    if (hasOwn) return
    try {
      const r = await api.get<{ syllable: string | null; audio_url: string | null }>(
        `/api/recording?pinyin=${encodeURIComponent(pinyin.trim())}&tone=${tone}`)
      setAudio((a) => ({ ...a, auto: r.audio_url ? r.syllable : null, autoUrl: r.audio_url, note: r.audio_url ? '' : 'No recording for this syllable.' }))
    } catch { /* keep as is */ }
  }, [ch, audio.remove, audio.file])

  /** The existing guest and place this syllable points to, for the empty pickers. */
  const suggestPalace = (pinyin: string) => {
    if (!pinyin.trim()) return
    api.get<{ guest: Parameters<typeof guestMatch>[0]; place: Parameters<typeof placeMatch>[0] }>(
      `/api/suggest/palace?pinyin=${encodeURIComponent(pinyin.trim())}`,
    ).then((r) => {
      const filled: string[] = []
      if (r.guest && !guestRef.current) { setGuest(guestMatch(r.guest)); filled.push('guest') }
      if (r.place && !placeRef.current) { setPlace(placeMatch(r.place)); filled.push('place') }
      if (filled.length) setAuto((a) => [...new Set([...a, ...filled])])
    }).catch(() => {})
  }

  const onPinyin = (e: React.ChangeEvent<HTMLInputElement>) => {
    pinyinTouched.current = true
    touched('pinyin')
    // tu3 -> tǔ while typing; the tone follows the tone mark (it can still be changed by hand afterwards)
    pinyinChange(e, (pinyin) => setForm((f) => {
      const tone = toneFromPinyin(pinyin)
      return { ...f, pinyin, tone: tone ? String(tone) : f.tone }
    }))
  }
  useEffect(() => {
    if (!pinyinTouched.current) return
    const t = window.setTimeout(() => { reattach(form.pinyin, form.tone); suggestPalace(form.pinyin) }, 300)
    return () => window.clearTimeout(t)
  }, [form.pinyin, form.tone, reattach])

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
  const fieldName = (f: string) => ({ guest: L.lc('guest'), place: L.lc('place'), spot: `named ${L.lc('spot')}`, objects: `at least one ${L.lc('object')}` } as Record<string, string>)[f] ?? f
  const invalid = (f: string) => (tried && missing.includes(f)) || serverMissing.includes(f)
  /** class of a field: marked when missing (after Save) or filled in automatically */
  const fc = (...fs: string[]) => [fs.some(invalid) ? 'invalid' : '', fs.some((f) => auto.includes(f)) ? 'auto' : ''].filter(Boolean).join(' ')
  const autoNames: Record<string, string> = { keyword: 'keyword', pinyin: 'pinyin', tone: 'tone', level: 'level', guest: L.lc('guest'), place: L.lc('place') }

  // ------------------------------------------------------------------ save
  // fields filled in automatically are no change of the user's: they come with the hanzi or pinyin typed here
  const changed = (Object.keys(form) as (keyof Form)[]).some((k) => !auto.includes(k) && form[k] !== start.current.form[k])
    || (!auto.includes('guest') && guest?.id !== start.current.guest) || (!auto.includes('place') && place?.id !== start.current.place)
    || objects.map((o) => o.id).join() !== start.current.objects.join()
    || asObject !== start.current.asObject || (asObject && objectNameTyped !== '')
    || !!audio.file || audio.remove || chosenMedia
  /** then = 'next': an empty form for the next character; 'close': back to where the page was opened from. */
  const save = async (then: 'next' | 'close') => {
    if (saving) return
    if (missing.length) { setTried(true); setFailed((n) => n + 1); return }
    setErr(''); setMsg(''); setSaving(true)
    const body: Record<string, unknown> = {
      hanzi: glyph, keyword: form.keyword, pinyin: form.pinyin, tone: Number(form.tone), level: Number(form.level),
      order: form.order ? Number(form.order) : null, scene: form.scene || null, notes: form.notes || null, source_url: form.source_url || null,
      guest_id: guest!.id, place_id: place!.id, object_ids: objects.map((o) => o.id),
    }
    if (asObject) { body.as_object = true; if (objectNameTyped) body.object_name = objectNameTyped }
    else if (start.current.asObject) body.as_object = false // unticked: the object is unlinked and stays
    if (reading) body.reading = reading.numbered
    if (audio.remove) body.audio_remove = true
    if (audio.auto !== undefined && !audio.file) body.audio_auto = audio.auto
    try {
      let saved = id === null
        ? await api.post<Character>('/api/content/characters', body)
        : await api.put<Character>(`/api/content/characters/${id}`, body)
      if (audio.file) saved = await uploadMedia('audio', { character_id: saved.id }, audio.file, audio.file.name)
      if (gif.blob && (gif.state === 'ready')) saved = await uploadMedia('stroke', { character_id: saved.id }, gif.blob, gifName(saved.hanzi))
      if (id === null) characterAdded(saved.id, saved.hanzi)
      setServerMissing([])
      setProblems([])
      setAuto([])
      try { window.localStorage?.setItem(LAST_LEVEL, String(saved.level)) } catch { /* private mode */ }
      showToast({ ...savedMessage(saved, id === null), link: { label: 'Open', href: `#/characters/${saved.id}` } })
      if (then === 'close') leave()
      else if (id === null) blank()
      else replaceWith('/characters/new')
    } catch (e) {
      if (e instanceof ApiError) { setServerMissing(e.missing); setProblems(e.problems); if (e.missing.length) setFailed((n) => n + 1) }
      setErr((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const { leave, back, dialog } = useLeaveForm({
    list: '/library/characters', dirty: changed, busy: saving, save: (another) => save(another ? 'next' : 'close'),
    unsaved: id === null ? `${glyph || 'The new character'} has not been added yet.` : `What you changed in ${ch?.hanzi ?? 'this character'} is not saved.`,
  })

  const [deleting, setDeleting] = useState(false)
  const reloadCards = () => { if (id !== null) api.get<Character>(`/api/content/characters/${id}`).then((c) => setCh(c)) }
  const allSuspended = !!ch && ch.cards.length > 0 && ch.cards.every((c) => c.suspended)
  const suspend = (cardId: number, s: boolean, kind: string) => suspendCard(cardId, s, `${kind} card of ${ch?.hanzi ?? ''}`, reloadCards)
  const nameSpot = async (name: string) => {
    if (!place || !form.tone || !name.trim()) return
    await api.put(`/api/content/places/${place.id}/spots/${form.tone}`, { name })
    const r = await api.get<{ spot: ResolvedSpot }>(`/api/spot?place_id=${place.id}&tone=${form.tone}`)
    setSpot(r.spot)
  }

  const currentAudio = ch?.audio.filter(() => !audio.remove) ?? []
  const playing = audio.autoUrl ?? (audio.file ? null : currentAudio[0]?.url ?? null)


  // ------------------------------------------------------------------ the right-hand cards
  const chosenRow = (r: Reading) => reading?.numbered === r.numbered
  // the Audio card (the readings, then what is attached, then the file buttons), every row in one grid of equal
  // 56 px rows: play 32 | pinyin 56 | meaning (two lines at most) | action 104, where Use and Chosen are boxes of
  // one size (Chosen: the selected state, not a button); the recording says what it is in the meaning column,
  // its state on a second, muted line, and has no action
  const recordingState = audio.file || (audio.autoUrl && (id === null || audio.auto !== undefined)) ? 'Added when you save' : 'Attached'
  const recordingName = audio.file ? 'Your file' : currentAudio[0]?.source === 'user' && !audio.autoUrl ? 'Your recording' : 'Recording'
  // the attached recording is the chosen reading's syllable: the chosen row, outlined, says so (and its state); a
  // row of its own only for the user's own file, or when no row of the list stands for it
  const ownFile = Boolean(audio.file) || (currentAudio[0]?.source === 'user' && !audio.autoUrl)
  const inList = !ownFile && Boolean(playing) && (dict?.readings.length ?? 0) > 1 && Boolean(dict?.readings.some(chosenRow))
  const audioCard = (
    <section className="panel ed-right audio-card" aria-labelledby="sec-audio">
      <h2 id="sec-audio">Audio</h2>
      {!glyph && <p className="muted tiny">Type a hanzi to look up its readings.</p>}
      {glyph && dict && !dict.dictionary_installed && (
        <p className="tiny muted">The dictionary is not installed: readings are not suggested. See Settings → Resources.</p>
      )}
      {glyph && dict && dict.dictionary_installed && dict.readings.length === 0 && <p className="tiny muted">No dictionary entry for {glyph}.</p>}
      {dict && dict.readings.length > 1 && (
        <div className="readings">
          <p className="tiny">{glyph} has several readings (多音字). Choose one:</p>
          {dict.readings.map((r) => (
            <div key={r.numbered} className={`reading${chosenRow(r) ? ' chosen' : ''}${chosenRow(r) && inList ? ' attached-row' : ''}`}>
              <PlayButton url={r.audio_url} label={`Play ${r.pinyin}`} />
              <span className="reading-pinyin">{r.pinyin}</span>
              {chosenRow(r) && inList
                ? <span className="reading-rec" title={r.short_gloss ?? undefined}><span className="reading-gloss one-line">{r.short_gloss}</span><span className="reading-rec-state">{recordingState}</span></span>
                : <span className="reading-gloss" title={r.short_gloss ?? undefined}>{r.short_gloss}</span>}
              <span className="reading-action">
                {chosenRow(r)
                  ? <span className="reading-box reading-chosen"><Icon name="check" size={14} /><span aria-hidden="true">Chosen</span><span className="sr-only">Chosen reading</span></span>
                  : <button type="button" className="btn small reading-box" onClick={() => { chooseReading(r); setChosenMedia(true) }}>Use</button>}
              </span>
            </div>
          ))}
        </div>
      )}
      {dict && dict.readings.length === 1 && isNewGlyph && (
        <p className="tiny">Dictionary: <b>{dict.readings[0].pinyin}</b>, {dict.readings[0].short_gloss}</p>
      )}
      <div className="attached">
        {inList ? null : audio.file || playing ? (
          <div className="reading recording">
            {audio.file ? <span /> : <PlayButton url={playing} label="Play the attached audio" />}
            <span className="reading-pinyin">{audio.file ? '' : audio.autoUrl ? marked(audio.auto) : currentAudio[0]?.source === 'user' ? '' : marked(currentAudio[0]?.label)}</span>
            <span className="reading-rec" title={audio.file?.name}><span>{recordingName}</span><span className="reading-rec-state">{recordingState}</span></span>
            <span className="reading-action" />
          </div>
        ) : (
          <p className="muted tiny">{audio.note || 'No audio attached.'}</p>
        )}
        <div className="button-row">
          <label className="btn small file-btn">Use my own file…
            <input type="file" accept="audio/*" className="sr-only" onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) setAudio((a) => ({ ...a, file: f, auto: undefined, autoUrl: null, remove: false }))
            }} />
          </label>
          {(playing || audio.file) && (
            <button className="btn small ghost" onClick={() => setAudio({ auto: null, autoUrl: null, file: null, remove: true, note: 'Audio will be removed on Save.' })}>Remove</button>
          )}
        </div>
      </div>
    </section>
  )
  const gifCard = (
    <section className="panel ed-right" aria-labelledby="sec-gif">
      <h2 id="sec-gif">Stroke GIF</h2>
      {/* 200 × 200 in the same frame as every stroke box (radius, hairline); a GIF's own paper stays inside it */}
      <div className="stroke-frame">
        {gif.url
          ? <GifPlayer key={gif.url} src={gif.url} autoplay loop size={200} label={`Stroke order of ${glyph || ch?.hanzi}`} />
          : <span className="muted tiny stroke-frame-note">{gif.state === 'making' ? 'Making the stroke-order GIF…' : glyph ? 'No stroke GIF.' : 'Type a hanzi to make its stroke-order GIF.'}</span>}
      </div>
      {gif.url && gif.state === 'ready' && <p className="tiny muted">Preview; stored on Save.</p>}
      {gif.state === 'missing' && <p className="tiny muted">No stroke data for {glyph}{dict && !dict.strokes_installed ? ' (stroke data not installed: Settings → Resources)' : ''}. You can upload a GIF.</p>}
      <div className="button-row card-actions">
        {glyph && gif.state === 'existing' && (
          <button className="btn small" onClick={() => {
            setGif({ blob: null, url: null, state: 'making' })
            setChosenMedia(true)
            strokeGifFor(glyph).then((blob) => setGif(blob ? { blob, url: URL.createObjectURL(blob), state: 'ready' } : { blob: null, url: ch?.stroke_gif_url ?? null, state: 'existing' }))
          }}>Regenerate</button>
        )}
        <label className="btn small file-btn">Upload a GIF…
          <input type="file" accept="image/gif" className="sr-only" onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) { setGif({ blob: f, url: URL.createObjectURL(f), state: 'ready' }); setChosenMedia(true) }
          }} />
        </label>
      </div>
    </section>
  )
  const cardsPanel = ch ? (
    <section className="panel ed-right" aria-labelledby="sec-cards">
      <h2 id="sec-cards">Cards</h2>
      <ul className="plain-list">
        {ch.cards.map((c) => (
          <li key={c.id} className="card-row">
            <span className="parts"><span>{L.kind(c.kind)}</span><span>{c.suspended ? 'suspended' : c.state}</span>{c.due_at && !c.suspended ? <span>due {formatDateTime(c.due_at)}</span> : null}</span>
            <span className="button-row">
              <button className="btn small ghost" onClick={() => setHistory(c.id)}>History</button>
              <button className="btn small ghost" onClick={() => suspend(c.id, !c.suspended, L.kind(c.kind))}>{c.suspended ? 'Unsuspend' : 'Suspend'}</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  ) : <div className="ed-right" aria-hidden="true" />

  return (
    <div className="page editor-page" ref={pageRoot}>
      <header className="edit-head">
        {back}
        <div className="editor-head">
          <h1>{id === null ? 'New character' : <>Edit <span className="title-glyph" lang="zh-CN">{ch?.hanzi}</span></>}</h1>
          {ch && <span className="level-chip">Level {ch.level}</span>}
        </div>
      </header>
      {problems.length > 0 && (
        <div className="callout"><b>This character needs attention.</b><ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>
      )}
      {/* one grid, rows of paired cards (Character | Audio, Memory palace | Stroke GIF, Notes | Cards) that start
          and end at the same y; below 1100 px the right-hand cards go under the left-hand ones */}
      <div className="editor-grid">
          <section className="form-section ed-left" aria-labelledby="sec-character">
            <h2 id="sec-character">Character</h2>
            {auto.length > 0 && (
              <p className="auto-hint" role="status">
                {filledNote(auto.map((k) => autoNames[k] ?? k))}
              </p>
            )}
            <div className="field-row hanzi-row">
              <Field label="Hanzi" className={fc('hanzi')}>
                <input ref={hanziInput} className="hanzi-input" lang="zh-CN" value={form.hanzi} onChange={set('hanzi')} aria-invalid={invalid('hanzi') || undefined} autoFocus={id === null} />
              </Field>
              <Field label="Keyword" className={fc('keyword')} hint={reading?.short_gloss ? `Dictionary: ${reading.short_gloss}` : undefined}>
                <input value={form.keyword} onChange={set('keyword')} aria-invalid={invalid('keyword') || undefined} />
              </Field>
            </div>
            <div className="field-row two">
              <Field label="Pinyin" className={fc('pinyin')} hint={`With tone marks, e.g. ${reading?.pinyin ?? 'gān'}`}>
                <input value={form.pinyin} onChange={onPinyin} aria-invalid={invalid('pinyin') || undefined} placeholder="tǔ or tu3" />
              </Field>
              <Field label="Tone" className={fc('tone')}>
                <Select value={form.tone} options={TONE_OPTIONS} invalid={invalid('tone')}
                        onChange={(tone) => { pinyinTouched.current = true; touched('tone'); setForm((f) => ({ ...f, tone })) }} />
              </Field>
            </div>
            <div className="field-row two">
              <Field label="Level" className={fc('level')}>
                <input inputMode="numeric" value={form.level} onChange={(e) => { touched('level'); setForm((f) => ({ ...f, level: e.target.value.replace(/\D/g, '') })) }} aria-invalid={invalid('level') || undefined} />
              </Field>
              <Field label="Position in the level" optional>
                <input inputMode="numeric" value={form.order} onChange={(e) => setForm((f) => ({ ...f, order: e.target.value.replace(/\D/g, '') }))} />
              </Field>
            </div>
          </section>

          {audioCard}

          <section className="form-section ed-left" aria-labelledby="sec-palace">
            <h2 id="sec-palace">Memory palace</h2>
            <div className="field-row two">
              <Field as="div" label={L.t('guest')} className={fc('guest')}>
                <EntityPicker type="guest" value={guest} onChange={(m) => { touched('guest'); setGuest(m) }} invalid={invalid('guest')} level={form.level} />
              </Field>
              <Field as="div" label={L.t('place')} className={fc('place', 'spot')}>
                <EntityPicker type="place" value={place} onChange={(m) => { touched('place'); setPlace(m) }} invalid={invalid('place')} level={form.level} />
              </Field>
            </div>
            {/* always there, at a reserved height: picking a place or a tone never moves the form */}
            <div className="spot-preview" aria-live="polite">
              <span className="spot-label">{L.t('spot')}</span>
              {place && form.tone && spot ? (spot.named
                ? <>
                    <span className="spot-line" title={`${spot.name}, ${toneName(spot.tone)}`}>{spot.name}, {toneName(spot.tone)}</span>
                    <a className="btn ghost small spot-edit" href={`#/places/${place.id}`}>Edit</a>
                  </>
                : <SpotNamer label={`Not named yet (${toneName(spot.tone)} in ${place.key})`} onSave={nameSpot} />)
                : <span className="spot-line muted">{place ? 'Choose the tone to see it' : `Choose a ${L.lc('place')} to see it`}</span>}
            </div>
            <Field as="div" label={L.t('objects')} className={invalid('objects') ? 'invalid' : undefined}
                   hint={`Order is the position in the ${L.lc('scene')}. Backspace removes the last ${L.lc('object')}.`}>
              <ObjectTokens value={objects} onChange={setObjects} invalid={invalid('objects')} level={form.level} />
            </Field>
            <div className="as-object">
              {/* the only place that links and unlinks: unticking a linked one unlinks it on Save */}
              <Checkbox checked={asObject} onChange={setAsObject}>Also use as {withArticle(L.lc('object'))}</Checkbox>
              {linkedObject && <a href={`#/library/objects?open=${linkedObject.id}`}>Open the {L.lc('object')}</a>}
            </div>
            {linkedObject && !asObject && (
              <p className="tiny muted as-object-note">The {L.lc('object')} <span lang="zh-CN">{linkedObject.glyph}</span> is unlinked on Save; it keeps its name, its card and the strokes.</p>
            )}
            {asObject && (
              <Field label={`${L.t('object')} name`} hint={!linkedObject && sameGlyph
                ? `The ${L.lc('object')} ${sameGlyph.glyph} exists already: it is linked on Save and keeps its card.` : undefined}>
                <input value={objectName ?? ''} onChange={(e) => setObjectName(e.target.value)} placeholder={objectNamePlaceholder} />
              </Field>
            )}
            <Field label={L.t('scene')} optional>
              <textarea rows={5} value={form.scene} onChange={set('scene')} />
            </Field>
          </section>

          {gifCard}

          <section className="form-section ed-left" aria-labelledby="sec-level">
            <h2 id="sec-level">Notes and source</h2>
            <Field label="Notes" optional><textarea rows={2} value={form.notes} onChange={set('notes')} /></Field>
            <Field label="Source link" optional><input value={form.source_url} onChange={set('source_url')} placeholder="https://…" /></Field>
          </section>

          {cardsPanel}
          <div className="editor-foot ed-left">
            {missing.length > 0 && (
              <p className={tried ? 'missing' : 'missing quiet'} role="status">
                {tried ? 'Fill in before saving' : 'Still to fill in'}: {missing.map(fieldName).join(', ')}.
              </p>
            )}
            {err && <p className="error">{err}</p>}
            {msg && <p className="ok" role="status">{msg}</p>}
            <div className="button-row form-save">
              <button className="btn primary" disabled={saving} aria-keyshortcuts="Control+Enter" onClick={() => save('close')}>Save<kbd aria-hidden="true">{KEY_SUBMIT}</kbd></button>
              <button className="btn" disabled={saving} aria-keyshortcuts="Control+Shift+Enter" onClick={() => save('next')}>Save and add next<kbd aria-hidden="true">{KEY_SUBMIT_ANOTHER}</kbd></button>
              {ch && <span className="spacer" />}
              {ch && <SuspendButton entity="characters" id={ch.id} name={ch.hanzi} suspended={allSuspended} onDone={reloadCards} />}
              {ch && (
                <MoreMenu label={`More actions for ${ch.hanzi}`}>
                  <DeleteMenuItem onClick={() => setDeleting(true)} />
                </MoreMenu>
              )}
            </div>
          </div>
      </div>
      {dialog}
      <Presence>{history !== null && <HistoryModal cardId={history} onClose={() => setHistory(null)} />}</Presence>
      <Presence>{deleting && ch && (
        <DeleteDialog what={ch.hanzi} keyText={ch.hanzi} suspended={allSuspended} linked={linkedObject} onClose={() => setDeleting(false)}
                      onSuspend={() => suspendItem('characters', ch.id, true, ch.hanzi, reloadCards)}
                      onDelete={async (withObject) => { await api.del(`/api/content/characters/${ch.id}?with_object=${withObject}`); navigate('/library/characters') }} />
      )}</Presence>
    </div>
  )
}

/** A recording's syllable as pinyin with its tone mark (hao3 → hǎo). */
function marked(label: string | null | undefined): string {
  const m = /^([a-zü:v]+)([1-5])$/i.exec(label ?? '')
  return m ? markSyllable(m[1].toLowerCase().replace(/v|u:/g, 'ü'), Number(m[2])) : (label ?? '')
}

function PlayButton({ url, label }: { url: string | null; label: string }) {
  if (!url) return <button type="button" className="btn ghost icon-btn play" disabled aria-label="No recording" title="No recording"><Icon name="play" /></button>
  return (
    <button type="button" className="btn ghost icon-btn play" aria-label={label} onClick={() => { new Audio(url).play().catch(() => {}) }}><Icon name="play" /></button>
  )
}

function SpotNamer({ label, onSave }: { label: string; onSave: (name: string) => void }) {
  const [v, setV] = useState('')
  return (
    <span className="spot-namer">
      <span className="warn-text">{label}.</span>
      <input aria-label="Name this spot" value={v} onChange={(e) => setV(e.target.value)} placeholder="Name it…"
             onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSave(v) } }} />
      <button type="button" className="btn small" disabled={!v.trim()} onClick={() => onSave(v)}>Save name</button>
    </span>
  )
}


/** What the toast says after a save: where the character went, and whether its cards can be reviewed. */
export function savedMessage(saved: { hanzi: string; level: number | null; missing: string[] }, isNew: boolean): { text: string; detail: string } {
  const where = saved.level != null ? ` to Level ${saved.level}` : ''
  const text = isNew ? `${saved.hanzi} added${where}` : `${saved.hanzi} updated${saved.level != null ? ` in Level ${saved.level}` : ''}`
  const detail = saved.missing.length
    ? 'Needs attention before its cards can be reviewed'
    : isNew ? '2 cards ready for review' : 'Changes show from its next review'
  return { text, detail }
}
