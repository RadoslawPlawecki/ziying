import HanziWriter from 'hanzi-writer'
import { useEffect, useRef, useState } from 'react'
import type { QuizResult } from '../quiz'
import { useSettings } from '../settings'
import { recolour, useThemeKey, writerColours } from '../theme/css'

/** Hanzi Writer in quiz mode: the user draws, the library checks stroke order and direction.
 *  The stroke data comes from /api/cards/{id}/strokes (local; the URL does not name the character)
 *  and never from a CDN. It reports mistakes; it never rates the card. */
export default function WritingQuiz({
  cardId, size = 300, onChange,
}: { cardId: number; size?: number; onChange: (r: QuizResult) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'done' | 'error'>('loading')
  const [mistakes, setMistakes] = useState(0)
  const changed = useRef(onChange)
  changed.current = onChange

  const writerRef = useRef<HanziWriter | null>(null)
  const { appearance, resolvedMode } = useSettings()
  const themeKey = useThemeKey(appearance, resolvedMode)
  useEffect(() => { recolour(writerRef.current, host.current) }, [themeKey]) // keeps what was drawn

  useEffect(() => {
    if (!host.current) return
    host.current.innerHTML = ''
    let writer: HanziWriter | null = null
    let attempted = false
    let live = true
    try {
      writer = HanziWriter.create(host.current, '?', {
        width: size, height: size, padding: 10, renderer: 'svg',
        showCharacter: false, showOutline: false,
        ...writerColours(host.current),
        drawingWidth: 14,
        charDataLoader: (_char, onLoad, onError) => {
          fetch(`/api/cards/${cardId}/strokes`)
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no stroke data'))))
            .then((d) => { if (live) { onLoad(d); setState('ready') } })
            .catch((e) => { if (live) { setState('error'); onError(e) } })
        },
      })
      writerRef.current = writer
      writer.quiz({
        onCorrectStroke: (s) => {
          attempted = true
          changed.current({ mistakes: s.totalMistakes, completed: false, attempted })
        },
        onMistake: (s) => {
          attempted = true
          setMistakes(s.totalMistakes)
          changed.current({ mistakes: s.totalMistakes, completed: false, attempted })
        },
        onComplete: (s) => {
          setMistakes(s.totalMistakes)
          setState('done')
          changed.current({ mistakes: s.totalMistakes, completed: true, attempted: true })
        },
      })
    } catch {
      setState('error')
    }
    return () => {
      live = false
      writerRef.current = null
      try { writer?.cancelQuiz() } catch { /* already gone */ }
    }
  }, [cardId, size])

  return (
    <div className="quiz">
      <div className="quiz-surface" style={{ width: size, height: size }}>
        <svg className="drawpad-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" y1="50" x2="100" y2="50" />
          <line x1="50" y1="0" x2="50" y2="100" />
          <line x1="0" y1="0" x2="100" y2="100" />
          <line x1="100" y1="0" x2="0" y2="100" />
        </svg>
        <div ref={host} className="quiz-host" aria-label="Writing quiz: draw the character stroke by stroke" />
      </div>
      <p className="tiny muted quiz-status" aria-live="polite">
        {state === 'loading' && 'Loading the writing quiz…'}
        {state === 'ready' && (mistakes ? `${mistakes} stroke${mistakes === 1 ? '' : 's'} corrected so far` : 'Draw the strokes in order.')}
        {state === 'done' && `Finished · ${mistakes} stroke${mistakes === 1 ? '' : 's'} corrected. Press Enter for the answer.`}
        {state === 'error' && 'The writing quiz could not load.'}
      </p>
    </div>
  )
}
