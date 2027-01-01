/* Taking an item out of review instead of deleting it. Suspend is the pause icon in the row of a card (CardRows.tsx), its
   one place; Delete… stands in the footer (EditFoot.tsx) and asks for the item's key typed by hand, because it also
   removes the review history. */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react'
import { api, type LinkedObject } from '../api'
import { dismissToast, toastOf, showToast, showUndoToast } from './Toast'
import { useStillOpen } from '../entry'
import { failed, suspendedCard, suspendedItem } from '../toastText'
import { useLabels } from '../settings'
import Icon from './Icon'
import { Modal } from './Pickers'
import { PopPanel, Presence } from './Presence'
import { focusables, inFloating } from './anchor'

export type ItemEntity = 'characters' | 'guests' | 'places' | 'objects' | 'words'

const say = (e: unknown) => showToast({ kind: 'error', text: failed.other((e as Error).message) })

/** The toast of the item a card was last suspended or resumed with. */
const toastOfItem = new Map<number, string>()

/** Suspends or resumes every card of an item at once, then offers Undo, which puts back exactly the cards it
 *  changed (one suspended on its own before stays so). `name`: the item ("日 rì"). `onChange`
 *  reloads what shows it. */
export async function suspendItem(entity: ItemEntity, id: number, suspended: boolean, name: string, onChange: () => void, onUndone: () => void = onChange) {
  const r = await api.post<{ changed?: number[] }>(`/api/content/${entity}/${id}/suspend`, { suspended }).catch(say)
  if (!r) return
  onChange()
  // what was said about its cards one by one no longer stands
  for (const c of r.changed ?? []) {
    dismissToast(toastOf('card', c))
    toastOfItem.set(c, toastOf('suspend', `${entity}/${id}`))
  }
  showUndoToast(toastOf('suspend', `${entity}/${id}`), suspendedItem(name, suspended), () => {
    api
      .post('/api/cards/suspend', { card_ids: r.changed ?? [], suspended: !suspended })
      .then(onUndone)
      .catch(say)
  })
}

/** The same for one card: "Scene (read) for 日 rì suspended". `kind` is the card type's label; `onChange` may answer false:
 *  then the toast leaves the item out (in a review, where it would give the next card away), as with `named` false (on the
 *  item's own page or panel, which says what it is). */
export async function suspendCard(cardId: number, suspended: boolean, kind: string, onChange: () => void | Promise<boolean | void>, named = true) {
  const r = await api.post<{ title?: string | null }>(`/api/cards/${cardId}/suspend`, { suspended }).catch(say)
  if (!r) return
  const naming = await onChange()
  const item = toastOfItem.get(cardId)
  if (item) {
    dismissToast(item)
    toastOfItem.delete(cardId)
  } // it spoke for this card too
  showUndoToast(toastOf('card', cardId), suspendedCard(kind, !named || naming === false ? null : r.title || null, suspended), () => {
    api.post(`/api/cards/${cardId}/suspend`, { suspended: !suspended }).then(onChange).catch(say)
  })
}

/** A small menu under `anchor`, its button. The first item has the focus when it opens; ↑/↓, Home and End move, Enter or
 *  Space picks, Esc closes it and Tab goes on from the button, which gets the focus back. */
export function MenuPop({
  anchor,
  open,
  onClose,
  label,
  className,
  children,
}: {
  anchor: RefObject<HTMLButtonElement | null>
  open: boolean
  onClose: () => void
  label: string
  className?: string
  children: ReactNode
}) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return
    const click = (e: MouseEvent) => {
      if (!inFloating(e) && !anchor.current?.contains(e.target as Node)) close.current()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close.current()
      }
    } // this Esc is the menu's, not the page's
    document.addEventListener('mousedown', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', click)
      document.removeEventListener('keydown', key)
    }
  }, [open, anchor])
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      anchor.current?.focus({ preventScroll: true })
      onClose()
      return
    } // the browser then moves on from the button
    const items = focusables(e.currentTarget)
    const i = items.indexOf(document.activeElement as HTMLElement)
    const to =
      e.key === 'ArrowDown'
        ? (i + 1) % items.length
        : e.key === 'ArrowUp'
          ? (i <= 0 ? items.length : i) - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : null
    if (to === null || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    e.stopPropagation()
    items[to]?.focus()
  }
  return (
    <Presence>
      {open && (
        <PopPanel
          className={`menu-pop${className ? ` ${className}` : ''}`}
          role="menu"
          aria-label={label}
          anchoring={{ anchor, onClose, align: 'end' }}
          focus
          onKeyDown={onKeyDown}
          // before the item acts: a dialog it opens then gives the focus back to the button
          onClickCapture={(e) => {
            if ((e.target as Element).closest('.menu-item')) anchor.current?.focus({ preventScroll: true })
          }}
          onClick={(e) => {
            if ((e.target as Element).closest('.menu-item')) onClose()
          }}
        >
          {children}
        </PopPanel>
      )}
    </Presence>
  )
}

/** The ⋯ menu for rarely used actions. */
export function MoreMenu({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  return (
    <div className="more-menu">
      <button
        ref={btn}
        type="button"
        className="btn ghost icon-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="more" />
      </button>
      <MenuPop anchor={btn} open={open} onClose={() => setOpen(false)} label={label} className={className}>
        {children}
      </MenuPop>
    </div>
  )
}

/** Deleting for good: the item's key (hanzi, initial, final or glyph) must be typed to confirm. */
export function DeleteDialog({
  what,
  keyText,
  onDelete,
  onClose,
  suspended,
  onSuspend,
  usedBy = 0,
  note,
  linked,
}: {
  what: string
  keyText: string
  onDelete: (withObject: boolean) => Promise<void>
  onClose: () => void
  suspended: boolean
  onSuspend: () => Promise<void>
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
  const stillOpen = useStillOpen()
  const ok = typed.trim() === keyText
  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    setErr('')
    try {
      await f()
      onClose()
    } catch (e) {
      setErr((e as Error).message)
      if (!stillOpen()) showToast({ kind: 'error', text: failed.delete(`${what[0].toUpperCase()}${what.slice(1)}`, (e as Error).message) })
    } finally {
      setBusy(false)
    }
  }
  if (usedBy > 0) {
    return (
      <Modal
        title={`${what[0].toUpperCase()}${what.slice(1)} is in use`}
        onClose={onClose}
        size="confirm"
        footer={
          <>
            <span className="spacer" />
            <button type="button" className="btn ghost" onClick={onClose}>
              {suspended ? 'Close' : 'Cancel'}
            </button>
            {!suspended && (
              <button type="button" className="btn primary" disabled={busy} onClick={() => run(onSuspend)}>
                Suspend instead
              </button>
            )}
          </>
        }
      >
        <div className="mini-form">
          <p>
            Used by {usedBy} {usedBy === 1 ? 'character' : 'characters'}: change them first. Nothing has been deleted.
          </p>
          {!suspended && <p className="tiny muted">To stop reviewing it but keep everything, suspend it instead.</p>}
          {err && <p className="error">{err}</p>}
        </div>
      </Modal>
    )
  }
  const suspendInstead = (
    <button type="button" className="btn" disabled={busy} onClick={() => run(onSuspend)}>
      Suspend instead
    </button>
  )
  return (
    <Modal
      title={`Delete ${what} for good?`}
      onClose={onClose}
      size="confirm"
      onSubmit={(e) => {
        e.preventDefault()
        if (ok) run(() => onDelete(false))
      }}
      footer={
        <>
          {/* with a linked object the footer holds its two answers, so Suspend moves up beside its explanation */}
          {!suspended && !linked && suspendInstead}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          {linked ? (
            <>
              <button type="button" className="btn danger" disabled={!ok || busy || linked.used_by_others > 0} onClick={() => run(() => onDelete(true))}>
                Delete both
              </button>
              <button className="btn danger" data-primary disabled={!ok || busy}>
                Keep {L.lc('object')}
              </button>
            </>
          ) : (
            <button className="btn danger" data-primary disabled={!ok || busy}>
              Delete for good
            </button>
          )}
        </>
      }
    >
      <div className="mini-form">
        <p>This removes it together with its cards and their whole review history. It cannot be undone in the app.</p>
        {note && <p>{note}</p>}
        {linked && (
          <p>
            <b>
              Also delete the {L.lc('object')} “{linked.meaning ?? linked.glyph}”?
            </b>{' '}
            {linked.used_by_others > 0
              ? `It stays: ${linked.used_by_others === 1 ? 'another character uses' : `${linked.used_by_others} other characters use`} it.`
              : 'If you keep it, it is unlinked and keeps its glyph and its card.'}
          </p>
        )}
        {!suspended && <p className="tiny muted">To stop reviewing it but keep everything, suspend it instead.</p>}
        {!suspended && linked && <div className="button-row">{suspendInstead}</div>}
        <label>
          {'Type '}
          <b className="phrase" lang="zh-CN">
            {keyText}
          </b>
          {' to delete'}
          <input autoFocus autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        {err && <p className="error">{err}</p>}
      </div>
    </Modal>
  )
}
