/* The one way to add a word, guest, place or object: "New …" in the toolbar (or N) opens the edit dialog's
   fields empty. Create saves, closes and shows the new row; Create and add another saves, says so in a toast,
   empties the fields (except the sticky ones, such as Level) and puts the focus back in the first. Ctrl+Enter
   and Ctrl+Shift+Enter do the same. Required fields say what is missing under them, and nothing is saved until
   they are valid. Closing asks first, in the footer, when something has been typed, and so does every way off the page. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { api, ApiError } from '../api'
import { navigate, refreshCounts } from '../App'
import { useStillOpen } from '../entry'
import { KEY_SUBMIT, KEY_SUBMIT_ANOTHER } from '../keys'
import { DialogFields, type DialogField, type DialogValues } from './ItemDialog'
import DiscardFoot from './DiscardFoot'
import ExistingCard from './ExistingCard'
import { existingHref, goToKey, useExisting } from './existing'
import { Modal } from './Pickers'
import { toastOf, showToast } from './Toast'
import { added, deleted, failed } from '../toastText'
import { invalidFields } from './invalidFields'
import { useDialogGuard } from './useDialogGuard'
import { useFocusBefore } from './useFocusBefore'
import { NOT_FILLED_IN, useWaitingSave } from './useWaitingSave'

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

export default function CreateDialog<T extends { id: number; level?: number | null }>({
  entity,
  noun,
  fields,
  empty,
  initial,
  sticky = ['level'],
  validate,
  toBody,
  nameOf,
  visual,
  onCreated,
  onUndone,
  onClose,
  onOpenExisting,
  refocus = 0,
  settling,
  lost,
}: {
  entity: 'words' | 'guests' | 'places' | 'objects'
  /** "guest": the title is "New guest" */
  noun: string
  fields: DialogField[]
  /** every value the form holds, empty */
  empty: DialogValues
  /** what the form opens with, when it is not empty: the focus then goes to the first required field without a value */
  initial?: Partial<DialogValues>
  /** the values kept by Create and add another */
  sticky?: string[]
  /** what is wrong beyond an empty required field */
  validate?: (v: DialogValues) => FieldErrors
  /** what is sent, when it is not simply the fields (a place's spots) */
  toBody?: (v: DialogValues) => Record<string, unknown>
  /** how the toast names the new item: its type, its key and its name or pinyin ("Word 休息 xiūxi") */
  nameOf: (created: T) => string
  /** the right column (an object's strokes), for what the form holds now */
  visual?: (values: DialogValues) => ReactNode
  /** `closing`: after Create (the list shows the new row), not after Create and add another */
  onCreated: (created: T, closing: boolean) => void
  onUndone: () => void
  onClose: () => void
  /** the typed key is taken: Open, where the page can show the item itself (else its address) */
  onOpenExisting?: (id: number) => void
  /** raised when something filled in a field by itself: the focus goes again to the first empty field, or to Create */
  refocus?: number
  /** what is filled in by itself is still on its way: Create waits for it */
  settling?: (v: DialogValues) => boolean
  /** and the server did not answer */
  lost?: () => boolean
}) {
  const [values, setValues] = useState(() => ({ ...empty, ...initial }) as DialogValues)
  const [start, setStart] = useState(values) // what the form opened with, or was emptied to
  const [errors, setErrors] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<{ then: () => void } | null>(null)
  const saving = useRef(false)
  const stillOpen = useStillOpen()
  const root = useRef<HTMLDivElement>(null)
  const create = useRef<HTMLButtonElement>(null)
  // where the focus goes after the next render: the first field, or the first one with an error
  const [focus, setFocus] = useState<{ on: 'first' | 'error' | 'open' } | null>(initial ? { on: 'open' } : null)
  useEffect(() => {
    if (!focus) return
    // a failed Create: each invalid field shakes once, the first takes the focus (invalidFields.ts)
    if (focus.on === 'error' && root.current?.querySelector('[aria-invalid="true"]')) {
      invalidFields(root.current)
      return
    }
    const inputs = [...(root.current?.querySelectorAll<HTMLInputElement>('input') ?? [])]
    // opened filled in: the first empty field, or Create when nothing is missing
    const next = focus.on === 'open' ? (inputs.find((i) => !i.value.trim()) ?? create.current) : inputs[0]
    ;(next ?? inputs[0])?.focus()
  }, [focus])
  useEffect(() => {
    if (refocus) setFocus({ on: 'open' })
  }, [refocus])

  const changed = Object.keys(values).some((k) => values[k].trim() !== (start[k] ?? '').trim())
  const patch = (p: Partial<DialogValues>, auto = false) => {
    setValues((v) => ({ ...v, ...p }) as DialogValues)
    if (auto) setStart((s) => ({ ...s, ...p }) as DialogValues) // filled in by the app: no change to discard
    setErrors((e) => {
      const rest = { ...e }
      for (const k of ['form', ...Object.keys(p)]) delete rest[k]
      return rest
    })
    if (!auto) setAsking(null) // typed on: the question has its answer
  }
  const before = useFocusBefore('.create-dialog', true) // the field that gets the focus back from the question
  const question = (then: () => void) => {
    before.keep()
    setAsking({ then })
  }
  const requestClose = () => {
    if (saving.current) return
    if (asking) {
      flushSync(() => setAsking(null))
      before.giveBack()
    } // Esc again: back to the form
    else if (changed || waiting) question(onClose)
    else onClose()
  }

  // what has the typed key already: its card, and nothing is filled in or sent (existing.ts)
  const key = fields[0].key
  const existing = useExisting(entity, entity === 'words' ? values[key].replace(/\s+/g, '') : values[key].trim())
  const taken = existing.item
  const toKey = () => goToKey(root.current?.querySelector('input'))
  const openExisting = () => {
    const go = () => {
      unguard()
      onClose()
      if (onOpenExisting) onOpenExisting(taken!.id)
      else navigate(existingHref(entity, taken!.id))
    }
    if (Object.keys(values).some((k) => k !== key && values[k].trim() !== (start[k] ?? '').trim())) question(go)
    else go()
  }

  const waits = !taken && (!existing.known || (settling?.(values) ?? false))
  const { waiting, wait } = useWaitingSave<{ again: boolean }>({
    ready: !waits,
    lost: () => !taken && (lost?.() ?? false),
    hold: !!asking,
    save: ({ again }) => void save(again),
    giveUp: () => setErrors({ form: NOT_FILLED_IN }),
  })
  const unguard = useDialogGuard((changed || waiting) && !busy, (then) =>
    question(() => {
      onClose()
      then()
    }),
  )
  const save = async (again: boolean) => {
    if (saving.current || asking) return
    if (taken) {
      toKey()
      return
    }
    if (waits) {
      setErrors({})
      wait({ again })
      return
    }
    const wrong: FieldErrors = { ...validate?.(values) }
    for (const f of fields) if (f.required && !(values[f.key] ?? '').trim()) wrong[f.key] = `${f.label} is required`
    if (Object.keys(wrong).length) {
      setErrors(wrong)
      setFocus({ on: 'error' })
      return
    }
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
      refreshCounts()
      onCreated(created, !again)
      showToast({
        id: toastOf('item', `${entity}/${created.id}`),
        text: added(name, created.level),
        action: {
          label: 'Undo',
          run: async () => {
            try {
              await api.del(`/api/content/${entity}/${created.id}`)
              refreshCounts()
              onUndone()
              showToast({ id: toastOf('item', `${entity}/${created.id}`), text: deleted(name) })
            } catch (e) {
              showToast({ kind: 'error', text: failed.delete(name, (e as Error).message) })
            }
          },
        },
      })
      if (!again) {
        unguard()
        onClose()
        return
      }
      const next = { ...empty, ...Object.fromEntries(sticky.filter((k) => k in empty).map((k) => [k, values[k]])) }
      setValues(next)
      setStart(next)
      setFocus({ on: 'first' })
    } catch (e) {
      const taken = stillOpen() && e instanceof ApiError && e.field === key && !!(await existing.check())
      // the form holds what the created item would: the same keys, as text
      if (!stillOpen()) showToast({ kind: 'error', text: failed.save(nameOf(values as unknown as T), (e as Error).message) })
      else if (taken) {
        toKey()
        return
      }
      const wrong = errorField(
        e,
        fields.map((f) => f.key),
      )
      setErrors(wrong)
      if (!wrong.form) setFocus({ on: 'error' })
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  const discard = () => {
    unguard()
    asking?.then()
  }
  const footer: ReactNode = asking ? (
    <DiscardFoot question={`Discard this new ${noun}?`} onKeep={requestClose} onDiscard={discard} />
  ) : (
    <>
      <button type="button" className="btn ghost" onClick={requestClose}>
        Cancel
      </button>
      <span className="spacer" />
      <button type="button" className="btn" data-another disabled={busy} aria-keyshortcuts="Control+Shift+Enter" onClick={() => save(true)}>
        <span className="key-label">Create and add another</span>
        <kbd aria-hidden="true">{KEY_SUBMIT_ANOTHER}</kbd>
      </button>
      <button ref={create} className="btn primary" disabled={busy} aria-keyshortcuts="Control+Enter">
        <span className="key-label">Create</span>
        <kbd aria-hidden="true">{KEY_SUBMIT}</kbd>
      </button>
    </>
  )
  return (
    <Modal
      title={`New ${noun}`}
      onClose={requestClose}
      onSubmit={(e) => {
        e.preventDefault()
        save(false)
      }}
      noValidate
      footer={footer}
    >
      <div className="item-dialog create-dialog" ref={root}>
        <DialogFields
          fields={fields}
          values={values}
          patch={patch}
          errors={errors}
          visual={visual?.(values)}
          hold={!!taken || !existing.known}
          taken={taken ? (id) => <ExistingCard id={id} entity={entity} item={taken} onAction={openExisting} /> : undefined}
        />
        {errors.form && (
          <p className="error" role="alert">
            {errors.form}
          </p>
        )}
      </div>
    </Modal>
  )
}
