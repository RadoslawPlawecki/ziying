/* The part of the screen left to the page while a phone's keyboard is up (the visual viewport): its height and top
   as --vvh and --vvt on <html>, for what fills the screen (a phone's edit dialog), and the focused field scrolled
   back into view whenever it changes, so the keyboard never covers it. While a keyboard is up <html> has `data-keyboard`
   and --kb, how much of the window's foot it covers, for what stands at the bottom of the screen (a review's Show answer). */
import { pageScrollTo, pageScrollTop } from './scroll'

const FIELD = 'input, textarea, select, [contenteditable="true"]'
/** Less than this missing at the foot is a browser's own bar, not a keyboard. */
const KEYBOARD_MIN = 120

/** Scrolls the page on so that the review's Show answer, under a high card, shows above the keyboard: as far as the focused field stays in view. */
function showFoot(field: HTMLElement) {
  const foot = field.closest('.review')?.querySelector('.reveal-row')
  if (!foot || !document.documentElement.hasAttribute('data-keyboard')) return
  const vv = window.visualViewport!,
    top = vv.offsetTop + 12
  const by = Math.min(foot.getBoundingClientRect().bottom - vv.offsetTop - vv.height, field.getBoundingClientRect().top - top)
  if (by > 0) pageScrollTo(pageScrollTop() + Math.ceil(by))
}

export function installViewportVars() {
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement
  let shown = 0
  const update = () => {
    root.style.setProperty('--vvh', `${Math.round(vv.height)}px`)
    root.style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`)
    const covered = vv.scale > 1.01 ? 0 : Math.round(window.innerHeight - vv.height - vv.offsetTop) // zoomed in is no keyboard
    const up = vv.scale <= 1.01 && window.innerHeight - vv.height > KEYBOARD_MIN
    root.toggleAttribute('data-keyboard', up)
    root.style.setProperty('--kb', `${up ? Math.max(0, covered) : 0}px`)
    const smaller = vv.height < shown
    shown = vv.height
    const at = document.activeElement
    if (smaller && at instanceof HTMLElement && at.matches(FIELD)) {
      at.scrollIntoView({ block: 'nearest' })
      showFoot(at)
    }
  }
  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
  // the keyboard is up already: another field takes the focus
  document.addEventListener('focusin', (e) => {
    if (e.target instanceof HTMLElement && e.target.matches(FIELD)) showFoot(e.target)
  })
  update()
}
