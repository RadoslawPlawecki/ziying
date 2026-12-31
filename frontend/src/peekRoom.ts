/* Room for the peek panel (Peek.tsx) at 1280 px and wider: the page's column narrows by the panel's width while the
   panel slides in, and widens again while it slides out, on the panel's own timing (200 ms in, 160 ms out, the
   move curve). Narrower, the panel lies over the page, behind a light scrim, and nothing on the page moves.
   - The Dashboard's tiles (.dtile) move and resize to their new boxes (Motion drives a FLIP: each tile is
     transformed from where it was seen to where it is laid out). Their content is never stretched (it is scaled
     back by the inverse) and never sticks out: it takes the narrower width when the tiles start to shrink and the
     wider one when they have grown, so text re-wraps once; a tile still smaller than its content uncovers it as it
     grows (clipped at its moving edge, only while it moves).
   - Other pages (the lists) narrow at the start and widen at the end, where the panel covers the change.
   - Opened again while closing (or the other way round), the tiles go on from where they are seen.
   - The element that opened the panel (the last one pressed or focused in <main>) stays where it is on screen: the
     page scrolls with it, every frame, as the column narrows or widens and its content re-wraps.
   Reduced motion: the column changes at once (the scroll kept too). */
import { animate } from 'motion/react'
import { useLayoutEffect } from 'react'
import { EASE_IN_OUT, MOTION, prefersReducedMotion, tween } from './motion'

/** From this width the panel pushes the page; under it, it lies over the page. */
export const PUSH = '(min-width: 1280px)'
/** On .app: the shell's panel column takes the panel's width (index.css). An attribute, not a class: React rewrites
 *  .app's className whenever the sidebar folds or a review starts, and would take a class away. */
const ROOM = 'data-peek-room'
const TILES = 'main .dtile'

interface Box {
  x: number
  y: number
  w: number
  h: number
}
interface Tile {
  el: HTMLElement
  from: Box
  to: Box | null
  inner: { el: HTMLElement; dx: number; dy: number }[]
  radius: number
}

let run: { stop: () => void } | null = null
let tiles: Tile[] = []

/** The page's last pressed or focused element, the one to keep in place. */
let anchor: Element | null = null
if (typeof document !== 'undefined') {
  const mark = (e: Event) => {
    if (e.target instanceof Element && e.target.closest('main')) anchor = e.target
  }
  document.addEventListener('pointerdown', mark, true)
  document.addEventListener('focusin', mark, true)
}
/** Keeps the anchor at its screen height: <main> scrolls to where its place in the page has moved, once that is a
 *  whole pixel or more away. Its place wobbles by less while the tiles reshape; following that would make every tile
 *  jitter. */
const KEEP_PX = 1
function keeper(): () => void {
  const el = anchor?.isConnected ? anchor : null
  const main = document.querySelector<HTMLElement>('.app > main')
  if (!el || !main) return () => {}
  const from = main.scrollTop
  const at = () => el.getBoundingClientRect().top + main.scrollTop // its place in the page
  const start = at()
  return () => {
    const y = from + at() - start
    if (Math.abs(y - main.scrollTop) >= KEEP_PX) main.scrollTop = Math.round(y)
  }
}

const app = () => document.querySelector<HTMLElement>('.app')
const roomOn = () => !!app()?.hasAttribute(ROOM)
/** Parts that lay themselves out from a measured width and must do so in the same moment as the room changes, before
 *  anything reads the new layout (the moves' end boxes, keeper()): a ResizeObserver would answer a frame too late. */
const shellWatch = new Set<() => void>()
export function watchShell(fn: () => void): () => void {
  shellWatch.add(fn)
  return () => {
    shellWatch.delete(fn)
  }
}
const setRoom = (on: boolean) => {
  const el = app()
  if (!el || el.hasAttribute(ROOM) === on) return
  el.toggleAttribute(ROOM, on)
  for (const fn of shellWatch) fn()
}

/** Where it is seen (a running move included), in the same coordinates. */
function seen(el: HTMLElement): Box {
  const r = el.getBoundingClientRect()
  const op = el.offsetParent as HTMLElement | null
  const p = op?.getBoundingClientRect() ?? { left: 0, top: 0 }
  // in the parent's content (its scroll added), so scrolling while the tiles move (keeper()) does not move them
  return {
    x: r.left - p.left - (op?.clientLeft ?? 0) + (op?.scrollLeft ?? 0),
    y: r.top - p.top - (op?.clientTop ?? 0) + (op?.scrollTop ?? 0),
    w: r.width,
    h: r.height,
  }
}
/** Where it is laid out (its own transform lifted for the reading), to the fraction of a pixel as seen() is: the
 *  tiles of the 12-column grid have fractional boxes, and whole pixels (offsetLeft) would step back at the start. */
function laidOut(el: HTMLElement): Box {
  const t = el.style.transform
  el.style.transform = 'none'
  const b = seen(el)
  el.style.transform = t
  return b
}
const lerp = (a: Box, b: Box, p: number): Box => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, w: a.w + (b.w - a.w) * p, h: a.h + (b.h - a.h) * p })

function clear() {
  for (const t of tiles) {
    for (const k of ['transform', 'transformOrigin', 'borderRadius', 'overflow'] as const) t.el.style[k] = ''
    for (const c of t.inner) {
      c.el.style.transform = ''
      c.el.style.transformOrigin = ''
    }
  }
  tiles = []
}

/** One frame: the tile drawn at `box` while laid out at `now`; its content at its own size. */
function place(t: Tile, now: Box, box: Box) {
  const sx = box.w / (now.w || 1)
  const sy = box.h / (now.h || 1)
  const s = t.el.style
  s.transformOrigin = '0 0'
  s.transform = `translate(${box.x - now.x}px, ${box.y - now.y}px) scale(${sx}, ${sy})`
  if (t.radius) s.borderRadius = `${t.radius / sx}px / ${t.radius / sy}px`
  s.overflow = 'clip'
  for (const c of t.inner) {
    c.el.style.transformOrigin = `${-c.dx}px ${-c.dy}px`
    c.el.style.transform = `scale(${1 / sx}, ${1 / sy})`
  }
}

function move(on: boolean) {
  if (!on && !roomOn() && !run) return
  const els = [...document.querySelectorAll<HTMLElement>(TILES)]
  const from = els.map(seen) // before anything changes: where each tile is seen now
  const keep = keeper()
  run?.stop()
  run = null
  clear()
  if (prefersReducedMotion()) {
    setRoom(on)
    keep()
    return
  }
  // opening: the column takes its new width now; closing: it keeps it until the end (`to`: the boxes it will have)
  let to: (Box | null)[] = els.map(() => null)
  if (on) setRoom(true)
  else {
    setRoom(false)
    to = els.map(laidOut)
    setRoom(true)
  }
  tiles = els.map((el, i) => {
    const r = el.getBoundingClientRect()
    const inner = [...el.children]
      .filter((c): c is HTMLElement => c instanceof HTMLElement)
      .map((c) => {
        const b = c.getBoundingClientRect()
        return { el: c, dx: b.left - r.left, dy: b.top - r.top }
      })
    return { el, from: from[i], to: to[i], inner, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 }
  })
  const frame = (p: number) => {
    for (const t of tiles) {
      const now = laidOut(t.el) // live: a part laid out in code may still change the tile's height
      place(t, now, lerp(t.from, t.to ?? now, p))
    }
    keep()
  }
  frame(0) // this frame already: no frame shows the new layout before the move
  const controls = animate(0, 1, { ...tween(on ? MOTION.move : MOTION.moveOut, EASE_IN_OUT), onUpdate: frame })
  const mine = { stop: () => controls.stop() }
  run = mine
  controls.finished.then(
    () => {
      if (run !== mine) return
      run = null
      clear()
      if (!on) setRoom(false) // the wider column only now: its text re-wraps once, at the end
      keep()
    },
    () => {},
  )
}

/** No room and no move, at once (the panel is gone without its way out, or the page changed). */
function reset() {
  run?.stop()
  run = null
  clear()
  setRoom(false)
}

/** The panel's room: `on` while it is shown (or coming in) at 1280 px and wider. */
export function usePeekRoom(on: boolean) {
  useLayoutEffect(() => {
    move(on)
  }, [on])
  useLayoutEffect(() => reset, [])
}
