/* Opening and closing what comes and goes: popovers, menus, Select lists, dialogs, sheets and the peek panel, on
   Motion (the library) with the tokens of motion.ts.
   - popover, menu, Select (`pop`): 160 ms in (ease-out) from 95 %, scaled from the control that opened them; out
     over 120 ms (ease-in) back towards it
   - dialog (`dialog`): 200 ms in from 97 %, from the centre, 160 ms out; its backdrop fades with it
   - the peek panel (`slide-x`) and sheets (`slide-y`): slide in over 200 ms and out over 160 ms (ease-in-out)
   Each move starts from where the element is: closed while still opening, it goes back from there, and opened
   again while leaving, it turns round. Under reduced motion all of them fade over 80 ms, nothing scales or slides.

   <Presence> keeps showing its last children for as long as their close motion runs, after the parent has
   stopped giving them, and only then unmounts them (Motion's AnimatePresence):
     <Presence>{open && <Modal …/>}</Presence>
   The element that moves calls usePopMotion(ref, …) and adds `is-leaving` while it leaves. */
import { AnimatePresence, animate, useIsPresent, usePresence } from 'motion/react'
import { useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { EASE_IN, EASE_IN_OUT, EASE_OUT, MOTION, prefersReducedMotion, reducedTween, tween } from '../motion'
import { FLOATING, useAnchored, usePopFocus, type Anchoring } from './anchor'

export function Presence({ children }: { children: ReactNode }) {
  return <AnimatePresence>{children}</AnimatePresence>
}

export type PopKind = 'pop' | 'dialog' | 'slide-x' | 'slide-y'

type Values = Record<string, number | string>
/** Where each kind comes from and goes to (its hidden state), and how long. */
function hidden(kind: PopKind): Values {
  if (kind === 'pop') return { opacity: 0, scale: MOTION.popScale }
  if (kind === 'dialog') return { opacity: 0, scale: MOTION.dialogScale }
  return kind === 'slide-x' ? { x: '100%' } : { y: '100%' }
}
const SHOWN: Record<PopKind, Values> = {
  pop: { opacity: 1, scale: 1 },
  dialog: { opacity: 1, scale: 1 },
  'slide-x': { x: '0%' },
  'slide-y': { y: '0%' },
}
/** The hidden state as inline style, for the very first frame (Motion writes its own values from its next frame). */
function holdHidden(el: HTMLElement, v: Values) {
  if (v.opacity != null) el.style.opacity = String(v.opacity)
  const t = [v.x != null && `translateX(${v.x})`, v.y != null && `translateY(${v.y})`, v.scale != null && `scale(${v.scale})`].filter(Boolean)
  if (t.length) el.style.transform = t.join(' ')
}
/** From one state to another, both given: Motion would otherwise start from the value it reads on the element. */
const between = (a: Values, b: Values) => Object.fromEntries(Object.keys(b).map((k) => [k, [a[k], b[k]]])) as Record<string, (number | string)[]>
function timing(kind: PopKind, dir: 'in' | 'out') {
  if (kind === 'pop') return dir === 'in' ? tween(MOTION.popIn, EASE_OUT) : tween(MOTION.popOut, EASE_IN)
  if (kind === 'dialog') return dir === 'in' ? tween(MOTION.dialogIn, EASE_OUT) : tween(MOTION.dialogOut, EASE_IN)
  return tween(dir === 'in' ? MOTION.move : MOTION.moveOut, EASE_IN_OUT)
}

/** For the element that moves (`panel`, inside `root`, which fades as the backdrop when it is another element):
 *  moves it in once it is `ready` (until then it waits where it comes from) and, once it is leaving, moves it out
 *  and only then lets <Presence> unmount it. A `pop` scales from its `anchor`, or else from the control that had
 *  the focus when it opened.
 *  Returns whether it is leaving. */
export function usePopMotion(
  root: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null> = root,
  kind: PopKind = 'pop',
  ready = true,
  anchor?: RefObject<HTMLElement | null>,
): boolean {
  const [isPresent, safeToRemove] = usePresence()
  const leaving = !isPresent
  // the control that opened it: the focused element while it first renders
  const [trigger] = useState(() => (typeof document !== 'undefined' ? document.activeElement : null))
  const shown = useRef(false) // it has started to move in at least once
  const wanted = useRef(isPresent)
  wanted.current = isPresent
  useLayoutEffect(() => {
    const el = panel.current
    const from = anchor?.current ?? trigger
    if (!el || kind !== 'pop' || !(from instanceof HTMLElement) || from === document.body || el.contains(from)) return
    const t = from.getBoundingClientRect()
    const p = el.getBoundingClientRect()
    if (!p.width || !t.width) return
    el.style.transformOrigin = `${Math.round(t.left + t.width / 2 - p.left)}px ${Math.round(t.top + t.height / 2 - p.top)}px`
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = panel.current
    const back = root.current && root.current !== el ? root.current : null
    if (!el) {
      if (!isPresent) safeToRemove?.()
      return
    }
    const still = prefersReducedMotion()
    const from = still ? { opacity: 0 } : hidden(kind)
    const to = still ? { opacity: 1 } : SHOWN[kind]
    const first = isPresent && !shown.current
    if (first) {
      // first in: where it comes from, already this frame (it waits there until ready)
      holdHidden(el, from)
      if (back) back.style.opacity = '0'
      if (!ready) return
    }
    if (isPresent && !ready) return
    shown.current = true
    const t = still ? reducedTween() : timing(kind, isPresent ? 'in' : 'out')
    // the first time in from its hidden state; back in (turned round) or out: from where it is
    const runs = [animate(el, first ? between(from, to) : isPresent ? to : from, t)]
    if (back) runs.push(animate(back, { opacity: first ? [0, 1] : isPresent ? 1 : 0 }, t))
    if (!isPresent) {
      Promise.all(runs.map((r) => r.finished)).then(
        () => {
          if (!wanted.current) safeToRemove?.()
        },
        () => {},
      )
    }
  }, [isPresent, ready]) // eslint-disable-line react-hooks/exhaustive-deps
  return leaving
}

/** A popover, menu or list box with the open and close motion, over the page (a child of <body>) and beside its
 *  control (anchor.ts). `focus`: it takes the focus while open and gives it back to the control. */
export function PopPanel({
  className,
  children,
  anchoring,
  focus = false,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { anchoring: Anchoring; focus?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const present = useIsPresent()
  useAnchored(ref, anchoring, present) // before the motion, which measures where the box is
  const leaving = usePopMotion(ref, ref, 'pop', true, anchoring.anchor)
  usePopFocus(ref, focus ? anchoring.anchor : undefined, leaving)
  return createPortal(
    <div ref={ref} {...rest} {...{ [FLOATING]: '' }} className={`${className ?? ''} pop-anim${leaving ? ' is-leaving' : ''}`} inert={leaving || undefined}>
      {children}
    </div>,
    document.body,
  )
}
