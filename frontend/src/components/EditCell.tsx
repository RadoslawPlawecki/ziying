import { useEffect, useState } from 'react'
import { TipInput } from './TipButton'

/** An input that saves on blur or Enter, and shows its saved value again if the save fails. Esc
 *  brings the saved value back; with nothing changed, Esc belongs to the page or dialog. */
export default function EditCell({
  value,
  onSave,
  label,
  className = 'cell',
  placeholder,
  lang,
  invalid,
  tip,
  onTyped,
  describedBy,
}: {
  value: string | null
  /** answers false when it was not saved and stays as typed */ onSave: (v: string) => Promise<unknown>
  label: string
  className?: string
  placeholder?: string
  lang?: string
  invalid?: boolean
  tip?: string
  /** what is in it now */ onTyped?: (v: string) => void
  describedBy?: string
}) {
  const [v, setText] = useState(value ?? '')
  const setV = (x: string) => {
    setText(x)
    onTyped?.(x)
  }
  useEffect(() => setV(value ?? ''), [value]) // eslint-disable-line react-hooks/exhaustive-deps
  const commit = async () => {
    if (v === (value ?? '')) return
    try {
      await onSave(v)
    } catch {
      setV(value ?? '')
    }
  }
  return (
    <TipInput
      className={className}
      aria-label={label}
      value={v}
      placeholder={placeholder}
      lang={lang}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      tip={tip}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape' && v !== (value ?? '')) {
          e.preventDefault()
          setV(value ?? '')
        }
      }}
    />
  )
}

/** The level of a guest, place or object in a table. Left empty it follows the lowest level of the
 *  characters that use the item (shown greyed); with neither, the cell asks to be filled in. */
export function LevelCell({
  item,
  name,
  onSave,
}: {
  item: { level?: number | null; level_from_characters?: number | null }
  name: string
  onSave: (level: number | null) => Promise<unknown>
}) {
  const derived = item.level_from_characters
  const missing = item.level == null && derived == null
  return (
    <EditCell
      className="cell level-cell"
      label={`Level of ${name}`}
      value={item.level != null ? String(item.level) : ''}
      placeholder={missing ? 'Set level' : derived != null ? String(derived) : ''}
      invalid={missing}
      tip={
        missing
          ? 'No level yet: type the level it belongs to'
          : item.level == null
            ? `Level ${derived}, from the characters that use it. Type a number to set its own.`
            : undefined
      }
      onSave={(v) => onSave(v.trim() ? Number(v.replace(/\D/g, '')) || null : null)}
    />
  )
}
