import Select from '../components/Select'
import { useCallback, useEffect, useRef, useState } from 'react'
import Field from '../components/Field'
import {
  api, ApiError, newKey, type AnswerSide, type Category, type Character, type CharRef, type Match, type NextResponse, type Rating, type ReviewCard, type Summary, type WordChip,
} from '../api'
import { navigate } from '../App'
import { CardLayout, CharHeader, GlyphSlot, LabelHeader, UsedIn } from '../components/CardLayout'
import DrawPad, { type DrawPadHandle } from '../components/DrawPad'
import { CharacterBody, SpotList } from '../components/Details'
import { type GifHandle } from '../components/GifPlayer'
import Icon from '../components/Icon'
import { CategorySelect, useCustomLabel, EntityPicker, guestMatch, objectMatches, ObjectTokens, placeMatch } from '../components/Pickers'
import Tip from '../components/Tip'
import { suspendCard } from '../components/ItemActions'
import { matches } from '../shortcuts'
import { rateGuard } from '../rateGuard'
import { dismissToast, showToast, UNDO_MS } from '../components/Toast'
import WritingQuiz from '../components/WritingQuiz'
import NumberedStrokes from '../components/NumberedStrokes'
import { formatDuration, formatInterval, formatMinutes, formatNumber, plural, type Interval } from '../format'
import { pinyinChange } from '../pinyinInput'
import { suggestRating, type QuizResult } from '../quiz'
import { useLabels, useSettings } from '../settings'
import { playRatingSound } from '../sounds'
import { PHONE, useMedia } from '../components/media'
import { describeFilter, scopeFromParams } from './Dashboard'

/** The screen: a card's prompt or answer, the break between the Reviews and New cards phases, or done. */
type Phase = 'loading' | 'prompt' | 'revealed' | 'transition' | 'done' | 'error'

const RATING_KEYS: Record<string, Rating> = { '1': 1, '2': 2, '3': 3, '4': 4 }
/** The toast of the last rating: one at a time, gone with the undo and with the page. */
const RATING_TOAST = 'rating'
export const MILESTONE_KEY = 'ziying-new-milestones'

/** Cards answered with two fields: keyword (scene_read) or meaning (word_read), and pinyin. */
export const TWO_FIELDS = new Set(['scene_read', 'word_read'])

/** What is logged of the typed answer: two-field cards keep the keyword (or meaning) and the pinyin
 *  in their own columns, other cards the one typed answer. Empty fields are null. */
export function typedPayload(kind: string, typed: string, pinyin: string) {
  const k = typed.trim() || null
  if (!TWO_FIELDS.has(kind)) return { typed_answer: k }
  return { typed_keyword: k, typed_pinyin: pinyin.trim() || null }
}

export const PHASE_LABEL = { reviews: 'Reviews', new: 'New cards' } as const

export default function ReviewPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const { settings } = useSettings()
  const [sid, setSid] = useState<number | null>(null)
  const [data, setData] = useState<NextResponse | null>(null)
  const [answer, setAnswer] = useState<AnswerSide | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [typed, setTyped] = useState('')
  const [typedPinyin, setTypedPinyin] = useState('') // scene_read and word_read: keyword/meaning in `typed`, pinyin here
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  // a rating the session rules switch off, pressed anyway: the button shakes and a line says why (nothing is saved)
  const [refused, setRefused] = useState<{ rating: Rating; n: number } | null>(null)
  const [offTip, setOffTip] = useState<HTMLElement | null>(null) // the switched-off button under the mouse or the focus
  const [busy, setBusy] = useState(false)
  const [quiz, setQuiz] = useState<QuizResult | null>(null)
  const [startedAt] = useState(() => Date.now())
  const [elapsed, setElapsed] = useState(0)
  const shownAt = useRef(0)
  const thinkMs = useRef<number | null>(null)
  const panelAt = useRef(Infinity) // when the rating buttons appeared (rateGuard)
  const pointer = useRef('') // what pressed a rating button last: mouse, touch or pen
  const undoLast = useRef(() => {})
  const inputRef = useRef<HTMLInputElement>(null)
  const pad = useRef<DrawPadHandle>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  const playOnArrival = useRef(false)
  const gif = useRef<GifHandle>(null)
  const started = useRef(false)
  const lock = useRef(false) // guards against double ratings from key repeat / double clicks
  const answerKey = useRef(newKey()) // the shown card's answer: a repeat of it reaches the server as the same answer
  const currentId = useRef<number | null>(null)

  const card = data?.card
  useEffect(() => { panelAt.current = phase === 'revealed' ? performance.now() : Infinity }, [card?.card_id, phase])
  useEffect(() => () => dismissToast(RATING_TOAST), [])
  useEffect(() => { setRefused(null); setOffTip(null) }, [card?.card_id, phase])
  const autoplayAudio = settings?.autoplay_audio ?? true
  const autoplayGif = settings?.autoplay_gif ?? true
  const loopGif = settings?.loop_gif ?? true
  const sound = useRef({ enabled: true, volume: 40 })
  sound.current = { enabled: settings?.rating_sounds ?? true, volume: settings?.rating_sound_volume ?? 40 }
  const suggestion = suggestRating(quiz, {
    quiz_good_max_mistakes: settings?.quiz_good_max_mistakes ?? 0,
    quiz_hard_max_mistakes: settings?.quiz_hard_max_mistakes ?? 2,
  })

  const flash = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2200)
  }

  // stopping media must never throw: callers (rating, ending the session) run it before their own work
  const stopMedia = () => {
    try { audio.current?.pause() } catch { /* nothing to pause */ }
    try { gif.current?.stop() } catch { /* nothing to stop */ }
  }

  const playAudio = useCallback(() => {
    const a = audio.current
    if (!a) return
    a.currentTime = 0
    a.play()?.catch?.(() => {})
  }, [])

  const showCard = useCallback((next: NextResponse) => {
    stopMedia()
    answerKey.current = newKey()
    audio.current = null
    playOnArrival.current = false
    setData(next)
    setAnswer(null)
    setTyped('')
    setTypedPinyin('')
    setEditing(false)
    setQuiz(null)
    thinkMs.current = null
    pad.current?.clear()
    currentId.current = next.card?.card_id ?? null
    if (next.transition && !next.card) {
      setPhase('transition')
      return
    }
    if (next.done || !next.card) {
      setPhase('done')
      return
    }
    setPhase('prompt')
    shownAt.current = performance.now()
    // fetch the answer side now, so revealing it can start the audio inside the key press
    const id = next.card.card_id
    api.get<AnswerSide>(`/api/cards/${id}/answer`).then((a) => {
      if (currentId.current !== id) return
      setAnswer(a)
      if (a.media?.audio) {
        const el = new Audio(a.media.audio)
        el.preload = 'auto'
        audio.current = el
        if (playOnArrival.current) playAudio()
      }
    }).catch(() => {})
  }, [playAudio])

  useEffect(() => {
    if (phase === 'prompt') inputRef.current?.focus()
  }, [phase, data?.card?.card_id])

  const loadNext = useCallback(async (id: number) => {
    try {
      showCard(await api.get<NextResponse>(`/api/sessions/${id}/next`))
    } catch (e) {
      setError((e as Error).message)
      setPhase('error')
    }
  }, [showCard])

  useEffect(() => {
    if (started.current) return
    started.current = true
    api.post<{ session_id: number }>('/api/sessions', scopeFromParams(params))
      .then((r) => { setSid(r.session_id); return loadNext(r.session_id) })
      .catch((e) => { setError(e.message); setPhase('error') })
  }, [params, loadNext])

  useEffect(() => {
    const t = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000)
    return () => window.clearInterval(t)
  }, [startedAt])

  useEffect(() => () => stopMedia(), [])

  const reveal = useCallback(() => {
    if (phase !== 'prompt' || !card) return
    thinkMs.current = Math.round(performance.now() - shownAt.current)
    setPhase('revealed')
    const focused = document.activeElement
    if (focused instanceof HTMLElement) focused.blur() // the focus may be on either answer field
    // the key press that reveals is the user gesture that lets the browser play audio
    if (autoplayAudio && (card.kind === 'scene_read' || card.kind === 'scene_write')) {
      if (audio.current) playAudio()
      else playOnArrival.current = true
    }
    // no scrolling: the answer's header (and its stroke animation) is where the prompt's was
  }, [phase, card, autoplayAudio, playAudio])

  /** `source`: how it was given, stored with the answer: click, tap or key:<the key's code>. */
  const rate = useCallback(async (rating: Rating, source: string) => {
    if (phase !== 'revealed' || !card || sid === null || lock.current) return
    if (performance.now() - panelAt.current < rateGuard.ms) return // the second half of a double press
    if (card.buttons.find((b) => b.rating === rating)?.disabled) { // Too easy after Incorrect: say why, save nothing
      setRefused((r) => ({ rating, n: (r?.n ?? 0) + 1 }))
      setOffTip(null) // the line above the buttons says it now; the tooltip would cover it
      return
    }
    lock.current = true
    setBusy(true)
    let saved: Interval | null = null
    try {
      stopMedia() // the character audio stops before the tone
      playRatingSound(rating, sound.current)
      saved = await api.post<Interval>(`/api/sessions/${sid}/answer`, {
        card_id: card.card_id,
        rating,
        ...typedPayload(card.kind, typed, typedPinyin),
        think_ms: thinkMs.current,
        quiz_mistakes: quiz?.attempted ? quiz.mistakes : null,
        source,
      }, { key: answerKey.current })
      await loadNext(sid)
    } catch (e) {
      flash((e as Error).message)
    } finally {
      lock.current = false
      setBusy(false)
    }
    // what was stored, in the server's numbers, once Undo can take it back
    if (saved) showToast({
      id: RATING_TOAST, text: `${L.rating(rating)}, ${formatInterval(saved)}`, ms: UNDO_MS, undo: true,
      action: { label: 'Undo', run: () => undoLast.current() },
    })
  }, [phase, card, sid, typed, typedPinyin, quiz, loadNext, L])

  const undo = useCallback(async () => {
    if (sid === null || busy || lock.current) return
    lock.current = true
    setBusy(true)
    dismissToast(RATING_TOAST)
    try {
      const res = await api.post<{ card: ReviewCard }>(`/api/sessions/${sid}/undo`)
      // the server may have gone back to the Reviews phase: take the phase and its progress from there,
      // and show the card that was undone
      const now = await api.get<NextResponse>(`/api/sessions/${sid}/next`).catch(() => null)
      showCard({
        done: false, card: res.card, counts: now?.counts ?? data?.counts ?? { learning: 0, review: 0, new: 0 },
        reviewed: now?.reviewed ?? Math.max(0, (data?.reviewed ?? 1) - 1), phase: now?.phase ?? data?.phase, progress: now?.progress,
      })
      flash('Last rating undone')
    } catch {
      flash('Nothing to undo')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }, [sid, busy, data, showCard])
  undoLast.current = undo

  // Never show again: at once, with Undo in a toast (8 s, or Ctrl+Z); undone, the card comes back in this session
  const suspend = useCallback(async () => {
    if (!card || sid === null || lock.current) return
    lock.current = true
    try {
      const p = card.prompt
      await suspendCard(card.card_id, true, p.hanzi ?? p.word ?? p.keyword ?? p.initial ?? p.final ?? p.meaning ?? 'Card', () => {})
      await loadNext(sid)
    } finally {
      lock.current = false
    }
  }, [card, sid, loadNext])

  const startNew = useCallback(async () => {
    if (sid === null || busy) return
    setBusy(true)
    try {
      await api.post(`/api/sessions/${sid}/phase`, { phase: 'new' })
      await loadNext(sid)
    } catch (e) {
      flash((e as Error).message)
    } finally {
      setBusy(false)
    }
  }, [sid, busy, loadNext])

  const end = useCallback(async () => {
    stopMedia()
    if (sid === null) return navigate('/')
    const s = await api.post<Summary>(`/api/sessions/${sid}/end`)
    if (s.new_milestones?.length) sessionStorage.setItem(MILESTONE_KEY, JSON.stringify(s.new_milestones))
    navigate(s.reviewed ? `/summary/${sid}` : '/')
  }, [sid])

  // keyboard: type → Enter → 1–4, plus C, E, P, Space, Ctrl+Z, Ctrl+S, Esc
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (editing) {
        if (e.key === 'Escape') setEditing(false)
        return
      }
      const target = e.target as HTMLElement
      const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      // the keys are the registry's (shortcuts.ts), so the shortcuts sheet lists these
      if (matches(e, 'end')) { e.preventDefault(); end(); return }
      if (matches(e, 'undo') && (!inField || (typed === '' && typedPinyin === ''))) { e.preventDefault(); undo(); return }
      if (target.closest?.('.toast-box') && (e.key === 'Enter' || e.key === ' ')) return // the toast's own buttons
      // a key held down acts once: Enter never shows an answer and then rates it, a number never rates twice
      if (e.repeat && (e.key === 'Enter' || (!inField && matches(e, 'rate')))) { e.preventDefault(); return }
      if (phase === 'prompt') {
        if (matches(e, 'reveal')) { e.preventDefault(); reveal() }
        else if (matches(e, 'clearPad') && !inField && pad.current) { e.preventDefault(); pad.current.clear() }
        return
      }
      if (phase === 'revealed') {
        if (matches(e, 'neverShow')) { e.preventDefault(); suspend(); return }
        if (inField && (target as HTMLInputElement).type !== 'checkbox') return
        if (matches(e, 'rate')) { e.preventDefault(); rate(RATING_KEYS[e.key], `key:${e.code || e.key}`) }
        else if (matches(e, 'rateGood')) { // Good, or the rating button that has the focus
          e.preventDefault()
          const focused = target.closest?.<HTMLElement>('.rate')?.dataset.rating
          rate(focused ? RATING_KEYS[focused] : 3, `key:${e.code || e.key}`)
        }
        else if (matches(e, 'play')) { if (card?.kind !== 'word_read') { e.preventDefault(); playAudio() } }  // words have no audio
        else if (matches(e, 'replay')) { e.preventDefault(); gif.current?.restart() }
        else if (matches(e, 'edit')) { e.preventDefault(); setEditing(true) }
      }
      if (phase === 'transition' && e.key === 'Enter') { e.preventDefault(); startNew() }
      if (phase === 'done' && e.key === 'Enter') end()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [phase, editing, typed, typedPinyin, reveal, rate, undo, suspend, end, startNew, playAudio])

  // the counter and the bar cover the current phase only (an older server: the whole session)
  const done = data?.progress?.done ?? data?.reviewed ?? 0
  const left = data?.progress ? data.progress.left : data ? data.counts.learning + data.counts.review + data.counts.new : 0
  const total = done + left
  const position = Math.min(total, done + (card ? 1 : 0))
  const phaseLabel = data?.phase ? PHASE_LABEL[data.phase] : null

  return (
    <div className={`review kind-${card?.kind ?? 'none'}`}>
      <div className="review-top">
        <button className="btn ghost small" onClick={end} title="End the session and go back">End <kbd>Esc</kbd></button>
        {card && <span className="card-type">{L.kind(card.kind)}</span>}
        {data && total > 0 && (
          <span className="phase-counter parts">
            {phaseLabel && <b>{phaseLabel}</b>}
            <span>{formatNumber(position)} of {formatNumber(total)}</span>
            {card?.level != null && <span>Level {card.level}</span>}
          </span>
        )}
        <span className="spacer" />
        {data && (
          <span className="queue-counts" title="Cards left: in learning, reviews, new">
            <span>{data.counts.learning} learning</span>
            <span>{data.counts.review} reviews</span>
            <span>{data.counts.new} new</span>
          </span>
        )}
        <span className="muted review-timer">{formatDuration(elapsed)}</span>
      </div>
      <div className="progress" role="progressbar" aria-label={phaseLabel ? `${phaseLabel} progress` : 'Session progress'}
           aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <span style={{ width: total ? `${(done / total) * 100}%` : '0%' }} />
      </div>
      <p className="tiny muted review-scope">{describeFilter(scopeFromParams(params), L)}</p>

      {phase === 'loading' && <p className="muted center">Loading…</p>}
      {phase === 'error' && <p className="error center">{error}</p>}
      {phase === 'transition' && data?.transition && (
        <div className="done-box phase-break" role="region" aria-label="Reviews done">
          <h1>Reviews done</h1>
          <p className="muted">{plural(data.transition.reviewed, 'card')} in {formatMinutes(data.transition.seconds)}</p>
          <div className="button-row center-row">
            <button className="btn primary big" onClick={startNew} disabled={busy}>
              Start {plural(data.transition.new_cards, 'new card')} <kbd>Enter</kbd>
            </button>
            <button className="btn big" onClick={end}>Finish session <kbd>Esc</kbd></button>
          </div>
        </div>
      )}
      {phase === 'done' && (
        <div className="done-box">
          <h1>All done for now</h1>
          <p className="muted">Nothing else is due in this session.</p>
          <button className="btn primary big" onClick={end}>See session summary <kbd>Enter</kbd></button>
        </div>
      )}

      {card && (phase === 'prompt' || phase === 'revealed') && (
        <div className="review-body">
          <CardView card={card} step={data?.reviewed ?? 0} phase={phase} answer={answer} typed={typed} setTyped={setTyped} inputRef={inputRef} pad={pad}
                    typedPinyin={typedPinyin} setTypedPinyin={setTypedPinyin}
                    onQuiz={setQuiz} gifRef={gif} autoplayGif={autoplayGif} loopGif={loopGif} onPlayAudio={playAudio}
                    extra={editing && answer ? (
                      <QuickEdit
                        card={card} item={answer.item}
                        onClose={() => setEditing(false)}
                        onSaved={(item) => {
                          setAnswer((a) => (a ? { ...a, item: { ...a.item, ...item } } : a))
                          setEditing(false)
                          flash('Saved')
                        }}
                      />
                    ) : null} />

          {phase === 'prompt' && (
            <div className="reveal-row">
              <button className="btn primary big" onClick={reveal}>Show answer <kbd>Enter</kbd></button>
            </div>
          )}

          {phase === 'revealed' && (
            <>
              <div className="rating-panel">
                <div className="rating-head">
                  <span>How well did you know it?</span>
                  {suggestion
                    ? <span className="suggestion">Suggested: {L.rating(suggestion.rating)}, {suggestion.reason}</span>
                    : <span className="tiny muted parts rate-keys">
                        {(card.kind.startsWith('scene') ? ['E edit', 'P audio', 'Space replay strokes'] : card.kind === 'object' ? ['E edit', 'Space replay strokes'] : ['E edit'])
                          .concat('Ctrl+Z undo', 'Ctrl+S never show again').map((k) => <span key={k}>{k}</span>)}
                      </span>}
                </div>
                <p className="rate-refusal" aria-live="polite">
                  {refused && card.buttons.some((b) => b.rating === refused.rating && b.disabled) && refusalText(refused.rating, L)}
                </p>
                <div className="rating-buttons" onPointerDown={(e) => { pointer.current = e.pointerType }}>
                  {card.buttons.map((b) => (
                    // a button the session rules switch off stays in its place with the same content, greyed, and
                    // focusable (aria-disabled, not disabled); its reason is in the tooltip and the description
                    <button key={b.rating} data-rating={b.rating}
                            className={`rate rate-${b.rating}${suggestion?.rating === b.rating ? ' suggested' : ''}${b.disabled ? ' is-disabled' : ''}${refused?.rating === b.rating && b.disabled ? ` is-shaking shake-${refused.n % 2 ? 'a' : 'b'}` : ''}`}
                            disabled={busy} aria-disabled={b.disabled || undefined}
                            onClick={() => { rate(b.rating, ['touch', 'pen'].includes(pointer.current) ? 'tap' : 'click'); pointer.current = '' }}
                            {...(b.disabled && {
                              onMouseEnter: (e: { currentTarget: HTMLElement }) => setOffTip(e.currentTarget),
                              onFocus: (e: { currentTarget: HTMLElement }) => setOffTip(e.currentTarget),
                              onMouseLeave: () => setOffTip(null),
                              onBlur: () => setOffTip(null),
                            })}
                            aria-describedby={b.disabled ? 'rate-off-reason' : suggestion?.rating === b.rating ? 'suggestion-reason' : undefined}>
                      <span className="rate-label">{L.rating(b.rating)}</span>
                      <span className="rate-interval">{formatInterval(b)}</span>
                      <kbd className="rate-key">{b.rating}</kbd>
                    </button>
                  ))}
                </div>
                {card.buttons.some((b) => b.disabled) && <span id="rate-off-reason" hidden>{offReason(L)}</span>}
                {offTip && <Tip id="rate-off-tip" anchor={offTip}>{offReason(L)}</Tip>}
                {suggestion && <span id="suggestion-reason" className="sr-only">Suggested by the writing quiz: {suggestion.reason}</span>}
                <button className="never" onClick={suspend}>Never show again</button>
              </div>
            </>
          )}
        </div>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}

/** One card on both sides: the same container and header, so revealing the answer moves nothing
 *  that was visible. The prompt body (typed answer, drawing) stays, read only, above the answer. */
function CardView({
  card, step, phase, answer, typed, setTyped, typedPinyin, setTypedPinyin, inputRef, pad, onQuiz, gifRef, autoplayGif, loopGif, onPlayAudio, extra,
}: {
  card: ReviewCard; step: number; phase: Phase; answer: AnswerSide | null; typed: string; setTyped: (s: string) => void
  typedPinyin: string; setTypedPinyin: (s: string) => void
  inputRef: React.RefObject<HTMLInputElement | null>; pad: React.RefObject<DrawPadHandle | null>; onQuiz: (r: QuizResult) => void
  gifRef: React.RefObject<GifHandle | null>; autoplayGif: boolean; loopGif: boolean; onPlayAudio: () => void; extra?: React.ReactNode
}) {
  const L = useLabels()
  const p = card.prompt
  const shown = phase === 'revealed' && answer ? answer : null // the answer side, once it has arrived
  const it = shown?.item
  const readOnly = phase !== 'prompt'
  const pinyinRef = useRef<HTMLInputElement>(null)
  const twoFields = TWO_FIELDS.has(card.kind)

  /** Two-field cards: Tab and Shift+Tab move between the two fields only (Enter reveals, as everywhere). */
  const trapTab = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!twoFields || e.key !== 'Tab') return
    e.preventDefault()
    const other = e.currentTarget === inputRef.current ? pinyinRef.current : inputRef.current
    other?.focus()
  }
  /** Two-field cards: while the first field has the focus, a small `Tab` key cap sits in its top-right corner
   *  (the input keeps that corner free, so typed text never runs under it); screen readers get the sentence
   *  instead. The Pinyin field shows nothing. */
  const field = (label: string, placeholder: string, optional = true,
                 value = typed, onChange = setTyped, ref: React.RefObject<HTMLInputElement | null> | null = inputRef, pinyin = false) => {
    const hint = twoFields && !pinyin
    const hintId = hint ? 'tab-hint-first' : undefined
    return (
      <div className="answer-field">
        <div className="field-head">
          <span className="field-label">{label}</span>
          {optional && <span className="muted tiny">Optional</span>}
        </div>
        <div className={hint ? 'hint-input' : undefined}>
          <input ref={ref ?? undefined} className="answer-input" value={value} placeholder={placeholder} readOnly={readOnly}
                 onChange={(e) => (pinyin ? pinyinChange(e, onChange) : onChange(e.target.value))} onKeyDown={trapTab}
                 autoComplete="off" spellCheck={false} aria-label={label} aria-describedby={hintId} />
          {hint && (
            <>
              <kbd className="key-hint" aria-hidden="true">Tab</kbd>
              <span id={hintId} className="sr-only">Press Tab to move to Pinyin</span>
            </>
          )}
        </div>
      </div>
    )
  }
  /** The answer side of a two-field card: one row per field with the correct answer, then what was typed, plain
   *  (you judge it, the app never marks it), under one "You typed" heading. */
  const typedLines = (label: string, correct: string, mine: string, correctPinyin: string) => (
    <dl className="typed-compare" aria-label="Your answer">
      <div className="tc-row tc-head" aria-hidden="true"><dt /><dd /><dd className="tc-col">You typed</dd></div>
      <CompareRow label={label} correct={correct} typed={mine} />
      <CompareRow label="Pinyin" correct={correctPinyin} typed={typedPinyin} />
    </dl>
  )
  // the writing area stays after the reveal (what you wrote, next to the answer); the quiz stops taking strokes.
  // Keyed by card and session step: a card shown again (a learning step) starts with a fresh quiz and message.
  // Each child has a key of its own: two siblings with one key left a pad behind on the next card (a word card).
  const workKey = `${card.card_id}-${step}`
  // free drawing (the free_drawing setting): a plain pad, and once the answer is shown the character with its
  // strokes numbered beside what was drawn; the user compares and rates (no suggestion)
  // a phone: the pad as wide as the card leaves room for (the page's and the card's padding, 82 px), at most 320 px
  const phone = useMedia(PHONE)
  const writing = (wide: number, size = phone ? Math.min(320, Math.floor(window.innerWidth - 82)) : wide) => (
    <div className={readOnly ? 'writing frozen' : 'writing'}>
      {card.quiz ? <WritingQuiz key={`${workKey}-quiz`} cardId={card.card_id} size={size} onChange={onQuiz} /> : <DrawPad key={`${workKey}-pad`} ref={pad} size={size} />}
      {card.free && shown && <NumberedStrokes key={`${workKey}-strokes`} cardId={card.card_id} size={size} label="The character with its strokes numbered" />}
    </div>
  )
  const slot = (glyph: string | null, before: 'empty' | 'static') => (
    <GlyphSlot key={`${card.card_id}-${shown ? 'a' : 'p'}`} ref={shown ? gifRef : undefined} glyph={glyph}
               mode={shown ? 'animate' : before} gif={shown?.media?.gif ?? null} autoplay={autoplayGif} loop={loopGif} />
  )
  const pinyinLine = (pinyin: string) => (
    <>
      <span>{pinyin}</span>
      {shown?.media?.audio && (
        <button type="button" className="btn small ghost play" onClick={onPlayAudio} aria-label="Play the pronunciation">
          <Icon name="play" /> Play <kbd>P</kbd>
        </button>
      )}
    </>
  )
  const usedBy = (chars?: CharRef[]) => (
    <UsedIn title="Used in" noCount noun="character" nouns="characters" empty="Not used in any character yet"
            chips={(chars ?? []).map((c) => ({
              key: c.id, href: `#/characters/${c.id}`, hanzi: c.hanzi, text: c.keyword ?? '',
              tooltip: [c.keyword, c.pinyin, `level ${c.level}`].filter(Boolean).join(', '),
            }))} />
  )
  const notes = (text?: string | null) => text ? (
    <div className="details-block"><div className="field-label">Notes</div><div className="notes-text">{text}</div></div>
  ) : null

  let header: React.ReactNode
  let body: React.ReactNode
  let answerBody: React.ReactNode = null

  if (card.kind === 'guest') {
    header = <LabelHeader label={p.initial} badge={it?.category_label}
                          name={it ? { text: it.name } : { text: `Who is your ${L.lc('guest')}?`, hint: true }} />
    body = field(L.t('guest'), `Type your ${L.lc('guest')}…`, false)
    if (shown) answerBody = <>{notes(it.notes)}{usedBy(shown.used_by)}</>
  } else if (card.kind === 'place') {
    header = <LabelHeader label={p.final} name={it ? { text: it.name } : { text: `Which ${L.lc('place')} is it?`, hint: true }} />
    body = field(L.t('place'), `Type your ${L.lc('place')}…`, false)
    if (shown) answerBody = (
      <>
        <div className="details-block"><div className="field-label">{L.t('spots')}</div><SpotList spots={it.spots} /></div>
        {notes(it.notes)}
        {usedBy(shown.used_by)}
      </>
    )
  } else if (card.kind === 'object') {
    header = (
      <CharHeader slot={slot(it?.glyph ?? null, 'empty')} title={{ text: p.meaning, tooltip: p.meaning }}
                  meta={it
                    ? { text: L.t('object') }
                    : { text: card.quiz ? 'Which component is it? Write it stroke by stroke.' : card.free ? 'Which component is it? Draw it, then compare.' : 'Which component is it? Write or draw it.' }} />
    )
    body = <div className="prompt-work">{writing(260)}</div>
    if (shown) answerBody = <>{notes(it.notes)}{usedBy(shown.used_by)}</>
  } else if (card.kind === 'word_read') {
    header = (
      <CharHeader slot={<div className="word-slot" lang="zh-CN">{p.word}</div>}
                  title={it ? { text: it.meaning, tooltip: it.meaning } : { text: 'Meaning', hint: true }}
                  sub={it ? { text: it.pinyin } : { text: 'Pinyin', hint: true }} />
    )
    body = shown ? typedLines('Meaning', it.meaning, typed, it.pinyin) : (
      <div className="answer-pair">
        {field('Meaning', 'Meaning…')}
        {field('Pinyin', 'jiao4 → jiào', true, typedPinyin, setTypedPinyin, pinyinRef, true)}
      </div>
    )
    if (shown) answerBody = (
      <>
        <UsedIn title="Characters" bareCount noun="character" nouns="characters" empty="No characters"
                chips={(it.chars as WordChip[]).map((c, i) => c.missing
                  ? { key: i, href: `#/characters/new?hanzi=${encodeURIComponent(c.hanzi)}`, hanzi: c.hanzi, text: 'Create character card',
                      tooltip: `${c.hanzi} is not in your characters yet`, missing: true }
                  : { key: i, href: `#/characters/${c.character_id}`, hanzi: c.hanzi, text: c.keyword ?? '', tooltip: c.keyword ?? '' })} />
        {notes(it.notes)}
      </>
    )
  } else if (card.kind === 'scene_read') {
    header = (
      <CharHeader slot={slot(p.hanzi ?? null, 'static')}
                  title={it ? { text: it.keyword, tooltip: it.keyword } : { text: 'Keyword', hint: true }}
                  sub={it ? { text: pinyinLine(it.pinyin) } : { text: 'Pinyin', hint: true }} />
    )
    body = shown ? typedLines('Keyword', it.keyword, typed, it.pinyin) : (
      <div className="answer-pair">
        {field('Keyword', 'Keyword…')}
        {field('Pinyin', 'jiao4 → jiào', true, typedPinyin, setTypedPinyin, pinyinRef, true)}
      </div>
    )
  } else {
    header = (
      <CharHeader slot={slot(it?.hanzi ?? null, 'empty')} title={{ text: p.keyword, tooltip: p.keyword }}
                  sub={it ? { text: pinyinLine(it.pinyin) }
                    : { text: card.quiz ? 'Write the character stroke by stroke.' : card.free ? 'Draw the character, then compare.' : 'Write the character.', hint: true, small: true }} />
    )
    body = <div className="prompt-work">{writing(300)}{field('Character', 'Type it if you can…')}</div>
  }
  if (shown && (card.kind === 'scene_read' || card.kind === 'scene_write'))
    answerBody = (
      <>
        <CharacterBody ch={it as Character} />
        <UsedIn title={`Used in ${L.lc('words')}`} count={shown.used_in_words_count ?? shown.used_in_words?.length ?? 0}
                noun={L.lc('word')} nouns={L.lc('words')} empty={`Not used in any ${L.lc('word')} yet`}
                chips={(shown.used_in_words ?? []).map((w) => ({ key: w.id, href: `#/words/${w.id}`, hanzi: w.text, text: w.meaning, tooltip: w.meaning }))} />
      </>
    )

  return (
    <CardLayout kind={card.kind}>
      {header}
      {/* keyed by card and step: nothing of one card's prompt (a drawing pad) is reused for the next one */}
      <div key={workKey} className="card-prompt">{body}</div>
      {phase === 'revealed' && (
        <div className="card-answer" role="region" aria-label="Answer">
          {shown ? answerBody : <p className="muted">Loading the answer…</p>}
        </div>
      )}
      {extra}
    </CardLayout>
  )
}

function QuickEdit({ card, item, onClose, onSaved }: { card: ReviewCard; item: any; onClose: () => void; onSaved: (item: any) => void }) {
  const L = useLabels()
  const isScene = card.kind === 'scene_read' || card.kind === 'scene_write'
  const isWord = card.kind === 'word_read'
  const [form, setForm] = useState<Record<string, string>>((): Record<string, string> =>
    isWord ? { meaning: item.meaning ?? '', pinyin: item.pinyin ?? '', notes: item.notes ?? '' } : isScene
      ? { keyword: item.keyword ?? '', pinyin: item.pinyin ?? '', tone: item.tone ? String(item.tone) : '', scene: item.scene ?? '', notes: item.notes ?? '' }
      : card.kind === 'object' ? { meaning: item.meaning ?? '', notes: item.notes ?? '' } : { name: item.name ?? '', notes: item.notes ?? '' },
  )
  const [category, setCategory] = useState<Category | ''>(item.category ?? '')
  const custom = useCustomLabel()
  const [err, setErr] = useState('')
  const [guest, setGuest] = useState<Match | null>(() => (isScene ? guestMatch(item.guest) : null))
  const [place, setPlace] = useState<Match | null>(() => (isScene ? placeMatch(item.place) : null))
  const [objects, setObjects] = useState<Match[]>(() => (isScene ? objectMatches(item.objects) : []))
  const first = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
  useEffect(() => first.current?.focus(), [])

  const save = async () => {
    setErr('')
    try {
      let res
      if (isScene)
        res = await api.put<Character>(`/api/content/characters/${item.id}`, {
          ...form, tone: form.tone ? Number(form.tone) : null, guest_id: guest?.id ?? null, place_id: place?.id ?? null,
          object_ids: objects.map((o) => o.id),
        })
      else if (isWord) res = await api.put(`/api/content/words/${item.id}`, form)
      else if (card.kind === 'guest') {
        res = await api.put(`/api/content/guests/${item.id}`, { ...form, category: category || null })
        await custom.save(category)
      }
      else if (card.kind === 'place') res = await api.put(`/api/content/places/${item.id}`, form)
      else res = await api.put(`/api/content/objects/${item.id}`, form)
      onSaved(res)
    } catch (e) {
      const m = e instanceof ApiError && e.missing.length ? `Missing: ${e.missing.join(', ')}. ` : ''
      setErr(m + (e as Error).message)
    }
  }
  const field = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))
  const title = isWord ? item.text : isScene ? item.hanzi : card.kind === 'guest' ? item.initial : card.kind === 'place' ? item.final : item.glyph

  return (
    <div className="quick-edit" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') save() }}>
      <div className="field-head">
        <span className="field-label">Edit {title}</span>
        <span className="tiny muted parts"><span>Ctrl+Enter to save</span><span>Esc to close</span></span>
      </div>
      {isWord ? (
        <>
          <Field label="Meaning"><input ref={(el) => { first.current = el }} value={form.meaning} onChange={field('meaning')} /></Field>
          <Field label="Pinyin"><input value={form.pinyin} onChange={(e) => pinyinChange(e, (pinyin) => setForm((f) => ({ ...f, pinyin })))} /></Field>
          <Field label="Notes"><textarea rows={3} value={form.notes} onChange={field('notes')} /></Field>
        </>
      ) : isScene ? (
        <>
          <Field label="Keyword"><input ref={(el) => { first.current = el }} value={form.keyword} onChange={field('keyword')} /></Field>
          <div className="form-row">
            <Field label="Pinyin"><input value={form.pinyin} onChange={(e) => pinyinChange(e, (pinyin) => setForm((f) => ({ ...f, pinyin })))} /></Field>
            <Field label="Tone">
              <Select value={form.tone} onChange={(tone) => setForm((f) => ({ ...f, tone }))} options={[['', '–'], ...['1', '2', '3', '4', '5'].map((t): [string, string] => [t, t])]} />
            </Field>
          </div>
          <Field as="div" label={L.t('guest')}><EntityPicker type="guest" value={guest} onChange={setGuest} /></Field>
          <Field as="div" label={L.t('place')}><EntityPicker type="place" value={place} onChange={setPlace} /></Field>
          <Field as="div" label={L.t('objects')} hint={`Order is the position in the ${L.lc('scene')}. Backspace removes the last ${L.lc('object')}.`}><ObjectTokens value={objects} onChange={setObjects} /></Field>
          <Field label={L.t('scene')}><textarea rows={5} value={form.scene} onChange={field('scene')} /></Field>
          <Field label="Notes"><textarea rows={2} value={form.notes} onChange={field('notes')} /></Field>
        </>
      ) : (
        <>
          {card.kind === 'object'
            ? <Field label="Meaning"><input ref={(el) => { first.current = el }} value={form.meaning} onChange={field('meaning')} /></Field>
            : <Field label={L.t(card.kind)}><input ref={(el) => { first.current = el }} value={form.name} onChange={field('name')} /></Field>}
          {card.kind === 'guest' && <Field label="Category"><CategorySelect value={category} onChange={setCategory} customLabel={custom.text} onCustomLabel={custom.setText} /></Field>}
          <Field label="Notes"><textarea rows={3} value={form.notes} onChange={field('notes')} /></Field>
        </>
      )}
      {err && <p className="error">{err}</p>}
      <div className="row-end">
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={save}>Save</button>
      </div>
    </div>
  )
}

/** One field of the comparison: its label, the correct answer, then what was typed, as it was typed, in muted
 *  text, the same whether it matches or not ("—" when the field was left empty). Nothing is marked right or wrong:
 *  you are the judge of your own answer. */
export function CompareRow({ label, correct, typed }: { label: string; correct: string; typed: string }) {
  const mine = (typed ?? '').trim()
  return (
    <div className="tc-row">
      <dt className="field-label">{label}</dt>
      <dd className="tc-correct">{correct}</dd>
      <dd className="tc-typed"><span className="sr-only">You typed </span>{mine || <span aria-label="nothing">—</span>}</dd>
    </div>
  )
}

/** The tooltip of a switched-off rating. */
export function offReason(L: { rating: (r: Rating) => string }): string {
  return `Not available after ${L.rating(1)} on this card in this session`
}

/** Why a rating is switched off, in a sentence, shown once it is chosen anyway: today only Too easy, after Incorrect on the same card in this
 *  session (the card was just forgotten, so the longest interval would be wrong). */
export function refusalText(rating: Rating, L: { rating: (r: Rating) => string }): string {
  return `${L.rating(rating)} isn't available after ${L.rating(1)} on this card in this session. Choose 1–3.`
}
