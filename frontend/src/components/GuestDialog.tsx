/* A guest's edit dialog: opened by its row in the library and by its row in a day's panel (DayPanel.tsx). */
import type { Guest } from '../api'
import { useLabels } from '../settings'
import { itemTitle } from '../toastText'
import { ownCard } from './CardRows'
import { LEVEL_AND_NOTES } from './dialogFields'
import ItemDialog, { type DialogField } from './ItemDialog'
import { CategorySelect } from './Pickers'

/** The fields of a guest, editing and new. */
export const GUEST_FIELDS: DialogField[] = [
  { key: 'initial', label: 'Initial', required: true, narrow: true },
  { key: 'name', label: 'Name', required: true },
  { key: 'category_id', label: 'Category', render: (v, set) => <CategorySelect value={v} onChange={set} /> },
  ...LEVEL_AND_NOTES,
]

export interface ItemDialogProps {
  onClose: () => void
  /** saved, suspended, resumed or deleted; when it gives a promise, the dialog closes once that is done. In Levels it
   *  says where the item went when its level changed, for the toast (Moved) */
  onSaved: () => unknown
  onDeleted?: () => void
  onOpenCharacter: (id: number) => void
  onOpenExisting?: (id: number) => void
}

export default function GuestDialog({ g, ...on }: ItemDialogProps & { g: Guest }) {
  const L = useLabels()
  return (
    <ItemDialog
      entity="guests"
      id={g.id}
      title={`${L.lc('guest')} ${g.initial}`}
      keyText={g.initial}
      named={(v) => itemTitle(v.initial, v.name)}
      suspended={!!g.card_suspended}
      usedBy={g.used_by ?? 0}
      usedHref={`#/library/characters?guest_id=${g.id}`}
      {...on}
      initial={{
        initial: g.initial,
        name: g.name ?? '',
        category_id: g.category_id != null ? String(g.category_id) : '',
        level: g.level != null ? String(g.level) : '',
        notes: g.notes ?? '',
      }}
      cards={ownCard('guest', g)}
      fields={GUEST_FIELDS}
    />
  )
}
