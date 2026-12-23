/* The one way to add a word, guest, place or object: "New …" in the toolbar (or N) opens the edit dialog's
   fields empty. Create saves, closes and shows the new row; Create and add another saves, says so in a toast,
   empties the fields (except the sticky ones, such as Level) and puts the focus back in the first. Ctrl+Enter
   and Ctrl+Shift+Enter do the same. Required fields say what is missing under them, and nothing is saved until
   they are valid. Closing asks first, in the footer, when something has been typed. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError } from '../api'
import { refreshCounts } from '../App'
import { KEY_SUBMIT, KEY_SUBMIT_ANOTHER } from '../keys'
import { DialogFields, type DialogField, type DialogValues } from './ItemDialog'
import { Modal } from './Pickers'
import { showToast } from './Toast'
import { invalidFields } from './invalidFields'

export type FieldErrors = Record<string, string>

/** Which field an API error belongs to: a duplicate key (409 field), a missing field, or none ('form'). */
export function errorField(e: unknown, keys: string[]): FieldErrors {
  const msg = (e as Error).message
  if (e instanceof ApiError) {
    const name = e.field ?? e.missing[0] ?? null
    if (name && keys.includes(name)) return { [name]: e.field ? msg : (e.problems[0] ?? `${name.charAt(0).toUpperCase()}${name.slice(1)} is required`) }
  }
  return { form: msg }
}

export default function CreateDialog<T extends { id: number }>({
  entity, noun, fields, empty, sticky = ['level'], validate, toBody, nameOf, visual, afterSave, onCreated, onUndone, onClose,
}: {
  entity: 'words' | 'guests' | 'places' | 'objects'
  /** "guest": the title is "New guest" */
  noun: string
  fields: DialogField[]
  /** every value the form holds, empty */
  empty: DialogValues
  /** the values kept by Create and add another */
  sticky?: string[]
  /** what is wrong beyond an empty required field */
  validate?: (v: DialogValues) => FieldErrors
  /** what is sent, when it is not simply the fields (a place's spots) */
  toBody?: (v: DialogValues) => Record<string, unknown>
  /** how the toast names the new item: its hanzi, initial or final */
  nameOf: (created: T) => string
  /** the right column (an object's strokes), for what the form holds now */
  visual?: (values: DialogValues) => ReactNode
  /** saves what is not the item's own (the custom category's name), after the item */
  afterSave?: (values: DialogValues) => Promise<void>
  /** `closing`: after Create (the list shows the new row), not after Create and add another */
  onCreated: (created: T, closing: boolean) => void
  onUndone: () => void
  onClose: () => void
}) {
  const [values, setValues] = useState(empty)
  const [start, setStart] = useState(empty) // what the form opened with, or was emptied to
  const [errors, setErrors] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const saving = useRef(false)
  const root = useRef<HTMLDivElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  // where the focus goes after the next render: the first field, or the first one with an error
  const [focus, setFocus] = useState<{ on: 'first' | 'error' } | null>(null)
  useEffect(() => {
    if (!focus) return
    // a failed Create: each invalid field shakes once, the first takes the focus (invalidFields.ts)
    if (focus.on === 'error' && root.current?.querySelector('[aria-invalid="true"]')) { invalidFields(root.current); return }
    root.current?.querySelector<HTMLElement>('input')?.focus()
  }, [focus])
  useEffect(() => { if (asking) keep.current?.focus() }, [asking])

  const changed = Object.keys(values).some((k) => values[k].trim() !== (start[k] ?? '').trim())
  const patch = (p: Partial<DialogValues>) => {
    setValues((v) => ({ ...v, ...p }) as DialogValues)
    setErrors((e) => {
      const rest = { ...e }
      for (const k of ['form', ...Object.keys(p)]) delete rest[k]
      return rest
    })
    setAsking(false)
  }
  const requestClose = () => {
    if (saving.current) return
    if (asking) { setAsking(false); setFocus({ on: 'first' }) } // Esc again: back to the form
    else if (changed) setAsking(true)
    else onClose()
  }

  const save = async (again: boolean) => {
    if (saving.current || asking) return
    const wrong: FieldErrors = { ...validate?.(values) }
    for (const f of fields) if (f.required && !(values[f.key] ?? '').trim()) wrong[f.key] = `${f.label} is required`
    if (Object.keys(wrong).length) { setErrors(wrong); setFocus({ on: 'error' }); return }
    saving.current = true
    setBusy(true)
    setErrors({})
    try {
      const body: Record<string, unknown> = toBody?.(values) ?? {}
      for (const f of fields) {
        if (f.key in body || !(f.key in empty)) continue
        const v = values[f.key].trim()
        body[f.key] = f.kind === 'level' ? (v ? Number(v) : null) : v || null
      }
      const created = await api.post<T>(`/api/content/${entity}`, body)
      const name = nameOf(created)
      await afterSave?.(values).catch((e) => showToast({ kind: 'error', text: `${name} was added, but not everything was saved`, detail: (e as Error).message }))
      refreshCounts()
      onCreated(created, !again)
      showToast({
        text: `${name} added`,
        action: {
          label: 'Undo',
          run: async () => {
            try { await api.del(`/api/content/${entity}/${created.id}`); refreshCounts(); onUndone(); showToast({ text: `${name} removed again`, ms: 2500 }) }
            catch (e) { showToast({ kind: 'error', text: `Couldn’t remove ${name}`, detail: (e as Error).message }) }
          },
        },
      })
      if (!again) { onClose(); return }
      const next = { ...empty, ...Object.fromEntries(sticky.filter((k) => k in empty).map((k) => [k, values[k]])) }
      setValues(next)
      setStart(next)
      setFocus({ on: 'first' })
    } catch (e) {
      const wrong = errorField(e, fields.map((f) => f.key))
      setErrors(wrong)
      if (!wrong.form) setFocus({ on: 'error' })
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  const footer: ReactNode = asking
    ? <>
        <span role="alert">Discard this new {noun}?</span>
        <span className="spacer" />
        <button ref={keep} type="button" className="btn" onClick={requestClose}>Keep editing</button>
        <button type="button" className="btn danger" onClick={onClose}>Discard</button>
      </>
    : <>
        <button type="button" className="btn ghost" onClick={requestClose}>Cancel</button>
        <span className="spacer" />
        <button type="button" className="btn" data-another disabled={busy} aria-keyshortcuts="Control+Shift+Enter" onClick={() => save(true)}>
          Create and add another<kbd aria-hidden="true">{KEY_SUBMIT_ANOTHER}</kbd>
        </button>
        <button className="btn primary" disabled={busy} aria-keyshortcuts="Control+Enter">Create<kbd aria-hidden="true">{KEY_SUBMIT}</kbd></button>
      </>
  return (
    <Modal title={`New ${noun}`} onClose={requestClose} onSubmit={(e) => { e.preventDefault(); save(false) }} noValidate footer={footer}>
      <div className="item-dialog create-dialog" ref={root}>
        <DialogFields fields={fields} values={values} patch={patch} errors={errors} visual={visual?.(values)} />
        {errors.form && <p className="error" role="alert">{errors.form}</p>}
      </div>
    </Modal>
  )
}
