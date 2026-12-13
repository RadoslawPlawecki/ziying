/* The edit dialog of a guest or an object: their list rows are read-only, Enter or a click opens this.
   Save writes the changed fields; Suspend and Delete are here too, so the row stays quiet. 720 px wide:
   the fields in a grid (a narrow field such as Glyph shares its row with the next one; Level has its hint
   beside it), with a visual (an object's stroke order) in a 160 px column on the right, top-aligned with the
   first row (above the fields below 760 px); below them, across the whole dialog, "Used by N characters". */
import Field from './Field'
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api } from '../api'
import { refreshCounts } from '../App'
import { DeleteDialog, SuspendButton, type ItemEntity } from './ItemActions'
import { Modal } from './Pickers'
import { UsedBySection, useUsedChars } from './UsedBy'

export interface DialogField {
  key: string; label: string
  /** 'level' accepts digits only; empty = no own level */
  kind?: 'text' | 'level' | 'notes'
  required?: boolean
  render?: (value: string, set: (v: string) => void) => ReactNode
  className?: string; lang?: string; placeholder?: string
  /** muted helper text under the field (beside it for a level) */
  hint?: string
  /** 80 px wide, sharing its row with the next field (Glyph and Meaning, Initial and Name) */
  narrow?: boolean
}

export default function ItemDialog({
  entity, id, title, heading, keyText, fields, initial, suspended, usedBy, usedHref, onClose, onSaved, children, visual,
  onOpenCharacter,
}: {
  entity: ItemEntity; id: number; title: string; keyText: string; fields: DialogField[]; initial: Record<string, string>
  suspended: boolean; usedBy: number; usedHref: string; onClose: () => void; onSaved: () => void; children?: ReactNode
  /** the right column (an object's stroke order and the characters that use it) */
  visual?: ReactNode
  /** the dialog's heading, when it needs more than "Edit {title}" in plain text (a glyph in the CJK fonts) */
  heading?: ReactNode
  /** a character of "Used by" was clicked: the page closes the dialog and opens its peek panel */
  onOpenCharacter?: (id: number) => void
}) {
  const used = useUsedChars(entity, id)
  const uid = useId()
  const [values, setValues] = useState(initial)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const set = (k: string) => (v: string) => setValues((x) => ({ ...x, [k]: v }))
  const changed = fields.filter((f) => (values[f.key] ?? '') !== (initial[f.key] ?? ''))
  const missing = fields.filter((f) => f.required && !(values[f.key] ?? '').trim())

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!changed.length) { onClose(); return }
    setBusy(true)
    setErr('')
    try {
      const body: Record<string, unknown> = {}
      for (const f of changed) {
        const v = (values[f.key] ?? '').trim()
        body[f.key] = f.kind === 'level' ? (v ? Number(v) : null) : v || null
      }
      await api.put(`/api/content/${entity}/${id}`, body)
      onSaved()
      refreshCounts()
      onClose()
    } catch (x) {
      setErr((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (deleting) {
    return (
      <DeleteDialog what={title} keyText={keyText} suspended={suspended} usedBy={usedBy} onClose={() => { setDeleting(false); onClose() }}
                    onSuspend={async () => { await api.post(`/api/content/${entity}/${id}/suspend`, { suspended: true }); onSaved() }}
                    onDelete={async () => { await api.del(`/api/content/${entity}/${id}`); onSaved(); refreshCounts() }} />
    )
  }
  const form = (
    <div className="item-dialog-fields">
      {fields.map((f) => {
        const input = f.render ? f.render(values[f.key] ?? '', set(f.key))
          : f.kind === 'notes'
            ? <GrowingNotes id={`${uid}-${f.key}`} value={values[f.key] ?? ''} onChange={set(f.key)} />
            : <input id={`${uid}-${f.key}`} value={values[f.key] ?? ''} className={`${f.className ?? ''}${f.kind === 'level' ? ' level-input' : ''}`.trim() || undefined}
                     lang={f.lang} placeholder={f.placeholder}
                     inputMode={f.kind === 'level' ? 'numeric' : undefined} aria-invalid={f.required && !(values[f.key] ?? '').trim() ? true : undefined}
                     onChange={(e) => set(f.key)(f.kind === 'level' ? e.target.value.replace(/\D/g, '') : e.target.value)} />
        return (
          // required fields are plain; only "optional" sits beside a label. The level is short: its hint sits
          // beside it on the same line; any other hint goes under its field
          <Field key={f.key} label={f.label} optional={!f.required} className={`dialog-field field-${f.key}${f.narrow ? ' is-narrow' : ''}`}
                 hint={f.kind === 'level' ? undefined : f.hint} controlId={f.render ? undefined : `${uid}-${f.key}`}>
            {f.kind === 'level'
              ? <span className="level-row">{input}{f.hint && <span className="field-help">{f.hint}</span>}</span>
              : input}
          </Field>
        )
      })}
      {children}
    </div>
  )
  return (
    <Modal title={`Edit ${title}`} heading={heading} onClose={onClose} className={visual ? 'dialog-two-col' : undefined}
      onSubmit={save}
      footer={<>
        <SuspendButton entity={entity} id={id} suspended={suspended} onDone={() => { onSaved(); onClose() }} small />
        {/* always active: for an item in use, the next step says why it cannot go and offers Suspend */}
        <button type="button" className="btn ghost danger-text" onClick={() => setDeleting(true)}>Delete…</button>
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy || missing.length > 0}>Save</button></>}>
      <div className="item-dialog">
        {visual
          ? <div className="item-dialog-body">{form}<aside className="item-dialog-side">{visual}</aside></div>
          : form}
        <UsedBySection data={used} total={usedBy} allHref={usedHref} onShowAll={onClose}
                       onOpen={(cid) => onOpenCharacter ? onOpenCharacter(cid) : (onClose(), location.assign(`#/characters/${cid}`))} />
        {err && <p className="error" role="alert">{err}</p>}
      </div>
    </Modal>
  )
}

/** Notes: the remaining width, growing with the text from 3 up to 8 lines (then it scrolls). */
function GrowingNotes({ id, value, onChange }: { id?: string; value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const cs = getComputedStyle(el)
    const border = el.offsetHeight - el.clientHeight
    const max = (parseFloat(cs.lineHeight) || 20) * 8 + parseFloat(cs.paddingTop || '0') + parseFloat(cs.paddingBottom || '0') + border
    const want = el.scrollHeight + border
    el.style.height = `${Math.min(want, max)}px`
    el.style.overflowY = want > max ? 'auto' : 'hidden'
  }, [value])
  return <textarea id={id} ref={ref} rows={3} className="notes-grow" value={value} onChange={(e) => onChange(e.target.value)} />
}
