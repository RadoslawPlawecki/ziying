/* The edit dialog of a guest or an object: their list rows are read-only, Enter or a click opens this.
   Save writes the changed fields; Delete is here too, so the row stays quiet (Suspend is in the row of its card). With
   something changed, every way out but Save asks first: Esc, ✕, Cancel, a link or a character in it, the browser's Back.
   720 px wide: the fields in a grid, 96 px and the rest: a narrow field shares its row with the next one (Glyph and Meaning,
   Level and Notes), with a visual (an object's stroke order) in a 200 px column on the right beside both rows
   (under them below 760 px); below them, across the whole dialog, "Used by N characters" and the item's card. */
import type { Help } from './HelpTip'
import Field from './Field'
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { api, ApiError } from '../api'
import { navigate, refreshCounts, setLeaveGuard } from '../App'
import { readEntry, useStillOpen } from '../entry'
import { pinyinChange } from '../pinyinInput'
import CardRows, { type CardRow } from './CardRows'
import DiscardFoot from './DiscardFoot'
import { EditActions } from './EditFoot'
import ExistingCard from './ExistingCard'
import { existingHref, goToKey, useExisting } from './existing'
import { DeleteDialog, suspendItem, type ItemEntity } from './ItemActions'
import { Modal } from './Pickers'
import { toastOf, showToast } from './Toast'
import { deleted, failed, moved, saved } from '../toastText'
import { UsedBySection, useUsedChars } from './UsedBy'
import { TipInput } from './TipButton'

export type DialogValues = Record<string, string>

export interface DialogField {
  key: string
  label: string
  /** 'level' accepts digits only; empty = no own level. 'pinyin' turns tone numbers into marks while typing */
  kind?: 'text' | 'level' | 'notes' | 'pinyin'
  required?: boolean
  render?: (value: string, set: (v: string) => void, form: { values: DialogValues; patch: (p: Partial<DialogValues>) => void; invalid: boolean }) => ReactNode
  /** shown right under the field, across the form (the dictionary's suggestions for a word) */
  /** `auto`: filled in by the app (a word's level), no change of the user's: Esc closes without asking */
  /** `hold`: the key may be taken, so nothing is filled in (existing.ts) */
  after?: (form: { values: DialogValues; patch: (p: Partial<DialogValues>, auto?: boolean) => void; hold: boolean }) => ReactNode
  className?: string
  lang?: string
  placeholder?: string
  /** muted helper text under the field (beside it for a level); a function: by what the form holds now */
  hint?: string | ((values: DialogValues) => string | undefined)
  /** the "?" after the label, by what the form holds now */
  help?: (values: DialogValues) => Help | undefined
  /** 96 px wide, sharing its row with the next field (Glyph and Meaning, Initial and Name, Level and Notes) */
  narrow?: boolean
  /** a tooltip on the field (what an empty Level means) */
  tip?: string
}

/** The fields of the edit dialog (ItemDialog) and of New … (CreateDialog). `errors` has the message of each
 *  wrong field; without it (editing) an empty required field is only marked. */
/** What is wrong in a row of fields, in as few words as fit under it: the missing ones together ("Initial is
 *  required", "Initial and name are required"), then any other message on its own line. */
export function rowMessage(items: { label: string; error?: string }[]): string[] {
  const failed = items.filter((x): x is { label: string; error: string } => !!x.error)
  const missing = failed.filter((x) => / is required$/.test(x.error)).map((x, k) => (k ? x.label.toLowerCase() : x.label))
  const other = failed.filter((x) => !/ is required$/.test(x.error)).map((x) => x.error)
  const joined = missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}` : missing[0]
  return [...(missing.length ? [`${joined} ${missing.length > 1 ? 'are' : 'is'} required`] : []), ...other]
}

export function DialogFields({
  fields,
  values,
  patch,
  errors,
  visual,
  taken,
  hold = false,
}: {
  fields: DialogField[]
  values: DialogValues
  patch: (p: Partial<DialogValues>, auto?: boolean) => void
  errors?: Record<string, string>
  /** the right column (an object's strokes) */
  visual?: ReactNode
  /** the card of the item that has the first field's key already: under its row, everything else is dimmed */
  taken?: (id: string) => ReactNode
  hold?: boolean
}) {
  const uid = useId()
  const card = taken?.(`${uid}-taken`)
  return (
    <div className={`item-dialog-fields${visual ? ' has-visual' : ''}`}>
      {fields.map((f, i) => {
        const value = values[f.key] ?? ''
        const set = (v: string) => patch({ [f.key]: v })
        // a narrow field and the one beside it say what is wrong under their row, across it (never in 96 px)
        const paired = f.narrow ? i : fields[i - 1]?.narrow ? i - 1 : -1
        const rowErrId = `${uid}-row-${paired}`
        const rowError =
          paired >= 0 ? rowMessage([fields[paired], fields[paired + 1]].filter(Boolean).map((x) => ({ label: x.label, error: errors?.[x.key] }))) : []
        const error = paired >= 0 ? undefined : errors?.[f.key]
        const own = !!card && i === 0,
          off = !!card && i > 0
        const invalid = own || (errors ? !!errors[f.key] : !!f.required && !value.trim())
        const input = f.render ? (
          f.render(value, set, { values, patch, invalid })
        ) : f.kind === 'notes' ? (
          <GrowingNotes id={`${uid}-${f.key}`} value={value} onChange={set} beside={!!fields[i - 1]?.narrow} />
        ) : (
          <TipInput
            id={`${uid}-${f.key}`}
            value={value}
            className={`${f.className ?? ''}${f.kind === 'level' ? ' level-input' : ''}`.trim() || undefined}
            lang={f.lang}
            placeholder={f.placeholder}
            tip={f.tip}
            inputMode={f.kind === 'level' ? 'numeric' : undefined}
            aria-invalid={invalid || undefined}
            onChange={(e) => (f.kind === 'pinyin' ? pinyinChange(e, set) : set(f.kind === 'level' ? e.target.value.replace(/\D/g, '') : e.target.value))}
          />
        )
        return (
          // required fields are plain; only "optional" sits beside a label
          <Fragment key={f.key}>
            <Field
              label={f.label}
              optional={!f.required}
              className={`dialog-field field-${f.key}${f.narrow ? ' is-narrow' : ''}`}
              error={error}
              errorId={own ? `${uid}-taken` : rowError.length && errors?.[f.key] ? rowErrId : undefined}
              off={off}
              hint={typeof f.hint === 'function' ? f.hint(values) : f.hint}
              help={f.help?.(values)}
              controlId={f.render ? undefined : `${uid}-${f.key}`}
            >
              {input}
            </Field>
            {paired === i - 1 && rowError.length > 0 && (
              <p className="field-error field-row-error" id={rowErrId} role="alert">
                {rowError.map((m) => (
                  <span key={m}>{m}</span>
                ))}
              </p>
            )}
            {card && i === (fields[0].narrow ? 1 : 0) && card}
            {f.after?.({ values, patch, hold })}
          </Fragment>
        )
      })}
      {visual && (
        <aside className={card ? 'item-dialog-side is-dimmed' : 'item-dialog-side'} inert={!!card || undefined}>
          {visual}
        </aside>
      )}
    </div>
  )
}

/** What onSaved may answer in Levels: the item is in another level now (null: in none). */
export interface Moved {
  movedTo: number | null
}

export default function ItemDialog({
  entity,
  id,
  title,
  heading,
  keyText,
  named,
  fields,
  initial,
  suspended,
  usedBy,
  usedHref,
  onClose,
  onSaved,
  visual,
  onOpenCharacter,
  onOpenExisting,
  onDeleted,
  extraBody,
  deleteNote,
  cards,
}: {
  entity: ItemEntity
  id: number
  title: string
  keyText: string
  fields: DialogField[]
  initial: Record<string, string>
  suspended: boolean
  usedBy: number
  usedHref: string
  onClose: () => void
  onSaved: () => unknown
  /** how a toast names it, from the form's values: "f- Flora" */
  named: (values: DialogValues) => string
  /** the right column (an object's stroke order), for what the form holds now */
  visual?: (values: DialogValues) => ReactNode
  /** what is sent besides the changed fields (an object's link); nothing when it is empty */
  extraBody?: (values: DialogValues) => Record<string, unknown>
  /** one more line of the delete confirmation */
  deleteNote?: ReactNode
  /** the dialog's heading, when it needs more than "Edit {title}" in plain text (a glyph in the CJK fonts) */
  heading?: ReactNode
  /** its card, with its state, its history and Suspend; what is typed in the form stays as it is */
  cards?: CardRow[]
  /** it was deleted (before onSaved) */
  onDeleted?: () => void
  /** another item has the typed key: Open, where the page can show it itself (else its address) */
  onOpenExisting?: (id: number) => void
  /** a character of "Used by" was clicked: the page closes the dialog and opens its peek panel */
  onOpenCharacter?: (id: number) => void
}) {
  const used = useUsedChars(entity, id)
  const [values, setValues] = useState<DialogValues>(initial)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const changed = fields.filter((f) => (values[f.key] ?? '') !== (initial[f.key] ?? ''))
  const missing = fields.filter((f) => f.required && !(values[f.key] ?? '').trim())
  // typed and put back as it was is no change
  const [start] = useState(initial)
  const dirty = Object.keys(values).some((k) => (values[k] ?? '').trim() !== (start[k] ?? '').trim())
  const [asking, setAsking] = useState<{ then: () => void } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const keyField = fields[0].key
  const typedKey = (values[keyField] ?? '').trim()
  const existing = useExisting(entity, typedKey === (start[keyField] ?? '').trim() ? '' : typedKey, id)
  const toKey = () => goToKey(box.current?.querySelector('input'))
  const typing = useRef<HTMLElement | null>(null) // the field that gets the focus back from the question
  const question = (then: () => void) => {
    const on = document.activeElement as HTMLElement | null
    typing.current = on && box.current?.contains(on) ? on : (box.current?.querySelector('input') ?? null)
    setDeleting(false)
    setAsking({ then })
  }
  const ask = (then: () => void) => {
    if (dirty) question(then)
    else then()
  }
  // at once: a frame later the focus could leave a field that is being typed in already
  const keep = () => {
    flushSync(() => setAsking(null))
    typing.current?.focus()
  }
  const requestClose = () => {
    if (asking) keep()
    else if (!busy) ask(onClose)
  } // Esc again: back to the form
  // the ways out the dialog does not see (a link in it, the browser's Back, closing the tab): refused, then asked about
  // `unguard` takes away the dialog's own guard only: an answer may come once another page has set one
  const unguard = useRef(() => {})
  const stillOpen = useStillOpen()
  useEffect(() => {
    if (!dirty) return
    unguard.current = setLeaveGuard((to) => {
      question(() => {
        if (to === undefined || to === readEntry().from) window.history.back()
        else navigate(to)
      })
      return false
    })
    return unguard.current
  }, [dirty])
  const openExisting = () => {
    const to = existing.item!.id
    const go = () => {
      unguard.current()
      if (onOpenExisting) onOpenExisting(to)
      else navigate(existingHref(entity, to))
    }
    if (Object.keys(values).some((k) => k !== keyField && (values[k] ?? '').trim() !== (start[k] ?? '').trim())) question(go)
    else go()
  }
  const discard = () => {
    unguard.current()
    asking?.then()
  }
  const gone = useRef(false)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (asking) return
    if (existing.item) {
      toKey()
      return
    }
    const extra = extraBody?.(values) ?? {}
    if (!changed.length && !Object.keys(extra).length) {
      onClose()
      return
    }
    setBusy(true)
    setErr('')
    try {
      const body: Record<string, unknown> = { ...extra }
      for (const f of changed) {
        const v = (values[f.key] ?? '').trim()
        body[f.key] = f.kind === 'level' ? (v ? Number(v) : null) : v || null
      }
      if (Object.keys(body).length) await api.put(`/api/content/${entity}/${id}`, body)
      const went = (await onSaved()) as Moved | null | undefined // the list behind has it before the dialog goes
      refreshCounts()
      showToast({
        id: toastOf('item', `${entity}/${id}`),
        text: went?.movedTo !== undefined ? moved((values.name ?? values.meaning ?? '').trim() || keyText, went.movedTo) : saved(named(values)),
      })
      unguard.current()
      onClose()
    } catch (x) {
      const taken = stillOpen() && x instanceof ApiError && x.field === keyField && !!(await existing.check())
      if (!stillOpen()) showToast({ kind: 'error', text: failed.save(named(values), (x as Error).message) })
      else if (taken) {
        toKey()
        return
      }
      setErr((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (deleting) {
    return (
      <DeleteDialog
        what={title}
        keyText={keyText}
        suspended={suspended}
        usedBy={usedBy}
        note={deleteNote}
        onClose={() => {
          setDeleting(false)
          if (!dirty || gone.current) onClose()
        }}
        onSuspend={() => suspendItem(entity, id, true, named(initial), onSaved)}
        onDelete={async () => {
          await api.del(`/api/content/${entity}/${id}`)
          gone.current = true
          unguard.current()
          showToast({ id: toastOf('item', `${entity}/${id}`), text: deleted(named(initial)) })
          onDeleted?.()
          await onSaved()
          refreshCounts()
        }}
      />
    )
  }
  return (
    <Modal
      title={`Edit ${title}`}
      heading={heading}
      onClose={requestClose}
      onSubmit={save}
      footer={
        asking ? (
          <DiscardFoot question="Discard changes?" onKeep={keep} onDiscard={discard} />
        ) : (
          <>
            <EditActions onDelete={() => setDeleting(true)} save={{ disabled: busy || missing.length > 0 }}>
              <button type="button" className="btn ghost" onClick={requestClose}>
                Cancel
              </button>
            </EditActions>
          </>
        )
      }
    >
      <div className="item-dialog" ref={box}>
        <DialogFields
          fields={fields}
          values={values}
          patch={(p) => {
            setValues((x) => ({ ...x, ...p }) as DialogValues)
            setAsking(null)
          }}
          visual={visual?.(values)}
          taken={existing.item ? (cardId) => <ExistingCard id={cardId} entity={entity} item={existing.item!} onAction={openExisting} /> : undefined}
        />
        <UsedBySection
          data={used}
          total={usedBy}
          allHref={usedHref}
          onShowAll={() => {
            if (!dirty) onClose()
          }}
          onOpen={(cid) => ask(() => (onOpenCharacter ? onOpenCharacter(cid) : (onClose(), location.assign(`#/characters/${cid}`))))}
        />
        {!!cards?.length && (
          <section className="item-dialog-cards" aria-label="Status">
            <h3 className="used-head">Status</h3>
            <CardRows cards={cards} of={keyText} onChange={onSaved} />
          </section>
        )}
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
      </div>
    </Modal>
  )
}

/** Notes, growing with its text, then scrolling: from 3 to 8 lines; beside a narrow field (Level), from that
 *  field's height to 6 lines. */
function GrowingNotes({ id, value, onChange, beside }: { id?: string; value: string; onChange: (v: string) => void; beside?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const cs = getComputedStyle(el)
    const border = el.offsetHeight - el.clientHeight
    const max = (parseFloat(cs.lineHeight) || 20) * (beside ? 6 : 8) + parseFloat(cs.paddingTop || '0') + parseFloat(cs.paddingBottom || '0') + border
    const want = el.scrollHeight + border
    el.style.height = `${Math.min(want, max)}px`
    el.style.overflowY = want > max ? 'auto' : 'hidden'
  }, [value, beside])
  return (
    <textarea
      id={id}
      ref={ref}
      rows={beside ? 1 : 3}
      className={`notes-grow${beside ? ' is-beside' : ''}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}
