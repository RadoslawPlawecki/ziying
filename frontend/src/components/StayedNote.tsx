/* After another hanzi (or word) was typed: what the user chose for the one before stays, and this line above the fields names it,
   with Clear beside it. Values the app filled in follow by themselves (autoFill.ts). */
import { stayedText } from '../autoFill'
import { withGlyphs } from './Pickers'

export default function StayedNote({ names, hanzi, onClear }: { names: { name: string; many?: boolean }[]; hanzi: string[]; onClear: () => void }) {
  if (!names.length) return null
  return (
    <div className="stayed-note">
      <p role="status">{withGlyphs(stayedText(names, hanzi))}</p>
      <button type="button" className="btn small" onClick={onClear}>
        Clear
      </button>
    </div>
  )
}
