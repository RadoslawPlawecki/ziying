/* The "?" beside a field's label (Field: `help`): what the app did or means there, in the shared tooltip beside it, or over it
   where that is too narrow, so the field stays free. It opens on hover, keyboard focus and tap; it closes on Esc (that one
   only, not the dialog around it), on leaving and with a tap elsewhere. In the page it comes after the control, so Tab goes
   from the field before straight to the control. */
import { useEffect, useId, useRef, useState } from 'react'
import Tip from './Tip'
import { byTouch } from './touch'

export interface Help {
  /** the button's name: "How the level was chosen" */ name: string
  text: string
}

export default function HelpTip({ name, text }: Help) {
  const button = useRef<HTMLButtonElement>(null)
  const form = useRef<HTMLElement | null>(null) // the tooltip stays over the form's own columns
  const id = useId()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setOpen(false)
    }
    const away = (e: Event) => {
      if (!button.current?.contains(e.target as Node)) setOpen(false)
    }
    document.documentElement.dataset.helpTip = '' // the dialog leaves this Esc alone (helpOpen())
    window.addEventListener('keydown', esc, true)
    document.addEventListener('pointerdown', away, true)
    return () => {
      delete document.documentElement.dataset.helpTip
      window.removeEventListener('keydown', esc, true)
      document.removeEventListener('pointerdown', away, true)
    }
  }, [open])
  return (
    <>
      <button
        ref={(el) => {
          button.current = el
          form.current = el?.closest<HTMLElement>('.item-dialog-fields, form') ?? null
        }}
        type="button"
        className="help-tip"
        aria-label={name}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => {
          if (!byTouch()) setOpen(true)
        }}
        onMouseLeave={() => {
          if (!byTouch()) setOpen(false)
        }}
        onFocus={(e) => {
          if (!byTouch() && e.currentTarget.matches(':focus-visible')) setOpen(true)
        }}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((o) => !byTouch() || !o)}
      >
        ?
      </button>
      {open && (
        <Tip id={id} anchor={button.current} bounds={form} beside>
          {text}
        </Tip>
      )}
    </>
  )
}
/** An open help tooltip takes the next Esc for itself. */
export const helpOpen = () => 'helpTip' in document.documentElement.dataset
