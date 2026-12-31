/* The pages of a list in a dialog's footer: "1–8 of 10" and two arrows, on the right (across the footer on a phone). At
   the first or the last page the arrow is greyed out but stays, and keeps the focus. The range is read out on a change.
   Without anything to turn it only keeps its place. */
import { formatNumber } from '../format'
import Icon from './Icon'
import TipButton from './TipButton'

export const pageCount = (total: number, size: number) => Math.max(1, Math.ceil(total / size))

export default function Pager({ page, size, total, onPage }: { /** from 0 */ page: number; size: number; total: number; onPage: (page: number) => void }) {
  const last = pageCount(total, size) - 1
  const from = page * size + 1,
    to = Math.min(total, (page + 1) * size)
  return (
    <div className="pager" style={total === 0 ? { visibility: 'hidden' } : undefined}>
      <span className="pager-range" aria-live="polite">
        {from === to ? formatNumber(from) : `${formatNumber(from)}–${formatNumber(to)}`} of {formatNumber(total)}
      </span>
      <TipButton
        className="btn ghost icon-btn"
        tip="Previous page"
        aria-label="Previous page"
        aria-keyshortcuts="PageUp"
        off={page <= 0}
        onClick={() => onPage(page - 1)}
      >
        <Icon name="chevron-left" />
      </TipButton>
      <TipButton
        className="btn ghost icon-btn"
        tip="Next page"
        aria-label="Next page"
        aria-keyshortcuts="PageDown"
        off={page >= last}
        onClick={() => onPage(page + 1)}
      >
        <Icon name="chevron-right" />
      </TipButton>
    </div>
  )
}
