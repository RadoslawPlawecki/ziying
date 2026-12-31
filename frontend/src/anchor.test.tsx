import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { inView, placePop } from './components/anchor'
import { MoreMenu } from './components/ItemActions'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const rect = (left: number, top: number, w = 30, h = 30) => ({ left, top, right: left + w, bottom: top + h })

describe('where a popover goes', () => {
  it('under its control, on its left or right edge', () => {
    expect(placePop(rect(100, 100), 200, 300, 1000, 800)).toMatchObject({ left: 100, top: 134, up: false })
    expect(placePop(rect(500, 100), 200, 300, 1000, 800, 'end')).toMatchObject({ left: 330, top: 134 })
  })
  it('flips above without room below, and shifts to stay 8 px inside the window', () => {
    expect(placePop(rect(100, 700), 200, 300, 1000, 800)).toMatchObject({ top: 396, up: true })
    expect(placePop(rect(950, 100), 200, 300, 1000, 800).left).toBe(792)
    expect(placePop(rect(10, 100), 200, 300, 1000, 800, 'end').left).toBe(8)
  })
  it('without room on either side: the larger one, cut to it', () => {
    expect(placePop(rect(100, 200), 200, 900, 1000, 800)).toMatchObject({ top: 234, up: false, maxHeight: 558 })
    expect(placePop(rect(100, 500), 200, 900, 1000, 800)).toMatchObject({ top: 8, up: true, maxHeight: 488 })
  })
})

const menu = () => document.querySelector('.menu-pop:not(.is-leaving)')
const setup = (onPick = () => {}) => {
  render(
    <div>
      <MoreMenu label="More">
        <button className="menu-item" role="menuitem" onClick={onPick}>
          One
        </button>
        <button className="menu-item" role="menuitem">
          Two
        </button>
      </MoreMenu>
    </div>,
  )
  const btn = screen.getByRole('button', { name: 'More' })
  act(() => btn.focus())
  fireEvent.click(btn)
  return btn
}
const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k })

describe('the ⋯ menu', () => {
  it('is a child of the body with the focus on its first item; arrows, Home and End move', () => {
    setup()
    expect(menu()!.parentElement).toBe(document.body)
    const at = () => document.activeElement!.textContent
    expect(at()).toBe('One')
    key('ArrowDown')
    expect(at()).toBe('Two')
    key('ArrowDown')
    expect(at()).toBe('One')
    key('End')
    expect(at()).toBe('Two')
    key('Home')
    expect(at()).toBe('One')
    key('ArrowUp')
    expect(at()).toBe('Two')
  })
  it('gives the focus back on Esc, Tab, and before a picked item acts', () => {
    let focused: Element | null = null
    const btn = setup(() => {
      focused = document.activeElement
    })
    for (const k of ['Escape', 'Tab']) {
      key(k)
      expect(menu()).toBeNull()
      expect(document.activeElement).toBe(btn)
      fireEvent.click(btn)
    }
    fireEvent.click(screen.getByRole('menuitem', { name: 'One' }))
    expect(focused).toBe(btn)
    expect(menu()).toBeNull()
  })
  it('stays on a press inside it, closes on one outside and when its button scrolls out of view', () => {
    const btn = setup()
    fireEvent.mouseDown(screen.getByRole('menuitem', { name: 'Two' }))
    expect(menu()).not.toBeNull()
    fireEvent.mouseDown(document.body)
    expect(menu()).toBeNull()
    fireEvent.click(btn)
    vi.spyOn(btn, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 10, y: -60, width: 30, height: 30 }))
    expect(inView(btn)).toBe(false)
    fireEvent.scroll(window)
    expect(menu()).toBeNull()
  })
})
