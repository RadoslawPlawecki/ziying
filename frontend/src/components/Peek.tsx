/* The peek panel (Characters, Words and the Dashboard): a click or Enter on a row opens the item on the
   right, 420 px wide, while the list keeps focus; J/K move the selection and the panel follows; Esc closes it and
   focus goes back to the row; E (or Edit) opens the editor. At 1280 px and wider the page makes room for it as it
   slides in (peekRoom.ts: the Dashboard's tiles move to their new boxes); narrower, it lies over the page behind a
   light scrim (a click on it closes the panel), and the page does not move.
   It slides in once its content is there (the cache, or the answer: it waits for it off screen), so its first
   frame already shows the item; rows load their item ahead on hover and focus. A character
   and a word have the same structure: a card block of fixed height (the stroke box or the word), then sections
   (Memory, Characters, Status, Words). The panel stays mounted while the selection changes: only its content
   changes, the old and the new overlapping in a 120 ms crossfade, scrolled back to the top; the rows before and
   after the selected one are loaded ahead, so J/K never shows a loading state.
   Also the play button of a row: the character's recording, stopped by a second click. */
import { PartError } from './ErrorPage'
import { CLOSE_TITLE, matches } from '../shortcuts'
import { createPortal, flushSync } from 'react-dom'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { api, peek, type Character, type Word, type Suggested, type SuggestedWord, type MissingDetail } from '../api'
import { formatDate, formatNumber, formatWeekdayDate, plural } from '../format'
import { hskLabel } from '../hsk'
import { navigate } from '../App'
import { readEntry } from '../entry'
import { typing } from '../keyboard'
import { useLabels, type Labels } from '../settings'
import SceneText from './SceneText'
import { GlyphSlot } from './CardLayout'
import { MemoryGrid } from './Details'
import type { GifHandle } from './GifPlayer'
import { usePopMotion } from './Presence'
import { PHONE, useMedia } from './media'
import { PUSH, usePeekRoom } from '../peekRoom'
import { MOTION, prefersReducedMotion } from '../motion'
import { itemTitle } from '../toastText'
import { AddFile } from './MissingMedia'
import CardRows, { type CardRow } from './CardRows'
import { OtherReadings, ReadHere } from './OtherReadings'
import RowHanzi from './RowHanzi'
import DayContent, { daySummary, type DayCards, type GoneCard } from './DayPanel'
import { StatusChip } from './GroupedList'
import { statusText } from './status'
import Icon, { BackIcon } from './Icon'
import LevelLine from './LevelLine'
import { HiddenLink, meaningParts, NO_MEANING, SuggestedWords } from './SuggestedWords'
import { IconSwap } from './Moving'
import TipButton, { Tipped, TipSpan, whenCut } from './TipButton'

export const PEEK_WIDTH = 420

/** One recording at a time: play `url` under `key`, or stop it when it is the one playing. */
export function useAudioToggle() {
  const el = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const stop = useCallback(() => {
    try {
      el.current?.pause()
    } catch {
      /* nothing to pause */
    }
    el.current = null
    setPlaying(null)
  }, [])
  const toggle = useCallback(
    (key: string, url: string | null | undefined) => {
      if (!url) return
      if (el.current && playing === key) {
        stop()
        return
      }
      stop()
      const a = new Audio(url)
      el.current = a
      setPlaying(key)
      a.onended = () => {
        if (el.current === a) stop()
      }
      try {
        a.play()?.catch?.(() => {
          if (el.current === a) stop()
        })
      } catch {
        stop()
      }
    },
    [playing, stop],
  )
  useEffect(() => stop, [stop])
  return { playing, toggle, stop }
}

/** The row's speaker: plays the recording (a second click stops it); muted and disabled without one. */
export function AudioButton({ playing, has, label, onToggle }: { playing: boolean; has: boolean; label: string; onToggle: () => void }) {
  if (!has) {
    return (
      <TipSpan className="row-audio-wrap" tip="No audio">
        <button type="button" className="row-audio" disabled aria-label={`No audio for ${label}`} tabIndex={-1}>
          <Icon name="audio" size={14} />
        </button>
      </TipSpan>
    )
  }
  return (
    <TipButton
      className={`row-audio${playing ? ' playing' : ''}`}
      tabIndex={-1}
      aria-pressed={playing}
      aria-label={playing ? `Stop the audio of ${label}` : `Play the audio of ${label} (P)`}
      tip={playing ? 'Stop (P)' : 'Play audio (P)'}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') e.stopPropagation()
      }}
    >
      <IconSwap id={playing ? 'stop' : 'audio'}>
        <Icon name={playing ? 'stop' : 'audio'} size={14} />
      </IconSwap>
    </TipButton>
  )
}

/** Focus a list row again (after the panel closes). */
export function focusRow(key: string) {
  ;(document.querySelector(`.glist-row[data-key="${key.replace(/"/g, '\\"')}"]`) as HTMLElement | null)?.focus({ preventScroll: true })
}

/** The item shown in the page's panel (null: closed). Coming back to the page (Back, or Esc in the editor opened
 *  from the panel) opens the panel again where it was. */
const left = new Map<string, PeekItem>() // by history entry
/** A deleted item: no list it was open beside opens its panel again. */
export function forgetPeeked(kind: PeekItem['kind'], id: number) {
  for (const [key, it] of left) if (it.kind === kind && it.id === id) left.delete(key)
}
export function usePeeked() {
  const [peeked, setPeeked] = useState<PeekItem | null>(() => left.get(readEntry().key) ?? null)
  useEffect(() => {
    const { key } = readEntry()
    if (peeked) left.set(key, peeked)
    else left.delete(key)
  }, [peeked])
  return [peeked, setPeeked] as const
}

/** The panel of a list of characters or words: opened by a click or Enter on a row, it follows the list's focus. */
export function useListPeek(kind: PeekKind) {
  const [peeked, setPeeked] = usePeeked()
  const peekId = peeked?.kind === kind ? peeked.id : null
  const lastRow = useRef<number | null>(peekId) // the row the focus goes back to when the panel closes
  const follow = useCallback((id: number) => setPeeked((p) => (p == null ? p : ((lastRow.current = id), { kind, id }))), [kind, setPeeked])
  const openRow = useCallback(
    (id: number) => {
      lastRow.current = id
      setPeeked({ kind, id })
    },
    [kind, setPeeked],
  )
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
/** A list of the Dashboard's (DayPanel.tsx): `day`, the cards due on a day of the forecast (`id`: days from today);
 *  `reviewed`, those reviewed on a day of Activity (`id`: the date as a number); `new`, the characters of New this week.
 *  `at`: the row last opened from it and how far it was scrolled, for coming back. */
export type DayItem = { kind: 'day' | 'reviewed' | 'new'; id: number; date: string; at?: { card: number; scroll: number } }
/** `from`: the day whose
 *  panel led here, which a back arrow returns to. One panel shows them all: going from one to another only swaps its
 *  content, so the page beside it never moves. */
export type PeekItem = { kind: PeekKind; id: number; from?: DayItem } | { kind: 'suggestions'; id: 0 | 1 } | { kind: 'hsk'; id: number } | DayItem
/** A character of the HSK lists not added yet (Characters' Missing); its id is the character's code point. */
export const missingItem = (hanzi: string): PeekItem => ({ kind: 'hsk', id: hanzi.codePointAt(0) ?? 0 })
/** Every word of the Dashboard's "Words you can read already". */
export const SUGGESTIONS: PeekItem = { kind: 'suggestions', id: 0 }
/** The words taken out of the suggestions, to suggest again. */
export const HIDDEN_WORDS: PeekItem = { kind: 'suggestions', id: 1 }
export const NEW_THIS_WEEK: DayItem = { kind: 'new', id: 0, date: '' }
export const reviewedDay = (date: string): DayItem => ({ kind: 'reviewed', id: Number(date.replace(/-/g, '')), date })
type Shown = Character | Word | DayCards | Suggested | MissingDetail
const isDay = (it: PeekItem): it is DayItem => it.kind === 'day' || it.kind === 'reviewed' || it.kind === 'new'
const urlOf = (it: PeekItem) =>
  it.kind === 'suggestions'
    ? '/api/words/suggestions'
    : it.kind === 'hsk'
      ? `/api/hsk/missing/${encodeURIComponent(String.fromCodePoint(it.id))}`
      : it.kind === 'character'
        ? `/api/content/characters/${it.id}`
        : it.kind === 'day'
          ? `/api/forecast/day?offset=${it.id}`
          : it.kind === 'reviewed'
            ? `/api/activity/day?date=${it.date}`
            : it.kind === 'new'
              ? '/api/activity/new-this-week'
              : `/api/content/words/${it.id}`
/** Load an item's panel content ahead, so the panel opens with it: at once (a pointer pressed on it, a key) or after
 *  100 ms of hovering (`prefetchSoon`; `prefetchCancel` when the pointer leaves first). */
export function prefetchPeek(it: PeekItem) {
  const url = urlOf(it)
  if (!peek(url)) api.get(url).catch(() => {})
}
let soon = 0
export function prefetchSoon(it: PeekItem) {
  window.clearTimeout(soon)
  soon = window.setTimeout(() => prefetchPeek(it), HOVER_PREFETCH_MS)
}
export function prefetchCancel() {
  window.clearTimeout(soon)
}
const HOVER_PREFETCH_MS = 100
const editOf = (it: PeekItem) =>
  it.kind === 'character' ? `/characters/${it.id}` : isDay(it) || it.kind === 'suggestions' || it.kind === 'hsk' ? undefined : `/words/${it.id}`
const sameItem = (a: PeekItem, b: PeekItem) => a.kind === b.kind && a.id === b.id
const dayTitle = (it: DayItem) =>
  it.kind === 'new'
    ? 'New this week'
    : it.kind === 'reviewed'
      ? `Reviewed on ${formatWeekdayDate(it.date)}`
      : it.id === 0
        ? `Due today, ${formatDate(it.date)}`
        : `Due on ${formatWeekdayDate(it.date)}`

/** The rows before and after `id` in the list on the page (the order the user sees), loaded ahead. */
function prefetchNeighbours(item: PeekItem, listKind: PeekKind | undefined) {
  if (item.kind === 'hsk') {
    // a grid of tiles: beside it, over it and under it, where the arrow keys lead
    const tiles = [...document.querySelectorAll<HTMLElement>('.miss-tile')]
    const at = tiles.findIndex((t) => t.dataset.hanzi === String.fromCodePoint(item.id))
    const wrap = tiles.findIndex((t) => t.offsetTop !== tiles[0].offsetTop),
      cols = wrap < 0 ? tiles.length : wrap
    if (at >= 0)
      for (const k of [at - 1, at + 1, at - cols, at + cols]) {
        const h = tiles[k]?.dataset.hanzi
        if (h) prefetchPeek(missingItem(h))
      }
    return
  }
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
export function PeekPanel({
  item,
  onOpen,
  onClose,
  onChange,
  audio,
  listKind,
  onAddWord,
  revision = 0,
}: {
  item: PeekItem
  onOpen: (it: PeekItem) => void
  onClose: () => void
  /** a card was suspended or resumed here: the page loads its list again */
  onChange?: () => void
  /** shared with the page's row buttons; the panel has its own otherwise */
  audio?: { playing: string | null; toggle: (key: string, url: string | null | undefined) => void }
  /** what the list on the page shows, so its neighbours can be loaded ahead */
  listKind?: PeekKind
  /** adding a suggested word opens the page's New word dialog; a new `revision` loads the panel again after it */
  onAddWord?: (w: SuggestedWord) => void
  revision?: number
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
  const [failed, setFailed] = useState<unknown>(null)
  const [again, setAgain] = useState(0)
  const cached = peek<Shown>(url)
  const current = cached && (!data || !sameItem(data.item, item)) ? { item, value: cached } : data
  useEffect(() => {
    let live = true
    setFailed(null)
    api
      .get<Shown>(url)
      .then((v) => {
        if (live) setData({ item, value: v })
      })
      .catch((e) => {
        if (live) setFailed(e)
      })
    prefetchNeighbours(item, listKind)
    return () => {
      live = false
    }
  }, [url, again, revision]) // eslint-disable-line react-hooks/exhaustive-deps
  // a card's Suspend or Resume, and its Undo: the panel and the page behind it show the new state
  const at = useRef(url)
  at.current = url
  const changed = () => {
    onChange?.()
    api
      .get<Shown>(url)
      .then((v) => {
        if (at.current === url) setData({ item, value: v })
      })
      .catch(() => {})
  }
  const body = useRef<HTMLDivElement>(null)
  // items deleted from a day's rows, by day: they stay as plain rows until the panel closes
  const [gone, setGone] = useState<Record<string, GoneCard[]>>({})
  // links inside an item opened from a day keep the way back to it
  const from = item.kind === 'character' || item.kind === 'word' ? item.from : undefined
  const openFrom = (it: PeekItem) => onOpen(from && (it.kind === 'character' || it.kind === 'word') ? { ...it, from } : it)
  const L = useLabels()
  // it could not load: said in its place, not over the item before; data it has stays
  const broken = failed != null && !(current && sameItem(current.item, item))
  const { view, out, fade } = useDrawn(broken ? null : current && sameItem(current.item, item) ? current : null, broken, L, body)
  const value = view?.value ?? null
  const shown = view?.item
  // the header and the row over the card too: the item still shown, all of them change with the content
  const seen = view && !sameItem(view.item, item) ? view.item : item
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = isDay(seen) ? (seen.at?.scroll ?? 0) : 0
  }, [keyOf(seen)]) // eslint-disable-line react-hooks/exhaustive-deps
  const title =
    seen.kind === 'suggestions'
      ? seen.id
        ? 'Hidden words'
        : 'Words you can read already'
      : isDay(seen)
        ? dayTitle(seen)
        : seen.kind === 'hsk'
          ? String.fromCodePoint(seen.id)
          : !value || !shown || isDay(shown) || shown.kind === 'suggestions' || shown.kind === 'hsk'
            ? seen.kind === 'character'
              ? 'Character'
              : 'Word'
            : shown?.kind === 'character'
              ? `${(value as Character).hanzi} ${(value as Character).keyword ?? '(no keyword)'}`
              : `${(value as Word).text} ${(value as Word).meaning}`
  const day = isDay(seen),
    words = seen.kind === 'suggestions'
  return (
    <PeekFrame
      title={title}
      swap={fade ? `${out ? 'is-out' : 'is-in'}${fade.whole ? ' is-whole' : ''}${fade.level ? ' level-stays' : ''}` : ''}
      onClose={onClose}
      editHref={editOf(seen)}
      bodyRef={body}
      back={
        from
          ? { label: dayTitle(from), run: () => onOpen(from) }
          : seen.kind === 'suggestions' && seen.id
            ? { label: 'Words you can read already', run: () => onOpen(SUGGESTIONS) }
            : undefined
      }
      level={shown && !isDay(shown) && shown.kind !== 'hsk' ? ((value as Character | Word).level ?? null) : null}
      hsk={shown?.kind === 'character' || shown?.kind === 'hsk' ? ((value as Character).hsk ?? null) : undefined}
      status={shown?.kind === 'hsk' ? ((value as MissingDetail).added ? 'Added' : 'Not added yet') : undefined}
      action={
        seen.kind === 'hsk' ? (
          <a className="btn primary peek-edit" href={`#/characters/new?hanzi=${encodeURIComponent(String.fromCodePoint(seen.id))}&reading=main`}>
            Add character
          </a>
        ) : undefined
      }
      heading={
        day || words ? (
          <div className={`peek-heading${words ? ' has-link' : ''}`}>
            <h2 className="peek-title">{title}</h2>
            {/* its line is there from the start, so the header keeps its height when the numbers arrive */}
            <p className="peek-summary muted">
              {!value || !shown ? (
                '\u00a0'
              ) : words ? (
                <WordsLine data={value as Suggested} hidden={!!seen.id} onHidden={() => onOpen(HIDDEN_WORDS)} />
              ) : (
                daySummary(value as DayCards)
              )}
            </p>
          </div>
        ) : undefined
      }
    >
      {broken && (
        <PartError error={failed} retry={() => setAgain((n) => n + 1)} gone={day || words ? undefined : item.kind === 'word' ? L.lc('word') : 'character'} />
      )}
      {!value && !broken && (
        <div className="peek-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}
      {value && shown && (
        <Kept.Provider value={fade?.kept ?? NONE}>
          <div className="peek-content">
            {shown.kind === 'suggestions' ? (
              <SuggestedWords
                data={value as Suggested}
                onAdd={(w) => onAddWord?.(w)}
                onChange={changed}
                hidden={!!shown.id}
                onBack={() => onOpen(SUGGESTIONS)}
              />
            ) : isDay(shown) ? (
              <DayContent
                item={isDay(seen) ? seen : shown}
                data={value as DayCards}
                gone={gone[`${shown.kind}${shown.id}`] ?? []}
                body={body}
                onOpen={onOpen}
                onChange={changed}
                onGone={(g) =>
                  setGone((all) => {
                    const k = `${shown.kind}${shown.id}`
                    return { ...all, [k]: [...(all[k] ?? []), g] }
                  })
                }
              />
            ) : shown.kind === 'hsk' ? (
              <MissingContent d={value as MissingDetail} sound={sound} onOpen={openFrom} />
            ) : shown.kind === 'character' ? (
              <CharacterContent ch={value as Character} onOpen={openFrom} onChange={changed} sound={sound} />
            ) : (
              <WordContent w={value as Word} onOpen={openFrom} onChange={changed} />
            )}
          </div>
        </Kept.Provider>
      )}
    </PeekFrame>
  )
}

/** The line under the panel's title: "97 words", at its right end "Show 3 hidden" while some are; in the hidden view their
 *  number. */
function WordsLine({ data, hidden, onHidden }: { data: Suggested; hidden: boolean; onHidden: () => void }) {
  if (hidden) return <>{plural(data.hidden.length, 'word')}</>
  return (
    <>
      <span>{plural(data.total, 'word')}</span>
      {data.hidden.length > 0 && (
        <>
          {' '}
          <HiddenLink n={data.hidden.length} onOpen={onHidden} />
        </>
      )}
    </>
  )
}

type Drawn = { item: PeekItem; value: Shown }
const keyOf = (it: PeekItem) => `${it.kind}${it.id}`
/** What the change from one item to another leaves alone: `kept`, the headings both have; `level`, the same row over the card.
 *  `whole`: to or from a list, everything changes. */
interface Fade {
  kept: string[]
  level: boolean
  whole: boolean
}
const NONE: string[] = []
const Kept = createContext<string[]>(NONE)

/** The headings of an item's sections (the contents below draw them in this order). */
function headingsOf({ item, value }: Drawn, L: Labels): string[] {
  const c = value as Character & MissingDetail
  const other = c.other_readings?.length ? ['Other readings'] : []
  return item.kind === 'character'
    ? ['Memory', ...(c.scene ? [L.t('scene')] : []), 'Status', ...other, L.t('words')]
    : item.kind === 'hsk'
      ? [...other, 'Words it unlocks']
      : item.kind === 'word'
        ? ['Characters', 'Status']
        : NONE
}
const isList = (it: PeekItem) => isDay(it) || it.kind === 'suggestions'
const levelOf = ({ item, value }: Drawn) => {
  const v = value as Character & MissingDetail
  return `${item.kind === 'hsk' ? `${v.added}` : v.level} ${item.kind === 'word' ? '' : v.hsk}`
}
const fadeOf = (a: Drawn, b: Drawn, L: Labels): Fade => {
  const whole = isList(a.item) || isList(b.item),
    next = headingsOf(b, L)
  return { whole, kept: whole ? NONE : headingsOf(a, L).filter((h) => next.includes(h)), level: !whole && levelOf(a) === levelOf(b) }
}

/** Runs `then` when the fades going on in `root` have been drawn to their end. They end by their own clock, which starts with the first
 *  frame that draws them: on a busy computer later than a timer set beside them, and the old text was cut off half faded. `ms`: how
 *  long they take, for where the browser cannot be asked. Gives back what calls it off. */
function afterFades(root: HTMLElement | null, ms: number, then: () => void) {
  let live = true,
    timer = 0
  let frame = requestAnimationFrame(() => {
    if (!root?.getAnimations) {
      timer = window.setTimeout(then, ms)
      return
    }
    const fades = root
      .getAnimations({ subtree: true })
      .filter((a) => (a as CSSTransition).transitionProperty === 'opacity' || (a as CSSAnimation).animationName === 'peek-in')
    const end = () => {
      if (live)
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(then)
        })
    } // the last frame drawn too
    Promise.all(fades.map((a) => a.finished)).then(end, end)
  })
  return () => {
    live = false
    cancelAnimationFrame(frame)
    window.clearTimeout(timer)
  }
}

/** What the panel draws: `ready` (the chosen item, once its data is here), but the item before it stays, still, until then. Then its
 *  texts fade out and only after them the new ones in, never two over each other (index.css .is-out, .is-in); the frame of the card,
 *  the stroke box and the headings both have stay. Chosen another one meanwhile: only the last one is drawn. */
function useDrawn(ready: Drawn | null, broken: boolean, L: Labels, root: RefObject<HTMLElement | null>) {
  const [drawn, setDrawn] = useState<Drawn | null>(ready)
  const [into, setInto] = useState<Fade | null>(null)
  const other = !!ready && !!drawn && !sameItem(ready.item, drawn.item)
  useLayoutEffect(() => {
    if (broken) {
      setDrawn(null)
      return
    }
    if (!ready) return
    if (!drawn || !other) {
      setDrawn(ready)
      return
    } // the same item with new data
    if (prefersReducedMotion()) {
      setInto(null)
      setDrawn(ready)
      return
    }
    return afterFades(root.current, MOTION.peekOut, () => {
      setInto(fadeOf(drawn, ready, L))
      setDrawn(ready)
    })
  }, [broken, ready?.value, ready && keyOf(ready.item), drawn && keyOf(drawn.item)]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (into) return afterFades(root.current, MOTION.peekIn, () => setInto(null))
  }, [into]) // eslint-disable-line react-hooks/exhaustive-deps
  const view = broken ? null : drawn && (other || !ready) ? drawn : ready
  return { view, out: other, fade: other ? fadeOf(drawn!, ready!, L) : into }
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
    const pop = () => {
      if (!panelEntry()) close.current()
    }
    window.addEventListener('popstate', pop)
    return () => {
      window.removeEventListener('popstate', pop)
      panelsOpen--
      window.setTimeout(() => {
        if (panelsOpen === 0 && panelEntry()) window.history.back()
      }, 0)
    }
  }, [on])
}

/** The panel's frame: Edit on the left, Close on the right (its tooltip names Esc), a hairline under them; then a muted
 *  line 12 px above the card (which names the item): its level and its HSK level. Esc closes, E edits. Closed, the focus goes back
 *  to what opened it (a row, a forecast bar), unless the user has put it somewhere else meanwhile. On a phone it
 *  covers the screen and comes in from the right: a back arrow on the left, Edit on the right (usePanelEntry). */
export function PeekFrame({
  title,
  onClose,
  editHref,
  children,
  bodyRef,
  level,
  hsk,
  heading,
  back,
  ready = true,
  status,
  action,
  swap = '',
}: {
  title: string
  onClose: () => void
  editHref?: string
  children: ReactNode
  bodyRef?: React.Ref<HTMLDivElement>
  level?: number | null
  /** a character's HSK level (null: in none) */ hsk?: number | null
  heading?: ReactNode
  /** the classes of a change from one item to another (useDrawn) */
  swap?: string
  /** in place of the level, over the card ("Not added yet") */
  status?: string
  /** in place of Edit: the header's one action ("Add character") */
  action?: ReactNode
  /** the day it was opened from: an arrow at the left goes back to it */
  back?: { label: string; run: () => void }
  /** its content is there: until then it waits off screen, so it never slides in empty */
  ready?: boolean
}) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (editHref && matches(e, 'peekEdit')) {
        e.preventDefault()
        navigate(editHref)
      }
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
      <aside
        ref={root}
        className={`peek${leaving ? ' is-leaving' : ''}`}
        aria-label={title}
        style={phone ? undefined : { width: PEEK_WIDTH }}
        inert={leaving || undefined}
      >
        {phone ? (
          <div className={`peek-bar${heading ? ' has-heading' : ''}`}>
            <button type="button" className="btn ghost icon-btn peek-back" aria-label={back ? `Back to ${back.label}` : 'Back'} onClick={back?.run ?? onClose}>
              <BackIcon />
            </button>
            {!editHref && !action && heading}
            <span className="spacer" />
            {action}
            {editHref && (
              <a className="btn peek-edit" href={`#${editHref}`}>
                <Icon name="edit" size={14} />
                Edit
              </a>
            )}
          </div>
        ) : (
          <div className={`peek-bar${heading ? ' has-heading' : ''}`}>
            {back && (
              <TipButton className="btn ghost icon-btn peek-to-day" aria-label={`Back to ${back.label}`} tip={back.label} onClick={back.run}>
                <BackIcon />
              </TipButton>
            )}
            {editHref ? (
              <a className="btn peek-edit" href={`#${editHref}`} aria-keyshortcuts="E">
                <Icon name="edit" size={14} />
                <span className="key-label">Edit</span>
                <kbd>E</kbd>
              </a>
            ) : (
              (action ?? heading)
            )}
            <span className="spacer" />
            <TipButton className="btn ghost icon-btn peek-close" aria-label="Close the preview" tip={CLOSE_TITLE} aria-keyshortcuts="Escape" onClick={onClose}>
              <Icon name="close" />
            </TipButton>
          </div>
        )}
        <div className={`peek-body${swap ? ` ${swap}` : ''}`} ref={bodyRef}>
          {(level != null || status) && <LevelLine level={level ?? 0} label={status} hsk={hsk} />}
          {children}
        </div>
      </aside>
    </>,
    document.body,
  )
}

type Sound = { playing: string | null; toggle: (key: string, url: string | null | undefined) => void }

function Section({ title, scene, children }: { title: string; scene?: boolean; children: ReactNode }) {
  const kept = useContext(Kept).includes(title)
  return (
    <section className={`peek-section${scene ? ' is-scene' : ''}`} aria-label={title}>
      <h3 className={kept ? 'is-kept' : undefined}>{title}</h3>
      {children}
    </section>
  )
}

function CharacterContent({ ch, onOpen, onChange, sound }: { ch: Character; onChange: () => void; onOpen: (it: PeekItem) => void; sound: Sound }) {
  const L = useLabels()
  const strokes = useRef<GifHandle>(null)
  const phone = useMedia(PHONE) // a phone's panel is one column, the stroke box 240 px
  const url = ch.audio[0]?.url ?? null
  const playing = sound.playing === `c${ch.id}`
  const order = ['scene_read', 'scene_write']
  return (
    <>
      <div className="peek-card">
        <div className="peek-visual">
          <GlyphSlot key={ch.id} glyph={ch.hanzi} mode="animate" gif={ch.stroke_gif_url} ref={strokes} size={phone ? 240 : 160} />
        </div>
        <div className="peek-text">
          <Tipped as="div" className="peek-main" tip={whenCut()}>
            {ch.keyword ?? <span className="muted">no keyword</span>}
          </Tipped>
          <div className="peek-sub">{ch.pinyin ?? ''}</div>
          <div className="peek-actions">
            {url ? (
              <TipButton
                className={`btn small${playing ? ' on' : ''}`}
                aria-pressed={playing}
                tip={playing ? 'Stop (P)' : 'Play audio (P)'}
                describe
                onClick={() => sound.toggle(`c${ch.id}`, url)}
              >
                <IconSwap id={playing ? 'stop' : 'audio'}>
                  <Icon name={playing ? 'stop' : 'audio'} size={14} />
                </IconSwap>
                {playing ? 'Stop' : 'Audio'}
              </TipButton>
            ) : (
              <AddFile id={ch.id} title={itemTitle(ch.hanzi, ch.pinyin)} kind="audio" onAdded={onChange} />
            )}
            <TipButton className="btn small" onClick={() => strokes.current?.restart()} tip="Replay the stroke order" describe>
              <Icon name="replay" size={14} />
              Replay
            </TipButton>
          </div>
        </div>
      </div>
      <Section title="Memory">
        <MemoryGrid ch={ch} />
      </Section>
      {ch.scene && (
        <Section title={L.t('scene')} scene>
          <div className="scene-read">
            <SceneText text={ch.scene} />
          </div>
        </Section>
      )}
      <Section title="Status">
        <CardRows
          cards={[...ch.cards].filter((c) => order.includes(c.kind)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))}
          of={ch.hanzi}
          onChange={onChange}
        />
      </Section>
      {!!ch.other_readings?.length && (
        <Section title="Other readings">
          <OtherReadings readings={ch.other_readings} onWord={(id) => onOpen({ kind: 'word', id })} />
        </Section>
      )}
      <Section title={L.t('words')}>
        {ch.words?.length ? (
          <ul className="plain-list peek-rows">
            {ch.words.map((w) => (
              <li key={w.id}>
                <button type="button" className="peek-row" onClick={() => onOpen({ kind: 'word', id: w.id })}>
                  <RowHanzi text={w.text} />
                  <span className="peek-row-text">
                    <span>{w.meaning}</span>
                    <span className="muted">{w.pinyin}</span>
                  </span>
                  {w.status && <StatusChip status={w.status} label={statusText(w.status)} />}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted tiny">
            No {L.lc('words')} use {ch.hanzi} yet.
          </p>
        )}
      </Section>
    </>
  )
}

/** The words a missing character unlocks: 10, then "Show all 14" for the rest, in place, when it hides at least 4. */
const UNLOCKS_SHOWN = 10
const HIDDEN_MIN = 4
function Unlocks({ all: words }: { all: MissingDetail['words'] }) {
  const [all, setAll] = useState(words.length < UNLOCKS_SHOWN + HIDDEN_MIN)
  const list = useRef<HTMLUListElement>(null)
  // the button goes: the focus is on the first new row, and nothing scrolls
  const show = () => {
    flushSync(() => setAll(true))
    ;(list.current?.children[UNLOCKS_SHOWN] as HTMLElement | undefined)?.focus({ preventScroll: true })
  }
  return (
    <>
      <ul className="plain-list peek-rows" ref={list}>
        {(all ? words : words.slice(0, UNLOCKS_SHOWN)).map((w, i) => (
          <li key={w.text} tabIndex={i === UNLOCKS_SHOWN ? -1 : undefined}>
            <div className="peek-row is-static">
              <RowHanzi text={w.text} />
              <span className="peek-row-text">
                <span>{w.meaning || <span className="muted">No meaning in the dictionary</span>}</span>
                <span className="muted">{w.pinyin}</span>
              </span>
              <span className="muted tiny">{hskLabel(w.hsk)}</span>
            </div>
          </li>
        ))}
      </ul>
      {!all && (
        <button type="button" className="btn small ghost peek-more" onClick={show}>
          Show all {formatNumber(words.length)}
        </button>
      )}
    </>
  )
}

/** A character from the HSK lists not added yet: its card as an added one's (CharacterContent), its main reading's
 *  meaning first (the first two in the heading, the rest muted under the pinyin), then its other common readings. */
function MissingContent({ d, sound, onOpen }: { d: MissingDetail; sound: Sound; onOpen: (it: PeekItem) => void }) {
  const strokes = useRef<GifHandle>(null)
  const phone = useMedia(PHONE)
  const first = d.readings[0]
  const parts = meaningParts(first?.meaning ?? '')
  const url = first?.audio_url ?? null
  const playing = sound.playing === `h${d.hanzi}`
  return (
    <>
      <div className="peek-card">
        <div className="peek-visual">
          <GlyphSlot key={d.hanzi} glyph={d.hanzi} mode="animate" ref={strokes} size={phone ? 240 : 160} />
        </div>
        <div className="peek-text">
          <Tipped as="div" className="peek-main" tip={first && first.meaning !== parts.join('; ') ? first.meaning : whenCut()}>
            {parts.length ? parts.slice(0, 2).join('; ') : <span className="muted">{NO_MEANING}</span>}
          </Tipped>
          {first && <div className="peek-sub">{first.pinyin}</div>}
          {parts.length > 2 && <p className="peek-rest">{parts.slice(2).join('; ')}</p>}
          <div className="peek-actions">
            {url && (
              <TipButton
                className={`btn small${playing ? ' on' : ''}`}
                aria-pressed={playing}
                tip={playing ? 'Stop the audio' : 'Play audio'}
                describe
                onClick={() => sound.toggle(`h${d.hanzi}`, url)}
              >
                <IconSwap id={playing ? 'stop' : 'audio'}>
                  <Icon name={playing ? 'stop' : 'audio'} size={14} />
                </IconSwap>
                {playing ? 'Stop' : 'Audio'}
              </TipButton>
            )}
            <TipButton className="btn small" onClick={() => strokes.current?.restart()} tip="Replay the stroke order" describe>
              <Icon name="replay" size={14} />
              Replay
            </TipButton>
          </div>
        </div>
      </div>
      {!!d.other_readings?.length && (
        <Section title="Other readings">
          <OtherReadings readings={d.other_readings} onWord={(id) => onOpen({ kind: 'word', id })} />
        </Section>
      )}
      <Section title="Words it unlocks">
        {d.words.length ? <Unlocks key={d.hanzi} all={d.words} /> : <p className="muted tiny">No HSK words with the characters you know yet</p>}
      </Section>
    </>
  )
}

/** The word's hanzi in the 160 px box: 56 px up to 2 characters, smaller for 3 and 4, so they fit on one line. */
export function wordSize(chars: number): number {
  if (chars <= 2) return 56
  if (chars === 3) return 44
  if (chars === 4) return 34
  return 28
}

function WordContent({ w, onOpen, onChange }: { w: Word; onChange: () => void; onOpen: (it: PeekItem) => void }) {
  return (
    <>
      <div className="peek-card">
        <div className="peek-visual peek-word-box">
          <span className="peek-word-big" lang="zh-CN" style={{ '--word-size': `${wordSize([...w.text].length)}px` } as CSSProperties}>
            {w.text}
          </span>
        </div>
        <div className="peek-text">
          <Tipped as="div" className="peek-main peek-meaning" tip={whenCut()}>
            {w.meaning}
          </Tipped>
          <div className="peek-sub">{w.pinyin}</div>
          {/* words have no recordings (yet): the Audio button would go here, its bottom on the box's bottom */}
        </div>
      </div>
      <Section title="Characters">
        <ul className="plain-list peek-rows">
          {w.chars.map((c, i) => (
            <li key={i}>
              {c.character_id ? (
                <button type="button" className="peek-row" onClick={() => onOpen({ kind: 'character', id: c.character_id! })}>
                  <RowHanzi text={c.hanzi} />
                  <span className="peek-row-text">
                    <span>{(c.reading ? c.reading_meaning : c.keyword) || <span className="muted">no keyword</span>}</span>
                    <span className="muted">{c.reading ?? c.pinyin}</span>
                  </span>
                  {c.status && <StatusChip status={c.status} label={statusText(c.status)} />}
                </button>
              ) : (
                <div className="peek-row is-missing">
                  <span className="peek-row-hanzi muted" lang="zh-CN">
                    {c.hanzi}
                  </span>
                  <span className="peek-row-text muted">Not added yet</span>
                </div>
              )}
            </li>
          ))}
        </ul>
        <ReadHere chars={w.chars} />
      </Section>
      <Section title="Status">
        {w.locked && w.reason && <p className="muted tiny peek-note">{w.reason}</p>}
        {w.card ? (
          <CardRows cards={[{ kind: 'word_read', status: w.status, ...w.card } satisfies CardRow]} of={w.text} onChange={onChange} />
        ) : (
          <p className="muted tiny">The card is created once nothing is missing.</p>
        )}
      </Section>
    </>
  )
}
