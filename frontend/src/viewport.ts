/* The part of the screen left to the page while a phone's keyboard is up (the visual viewport): its height and top
   as --vvh and --vvt on <html>, for what fills the screen (a phone's edit dialog), and the focused field scrolled
   back into view whenever it changes, so the keyboard never covers it. */
const FIELD = 'input, textarea, select, [contenteditable="true"]'

export function installViewportVars() {
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement
  let shown = 0
  const update = () => {
    root.style.setProperty('--vvh', `${Math.round(vv.height)}px`)
    root.style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`)
    const smaller = vv.height < shown
    shown = vv.height
    const at = document.activeElement
    if (smaller && at instanceof HTMLElement && at.matches(FIELD)) at.scrollIntoView({ block: 'nearest' })
  }
  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
  update()
}
