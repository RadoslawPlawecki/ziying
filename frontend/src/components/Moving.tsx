/* Two small moving parts (motion.ts tokens):
   - IconSwap: an icon replaced by another (the mode, play and stop) crossfades over 150 ms, the outgoing one
     blurring by 2 px as it goes (the one place blur is allowed, besides shadows; tests/test_design_rules.py).
   - SlideMark: the chosen option of a segmented control: one mark per `group` that slides from the old option to
     the new one over 200 ms (the move curve, Motion's layoutId). Only there: the sidebar's and the bottom bar's
     current page switches at once. Reduced motion: icons fade over 80 ms, unblurred; marks jump. */
import { AnimatePresence, motion } from 'motion/react'
import { memo, type ReactNode } from 'react'
import { EASE_IN_OUT, MOTION, prefersReducedMotion, tween } from '../motion'

export function IconSwap({ id, children }: { id: string; children: ReactNode }) {
  const still = prefersReducedMotion()
  const t = tween(still ? MOTION.reduced : MOTION.icon, EASE_IN_OUT)
  const blur = `blur(${still ? 0 : MOTION.iconBlur}px)`
  return (
    <span className="icon-swap" aria-hidden="true">
      <AnimatePresence initial={false}>
        <motion.span
          key={id}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: t }}
          exit={{ opacity: 0, filter: ['blur(0px)', blur], transition: t }}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

// memo: a re-render of the control (a setting saved while the mark slides) must not restart the slide from midway
export const SlideMark = memo(function SlideMark({ group, className }: { group: string; className?: string }) {
  const t = prefersReducedMotion() ? { duration: 0 } : tween(MOTION.move, EASE_IN_OUT)
  return <motion.span layoutId={group} className={`slide-mark${className ? ` ${className}` : ''}`} aria-hidden="true" transition={t} />
})
