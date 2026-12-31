/** The shared tooltip (TipButton.tsx): on any element, only when needed, never by touch. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Field from './components/Field'
import SceneText from './components/SceneText'
import { Tipped, TipInput, whenCut } from './components/TipButton'
import { SettingsProvider } from './settings'
import { testSettings } from './testUtils'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})
const tip = () => document.querySelector('[role=tooltip]')?.textContent ?? null
const rest = () =>
  act(() => {
    vi.advanceTimersByTime(400)
  })
const from = (type: string) => {
  const e = new Event('pointerover', { bubbles: true })
  Object.defineProperty(e, 'pointerType', { value: type })
  window.dispatchEvent(e)
}

describe('the shared tooltip', () => {
  it('a text that repeats itself: only while it is cut off, measured each time', () => {
    render(
      <Tipped className="x" style={{ overflow: 'hidden' }} tip={whenCut()}>
        A long name
      </Tipped>,
    )
    const el = document.querySelector<HTMLElement>('.x')!
    const size = (inner: number) => Object.defineProperty(el, 'scrollWidth', { configurable: true, value: inner })
    const seen = [0, 90, 0].map((w) => {
      size(w)
      fireEvent.mouseEnter(el)
      rest()
      const t = tip()
      fireEvent.mouseLeave(el)
      return t
    })
    expect(seen).toEqual([null, 'A long name', null])
    expect(el.hasAttribute('title')).toBe(false)
  })
  it('one that says more: always, for screen readers also while it is closed; never by touch', () => {
    render(
      <Tipped as="a" href="#/x" tip="Show all 67 in Characters" describe>
        Used by
      </Tipped>,
    )
    const el = screen.getByRole('link')
    expect(el.getAttribute('aria-description')).toBe('Show all 67 in Characters')
    fireEvent.mouseEnter(el)
    rest()
    expect(tip()).toBe('Show all 67 in Characters')
    fireEvent.mouseLeave(el)
    from('touch')
    fireEvent.mouseEnter(el)
    rest()
    expect(tip()).toBeNull()
    from('mouse')
  })
  it('on a field, beside its error: both describe it', () => {
    render(
      <Field label="Level" error="Type a number">
        <TipInput tip="Uses the lowest level" defaultValue="" />
      </Field>,
    )
    const input = screen.getByLabelText('Level')
    const said = () =>
      input
        .getAttribute('aria-describedby')!
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent)
    expect(said()).toEqual(['Type a number'])
    fireEvent.mouseEnter(input)
    rest()
    expect(said()).toEqual(['Type a number', 'Uses the lowest level'])
  })
  it('the highlights of a scene share one, which says what each is', () => {
    render(
      <SettingsProvider initial={testSettings()}>
        <SceneText text="{guest:Linda} in {place:the house}" />
      </SettingsProvider>,
    )
    const [guest, place] = [...document.querySelectorAll('mark')]
    fireEvent.mouseOver(guest)
    rest()
    expect(tip()).toBe('Guest')
    fireEvent.mouseOver(place)
    expect(tip()).toBeNull()
    rest()
    expect(tip()).toBe('Place')
    fireEvent.mouseLeave(document.querySelector('.scene-text')!)
    expect(tip()).toBeNull()
  })
})
