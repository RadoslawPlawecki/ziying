/* Global search (/ or Ctrl/Cmd+K): characters, words, guests, places and objects, at most five of each,
   and the pages when nothing is typed yet. ↑/↓ move, Enter opens, Esc closes. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type SearchGroup, type SearchItem, type SearchKind } from '../api'
import { navigate } from '../App'
import { navItems } from '../nav'
import { useLabels } from '../settings'
import Icon, { type IconName } from './Icon'
import { usePopMotion } from './Presence'

const KIND_ICON: Record<SearchKind, IconName> = { character: 'character', word: 'word', guest: 'guest', place: 'place', object: 'object' }

/** Where a result opens: the editor, or the list with its dialog open. */
export function resultHref(kind: SearchKind, id: number): string {
  switch (kind) {
    case 'character': return `/characters/${id}`
    case 'word': return `/words/${id}`
    case 'place': return `/places/${id}`
    case 'guest': return `/library/guests?open=${id}`
    case 'object': return `/library/objects?open=${id}`
  }
}

interface Option { key: string; href: string; icon: IconName; main: string; hanzi?: boolean; detail?: string }

export default function CommandSearch({ onClose }: { onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const leaving = usePopMotion(root, panel)
  const L = useLabels()
  const [q, setQ] = useState('')
  const [groups, setGroups] = useState<SearchGroup[] | null>(null)
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => {
    if (!q.trim()) { setGroups(null); return }
    let live = true
    const t = window.setTimeout(() => {
      api.get<{ groups: SearchGroup[] }>(`/api/search?q=${encodeURIComponent(q.trim())}`)
        .then((r) => { if (live) { setGroups(r.groups); setAt(0) } }).catch(() => {})
    }, 120)
    return () => { live = false; window.clearTimeout(t) }
  }, [q])

  const kindName: Record<SearchKind, string> = {
    character: 'Characters', word: L.t('words'), guest: L.t('guests'), place: L.t('places'), object: L.t('objects'),
  }
  const sections = useMemo<{ title: string; total?: number; options: Option[] }[]>(() => {
    if (!q.trim()) {
      return [{ title: 'Go to', options: navItems(L.t).map((n) => ({ key: n.id, href: n.href, icon: n.icon, main: n.label, detail: `G ${n.key.toUpperCase()}` })) }]
    }
    return (groups ?? []).filter((g) => g.items.length).map((g) => ({
      title: kindName[g.kind], total: g.total,
      options: g.items.map((it: SearchItem) => ({
        key: `${g.kind}-${it.id}`, href: resultHref(g.kind, it.id), icon: KIND_ICON[g.kind], main: it.key,
        hanzi: g.kind === 'character' || g.kind === 'word' || g.kind === 'object',
        detail: [it.name, it.pinyin, it.level != null ? `Level ${it.level}` : null].filter(Boolean).join(', '),
      })),
    }))
  }, [q, groups, L]) // eslint-disable-line react-hooks/exhaustive-deps
  const flat = sections.flatMap((s) => s.options)

  const open = (o: Option | undefined) => { if (!o) return; onClose(); navigate(o.href) }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(flat.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); open(flat[at]) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
  }
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }) }, [at])

  let n = -1
  const out = leaving ? ' is-leaving' : ''
  return (
    <div ref={root} className={`modal-backdrop search-backdrop backdrop-anim${out}`} inert={leaving || undefined}
         onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={panel} className={`command pop-anim${out}`} role="dialog" aria-modal="true" aria-label="Search">
        <div className="command-input">
          <Icon name="search" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Search characters, words, guests, places, objects…"
                 aria-label="Search" role="combobox" aria-expanded="true" aria-controls="command-results"
                 aria-activedescendant={flat[at] ? `cmd-${flat[at].key}` : undefined} />
          <kbd>Esc</kbd>
        </div>
        <div className="command-results" id="command-results" role="listbox" ref={list} aria-label="Results">
          {q.trim() && groups && flat.length === 0 && <p className="muted command-empty">Nothing matches “{q.trim()}”.</p>}
          {sections.map((s) => (
            <div key={s.title} role="group" aria-label={s.title}>
              <div className="command-group">{s.title}{s.total != null && s.total > s.options.length && <span className="muted command-more">{s.options.length} of {s.total}</span>}</div>
              {s.options.map((o) => {
                n += 1
                const i = n
                return (
                  <div key={o.key} id={`cmd-${o.key}`} role="option" aria-selected={i === at} className="command-option"
                       onMouseMove={() => setAt(i)} onMouseDown={(e) => { e.preventDefault(); open(o) }}>
                    <Icon name={o.icon} />
                    <span className={o.hanzi ? 'command-main hanzi' : 'command-main'} lang={o.hanzi ? 'zh-CN' : undefined}>{o.main}</span>
                    {o.detail && <span className="command-detail">{o.detail}</span>}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
