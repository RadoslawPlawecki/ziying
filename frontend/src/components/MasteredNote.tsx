/* When a card counts as mastered, beside every legend that names the state: the interval set in Settings and a link that
   opens Settings at that field (focusSetting.ts); Back returns to the same place in the list. */
import { formatDays } from '../format'
import { useSettings } from '../settings'

export default function MasteredNote({ className }: { className?: string }) {
  const days = useSettings().settings?.mastered_interval_days
  if (days == null) return null
  return (
    <span className={`mastered-note${className ? ` ${className}` : ''}`}>
      Mastered: interval of {formatDays(days)}
      {' or more. '}
      <a href="#/settings?field=mastered_interval_days" aria-label="Change when a card counts as mastered">
        Change
      </a>
    </span>
  )
}
