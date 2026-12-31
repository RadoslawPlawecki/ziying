/* One rating: its name over the time until the card comes again. Used by a review, and by the preview in Settings. */
import type { ComponentProps } from 'react'
import type { Rating } from '../api'
import { formatInterval, type Interval } from '../format'
import { useLabels } from '../settings'
import Icon from './Icon'

export default function RateButton({
  rating,
  next,
  kept = false,
  keys = true,
  className = '',
  ...rest
}: {
  rating: Rating
  next: Interval
  /** its answer waits for the server */
  kept?: boolean
  /** with its key in the corner */
  keys?: boolean
} & ComponentProps<'button'>) {
  const L = useLabels()
  return (
    <button type="button" data-rating={rating} className={`rate rate-${rating}${className}`} {...rest}>
      <span className="rate-label">
        {kept && <Icon name="check" size={16} />}
        {L.rating(rating)}
      </span>
      <span className="rate-interval">{formatInterval(next)}</span>
      {keys && <kbd className="rate-key">{rating}</kbd>}
    </button>
  )
}
