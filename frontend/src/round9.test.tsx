/* Round 9: one Field for every form (label, control, helper, error; index.css spaces them 6 px apart). */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import Field from './components/Field'

afterEach(cleanup)

describe('Field', () => {
  it('label (with "optional"), control, helper, error, in that order; the label names the control', () => {
    render(<Field label="Notes" optional hint="Shown on the card." error="Too long."><textarea /></Field>)
    const field = document.querySelector('div.field')!
    expect([...field.children].map((c) => c.className || c.tagName)).toEqual(['field-label', 'TEXTAREA', 'field-help', 'field-error'])
    expect(field.querySelector('.field-label')!.tagName).toBe('LABEL')
    // the label names it; the helper and the error describe it, outside its name
    const box = screen.getByRole('textbox', { name: 'Notes optional' })
    expect(box).toBe(field.querySelector('textarea'))
    expect(box.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!.textContent)).toEqual(['Shown on the card.', 'Too long.'])
    expect(screen.getByRole('alert').textContent).toBe('Too long.')
  })

  it('a picker is a div field; no helper, no error: nothing extra', () => {
    render(<Field as="div" label="Objects"><input aria-label="Objects" /></Field>)
    const field = document.querySelector('div.field')!
    expect([...field.children].map((c) => c.className || c.tagName)).toEqual(['field-label', 'INPUT'])
    expect(field.querySelector('.field-label')!.tagName).toBe('SPAN') // the picker names itself
  })
})
