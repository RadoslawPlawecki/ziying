/* Whether Ziying's server answers, and trying again until it does. Only while the tab is visible: a hidden tab asks
   nothing, and asks at once when it is shown again. */
import { useEffect, useRef } from 'react'

/** How often a page or a kept answer tries again (tests shorten it). */
export const checking = { ms: 3000 }

/** Does the server answer? Anything but a proxy's "nobody there" counts. */
export async function isUp(): Promise<boolean> {
  try {
    return !isGateway((await fetch('/api/about', { cache: 'no-store', signal: AbortSignal.timeout(5000) })).status)
  } catch {
    return false
  }
}
/** 502 to 504: something in front of the server (a proxy) found nobody there. */
export const isGateway = (status: number) => status >= 502 && status <= 504

export interface Trying {
  now: () => void
  stop: () => void
}

/** Runs `run` every checking.ms until it answers true, one at a time. `now()`: at once ("Try again"). */
export function keepTrying(run: () => Promise<boolean>): Trying {
  let timer = 0
  let busy = false
  let stopped = false
  const arm = () => {
    window.clearTimeout(timer)
    if (!stopped && !document.hidden) timer = window.setTimeout(now, checking.ms)
  }
  const now = () => {
    if (busy || stopped) return
    busy = true
    window.clearTimeout(timer)
    run()
      .catch(() => false)
      .then((done) => {
        busy = false
        if (done) stop()
        else arm()
      })
  }
  const seen = () => {
    if (document.hidden) window.clearTimeout(timer)
    else now()
  }
  const stop = () => {
    stopped = true
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', seen)
  }
  document.addEventListener('visibilitychange', seen)
  arm()
  return { now, stop }
}

/** keepTrying() while `active`; answers "try now". */
export function useKeepTrying(active: boolean, run: () => Promise<boolean>): () => void {
  const latest = useRef(run)
  latest.current = run
  const trying = useRef<Trying | null>(null)
  useEffect(() => {
    if (!active) return
    const t = keepTrying(() => latest.current())
    trying.current = t
    return () => {
      t.stop()
      trying.current = null
    }
  }, [active])
  return () => trying.current?.now()
}

/** Sent when the server answers again: what the shell shows (counts, settings) is asked for once more. */
export const BACK = 'ziying:back'
