/* Taking an item out of review instead of deleting it. "Suspend from review" is the visible action;
   deleting sits behind the ⋯ menu and asks for the item's key typed by hand, because it also
   removes the review history. */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { api, type LinkedObject } from '../api'
import { showUndoToast } from './Toast'
import { useLabels } from '../settings'
import Icon from './Icon'
import { Modal } from './Pickers'
import { PopPanel, Presence } from './Presence'
import { focusables, inFloating } from './anchor'

export type ItemEntity = 'characters' | 'guests' | 'places' | 'objects' | 'words'

/** Suspends or unsuspends every card of an item at once, then offers Undo, which puts back exactly the cards it
 *  changed (one suspended on its own before stays so). `onChange` reloads what shows it. */
export async function suspendItem(entity: ItemEntity, id: number, suspended: boolean, name: string, onChange: () => void,
  onUndone: () => void = onChange) {
  const r = await api.post<{ changed?: number[] }>(`/api/content/${entity}/${id}/suspend`, { suspended })
  onChange()
  showUndoToast(`${name} ${suspended ? 'suspended' : 'unsuspended'}`, () => {
    api.post('/api/cards/suspend', { card_ids: r.changed ?? [], suspended: !suspended }).then(onUndone).catch(() => {})
  })
}

/** The same for one card. */
export async function suspendCard(cardId: number, suspended: boolean, name: string, onChange: () => void) {
  await api.post(`/api/cards/${cardId}/suspend`, { suspended })
  onChange()
  showUndoToast(`${name} ${suspended ? 'suspended' : 'unsuspended'}`, () => {
    api.post(`/api/cards/${cardId}/suspend`, { suspended: !suspended }).then(onChange).catch(() => {})
  })
}

export function SuspendButton({
  entity, id, name, suspended, onDone, onUndone, small,
}: {
  entity: ItemEntity; id: number; name: string; suspended: boolean; onDone: () => void
  /** after Undo (default: onDone) */
  onUndone?: () => void; small?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const toggle = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try { await suspendItem(entity, id, !suspended, name, onDone, onUndone) } finally { inFlight.current = false; setBusy(false) }
  }
  return (
    <button type="button" className={`btn ${suspended ? '' : 'ghost'}`} disabled={busy} onClick={toggle}
            aria-pressed={suspended} title={suspended ? 'Back into review, with its history' : "Stop showing it in reviews. Nothing is deleted; Unsuspend brings it back with its history."}>
      {suspended ? 'Unsuspend' : small ? 'Suspend' : 'Suspend from review'}
    </button>
  )
}

/** A small ⋯ menu for rarely used actions. Its first item has the focus when it opens; ↑/↓, Home and End move, Enter
 *  or Space picks, Esc closes it and Tab goes on from the ⋯ button, which gets the focus back. */
export function MoreMenu({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const close = () => setOpen(false)
  useEffect(() => {
    if (!open) return
    const click = (e: MouseEvent) => { if (!inFloating(e) && !btn.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false) } } // this Esc is the menu's, not the page's
    document.addEventListener('mousedown', click)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key) }
  }, [open])
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') { btn.current?.focus({ preventScroll: true }); close(); return } // the browser then moves on from the button
    const items = focusables(e.currentTarget)
    const i = items.indexOf(document.activeElement as HTMLElement)
    const to = e.key === 'ArrowDown' ? (i + 1) % items.length : e.key === 'ArrowUp' ? (i <= 0 ? items.length : i) - 1
      : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null
    if (to === null || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    e.stopPropagation()
    items[to]?.focus()
  }
  return (
    <div className="more-menu">
      <button ref={btn} type="button" className="btn ghost icon-btn" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="more" />
      </button>
      <Presence>
        {open && (
          <PopPanel className={`menu-pop${className ? ` ${className}` : ''}`} role="menu" aria-label={label} anchoring={{ anchor: btn, onClose: close, align: 'end' }} focus
                    onKeyDown={onKeyDown}
                    // before the item acts: a dialog it opens then gives the focus back to the ⋯ button
                    onClickCapture={(e) => { if ((e.target as Element).closest('.menu-item')) btn.current?.focus({ preventScroll: true }) }}
                    onClick={(e) => { if ((e.target as Element).closest('.menu-item')) close() }}>
            {children}
          </PopPanel>
        )}
      </Presence>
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
  what, keyText, onDelete, onClose, suspended, onSuspend, usedBy = 0, note, linked,
}: {
  what: string; keyText: string; onDelete: (withObject: boolean) => Promise<void>; onClose: () => void
  suspended: boolean; onSuspend: () => Promise<void>
  /** characters that use it: then it cannot be deleted, and the dialog says so and offers Suspend */
  usedBy?: number
  /** one more line about what stays */
  note?: ReactNode
  /** a character that is also an object: the dialog asks whether the object goes too */
  linked?: LinkedObject | null
}) {
  const L = useLabels()
  const [typed, setTyped] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = typed.trim() === keyText
  const run = async (f: () => Promise<void>) => {
    setBusy(true); setErr('')
    try { await f(); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  if (usedBy > 0) {
    return (
      <Modal title={`${what[0].toUpperCase()}${what.slice(1)} is in use`} onClose={onClose} size="confirm"
        footer={<><span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>{suspended ? 'Close' : 'Cancel'}</button>
          {!suspended && <button type="button" className="btn primary" disabled={busy} onClick={() => run(onSuspend)}>Suspend from review instead</button>}</>}>
        <div className="mini-form">
          <p>Used by {usedBy} {usedBy === 1 ? 'character' : 'characters'}: change them first. Nothing has been deleted.</p>
          {!suspended && <p className="tiny muted">To stop reviewing it but keep everything, suspend it instead.</p>}
          {err && <p className="error">{err}</p>}
        </div>
      </Modal>
    )
  }
  const suspendInstead = <button type="button" className="btn" disabled={busy} onClick={() => run(onSuspend)}>Suspend from review instead</button>
  return (
    <Modal title={`Delete ${what} for good?`} onClose={onClose} size="confirm"
      onSubmit={(e) => { e.preventDefault(); if (ok) run(() => onDelete(false)) }}
      footer={<>
        {/* with a linked object the footer holds its two answers, so Suspend moves up beside its explanation */}
        {!suspended && !linked && suspendInstead}
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        {linked
          ? <>
              <button type="button" className="btn danger" disabled={!ok || busy || linked.used_by_others > 0} onClick={() => run(() => onDelete(true))}>Delete both</button>
              <button className="btn danger" data-primary disabled={!ok || busy}>Keep {L.lc('object')}</button>
            </>
          : <button className="btn danger" data-primary disabled={!ok || busy}>Delete for good</button>}</>}>
      <div className="mini-form">
        <p>This removes it together with its cards and their whole review history. It cannot be undone in the app.</p>
        {note && <p>{note}</p>}
        {linked && (
          <p><b>Also delete the {L.lc('object')} “{linked.meaning ?? linked.glyph}”?</b>{' '}
            {linked.used_by_others > 0
              ? `It stays: ${linked.used_by_others === 1 ? 'another character uses' : `${linked.used_by_others} other characters use`} it.`
              : 'If you keep it, it is unlinked and keeps its glyph and its card.'}</p>
        )}
        {!suspended && (
          <p className="tiny muted">To stop reviewing it but keep everything, suspend it instead.</p>
        )}
        {!suspended && linked && <div className="button-row">{suspendInstead}</div>}
        <label>Type <b className="phrase" lang="zh-CN">{keyText}</b> to delete
          <input autoFocus autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        {err && <p className="error">{err}</p>}
      </div>
    </Modal>
  )
}
