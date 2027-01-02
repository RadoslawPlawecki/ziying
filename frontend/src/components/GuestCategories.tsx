/* Settings, Guest categories: the user's own, none to begin with. A row each: its name (saved on Enter or when the field is
   left, Esc puts the old one back), how many guests it has, and ✕. Deleting one with guests asks first; the guests stay. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type GuestCategory } from '../api'
import { plural } from '../format'
import { useLabels, useSettings } from '../settings'
import { categoryBack, categoryDeleted, failed, renamed } from '../toastText'
import { toDialog } from './DialogFrame'
import Icon from './Icon'
import { CATEGORY_MAX, Modal, NewCategory } from './Pickers'
import { Presence } from './Presence'
import TipButton from './TipButton'
import { showToast, showUndoToast, toastOf } from './Toast'
import { useSayFailed } from './useSayFailed'

const MOST = 12
interface Answer {
  guest_categories: GuestCategory[]
}
interface Deleted extends Answer {
  deleted: { id: number; name: string; position: number; guest_ids: number[] }
}
const say = (e: unknown) => showToast({ kind: 'error', text: failed.other((e as Error).message) })

/** `onUnsaved`: a name typed here is neither saved nor on its way: leaving the page would lose it. */
export default function GuestCategories({ onUnsaved }: { onUnsaved?: (on: boolean) => void }) {
  const L = useLabels()
  const { categories, setCategories, reload } = useSettings()
  const [adding, setAdding] = useState(false)
  const [asking, setAsking] = useState<GuestCategory | null>(null)
  const add = useRef<HTMLButtonElement>(null)
  const [typedIn, setTypedIn] = useState<number[]>([])
  const unsavedIn = useCallback((id: number, on: boolean) => setTypedIn((ids) => [...ids.filter((x) => x !== id), ...(on ? [id] : [])]), [])
  useEffect(() => onUnsaved?.(typedIn.length > 0), [onUnsaved, typedIn])
  useEffect(() => {
    reload().catch(() => {})
  }, [reload]) // the counts, since guests were saved
  const full = categories.length >= MOST
  const count = (n: number) => (n ? plural(n, L.lc('guest'), L.lc('guests')) : `No ${L.lc('guests')} yet`)

  const remove = async (c: GuestCategory) => {
    setAsking(null)
    try {
      const { deleted: gone, guest_categories } = await api.del<Deleted>(`/api/guest-categories/${c.id}`)
      setCategories(guest_categories)
      add.current?.focus() // the row with the focus is gone
      const id = toastOf('category', c.id)
      showUndoToast(id, categoryDeleted(gone.name, gone.guest_ids.length, L), async () => {
        try {
          setCategories(
            (await api.post<Answer>('/api/guest-categories/restore', { name: gone.name, position: gone.position, guest_ids: gone.guest_ids })).guest_categories,
          )
          showToast({ id, text: categoryBack(gone.name) })
        } catch (e) {
          say(e)
        }
      })
    } catch (e) {
      say(e)
    }
  }

  return (
    <>
      <p className="tiny muted measure">
        Group your {L.lc('guests')} in your own way, for example by where you know them from. {L.t('guests')} can also stay without a category.
      </p>
      {categories.length > 0 && (
        <ul className="category-list">
          {categories.map((c) => (
            <Row key={c.id} c={c} count={count(c.guests)} onUnsaved={unsavedIn} onDelete={() => (c.guests ? setAsking(c) : void remove(c))} />
          ))}
        </ul>
      )}
      <div className="category-add">
        <button
          ref={add}
          type="button"
          className="btn"
          data-setting="guest-categories"
          aria-disabled={full || undefined}
          aria-describedby={full ? 'categories-full' : undefined}
          onClick={() => {
            if (!full) setAdding(true)
          }}
        >
          Add a category
        </button>
        {full && (
          <span id="categories-full" className="tiny muted">
            You can have at most {MOST} categories
          </span>
        )}
      </div>
      <Presence>{adding && <NewCategory onClose={() => setAdding(false)} onMade={() => setAdding(false)} />}</Presence>
      <Presence>
        {asking && (
          <Modal
            title={`Delete ${asking.name}?`}
            size="confirm"
            onClose={() => setAsking(null)}
            footer={
              <>
                <span className="spacer" />
                <button type="button" className="btn ghost" onClick={() => setAsking(null)}>
                  Cancel
                </button>
                <button type="button" className="btn danger" data-primary autoFocus onClick={() => void remove(asking)}>
                  Delete
                </button>
              </>
            }
          >
            <p>
              {plural(asking.guests, L.lc('guest'), L.lc('guests'))} will have no category then. The {L.lc(asking.guests === 1 ? 'guest' : 'guests')} and
              everything about them stay.
            </p>
          </Modal>
        )}
      </Presence>
    </>
  )
}

function Row({ c, count, onUnsaved, onDelete }: { c: GuestCategory; count: string; onUnsaved: (id: number, on: boolean) => void; onDelete: () => void }) {
  const { setCategories } = useSettings()
  const [name, setName] = useState(c.name)
  const [err, setErr] = useState('')
  const sayFailed = useSayFailed(setErr)
  const busy = useRef(false)
  const [sending, setSending] = useState(false)
  const unsaved = name.trim() !== c.name && !sending
  useEffect(() => {
    onUnsaved(c.id, unsaved)
    return () => onUnsaved(c.id, false)
  }, [c.id, unsaved, onUnsaved])
  useEffect(() => {
    setName(c.name)
    setErr('')
  }, [c.name])
  const save = async () => {
    if (busy.current) return
    if (name.trim() === c.name) {
      setName(c.name)
      setErr('')
      return
    }
    busy.current = true
    setSending(true)
    try {
      const r = await api.put<Answer>(`/api/guest-categories/${c.id}`, { name })
      const now = r.guest_categories.find((x) => x.id === c.id)?.name ?? name.trim()
      setCategories(r.guest_categories)
      setName(now)
      showToast({ id: toastOf('category', c.id), text: renamed(c.name, now) })
    } catch (e) {
      sayFailed(e, (why) => failed.rename(c.name, why))
    } finally {
      busy.current = false
      setSending(false)
    }
  }
  const id = `category-${c.id}`
  return (
    <li className="category-row">
      <input
        aria-label={`Name of the category ${c.name}`}
        autoComplete="off"
        maxLength={CATEGORY_MAX}
        value={name}
        aria-invalid={!!err || undefined}
        aria-describedby={err ? `${id}-error` : `${id}-count`}
        onChange={(e) => {
          setName(e.target.value)
          setErr('')
        }}
        onBlur={(e) => {
          if (!toDialog(e)) void save()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void save()
          } else if (e.key === 'Escape' && name !== c.name) {
            e.preventDefault()
            setName(c.name)
            setErr('')
          }
        }}
      />
      <span id={`${id}-count`} className="muted category-count">
        {count}
      </span>
      <TipButton type="button" className="btn ghost icon-btn" aria-label={`Delete ${c.name}`} tip="Delete" onClick={onDelete}>
        <Icon name="close" size={16} />
      </TipButton>
      {err && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {err}
        </p>
      )}
    </li>
  )
}
