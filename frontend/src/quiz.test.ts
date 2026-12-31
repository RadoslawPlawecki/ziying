import { describe, expect, it } from 'vitest'
import { suggestRating } from './quiz'

const DEFAULTS = { quiz_good_max_mistakes: 0, quiz_hard_max_mistakes: 2 }

describe('writing quiz suggestion', () => {
  it('follows the default thresholds', () => {
    expect(suggestRating({ mistakes: 0, completed: true, attempted: true }, DEFAULTS)).toEqual({ rating: 3, reason: 'no mistakes' })
    expect(suggestRating({ mistakes: 1, completed: true, attempted: true }, DEFAULTS)?.rating).toBe(2)
    expect(suggestRating({ mistakes: 2, completed: true, attempted: true }, DEFAULTS)).toEqual({ rating: 2, reason: '2 mistakes' })
    expect(suggestRating({ mistakes: 3, completed: true, attempted: true }, DEFAULTS)?.rating).toBe(1)
  })

  it('suggests nothing when the answer is shown before the quiz is finished', () => {
    expect([0, 5].map((mistakes) => suggestRating({ mistakes, completed: false, attempted: true }, DEFAULTS))).toEqual([null, null])
  })

  it('suggests nothing when the quiz was not used', () => {
    expect(suggestRating(null, DEFAULTS)).toBeNull()
    expect(suggestRating({ mistakes: 0, completed: false, attempted: false }, DEFAULTS)).toBeNull()
  })

  it('uses the thresholds from the settings', () => {
    const lenient = { quiz_good_max_mistakes: 1, quiz_hard_max_mistakes: 4 }
    expect(suggestRating({ mistakes: 1, completed: true, attempted: true }, lenient)?.rating).toBe(3)
    expect(suggestRating({ mistakes: 4, completed: true, attempted: true }, lenient)?.rating).toBe(2)
  })
})
