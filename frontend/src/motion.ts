/* The motion tokens: every duration, curve, distance and scale the app moves with, in one place. Components that
   move through Motion (the library) take their transitions from the presets below; the CSS-only parts (press
   feedback, tooltips, the sidebar's labels, chevrons) read the CSS variables motionVars() puts on the root.
   - Exits are about 20 % shorter than their entrances; nothing bounces (no spring overshoots).
   - Reduced motion (the system setting): every preset becomes an 80 ms opacity crossfade, with no stagger, rise,
     pulse or slide; the sliding indicators jump; the CSS variables of moves and presses drop to 0. */

/** Curves, as cubic-bezier points. */
export const EASE_OUT = [0, 0, 0.58, 1] as const
export const EASE_IN = [0.42, 0, 1, 1] as const
export const EASE_IN_OUT = [0.42, 0, 0.58, 1] as const

/** Durations in ms, distances in px. */
export const MOTION = {
  /** popover, menu, Select: in and out, scaled from their trigger */
  popIn: 160, popOut: 120, popScale: 0.95,
  /** dialog: in and out, from the centre */
  dialogIn: 200, dialogOut: 160, dialogScale: 0.97,
  /** moves of what is already on screen: sidebar width, peek panel, sheets, indicators, a group's height */
  move: 200, moveOut: 160,
  /** page change: the old and the new page overlap, the new one rising */
  page: 120, pageRise: 4,
  /** Dashboard tiles, their first view in a browser tab only */
  tile: 240, tileRise: 8, tileStagger: 40, tileMax: 8,
  /** what fills inside a tile (bars, the ring), after its tile */
  fill: 400, fillStagger: 30,
  /** list rows, the first render of a list only */
  row: 160, rowStagger: 30, rowMax: 12,
  /** a pressed control */
  press: 100, pressScale: 0.97,
  /** success: once, 1 → 1.03 → 1 with a tint */
  pulse: 300, pulseScale: 1.03,
  /** a field that failed a Create or Save: once, sideways and back */
  shake: 300, shakeX: 4,
  /** an icon replaced by another: a crossfade, the outgoing one blurred */
  icon: 150, iconBlur: 2,
  /** a value replaced by another: both overlap */
  swap: 120,
  tooltip: 100,
  /** every motion under reduced motion */
  reduced: 80,
} as const

export const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

const sec = (ms: number) => ms / 1000
type Ease = readonly [number, number, number, number]
export interface Tween { duration: number; ease: Ease; delay?: number }
export const tween = (ms: number, ease: Ease = EASE_OUT, delayMs = 0): Tween => ({ duration: sec(ms), ease, ...(delayMs ? { delay: sec(delayMs) } : {}) })

/** The 80 ms crossfade every motion becomes under reduced motion. */
export const reducedTween = (): Tween => tween(MOTION.reduced, EASE_IN_OUT)

/** The CSS side of the tokens, written on the root once (main.tsx): `--t-*` durations, `--ease-*` curves. */
export function motionVars(root: HTMLElement = document.documentElement) {
  const still = prefersReducedMotion()
  const bez = (e: Ease) => `cubic-bezier(${e.join(', ')})`
  const vars: Record<string, string> = {
    '--t-move': `${still ? 0 : MOTION.move}ms`,
    '--t-press': `${still ? 0 : MOTION.press}ms`,
    '--t-icon': `${still ? MOTION.reduced : MOTION.icon}ms`,
    '--t-tooltip': `${still ? MOTION.reduced : MOTION.tooltip}ms`,
    '--t-swap': `${still ? MOTION.reduced : MOTION.swap}ms`,
    '--t-pulse': `${MOTION.pulse}ms`,
    '--t-fill': `${still ? 0 : MOTION.fill}ms`,
    '--press-scale': String(still ? 1 : MOTION.pressScale),
    '--icon-blur': `${still ? 0 : MOTION.iconBlur}px`,
    '--ease-out': bez(EASE_OUT),
    '--ease-in': bez(EASE_IN),
    '--ease-move': bez(EASE_IN_OUT),
  }
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
}

/** Watch the system setting: the CSS variables follow it. */
export function installMotionVars() {
  motionVars()
  window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => motionVars())
}

/** Dashboard tiles enter once per browser tab (sessionStorage): true the first time it is asked. */
export function firstInTab(key: string): boolean {
  try {
    if (sessionStorage.getItem(key)) return false
    sessionStorage.setItem(key, '1')
    return true
  } catch {
    return false
  }
}
