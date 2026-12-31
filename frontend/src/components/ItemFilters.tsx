/* The status of a guest, place or object (its own card), as the lists filter and show it. */
import { formatDue } from '../format'

export type ItemStatus = 'new' | 'learning' | 'review' | 'mastered' | 'suspended' | 'attention'

export const ITEM_STATUS: [ItemStatus, string][] = [
  ['new', 'New'],
  ['learning', 'Learning'],
  ['review', 'In review'],
  ['mastered', 'Mastered'],
  ['suspended', 'Suspended'],
  ['attention', 'Needs attention'],
]

interface ItemLike {
  missing: string[]
  card_state?: string | null
  card_suspended?: number | null
  used_by?: number
  level?: number | null
  level_effective?: number | null
  /** the server's (content.item_status(), the one definition Progress counts too) */
  status?: ItemStatus | null
}

/** The status of an item's own card, as its list, filter and Levels show it: the server's, with a card in review
 *  at the mastered interval or more Mastered; computed from the card only for a row the server has not sent yet. */
export function itemStatus(r: ItemLike): ItemStatus {
  if (r.status) return r.status
  if (r.missing.length) return 'attention'
  if (r.card_suspended) return 'suspended'
  if (r.card_state === 'learning' || r.card_state === 'relearning') return 'learning'
  if (r.card_state === 'review') return 'review'
  return 'new'
}

export const statusLabel = (s: ItemStatus) => ITEM_STATUS.find(([k]) => k === s)?.[1] ?? s

/** The Due column of a guest, place or object: "30 December 2026" ("30 Dec" on a phone), or "—" while its card is new. */
export const itemDue = (r: { card_state?: string | null; card_due_at?: string | null }, phone = false) =>
  formatDue(!r.card_state || r.card_state === 'new' ? null : r.card_due_at, phone)
