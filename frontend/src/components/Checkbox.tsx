/* A themed checkbox with its label: the box, 12 px, then the label, centred on the box (index.css .check). Every
   checkbox in the app is one of these. */
import type { ReactNode } from 'react'

export default function Checkbox({
  checked,
  onChange,
  children,
  className,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  /** the label: text, or parts laid out in a row (`.check-label` wraps them) */
  children: ReactNode
  className?: string
}) {
  return (
    <label className={className ? `check ${className}` : 'check'}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="check-label">{children}</span>
    </label>
  )
}
