// The one segmented control: a radio group with one tab stop, arrow keys, a mark that slides, a key cap in the other option.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'
import SegmentedControl from './components/SegmentedControl'

afterEach(cleanup)
function Three({ hint }: { hint?: string }) {
  const [v, setV] = useState('a')
  return <SegmentedControl label="Letters" value={v} onChange={setV} hint={hint} options={['a', 'b', 'c'].map((x) => ({ value: x, label: x.toUpperCase() }))} />
}
const radios = () => screen.getAllByRole('radio')
const chosen = () => radios().findIndex((r) => r.getAttribute('aria-checked') === 'true')

it('arrow keys, Home and End choose and move the focus, round the ends; one tab stop; the mark is in the chosen one', () => {
  render(<Three />)
  expect(screen.getByRole('radiogroup', { name: 'Letters' })).toBeTruthy()
  radios()[0].focus()
  const seen = ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].map((key) => {
    fireEvent.keyDown(document.activeElement!, { key })
    expect(document.activeElement).toBe(radios()[chosen()])
    expect(
      radios()
        .map((r) => r.tabIndex)
        .filter((t) => t === 0),
    ).toHaveLength(1)
    expect(radios()[chosen()].querySelector('.slide-mark')).not.toBeNull()
    expect(document.querySelectorAll('.slide-mark')).toHaveLength(1)
    return chosen()
  })
  expect(seen).toEqual([1, 2, 0, 2, 0, 2])
  fireEvent.click(radios()[1])
  expect(chosen()).toBe(1)
})

it('the key cap stands in the options that are not chosen, without room for it in the chosen one', () => {
  render(<Three hint="D" />)
  const caps = () => radios().map((r) => [!!r.querySelector('kbd'), r.getAttribute('aria-keyshortcuts')])
  expect(caps()).toEqual([
    [false, null],
    [true, 'D'],
    [true, 'D'],
  ])
  expect(screen.getByRole('radio', { name: 'B' })).toBeTruthy() // the cap is not part of the name
})

it('nothing else draws one', () => {
  for (const f of readdirSync(__dirname, { recursive: true })
    .map(String)
    .filter((x) => /\.tsx$/.test(x) && !/test|SegmentedControl|Moving/.test(x)))
    expect(readFileSync(join(__dirname, f), 'utf8'), f).not.toMatch(/<SlideMark|className=["'`{\s]+(segmented|segment|seg)\b/)
})
