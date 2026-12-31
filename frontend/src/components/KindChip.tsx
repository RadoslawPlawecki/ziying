/* The kind of a card ("Scene (read)") beside a title: a chip as the state's (StatusChip), without its dot. In a list's
   rows the kind stays plain text. */
import type { Kind } from '../api'
import { useLabels } from '../settings'

export default function KindChip({ kind }: { kind: Kind }) {
  return <span className="st-chip kind-chip">{useLabels().kind(kind)}</span>
}
