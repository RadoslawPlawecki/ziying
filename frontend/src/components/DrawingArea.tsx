/* A writing card's canvas (Review.tsx): Guided (WritingQuiz: stroke by stroke, with the checks that suggest a rating) or
   Free (DrawPad: no hints, no checks). One toolbar above it, exactly as wide as the canvas and the same in both modes: Guided |
   Free (only when the character has stroke data; D's cap in the option it leads to) and Clear, off while the canvas is empty.
   No text stands under the canvas: what Guided says is under the keyword (PromptLine.tsx), so both modes are as high.
   All of it fits over the smallest canvas, the caps of D and C too; a touch screen has none.
   After Show answer the toolbar leaves its room empty; a free drawing stays beside the correct character, "Yours" and
   "Correct" where the toolbar was, two grids of one size; with nothing drawn only the correct one is shown.
   The gaps and the canvas give way so that Show answer is on the screen (canvasSize.ts): its size is settled as the card is shown, for
   both modes alike, and keeps still from the first touch on and on the answer side. */
import { useEffect, useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react'
import type { DrawingMode } from '../api'
import { fitCanvas, type Fit } from '../canvasSize'
import type { QuizResult } from '../quiz'
import DrawPad, { PadGrid, type DrawPadHandle } from './DrawPad'
import CorrectStrokes, { type StrokesHandle } from './CorrectStrokes'
import { PHONE, useMedia } from './media'
import SegmentedControl, { type Segment } from './SegmentedControl'
import WritingQuiz, { type QuizSay } from './WritingQuiz'

const MODES: Segment<DrawingMode>[] = [
  { value: 'guided', label: 'Guided' },
  { value: 'free', label: 'Free' },
]

export default function DrawingArea({
  cardId,
  workKey,
  wide,
  mode,
  strokes,
  onMode,
  pad,
  before,
  onQuiz,
  onSay,
  frozen,
  glyph,
  drawn,
  correct,
}: {
  cardId: number
  /** card and session step: a card shown again starts with a fresh canvas */
  workKey: string
  /** the canvas's side where there is room for it, except on a phone */
  wide: number
  mode: DrawingMode
  /** the character has stroke data: both modes work */
  strokes: boolean
  onMode: (m: DrawingMode) => void
  pad: RefObject<DrawPadHandle | null>
  /** strokes corrected on this card before the mode was switched */
  before: QuizResult | null
  onQuiz: (r: QuizResult) => void
  /** what Guided says under the keyword */
  onSay: (s: QuizSay | null) => void
  /** the answer was asked for: the drawing stays, nothing is drawn any more */
  frozen: boolean
  /** the correct character, once the answer side is here */
  glyph: string | null
  /** something was drawn before Show answer */
  drawn: boolean
  correct: Ref<StrokesHandle>
}) {
  const phone = useMedia(PHONE)
  const [empty, setEmpty] = useState(true)
  // a phone: as wide as the card's content (the page's and the card's padding take 82 px); two grids share that width
  // with 12 px between them
  const room = Math.floor((document.documentElement.clientWidth || window.innerWidth) - 82)
  const full = phone ? room : wide
  const area = useRef<HTMLDivElement>(null)
  const touched = useRef(false)
  const [fit, setFit] = useState<Fit | null>(null)
  // nothing to fit once the answer was asked for (a reload with a kept answer starts there)
  const settled = fit?.size ?? (frozen ? full : null)
  useLayoutEffect(() => {
    if (settled === null && area.current) setFit(fitCanvas(area.current, full))
  }, [settled, full])
  // another window size: again, unless something was drawn. A phone's height changes with its bars: only its width counts
  useEffect(() => {
    let width = window.innerWidth
    const on = () => {
      if (phone && window.innerWidth === width) return
      width = window.innerWidth
      if (!touched.current && !frozen) setFit(null)
    }
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [phone, frozen])
  const size = settled ?? full
  const compare = mode === 'free' && glyph !== null
  const view = phone && compare && drawn ? Math.min(size, Math.floor((room - 12) / 2)) : size
  return (
    <div
      ref={area}
      className={`writing-area${frozen ? ' frozen' : ''}${fit?.tight ? ' is-tight' : ''}`}
      onPointerDownCapture={() => {
        touched.current = true
      }}
    >
      {!compare && (
        <div className="writing-head" style={{ width: size }}>
          {/* the focus stays where it is, so Enter shows the answer */}
          {strokes && <SegmentedControl label="Drawing" options={MODES} value={mode} onChange={onMode} compact keepFocus hint="D" />}
          <button
            type="button"
            className="btn small ghost pad-clear"
            disabled={empty}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pad.current?.clear()}
            aria-keyshortcuts="C"
          >
            <span className="key-label">Clear</span> <kbd aria-hidden="true">C</kbd>
          </button>
        </div>
      )}
      <div className="writing">
        {settled === null ? (
          <Room size={size} />
        ) : mode === 'guided' ? (
          <WritingQuiz
            key={`${workKey}-quiz`}
            ref={pad}
            cardId={cardId}
            size={size}
            before={before}
            onChange={onQuiz}
            onSay={onSay}
            onEmpty={setEmpty}
            frozen={frozen}
          />
        ) : (
          (!compare || drawn) && (
            <DrawPad key={`${workKey}-pad`} ref={pad} size={size} view={view} caption={compare ? 'Yours' : undefined} onEmpty={setEmpty} frozen={frozen} />
          )
        )}
        {compare && <CorrectStrokes key={`${workKey}-correct`} ref={correct} cardId={cardId} size={view} glyph={glyph} strokes={strokes} />}
      </div>
    </div>
  )
}

/** The canvas's room while it is measured, before anything is painted. */
function Room({ size }: { size: number }) {
  return (
    <div className="drawpad">
      <div className="drawpad-surface" style={{ width: size, height: size }}>
        <PadGrid />
      </div>
    </div>
  )
}
