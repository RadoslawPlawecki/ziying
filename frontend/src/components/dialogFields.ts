// Apart from ItemDialog.tsx because the pages read it while they load (that file imports App, which imports them).
import type { DialogField } from './ItemDialog'

/** The last row of a guest, place or object: Level (80 px; empty, it follows the characters) and Notes beside it,
 *  starting as tall as Level and growing with its text. */
export const LEVEL_AND_NOTES: DialogField[] = [
  { key: 'level', label: 'Level', kind: 'level', narrow: true, placeholder: 'Auto', tip: 'Uses the lowest level of its characters' },
  { key: 'notes', label: 'Notes', kind: 'notes' },
]
