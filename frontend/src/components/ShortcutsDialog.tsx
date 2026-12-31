/* The keyboard shortcuts sheet (? or the palette's "Show keyboard shortcuts"): every shortcut of the registry
   (shortcuts.ts), grouped Navigation, Lists, Review, Dialogs, with the pages' G keys. Not on touch screens. */
import { navItems } from '../nav'
import { useLabels } from '../settings'
import { shortcutSheet } from '../shortcuts'
import { Modal } from './Pickers'

/** A touch screen without a keyboard of its own: no shortcuts sheet, no key caps to learn. */
export function touchOnly(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(hover: none) and (pointer: coarse)').matches
}

export default function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const L = useLabels()
  const groups = shortcutSheet(navItems(L.t))
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} className="shortcuts-dialog">
      <div className="shortcut-groups">
        {groups.map((g) => (
          <section key={g.group} aria-label={g.group}>
            <h3>{g.group}</h3>
            <dl className="shortcut-list">
              {g.rows.map((r) => (
                <div key={`${r.label}${r.caps.join()}`}>
                  <dt>{r.label}</dt>
                  <dd>
                    {r.caps.map((c, i) => (
                      <span key={c}>
                        {i > 0 && <span className="muted"> or </span>}
                        <kbd>{c}</kbd>
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  )
}
