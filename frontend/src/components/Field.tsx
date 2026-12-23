/* One form field everywhere in the app: the label (with "optional" beside it when it is), the control, then
   a helper line and an error: the label 4 px above the control, the helper and the error 8 px under what is
   above them; groups of fields are 16 px apart (index.css: .field). The label
   names the control (for/id) and the helper and the error describe it (aria-describedby), so neither is read
   as part of its name. A control that is not a single input, Select or textarea (a picker, a row of chips, an
   inline editor) names itself; pass controlId when the input sits deeper inside the children. */
import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react'

const NATIVE = new Set(['input', 'textarea'])
/** A native control, or a component that takes an id and aria-describedby like one (Select: isControl). */
const isControl = (type: unknown) => (typeof type === 'string' ? NATIVE.has(type) : !!(type as { isControl?: boolean } | null)?.isControl)

export default function Field({
  label, optional, hint, error, errorId, className, children, controlId, as,
}: {
  label: ReactNode
  optional?: boolean
  /** muted help under the control */
  hint?: ReactNode
  /** what is wrong, under the control (after the hint) */
  error?: ReactNode
  /** the id of an error shown elsewhere (under a row of narrow fields) that describes this control too */
  errorId?: string
  className?: string
  children: ReactNode
  /** the id of the input inside the children, when it is not the child itself */
  controlId?: string
  /** 'div': the control names itself (a picker, chips); the label is plain text */
  as?: 'div'
}) {
  const auto = useId()
  const helpId = `${auto}-help`
  const errId = `${auto}-err`
  const described = [hint ? helpId : '', error ? errId : '', errorId ?? ''].filter(Boolean).join(' ') || undefined
  const native = as !== 'div' && isValidElement(children) && isControl(children.type)
  const child = children as ReactElement<{ id?: string; 'aria-describedby'?: string }>
  const id = native ? (child.props.id ?? `${auto}-control`) : controlId
  const control = native
    ? cloneElement(child, { id, 'aria-describedby': [child.props['aria-describedby'], described].filter(Boolean).join(' ') || undefined })
    : children
  const text = <>{label}{optional && <span className="field-optional"> optional</span>}</>
  return (
    <div className={`field${className ? ` ${className}` : ''}`}>
      {id ? <label className="field-label" htmlFor={id}>{text}</label> : <span className="field-label">{text}</span>}
      {control}
      {hint && <span className="field-help" id={helpId}>{hint}</span>}
      {error && <span className="field-error" id={errId} role="alert">{error}</span>}
    </div>
  )
}
