/* "You already have this character": the item that has the typed hanzi, word, initial, final or glyph (existing.ts), under that field,
   with a button that opens it or, in a dialog opened from a picker, uses it. Read out when it appears. */
import { useLabels } from '../settings'
import type { Existing, ExistingEntity } from './existing'

const NOUN = { words: 'word', guests: 'guest', places: 'place', objects: 'object' } as const

export default function ExistingCard({
  id,
  entity,
  item,
  say,
  action,
  submit,
  onAction,
}: {
  /** for the field's aria-describedby */
  id?: string
  entity: ExistingEntity
  item: Existing
  /** instead of "You already have this …" */
  say?: string
  /** the button's label: "Open 吐" when none is given */
  action?: string
  /** the button is what Enter does */
  submit?: boolean
  onAction: () => void
}) {
  const L = useLabels()
  const glyph = entity === 'characters' || entity === 'words' || entity === 'objects'
  const noun = entity === 'characters' ? 'character' : L.lc(NOUN[entity])
  return (
    <div className="existing-card">
      <span className={glyph ? 'existing-key glyph' : 'existing-key'} lang={glyph ? 'zh-CN' : undefined} aria-hidden="true">
        {item.key}
      </span>
      <div className="existing-text" id={id} role="alert">
        <p className="existing-say">{say ?? `You already have this ${noun}`}</p>
        <p className="parts">
          {item.name && <span>{item.name}</span>}
          {item.pinyin && <span>{item.pinyin}</span>}
          {item.level != null && <span className="existing-level">Level {item.level}</span>}
        </p>
      </div>
      <button type={submit ? 'submit' : 'button'} data-submit={submit || undefined} className="btn" onClick={submit ? undefined : onAction}>
        {action ?? (
          <>
            {'Open '}
            {glyph ? (
              <span className="existing-open" lang="zh-CN">
                {item.key}
              </span>
            ) : (
              item.key
            )}
          </>
        )}
      </button>
    </div>
  )
}
