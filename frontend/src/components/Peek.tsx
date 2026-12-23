/* The peek panel (Characters, Words and the dashboard's mosaic): a click or Enter on a row opens the item on the
   right, 420 px wide, while the list keeps focus; J/K move the selection and the panel follows; Esc closes it and
   focus goes back to the row; E (or Edit) opens the editor. At 1280 px and wider the page makes room for it as it
   slides in (peekRoom.ts: the Dashboard's tiles move to their new boxes); narrower, it lies over the page behind a
   light scrim (a click on it closes the panel), and the page does not move.
   It slides in once its content is there (the cache, or the answer: it waits for it off screen), so its first
   frame already shows the item; rows and mosaic squares load their item ahead on hover and focus. A character
   and a word have the same structure: a card block of fixed height (the stroke box or the word), then sections
   (Memory, Characters, Status, Words). The panel stays mounted while the selection changes: only its content
   changes, the old and the new overlapping in a 120 ms crossfade, scrolled back to the top; the rows before and
   after the selected one are loaded ahead, so J/K never shows a loading state.
   Also the play button of a row: the character's recording, stopped by a second click. */
import { CLOSE_TITLE, matches } from '../shortcuts'
import { AnimatePresence, motion } from 'motion/react'
import { createPortal } from 'react-dom'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { api, peek, type Character, type Kind, type Word } from '../api'
import { formatDate, formatDateShort, formatDayMonth, formatNumber, formatWeekday, plural } from '../format'
import { readEntry } from '../entry'
import { awaitingG, typing } from '../keyboard'
import { useLabels } from '../settings'
import { GlyphSlot } from './CardLayout'
import { MemoryGrid } from './Details'
import type { GifHandle } from './GifPlayer'
import { usePopMotion } from './Presence'
import { PHONE, useMedia } from './media'
import { PUSH, usePeekRoom } from '../peekRoom'
import { MOTION, prefersReducedMotion, tween, EASE_IN_OUT } from '../motion'
import { StatusChip } from './GroupedList'
import Icon, { BackIcon } from './Icon'
import { IconSwap } from './Moving'

export const PEEK_WIDTH = 420

/** One recording at a time: play `url` under `key`, or stop it when it is the one playing. */
export function useAudioToggle() {
  const el = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const stop = useCallback(() => {
    try { el.current?.pause() } catch { /* nothing to pause */ }
    el.current = null
    setPlaying(null)
  }, [])
  const toggle = useCallback((key: string, url: string | null | undefined) => {
    if (!url) return
    if (el.current && playing === key) { stop(); return }
    stop()
    const a = new Audio(url)
    el.current = a
    setPlaying(key)
    a.onended = () => { if (el.current === a) stop() }
    try { a.play()?.catch?.(() => { if (el.current === a) stop() }) } catch { stop() }
  }, [playing, stop])
  useEffect(() => stop, [stop])
  return { playing, toggle, stop }
}

/** The row's speaker: plays the recording (a second click stops it); muted and disabled without one. */
export function AudioButton({ playing, has, label, onToggle }: { playing: boolean; has: boolean; label: string; onToggle: () => void }) {
  if (!has) {
    return (
      <span className="row-audio-wrap" title="No audio">
        <button type="button" className="row-audio" disabled aria-label={`No audio for ${label}`} tabIndex={-1}><Icon name="audio" size={14} /></button>
      </span>
    )
  }
  return (
    <button type="button" className={`row-audio${playing ? ' playing' : ''}`} tabIndex={-1} aria-pressed={playing}
            aria-label={playing ? `Stop the audio of ${label}` : `Play the audio of ${label} (P)`} title={playing ? 'Stop (P)' : 'Play audio (P)'}
            onClick={(e) => { e.stopPropagation(); onToggle() }} onKeyDown={(e) => e.stopPropagation()}>
      <IconSwap id={playing ? 'stop' : 'audio'}><Icon name={playing ? 'stop' : 'audio'} size={14} /></IconSwap>
    </button>
  )
}

const STATE: Record<string, string> = { new: 'New', learning: 'Learning', review: 'In review', relearning: 'Relearning' }
const STATUS: Record<string, string> = {
  new: 'New', learning: 'Learning', review: 'In review', mastered: 'Mastered', suspended: 'Suspended', attention: 'Needs attention', locked: 'Locked',
}
export const statusText = (s: string) => STATUS[s] ?? s

/** Focus a list row again (after the panel closes). */
export function focusRow(key: string) {
  ;(document.querySelector(`.glist-row[data-key="${key.replace(/"/g, '\\"')}"]`) as HTMLElement | null)?.focus({ preventScroll: true })
}

/** The item shown in the page's panel (null: closed). Coming back to the page (Back, or Esc in the editor opened
 *  from the panel) opens the panel again where it was. */
const left = new Map<string, PeekItem>() // by history entry
export function usePeeked() {
  const [peeked, setPeeked] = useState<PeekItem | null>(() => left.get(readEntry().key) ?? null)
  useEffect(() => {
    const { key } = readEntry()
    if (peeked) left.set(key, peeked)
    else left.delete(key)
  }, [peeked])
  return [peeked, setPeeked] as const
}
/** A character was added: panels left open on it as "not added yet" show the character from now on. */
export function characterAdded(id: number, hanzi: string) {
  for (const [key, it] of left) if (it.kind === 'missing' && it.hanzi === hanzi) left.set(key, { kind: 'character', id })
}

/** The panel of a list of characters or words: opened by a click or Enter on a row, it follows the list's focus. */
export function useListPeek(kind: PeekKind) {
  const [peeked, setPeeked] = usePeeked()
  const peekId = peeked?.kind === kind ? peeked.id : null
  const lastRow = useRef<number | null>(peekId) // the row the focus goes back to when the panel closes
  const follow = useCallback((id: number) => setPeeked((p) => (p == null ? p : (lastRow.current = id, { kind, id }))), [kind, setPeeked])
  const openRow = useCallback((id: number) => { lastRow.current = id; setPeeked({ kind, id }) }, [kind, setPeeked])
  const closePeek = useCallback(() => {
    const id = lastRow.current
    setPeeked(null)
    if (id != null) window.requestAnimationFrame(() => focusRow(`r:${id}`))
  }, [setPeeked])
  // reopened on coming back: the focus too, so J/K go on from that row
  useEffect(() => {
    const id = lastRow.current
    if (id != null) window.requestAnimationFrame(() => focusRow(`r:${id}`))
  }, [])
  return { peeked, setPeeked, peekId, follow, openRow, closePeek }
}

export type PeekKind = 'character' | 'word'
/** `missing`: a character that words use but that is not added yet (there is nothing to load). `day`: the cards due
 *  on a day of the forecast (`id`: days from today). One panel shows them all: going from one to another only swaps
 *  its content, so the page beside it never moves. */
export type PeekItem = { kind: PeekKind; id: number } | { kind: 'missing'; id: 0; hanzi: string } | { kind: 'day'; id: number; date: string }
export interface DueCard { id: number; kind: Kind; due_at: string; item_id: number; item_key: string; item_name: string | null }
type Shown = Character | Word | { cards: DueCard[] }
const urlOf = (it: PeekItem) => (it.kind === 'missing' ? '' : it.kind === 'character' ? `/api/content/characters/${it.id}`
  : it.kind === 'day' ? `/api/forecast/day?offset=${it.id}` : `/api/content/words/${it.id}`)
/** Load an item's panel content ahead, so the panel opens with it: at once (a pointer pressed on it, a key) or after
 *  100 ms of hovering (`prefetchSoon`; `prefetchCancel` when the pointer leaves first). */
export function prefetchPeek(it: PeekItem) { const url = urlOf(it); if (url && !peek(url)) api.get(url).catch(() => {}) }
let soon = 0
export function prefetchSoon(it: PeekItem) { window.clearTimeout(soon); soon = window.setTimeout(() => prefetchPeek(it), HOVER_PREFETCH_MS) }
export function prefetchCancel() { window.clearTimeout(soon) }
const HOVER_PREFETCH_MS = 100
const editOf = (it: PeekItem) => (it.kind === 'missing' ? `/characters/new?hanzi=${encodeURIComponent(it.hanzi)}`
  : it.kind === 'character' ? `/characters/${it.id}` : it.kind === 'day' ? undefined : `/words/${it.id}`)
const sameItem = (a: PeekItem, b: PeekItem) => a.kind === b.kind && a.id === b.id
const dayTitle = (it: { id: number; date: string }) => `${it.id === 0 ? 'Due today' : 'Due on'} ${formatWeekday(it.date)} ${formatDayMonth(it.date)}`

/** The rows before and after `id` in the list on the page (the order the user sees), loaded ahead. */
function prefetchNeighbours(item: PeekItem, listKind: PeekKind | undefined) {
  if (listKind !== item.kind) return
  const rows = [...document.querySelectorAll<HTMLElement>('.glist-row[data-key]')]
  const i = rows.findIndex((r) => r.dataset.key === `r:${item.id}`)
  if (i < 0) return
  for (const r of [rows[i - 1], rows[i + 1]]) {
    const id = Number(r?.dataset.key?.slice(2))
    if (id) api.get(urlOf({ kind: item.kind, id })).catch(() => {})
  }
}

/** The panel: one frame for every item it shows. `item` changes with the selection; links inside it open
 *  another item through `onOpen`. */
export function PeekPanel({ item, onOpen, onClose, audio, listKind }: {
  item: PeekItem; onOpen: (it: PeekItem) => void; onClose: () => void
  /** shared with the page's row buttons; the panel has its own otherwise */
  audio?: { playing: string | null; toggle: (key: string, url: string | null | undefined) => void }
  /** what the list on the page shows, so its neighbours can be loaded ahead */
  listKind?: PeekKind
}) {
  const own = useAudioToggle()
  const sound = audio ?? own
  const url = urlOf(item)
  // what is shown: the item's data from the cache at once; otherwise the previous item stays until it arrives (the
  // first one: a skeleton under the panel's header, never an empty panel)
  const [data, setData] = useState<{ item: PeekItem; value: Shown } | null>(() => {
    const v = peek<Shown>(url)
    return v ? { item, value: v } : null
  })
  const [err, setErr] = useState('')
  const cached = peek<Shown>(url)
  const current = cached && (!data || !sameItem(data.item, item)) ? { item, value: cached } : data
  useEffect(() => {
    let live = true
    setErr('')
    if (!url) return
    api.get<Shown>(url).then((v) => { if (live) setData({ item, value: v }) }).catch((e) => { if (live) setErr(e.message) })
    prefetchNeighbours(item, listKind)
    return () => { live = false }
  }, [url]) // eslint-disable-line react-hooks/exhaustive-deps
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (body.current) body.current.scrollTop = 0 }, [url])
  const value = current?.value ?? null
  const shown = current?.item
  const title = item.kind === 'day' ? dayTitle(item)
    : !value || shown?.kind === 'day' ? (item.kind === 'character' ? 'Character' : 'Word')
      : shown?.kind === 'character' ? `${(value as Character).hanzi} ${(value as Character).keyword ?? '(no keyword)'}`
        : `${(value as Word).text} ${(value as Word).meaning}`
  if (item.kind === 'missing') {
    return (
      <PeekFrame title={`${item.hanzi}, not added yet`} onClose={onClose} editHref={editOf(item)} editLabel="Create character card" bodyRef={body} level={null} ready>
        <div key={item.hanzi} className="peek-content">
          <div className="peek-card">
            <div className="peek-visual peek-word-box"><span className="peek-word-big muted" lang="zh-CN" style={{ '--word-size': `${wordSize(1)}px` } as CSSProperties}>{item.hanzi}</span></div>
            <div className="peek-text"><div className="peek-main peek-meaning muted">Not added yet</div></div>
          </div>
        </div>
      </PeekFrame>
    )
  }
  const day = item.kind === 'day'
  return (
    <PeekFrame title={title} onClose={onClose} editHref={editOf(item)} bodyRef={body}
               level={shown && shown.kind !== 'day' && sameItem(shown, item) ? (value as Character | Word).level ?? null : null}
               heading={day ? <h2 className="peek-title">{title}</h2> : undefined}>
      {err && <p className="error">{err}</p>}
      {!value && !err && <div className="peek-skeleton" aria-hidden="true"><span /><span /><span /></div>}
      {value && shown && (
        <div className="peek-swap">
          <AnimatePresence initial={false}>
            <motion.div key={`${shown.kind}${shown.id}`} className="peek-content" {...swapMotion()}>
              {shown.kind === 'day'
                ? <DayContent cards={(value as { cards: DueCard[] }).cards} onOpen={onOpen} />
                : shown.kind === 'character'
                  ? <CharacterContent ch={value as Character} onOpen={onOpen} sound={sound} />
                  : <WordContent w={value as Word} onOpen={onOpen} />}
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </PeekFrame>
  )
}

/** The cards due on a day (the forecast's bar): a row each, J and K move between them; a character's or a word's
 *  opens its panel in this one. */
function DayContent({ cards, onOpen }: { cards: DueCard[]; onOpen: (it: PeekItem) => void }) {
  const L = useLabels()
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typing(e) || awaitingG()) return
      const down = matches(e, 'listDown'), up = matches(e, 'listUp')
      if (!down && !up) return
      const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>('button.peek-row') ?? [])]
      if (!rows.length) return
      e.preventDefault()
      const at = rows.indexOf(document.activeElement as HTMLButtonElement)
      const next = at < 0 ? (down ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + (down ? 1 : -1)))
      rows[next].focus()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  const opens = (c: DueCard): PeekItem | null =>
    c.kind === 'word_read' ? { kind: 'word', id: c.item_id } : c.kind.startsWith('scene') ? { kind: 'character', id: c.item_id } : null
  return (
    <section className="peek-section" aria-label="Cards">
      <h3>{plural(cards.length, 'card')}</h3>
      {cards.length === 0 ? <p className="muted tiny">No cards due.</p> : (
        <ul ref={list} className="plain-list peek-rows" style={hanziColumn(cards.map((c) => c.item_key))}>
          {cards.map((c) => {
            const to = opens(c)
            const body = (
              <>
                <span className="peek-row-hanzi" lang="zh-CN">{c.item_key}</span>
                <span className="peek-row-text"><span>{c.item_name ?? ''}</span><span className="muted">{L.kind(c.kind)}</span></span>
              </>
            )
            return (
              <li key={c.id}>
                {to ? <button type="button" className="peek-row" onClick={() => onOpen(to)}
                              onPointerEnter={() => prefetchSoon(to)} onPointerLeave={prefetchCancel} onPointerDown={() => prefetchPeek(to)}>{body}</button>
                  : <div className="peek-row is-missing">{body}</div>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Another item's content replacing the shown one: both overlap (index.css .peek-swap) in a crossfade. */
function swapMotion() {
  const t = tween(prefersReducedMotion() ? MOTION.reduced : MOTION.swap, EASE_IN_OUT)
  return { initial: { opacity: 0 }, animate: { opacity: 1, transition: t }, exit: { opacity: 0, transition: t } }
}

/** A phone's panel is a screen of its own, with a history entry: the browser's Back (or the edge swipe) closes it.
 *  One entry for as long as any panel is open (one panel may give way to another); it goes when the last one closes,
 *  unless the user has gone on to another address (Edit) or back already. The address stays the same, so the app's
 *  own entries (entry.ts, a hash change) see nothing. */
let panelsOpen = 0
const PANEL_STATE = 'ziying-panel'
const panelEntry = () => !!(window.history.state as Record<string, unknown> | null)?.[PANEL_STATE]
function usePanelEntry(on: boolean, onClose: () => void) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!on) return
    if (panelsOpen++ === 0 && !panelEntry()) window.history.pushState({ ...(window.history.state ?? {}), [PANEL_STATE]: 1 }, '', window.location.href)
    const pop = () => { if (!panelEntry()) close.current() }
    window.addEventListener('popstate', pop)
    return () => {
      window.removeEventListener('popstate', pop)
      panelsOpen--
      window.setTimeout(() => { if (panelsOpen === 0 && panelEntry()) window.history.back() }, 0)
    }
  }, [on])
}

/** The panel's frame: Edit on the left, Close on the right (its tooltip names Esc), a hairline under them; then the level
 *  as a muted label 12 px above the card (which names the item). Esc closes, E edits. Closed, the focus goes back
 *  to what opened it (a row, a forecast bar), unless the user has put it somewhere else meanwhile. On a phone it
 *  covers the screen and comes in from the right: a back arrow on the left, Edit on the right (usePanelEntry). */
export function PeekFrame({ title, onClose, editHref, editLabel = 'Edit', children, bodyRef, level, heading, ready = true }: {
  title: string; onClose: () => void; editHref?: string; editLabel?: string; children: ReactNode; bodyRef?: React.Ref<HTMLDivElement>
  level?: number | null; heading?: ReactNode
  /** its content is there: until then it waits off screen, so it never slides in empty */
  ready?: boolean
}) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return
      if (e.key === 'Escape') { e.preventDefault(); onClose() }
      else if (editHref && matches(e, 'peekEdit')) { e.preventDefault(); window.location.hash = editHref }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [onClose, editHref])
  const root = useRef<HTMLElement>(null)
  const scrim = useRef<HTMLDivElement>(null)
  // what had the focus when the panel opened; on closing it gets it back if the focus is in the panel or lost
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const panel = root.current
    return () => {
      const at = document.activeElement
      const lost = !at || at === document.body || (panel?.contains(at) ?? false)
      if (lost && opener && opener !== document.body && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  const phone = useMedia(PHONE)
  const push = useMedia(PUSH)
  // from the right, once ready; the scrim (760 to 1280 px) fades with it
  const leaving = usePopMotion(scrim, root, 'slide-x', ready)
  // 1280 px and wider: the page makes room for it, in the same move (peekRoom.ts)
  usePeekRoom(push && ready && !leaving)
  usePanelEntry(phone, onClose)
  // on <body>: the page's own motion (a transform while it enters) must not carry a fixed panel with it
  return createPortal(
    <>
    {!push && !phone && <div ref={scrim} className={`peek-scrim${leaving ? ' is-leaving' : ''}`} aria-hidden="true" onClick={onClose} />}
    <aside ref={root} className={`peek${leaving ? ' is-leaving' : ''}`} aria-label={title} style={phone ? undefined : { width: PEEK_WIDTH }} inert={leaving || undefined}>
      {phone ? (
        <div className="peek-bar">
          <button type="button" className="btn ghost icon-btn peek-back" aria-label="Back" onClick={onClose}><BackIcon /></button>
          {!editHref && heading}
          <span className="spacer" />
          {editHref && <a className="btn peek-edit" href={`#${editHref}`}><Icon name="edit" size={14} />{editLabel}</a>}
        </div>
      ) : (
        <div className="peek-bar">
          {editHref
            ? <a className="btn peek-edit" href={`#${editHref}`} aria-keyshortcuts="E"><Icon name="edit" size={14} />{editLabel}<kbd>E</kbd></a>
            : heading}
          <span className="spacer" />
          <button type="button" className="btn ghost icon-btn peek-close" aria-label="Close the preview" title={CLOSE_TITLE} aria-keyshortcuts="Escape" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
      )}
      <div className="peek-body" ref={bodyRef}>
        {level != null && <p className="peek-level-label">Level {formatNumber(level)}</p>}
        {children}
      </div>
    </aside>
    </>,
    document.body,
  )
}

type Sound = { playing: string | null; toggle: (key: string, url: string | null | undefined) => void }

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="peek-section" aria-label={title}><h3>{title}</h3>{children}</section>
}

/** Status as a compact table: one row per card; State, Due (format.ts formatDue) and Interval. No Ease: it is
 *  on the edit page and in the exports. */
function CardTable({ cards }: { cards: { kind: string; state: string; suspended: number; due_at: string | null; interval_days: number | null }[] }) {
  const L = useLabels()
  const phone = useMedia(PHONE)
  if (!cards.length) return <p className="muted tiny">No cards.</p>
  // a phone: one block per card, its state dot and label beside its name, then its due date and interval in full
  if (phone) return (
    <ul className="plain-list peek-cards">
      {cards.map((c) => {
        const seen = c.state !== 'new' && !c.suspended
        const st = c.suspended ? 'suspended' : c.state === 'relearning' ? 'learning' : c.state
        return (
          <li key={c.kind}>
            <span className="peek-cards-head">
              <b>{L.kind(c.kind as never)}</b>
              <StatusChip status={st} label={c.suspended ? 'Suspended' : STATE[c.state] ?? c.state} />
            </span>
            {seen && c.due_at && <span>Due {formatDate(c.due_at)}</span>}
            {seen && c.interval_days != null && <span>Interval {plural(Math.round(c.interval_days), 'day')}</span>}
          </li>
        )
      })}
    </ul>
  )
  return (
    <table className="peek-table">
      <colgroup><col className="pc-kind" /><col className="pc-state" /><col /><col className="pc-interval" /></colgroup>
      <thead><tr><th scope="col"><span className="sr-only">Card</span></th><th scope="col">State</th><th scope="col">Due</th><th scope="col" className="num">Interval</th></tr></thead>
      <tbody>
        {cards.map((c) => {
          const seen = c.state !== 'new' && !c.suspended
          return (
            <tr key={c.kind}>
              <th scope="row">{L.kind(c.kind as never)}</th>
              <td>{c.suspended ? 'Suspended' : STATE[c.state] ?? c.state}</td>
              <td>{seen && c.due_at ? formatDateShort(c.due_at) : ''}</td>
              <td className="num">{seen && c.interval_days != null ? plural(Math.round(c.interval_days), 'day') : ''}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function CharacterContent({ ch, onOpen, sound }: { ch: Character; onOpen: (it: PeekItem) => void; sound: Sound }) {
  const L = useLabels()
  const strokes = useRef<GifHandle>(null)
  const phone = useMedia(PHONE) // a phone's panel is one column, the stroke box 240 px
  const url = ch.audio[0]?.url ?? null
  const playing = sound.playing === `c${ch.id}`
  const order = ['scene_read', 'scene_write']
  return (
    <>
      <div className="peek-card">
        <div className="peek-visual"><GlyphSlot key={ch.id} glyph={ch.hanzi} mode="animate" gif={ch.stroke_gif_url} ref={strokes} size={phone ? 240 : 160} /></div>
        <div className="peek-text">
          <div className="peek-main" title={ch.keyword ?? undefined}>{ch.keyword ?? <span className="muted">no keyword</span>}</div>
          <div className="peek-sub">{ch.pinyin ?? ''}</div>
          <div className="peek-actions">
            <button type="button" className={`btn small${playing ? ' on' : ''}`} disabled={!url} aria-pressed={playing}
                    title={url ? 'Play audio (P)' : 'No audio'} onClick={() => sound.toggle(`c${ch.id}`, url)}>
              <IconSwap id={playing ? 'stop' : 'audio'}><Icon name={playing ? 'stop' : 'audio'} size={14} /></IconSwap>{playing ? 'Stop' : 'Audio'}
            </button>
            <button type="button" className="btn small" onClick={() => strokes.current?.restart()} title="Replay the stroke order">
              <Icon name="replay" size={14} />Replay
            </button>
          </div>
        </div>
      </div>
      <Section title="Memory"><MemoryGrid ch={ch} /></Section>
      {ch.scene && <Section title={L.t('scene')}><p className="peek-scene">{ch.scene}</p></Section>}
      <Section title="Status">
        <CardTable cards={[...ch.cards].filter((c) => order.includes(c.kind)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))} />
      </Section>
      <Section title={L.t('words')}>
        {ch.words?.length ? (
          <ul className="plain-list peek-rows" style={hanziColumn(ch.words.map((w) => w.text))}>
            {ch.words.map((w) => (
              <li key={w.id}>
                <button type="button" className="peek-row" onClick={() => onOpen({ kind: 'word', id: w.id })}>
                  <span className="peek-row-hanzi" lang="zh-CN" title={[...w.text].length > HANZI_MAX ? w.text : undefined}>{w.text}</span>
                  <span className="peek-row-text"><span>{w.pinyin}</span><span className="muted">{w.meaning}</span></span>
                  {w.status && <StatusChip status={w.status} label={statusText(w.status)} />}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="muted tiny">No {L.lc('words')} use {ch.hanzi} yet.</p>}
      </Section>
    </>
  )
}

/** The hanzi column of the panel's rows: as wide as the longest text in the list, 2 to 4 hanzi (index.css
 *  .peek-row, --hz); a longer word is cut with an ellipsis and has its full text in a tooltip. */
export const HANZI_MAX = 4
export function hanziColumn(texts: string[]): CSSProperties {
  const longest = texts.reduce((m, t) => Math.max(m, [...t].length), 0)
  return { ['--hz' as string]: String(Math.min(HANZI_MAX, Math.max(2, longest))) }
}

/** The word's hanzi in the 160 px box: 56 px up to 2 characters, smaller for 3 and 4, so they fit on one line. */
export function wordSize(chars: number): number {
  if (chars <= 2) return 56
  if (chars === 3) return 44
  if (chars === 4) return 34
  return 28
}

function WordContent({ w, onOpen }: { w: Word; onOpen: (it: PeekItem) => void }) {
  return (
    <>
      <div className="peek-card">
        <div className="peek-visual peek-word-box">
          <span className="peek-word-big" lang="zh-CN" style={{ '--word-size': `${wordSize([...w.text].length)}px` } as CSSProperties}>{w.text}</span>
        </div>
        <div className="peek-text">
          <div className="peek-main peek-meaning" title={w.meaning}>{w.meaning}</div>
          <div className="peek-sub">{w.pinyin}</div>
          {/* words have no recordings (yet): the Audio button would go here, its bottom on the box's bottom */}
        </div>
      </div>
      <Section title="Characters">
        <ul className="plain-list peek-rows" style={hanziColumn([])}>
          {w.chars.map((c, i) => (
            <li key={i}>
              {c.character_id ? (
                <button type="button" className="peek-row" onClick={() => onOpen({ kind: 'character', id: c.character_id! })}>
                  <span className="peek-row-hanzi" lang="zh-CN">{c.hanzi}</span>
                  <span className="peek-row-text"><span>{c.keyword ?? <span className="muted">no keyword</span>}</span><span className="muted">{c.pinyin}</span></span>
                  {c.status && <StatusChip status={c.status} label={statusText(c.status)} />}
                </button>
              ) : (
                <div className="peek-row is-missing">
                  <span className="peek-row-hanzi muted" lang="zh-CN">{c.hanzi}</span>
                  <span className="peek-row-text muted">Not added yet</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Status">
        {w.locked && w.reason && <p className="muted tiny peek-note">{w.reason}</p>}
        {w.card ? <CardTable cards={[{ kind: 'word_read', ...w.card }]} /> : <p className="muted tiny">No card yet.</p>}
      </Section>
    </>
  )
}
