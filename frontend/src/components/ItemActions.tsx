/* Taking an item out of review instead of deleting it. "Suspend from review" is the visible action;
   deleting sits behind the ⋯ menu and asks for the item's key typed by hand, because it also
   removes the review history. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../api'
import Icon from './Icon'
import { Modal } from './Pickers'

export type ItemEntity = 'characters' | 'guests' | 'places' | 'objects' | 'words'

export function SuspendButton({
  entity, id, suspended, onDone, small,
}: { entity: ItemEntity; id: number; suspended: boolean; onDone: () => void; small?: boolean }) {
  const [busy, setBusy] = useState(false)
  const toggle = async () => {
    setBusy(true)
    try { await api.post(`/api/content/${entity}/${id}/suspend`, { suspended: !suspended }); onDone() } finally { setBusy(false) }
  }
  return (
    <button type="button" className={`btn ${small ? 'small ' : ''}${suspended ? '' : 'ghost'}`} disabled={busy} onClick={toggle}
            aria-pressed={suspended} title={suspended ? 'Back into review, with its history' : 'No longer shown in reviews; nothing is deleted'}>
      {suspended ? 'Unsuspend' : small ? 'Suspend' : 'Suspend from review'}
    </button>
  )
}

/** A small ⋯ menu for rarely used actions. */
export function MoreMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const click = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', click)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key) }
  }, [open])
  return (
    <div className="more-menu" ref={box}>
      <button type="button" className="btn ghost icon-btn" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="more" />
      </button>
      {open && <div className="menu-pop" role="menu" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  )
}

export function DeleteMenuItem({ onClick, disabledReason }: { onClick: () => void; disabledReason?: string }) {
  return (
    <button type="button" role="menuitem" className="menu-item danger" onClick={onClick} disabled={!!disabledReason} title={disabledReason}>
      Delete…{disabledReason && <span className="tiny muted"> ({disabledReason.toLowerCase()})</span>}
    </button>
  )
}

/** Deleting for good: the item's key (hanzi, initial, final or glyph) must be typed to confirm. */
export function DeleteDialog({
  what, keyText, onDelete, onClose, suspended, onSuspend,
}: {
  what: string; keyText: string; onDelete: () => Promise<void>; onClose: () => void
  suspended: boolean; onSuspend: () => Promise<void>
}) {
  const [typed, setTyped] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = typed.trim() === keyText
  const run = async (f: () => Promise<void>) => {
    setBusy(true); setErr('')
    try { await f(); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal title={`Delete ${what} for good?`} onClose={onClose}>
      <form className="mini-form" onSubmit={(e) => { e.preventDefault(); if (ok) run(onDelete) }}>
        <p>This removes it together with its cards and their whole review history. It cannot be undone in the app.</p>
        {!suspended && (
          <p className="tiny muted">To stop reviewing it but keep everything, suspend it instead.</p>
        )}
        <label>Type <b className="phrase" lang="zh-CN">{keyText}</b> to delete
          <input autoFocus autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        {err && <p className="error">{err}</p>}
        <div className="row-end">
          {!suspended && <button type="button" className="btn primary" disabled={busy} onClick={() => run(onSuspend)}>Suspend from review instead</button>}
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn danger" disabled={!ok || busy}>Delete for good</button>
        </div>
      </form>
    </Modal>
  )
}
