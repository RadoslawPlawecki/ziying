/* The line above an item's card, in the side panel and on the character's page: its level at the card's left edge and, for a
   character, its HSK level at the right edge, both muted. */
import { formatNumber } from '../format'
import { hskLabel } from '../hsk'

export default function LevelLine({
  level,
  hsk,
  className,
  label,
}: {
  level: number
  /** undefined: an item without one (a word) */ hsk?: number | null
  className?: string
  /** in place of the level: a character not added yet */
  label?: string
}) {
  return (
    <p className={`level-line${className ? ` ${className}` : ''}`}>
      <span>{label ?? `Level ${formatNumber(level)}`}</span>
      {hsk !== undefined && <span>{hskLabel(hsk)}</span>}
    </p>
  )
}
