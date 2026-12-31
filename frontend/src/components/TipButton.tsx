/* The app's tooltip (Tip.tsx) on an icon button, instead of the browser's: `useTip()` gives the handlers and the tooltip,
   `TipButton` is a button with it. It opens after a short rest of the pointer and at once when a key moves the focus to it, never
   by touch; it closes on leaving, on a press and on Esc (which still closes the dialog or panel around it), and it stays
   inside the side panel or dialog its button is in. `data-tip` holds the text, for a look at it without hovering.
   `Tipped`: the same on any element. No element has the browser's own `title` (tests/test_design_rules.py). A tooltip either
   says more than the text it is on (a time, a reason, a key), or it repeats a text that is cut off: `whenCut()`, measured
   when it is about to open, never for each row of a list. */
import { useEffect, useId, useRef, useState, type ComponentProps, type ElementType, type ReactNode } from 'react'
import Tip from './Tip'
import { byTouch, movedByKey } from './touch'

const REST_MS = 300

/** Is some of the text in it cut off right now ("…", or lines that do not show)? */
export function isCut(el: Element): boolean {
  return [el, ...el.querySelectorAll('*')].some(
    (x) => getComputedStyle(x).overflowX !== 'visible' && (x.scrollWidth > x.clientWidth || x.scrollHeight > x.clientHeight + 1),
  )
}
/** A tooltip only for a text that is cut off: `whole`, else what the element says. */
export const whenCut = (whole?: string | null) => (el: HTMLElement) => (isCut(el) ? whole || el.textContent : null)

/** `tip`: the text, or a function that says it when it is about to open (null: none). */
export function useTip(
  tip: ReactNode | ((el: HTMLElement) => ReactNode),
  { beside = false, describe = false }: { beside?: boolean; /** it says more than the control's name */ describe?: boolean } = {},
) {
  const el = useRef<HTMLElement | null>(null)
  const bounds = useRef<HTMLElement | null>(null)
  const timer = useRef(0)
  const id = useId()
  const [open, setOpen] = useState(false)
  const show = (target: EventTarget & Element) => {
    el.current = target as HTMLElement
    bounds.current = target.closest<HTMLElement>('.peek, .modal')
    setOpen(true)
  }
  const hide = () => {
    window.clearTimeout(timer.current)
    setOpen(false)
  }
  /** the pointer has come to it */
  const rest = (target: EventTarget & Element) => {
    if (byTouch() || !tip) return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => show(target), REST_MS)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [open])
  const text = open && typeof tip === 'function' ? el.current && tip(el.current) : (tip as ReactNode)
  const on = open && !!text
  return {
    rest,
    hide,
    props: {
      'data-tip': typeof tip === 'string' ? tip : undefined,
      'aria-describedby': on && describe ? id : undefined,
      'aria-description': describe && typeof tip === 'string' ? tip : undefined, // also while it is closed
      onMouseEnter: (e: React.MouseEvent) => rest(e.currentTarget),
      onMouseLeave: hide,
      onFocus: (e: React.FocusEvent) => {
        if (tip && movedByKey() && e.currentTarget.matches(':focus-visible')) show(e.currentTarget)
      },
      onBlur: hide,
      onPointerDown: hide,
    },
    node: on ? (
      <Tip id={id} anchor={el.current} bounds={bounds} beside={beside}>
        {text}
      </Tip>
    ) : null,
  }
}

/** The tooltip of the parts of a text that match `selector` (a scene's highlights): one for all of them; `say`: its text. */
export function useTipWithin(selector: string, say: (part: HTMLElement) => string | null) {
  const { rest, hide, node } = useTip(say)
  const at = useRef<Element | null>(null)
  return {
    node,
    props: {
      onMouseOver: (e: React.MouseEvent) => {
        const part = (e.target as Element).closest(selector)
        if (part === at.current) return
        at.current = part
        hide()
        if (part) rest(part)
      },
      onMouseLeave: () => {
        at.current = null
        hide()
      },
      onPointerDown: hide,
      onKeyDown: hide, // typing may take the part away
    },
  }
}

type Handlers = Record<string, unknown>
/** The tooltip's handlers beside a control's own: both run. */
export function withTip<T extends object>(own: T, tip: object): T {
  const out = { ...own } as Handlers
  for (const [k, v] of Object.entries(tip)) {
    const mine = out[k]
    out[k] =
      typeof v === 'function' && typeof mine === 'function'
        ? (...a: unknown[]) => {
            mine(...a)
            v(...a)
          }
        : k === 'aria-describedby' && v && mine
          ? `${mine} ${v}`
          : (v ?? mine)
  }
  return out as T
}

/** A button with the shared tooltip. `off`: greyed out but still there to focus and to explain itself (aria-disabled). */
export default function TipButton({
  tip,
  off = false,
  beside,
  describe,
  children,
  onClick,
  className,
  ...button
}: Omit<ComponentProps<'button'>, 'title'> & {
  tip: Parameters<typeof useTip>[0]
  off?: boolean
  beside?: boolean
  describe?: boolean
}) {
  const t = useTip(tip, { beside, describe })
  return (
    <>
      <button
        type="button"
        {...withTip(button, t.props)}
        className={`${className ?? ''}${off ? ' is-off' : ''}`.trim() || undefined}
        aria-disabled={off || button['aria-disabled']}
        onClick={
          off
            ? (e) => {
                e.preventDefault()
                e.stopPropagation()
              }
            : onClick
        }
      >
        {children}
      </button>
      {t.node}
    </>
  )
}

type Tag = 'span' | 'div' | 'b' | 'a' | 'input' | 'td' | 'canvas'
/** Any element with the shared tooltip. `describe`: the tooltip says more than the element does, for screen readers too. */
export function Tipped<T extends Tag = 'span'>({
  as,
  tip,
  describe,
  ...own
}: { as?: T; tip: Parameters<typeof useTip>[0]; describe?: boolean } & Omit<ComponentProps<T>, 'title' | 'as'>) {
  const { props, node } = useTip(tip, { describe })
  const El = (as ?? 'span') as ElementType
  return (
    <>
      <El {...withTip(own, props)} />
      {node}
    </>
  )
}

/** An input with the shared tooltip; a Field knows it as a control and adds its helper's and its error's text. */
export function TipInput(props: { tip: Parameters<typeof useTip>[0] } & Omit<ComponentProps<'input'>, 'title'>) {
  return <Tipped as="input" describe {...props} />
}
TipInput.isControl = true

/** Something that is no button (a mark in a row) with the shared tooltip on hover. */
export function TipSpan({ tip, children, className, label }: { tip: string; children: ReactNode; className?: string; label?: string }) {
  return (
    <Tipped tip={tip} className={className} role={label ? 'img' : undefined} aria-label={label}>
      {children}
    </Tipped>
  )
}
