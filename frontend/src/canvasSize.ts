/* How big a writing card's canvas is: its size of old where the whole card and Show answer fit on the screen, else as much
   smaller as they need. On phones and touch screens the gaps around it give way first (`is-tight`), then the canvas, down to
   200 px; elsewhere the canvas first, down to 220 px, what D's and C's caps over it need, then the gaps. What still does not
   fit scrolls, Show answer after the card (index.css, .reveal-row). Measured on the page as it is laid out, once a card (DrawingArea.tsx): the lines over the
   canvas may wrap. */
import { PHONE } from './components/media'

export const SMALLEST = 220
export const SMALLEST_TOUCH = 200

export interface Fit {
  size: number
  tight: boolean
}

/** The screen's height with the browser's own bars shown (100svh): a phone's keyboard does not change it. */
function smallHeight(): number {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;top:0;height:100svh;visibility:hidden'
  document.body.append(probe)
  const h = probe.offsetHeight
  probe.remove()
  return h || window.innerHeight
}

/** The side of the canvas in `area`, laid out at `size` now, so that Show answer shows without scrolling. */
export function fitCanvas(area: HTMLElement, size: number): Fit {
  const page = area.closest<HTMLElement>('.review'),
    card = area.closest<HTMLElement>('.card-layout')
  const foot = page?.querySelector<HTMLElement>('.reveal-row')
  if (!page || !card || !foot) return { size, tight: false }
  // from the page's own top: neither its scroll position nor its rise as it opens counts
  const over = () =>
    Math.max(
      0,
      card.getBoundingClientRect().bottom -
        page.getBoundingClientRect().top +
        parseFloat(getComputedStyle(foot).marginTop || '0') +
        foot.offsetHeight -
        smallHeight(),
    )
  let by = over()
  const small = window.matchMedia?.(`${PHONE}, (pointer: coarse)`).matches ?? false,
    least = small ? SMALLEST_TOUCH : SMALLEST
  const tight = by > (small ? 0 : size - least)
  if (tight) {
    area.classList.add('is-tight')
    by = over()
    area.classList.remove('is-tight')
  } // React sets it with the size
  return { size: Math.min(size, Math.max(least, Math.floor(size - by))), tight }
}
