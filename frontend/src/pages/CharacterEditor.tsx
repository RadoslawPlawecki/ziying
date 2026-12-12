import { useCallback, useEffect, useRef, useState } from 'react'
import {
  api, ApiError, type Character, type DictionaryEntry, type Match, type Reading, type ResolvedSpot,
} from '../api'
import { navigate } from '../App'
import { toneName } from '../components/Details'
import GifPlayer from '../components/GifPlayer'
import Icon, { BackLink } from '../components/Icon'
import { showToast } from '../components/Toast'
import HistoryModal from '../components/History'
import { DeleteDialog, DeleteMenuItem, MoreMenu, SuspendButton } from '../components/ItemActions'
import { EntityPicker, guestMatch, objectMatches, ObjectTokens, placeMatch } from '../components/Pickers'
import { formatDateTime } from '../format'
import { pinyinChange } from '../pinyinInput'
import { gifName, strokeGifFor, uploadMedia } from '../media'
import { useLabels } from '../settings'
import { strokeDataUrl } from '../strokes'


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
  /** fields filled in automatically and not touched since: shown so they get checked */
  const [auto, setAuto] = useState<string[]>([])
  const [history, setHistory] = useState<number | null>(null)
  const pinyinTouched = useRef(false)
  const guestRef = useRef<Match | null>(null)
  const placeRef = useRef<Match | null>(null)
  guestRef.current = guest
  placeRef.current = place
  const loadedHanzi = useRef<string | null>(null)

  // ------------------------------------------------------------------ load
  const fill = useCallback((c: Character) => {
    setCh(c)
    loadedHanzi.current = c.hanzi
    setForm({
      hanzi: c.hanzi, keyword: c.keyword ?? '', pinyin: c.pinyin ?? '', tone: c.tone ? String(c.tone) : '', level: String(c.level),
      order: c.lesson_order != null ? String(c.lesson_order) : '', scene: c.scene ?? '', notes: c.notes ?? '', source_url: c.source_url ?? '',
    })
    setGuest(guestMatch(c.guest))
    setPlace(placeMatch(c.place))
    setObjects(objectMatches(c.objects))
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
  const blank = useCallback(() => {
    setCh(null)
    setForm({ ...EMPTY, level: lastLevel() })
    setAuto(lastLevel() ? ['level'] : [])
    setGuest(null); setPlace(null); setObjects([]); setSpot(null)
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
      blank()
      if (prefill) setForm((f) => ({ ...f, hanzi: prefill }))
      return
    }
    api.get<Character>(`/api/content/characters/${id}`).then(fill).catch((e) => setErr(e.message))
  }, [id, fill, blank, prefill])

  const touched = (k: string) => setAuto((a) => (a.includes(k) ? a.filter((x) => x !== k) : a))
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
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
    pinyinChange(e, (pinyin) => setForm((f) => ({ ...f, pinyin })))  // tu3 -> tǔ while typing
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
  /** then = 'next': an empty form for the next character; 'close': back to the list. */
  const save = async (then: 'next' | 'close') => {
    if (saving) return
    if (missing.length) { setTried(true); return }
    setErr(''); setMsg(''); setSaving(true)
    const body: Record<string, unknown> = {
      hanzi: glyph, keyword: form.keyword, pinyin: form.pinyin, tone: Number(form.tone), level: Number(form.level),
      order: form.order ? Number(form.order) : null, scene: form.scene || null, notes: form.notes || null, source_url: form.source_url || null,
      guest_id: guest!.id, place_id: place!.id, object_ids: objects.map((o) => o.id),
    }
    if (reading) body.reading = reading.numbered
    if (audio.remove) body.audio_remove = true
    if (audio.auto !== undefined && !audio.file) body.audio_auto = audio.auto
    try {
      let saved = id === null
        ? await api.post<Character>('/api/content/characters', body)
        : await api.put<Character>(`/api/content/characters/${id}`, body)
      if (audio.file) saved = await uploadMedia('audio', { character_id: saved.id }, audio.file, audio.file.name)
      if (gif.blob && (gif.state === 'ready')) saved = await uploadMedia('stroke', { character_id: saved.id }, gif.blob, gifName(saved.hanzi))
      setServerMissing([])
      setProblems([])
      setAuto([])
      try { window.localStorage?.setItem(LAST_LEVEL, String(saved.level)) } catch { /* private mode */ }
      showToast({ ...savedMessage(saved, id === null), link: { label: 'Open', href: `#/characters/${saved.id}` } })
      if (then === 'close') navigate('/library/characters')
      else if (id === null) blank()
      else navigate('/characters/new')
    } catch (e) {
      if (e instanceof ApiError) { setServerMissing(e.missing); setProblems(e.problems) }
      setErr((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      if (e.key === 'Enter') { e.preventDefault(); save('next') }
      else if (e.key.toLowerCase() === 's') { e.preventDefault(); save('close') }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  const [deleting, setDeleting] = useState(false)
  const reloadCards = () => { if (id !== null) api.get<Character>(`/api/content/characters/${id}`).then((c) => setCh(c)) }
  const allSuspended = !!ch && ch.cards.length > 0 && ch.cards.every((c) => c.suspended)
  const suspend = async (cardId: number, s: boolean) => {
    await api.post(`/api/cards/${cardId}/suspend`, { suspended: s })
    if (id !== null) api.get<Character>(`/api/content/characters/${id}`).then((c) => setCh(c))
  }
  const nameSpot = async (name: string) => {
    if (!place || !form.tone || !name.trim()) return
    await api.put(`/api/content/places/${place.id}/spots/${form.tone}`, { name })
    const r = await api.get<{ spot: ResolvedSpot }>(`/api/spot?place_id=${place.id}&tone=${form.tone}`)
    setSpot(r.spot)
  }

  const currentAudio = ch?.audio.filter(() => !audio.remove) ?? []
  const playing = audio.autoUrl ?? (audio.file ? null : currentAudio[0]?.url ?? null)

  return (
    <div className="page editor-page">
      <BackLink href="#/library/characters">Characters</BackLink>
      <div className="editor-head">
        <h1>{id === null ? 'New character' : <>Edit <span className="hanzi-title" lang="zh-CN">{ch?.hanzi}</span></>}</h1>
        {ch && <span className="muted">Level {ch.level}</span>}
      </div>
      {problems.length > 0 && (
        <div className="callout"><b>This character needs attention.</b><ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>
      )}
      <div className="editor-grid">
        <div className="editor-form">
          <section className="form-section" aria-labelledby="sec-character">
            <h2 id="sec-character">Character</h2>
            {auto.length > 0 && (
              <p className="auto-hint" role="status">
                Filled in automatically: {auto.map((k) => autoNames[k] ?? k).join(', ')}. Check them and correct anything that is wrong.
              </p>
            )}
            <div className="field-row hanzi-row">
              <label className={fc('hanzi')}>Hanzi
                <input ref={hanziInput} className="hanzi-input" lang="zh-CN" value={form.hanzi} onChange={set('hanzi')} aria-invalid={invalid('hanzi') || undefined} autoFocus={id === null} />
              </label>
              <label className={fc('keyword')}>Keyword
                <input value={form.keyword} onChange={set('keyword')} aria-invalid={invalid('keyword') || undefined} />
                {reading?.short_gloss && <span className="tiny muted">Dictionary: {reading.short_gloss}</span>}
              </label>
            </div>
            <div className="field-row two">
              <label className={fc('pinyin')}><span className="label-line">Pinyin <span className="label-hint">with tone mark</span></span>
                <input value={form.pinyin} onChange={onPinyin} aria-invalid={invalid('pinyin') || undefined} placeholder="tǔ or tu3" />
              </label>
              <label className={fc('tone')}>Tone
                <select value={form.tone} onChange={(e) => { pinyinTouched.current = true; set('tone')(e) }} aria-invalid={invalid('tone') || undefined}>
                  <option value="">Choose…</option>
                  {[1, 2, 3, 4, 5].map((t) => <option key={t} value={t}>{t === 5 ? '5 (neutral)' : t}</option>)}
                </select>
              </label>
            </div>
            <div className="field-row two">
              <label className={fc('level')}>Level
                <input inputMode="numeric" value={form.level} onChange={(e) => { touched('level'); setForm((f) => ({ ...f, level: e.target.value.replace(/\D/g, '') })) }} aria-invalid={invalid('level') || undefined} />
              </label>
              <label><span className="label-line">Position in the level <span className="label-hint">optional</span></span>
                <input inputMode="numeric" value={form.order} onChange={(e) => setForm((f) => ({ ...f, order: e.target.value.replace(/\D/g, '') }))} />
              </label>
            </div>
          </section>

          <section className="form-section" aria-labelledby="sec-palace">
            <h2 id="sec-palace">Memory palace</h2>
            <div className="field-row two">
              <div className={`stack-label ${fc('guest')}`}>{L.t('guest')}
                <EntityPicker type="guest" value={guest} onChange={(m) => { touched('guest'); setGuest(m) }} invalid={invalid('guest')} level={form.level} />
              </div>
              <div className={`stack-label ${fc('place', 'spot')}`}>{L.t('place')}
                <EntityPicker type="place" value={place} onChange={(m) => { touched('place'); setPlace(m) }} invalid={invalid('place')} level={form.level} />
              </div>
            </div>
            {/* always there, at a reserved height: picking a place or a tone never moves the form */}
            <div className="spot-preview" aria-live="polite">
              {place && form.tone && spot && (spot.named
                ? <>
                    <span className="spot-line" title={`${spot.name} (${toneName(spot.tone)})`}>{L.t('spot')}: <b>{spot.name}</b> ({toneName(spot.tone)})</span>
                    <span className="spot-edit">· <a href={`#/places/${place.id}`}>edit</a></span>
                  </>
                : <SpotNamer label={`${L.t('spot')} for ${toneName(spot.tone)} in ${place.key} has no name yet`} onSave={nameSpot} />)}
            </div>
            <div className={`stack-label ${invalid('objects') ? 'invalid' : ''}`}>{L.t('objects')}
              <ObjectTokens value={objects} onChange={setObjects} invalid={invalid('objects')} level={form.level} />
            </div>
            <label><span className="label-line">{L.t('scene')} <span className="label-hint">optional</span></span>
              <textarea rows={5} value={form.scene} onChange={set('scene')} />
            </label>
          </section>

          <section className="form-section" aria-labelledby="sec-level">
            <h2 id="sec-level">Notes and source</h2>
            <label><span className="label-line">Notes <span className="label-hint">optional</span></span><textarea rows={2} value={form.notes} onChange={set('notes')} /></label>
            <label><span className="label-line">Source link <span className="label-hint">optional</span></span><input value={form.source_url} onChange={set('source_url')} placeholder="https://…" /></label>
          </section>

          {missing.length > 0 && (
            <p className={tried ? 'missing' : 'missing quiet'} role="status">
              {tried ? 'Fill in before saving' : 'Still to fill in'}: {missing.map(fieldName).join(', ')}.
            </p>
          )}
          {err && <p className="error">{err}</p>}
          {msg && <p className="ok" role="status">{msg}</p>}
          <div className="button-row">
            <button className="btn primary" disabled={saving} onClick={() => save('next')}>Save and add next <kbd>Ctrl+Enter</kbd></button>
            <button className="btn" disabled={saving} onClick={() => save('close')}>Save and close <kbd>Ctrl+S</kbd></button>
            {ch && <span className="spacer" />}
            {ch && <SuspendButton entity="characters" id={ch.id} suspended={allSuspended} onDone={reloadCards} />}
            {ch && (
              <MoreMenu label={`More actions for ${ch.hanzi}`}>
                <DeleteMenuItem onClick={() => setDeleting(true)} />
              </MoreMenu>
            )}
          </div>
        </div>

        <aside className="editor-side">
          <section className="panel" aria-label="Audio">
            <h2>Audio</h2>
            {!glyph && <p className="muted tiny">Type a hanzi to look up its readings.</p>}
            {glyph && dict && !dict.dictionary_installed && (
              <p className="tiny muted">The dictionary is not installed: readings are not suggested. See Settings → Resources.</p>
            )}
            {glyph && dict && dict.dictionary_installed && dict.readings.length === 0 && <p className="tiny muted">No dictionary entry for {glyph}.</p>}
            {dict && dict.readings.length > 1 && (
              <div className="readings">
                <p className="tiny">{glyph} has several readings (多音字). Choose one:</p>
                {dict.readings.map((r) => (
                  <div key={r.numbered} className={`reading${reading?.numbered === r.numbered ? ' chosen' : ''}`}>
                    <PlayButton url={r.audio_url} label={`Play ${r.pinyin}`} />
                    <span className="reading-pinyin">{r.pinyin}</span>
                    <span className="tiny muted reading-gloss">{r.short_gloss}</span>
                    <button className="btn small" aria-pressed={reading?.numbered === r.numbered} onClick={() => chooseReading(r)}>
                      {reading?.numbered === r.numbered ? 'Chosen' : 'Use'}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {dict && dict.readings.length === 1 && isNewGlyph && (
              <p className="tiny">Dictionary: <b>{dict.readings[0].pinyin}</b> · {dict.readings[0].short_gloss}</p>
            )}
            <div className="attached">
              {audio.file ? (
                <p>Your file: {audio.file.name} <span className="muted tiny">(uploaded on Save)</span></p>
              ) : playing ? (
                <p className="row"><PlayButton url={playing} label="Play the attached audio" />
                  {audio.autoUrl ? <>Recording <b>{audio.auto}</b>{id === null || audio.auto !== undefined ? <span className="tiny muted"> (stored on Save)</span> : null}</>
                    : <>{currentAudio[0]?.source === 'user' ? 'Your recording' : `Recording ${currentAudio[0]?.label ?? ''}`}</>}
                </p>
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

          <section className="panel" aria-label="Stroke GIF">
            <h2>Stroke GIF</h2>
            {gif.state === 'none' && <p className="muted tiny">{glyph ? 'No stroke GIF.' : 'Type a hanzi to make its stroke-order GIF.'}</p>}
            {gif.state === 'making' && <p className="muted tiny">Making the stroke-order GIF…</p>}
            {gif.url && (
              <>
                <GifPlayer key={gif.url} src={gif.url} autoplay loop size={160} label={`Stroke order of ${glyph || ch?.hanzi}`} />
                <p className="tiny muted">{gif.state === 'ready' ? 'Preview; stored on Save.' : 'Stored.'}</p>
              </>
            )}
            {gif.state === 'missing' && <p className="tiny muted">No stroke data for {glyph}{dict && !dict.strokes_installed ? ' (stroke data not installed: Settings → Resources)' : ''}. You can upload a GIF.</p>}
            <div className="button-row">
              {glyph && gif.state === 'existing' && (
                <button className="btn small" onClick={() => {
                  setGif({ blob: null, url: null, state: 'making' })
                  strokeGifFor(glyph).then((blob) => setGif(blob ? { blob, url: URL.createObjectURL(blob), state: 'ready' } : { blob: null, url: ch?.stroke_gif_url ?? null, state: 'existing' }))
                }}>Regenerate</button>
              )}
              <label className="btn small file-btn">Upload a GIF…
                <input type="file" accept="image/gif" className="sr-only" onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) setGif({ blob: f, url: URL.createObjectURL(f), state: 'ready' })
                }} />
              </label>
            </div>
          </section>

          {ch && (
            <section className="panel" aria-label="Cards">
              <h2>Cards</h2>
              <ul className="plain-list">
                {ch.cards.map((c) => (
                  <li key={c.id} className="card-row">
                    <span>{L.kind(c.kind)} · {c.suspended ? 'suspended' : c.state}{c.due_at && !c.suspended ? ` · due ${formatDateTime(c.due_at)}` : ''}</span>
                    <span className="button-row">
                      <button className="btn small ghost" onClick={() => setHistory(c.id)}>History</button>
                      <button className="btn small ghost" onClick={() => suspend(c.id, !c.suspended)}>{c.suspended ? 'Unsuspend' : 'Suspend'}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
      {history !== null && <HistoryModal cardId={history} onClose={() => setHistory(null)} />}
      {deleting && ch && (
        <DeleteDialog what={ch.hanzi} keyText={ch.hanzi} suspended={allSuspended} onClose={() => setDeleting(false)}
                      onSuspend={async () => { await api.post(`/api/content/characters/${ch.id}/suspend`, { suspended: true }); reloadCards() }}
                      onDelete={async () => { await api.del(`/api/content/characters/${ch.id}`); navigate('/library/characters') }} />
      )}
    </div>
  )
}

function PlayButton({ url, label }: { url: string | null; label: string }) {
  if (!url) return <span className="tiny muted">no recording</span>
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
  const where = saved.level != null ? ` to level ${saved.level}` : ''
  const text = isNew ? `${saved.hanzi} added${where}` : `${saved.hanzi} updated${saved.level != null ? ` (level ${saved.level})` : ''}`
  const detail = saved.missing.length
    ? 'It needs attention before its cards can be reviewed.'
    : isNew ? 'Its 2 cards are ready for review.' : 'The changes show from its next review.'
  return { text, detail }
}
