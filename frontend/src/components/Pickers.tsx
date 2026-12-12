/* Searchable pickers backed by /api/lookup. They only ever pick existing items; creating one
   always goes through a small form the user confirms. Keyboard: ↑/↓ move, Enter picks, Esc closes. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { api, CATEGORIES, isHanzi, type Category, type Match } from '../api'
import { useLabels, useSettings } from '../settings'
import Icon from './Icon'

export type LookupType = 'guest' | 'place' | 'object'

function useLookup(type: LookupType, q: string, open: boolean) {
  const [matches, setMatches] = useState<Match[]>([])
  useEffect(() => {
    if (!open) return
    let live = true
    const t = window.setTimeout(() => {
      api.get<Match[]>(`/api/lookup?type=${type}&q=${encodeURIComponent(q)}`).then((m) => live && setMatches(m)).catch(() => {})
    }, 100)
    return () => { live = false; window.clearTimeout(t) }
  }, [type, q, open])
  return matches
}

/** True when the best matches are equally good (several objects called "Water"): the user must choose. */
const ambiguous = (m: Match[]) => m.length > 1 && m[0].rank <= 1 && m[1].rank === m[0].rank

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={wide ? 'modal' : 'modal small'} role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}

function ListBox({
  id, matches, active, setActive, onPick, createLabel, onCreate, hint,
}: {
  id: string; matches: Match[]; active: number; setActive: (i: number) => void; onPick: (m: Match) => void
  createLabel: string | null; onCreate: () => void; hint?: string
}) {
  const items = matches.length + (createLabel ? 1 : 0)
  if (items === 0 && !hint) return null
  return (
    <ul className="combo-list" id={id} role="listbox" onMouseDown={(e) => e.preventDefault()}>
      {hint && <li className="hint" aria-disabled="true">{hint}</li>}
      {matches.map((m, i) => (
        <li key={m.id} role="option" aria-selected={i === active} className={i === active ? 'active' : ''}
            onMouseEnter={() => setActive(i)} onClick={() => onPick(m)}>
          <MatchLabel m={m} />
        </li>
      ))}
      {createLabel && (
        <li role="option" aria-selected={active === matches.length} className={`create ${active === matches.length ? 'active' : ''}`}
            onMouseEnter={() => setActive(matches.length)} onClick={onCreate}>
          {createLabel}
        </li>
      )}
    </ul>
  )
}

export function MatchLabel({ m }: { m: Match }) {
  return (
    <span>
      <span className={isHanzi(m.key) ? 'match-key glyph' : 'match-key'} lang={isHanzi(m.key) ? 'zh-CN' : undefined}>{m.key}</span>
      {m.name && <span className="match-name">{m.name}</span>}
      {m.category_label && <span className="muted"> ({m.category_label})</span>}
      {m.complete === false && <span className="muted"> · needs attention</span>}
    </span>
  )
}

/** Keyboard handling shared by the single picker and the object tokens. */
function keyNav(
  e: React.KeyboardEvent, count: number, active: number, setActive: (i: number) => void, open: boolean,
  setOpen: (b: boolean) => void, choose: (i: number) => void,
) {
  if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(Math.min(count - 1, active + 1)) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, active - 1)) }
  else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false) }
  else if (e.key === 'Enter' && open) {
    e.preventDefault()
    e.stopPropagation()
    if (active >= 0 && active < count) choose(active)
  }
}

/** Pick one existing guest or place. `value` is the current link (or null). */
export function EntityPicker({
  type, value, onChange, invalid, level,
}: { type: 'guest' | 'place'; value: Match | null; onChange: (m: Match | null) => void; invalid?: boolean; level?: string }) {
  const L = useLabels()
  const label = L.t(type)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [creating, setCreating] = useState<string | null>(null)
  const matches = useLookup(type, text, open)
  const listId = useId()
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
  const created = (m: Match) => { onChange(m); setCreating(null); setText('') }

  return (
    <div className="combo">
      {value && !open ? (
        <div className="combo-picked">
          {/* one line at a fixed height: a long name is cut with an ellipsis, the whole label is in the tooltip */}
          <button type="button" className="btn small ghost picked" aria-label={`${label}: ${value.label}. Change`} title={value.label}
                  onClick={() => setOpen(true)}>
            <span className="picked-text"><MatchLabel m={value} /></span>
          </button>
          <button type="button" className="btn ghost icon-btn" aria-label={`Remove ${L.lc(type)}`} onClick={() => onChange(null)}><Icon name="close" /></button>
        </div>
      ) : (
        <input
          aria-label={label} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          aria-invalid={invalid || undefined}
          value={text} autoFocus={!!value}
          placeholder={type === 'guest' ? 'Type an initial or a name…' : 'Type a final or a name…'}
          onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
          onChange={(e) => { setText(e.target.value); setOpen(true) }}
          onKeyDown={(e) => keyNav(e, count, active, setActive, open, setOpen, choose)}
        />
      )}
      {open && (
        <ListBox id={listId} matches={matches} active={active} setActive={setActive} onPick={(m) => choose(matches.indexOf(m))}
                 createLabel={createLabel} onCreate={() => setCreating(text.trim())}
                 hint={ambiguous(matches) ? 'Several match: pick one' : undefined} />
      )}
      {creating !== null && (
        type === 'guest'
          ? <CreateGuestDialog text={creating} level={level} onClose={() => setCreating(null)} onCreated={created} />
          : <CreatePlaceDialog text={creating} level={level} onClose={() => setCreating(null)} onCreated={created} />
      )}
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
    <div className="combo">
      <div className={`tokens${invalid ? ' invalid' : ''}`} onClick={() => input.current?.focus()}>
        {value.map((p, i) => (
          <span key={p.id} className="token">
                        <span className="glyph token-key" lang="zh-CN">{p.key}</span>{p.name ?? <span className="muted">no meaning yet</span>}
            <button type="button" aria-label={`Move ${p.key} earlier`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="chevron-left" size={14} /></button>
            <button type="button" aria-label={`Move ${p.key} later`} disabled={i === value.length - 1} onClick={() => move(i, 1)}><Icon name="chevron-right" size={14} /></button>
            <button type="button" aria-label={`Remove ${p.key}`} onClick={() => onChange(value.filter((x) => x.id !== p.id))}><Icon name="close" size={14} /></button>
          </span>
        ))}
        <input
          ref={input} aria-label={L.t('objects')} role="combobox" aria-expanded={open && count > 0} aria-controls={listId}
          aria-autocomplete="list" aria-invalid={invalid || undefined}
          value={text} placeholder={value.length ? '' : 'Type a glyph or a meaning, then Enter…'}
          onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
          onChange={(e) => { setText(e.target.value); setOpen(true) }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && text === '' && value.length) { e.preventDefault(); onChange(value.slice(0, -1)); return }
            keyNav(e, count, active, setActive, open, setOpen, choose)
          }}
        />
      </div>
      <p className="tiny muted field-hint">Order = position in the {L.lc('scene')}. Backspace removes the last one.</p>
      {open && text.trim() && (
        <ListBox id={listId} matches={matches} active={active} setActive={setActive} onPick={(m) => choose(matches.indexOf(m))}
                 createLabel={createLabel} onCreate={() => setCreating(text.trim())}
                 hint={ambiguous(matches) ? `Several ${L.lc('objects')} have this meaning: pick one` : undefined} />
      )}
      {creating !== null && (
        <CreateObjectDialog text={creating} level={level} onClose={() => setCreating(null)}
                            onCreated={(m) => { onChange([...value, m]); setCreating(null); setText('') }} />
      )}
    </div>
  )
}

// ------------------------------------------------------------------ create forms
type Created = (m: Match) => void

const ENDPOINT: Record<LookupType, string> = { guest: 'guests', place: 'places', object: 'objects' }

function toMatch(type: LookupType, row: Record<string, any>, categoryLabel?: string | null): Match {
  const key = row[type === 'guest' ? 'initial' : type === 'place' ? 'final' : 'glyph']
  const name = type === 'object' ? row.meaning : row.name
  return {
    id: row.id, key, name: name ?? null, level: row.level ?? null, rank: 0, complete: true,
    label: [key, name, categoryLabel ? `(${categoryLabel})` : null].filter(Boolean).join(' '),
    category: row.category ?? null, category_label: categoryLabel ?? null,
  }
}

function useCreate(type: LookupType, onCreated: Created) {
  const [err, setErr] = useState('')
  const { categoryLabel } = useSettings()
  const create = async (body: Record<string, unknown>) => {
    setErr('')
    try {
      const row = await api.post<Record<string, any>>(`/api/content/${ENDPOINT[type]}`, body)
      onCreated(toMatch(type, row, type === 'guest' ? categoryLabel(row.category) : null))
    } catch (e) { setErr((e as Error).message) }
  }
  return { err, create }
}

const looksLikeKey = (s: string) => /^[a-zü]{1,3}-$|^-[a-zü]{1,5}$/i.test(s)

/** The four guest categories as choice chips (one radio group): the selected one is marked with the theme's
 *  accent-soft background and accent border. Arrow keys move between them, as in any radio group. */
export function CategoryChips({ value, onChange, label = 'Category', invalid }: {
  value: Category | ''; onChange: (c: Category) => void; label?: string; invalid?: boolean
}) {
  const { categoryLabel } = useSettings()
  const name = useId()
  return (
    <div className={`chip-choice${invalid ? ' invalid' : ''}`} role="radiogroup" aria-label={label}>
      {CATEGORIES.map((c) => (
        <label key={c} className={value === c ? 'chip-opt on' : 'chip-opt'}>
          <input type="radio" name={name} value={c} checked={value === c} onChange={() => onChange(c)} />
          <span>{categoryLabel(c)}</span>
        </label>
      ))}
    </div>
  )
}

export function CategorySelect({ value, onChange, id, className, label, invalid }: {
  value: Category | ''; onChange: (c: Category | '') => void; id?: string; className?: string; label?: string; invalid?: boolean
}) {
  const { categoryLabel } = useSettings()
  return (
    <select id={id} className={className} aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Category | '')} required
            aria-invalid={invalid || undefined}>
      <option value="" disabled>Choose…</option>
      {CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
    </select>
  )
}

/** Level of a new guest, place or object: the character's level when created from its editor.
 *  Left empty, the item takes the lowest level of the characters that use it. */
function LevelField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label>Level
      <input inputMode="numeric" className="narrow-input" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />
      <span className="tiny muted">Its own card is reviewed with this level.</span>
    </label>
  )
}
const levelValue = (v: string) => (v ? Number(v) : null)

interface CreateProps { text: string; level?: string; onClose: () => void; onCreated: Created }

export function CreateGuestDialog({ text, level: startLevel, onClose, onCreated }: CreateProps) {
  const L = useLabels()
  const [initial, setInitial] = useState(looksLikeKey(text) ? text : '')
  const [name, setName] = useState(looksLikeKey(text) ? '' : text)
  const [category, setCategory] = useState<Category | ''>('')
  const [level, setLevel] = useState(startLevel ?? '')
  const { err, create } = useCreate('guest', onCreated)
  return (
    <Modal title={`Create ${L.lc('guest')}`} onClose={onClose}>
      <form className="mini-form" onSubmit={(e) => { e.preventDefault(); create({ initial, name, category, level: levelValue(level) }) }}>
        <label>Initial<input autoFocus value={initial} onChange={(e) => setInitial(e.target.value)} placeholder="f-" required /></label>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <div className="stack-label">Category<CategoryChips value={category} onChange={setCategory} /></div>
        <LevelField value={level} onChange={setLevel} />
        {err && <p className="error">{err}</p>}
        <div className="row-end">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!initial.trim() || !name.trim() || !category}>Create {L.lc('guest')}</button>
        </div>
      </form>
    </Modal>
  )
}

export function CreatePlaceDialog({ text, level: startLevel, onClose, onCreated }: CreateProps) {
  const L = useLabels()
  const [final, setFinal] = useState(looksLikeKey(text) ? text : '')
  const [name, setName] = useState(looksLikeKey(text) ? '' : text)
  const [level, setLevel] = useState(startLevel ?? '')
  const { err, create } = useCreate('place', onCreated)
  return (
    <Modal title={`Create ${L.lc('place')}`} onClose={onClose}>
      <form className="mini-form" onSubmit={(e) => { e.preventDefault(); create({ final, name, level: levelValue(level) }) }}>
        <label>Final<input autoFocus value={final} onChange={(e) => setFinal(e.target.value)} placeholder="-ei" required /></label>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <LevelField value={level} onChange={setLevel} />
        <p className="tiny muted">It gets five {L.lc('spots')}, one per tone; name them on the {L.lc('place')}’s page.</p>
        {err && <p className="error">{err}</p>}
        <div className="row-end">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!final.trim() || !name.trim()}>Create {L.lc('place')}</button>
        </div>
      </form>
    </Modal>
  )
}

export function CreateObjectDialog({ text, level: startLevel, onClose, onCreated }: CreateProps) {
  const L = useLabels()
  const typedGlyph = isHanzi(text) && [...text].length <= 2
  const [glyph, setGlyph] = useState(typedGlyph ? text : '')
  const [meaning, setMeaning] = useState(typedGlyph ? '' : text)
  const [level, setLevel] = useState(startLevel ?? '')
  const { err, create } = useCreate('object', onCreated)
  return (
    <Modal title={`Create ${L.lc('object')}`} onClose={onClose}>
      <form className="mini-form" onSubmit={(e) => { e.preventDefault(); create({ glyph, meaning, level: levelValue(level) }) }}>
        <label>Glyph<input autoFocus className="glyph hanzi-input" lang="zh-CN" value={glyph} onChange={(e) => setGlyph(e.target.value)} required /></label>
        <label>Meaning<input value={meaning} onChange={(e) => setMeaning(e.target.value)} required /></label>
        <LevelField value={level} onChange={setLevel} />
        <p className="tiny muted">An {L.lc('object')} is identified by its glyph; a meaning alone is not enough.</p>
        {err && <p className="error">{err}</p>}
        <div className="row-end">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!glyph.trim() || !meaning.trim()}>Create {L.lc('object')}</button>
        </div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ helpers for editors
export function guestMatch(g: { id: number; initial: string; name: string | null; category?: Category | null; category_label?: string | null } | null): Match | null {
  if (!g) return null
  return {
    id: g.id, key: g.initial, name: g.name, level: null, rank: 0, category: g.category ?? null, category_label: g.category_label ?? null,
    label: [g.initial, g.name, g.category_label ? `(${g.category_label})` : null].filter(Boolean).join(' '),
  }
}
export function placeMatch(p: { id: number; final: string; name: string | null } | null): Match | null {
  return p ? { id: p.id, key: p.final, name: p.name, level: null, rank: 0, label: [p.final, p.name].filter(Boolean).join(' ') } : null
}
export function objectMatches(objs: { id: number; glyph: string; meaning: string | null }[]): Match[] {
  return objs.map((o) => ({ id: o.id, key: o.glyph, name: o.meaning, level: null, rank: 0, label: [o.glyph, o.meaning].filter(Boolean).join(' ') }))
}
