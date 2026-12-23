/* A value that changes in place (Today's numbers after a review): the old and the new one overlap in one grid cell
   and crossfade over 120 ms; never out and then in, and never counting up. The first value shows at once. */
import { AnimatePresence, motion } from 'motion/react'
import { EASE_IN_OUT, MOTION, prefersReducedMotion, tween } from '../motion'

export default function Swap({ value, className }: { value: string; className?: string }) {
  const t = tween(prefersReducedMotion() ? MOTION.reduced : MOTION.swap, EASE_IN_OUT)
  return (
    <span className={`swap${className ? ` ${className}` : ''}`}>
      <AnimatePresence initial={false}>
        <motion.span key={value} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: t }} exit={{ opacity: 0, transition: t }}>
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
