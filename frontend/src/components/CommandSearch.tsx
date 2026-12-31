/* Global search and actions (/ or Ctrl/Cmd+K): the actions the query names, first, then characters, words, guests,
   places and objects, at most five of each; the pages when nothing is typed yet. An action unavailable now is not
   listed (Start review with nothing due). ↑/↓ move, Enter runs or opens, Esc closes. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type SearchGroup, type SearchItem, type SearchKind, type SidebarCounts } from '../api'
import { navigate } from '../App'
import { navItems, WHATS_NEW } from '../nav'
import { backupMade, failed } from '../toastText'
import { useLabels, useSettings, type Labels } from '../settings'
import { capsOf } from '../shortcuts'
import { DialogFrame } from './DialogFrame'
import Icon, { BackIcon, type IconName } from './Icon'
import { PHONE, useMedia } from './media'
import { openReview } from './NothingToReview'
import { useAbout } from './Sidebar'
import { touchOnly } from './ShortcutsDialog'
import { showToast } from './Toast'
import { findSettings, settingsSections } from '../settingsIndex'

const KIND_ICON: Record<SearchKind, IconName> = { character: 'character', word: 'word', guest: 'guest', place: 'place', object: 'object' }

/** Where a result opens: the editor, or the list with its dialog open. */
export function resultHref(kind: SearchKind, id: number): string {
  switch (kind) {
    case 'character':
      return `/characters/${id}`
    case 'word':
      return `/words/${id}`
    case 'place':
      return `/places/${id}`
    case 'guest':
      return `/library/guests?open=${id}`
    case 'object':
      return `/library/objects?open=${id}`
  }
}

interface Option {
  key: string
  href?: string
  run?: () => void
  icon: IconName
  main: string
  hanzi?: boolean
  detail?: string
  /** key caps on the right: the action's or the page's shortcut */
  caps?: string[]
}

/** An action of the palette: what it is called, other words it answers to, its keys and what it does. */
export interface PaletteAction {
  id: string
  label: string
  words?: string[]
  icon: IconName
  caps?: string[]
  run: () => void
}

/** True when every word of the query begins a word of the action's name or of its other words ("new ch"). */
export function actionMatches(a: Pick<PaletteAction, 'label' | 'words'>, query: string): boolean {
  const have = [a.label, ...(a.words ?? [])].join(' ').toLowerCase().split(/\s+/)
  const want = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return want.length > 0 && want.every((w) => have.some((h) => h.startsWith(w)))
}

export interface PaletteContext {
  L: Labels
  /** cards due now (the sidebar's count): Start review only when there are some */
  due: number
  /** the level numbers, for Go to Level n */
  levels: number[] | null
  /** the address of the source code, once known */
  repo?: string | null
  /** a touch screen: no shortcuts sheet */
  touch: boolean
  setMode: (m: 'light' | 'dark' | 'system') => void
  shortcuts: () => void
  backup: () => void
}

/** The actions available now that the query names; "level 12" (or "go to level 12", "lev 12") adds Go to Level 12
 *  when there is such a level. A New action's keys: its list (G and its letter), then N. */
export function paletteActions(query: string, ctx: PaletteContext): PaletteAction[] {
  const { L } = ctx
  const pageKey = (id: string) =>
    navItems(L.t)
      .find((n) => n.id === id)
      ?.key.toUpperCase() ?? ''
  const go = (href: string) => () => navigate(href)
  const newItem = (id: string, label: string, icon: IconName, list: string, href: string): PaletteAction => ({
    id: `new-${id}`,
    label,
    words: ['add', 'create'],
    icon,
    caps: [`G ${pageKey(list)}`, 'N'],
    run: go(href),
  })
  const list: PaletteAction[] = [
    ...(ctx.due > 0
      ? [
          {
            id: 'review',
            label: 'Start review',
            words: ['due', 'cards', 'session'],
            icon: 'review' as IconName,
            caps: [`G ${pageKey('review')}`],
            run: () => {
              void openReview('/review?mode=due', null)
            },
          },
        ]
      : []),
    newItem('character', 'New character', 'character', 'characters', '/characters/new'),
    newItem('word', `New ${L.lc('word')}`, 'word', 'words', '/library/words?new=1'),
    newItem('guest', `New ${L.lc('guest')}`, 'guest', 'guests', '/library/guests?new=1'),
    newItem('place', `New ${L.lc('place')}`, 'place', 'places', '/library/places?new=1'),
    newItem('object', `New ${L.lc('object')}`, 'object', 'objects', '/library/objects?new=1'),
    { id: 'mode-light', label: 'Switch to light mode', words: ['theme', 'appearance', 'day'], icon: 'display', run: () => ctx.setMode('light') },
    { id: 'mode-dark', label: 'Switch to dark mode', words: ['theme', 'appearance', 'night'], icon: 'display', run: () => ctx.setMode('dark') },
    { id: 'mode-system', label: 'Switch to system mode', words: ['theme', 'appearance', 'auto'], icon: 'display', run: () => ctx.setMode('system') },
    { id: 'import', label: 'Import', words: ['csv', 'json', 'file'], icon: 'import', caps: [`G ${pageKey('import')}`], run: go('/import') },
    { id: 'backup', label: 'Back up now', words: ['backup', 'zip'], icon: 'import', run: ctx.backup },
    {
      id: 'whats-new',
      label: 'What’s new',
      words: ['whats', "what's", 'changelog', 'changes', 'version', 'release', 'update'],
      icon: 'history',
      run: go(WHATS_NEW),
    },
    ...(ctx.repo
      ? [
          {
            id: 'source',
            label: 'Source code',
            words: ['github', 'repository'],
            icon: 'external' as IconName,
            run: () => {
              window.open(ctx.repo!, '_blank', 'noopener')
            },
          },
        ]
      : []),
    ...(ctx.touch
      ? []
      : [
          {
            id: 'shortcuts',
            label: 'Show keyboard shortcuts',
            words: ['keys', 'help', 'hotkeys'],
            icon: 'list' as IconName,
            caps: capsOf('shortcuts'),
            run: ctx.shortcuts,
          },
        ]),
  ]
  const shown = list.filter((a) => actionMatches(a, query))
  const m = /^(?:go\s+(?:to\s+)?)?l(?:e(?:v(?:e(?:l)?)?)?)?\s*(\d+)$/i.exec(query.trim())
  if (m && ctx.levels?.includes(Number(m[1]))) {
    const n = Number(m[1])
    shown.unshift({ id: `level-${n}`, label: `Go to Level ${n}`, icon: 'levels', run: go(`/levels?level=${n}`) })
  }
  return shown
}

export default function CommandSearch({ onClose, onShortcuts }: { onClose: () => void; onShortcuts?: () => void }) {
  const L = useLabels()
  const phone = useMedia(PHONE)
  const { setAppearance } = useSettings()
  const [q, setQ] = useState('')
  const [groups, setGroups] = useState<SearchGroup[] | null>(null)
  const [at, setAt] = useState(0)
  const [due, setDue] = useState(0)
  const [levels, setLevels] = useState<number[] | null>(null)
  const { about } = useAbout()

  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api
      .get<SidebarCounts>('/api/sidebar')
      .then((c) => setDue(c.due))
      .catch(() => {})
    api
      .get<{ number: number }[]>('/api/levels')
      .then((r) => setLevels(r.map((x) => x.number)))
      .catch(() => {})
  }, [])

  useEffect(() => {
    setAt(0)
    if (!q.trim()) {
      setGroups(null)
      return
    }
    let live = true
    const t = window.setTimeout(() => {
      api
        .get<{ groups: SearchGroup[] }>(`/api/search?q=${encodeURIComponent(q.trim())}`)
        .then((r) => {
          if (live) {
            setGroups(r.groups)
            setAt(0)
          }
        })
        .catch(() => {})
    }, 120)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [q])

  const actions = useMemo(
    () =>
      paletteActions(q, {
        L,
        due,
        levels,
        repo: about?.repository_url,
        touch: touchOnly(),
        setMode: (mode) => {
          setAppearance({ mode }).catch(() => {})
        },
        shortcuts: () => onShortcuts?.(),
        backup: () => {
          api
            .post<{ name: string }>('/api/backups')
            .then((r) => showToast({ text: backupMade(r.name), link: { label: 'Open', href: '#/import' } }))
            .catch((e) => showToast({ kind: 'error', text: failed.backup((e as Error).message) }))
        },
      }),
    [q, L, due, levels, about, setAppearance, onShortcuts],
  )

  const kindName: Record<SearchKind, string> = {
    character: 'Characters',
    word: L.t('words'),
    guest: L.t('guests'),
    place: L.t('places'),
    object: L.t('objects'),
  }
  const sections = useMemo<{ title: string; total?: number; options: Option[] }[]>(() => {
    if (!q.trim()) {
      return [
        { title: 'Go to', options: navItems(L.t).map((n) => ({ key: n.id, href: n.href, icon: n.icon, main: n.label, caps: [`G ${n.key.toUpperCase()}`] })) },
      ]
    }
    const acts = actions.length
      ? [{ title: 'Actions', options: actions.map((a) => ({ key: `action-${a.id}`, run: a.run, icon: a.icon, main: a.label, caps: a.caps })) }]
      : []
    // every setting by its name, after the items: opens Settings at it (settingsIndex.ts); 3 letters at least
    const names = Object.fromEntries(settingsSections(L).map((x) => [x.id, x.label]))
    const found = q.trim().length >= 3 ? findSettings(q, L) : []
    const sets = found.length
      ? [
          {
            title: 'Settings',
            total: found.length,
            options: found.slice(0, 6).map((e) => ({
              key: `setting-${e.id}`,
              href: e.href ?? `/settings?field=${e.id}`,
              icon: (e.href ? 'import' : 'settings') as IconName,
              main: e.label,
              detail: e.section ? names[e.section] : e.page,
            })),
          },
        ]
      : []
    return [
      ...acts,
      ...(groups ?? [])
        .filter((g) => g.items.length)
        .map((g) => ({
          title: kindName[g.kind],
          total: g.total,
          options: g.items.map((it: SearchItem) => ({
            key: `${g.kind}-${it.id}`,
            href: resultHref(g.kind, it.id),
            icon: KIND_ICON[g.kind],
            main: it.key,
            hanzi: g.kind === 'character' || g.kind === 'word' || g.kind === 'object',
            detail: [it.name, it.pinyin, it.level != null ? `Level ${it.level}` : null].filter(Boolean).join(', '),
          })),
        })),
      ...sets,
    ]
  }, [q, groups, L, actions]) // eslint-disable-line react-hooks/exhaustive-deps
  const flat = sections.flatMap((s) => s.options)

  const open = (o: Option | undefined) => {
    if (!o) return
    onClose()
    if (o.run) o.run()
    else if (o.href) navigate(o.href)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setAt((a) => Math.min(flat.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setAt((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      open(flat[at])
    }
  }
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [at])

  let n = -1
  return (
    <DialogFrame label="Search" onClose={onClose} className="command" backdrop="search-backdrop">
      <div className="command-input">
        {!phone && <Icon name="search" />}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder="Search, or type an action…"
          aria-label="Search"
          role="combobox"
          aria-expanded="true"
          aria-controls="command-results"
          aria-activedescendant={flat[at] ? `cmd-${flat[at].key}` : undefined}
        />
        <kbd>Esc</kbd>
        {/* a phone: a full-screen sheet; no Esc there, so a back control closes it (after the field, so the field
            has the focus first; shown before it, index.css) */}
        {phone && (
          <button type="button" className="btn ghost icon-btn command-close" aria-label="Close the search" onClick={onClose}>
            <BackIcon />
          </button>
        )}
      </div>
      <div className="command-results" id="command-results" role="listbox" ref={list} aria-label="Results">
        {q.trim() && groups && flat.length === 0 && <p className="muted command-empty">Nothing matches “{q.trim()}”.</p>}
        {sections.map((s) => (
          <div key={s.title} role="group" aria-label={s.title}>
            <div className="command-group">
              {s.title}
              {s.total != null && s.total > s.options.length && (
                <span className="muted command-more">
                  {s.options.length} of {s.total}
                </span>
              )}
            </div>
            {s.options.map((o) => {
              n += 1
              const i = n
              return (
                // oxlint-disable-next-line jsx-a11y/interactive-supports-focus -- the focus stays outside: aria-activedescendant names it, Enter chooses it
                <div
                  key={o.key}
                  id={`cmd-${o.key}`}
                  role="option"
                  aria-selected={i === at}
                  className="command-option"
                  aria-keyshortcuts={o.caps?.join(' ')}
                  onMouseMove={() => setAt(i)}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    open(o)
                  }}
                >
                  <Icon name={o.icon} />
                  <span className={o.hanzi ? 'command-main hanzi' : 'command-main'} lang={o.hanzi ? 'zh-CN' : undefined}>
                    {o.main}
                  </span>
                  {o.detail && <span className="command-detail">{o.detail}</span>}
                  {o.caps && (
                    <span className="command-caps" aria-hidden="true">
                      {o.caps.map((c) => (
                        <kbd key={c}>{c}</kbd>
                      ))}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </DialogFrame>
  )
}
