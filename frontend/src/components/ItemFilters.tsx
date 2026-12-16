/* The status of a guest, place or object (its own card), as the lists filter and show it. */
import { formatDue } from '../format'

export type ItemStatus = 'new' | 'learning' | 'review' | 'suspended' | 'attention'

export const ITEM_STATUS: [ItemStatus, string][] = [
  ['new', 'New'], ['learning', 'Learning'], ['review', 'In review'], ['suspended', 'Suspended'], ['attention', 'Needs attention'],
]

interface ItemLike {
  missing: string[]; card_state?: string | null; card_suspended?: number | null; used_by?: number
  level?: number | null; level_effective?: number | null
}

/** The state of an item's own card, as shown in the lists. */
export function itemStatus(r: ItemLike): ItemStatus {
  if (r.missing.length) return 'attention'
  if (r.card_suspended) return 'suspended'
  if (r.card_state === 'learning' || r.card_state === 'relearning') return 'learning'
  if (r.card_state === 'review') return 'review'
  return 'new'
}

export const statusLabel = (s: ItemStatus) => ITEM_STATUS.find(([k]) => k === s)?.[1] ?? s

/** The Due column of a guest, place or object: "27 December 2026", or "—" while its card is new. */
export const itemDue = (r: { card_state?: string | null; card_due_at?: string | null }) =>
  formatDue(!r.card_state || r.card_state === 'new' ? null : r.card_due_at)
