/* The column grid Characters, Words, Objects and Guests share (GroupedList's `table`): shares of the table's full width, so a column
   stands at the same place in every tab. The name column is the flexible one: it takes what the others leave, also the
   width of a column that is hidden (Level in a list grouped by level). Status and what follows it have the same shares
   everywhere, so Status starts at 78% in each of them. A least width in rem keeps the content of a column whole in a narrow
   table (beside the side panel, on a tablet). Places has columns of its own, with its five spots (Places.tsx). */
import type { Column } from './GroupedList'

export const NAME = 'minmax(0, 1fr)'
const STATUS = 'max(14%, 8.75rem)'
/** room for the audio, GIF and history icons, or for "1 missing" and the history icon */
const ACTIONS = 'max(8%, 6.5rem)'

/** The first column: a hanzi, a glyph, an initial or a final (`lead`: its width on a phone). */
export const itemColumn = (key: string, lead: string, label?: string): Column => ({ key, width: 'max(8%, 5.75rem)', lead, label })
/** Status and the actions after it. Without anything to do there the place stays, so Status does not move. */
export const endColumns = (status = true): Column[] => [
  ...(status ? [{ key: 'status', width: STATUS, label: 'Status' }] : []),
  { key: 'actions', width: ACTIONS },
]
/** The same place in the lists with columns of their own (Levels, Places): the history icon alone. */
export const historyColumn: Column = { key: 'actions', width: '1.5rem' }
/** Due: never narrower than "30 September 2026" on one line; in a table too narrow for it and the name (beside the side
 *  panel in a small window) it goes. */
export const dueColumn = (share: string, hideBelow = 620): Column => ({ key: 'due', width: `max(${share}, 9.25rem)`, label: 'Due', hideBelow })
/** Level, unless the list is grouped by it: the heading says it then. A phone's rows keep it. */
export const levelColumn = (grouped: boolean): Column => ({ key: 'level', width: 'max(10%, 4.5rem)', label: 'Level', only: grouped ? 'phone' : undefined })
