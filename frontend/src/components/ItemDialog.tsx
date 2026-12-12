/* The small edit dialog of a guest or an object: their list rows are read-only, Enter or a click opens this.
   Save writes the changed fields; Suspend and Delete are here too, so the row stays quiet. */
import { useState, type FormEvent, type ReactNode } from 'react'
import { api } from '../api'
import { refreshCounts } from '../App'
import { DeleteDialog, SuspendButton, type ItemEntity } from './ItemActions'
import { Modal } from './Pickers'

export interface DialogField {
  key: string; label: string
  /** 'level' accepts digits only; empty = no own level */
  kind?: 'text' | 'level' | 'notes'
  required?: boolean
  render?: (value: string, set: (v: string) => void) => ReactNode
  className?: string; lang?: string; placeholder?: string
}

export default function ItemDialog({
  entity, id, title, keyText, fields, initial, suspended, usedBy, usedHref, onClose, onSaved, children,
}: {
  entity: ItemEntity; id: number; title: string; keyText: string; fields: DialogField[]; initial: Record<string, string>
  suspended: boolean; usedBy: number; usedHref: string; onClose: () => void; onSaved: () => void; children?: ReactNode
}) {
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
      <DeleteDialog what={title} keyText={keyText} suspended={suspended} onClose={() => { setDeleting(false); onClose() }}
                    onSuspend={async () => { await api.post(`/api/content/${entity}/${id}/suspend`, { suspended: true }); onSaved() }}
                    onDelete={async () => { await api.del(`/api/content/${entity}/${id}`); onSaved(); refreshCounts() }} />
    )
  }
  return (
    <Modal title={`Edit ${title}`} onClose={onClose}>
      <form className="item-dialog" onSubmit={save}>
        {fields.map((f) => (
          <label key={f.key} className="dialog-field">
            <span>{f.label}{f.required && <span className="muted"> (required)</span>}</span>
            {f.render ? f.render(values[f.key] ?? '', set(f.key))
              : f.kind === 'notes'
                ? <textarea rows={3} value={values[f.key] ?? ''} onChange={(e) => set(f.key)(e.target.value)} />
                : <input value={values[f.key] ?? ''} className={f.className} lang={f.lang} placeholder={f.placeholder}
                         inputMode={f.kind === 'level' ? 'numeric' : undefined} aria-invalid={f.required && !(values[f.key] ?? '').trim() ? true : undefined}
                         onChange={(e) => set(f.key)(f.kind === 'level' ? e.target.value.replace(/\D/g, '') : e.target.value)} />}
          </label>
        ))}
        {children}
        <p className="muted dialog-used">
          {usedBy > 0 ? <a href={usedHref} onClick={onClose}>Used by {usedBy} {usedBy === 1 ? 'character' : 'characters'}</a> : 'Not used by any character yet'}
        </p>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="dialog-actions">
          <SuspendButton entity={entity} id={id} suspended={suspended} onDone={() => { onSaved(); onClose() }} small />
          <button type="button" className="btn small ghost danger-text" onClick={() => setDeleting(true)} disabled={usedBy > 0}
                  title={usedBy > 0 ? 'Used by characters: change them first' : undefined}>Delete…</button>
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || missing.length > 0}>Save</button>
        </div>
      </form>
    </Modal>
  )
}
