import { fireEvent, screen } from '@testing-library/react'

/** Test helper: picks an option of a components/Select, by its value or its label. */
export function choose(select: HTMLElement, what: string) {
  fireEvent.click(select)
  const option = screen.getAllByRole('option').find((o) => o.textContent === what || o.dataset.value === what)
  if (!option) throw new Error(`no option ${what}`)
  fireEvent.click(option)
}
