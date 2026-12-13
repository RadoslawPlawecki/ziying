/* The add row of the item lists (words, guests, places, objects): cleared after an item is added, focus back
   on its first field, a toast with Undo, errors under the field that caused them. */
import { useRef, useState } from 'react'
import { ApiError } from '../api'
import { showToast } from './Toast'

// ------------------------------------------------------------------ add row
export type AddErrors<F> = Partial<Record<keyof F | 'form', string>>

/** Which add-row field an API error belongs to: a duplicate key (409 field), a missing field, or the form. */
export function errorField<F extends object>(e: unknown, fields: F, alias: Record<string, keyof F> = {}): AddErrors<F> {
  const msg = (e as Error).message
  if (e instanceof ApiError) {
    const name = e.field ?? e.missing[0] ?? null
    const key = name ? (alias[name] ?? (name in fields ? (name as keyof F) : null)) : null
    const required = `${String(name).charAt(0).toUpperCase()}${String(name).slice(1)} is required`
    if (key) return { [key]: e.field ? msg : (e.problems[0] ?? required) } as AddErrors<F>
  }
  return { form: msg } as AddErrors<F>
}

/** State of an add row. `submit(create)` runs create(values); on success the row is cleared (every field,
 *  the level too), focus goes back to the first field and a toast confirms with Undo for 5 s. On an error the
 *  values stay and the message goes under the field that caused it. */
export function useAddRow<F extends Record<string, string>>(empty: F, opts: {
  alias?: Record<string, keyof F>
  toast: (created: any) => string
  undo: (created: any) => Promise<unknown>
  link?: (created: any) => { label: string; href: string } | undefined
  onAdded?: (created: any) => void
  onUndone?: () => void
}) {
  const [values, setValues] = useState<F>(empty)
  const [errors, setErrors] = useState<AddErrors<F>>({})
  const [busy, setBusy] = useState(false)
  const first = useRef<HTMLInputElement | null>(null)
  const set = (k: keyof F, v: string) => {
    setValues((x) => ({ ...x, [k]: v }))
    setErrors((x) => (x[k] || x.form ? { ...x, [k]: undefined, form: undefined } : x))
  }
  const submit = async (create: (v: F) => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setErrors({})
    try {
      const created = await create(values)
      setValues(empty)
      first.current?.focus()
      opts.onAdded?.(created)
      showToast({
        text: opts.toast(created),
        link: opts.link?.(created),
        ms: 5000,
        action: {
          label: 'Undo',
          run: async () => {
            const what = opts.toast(created).replace(/ added$/, '')
            try { await opts.undo(created); showToast({ text: `${what} removed again`, ms: 2500 }); opts.onUndone?.() }
            catch (e) { showToast({ kind: 'error', text: `Couldn’t remove ${what}`, detail: (e as Error).message }) }
          },
        },
      })
    } catch (e) {
      setErrors(errorField(e, empty, opts.alias))
    } finally {
      setBusy(false)
    }
  }
  /** Props for one input of the row: value, change handler, error state and the message's id. */
  const input = (k: keyof F, label: string) => ({
    value: values[k], 'aria-label': label,
    'aria-invalid': errors[k] ? true : undefined,
    'aria-describedby': errors[k] ? `add-err-${String(k)}` : undefined,
  })
  return { values, set, errors, busy, first, submit, input }
}

/** One field of an add row with its error underneath. */
export function AddField({ error, name, className, children }: { error?: string; name: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`add-field${className ? ` ${className}` : ''}`}>
      {children}
      {error && <div className="field-error" id={`add-err-${name}`} role="alert">{error}</div>}
    </div>
  )
}
