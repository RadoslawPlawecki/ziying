import type { Rating } from './api'

export interface QuizResult { mistakes: number; completed: boolean; attempted: boolean }
export interface Suggestion { rating: Rating; reason: string }

/** The rating the writing quiz suggests. It only highlights a button: the user still rates. */
export function suggestRating(
  r: QuizResult | null,
  limits: { quiz_good_max_mistakes: number; quiz_hard_max_mistakes: number },
): Suggestion | null {
  if (!r || !r.attempted) return null
  if (!r.completed) return { rating: 1, reason: 'Answer shown before the quiz was finished' }
  const strokes = (n: number) => `${n} stroke${n === 1 ? '' : 's'} corrected`
  if (r.mistakes <= limits.quiz_good_max_mistakes)
    return { rating: 3, reason: r.mistakes === 0 ? 'Written without a mistake' : strokes(r.mistakes) }
  if (r.mistakes <= limits.quiz_hard_max_mistakes) return { rating: 2, reason: strokes(r.mistakes) }
  return { rating: 1, reason: strokes(r.mistakes) }
}
