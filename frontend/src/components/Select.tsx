/* The one select of the app: a button that opens a themed list of options (never the browser's own menu).
   The focus stays on the button; the list is read through aria-activedescendant.
   Keyboard: ↑/↓, Home/End, a typed letter jumps to the option that starts with it, Enter, Space or Tab picks, Esc
   closes the list only (the dialog or popover around it stays; the next Esc is theirs). The list is drawn over the
   page (a portal, fixed position), so a dialog's scrolling body never cuts it off, and opens upwards when there is
   no room below. It opens and closes with the animation of every popover. */
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import { PopPanel, Presence } from './Presence'

/** [value, label]. The value '' (nothing chosen yet) is shown muted. */
export type SelectOption = [string, string]

/** The tone of a character: 1 to 5, or not chosen yet. */
export const TONE_OPTIONS: SelectOption[] = [['', 'Choose…'], ...['1', '2', '3', '4', '5'].map((t): SelectOption => [t, t === '5' ? '5 (neutral)' : t])]

const ROW = 32 // .select-option
const PAD = 5 // .select-pop: its padding and border
const MAX_ROWS = 8
const MARGIN = 8

/** True while a select's list is open: Esc belongs to it, not to the dialog or popover it sits in. */
export const selectOpen = () => !!document.querySelector('.select-pop:not(.is-leaving)')

/** Where the list goes: under the button, or above it when there is more room there. Every row has the same
 *  height, so nothing needs measuring. */
function place(btn: HTMLElement, rows: number): CSSProperties {
  const r = btn.getBoundingClientRect()
  const want = Math.min(rows, MAX_ROWS) * ROW + 2 * PAD
  const below = window.innerHeight - r.bottom - 4 - MARGIN
  const above = r.top - 4 - MARGIN
  const up = below < want && above > below
  return {
    // the width the button is laid out at: opened while its dialog still grows in, its box is scaled down
    left: r.left, minWidth: btn.offsetWidth || r.width, maxWidth: Math.max(btn.offsetWidth || r.width, window.innerWidth - r.left - MARGIN),
    maxHeight: Math.max(ROW + 2 * PAD, Math.min(want, up ? above : below)),
    ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
  }
}

export default function Select({
  id, value, options, onChange, label, placeholder = 'Choose…', className, invalid, 'aria-describedby': describedBy,
}: {
  id?: string
  value: string
  options: SelectOption[]
  onChange: (v: string) => void
  /** its accessible name, when no <label> names it */
  label?: string
  /** shown while the value is none of the options */
  placeholder?: string
  className?: string
  invalid?: boolean
  'aria-describedby'?: string
}) {
  const uid = useId()
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [style, setStyle] = useState<CSSProperties>({})
  // the option Enter picks, and whether the mouse put it there (a hover tint) or the keyboard (with the ring)
  const [at, setAt] = useState({ i: 0, mouse: false })
  const typed = useRef({ text: '', time: 0 })
  const current = options.findIndex(([v]) => v === value)

  const show = useCallback((i: number, mouse = false) => {
    if (btn.current) setStyle(place(btn.current, options.length))
    setAt({ i: Math.max(0, i), mouse })
    setOpen(true)
  }, [options.length])
  const pick = (i: number) => {
    setOpen(false)
    if (options[i] && options[i][0] !== value) onChange(options[i][0])
  }

  useEffect(() => {
    if (!open) return
    const follow = (e: Event) => {
      if (e.target instanceof Node && list.current?.contains(e.target)) return // the list's own scrolling
      if (btn.current) setStyle(place(btn.current, options.length))
    }
    const outside = (e: MouseEvent) => {
      const path = e.composedPath()
      if (!path.includes(btn.current!) && !path.includes(list.current!)) setOpen(false)
    }
    window.addEventListener('scroll', follow, true)
    window.addEventListener('resize', follow)
    window.addEventListener('animationend', follow, true) // opened while its dialog was still growing in
    document.addEventListener('mousedown', outside, true)
    return () => {
      window.removeEventListener('scroll', follow, true)
      window.removeEventListener('resize', follow)
      window.removeEventListener('animationend', follow, true)
      document.removeEventListener('mousedown', outside, true)
    }
  }, [open, options.length])
  useEffect(() => {
    if (open && !at.mouse) list.current?.querySelector('.is-active')?.scrollIntoView?.({ block: 'nearest' })
  }, [open, at])

  const jump = (key: string) => {
    const now = Date.now()
    const t = typed.current
    t.text = now - t.time < 700 ? t.text + key.toLowerCase() : key.toLowerCase()
    t.time = now
    const from = open ? at.i : Math.max(0, current)
    // the same letter again goes on to the next option that starts with it
    const same = [...t.text].every((c) => c === t.text[0])
    const q = same ? t.text[0] : t.text
    const first = same ? from + 1 : from
    for (let n = 0; n < options.length; n++) {
      const i = (first + n) % options.length
      if (options[i][1].toLowerCase().startsWith(q)) return i
    }
    return -1
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const took = () => { e.preventDefault(); e.stopPropagation() }
    const to = (i: number) => { took(); if (open) setAt({ i: Math.min(options.length - 1, Math.max(0, i)), mouse: false }); else show(current) }
    if (e.key === 'ArrowDown') to(at.i + 1)
    else if (e.key === 'ArrowUp') to(at.i - 1)
    else if (e.key === 'Home' && open) to(0)
    else if (e.key === 'End' && open) to(options.length - 1)
    else if (e.key === 'Escape' && open) { took(); setOpen(false) }
    else if (e.key === 'Enter' || (e.key === ' ' && !(open && typed.current.text && Date.now() - typed.current.time < 700))) {
      took()
      if (open) pick(at.i)
      else show(current)
    } else if (e.key === 'Tab') { if (open) pick(at.i) } // and the focus moves on, as in a native select
    else if (e.key.length === 1) {
      took()
      const i = jump(e.key)
      if (!open) show(i >= 0 ? i : current)
      else if (i >= 0) setAt({ i, mouse: false })
    }
  }

  const text = current >= 0 ? options[current][1] : placeholder
  return (
    <>
      <button ref={btn} id={id} type="button" role="combobox" className={`select-btn${className ? ` ${className}` : ''}`} value={value}
              aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${uid}-list`}
              aria-activedescendant={open ? `${uid}-${at.i}` : undefined} aria-invalid={invalid || undefined} aria-describedby={describedBy}
              onClick={(e) => { e.currentTarget.focus(); if (open) setOpen(false); else show(current, e.detail > 0) }}
              onKeyDown={onKeyDown} onKeyUp={(e) => { if (e.key === ' ') e.preventDefault() }} onBlur={() => setOpen(false)}>
        <span className={`select-text${current < 0 || value === '' ? ' is-empty' : ''}`}>{text}</span>
        {/* as wide as its longest option, so choosing another never moves what is next to it */}
        <span className="select-sizer" aria-hidden="true">{[...new Set([...options.map(([, l]) => l), placeholder])].map((l) => <span key={l} data-label={l} />)}</span>
      </button>
      {createPortal(
        <Presence>
          {open && (
            <PopPanel className="select-pop" style={style} onMouseDown={(e) => e.preventDefault() /* the focus stays on the button */}>
              <div ref={list} role="listbox" id={`${uid}-list`} aria-label={label} className="select-list">
                {options.map(([v, l], i) => (
                  <div key={v} id={`${uid}-${i}`} role="option" aria-selected={i === current} data-value={v}
                       className={`select-option${i === at.i ? ` is-active${at.mouse ? '' : ' by-key'}` : ''}${v === '' ? ' is-empty' : ''}`}
                       onMouseMove={() => { if (at.i !== i || !at.mouse) setAt({ i, mouse: true }) }} onClick={() => pick(i)}>
                    <span className="select-option-text">{l}</span>
                    {i === current && <Icon name="check" size={14} />}
                  </div>
                ))}
              </div>
            </PopPanel>
          )}
        </Presence>, document.body)}
    </>
  )
}
/** components/Field.tsx names and describes it like a native control. */
Select.isControl = true
