/* Two views of one list taking each other's place as a whole (Characters: Added and Missing): the old one fades out while the new
   one fades in and rises 4 px, both from the same moment and in the same place, so the area is never blank. Under it nothing moves:
   the page is not scrolled, except to bring the start of the new view under a toolbar it was scrolled behind, and a
   shorter view keeps the room that scroll position needs. */
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { EASE_OUT, EASE_SETTLE, MOTION, prefersReducedMotion, tween } from '../motion'
import { pageScrollTo, pageScrollTop, scroller } from '../scroll'

function View({ children }: { children: ReactNode }) {
  const here = useIsPresent()
  return (
    <motion.div
      className="view"
      inert={!here || undefined}
      initial={{ opacity: 0, y: MOTION.viewRise }}
      animate={{ opacity: 1, y: 0, transition: { opacity: tween(MOTION.viewIn, EASE_OUT), y: tween(MOTION.viewMove, EASE_SETTLE) } }}
      exit={{ opacity: 0, transition: tween(MOTION.viewOut, EASE_OUT) }}
    >
      {children}
    </motion.div>
  )
}

/** `id`: which view `children` is; null while there is none yet. */
export default function ViewSwap({ id, children }: { id: string | null; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const before = useRef(id)
  useLayoutEffect(() => {
    const el = root.current,
      was = before.current
    before.current = id
    if (!el || was === null || was === id) return
    const bar = el.parentElement?.querySelector('.list-toolbar')
    const behind = bar ? bar.getBoundingClientRect().bottom - el.getBoundingClientRect().top : 0
    if (behind > 0) pageScrollTo(pageScrollTop() - behind)
    const bottom = scroller()?.getBoundingClientRect().bottom ?? window.innerHeight
    el.style.minHeight = pageScrollTop() > 0 ? `${Math.max(0, Math.ceil(bottom - el.getBoundingClientRect().top))}px` : ''
  }, [id])
  return (
    <div ref={root} className="view-swap">
      {prefersReducedMotion() ? (
        id !== null && (
          <div key={id} className="view">
            {children}
          </div>
        )
      ) : (
        <AnimatePresence initial={false}>{id !== null && <View key={id}>{children}</View>}</AnimatePresence>
      )}
    </div>
  )
}
