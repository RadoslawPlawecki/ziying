/* The sentence under the keyword of a drawn card: what to do, or what Guided has to say instead (WritingQuiz.tsx): a mistake for
   2 s, the result at the end. One line for all of it: the room of the longest text is always kept, so neither a message nor D
   moves the card. The texts crossfade in one cell; under reduced motion they change at once. */
import { AnimatePresence, motion } from 'motion/react'
import { EASE_IN_OUT, MOTION, prefersReducedMotion, tween } from '../motion'
import { LONGEST_SAY, type QuizSay } from './WritingQuiz'

export default function PromptLine({
  text,
  other,
  say,
}: {
  text: string
  /** the sentence of the other mode, where D leads to one */
  other?: string
  say: QuizSay | null
}) {
  const t = tween(prefersReducedMotion() ? 0 : MOTION.say, EASE_IN_OUT)
  const now = say?.text ?? text
  return (
    <span className="prompt-line">
      <span className="prompt-room" aria-hidden="true">
        {text}
      </span>
      {other && (
        <span className="prompt-room" aria-hidden="true">
          {other}
        </span>
      )}
      {other && (
        <b className="prompt-room" aria-hidden="true">
          {LONGEST_SAY}
        </b>
      )}
      <AnimatePresence initial={false}>
        <motion.span
          key={now}
          className={say?.kind === 'wrong' ? 'is-wrong' : undefined}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: t }}
          exit={{ opacity: 0, transition: t }}
        >
          {now}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
