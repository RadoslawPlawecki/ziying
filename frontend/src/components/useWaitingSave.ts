/* Save pressed while the form still fills in values for the hanzi or word just typed: it waits for them and then starts by itself. When the
   server does not answer, the waiting ends and the form says so; nothing was sent, and what is typed stays. */
import { useEffect, useRef, useState } from 'react'

/** How long a save waits for an answer that never comes (tests shorten it). */
export const savePatience = { ms: 10_000 }

/** Under the form once the waiting has ended without the values. */
export const NOT_FILLED_IN =
  'Ziying did not answer, so some fields could not be filled in and nothing was saved. What you typed is still here. Fill in the rest yourself, or try Save again.'

export function useWaitingSave<T>({
  ready,
  lost,
  hold = false,
  save,
  giveUp,
}: {
  /** every value is here, or it is known that there is none */
  ready: boolean
  /** a question for them was not answered */
  lost: () => boolean
  /** "Discard changes?" is on screen: the save waits for that too */
  hold?: boolean
  save: (how: T) => void
  giveUp: () => void
}): { waiting: boolean; wait: (how: T) => void } {
  const [waiting, setWaiting] = useState<{ how: T } | null>(null)
  const now = useRef({ save, giveUp, lost })
  now.current = { save, giveUp, lost }
  useEffect(() => {
    if (!waiting || !ready || hold) return
    setWaiting(null)
    if (now.current.lost()) now.current.giveUp()
    else now.current.save(waiting.how)
  }, [waiting, ready, hold])
  useEffect(() => {
    if (!waiting || ready) return
    const t = window.setTimeout(() => {
      setWaiting(null)
      now.current.giveUp()
    }, savePatience.ms)
    return () => window.clearTimeout(t)
  }, [waiting, ready])
  return { waiting: !!waiting, wait: (how) => setWaiting({ how }) }
}
