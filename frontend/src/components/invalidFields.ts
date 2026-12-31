/* After a failed Create or Save: each invalid field shakes once (±4 px sideways over 300 ms, back where it was;
   none under reduced motion, where the error colour and message say it alone) and the focus goes to the first.
   A field is invalid when its control says so (aria-invalid) or its .field has the .invalid class. */
import { animate } from 'motion/react'
import { EASE_IN_OUT, MOTION, prefersReducedMotion } from '../motion'

const CONTROL = 'input, textarea, [contenteditable="true"], [role="combobox"], .select-btn, button'

/** The invalid fields inside `root`, in document order: the box that shakes and the control that takes the focus. */
export function findInvalid(root: ParentNode): { box: HTMLElement; control: HTMLElement | null }[] {
  const seen = new Set<HTMLElement>()
  const out: { box: HTMLElement; control: HTMLElement | null }[] = []
  for (const el of root.querySelectorAll<HTMLElement>('[aria-invalid="true"], .field.invalid')) {
    const box = el.closest<HTMLElement>('.field') ?? el
    if (seen.has(box)) continue
    seen.add(box)
    const control = el.matches('[aria-invalid="true"]') ? el : box.querySelector<HTMLElement>(`[aria-invalid="true"], ${CONTROL}`)
    out.push({ box, control })
  }
  return out
}

/** Shake every invalid field in `root` once and focus the first; run it after the errors are on screen. */
export function invalidFields(root: ParentNode | null | undefined) {
  if (!root) return
  const found = findInvalid(root)
  if (!found.length) return
  found[0].control?.focus()
  for (const { box } of found) shakeField(box)
}

export function shakeField(box: HTMLElement) {
  if (prefersReducedMotion()) return
  const x = MOTION.shakeX
  animate(box, { x: [0, -x, x, -x / 2, x / 2, 0] }, { duration: MOTION.shake / 1000, ease: [...EASE_IN_OUT] })
}
