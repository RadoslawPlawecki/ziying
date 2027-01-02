import Select from '../components/Select'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Field from '../components/Field'
import {
  api,
  ApiError,
  newKey,
  type AnswerSide,
  type Character,
  type CharRef,
  type DrawingMode,
  type Match,
  type NextResponse,
  type Rating,
  type ReviewCard,
  type Summary,
  type WordChip,
} from '../api'
import { navigate, setLeaveGuard } from '../App'
import { useStillOpen } from '../entry'
import { CardLayout, CharHeader, GlyphSlot, LabelHeader, PinyinLine, UsedIn } from '../components/CardLayout'
import { type DrawPadHandle } from '../components/DrawPad'
import DrawingArea from '../components/DrawingArea'
import PromptLine from '../components/PromptLine'
import type { QuizSay } from '../components/WritingQuiz'
import { PHONE, useMedia } from '../components/media'
import { type StrokesHandle } from '../components/CorrectStrokes'
import { CharacterBody, SpotList } from '../components/Details'
import { type GifHandle } from '../components/GifPlayer'
import { CategorySelect, EntityPicker, guestMatch, objectMatches, ObjectTokens, placeMatch } from '../components/Pickers'
import RateButton from '../components/RateButton'
import ReviewTop from '../components/ReviewTop'
import Tip from '../components/Tip'
import TipButton, { Tipped } from '../components/TipButton'
import { suspendCard } from '../components/ItemActions'
import { pageScrollTo, pageScrollTop } from '../scroll'
import { matches } from '../shortcuts'
import { rateGuard } from '../rateGuard'
import { dismissToast, showToast, UNDO_MS } from '../components/Toast'
import { formatDuration, formatMinutes, formatNumber, plural } from '../format'
import ErrorPage, { isGone, isOffline, PartError } from '../components/ErrorPage'
import { Modal } from '../components/Pickers'
import { Presence } from '../components/Presence'
import { isUp, useKeepTrying } from '../connection'
import { keptAnswer, type KeptAnswer } from '../keptAnswer'
import { failed, itemTitle, nothingToUndo, rated, ratingUndone, saved as savedText, type Rated } from '../toastText'
import { anotherReading, pinyinChange } from '../pinyinInput'
import { ReadHere, ReadingNote } from '../components/OtherReadings'
import { suggestRating, type QuizResult } from '../quiz'
import SceneField, { sceneNames } from '../components/SceneField'
import { justEnded } from '../justEnded'
import { useLabels, useSettings } from '../settings'
import { playRatingSound } from '../sounds'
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

/** The server is not there. `kept`: the answer that could not be saved; else only the next card is waited for (`after`: the
 *  card just taken out of review). `known`: an attempt has failed, so the panel says so. */
interface Waiting {
  kept?: KeptAnswer
  after?: number
  known: boolean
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
  // another reading of the character was typed: said once each time a card is shown, before the answer
  const [asked, setAsked] = useState<{ of: string; reading: string } | null>(null)
  const pinyinRef = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [noAnswer, setNoAnswer] = useState<unknown>(null) // the answer side could not load
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const [ending, setEnding] = useState(false) // End was pressed while an answer was on its way
  const [leaving, setLeaving] = useState<{ then: () => void } | null>(null) // asked before an unsaved answer is given up
  // a rating the session rules switch off, pressed anyway: the button shakes and a line says why (nothing is saved)
  const [refused, setRefused] = useState<{ rating: Rating; n: number } | null>(null)
  const [offTip, setOffTip] = useState<HTMLElement | null>(null) // the switched-off button under the mouse or the focus
  const [busy, setBusy] = useState(false)
  // the guided drawing of one showing of a card: a canvas that is just going reports to its own card, never to the next one
  const [drawnQuiz, setDrawnQuiz] = useState<{ of: string; result: QuizResult } | null>(null)
  // the card's canvas: its own default until the control or D changes it, for this card this once
  const [drawing, setDrawing] = useState<DrawingMode>('free')
  const quizBefore = useRef<QuizResult | null>(null) // strokes corrected before a switch to Free and back
  const [drawn, setDrawn] = useState(false) // something was on the canvas when the answer was asked for
  const correct = useRef<StrokesHandle>(null)
  const [elapsed, setElapsed] = useState(0)
  const clock = useRef(0) // the milliseconds of `elapsed`, without the time spent waiting for the server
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
  const begun = useRef(false) // something of the session is on screen: from here on no error page takes its place

  const card = data?.card
  const showing = card ? workKeyOf(card, data?.reviewed ?? 0) : ''
  const quiz = card?.drawing && drawnQuiz?.of === showing ? drawnQuiz.result : null
  const other = card && phase === 'prompt' && asked?.of === showing ? asked.reading : null
  const setQuiz = useCallback((result: QuizResult | null) => setDrawnQuiz(result && { of: showing, result }), [showing])
  useEffect(() => {
    panelAt.current = phase === 'revealed' ? performance.now() : Infinity
  }, [card?.card_id, phase])
  useEffect(() => () => dismissToast(RATING_TOAST), [])
  useEffect(() => {
    setRefused(null)
    setOffTip(null)
  }, [card?.card_id, phase])
  const autoplayAudio = settings?.autoplay_audio ?? true
  const autoplayGif = settings?.autoplay_gif ?? true
  const loopGif = settings?.loop_gif ?? true
  const sound = useRef({ enabled: true, volume: 40 })
  sound.current = { enabled: settings?.rating_sounds ?? true, volume: settings?.rating_sound_volume ?? 40 }
  const suggestion = suggestRating(drawing === 'guided' ? quiz : null, {
    quiz_good_max_mistakes: settings?.quiz_good_max_mistakes ?? 0,
    quiz_hard_max_mistakes: settings?.quiz_hard_max_mistakes ?? 2,
  })

  // stopping media must never throw: callers (rating, ending the session) run it before their own work
  const stopMedia = () => {
    try {
      audio.current?.pause()
    } catch {
      /* nothing to pause */
    }
    try {
      gif.current?.stop()
    } catch {
      /* nothing to stop */
    }
  }

  const playAudio = useCallback(() => {
    const a = audio.current
    if (!a) return
    a.currentTime = 0
    a.play()?.catch?.(() => {})
  }, [])

  const takeAnswer = useCallback(
    (a: AnswerSide) => {
      setAnswer(a)
      setNoAnswer(null)
      if (!a.media?.audio) return
      const el = new Audio(a.media.audio)
      el.preload = 'auto'
      audio.current = el
      if (playOnArrival.current) playAudio()
    },
    [playAudio],
  )
  const loadAnswer = useCallback(
    (id: number) => {
      api
        .get<AnswerSide>(`/api/cards/${id}/answer`)
        .then((a) => {
          if (currentId.current === id) takeAnswer(a)
        })
        .catch((e) => {
          if (currentId.current === id) setNoAnswer(e)
        })
    },
    [takeAnswer],
  )

  const showCard = useCallback(
    (next: NextResponse) => {
      stopMedia()
      begun.current = true
      answerKey.current = newKey()
      audio.current = null
      playOnArrival.current = false
      setData(next)
      setAnswer(null)
      setNoAnswer(null)
      setTyped('')
      setTypedPinyin('')
      setAsked(null)
      setEditing(false)
      pad.current?.clear()
      setDrawnQuiz(null)
      quizBefore.current = null
      setDrawing(next.card?.drawing ?? 'free')
      setDrawn(false)
      thinkMs.current = null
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
      loadAnswer(next.card.card_id)
    },
    [loadAnswer],
  )

  useEffect(() => {
    if (phase === 'prompt') inputRef.current?.focus()
  }, [phase, data?.card?.card_id])
  // each card starts at the top of the page, also after an answer that was scrolled; the field's focus comes after it
  useLayoutEffect(() => {
    if (phase === 'prompt' && pageScrollTop() > 0) pageScrollTo(0)
  }, [phase, showing])

  /** `after`: a card just taken out of review (else the last answer counts). Answers whether a toast may name the item
   *  of the card before: not over a card it would answer, nor while the next card is not known. */
  const loadNext = useCallback(
    async (id: number, after?: number): Promise<boolean> => {
      try {
        const next = await api.get<NextResponse>(`/api/sessions/${id}/next${after == null ? '' : `?after=${after}`}`)
        setWaiting(null)
        showCard(next)
        return !next.spoiler
      } catch (e) {
        if (isOffline(e) && begun.current) {
          setWaiting({ after, known: true })
          return false
        } // the card stays
        setWaiting(null)
        setError(e)
        setPhase('error')
        return false
      }
    },
    [showCard],
  )

  const start = useCallback(() => {
    if (sid !== null) {
      void loadNext(sid)
      return
    }
    api
      .post<{ session_id: number }>('/api/sessions', scopeFromParams(params))
      .then((r) => {
        setSid(r.session_id)
        return loadNext(r.session_id)
      })
      .catch((e) => {
        setError(e)
        setPhase('error')
      })
  }, [params, loadNext, sid])
  useEffect(() => {
    if (started.current) return
    started.current = true
    const kept = keptAnswer.get()
    if (!kept) {
      start()
      return
    }
    // reloaded while an answer waited: the same card, its answer and the rating given, sent at once
    setSid(kept.sid)
    setData(kept.data)
    setTyped(kept.typed)
    setTypedPinyin(kept.typedPinyin)
    setDrawing(kept.drawing)
    begun.current = true
    currentId.current = kept.body.card_id
    answerKey.current = kept.key
    clock.current = kept.elapsed * 1000
    setElapsed(kept.elapsed)
    if (kept.answer) takeAnswer(kept.answer)
    else loadAnswer(kept.body.card_id)
    setPhase('revealed')
    setWaiting({ kept, known: false })
  }, [start, takeAnswer, loadAnswer])

  // the timer stands still while the server is waited for
  const paused = !!waiting
  useEffect(() => {
    if (paused) return
    let at = Date.now()
    const count = () => {
      const now = Date.now()
      clock.current += now - at
      at = now
      setElapsed(Math.floor(clock.current / 1000))
    }
    const t = window.setInterval(count, 1000)
    return () => {
      window.clearInterval(t)
      clock.current += Date.now() - at
    }
  }, [paused])

  useEffect(() => () => stopMedia(), [])

  const reveal = useCallback(() => {
    if (phase !== 'prompt' || !card) return
    const reading = card.kind === 'scene_read' && asked?.of !== showing ? anotherReading(typedPinyin, card.prompt.other_readings) : null
    if (reading) {
      setAsked({ of: showing, reading })
      pinyinRef.current?.focus()
      pinyinRef.current?.select()
      return
    }
    thinkMs.current = Math.round(performance.now() - shownAt.current)
    setDrawn(!(pad.current?.isEmpty() ?? true))
    setPhase('revealed')
    const focused = document.activeElement
    if (focused instanceof HTMLElement) focused.blur() // the focus may be on either answer field
    // the key press that reveals is the user gesture that lets the browser play audio
    if (autoplayAudio && (card.kind === 'scene_read' || card.kind === 'scene_write')) {
      if (audio.current) playAudio()
      else playOnArrival.current = true
    }
    // no scrolling: the answer's header (and its stroke animation) is where the prompt's was
  }, [phase, card, autoplayAudio, playAudio, asked, showing, typedPinyin])

  /** Guided or Free for the shown card; the canvas starts empty. Free has no checks, so it suggests no rating. */
  const switchDrawing = useCallback(
    (to: DrawingMode) => {
      if (quiz) quizBefore.current = quiz
      setQuiz(to === 'guided' && quizBefore.current ? { ...quizBefore.current, completed: false } : null)
      setDrawing(to)
    },
    [quiz, setQuiz],
  )

  const givenUp = useRef<string | null>(null) // the key of an answer left unsaved: it is not sent any more
  /** Stores an answer and goes on. When the server is not there, the answer is kept and the card stays. */
  const send = useCallback(
    async (a: KeptAnswer): Promise<void> => {
      const keep = (sent: boolean) => {
        if (givenUp.current === a.key) return
        const kept = { ...a, sent: a.sent || sent }
        keptAnswer.set(kept)
        setWaiting({ kept, known: true })
      }
      // asked first: an answer that never left can be called unsaved, one sent without a reply may have been stored
      if (!(await isUp())) return keep(false)
      if (givenUp.current === a.key) return
      keptAnswer.set({ ...a, sent: true }) // a reload from here on sends it again, with the same key
      let saved: Rated & { title: string }
      try {
        saved = await api.post<Rated & { title: string }>(`/api/sessions/${a.sid}/answer`, a.body, { key: a.key })
      } catch (e) {
        if (isOffline(e)) return keep(true)
        keptAnswer.drop()
        setWaiting(null)
        showToast({ kind: 'error', text: failed.rating(null, (e as Error).message) })
        if (isGone(e)) await loadNext(a.sid) // the card was deleted meanwhile
        return
      }
      keptAnswer.drop()
      if (givenUp.current === a.key) return
      const naming = await loadNext(a.sid)
      // what was stored, in the server's numbers, once Undo can take it back
      showToast({
        id: RATING_TOAST,
        text: rated(naming || !a.data.card ? saved.title : L.kind(a.data.card.kind), L.rating(a.body.rating), saved),
        ms: UNDO_MS,
        undo: true,
        action: { label: 'Undo', run: () => undoLast.current() },
      })
    },
    [loadNext, L],
  )

  /** `source`: how it was given, stored with the answer: click, tap or key:<the key's code>. */
  const rate = useCallback(
    async (rating: Rating, source: string) => {
      if (phase !== 'revealed' || !card || sid === null || lock.current || waiting) return
      if (performance.now() - panelAt.current < rateGuard.ms) return // the second half of a double press
      if (card.buttons.find((b) => b.rating === rating)?.disabled) {
        // Too easy after Incorrect: say why, save nothing
        setRefused((r) => ({ rating, n: (r?.n ?? 0) + 1 }))
        setOffTip(null) // the line above the buttons says it now; the tooltip would cover it
        return
      }
      lock.current = true
      setBusy(true)
      stopMedia() // the character audio stops before the tone
      playRatingSound(rating, sound.current)
      const given: KeptAnswer = {
        key: answerKey.current,
        sid,
        sent: false,
        body: {
          card_id: card.card_id,
          rating,
          ...typedPayload(card.kind, typed, typedPinyin),
          think_ms: thinkMs.current,
          quiz_mistakes: quiz?.attempted ? quiz.mistakes : null,
          drawing: card.kind === 'scene_write' || card.kind === 'object' ? drawing : null,
          source,
          answered_at: new Date().toISOString(),
        },
        hash: window.location.hash,
        data: data!,
        answer,
        typed,
        typedPinyin,
        drawing,
        elapsed: Math.floor(clock.current / 1000),
      }
      keptAnswer.set(given)
      await send(given)
      lock.current = false
      setBusy(false)
    },
    [phase, card, sid, typed, typedPinyin, quiz, send, data, answer, drawing, waiting],
  )

  // the server is not there: the kept answer again (the same key and time), else the next card
  const tryNow = useKeepTrying(paused, async () => {
    if (!waiting || sid === null) return false
    if (waiting.kept) await send(waiting.kept)
    else if (await isUp()) await loadNext(sid, waiting.after)
    return false // the next card ends the waiting, and this with it
  })
  const resumed = waiting?.kept && !waiting.known
  useEffect(() => {
    if (resumed) tryNow()
  }, [resumed]) // eslint-disable-line react-hooks/exhaustive-deps
  // leaving with an answer that is not saved asks first, whichever way out it is
  const unsaved = !!waiting?.kept
  useEffect(() => {
    if (!unsaved) return
    return setLeaveGuard((_to, go) => {
      setLeaving({ then: go })
      return false
    })
  }, [unsaved])
  const leaveUnsaved = () => {
    givenUp.current = waiting?.kept?.key ?? null
    keptAnswer.drop()
    setLeaveGuard(null)
    leaving?.then()
  }

  const undo = useCallback(async () => {
    if (sid === null || busy || lock.current || waiting) return
    lock.current = true
    setBusy(true)
    dismissToast(RATING_TOAST)
    try {
      const res = await api.post<{ card: ReviewCard }>(`/api/sessions/${sid}/undo`)
      // the server may have gone back to the Reviews phase: take the phase and its progress from there,
      // and show the card that was undone
      const now = await api.get<NextResponse>(`/api/sessions/${sid}/next`).catch(() => null)
      showCard({
        done: false,
        card: res.card,
        counts: now?.counts ?? data?.counts ?? { learning: 0, review: 0, new: 0 },
        reviewed: now?.reviewed ?? Math.max(0, (data?.reviewed ?? 1) - 1),
        phase: now?.phase ?? data?.phase,
        progress: now?.progress,
      })
      // named by what the card shows: it asks for the rest again
      const p = res.card.prompt
      showToast({ id: RATING_TOAST, text: ratingUndone(p.hanzi ?? p.word ?? p.initial ?? p.final ?? p.keyword ?? p.meaning ?? L.kind(res.card.kind)) })
    } catch (e) {
      showToast(isGone(e) ? { id: RATING_TOAST, text: nothingToUndo() } : { id: RATING_TOAST, kind: 'error', text: failed.undo((e as Error).message) })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }, [sid, busy, data, showCard, L, waiting])
  undoLast.current = undo

  // Never show again: at once, with Undo in a toast (8 s, or Ctrl+Z); undone, the card comes back in this session
  const suspend = useCallback(async () => {
    if (!card || sid === null || lock.current || waiting) return
    if (performance.now() - panelAt.current < rateGuard.ms) return // the second half of a double tap on Show answer
    lock.current = true
    try {
      let first = true // not again after Undo: the card on screen stays
      await suspendCard(card.card_id, true, L.kind(card.kind), async () => {
        if (first) {
          first = false
          return loadNext(sid, card.card_id)
        }
      })
    } finally {
      lock.current = false
    }
  }, [card, sid, loadNext, L, waiting])

  const startNew = useCallback(async () => {
    if (sid === null || busy || waiting) return
    setBusy(true)
    try {
      await api.post(`/api/sessions/${sid}/phase`, { phase: 'new' })
      await loadNext(sid)
    } catch (e) {
      showToast({ kind: 'error', text: failed.other((e as Error).message) })
    } finally {
      setBusy(false)
    }
  }, [sid, busy, loadNext, waiting])

  const phone = useMedia(PHONE)
  const stillOpen = useStillOpen()
  const end = useCallback(async () => {
    stopMedia()
    if (sid === null) return navigate('/')
    if (busy) return setEnding(true) // an answer is on its way: first what becomes of it
    if (waiting?.kept) return setLeaving({ then: () => navigate('/') })
    // left while it was ending: the page opened since stays, and the summary's ratings stay closed
    const openSummary = (reviewed: unknown) => {
      if (!stillOpen()) return
      justEnded.id = sid
      navigate(reviewed ? `/summary/${sid}` : '/')
    }
    try {
      const s = await api.post<Summary>(`/api/sessions/${sid}/end`)
      if (stillOpen() && s.new_milestones?.length) sessionStorage.setItem(MILESTONE_KEY, JSON.stringify(s.new_milestones))
      openSummary(s.reviewed)
    } catch (e) {
      // not there: the summary's page waits for it; every answer is saved
      if (isOffline(e)) openSummary(data?.reviewed || waiting)
      else showToast({ kind: 'error', text: failed.other((e as Error).message) })
    }
  }, [sid, waiting, data, busy, stillOpen])
  useEffect(() => {
    if (ending && !busy) {
      setEnding(false)
      void end()
    }
  }, [ending, busy, end])

  // keyboard: type → Enter → 1–4, plus C, D, E, P, Space, Ctrl+Z, Ctrl+S, Esc
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (leaving) return // the dialog's own keys
      if (editing) {
        if (e.key === 'Escape') setEditing(false)
        return
      }
      const target = e.target as HTMLElement
      const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      // the keys are the registry's (shortcuts.ts), so the shortcuts sheet lists these
      if (matches(e, 'end')) {
        e.preventDefault()
        end()
        return
      }
      if (matches(e, 'undo') && (!inField || (typed === '' && typedPinyin === ''))) {
        e.preventDefault()
        undo()
        return
      }
      if (target.closest?.('.toast-box') && (e.key === 'Enter' || e.key === ' ')) return // the toast's own buttons
      // a key held down acts once: Enter never shows an answer and then rates it, a number never rates twice
      if (e.repeat && (e.key === 'Enter' || (!inField && matches(e, 'rate')))) {
        e.preventDefault()
        return
      }
      if (phase === 'prompt') {
        if (matches(e, 'reveal')) {
          e.preventDefault()
          reveal()
        } else if (matches(e, 'clearPad') && !inField && pad.current) {
          e.preventDefault()
          pad.current.clear()
        } else if (matches(e, 'drawMode') && !inField && card?.strokes) {
          e.preventDefault()
          if (!e.repeat) switchDrawing(drawing === 'free' ? 'guided' : 'free')
        }
        return
      }
      if (phase === 'revealed') {
        if (matches(e, 'neverShow')) {
          e.preventDefault()
          suspend()
          return
        }
        if (inField && (target as HTMLInputElement).type !== 'checkbox') return
        if (matches(e, 'rate')) {
          e.preventDefault()
          rate(RATING_KEYS[e.key], `key:${e.code || e.key}`)
        } else if (matches(e, 'rateGood')) {
          // Good, or the rating button that has the focus
          e.preventDefault()
          const focused = target.closest?.<HTMLElement>('.rate')?.dataset.rating
          rate(focused ? RATING_KEYS[focused] : 3, `key:${e.code || e.key}`)
        } else if (matches(e, 'play')) {
          if (card?.kind !== 'word_read') {
            e.preventDefault()
            playAudio()
          }
        } // words have no audio
        else if (matches(e, 'replay')) {
          e.preventDefault()
          ;(correct.current ?? gif.current)?.restart()
        } else if (matches(e, 'edit') && !waiting) {
          e.preventDefault()
          setEditing(true)
        }
      }
      if (phase === 'transition' && e.key === 'Enter') {
        e.preventDefault()
        startNew()
      }
      if (phase === 'done' && e.key === 'Enter') end()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [leaving, phase, editing, typed, typedPinyin, reveal, rate, undo, suspend, end, startNew, playAudio, card, drawing, switchDrawing, waiting])

  // the counter and the bar cover the current phase only (an older server: the whole session)
  const done = data?.progress?.done ?? data?.reviewed ?? 0
  const left = data?.progress ? data.progress.left : data ? data.counts.learning + data.counts.review + data.counts.new : 0
  const total = done + left
  const position = Math.min(total, done + (card ? 1 : 0))
  const phaseLabel = data?.phase ? PHASE_LABEL[data.phase] : null
  const kept = waiting?.kept?.body.rating // the rating that waits to be saved
  const scope = describeFilter(scopeFromParams(params), L)
  const bar = (
    <div
      className="progress"
      role="progressbar"
      aria-label={phaseLabel ? `${phaseLabel} progress` : 'Session progress'}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
    >
      <span style={{ width: total ? `${(done / total) * 100}%` : '0%' }} />
    </div>
  )

  return (
    <div className={`review kind-${card?.kind ?? 'none'} is-${phase}`}>
      {phone ? (
        <ReviewTop
          type={card ? L.kind(card.kind) : null}
          phase={phaseLabel}
          position={position}
          total={data ? total : 0}
          counts={data?.counts ?? null}
          elapsed={elapsed}
          scope={scope}
          level={card?.level ?? null}
          onEnd={end}
        >
          {bar}
        </ReviewTop>
      ) : (
        <>
          <div className="review-top">
            <TipButton className="btn ghost small" onClick={end} tip="End the session and go back" describe>
              <span className="key-label">End</span> <kbd>Esc</kbd>
            </TipButton>
            {card && <span className="card-type">{L.kind(card.kind)}</span>}
            {data && total > 0 && (
              <span className="phase-counter parts">
                {phaseLabel && <b>{phaseLabel}</b>}
                <span>
                  {formatNumber(position)} of {formatNumber(total)}
                </span>
                {card?.level != null && <span>Level {card.level}</span>}
              </span>
            )}
            <span className="spacer" />
            {data && (
              <Tipped className="queue-counts" tip="Cards left: in learning, reviews, new">
                <span>{data.counts.learning} learning</span>
                <span>{data.counts.review} reviews</span>
                <span>{data.counts.new} new</span>
              </Tipped>
            )}
            <span className="muted review-timer">{formatDuration(elapsed)}</span>
          </div>
          {bar}
          <p className="tiny muted review-scope">{scope}</p>
        </>
      )}

      {phase === 'loading' && <p className="muted center">Loading…</p>}
      {phase === 'error' && <ErrorPage error={error} retry={start} gone={{ what: 'session', list: 'Dashboard', href: '/' }} />}
      {phase === 'transition' && data?.transition && (
        <div className="done-box phase-break" role="region" aria-label="Reviews done">
          <h1>Reviews done</h1>
          <p className="muted">
            {plural(data.transition.reviewed, 'card')} in {formatMinutes(data.transition.seconds)}
          </p>
          <div className="button-row center-row">
            <button className="btn primary big" onClick={startNew} disabled={busy || !!waiting}>
              <span className="key-label">Start {plural(data.transition.new_cards, 'new card')}</span> <kbd>Enter</kbd>
            </button>
            <button className="btn big" onClick={end}>
              <span className="key-label">Finish session</span> <kbd>Esc</kbd>
            </button>
          </div>
          {waiting && <WaitingLine waiting={waiting} onTry={tryNow} />}
        </div>
      )}
      {phase === 'done' && (
        <div className="done-box">
          <h1>All done for now</h1>
          <p className="muted">Nothing else is due in this session.</p>
          <button className="btn primary big" onClick={end}>
            <span className="key-label">See session summary</span> <kbd>Enter</kbd>
          </button>
        </div>
      )}

      {card && (phase === 'prompt' || phase === 'revealed') && (
        <div className="review-body">
          <CardView
            card={card}
            step={data?.reviewed ?? 0}
            phase={phase}
            answer={answer}
            typed={typed}
            setTyped={setTyped}
            inputRef={inputRef}
            pad={pad}
            typedPinyin={typedPinyin}
            setTypedPinyin={setTypedPinyin}
            pinyinRef={pinyinRef}
            other={other}
            drawing={drawing}
            onDrawing={switchDrawing}
            quizBefore={quizBefore.current}
            drawn={drawn}
            correct={correct}
            noAnswer={noAnswer}
            onLoadAnswer={() => loadAnswer(card.card_id)}
            onQuiz={setQuiz}
            gifRef={gif}
            autoplayGif={autoplayGif}
            loopGif={loopGif}
            onPlayAudio={playAudio}
            extra={
              editing && answer ? (
                <QuickEdit
                  card={card}
                  item={answer.item}
                  onClose={() => setEditing(false)}
                  onSaved={(item) => {
                    setAnswer((a) => (a ? { ...a, item: { ...a.item, ...item } } : a))
                    setEditing(false)
                    const it = { ...answer.item, ...item }
                    showToast({ text: savedText(itemTitle(it.hanzi ?? it.text ?? it.initial ?? it.final ?? it.glyph, it.pinyin ?? it.name ?? it.meaning)) })
                  }}
                />
              ) : null
            }
          />

          {phase === 'prompt' && (
            <div className="reveal-row">
              <button className="btn primary big" onClick={reveal}>
                <span className="key-label">Show answer</span> <kbd>Enter</kbd>
              </button>
            </div>
          )}

          {phase === 'revealed' && (
            <>
              <div className="rating-panel">
                <div className="rating-head">
                  <span>How well did you know it?</span>
                  {suggestion ? (
                    <span className="suggestion">
                      Suggested from your drawing: {L.rating(suggestion.rating)}, {suggestion.reason}
                    </span>
                  ) : (
                    <span className="tiny muted parts rate-keys">
                      {(card.kind.startsWith('scene')
                        ? ['E edit', 'P audio', 'Space replay strokes']
                        : card.kind === 'object'
                          ? ['E edit', 'Space replay strokes']
                          : ['E edit']
                      )
                        .concat('Ctrl+Z undo')
                        .map((k) => (
                          <span key={k}>{k}</span>
                        ))}
                    </span>
                  )}
                  <TipButton className="never" tip="Never show again (Ctrl+S)" aria-keyshortcuts="Control+S" onClick={suspend} disabled={!!waiting}>
                    Never show again
                  </TipButton>
                </div>
                <p className="rate-refusal" aria-live="polite">
                  {refused && card.buttons.some((b) => b.rating === refused.rating && b.disabled) && refusalText(refused.rating, L)}
                </p>
                {waiting && <WaitingLine waiting={waiting} onTry={tryNow} />}
                <div
                  className="rating-buttons"
                  onPointerDown={(e) => {
                    pointer.current = e.pointerType
                  }}
                >
                  {card.buttons.map((b) => (
                    // a button the session rules switch off stays in its place with the same content, greyed, and
                    // focusable (aria-disabled, not disabled); its reason is in the tooltip and the description
                    <RateButton
                      key={b.rating}
                      rating={b.rating}
                      next={b}
                      kept={kept === b.rating}
                      className={`${suggestion?.rating === b.rating ? ' suggested' : ''}${b.disabled ? ' is-disabled' : ''}${refused?.rating === b.rating && b.disabled ? ` is-shaking shake-${refused.n % 2 ? 'a' : 'b'}` : ''}${kept === b.rating ? ' is-kept' : ''}`}
                      disabled={kept !== b.rating && (busy || !!waiting)}
                      aria-disabled={b.disabled || kept === b.rating || undefined}
                      aria-pressed={kept === b.rating || undefined}
                      onClick={() => {
                        rate(b.rating, ['touch', 'pen'].includes(pointer.current) ? 'tap' : 'click')
                        pointer.current = ''
                      }}
                      {...(b.disabled && {
                        onMouseEnter: (e: { currentTarget: HTMLElement }) => setOffTip(e.currentTarget),
                        onFocus: (e: { currentTarget: HTMLElement }) => setOffTip(e.currentTarget),
                        onMouseLeave: () => setOffTip(null),
                        onBlur: () => setOffTip(null),
                      })}
                      aria-describedby={b.disabled ? 'rate-off-reason' : suggestion?.rating === b.rating ? 'suggestion-reason' : undefined}
                    />
                  ))}
                </div>
                {card.buttons.some((b) => b.disabled) && (
                  <span id="rate-off-reason" hidden>
                    {offReason(L)}
                  </span>
                )}
                {offTip && (
                  <Tip id="rate-off-tip" anchor={offTip}>
                    {offReason(L)}
                  </Tip>
                )}
                {suggestion && (
                  <span id="suggestion-reason" className="sr-only">
                    Suggested from your drawing: {suggestion.reason}
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      )}
      <Presence>
        {leaving && (
          <Modal
            title={waiting?.kept?.sent ? 'Your last answer may not be saved' : 'Your last answer is not saved yet'}
            size="confirm"
            onClose={() => setLeaving(null)}
            footer={
              <>
                <span className="spacer" />
                <button type="button" className="btn" autoFocus onClick={() => setLeaving(null)}>
                  Stay
                </button>
                <button type="button" className="btn danger" onClick={leaveUnsaved}>
                  Leave without saving
                </button>
              </>
            }
          >
            <p>
              {waiting?.kept?.sent
                ? 'It was sent, but Ziying stopped before it replied. If you leave, it is not sent again.'
                : 'Ziying is not running. If you leave, this answer is lost.'}
            </p>
          </Modal>
        )}
      </Presence>
    </div>
  )
}

/** Why nothing goes on, and what happens by itself. */
function WaitingLine({ waiting, onTry }: { waiting: Waiting; onTry: () => void }) {
  if (!waiting.known)
    return (
      <p className="rate-wait muted" role="status">
        Saving your last answer…
      </p>
    )
  return (
    <p className="rate-wait" role="status">
      <span>Ziying is not running. {waiting.kept ? 'Your answer is kept and will be saved when it is back.' : 'The next card comes when it is back.'}</span>
      <button type="button" className="btn small" onClick={onTry}>
        Try again
      </button>
    </p>
  )
}

/** One showing of a card: the card and the session's step. */
const workKeyOf = (card: ReviewCard, step: number) => `${card.card_id}-${step}`

/** One card on both sides: the same container and header, so revealing the answer moves nothing
 *  that was visible. The prompt body (typed answer, drawing) stays, read only, above the answer. */
function CardView({
  card,
  step,
  phase,
  answer,
  typed,
  setTyped,
  typedPinyin,
  setTypedPinyin,
  pinyinRef,
  other,
  inputRef,
  pad,
  drawing,
  onDrawing,
  quizBefore,
  drawn,
  correct,
  onQuiz,
  gifRef,
  autoplayGif,
  loopGif,
  onPlayAudio,
  extra,
  noAnswer,
  onLoadAnswer,
}: {
  noAnswer: unknown
  onLoadAnswer: () => void
  /** another reading that was typed (ReadingNote) */
  pinyinRef: React.RefObject<HTMLInputElement | null>
  other: string | null
  card: ReviewCard
  step: number
  phase: Phase
  answer: AnswerSide | null
  typed: string
  setTyped: (s: string) => void
  typedPinyin: string
  setTypedPinyin: (s: string) => void
  inputRef: React.RefObject<HTMLInputElement | null>
  pad: React.RefObject<DrawPadHandle | null>
  onQuiz: (r: QuizResult) => void
  drawing: DrawingMode
  onDrawing: (m: DrawingMode) => void
  quizBefore: QuizResult | null
  drawn: boolean
  correct: React.RefObject<StrokesHandle | null>
  gifRef: React.RefObject<GifHandle | null>
  autoplayGif: boolean
  loopGif: boolean
  onPlayAudio: () => void
  extra?: React.ReactNode
}) {
  const L = useLabels()
  const p = card.prompt
  const shown = phase === 'revealed' && answer ? answer : null // the answer side, once it has arrived
  const it = shown?.item
  const readOnly = phase !== 'prompt'
  const twoFields = TWO_FIELDS.has(card.kind)
  const [inField, setInField] = useState<'first' | 'pinyin' | null>(null) // the answer field that has the focus
  const [say, setSay] = useState<QuizSay | null>(null) // what Guided says in place of the prompt's sentence

  /** Two-field cards: Tab and Shift+Tab move between the two fields only (Enter reveals, as everywhere). */
  const trapTab = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!twoFields || e.key !== 'Tab') return
    e.preventDefault()
    const other = e.currentTarget === inputRef.current ? pinyinRef.current : inputRef.current
    other?.focus()
  }
  /** Two-field cards: while one field has the focus, a `Tab` key cap stands after the label of the other, where Tab goes; screen
   *  readers get a sentence with each field instead. */
  const field = (
    label: string,
    placeholder: string,
    optional = true,
    value = typed,
    onChange = setTyped,
    ref: React.RefObject<HTMLInputElement | null> | null = inputRef,
    pinyin = false,
  ) => {
    const id = pinyin ? 'pinyin' : 'first'
    const goesTo = pinyin ? (card.kind === 'scene_read' ? 'Keyword' : 'Meaning') : 'Pinyin'
    const hintId = twoFields ? `tab-hint-${id}` : undefined
    return (
      <div className="answer-field">
        <div className="field-head">
          <span className="field-name">
            <span className="field-label key-label">{label}</span>
            {twoFields && !readOnly && inField !== null && inField !== id && (
              <kbd className="key-hint" aria-hidden="true">
                Tab
              </kbd>
            )}
          </span>
          {optional && <span className="muted tiny">Optional</span>}
        </div>
        <input
          ref={ref ?? undefined}
          className="answer-input"
          value={value}
          placeholder={placeholder}
          readOnly={readOnly}
          onChange={(e) => (pinyin ? pinyinChange(e, onChange) : onChange(e.target.value))}
          onKeyDown={trapTab}
          onFocus={() => setInField(id)}
          onBlur={() => setInField(null)}
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          aria-describedby={hintId}
        />
        {hintId && (
          <span id={hintId} className="sr-only">
            Press Tab to move to {goesTo}
          </span>
        )}
        {pinyin && card.kind === 'scene_read' && <ReadingNote reading={other} scene={!!p.has_scene} />}
      </div>
    )
  }
  /** The answer side of a two-field card: one row per field with the correct answer, then what was typed, plain
   *  (you judge it, the app never marks it), under one "You typed" heading. */
  const typedLines = (label: string, correct: string, mine: string, correctPinyin: string) => (
    <dl className="typed-compare" aria-label="Your answer">
      <div className="tc-row tc-head" aria-hidden="true">
        <dt />
        <dd />
        <dd className="tc-col">You typed</dd>
      </div>
      <CompareRow label={label} correct={correct} typed={mine} />
      <CompareRow label="Pinyin" correct={correctPinyin} typed={typedPinyin} />
    </dl>
  )
  // the writing area stays after the reveal (what you wrote, next to the answer); the quiz stops taking strokes.
  // Keyed by card and session step: a card shown again (a learning step) starts with a fresh quiz and message.
  // Each child has a key of its own: two siblings with one key left a pad behind on the next card (a word card).
  const workKey = workKeyOf(card, step)
  const writing = (wide: number) => (
    <DrawingArea
      cardId={card.card_id}
      workKey={workKey}
      wide={wide}
      mode={drawing}
      strokes={!!card.strokes}
      onMode={onDrawing}
      pad={pad}
      before={quizBefore}
      onQuiz={onQuiz}
      onSay={setSay}
      frozen={readOnly}
      glyph={it?.hanzi ?? it?.glyph ?? null}
      drawn={drawn}
      correct={correct}
    />
  )
  const slot = (glyph: string | null, before: 'empty' | 'static') => (
    <GlyphSlot
      key={`${card.card_id}-${shown ? 'a' : 'p'}`}
      ref={shown ? gifRef : undefined}
      glyph={glyph}
      mode={shown ? 'animate' : before}
      gif={shown?.media?.gif ?? null}
      autoplay={autoplayGif}
      loop={loopGif}
    />
  )
  /** A drawn card's sentence, in the mode it is in. */
  const promptLine = (guided: string, free: string) => {
    const [text, other] = drawing === 'guided' ? [guided, free] : [free, guided]
    return <PromptLine text={text} other={card.strokes ? other : undefined} say={drawing === 'guided' ? say : null} />
  }
  const pinyinLine = (pinyin: string) => <PinyinLine pinyin={pinyin} onPlay={shown?.media?.audio ? onPlayAudio : undefined} />
  const usedBy = (chars?: CharRef[]) => (
    <UsedIn
      title="Used in"
      noCount
      noun="character"
      nouns="characters"
      empty="Not used in any character yet"
      chips={(chars ?? []).map((c) => ({
        key: c.id,
        href: `#/characters/${c.id}`,
        hanzi: c.hanzi,
        text: c.keyword ?? '',
        tooltip: [c.keyword, c.pinyin, `level ${c.level}`].filter(Boolean).join(', '),
      }))}
    />
  )
  const notes = (text?: string | null) =>
    text ? (
      <div className="details-block">
        <div className="field-label">Notes</div>
        <div className="notes-text">{text}</div>
      </div>
    ) : null

  let header: React.ReactNode
  let body: React.ReactNode
  let answerBody: React.ReactNode = null

  if (card.kind === 'guest') {
    header = <LabelHeader label={p.initial} badge={it?.category} name={it ? { text: it.name } : { text: `Who is your ${L.lc('guest')}?`, hint: true }} />
    body = field(L.t('guest'), `Type your ${L.lc('guest')}…`, false)
    if (shown)
      answerBody = (
        <>
          {notes(it.notes)}
          {usedBy(shown.used_by)}
        </>
      )
  } else if (card.kind === 'place') {
    header = <LabelHeader label={p.final} name={it ? { text: it.name } : { text: `Which ${L.lc('place')} is it?`, hint: true }} />
    body = field(L.t('place'), `Type your ${L.lc('place')}…`, false)
    if (shown)
      answerBody = (
        <>
          <div className="details-block">
            <div className="field-label">{L.t('spots')}</div>
            <SpotList spots={it.spots} />
          </div>
          {notes(it.notes)}
          {usedBy(shown.used_by)}
        </>
      )
  } else if (card.kind === 'object') {
    header = (
      <CharHeader
        slot={slot(it?.glyph ?? null, 'empty')}
        title={{ text: p.meaning }}
        meta={
          it
            ? { text: L.t('object') }
            : { text: promptLine('Which component is it? Write it stroke by stroke.', 'Which component is it? Draw it, then compare.') }
        }
      />
    )
    body = <div className="prompt-work">{writing(260)}</div>
    if (shown)
      answerBody = (
        <>
          {notes(it.notes)}
          {usedBy(shown.used_by)}
        </>
      )
  } else if (card.kind === 'word_read') {
    header = (
      <CharHeader
        slot={
          <div className="word-slot" lang="zh-CN">
            {p.word}
          </div>
        }
        title={it ? { text: it.meaning } : { text: 'Meaning', hint: true }}
        sub={it ? { text: it.pinyin } : { text: 'Pinyin', hint: true }}
      />
    )
    body = shown ? (
      typedLines('Meaning', it.meaning, typed, it.pinyin)
    ) : (
      <div className="answer-pair">
        {field('Meaning', 'Meaning…')}
        {field('Pinyin', 'jiao4 → jiào', true, typedPinyin, setTypedPinyin, pinyinRef, true)}
      </div>
    )
    if (shown)
      answerBody = (
        <>
          <UsedIn
            title="Characters"
            bareCount
            noun="character"
            nouns="characters"
            chips={(it.chars as WordChip[]).map((c, i) =>
              c.missing
                ? {
                    key: i,
                    href: `#/characters/new?hanzi=${encodeURIComponent(c.hanzi)}`,
                    hanzi: c.hanzi,
                    text: 'Create character card',
                    tooltip: `${c.hanzi} is not in your characters yet`,
                    missing: true,
                  }
                : {
                    key: i,
                    href: `#/characters/${c.character_id}`,
                    hanzi: c.hanzi,
                    text: (c.reading ? c.reading_meaning : c.keyword) ?? '',
                    reading: c.reading,
                  },
            )}
          >
            <ReadHere chars={it.chars as WordChip[]} />
          </UsedIn>
          {notes(it.notes)}
        </>
      )
  } else if (card.kind === 'scene_read') {
    header = (
      <CharHeader
        slot={slot(p.hanzi ?? null, 'static')}
        title={it ? { text: it.keyword } : { text: 'Keyword', hint: true }}
        sub={it ? { text: pinyinLine(it.pinyin) } : { text: 'Pinyin', hint: true }}
      />
    )
    body = shown ? (
      typedLines('Keyword', it.keyword, typed, it.pinyin)
    ) : (
      <div className="answer-pair">
        {field('Keyword', 'Keyword…')}
        {field('Pinyin', 'jiao4 → jiào', true, typedPinyin, setTypedPinyin, pinyinRef, true)}
      </div>
    )
  } else {
    header = (
      <CharHeader
        slot={slot(it?.hanzi ?? null, 'empty')}
        title={{ text: p.keyword }}
        sub={
          it
            ? { text: pinyinLine(it.pinyin) }
            : { text: promptLine('Write the character stroke by stroke.', 'Draw the character, then compare.'), hint: true, small: true }
        }
      />
    )
    body = <div className="prompt-work">{writing(300)}</div>
  }
  const usedInWords = shown?.used_in_words_count ?? shown?.used_in_words?.length ?? 0
  if (shown && (card.kind === 'scene_read' || card.kind === 'scene_write'))
    answerBody = (
      <>
        <CharacterBody ch={it as Character} />
        {usedInWords > 0 && (
          <UsedIn
            title={`Used in ${L.lc('words')}`}
            count={usedInWords}
            noun={L.lc('word')}
            nouns={L.lc('words')}
            chips={(shown.used_in_words ?? []).map((w) => ({ key: w.id, href: `#/words/${w.id}`, hanzi: w.text, text: w.meaning, tooltip: w.meaning }))}
          />
        )}
      </>
    )

  return (
    <CardLayout kind={card.kind}>
      {header}
      {/* keyed by card and step: nothing of one card's prompt (a drawing pad) is reused for the next one */}
      <div key={workKey} className="card-prompt">
        {body}
      </div>
      {phase === 'revealed' && (
        <div className="card-answer" role="region" aria-label="Answer">
          {shown ? (
            answerBody
          ) : noAnswer != null ? (
            <PartError error={noAnswer} retry={onLoadAnswer} gone="card" />
          ) : (
            <p className="muted">Loading the answer…</p>
          )}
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
    isWord
      ? { meaning: item.meaning ?? '', pinyin: item.pinyin ?? '', notes: item.notes ?? '' }
      : isScene
        ? { keyword: item.keyword ?? '', pinyin: item.pinyin ?? '', tone: item.tone ? String(item.tone) : '', scene: item.scene ?? '', notes: item.notes ?? '' }
        : card.kind === 'object'
          ? { meaning: item.meaning ?? '', notes: item.notes ?? '' }
          : { name: item.name ?? '', notes: item.notes ?? '' },
  )
  const [category, setCategory] = useState(item.category_id != null ? String(item.category_id) : '')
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
          ...form,
          tone: form.tone ? Number(form.tone) : null,
          guest_id: guest?.id ?? null,
          place_id: place?.id ?? null,
          object_ids: objects.map((o) => o.id),
        })
      else if (isWord) res = await api.put(`/api/content/words/${item.id}`, form)
      else if (card.kind === 'guest') res = await api.put(`/api/content/guests/${item.id}`, { ...form, category_id: Number(category) || null })
      else if (card.kind === 'place') res = await api.put(`/api/content/places/${item.id}`, form)
      else res = await api.put(`/api/content/objects/${item.id}`, form)
      onSaved(res)
    } catch (e) {
      const m = e instanceof ApiError && e.missing.length ? `Missing: ${e.missing.join(', ')}. ` : ''
      setErr(m + (e as Error).message)
    }
  }
  const field = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const title = isWord ? item.text : isScene ? item.hanzi : card.kind === 'guest' ? item.initial : card.kind === 'place' ? item.final : item.glyph

  return (
    <div
      className="quick-edit"
      role="presentation"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') save()
      }}
    >
      <div className="field-head">
        <span className="field-label">Edit {title}</span>
        <span className="tiny muted parts">
          <span>Ctrl+Enter to save</span>
          <span>Esc to close</span>
        </span>
      </div>
      {isWord ? (
        <>
          <Field label="Meaning">
            <input
              ref={(el) => {
                first.current = el
              }}
              value={form.meaning}
              onChange={field('meaning')}
            />
          </Field>
          <Field label="Pinyin">
            <input value={form.pinyin} onChange={(e) => pinyinChange(e, (pinyin) => setForm((f) => ({ ...f, pinyin })))} />
          </Field>
          <Field label="Notes">
            <textarea rows={3} value={form.notes} onChange={field('notes')} />
          </Field>
        </>
      ) : isScene ? (
        <>
          <Field label="Keyword">
            <input
              ref={(el) => {
                first.current = el
              }}
              value={form.keyword}
              onChange={field('keyword')}
            />
          </Field>
          <div className="form-row">
            <Field label="Pinyin">
              <input value={form.pinyin} onChange={(e) => pinyinChange(e, (pinyin) => setForm((f) => ({ ...f, pinyin })))} />
            </Field>
            <Field label="Tone">
              <Select
                value={form.tone}
                onChange={(tone) => setForm((f) => ({ ...f, tone }))}
                options={[['', '–'], ...['1', '2', '3', '4', '5'].map((t): [string, string] => [t, t])]}
              />
            </Field>
          </div>
          <Field as="div" label={L.t('guest')}>
            <EntityPicker type="guest" value={guest} onChange={setGuest} />
          </Field>
          <Field as="div" label={L.t('place')}>
            <EntityPicker type="place" value={place} onChange={setPlace} />
          </Field>
          <Field as="div" label={L.t('objects')} hint={`Order is the position in the ${L.lc('scene')}. Backspace removes the last ${L.lc('object')}.`}>
            <ObjectTokens value={objects} onChange={setObjects} />
          </Field>
          <Field label={L.t('scene')}>
            <SceneField value={form.scene} onChange={(scene) => setForm((f) => ({ ...f, scene }))} names={sceneNames(guest, place, objects, form.keyword)} />
          </Field>
          <Field label="Notes">
            <textarea rows={2} value={form.notes} onChange={field('notes')} />
          </Field>
        </>
      ) : (
        <>
          {card.kind === 'object' ? (
            <Field label="Meaning">
              <input
                ref={(el) => {
                  first.current = el
                }}
                value={form.meaning}
                onChange={field('meaning')}
              />
            </Field>
          ) : (
            <Field label={L.t(card.kind)}>
              <input
                ref={(el) => {
                  first.current = el
                }}
                value={form.name}
                onChange={field('name')}
              />
            </Field>
          )}
          {card.kind === 'guest' && (
            <Field label="Category" optional>
              <CategorySelect value={category} onChange={setCategory} />
            </Field>
          )}
          <Field label="Notes">
            <textarea rows={3} value={form.notes} onChange={field('notes')} />
          </Field>
        </>
      )}
      {err && <p className="error">{err}</p>}
      <div className="row-end">
        <button className="btn ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn primary" onClick={save}>
          Save
        </button>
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
      <dd className="tc-typed">
        <span className="sr-only">You typed </span>
        {mine || <span aria-label="nothing">—</span>}
      </dd>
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
