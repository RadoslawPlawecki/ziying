/* The footer of whatever edits a saved item, a page or a dialog: Delete… on the left, Save with its key on the right.
   `children`: what stands before Save (Cancel in a dialog, Save and add next). A dialog puts EditActions in Modal's footer;
   a page (a word, a character, a place) uses PageFoot, with a divider over it and no Cancel, as its back link does that. */
import type { ReactNode } from 'react'
import { KEY_SUBMIT } from '../keys'

interface Actions {
  /** asks first (DeleteDialog); none: nothing is saved yet */
  onDelete?: () => void
  /** none: the page saves each field by itself. Without `onClick` it submits its form */
  save?: { disabled?: boolean; onClick?: () => void }
  children?: ReactNode
}

export function EditActions({ onDelete, save, children }: Actions) {
  return (
    <>
      {/* always active: for an item in use, the next step says why it cannot go and offers Suspend */}
      {onDelete && (
        <button type="button" className="btn ghost danger-text" onClick={onDelete}>
          Delete…
        </button>
      )}
      <span className="spacer" />
      {children}
      {save && (
        <button
          type={save.onClick ? 'button' : 'submit'}
          className="btn primary"
          disabled={save.disabled}
          onClick={save.onClick}
          aria-keyshortcuts="Control+Enter"
        >
          <span className="key-label">Save</span>
          <kbd aria-hidden="true">{KEY_SUBMIT}</kbd>
        </button>
      )}
    </>
  )
}

export default function PageFoot(actions: Actions) {
  return (
    <div className="page-foot form-save dialog-actions">
      <EditActions {...actions} />
    </div>
  )
}
