/* Searchable pickers backed by /api/lookup. They only ever pick existing items; creating one
   always goes through a small form the user confirms. Keyboard: ↑/↓ move, Enter picks, Esc closes. */
import Field from './Field'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { glyphParts, hasGlyph, isGlyph } from '../hanzi'
import { api, ApiError, type GuestCategory, type Match } from '../api'
import { useLabels, useSettings } from '../settings'
import Icon from './Icon'
import { DialogFrame } from './DialogFrame'
import { FLOATING, useAnchored } from './anchor'
import { Presence } from './Presence'
import Select, { type SelectOption } from './Select'
import DiscardFoot from './DiscardFoot'
import ExistingCard from './ExistingCard'
import { useExisting } from './existing'
import { useTried } from './useTried'
import { useDialogGuard } from './useDialogGuard'
import { useFocusBefore } from './useFocusBefore'
import { NOT_FILLED_IN, useWaitingSave } from './useWaitingSave'
import { useSayFailed } from './useSayFailed'
import { showToast } from './Toast'
import { useStillOpen } from '../entry'
import { failed, itemTitle } from '../toastText'
import TipButton, { whenCut } from './TipButton'
import { CLOSE_TITLE } from '../shortcuts'

export type LookupType = 'guest' | 'place' | 'object'

function useLookup(type: LookupType, q: string, open: boolean) {
  const [matches, setMatches] = useState<Match[]>([])
  useEffect(() => {
    if (!open) return
    let live = true
    const t = window.setTimeout(() => {
      api
        .get<Match[]>(`/api/lookup?type=${type}&q=${encodeURIComponent(q)}`)
        .then((m) => live && setMatches(m))
        .catch(() => {})
    }, 100)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [type, q, open])
  return matches
}

/** True when the best matches are equally good (several objects called "Water"): the user must choose. */
const ambiguous = (m: Match[]) => m.length > 1 && m[0].rank <= 1 && m[1].rank === m[0].rank

/** Chinese characters in a title in the CJK fonts, at the title's size, on its baseline ("Delete 好 for good?"). */
export function withGlyphs(text: string): ReactNode {
  const parts = glyphParts(text)
  return parts.length === 1
    ? text
    : parts.map((p, i) =>
        i % 2 ? (
          <span key={i} className="title-glyph" lang="zh-CN">
            {p}
          </span>
        ) : (
          p
        ),
      )
}

/** Every dialog of the app. Show it inside <Presence> ({open && <Modal …/>}) so it closes with its animation.
 *  - a header (the title, a close button), a body that scrolls on its own (at most 85svh in all), a footer
 *    (`footer`: secondary and destructive actions first, then a spacer, then Cancel and the primary action);
 *  - `size`: 'confirm' 480 px, 'edit' 720 px (default);
 *  - `onSubmit`: the body and footer are one form (Enter in a field, the primary button); a form behind the dialog never hears of it;
 *  - Esc closes, Ctrl/Cmd+Enter presses the footer's primary button (the last .primary or [data-primary]); Tab stays inside; on close the focus goes
 *    back to the control that opened it. */
export function Modal({
  title,
  heading,
  head,
  describedBy,
  onClose,
  children,
  size = 'edit',
  className,
  footer,
  onSubmit,
  noValidate = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
  /** shown instead of the title (which stays the dialog's accessible name) */
  heading?: ReactNode
  /** all of the header left of the close button, with an h2 of its own */
  head?: ReactNode
  /** the id of what is read out with the title */
  describedBy?: string
  size?: 'confirm' | 'edit'
  footer?: ReactNode
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void
  /** the dialog says what is wrong under its fields itself, instead of the browser's bubbles */
  noValidate?: boolean
}) {
  const inner = (
    <>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-foot dialog-actions">{footer}</div>}
    </>
  )
  return (
    <DialogFrame label={title} describedBy={describedBy} onClose={onClose} className={`modal modal-${size}${className ? ` ${className}` : ''}`}>
      <div className="modal-head">
        {head ?? <h2>{heading ?? withGlyphs(title)}</h2>}
        <TipButton className="btn ghost icon-btn modal-close" onClick={onClose} aria-label="Close" tip={CLOSE_TITLE} aria-keyshortcuts="Escape">
          <Icon name="close" size={16} />
        </TipButton>
      </div>
      {onSubmit ? (
        <form
          className="modal-form"
          onSubmit={(e) => {
            e.stopPropagation()
            onSubmit(e)
          }}
          noValidate={noValidate}
        >
          {inner}
        </form>
      ) : (
        inner
      )}
    </DialogFrame>
  )
}

function ListBox({
  id,
  anchor,
  onClose,
  matches,
  active,
  setActive,
  onPick,
  createLabel,
  onCreate,
  hint,
}: {
  id: string
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
  matches: Match[]
  active: number
  setActive: (i: number) => void
  onPick: (m: Match) => void
  createLabel: string | null
  onCreate: () => void
  hint?: string
}) {
  const items = matches.length + (createLabel ? 1 : 0)
  const list = useRef<HTMLUListElement>(null)
  useAnchored(list, { anchor, onClose, width: 'same' })
  if (items === 0 && !hint) return null
  return createPortal(
    <ul ref={list} className="combo-list" id={id} role="listbox" {...{ [FLOATING]: '' }} onMouseDown={(e) => e.preventDefault()}>
      {hint && <li className="hint">{hint}</li>}
      {matches.map((m, i) => (
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- the focus stays outside: aria-activedescendant names it, Enter chooses it
        <li
          key={m.id}
          role="option"
          aria-selected={i === active}
          className={i === active ? 'active' : ''}
          onMouseEnter={() => setActive(i)}
          onClick={() => onPick(m)}
        >
          <MatchLabel m={m} />
        </li>
      ))}
      {createLabel && (
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- the focus stays outside: aria-activedescendant names it, Enter chooses it
        <li
          role="option"
          aria-selected={active === matches.length}
          className={`create ${active === matches.length ? 'active' : ''}`}
          onMouseEnter={() => setActive(matches.length)}
          onClick={onCreate}
        >
          {createLabel}
        </li>
      )}
    </ul>,
    document.body,
  )
}

export function MatchLabel({ m }: { m: Match }) {
  return (
    <span>
      <span className={hasGlyph(m.key) ? 'match-key glyph' : 'match-key'} lang={hasGlyph(m.key) ? 'zh-CN' : undefined}>
        {m.key}
      </span>
      {m.name && <span className="match-name">{m.name}</span>}
      {m.category && <span className="muted"> ({m.category})</span>}
      {m.complete === false && <span className="muted"> (needs attention)</span>}
    </span>
  )
}

/** Keyboard handling shared by the single picker and the object tokens. */
function keyNav(
  e: React.KeyboardEvent,
  count: number,
  active: number,
  setActive: (i: number) => void,
  open: boolean,
  setOpen: (b: boolean) => void,
  choose: (i: number) => void,
) {
  if (e.ctrlKey || e.metaKey) return // Ctrl/Cmd+Enter saves the form, it does not pick
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    setOpen(true)
    setActive(Math.min(count - 1, active + 1))
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    setActive(Math.max(0, active - 1))
  } else if (e.key === 'Escape' && open) {
    e.preventDefault()
    e.stopPropagation()
    setOpen(false)
  } else if (e.key === 'Enter' && open) {
    e.preventDefault()
    e.stopPropagation()
    if (active >= 0 && active < count) choose(active)
  }
}

/** Pick one existing guest or place. `value` is the current link (or null). */
export function EntityPicker({
  type,
  value,
  onChange,
  invalid,
  level,
}: {
  type: 'guest' | 'place'
  value: Match | null
  onChange: (m: Match | null) => void
  invalid?: boolean
  level?: string
}) {
  const L = useLabels()
  const label = L.t(type)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [creating, setCreating] = useState<string | null>(null)
  const matches = useLookup(type, text, open)
  const listId = useId()
  const combo = useRef<HTMLDivElement>(null)
  const exact = matches.some((m) => m.rank === 0)
  const createLabel = text.trim() && !exact ? `Create ${L.lc(type)} “${text.trim()}”…` : null
  const count = matches.length + (createLabel ? 1 : 0)
  useEffect(() => setActive(ambiguous(matches) ? -1 : 0), [matches])

  const choose = (i: number) => {
    if (i < matches.length) {
      onChange(matches[i])
      setText('')
      setOpen(false)
    } else setCreating(text.trim())
  }
  const created = (m: Match) => {
    onChange(m)
    setCreating(null)
    setText('')
    setOpen(false)
    setBack((n) => n + 1)
  }
  // the focus goes back to the picker, which shows what was created or chosen there
  const [back, setBack] = useState(0)
  useEffect(() => {
    if (back) combo.current?.querySelector<HTMLElement>('.picked, input')?.focus()
  }, [back])

  return (
    <div className="combo" ref={combo}>
      {value && !open ? (
        <div className="combo-picked">
          {/* one line at a fixed height: a long name is cut with an ellipsis, the whole label then in the tooltip */}
          <TipButton
            className="btn small ghost picked"
            aria-label={`${label}: ${value.label}. Change`}
            tip={whenCut(value.label)}
            onClick={() => setOpen(true)}
          >
            <span className="picked-text">
              <MatchLabel m={value} />
            </span>
          </TipButton>
          <TipButton className="btn ghost icon-btn combo-clear" aria-label={`Remove ${L.lc(type)}`} tip="Clear" onClick={() => onChange(null)}>
            <Icon name="close" size={14} />
          </TipButton>
        </div>
      ) : (
        <input
          aria-label={label}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={invalid || undefined}
          value={text}
          autoFocus={!!value}
          placeholder={type === 'guest' ? 'Type an initial or a name…' : 'Type a final or a name…'}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            setText(e.target.value)
            setOpen(true)
          }}
          onKeyDown={(e) => keyNav(e, count, active, setActive, open, setOpen, choose)}
        />
      )}
      {open && (
        <ListBox
          id={listId}
          anchor={combo}
          onClose={() => setOpen(false)}
          matches={matches}
          active={active}
          setActive={setActive}
          onPick={(m) => choose(matches.indexOf(m))}
          createLabel={createLabel}
          onCreate={() => setCreating(text.trim())}
          hint={ambiguous(matches) ? 'Several match: pick one' : undefined}
        />
      )}
      <Presence>
        {creating !== null && <CreateFromPicker type={type} text={creating} level={level} onClose={() => setCreating(null)} onCreated={created} />}
      </Presence>
    </div>
  )
}

/** Ordered objects of a character as chips: glyph + meaning. Type a glyph or a meaning, Enter picks. */
export function ObjectTokens({ value, onChange, invalid, level }: { value: Match[]; onChange: (v: Match[]) => void; invalid?: boolean; level?: string }) {
  const L = useLabels()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [creating, setCreating] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const combo = useRef<HTMLDivElement>(null)
  const raw = useLookup('object', text, open && text.trim() !== '')
  const matches = text.trim() ? raw.filter((m) => !value.some((v) => v.id === m.id)) : []
  const exact = matches.some((m) => m.rank === 0)
  const createLabel = text.trim() && !exact ? `Create ${L.lc('object')} “${text.trim()}”…` : null
  const count = matches.length + (createLabel ? 1 : 0)
  useEffect(() => setActive(ambiguous(matches) ? -1 : 0), [raw]) // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (i: number) => {
    if (i < matches.length) {
      onChange([...value, matches[i]])
      setText('')
    } else setCreating(text.trim())
  }
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= value.length) return
    const next = [...value]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }

  return (
    <div className="combo" ref={combo}>
      <div className={`tokens${invalid ? ' invalid' : ''}`} role="presentation" onClick={() => input.current?.focus()}>
        {value.map((p, i) => (
          <span key={p.id} className="token">
            <span className="glyph token-key" lang="zh-CN">
              {p.key}
            </span>
            {p.name ?? <span className="muted">no meaning yet</span>}
            <button type="button" aria-label={`Move ${p.key} earlier`} disabled={i === 0} onClick={() => move(i, -1)}>
              <Icon name="chevron-left" size={14} />
            </button>
            <button type="button" aria-label={`Move ${p.key} later`} disabled={i === value.length - 1} onClick={() => move(i, 1)}>
              <Icon name="chevron-right" size={14} />
            </button>
            <button type="button" aria-label={`Remove ${p.key}`} onClick={() => onChange(value.filter((x) => x.id !== p.id))}>
              <Icon name="close" size={14} />
            </button>
          </span>
        ))}
        <input
          ref={input}
          aria-label={L.t('objects')}
          role="combobox"
          aria-expanded={open && count > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={invalid || undefined}
          value={text}
          placeholder={value.length ? '' : 'Type a glyph or a meaning, then Enter…'}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            setText(e.target.value)
            setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && text === '' && value.length) {
              e.preventDefault()
              onChange(value.slice(0, -1))
              return
            }
            // the list shows only under a typed text: without one, Esc is the page's
            keyNav(e, count, active, setActive, open && text.trim() !== '', setOpen, choose)
          }}
        />
      </div>
      {open && text.trim() && (
        <ListBox
          id={listId}
          anchor={combo}
          onClose={() => setOpen(false)}
          matches={matches}
          active={active}
          setActive={setActive}
          onPick={(m) => choose(matches.indexOf(m))}
          createLabel={createLabel}
          onCreate={() => setCreating(text.trim())}
          hint={ambiguous(matches) ? `Several ${L.lc('objects')} have this meaning: pick one` : undefined}
        />
      )}
      <Presence>
        {creating !== null && (
          <CreateFromPicker
            type="object"
            text={creating}
            level={level}
            chosen={value}
            onClose={() => setCreating(null)}
            onCreated={(m) => {
              onChange([...value, m])
              setCreating(null)
              setText('')
              input.current?.focus()
            }}
          />
        )}
      </Presence>
    </div>
  )
}

// ------------------------------------------------------------------ create forms
const ENDPOINT: Record<LookupType, 'guests' | 'places' | 'objects'> = { guest: 'guests', place: 'places', object: 'objects' }

function toMatch(type: LookupType, row: Record<string, any>): Match {
  const key = row[type === 'guest' ? 'initial' : type === 'place' ? 'final' : 'glyph']
  const name = type === 'object' ? row.meaning : row.name
  return {
    id: row.id,
    key,
    name: name ?? null,
    level: row.level ?? null,
    rank: 0,
    complete: true,
    label: [key, name, row.category ? `(${row.category})` : null].filter(Boolean).join(' '),
    category: row.category ?? null,
    category_id: row.category_id ?? null,
  }
}

const looksLikeKey = (s: string) => /^[a-zü]{1,3}-$|^-[a-zü]{1,5}$/i.test(s)

/** A new guest category: its name, in a small dialog over the form or in Settings. */
export function NewCategory({ onClose, onMade }: { onClose: () => void; onMade: (id: number, name: string) => void }) {
  const L = useLabels()
  const { setCategories } = useSettings()
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const [form, setForm] = useState('') // not about the name
  const sayFailed = useSayFailed(setForm)
  const stillOpen = useStillOpen()
  const box = useRef<HTMLDivElement>(null)
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<{ then: () => void } | null>(null)
  const before = useFocusBefore('.category-form', true)
  const dirty = !!name.trim()
  const question = (then: () => void) => {
    before.keep()
    setAsking({ then })
  }
  const unguard = useDialogGuard(dirty && !busy, (then) =>
    question(() => {
      onClose()
      then()
    }),
  )
  const discard = () => {
    unguard()
    asking?.then()
  }
  const close = () => {
    if (saving.current) return
    if (asking) {
      flushSync(() => setAsking(null))
      before.giveBack()
    } // Esc again: back to the name
    else if (dirty) question(onClose)
    else onClose()
  }
  const create = async () => {
    if (saving.current || asking) return
    saving.current = true
    setBusy(true)
    try {
      const r = await api.post<{ id: number; guest_categories: GuestCategory[] }>('/api/guest-categories', { name })
      setCategories(r.guest_categories)
      unguard()
      onMade(r.id, r.guest_categories.find((c) => c.id === r.id)?.name ?? name.trim())
    } catch (e) {
      const mine = e instanceof ApiError && e.field === 'name' && stillOpen()
      if (mine) setErr((e as Error).message)
      else sayFailed(e, (why) => failed.save(name.trim(), why))
      if (mine) box.current?.querySelector('input')?.focus()
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  return (
    <Modal
      title="New category"
      onClose={close}
      size="confirm"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void create()
      }}
      footer={
        asking ? (
          <DiscardFoot question="Discard this new category?" onKeep={close} onDiscard={discard} />
        ) : (
          <>
            <span className="spacer" />
            <button type="button" className="btn ghost" onClick={close}>
              Cancel
            </button>
            <button className="btn primary">Add category</button>
          </>
        )
      }
    >
      <div className="mini-form category-form" ref={box}>
        <Field label="Name" error={err} hint={`Your ${L.lc('guests')} can share it, for example where you know them from.`}>
          <input
            autoFocus
            autoComplete="off"
            maxLength={CATEGORY_MAX}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setErr('')
              setForm('')
            }}
            aria-invalid={!!err || undefined}
          />
        </Field>
        {form && (
          <p className="error" role="alert">
            {form}
          </p>
        )}
      </div>
    </Modal>
  )
}
export const CATEGORY_MAX = 30
const ADD = '+'

/** A guest's category by its id, '' for none; the last choice makes a new one without leaving the form. */
export function CategorySelect({
  value,
  onChange,
  ...control
}: {
  value: string
  onChange: (id: string) => void
  id?: string
  invalid?: boolean
  'aria-describedby'?: string
}) {
  const { categories } = useSettings()
  const [making, setMaking] = useState(false)
  return (
    <>
      <Select
        {...control}
        value={value}
        placeholder={NO_CATEGORY}
        onChange={(v) => {
          if (v === ADD) setMaking(true)
          else onChange(v)
        }}
        options={[
          ...(categories.length ? [['', NO_CATEGORY] as SelectOption] : []),
          ...categories.map((c): SelectOption => [String(c.id), c.name]),
          [ADD, 'Add a category…'],
        ]}
      />
      <Presence>
        {making && (
          <NewCategory
            onClose={() => setMaking(false)}
            onMade={(id) => {
              onChange(String(id))
              setMaking(false)
            }}
          />
        )}
      </Presence>
    </>
  )
}
CategorySelect.isControl = true
export const NO_CATEGORY = 'No category'

const levelValue = (v: string) => (v ? Number(v) : null)

/** The two required texts of each: its key and its name, and what to do while one is missing. */
const PARTS: Record<LookupType, { key: string; name: string; labels: [string, string]; placeholder?: string; say: [string, string] }> = {
  guest: { key: 'initial', name: 'name', labels: ['Initial', 'Name'], placeholder: 'f-', say: ['Add an initial, such as f-', 'Add a name'] },
  place: { key: 'final', name: 'name', labels: ['Final', 'Name'], placeholder: '-ei', say: ['Add a final, such as -ei', 'Add a name'] },
  object: { key: 'glyph', name: 'meaning', labels: ['Glyph', 'Meaning'], say: ['Add a glyph', 'Add a meaning'] },
}

/** A new guest, place or object from a picker, opened with what was typed there (which stays in the picker until it is created).
 *  Create always works: what is missing is said under its field (useTried.ts); closing asks first when something was typed here.
 *  Level: the character's when created from its editor; left empty, the item takes the lowest level of the characters that use it. */
export function CreateFromPicker({
  type,
  text,
  level = '',
  chosen = [],
  onClose,
  onCreated,
}: {
  type: LookupType
  text: string
  level?: string
  /** the objects in the list already */ chosen?: Match[]
  onClose: () => void
  onCreated: (m: Match) => void
}) {
  const L = useLabels()
  const part = PARTS[type]
  const isKey = type === 'object' ? isGlyph(text) && [...text].length <= 2 : looksLikeKey(text)
  const start = { key: isKey ? text : '', name: isKey ? '' : text, category: '', level }
  const [v, setV] = useState(start)
  const [refused, setRefused] = useState<{ key?: string; form?: string }>({}) // by the server: a key that exists, or anything else
  const [asking, setAsking] = useState<{ then: () => void } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const saving = useRef(false)
  const { wrong, check } = useTried(root, {
    key: v.key.trim() ? undefined : part.say[0],
    name: v.name.trim() ? undefined : part.say[1],
  })
  const patch = (p: Partial<typeof v>) => {
    setV((x) => ({ ...x, ...p }))
    setRefused({})
  }
  // one that has this key already: this dialog uses it, as if it had been chosen in the picker (or says it is there already)
  const entity = ENDPOINT[type],
    cardId = `${useId()}-taken`
  const existing = useExisting(entity, v.key.trim())
  const taken = existing.item,
    inList = !!taken && chosen.some((m) => m.id === taken.id)
  const chooseIt = () => {
    if (!taken || inList) {
      onClose()
      return
    }
    unguard()
    onCreated(toMatch(type, { ...taken, [part.key]: taken.key, [part.name]: taken.name }))
  }
  const { waiting, wait } = useWaitingSave<'create'>({
    ready: existing.known,
    lost: () => false, // nothing is filled in here
    hold: !!asking,
    save: () => void create(),
    giveUp: () => setRefused({ form: NOT_FILLED_IN }),
  })
  const stillOpen = useStillOpen()
  const [busy, setBusy] = useState(false)
  const dirty = waiting || v.key.trim() !== start.key || v.name.trim() !== start.name || v.category !== '' || v.level !== start.level
  const before = useFocusBefore('.mini-form', true)
  const question = (then: () => void) => {
    before.keep()
    setAsking({ then })
  }
  const unguard = useDialogGuard(dirty && !busy, (then) =>
    question(() => {
      onClose()
      then()
    }),
  )
  const discard = () => {
    unguard()
    asking?.then()
  }
  const close = () => {
    if (saving.current) return
    if (asking) {
      flushSync(() => setAsking(null))
      before.giveBack()
    } // Esc again: back to the form
    else if (dirty) question(onClose)
    else onClose()
  }
  const create = async () => {
    if (saving.current || asking) return
    if (taken) {
      chooseIt()
      return
    }
    if (!existing.known) {
      wait('create')
      return
    }
    if (!check()) return
    saving.current = true
    setBusy(true)
    setRefused({})
    try {
      const row = await api.post<Record<string, any>>(`/api/content/${ENDPOINT[type]}`, {
        [part.key]: v.key,
        [part.name]: v.name,
        ...(type === 'guest' && { category_id: Number(v.category) || null }),
        level: levelValue(v.level),
      })
      unguard()
      onCreated(toMatch(type, row))
    } catch (e) {
      const text = (e as Error).message
      if (!stillOpen()) showToast({ kind: 'error', text: failed.save(itemTitle(v.key.trim(), v.name.trim()), text) })
      else if (e instanceof ApiError && e.field === part.key && (await existing.check())) root.current?.querySelector('input')?.focus()
      else if (e instanceof ApiError && e.field === part.key) {
        setRefused({ key: text })
        root.current?.querySelector('input')?.focus()
      } else setRefused({ form: text })
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  const keyError = refused.key ?? wrong('key'),
    noun = L.lc(type)
  return (
    <Modal
      title={`Create ${noun}`}
      onClose={close}
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void create()
      }}
      footer={
        asking ? (
          <DiscardFoot question={`Discard this new ${noun}?`} onKeep={close} onDiscard={discard} />
        ) : (
          <>
            <span className="spacer" />
            <button type="button" className="btn ghost" onClick={close}>
              Cancel
            </button>
            <button className="btn primary" type={taken ? 'button' : 'submit'} disabled={!!taken}>
              Create {noun}
            </button>
          </>
        )
      }
    >
      <div className="mini-form" ref={root}>
        <Field label={part.labels[0]} error={keyError} errorId={taken ? cardId : undefined}>
          <input
            autoFocus
            className={type === 'object' ? 'glyph hanzi-input' : undefined}
            lang={type === 'object' ? 'zh-CN' : undefined}
            placeholder={part.placeholder}
            value={v.key}
            onChange={(e) => patch({ key: e.target.value })}
            aria-invalid={!!taken || !!keyError || undefined}
          />
        </Field>
        {taken && (
          <ExistingCard
            id={cardId}
            entity={entity}
            item={taken}
            submit
            onAction={chooseIt}
            say={inList ? `This ${noun} is already in the list` : undefined}
            action={inList ? 'Close' : `Use ${taken.name ?? taken.key}`}
          />
        )}
        <Field label={part.labels[1]} error={wrong('name')} off={!!taken}>
          <input value={v.name} onChange={(e) => patch({ name: e.target.value })} aria-invalid={!!wrong('name') || undefined} />
        </Field>
        {type === 'guest' && (
          <Field label="Category" optional off={!!taken}>
            <CategorySelect value={v.category} onChange={(category) => patch({ category })} />
          </Field>
        )}
        <Field label="Level" optional hint="Its own card is reviewed with this level." off={!!taken}>
          <input inputMode="numeric" className="level-input" value={v.level} onChange={(e) => patch({ level: e.target.value.replace(/\D/g, '') })} />
        </Field>
        {type === 'place' && !taken && (
          <p className="tiny muted">
            It gets five {L.lc('spots')}, one per tone; name them on the {L.lc('place')}’s page.
          </p>
        )}
        {type === 'object' && !taken && <p className="tiny muted">Each {L.lc('object')} is identified by its glyph; a meaning alone is not enough.</p>}
        {refused.form && (
          <p className="error" role="alert">
            {refused.form}
          </p>
        )}
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ helpers for editors
export function guestMatch(
  g: { id: number; initial: string; name: string | null; category?: string | null; category_id?: number | null } | null,
): Match | null {
  if (!g) return null
  return {
    id: g.id,
    key: g.initial,
    name: g.name,
    level: null,
    rank: 0,
    category: g.category ?? null,
    category_id: g.category_id ?? null,
    label: [g.initial, g.name, g.category ? `(${g.category})` : null].filter(Boolean).join(' '),
  }
}
export function placeMatch(p: { id: number; final: string; name: string | null } | null): Match | null {
  return p ? { id: p.id, key: p.final, name: p.name, level: null, rank: 0, label: [p.final, p.name].filter(Boolean).join(' ') } : null
}
export function objectMatches(objs: { id: number; glyph: string; meaning: string | null }[]): Match[] {
  return objs.map((o) => ({ id: o.id, key: o.glyph, name: o.meaning, level: null, rank: 0, label: [o.glyph, o.meaning].filter(Boolean).join(' ') }))
}
