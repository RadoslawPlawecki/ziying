/* Touch screens have no hover: the mouse events a browser makes up after a tap are none. `byTouch()`: the last pointer
   was a finger. */
let lastType = ''
if (typeof window !== 'undefined') {
  const note = (e: PointerEvent) => {
    lastType = e.pointerType
  }
  window.addEventListener('pointerover', note, true)
  window.addEventListener('pointerdown', note, true)
}
export const byTouch = () => lastType === 'touch'

/* `movedByKey()`: the focus moves because of a key that moves it (Tab, an arrow), not because a dialog opened or closed. */
let lastKey = ''
if (typeof window !== 'undefined')
  window.addEventListener(
    'keydown',
    (e) => {
      lastKey = e.key
    },
    true,
  )
export const movedByKey = () => lastKey === 'Tab' || lastKey.startsWith('Arrow')
