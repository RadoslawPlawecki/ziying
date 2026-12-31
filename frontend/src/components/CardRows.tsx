/* The cards of an item, a row each: the card's kind with its state beside it, under them when it is due and its interval,
   and on the right two icon buttons, History and Suspend (Resume). The Cards tile of the character form, the Status section
   of the side panel, the dialogs of a guest and an object, and the pages of a place and a word use it. */
import { useState } from 'react'
import type { Guest, Kind, Obj, Place } from '../api'
import { cardLine } from '../format'
import { useLabels, useSettings } from '../settings'
import { StatusChip } from './GroupedList'
import HistoryModal from './History'
import Icon from './Icon'
import { suspendCard } from './ItemActions'
import { PHONE, useMedia } from './media'
import { IconSwap } from './Moving'
import { Presence } from './Presence'
import { statusText } from './status'
import TipButton from './TipButton'

export interface CardRow {
  id: number
  kind: Kind
  state: string
  suspended: number
  due_at: string | null
  interval_days: number | null
  /** the server's (item_status()): new, learning, review, mastered, suspended or locked */
  status?: string
}
const statusOf = (c: CardRow) => (c.suspended ? 'suspended' : (c.status ?? (c.state === 'relearning' ? 'learning' : c.state)))

/** The one card of a guest, place or object, from its row. */
export function ownCard(kind: 'guest' | 'place' | 'object', r: Guest | Place | Obj): CardRow[] {
  if (!r.card_id) return []
  return [
    {
      id: r.card_id,
      kind,
      state: r.card_state ?? 'new',
      suspended: r.card_suspended ?? 0,
      due_at: r.card_due_at ?? null,
      interval_days: r.card_interval ?? null,
      // a missing name is the item's, not the card's
      status: r.status && r.status !== 'attention' ? r.status : undefined,
    },
  ]
}

export default function CardRows({
  cards,
  of,
  onChange,
}: {
  cards: CardRow[]
  /** what the item is called first of all, for the tooltips: "年", "zh-" */
  of: string
  /** a card was suspended or resumed */
  onChange: () => void
}) {
  const L = useLabels()
  const phone = useMedia(PHONE)
  const dayStart = useSettings().settings?.day_start_hour
  const [history, setHistory] = useState<number | null>(null)
  if (!cards.length) return <p className="muted tiny">Cards are created once nothing is missing.</p>
  return (
    <>
      <ul className="plain-list card-rows">
        {cards.map((c) => {
          const kind = L.kind(c.kind),
            none = c.state === 'new'
          const turn = c.suspended ? 'Resume' : 'Suspend'
          return (
            <li key={c.id}>
              <span className="card-row-text">
                <span className="card-row-name">
                  <b>{kind}</b>
                  <StatusChip status={statusOf(c)} label={statusText(statusOf(c))} />
                </span>
                <span className="card-row-due">{cardLine(c, dayStart, undefined, phone)}</span>
              </span>
              <span className="card-row-actions">
                <TipButton
                  className="tool-btn"
                  off={none}
                  describe={none}
                  tip={none ? 'Not reviewed yet' : `History of ${of}`}
                  aria-label={`History of ${of}, ${kind}`}
                  onClick={() => setHistory(c.id)}
                >
                  <Icon name="clock" />
                </TipButton>
                <TipButton
                  className="tool-btn"
                  tip={turn}
                  aria-label={`${turn} ${kind}`}
                  onClick={() => suspendCard(c.id, !c.suspended, kind, onChange, false)}
                >
                  <IconSwap id={turn}>
                    <Icon name={c.suspended ? 'play' : 'pause'} />
                  </IconSwap>
                </TipButton>
              </span>
            </li>
          )
        })}
      </ul>
      <Presence>{history !== null && <HistoryModal cardId={history} onClose={() => setHistory(null)} />}</Presence>
    </>
  )
}
