/* A choice of a few options side by side: Settings, the phones' More page, Guided | Free in a review. The only one of its
   kind. A mark slides to the chosen option (SlideMark), also when a key elsewhere changes it. A radio group with one tab
   stop: the arrow keys (Home, End) choose. Each option keeps the width of its bold label, so nothing moves.
   `hint`: a key that switches between two options; its cap sits in the one it leads to, and only there: the control stays as wide. */
import { useId, useRef, type ReactNode } from 'react'
import { SlideMark } from './Moving'

/** The rest of a double click, before the first one has changed the value (a setting waits for the server). */
const AGAIN_MS = 500

export interface Segment<T extends string> {
  value: T
  label: string
  icon?: ReactNode
}

export default function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  compact = false,
  keepFocus = false,
  hint,
}: {
  label: string
  options: Segment<T>[]
  value: T
  onChange: (v: T) => void
  /** lower, for a toolbar or a list row */
  compact?: boolean
  /** a click leaves the focus where it is */
  keepFocus?: boolean
  hint?: string
}) {
  const group = useId()
  const root = useRef<HTMLDivElement>(null)
  const last = useRef<{ v: T; at: number } | null>(null)
  const pick = (v: T) => {
    if (v === value || (last.current?.v === v && performance.now() - last.current.at < AGAIN_MS)) return
    last.current = { v, at: performance.now() }
    onChange(v)
  }
  const keys = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const at = options.findIndex((o) => o.value === value)
    const to =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? at + 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? at - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? options.length - 1
              : null
    if (to === null) return
    e.preventDefault()
    const n = (to + options.length) % options.length
    root.current?.querySelectorAll<HTMLElement>('[role="radio"]')[n]?.focus()
    pick(options[n].value)
  }
  return (
    // oxlint-disable-next-line jsx-a11y/interactive-supports-focus -- the focus is in the parts, the arrow keys move it
    <div ref={root} className={`segmented${compact ? ' compact' : ''}`} role="radiogroup" aria-label={label} onKeyDown={keys}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            className={`segment${on ? ' on' : ''}`}
            aria-keyshortcuts={hint && !on ? hint : undefined}
            onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
            onClick={() => pick(o.value)}
          >
            {on && <SlideMark group={group} />}
            {o.icon}
            <span className="segment-label" data-label={o.label}>
              <span className="key-label">{o.label}</span>
            </span>
            {hint && !on && <kbd aria-hidden="true">{hint}</kbd>}
          </button>
        )
      })}
    </div>
  )
}
