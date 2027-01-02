/* Where a failure is said: in the page that started it while that is open, else in a toast that names what was not done. */
import { useStillOpen } from '../entry'
import type { ToastText } from '../toastText'
import { showToast } from './Toast'

/** `here`: shows the reason in the page. Take the answer before waiting for the server: it belongs to the page open then. */
export function useSayFailed(here: (why: string) => void): (e: unknown, toast: (why: string) => ToastText) => void {
  const stillOpen = useStillOpen()
  return (e, toast) => {
    const why = (e as Error).message
    if (stillOpen()) here(why)
    else showToast({ kind: 'error', text: toast(why) })
  }
}
