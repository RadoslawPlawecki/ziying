/* The shared layout of a review card, used by every card type on both sides.

   - CardLayout: the centred card (max 720 px); the prompt side and the answer side render into the
     same container and the same header, so revealing the answer never moves what was visible.
   - CharHeader: a glyph slot (128 px, 96 px on narrow screens) and a text column, centred on each
     other. Every line of the text column is rendered on both sides (as a hint or reserved space on
     the prompt side), so the column keeps its height when the answer is revealed.
   - GlyphSlot: the static character on the prompt side; on the answer side the stroke animation in
     the same place (Hanzi Writer, local stroke data, theme colours), holding the full character at
     the end. Without stroke data it shows the stored GIF in the same frame, else the character.
   - LabelHeader: guest and place cards ("zh-" big + category, then the question or the name).
   - UsedIn: "Used in" as a grid of chips, 12 shown before "Show all". */
import HanziWriter from 'hanzi-writer'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { plural } from '../format'
import { prefersReducedMotion } from '../motion'
import { strokeDataUrl } from '../strokes'
import { useSettings } from '../settings'
import { recolour, useThemeKey, writerColours } from '../theme/css'
import Icon from './Icon'
import GifPlayer, { type GifHandle } from './GifPlayer'
import { Tipped, whenCut } from './TipButton'

// ------------------------------------------------------------------------ card
export function CardLayout({ kind, children }: { kind: string; children: ReactNode }) {
  return (
    <section className={`card-layout card-${kind}`} aria-label="Card">
      {children}
    </section>
  )
}

// ------------------------------------------------------------------------ header lines
/** One line of a header's text column: shown, shown as a muted hint (prompt side), or reserved. */
export interface Line {
  text?: ReactNode
  hint?: boolean
  reserve?: boolean
  small?: boolean
}

function TextLine({ line, className }: { line?: Line; className: string }) {
  if (!line) return null
  if (line.reserve)
    return (
      <div className={`${className} reserved`} aria-hidden="true">
        &nbsp;
      </div>
    )
  return (
    <Tipped as="div" className={`${className}${line.hint ? ' hint' : ''}${line.small ? ' small' : ''}`} tip={whenCut()}>
      {line.text}
    </Tipped>
  )
}

/** Glyph slot (or a word) beside a text column: title (keyword or meaning), sub (pinyin), meta. */
export function CharHeader({ slot, title, sub, meta }: { slot: ReactNode; title: Line; sub?: Line; meta?: Line }) {
  return (
    <div className="char-header">
      {slot}
      <div className="char-text">
        <TextLine line={title} className="ch-title" />
        <TextLine line={sub} className="ch-sub" />
        <TextLine line={meta} className="ch-meta" />
      </div>
    </div>
  )
}

/** An answer's pinyin with its Play button; no `onPlay`: there is no recording. `keys`: with the key's cap. */
export function PinyinLine({ pinyin, onPlay, keys = true }: { pinyin: string; onPlay?: () => void; keys?: boolean }) {
  return (
    <>
      <span>{pinyin}</span>
      {onPlay && (
        <button type="button" className="btn small ghost play" onClick={onPlay} aria-label="Play the pronunciation">
          <Icon name="play" /> <span className="key-label">Play</span>
          {keys && (
            <>
              {' '}
              <kbd>P</kbd>
            </>
          )}
        </button>
      )}
    </>
  )
}

/** Guest and place cards: the key ("zh-", the big line: it is what is answered) with the category badge,
 *  then the name, or on the prompt side the question as a small hint. */
export function LabelHeader({ label, badge, name }: { label: ReactNode; badge?: ReactNode; name: Line }) {
  return (
    <div className="label-header">
      <div className="lh-top">
        <span className="lh-label">{label}</span>
        {badge && <span className="pill lh-badge">{badge}</span>}
      </div>
      <TextLine line={name} className="lh-name" />
    </div>
  )
}

// ------------------------------------------------------------------------ glyph slot
const NARROW = '(max-width: 640px)'

/** 128 px, or 96 px under 640 px wide. */
export function useSlotSize() {
  const query = () => (typeof window !== 'undefined' && window.matchMedia?.(NARROW).matches ? 96 : 128)
  const [size, setSize] = useState(query)
  useEffect(() => {
    const m = window.matchMedia?.(NARROW)
    if (!m) return
    const on = () => setSize(query())
    m.addEventListener?.('change', on)
    return () => m.removeEventListener?.('change', on)
  }, [])
  return size
}

const STROKE_PAUSE_MS = 250
const LOOP_PAUSE_MS = 1800
const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms))

function MiGrid() {
  return (
    <svg className="slot-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="50" x2="100" y2="50" />
      <line x1="50" y1="0" x2="50" y2="100" />
      <line x1="0" y1="0" x2="100" y2="100" />
      <line x1="100" y1="0" x2="0" y2="100" />
    </svg>
  )
}

/**
 * The glyph slot. mode 'empty': an empty frame (writing cards before the answer); 'static': the
 * character; 'animate': its stroke order, replayed by a click or Space (through `ref`). Under reduced
 * motion the character is drawn complete, and the strokes play once, only when asked to.
 */
export function GlyphSlot({
  glyph,
  mode,
  gif = null,
  autoplay: wantsAutoplay = true,
  loop: wantsLoop = false,
  ref,
  size: fixedSize,
}: {
  glyph: string | null
  mode: 'empty' | 'static' | 'animate'
  gif?: string | null
  autoplay?: boolean
  loop?: boolean
  ref?: Ref<GifHandle>
  /** a fixed size in px (default: 128, 96 on narrow windows) */
  size?: number
}) {
  const still = prefersReducedMotion()
  const autoplay = wantsAutoplay && !still
  const loop = wantsLoop && !still
  const auto = useSlotSize()
  const size = fixedSize ?? auto
  const [source, setSource] = useState<'strokes' | 'gif' | 'static'>('strokes')
  const host = useRef<HTMLDivElement>(null)
  const writer = useRef<HanziWriter | null>(null)
  const strokes = useRef(0)
  const run = useRef(0) // each play() gets a number; a newer one cancels the older loop
  const gifPlayer = useRef<GifHandle>(null)
  const { appearance, resolvedMode } = useSettings()
  const themeKey = useThemeKey(appearance, resolvedMode)
  useEffect(() => {
    recolour(writer.current, host.current)
  }, [themeKey]) // mid-animation too

  const play = useCallback(async () => {
    const w = writer.current
    if (!w || !strokes.current) return
    const id = ++run.current
    try {
      await w.hideCharacter({ duration: 0 })
      for (let i = 0; i < strokes.current; i++) {
        if (run.current !== id) return
        void w.highlightStroke(i) // the stroke being drawn shows in the accent colour, then settles
        await w.animateStroke(i)
        await sleep(STROKE_PAUSE_MS)
      }
      if (loop && run.current === id) {
        await sleep(LOOP_PAUSE_MS) // hold the full character before the next round
        if (run.current === id) void play()
      }
    } catch {
      /* the writer was removed */
    }
  }, [loop])

  const stop = useCallback(() => {
    run.current++
    // hanzi-writer throws synchronously when its stroke data failed to load (e.g. a component it has no data
    // for), not only through the promise; an uncaught throw here used to block rating the card
    try {
      void writer.current?.showCharacter({ duration: 0 }).catch?.(() => {})
    } catch {
      /* no stroke data: nothing to stop */
    }
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      restart: () => (source === 'gif' ? gifPlayer.current?.restart() : source === 'strokes' ? void play() : undefined),
      stop: () => (source === 'gif' ? gifPlayer.current?.stop() : stop()),
    }),
    [source, play, stop],
  )

  useEffect(() => {
    if (mode !== 'animate' || !glyph || !host.current) return
    setSource('strokes')
    host.current.innerHTML = ''
    strokes.current = 0
    let live = true
    const fallback = () => {
      if (live) setSource(gif ? 'gif' : 'static')
    }
    try {
      const el = host.current
      writer.current = HanziWriter.create(el, glyph, {
        width: size,
        height: size,
        padding: Math.round(size * 0.12),
        renderer: 'svg',
        showCharacter: !autoplay,
        showOutline: true,
        ...writerColours(el),
        radicalColor: null,
        strokeAnimationSpeed: 1.2,
        strokeHighlightSpeed: 1.2,
        delayBetweenStrokes: STROKE_PAUSE_MS,
        charDataLoader: (_c, onLoad, onError) => {
          fetch(strokeDataUrl(glyph))
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no stroke data'))))
            .then((d) => {
              if (!live) return
              if (!Array.isArray(d?.strokes) || !d.strokes.length) throw new Error('no strokes')
              strokes.current = d.strokes.length
              onLoad(d)
              if (autoplay)
                window.setTimeout(() => {
                  if (live) void play()
                }, 0)
            })
            .catch((e) => {
              fallback()
              onError?.(e)
            })
        },
        onLoadCharDataError: () => fallback(),
      })
    } catch {
      fallback()
    }
    return () => {
      live = false
      // oxlint-disable-next-line react-hooks/exhaustive-deps -- the newest number, not the one from the start
      run.current++
      writer.current = null
    }
  }, [mode, glyph, size, gif, autoplay, play])

  const style = { width: size, height: size }
  if (mode === 'empty' || !glyph)
    return (
      <div className="glyph-slot empty" style={style} aria-hidden="true">
        <MiGrid />
      </div>
    )
  if (mode === 'static' || source === 'static')
    return (
      <div className="glyph-slot" style={style}>
        <MiGrid />
        <span className="slot-char" lang="zh-CN" style={{ fontSize: Math.round(size * 0.76) }}>
          {glyph}
        </span>
      </div>
    )
  if (source === 'gif' && gif)
    return (
      <div className="glyph-slot has-gif" style={style}>
        <GifPlayer ref={gifPlayer} src={gif} autoplay={autoplay} loop={loop} size={size - 2} label={`Stroke order of ${glyph}`} />
      </div>
    )
  return (
    <Tipped
      as="div"
      className="glyph-slot animated"
      style={style}
      role="img"
      aria-label={`Stroke order of ${glyph}`}
      tip="Click or press Space to play again"
      describe
      onClick={() => void play()}
    >
      <MiGrid />
      <div ref={host} className="slot-writer" />
    </Tipped>
  )
}

// ------------------------------------------------------------------------ used in
export interface UseChip {
  key: string | number
  href: string
  hanzi: string
  text: ReactNode
  /** what its text does not say; without it, the text itself while it is cut off */ tooltip?: string
  missing?: boolean
  /** its reading in this word */ reading?: string
}

const SHOWN = 12

/** "Used in words, 3 words" with a grid of chips; more than 12 collapse behind "Show all (N)". `noCount` (guest,
 *  place and object cards): the chips only, how many there are is in the item's edit dialog. */
export function UsedIn({
  title,
  count,
  noun,
  nouns,
  chips,
  empty,
  bareCount,
  noCount,
  children,
}: {
  children?: ReactNode
  title: string
  count?: number
  noun: string
  nouns: string
  chips: UseChip[]
  /** what an empty one says; none: it is never shown empty */ empty?: string
  bareCount?: boolean
  noCount?: boolean
}) {
  const [all, setAll] = useState(false)
  const total = count ?? chips.length
  const shown = all ? chips : chips.slice(0, SHOWN)
  return (
    <section className="used-in" aria-label={title}>
      <h3 className="used-in-title count-title">
        {title}
        {!noCount && (
          <>
            {' '}
            <span className="count-chip">{bareCount ? total : plural(total, noun, nouns)}</span>
          </>
        )}
      </h3>
      {total === 0 ? (
        <p className="muted used-in-empty">{empty}</p>
      ) : (
        <>
          <div className={`used-in-grid${chips.some((c) => c.reading) ? ' is-fit' : ''}`}>
            {shown.map((c) => (
              <Tipped as="a" key={c.key} className={`use-chip${c.missing ? ' missing' : ''}`} href={c.href} tip={c.tooltip || whenCut()} describe={!!c.tooltip}>
                <span className="uc-hanzi" lang="zh-CN">
                  {c.hanzi}
                </span>
                {c.reading && <span className="uc-reading">{c.reading}</span>}
                <span className="uc-text">{c.text}</span>
              </Tipped>
            ))}
          </div>
          {!all && chips.length > SHOWN && (
            <button type="button" className="btn small ghost used-in-more" onClick={() => setAll(true)}>
              Show all{!noCount && ` (${chips.length})`}
            </button>
          )}
          {total > chips.length && <p className="tiny muted used-in-more">and {total - chips.length} more</p>}
        </>
      )}
      {children}
    </section>
  )
}
