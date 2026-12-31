/* The footer of a dialog that would lose what was typed: a question instead of its buttons, Keep editing with the focus.
   The New … dialogs (CreateDialog.tsx) and the edit dialogs (ItemDialog.tsx) use it; Esc is Keep editing. */
import { useEffect, useRef } from 'react'

export default function DiscardFoot({ question, onKeep, onDiscard }: { question: string; onKeep: () => void; onDiscard: () => void }) {
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    keep.current?.focus()
  }, [])
  return (
    <>
      <span role="alert">{question}</span>
      <span className="spacer" />
      <button ref={keep} type="button" className="btn" onClick={onKeep}>
        Keep editing
      </button>
      <button type="button" className="btn danger" onClick={onDiscard}>
        Discard
      </button>
    </>
  )
}
