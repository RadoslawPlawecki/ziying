import { plural } from './format'
import type { Rating } from './api'

export interface QuizResult {
  mistakes: number
  completed: boolean
  attempted: boolean
  /** strokes drawn backwards */ backwards?: number
}
export interface Suggestion {
  rating: Rating
  reason: string
}

/** The rating a finished guided drawing suggests; nothing for one left unfinished (the answer was shown early). It only
 *  marks a button: the user still rates. */
export function suggestRating(r: QuizResult | null, limits: { quiz_good_max_mistakes: number; quiz_hard_max_mistakes: number }): Suggestion | null {
  if (!r?.attempted || !r.completed) return null
  const rating = r.mistakes <= limits.quiz_good_max_mistakes ? 3 : r.mistakes <= limits.quiz_hard_max_mistakes ? 2 : 1
  const count = r.mistakes ? plural(r.mistakes, 'mistake') : 'no mistakes'
  return { rating, reason: r.backwards ? `${count}, ${r.backwards} in the wrong direction` : count }
}
