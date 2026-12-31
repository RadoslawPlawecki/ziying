/* A sheet: a dialog standing at the bottom of a phone's screen on the bottom bar, with a handle and a header to swipe
   it down by (DialogFrame: Esc closes, Tab stays inside, the focus goes back to what opened it). A library
   list's Filter and Display. */
import type { ReactNode } from 'react'
import { DialogFrame } from './DialogFrame'
import Icon from './Icon'
import TipButton from './TipButton'
import { CLOSE_TITLE } from '../shortcuts'

export default function Sheet({ label, onClose, className, children }: { label: string; onClose: () => void; className?: string; children: ReactNode }) {
  return (
    <DialogFrame label={label} onClose={onClose} className={`sheet${className ? ` ${className}` : ''}`} backdrop="sheet-backdrop" swipe=".sheet-grab">
      <div className="sheet-handle sheet-grab" aria-hidden="true" />
      <div className="sheet-head sheet-grab">
        <h2>{label}</h2>
        <TipButton className="btn ghost icon-btn sheet-close" aria-label="Close" tip={CLOSE_TITLE} aria-keyshortcuts="Escape" onClick={onClose}>
          <Icon name="close" />
        </TipButton>
      </div>
      <div className="sheet-rows">{children}</div>
    </DialogFrame>
  )
}
