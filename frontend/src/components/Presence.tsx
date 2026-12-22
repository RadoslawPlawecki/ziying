/* Opening and closing popovers, menus and dialogs smoothly. They grow in from 97 % and fade in over 140 ms
   (ease-out) and leave the reverse way over 100 ms (ease-in), scaled from the control that opened them (index.css:
   .pop-anim). Only transform and opacity move, as CSS transitions: closed while still opening, one goes back from
   where it is, and opened again while leaving, it turns round. Under reduced motion they appear and go at once.

   <Presence> keeps showing its last children for as long as their close animation runs, after the parent has
   stopped giving them, and only then unmounts them:
     <Presence>{open && <Modal …/>}</Presence>
   The element that animates calls usePopMotion(ref) and adds `is-leaving` while it leaves. */
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from 'react'

interface Exit { leaving: boolean; done: () => void }
const ExitContext = createContext<Exit>({ leaving: false, done: () => {} })

const given = (c: ReactNode) => c !== null && c !== undefined && c !== false && c !== ''

export function Presence({ children }: { children: ReactNode }) {
  const shown = given(children)
  const last = useRef<ReactNode>(null)
  if (shown) last.current = children
  const [gone, setGone] = useState(!shown)
  if (shown && gone) setGone(false)
  const done = useCallback(() => setGone(true), [])
  if (!shown && gone) return null
  return <ExitContext.Provider value={{ leaving: !shown, done }}>{shown ? children : last.current}</ExitContext.Provider>
}

/** For the element that animates (`root`; `panel` is the part that scales, `root` itself by default):
 *  scales it from the control that had the focus when it opened, and once it is leaving, waits for its close
 *  animations to end before <Presence> unmounts it. Returns whether it is leaving. */
export function usePopMotion(root: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null> = root): boolean {
  const { leaving, done } = useContext(ExitContext)
  // the control that opened it: the focused element while it first renders
  const [trigger] = useState(() => (typeof document !== 'undefined' ? document.activeElement : null))
  useLayoutEffect(() => {
    const el = panel.current
    if (!el || !(trigger instanceof HTMLElement) || trigger === document.body || el.contains(trigger)) return
    const t = trigger.getBoundingClientRect()
    const p = el.getBoundingClientRect()
    if (!p.width || !t.width) return
    el.style.transformOrigin = `${Math.round(t.left + t.width / 2 - p.left)}px ${Math.round(t.top + t.height / 2 - p.top)}px`
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!leaving) return
    let cancelled = false
    const el = root.current
    // what moves it out: its opacity and transform transitions (or a close animation, "-out")
    const exits = el && typeof el.getAnimations === 'function'
      ? el.getAnimations({ subtree: true }).filter((a) => String((a as CSSAnimation).animationName ?? '').endsWith('-out')
        || ['opacity', 'transform'].includes(String((a as CSSTransition).transitionProperty ?? '')))
      : []
    if (!exits.length) { done(); return }
    const finish = () => { if (!cancelled) done() }
    // a close animation cancelled by the browser (the element hidden) also ends it; the timer is only a fallback
    Promise.all(exits.map((a) => a.finished)).then(finish, finish)
    const safety = window.setTimeout(finish, 2000)
    return () => { cancelled = true; window.clearTimeout(safety) }
  }, [leaving, done, root])
  return leaving
}

/** A popover or menu box with the open and close animation. */
export function PopPanel({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null)
  const leaving = usePopMotion(ref)
  return (
    <div ref={ref} {...rest} className={`${className ?? ''} pop-anim${leaving ? ' is-leaving' : ''}`} inert={leaving || undefined}>
      {children}
    </div>
  )
}
