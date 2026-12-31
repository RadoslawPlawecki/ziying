/* requestAnimationFrame for the tests, one timer a frame. jsdom counts the frames asked for and runs them on one interval: made while a
   test has fake timers, that interval goes with them, the count never comes down, and no later test of the file gets a frame. Here
   only that one frame is lost; fake timers move the frames asked for while they are on. First import of testSetup.ts, as Motion keeps
   the one it finds. These timers are Node's, not the page's: they would outlive it, so a file that ends takes its frames along (`endFrames`). */
const waiting = new Map<number, ReturnType<typeof setTimeout>>()
let last = 0,
  ended = false

window.requestAnimationFrame = (run) => {
  const id = ++last
  if (ended) return id
  waiting.set(
    id,
    setTimeout(() => {
      waiting.delete(id)
      run(performance.now())
    }, 16),
  )
  return id
}
window.cancelAnimationFrame = (id) => {
  clearTimeout(waiting.get(id))
  waiting.delete(id)
}

/** After the last test of a file: no frame may run once the page is gone ("document is not defined", now and then, on a slow computer). */
export function endFrames() {
  ended = true
  for (const timer of waiting.values()) clearTimeout(timer)
  waiting.clear()
}
