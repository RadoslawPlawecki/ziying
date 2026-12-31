/* New … on the library pages: the primary button at the right end of the toolbar, and N. On Characters it opens
   the New character page, on the others the create dialog (CreateDialog). */
import { matches } from '../shortcuts'
import { useEffect, useRef } from 'react'
import { awaitingG, typing } from '../keyboard'
import Icon from './Icon'
import { PHONE, useMedia } from './media'

/** N runs the page's New action: not while typing in a field or in a dialog, not right after G. */
export function useNewKey(run: () => void) {
  const latest = useRef(run)
  latest.current = run
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e) || awaitingG()) return
      if (!matches(e, 'listNew')) return
      e.preventDefault()
      latest.current()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
}

/** The page's primary "New …" button with its key cap: a link to a full page (`href`) or an action (`onNew`,
 *  the create dialog); N does the same. */
export function NewButton({ label, href, onNew }: { label: string; href?: string; onNew?: () => void }) {
  useNewKey(() => {
    if (href) window.location.hash = href
    else onNew?.()
  })
  // on a phone a plain icon button beside the page's title, like ⋯ (the Review button stays the only accent circle);
  // only the plus shows, the label stays its name (index.css)
  const phone = useMedia(PHONE)
  const common = { 'aria-keyshortcuts': 'N', className: phone ? 'btn ghost icon-btn toolbar-new' : 'btn primary toolbar-new' }
  const inner = (
    <>
      <Icon name="plus" size={phone ? 20 : 14} />
      <span className="toolbar-new-label key-label">{label}</span>
      <kbd aria-hidden="true">N</kbd>
    </>
  )
  return href ? (
    <a href={href} {...common}>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={onNew} {...common}>
      {inner}
    </button>
  )
}
