// The names of an item's or a card's states (item_status() in content.py), the same in lists, panels and rows.
const STATUS: Record<string, string> = {
  new: 'New',
  learning: 'Learning',
  relearning: 'Learning',
  review: 'In review',
  mastered: 'Mastered',
  suspended: 'Suspended',
  attention: 'Needs attention',
  locked: 'Locked',
}
export const statusText = (s: string) => STATUS[s] ?? s
