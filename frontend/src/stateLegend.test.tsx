// The learning states always in the order New, Learning, In review, Mastered, drawn only by StateBar and StateLegend
// (StateBar.tsx): every legend renders the four in that order, the bars Learning, In review, Mastered, then New, and no
// other component draws a state bar or legend or colours one with the state tokens.
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import StateBar, { BAR_STATES, LEGEND_STATES, LevelBar, partAt, StateLegend, stateWords } from './components/StateBar'
import { readCss } from './testSources'

afterEach(cleanup)
// jsdom has no pointer events
class Pointer extends MouseEvent {
  pointerType: string
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init)
    this.pointerType = init.pointerType ?? ''
  }
}
window.PointerEvent ??= Pointer as unknown as typeof PointerEvent
const sources = import.meta.glob(['./**/*.tsx', './**/*.ts', '!./**/*.test.*', '!./**/StateBar.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

describe('the learning states', () => {
  it('every legend: New, Learning, In review, Mastered, New an outlined empty swatch', () => {
    expect(LEGEND_STATES).toEqual(['new', 'learning', 'review', 'mastered'])
    render(<StateLegend note={<span>note</span>} />)
    expect([...document.querySelectorAll('.state-key')].map((k) => k.textContent)).toEqual(['New', 'Learning', 'In review', 'Mastered'])
    expect([...document.querySelectorAll('.state-swatch')].map((s) => s.className)).toEqual([
      'state-swatch w-new',
      'state-swatch w-learning',
      'state-swatch w-review',
      'state-swatch w-mastered',
    ])
  })

  it('every bar: Learning, In review, Mastered, then New; its words in the legend order', () => {
    expect(BAR_STATES).toEqual(['learning', 'review', 'mastered', 'new'])
    const counts = { new: 2, learning: 1, review: 3, mastered: 4 }
    render(
      <>
        <StateBar counts={counts} total={10} label="x" />
        <LevelBar statuses={['new', 'mastered', 'learning', 'review', 'new']} />
      </>,
    )
    for (const bar of document.querySelectorAll('.state-bar')) {
      const order = [...bar.children].map((s) => s.className.replace(/.*\bw-/, ''))
      expect(order).toEqual(BAR_STATES.filter((s) => order.includes(s)))
    }
    expect(stateWords(counts)).toEqual(['2 new', '1 learning', '3 in review', '4 mastered'])
  })

  it('a tooltip for every state with items, one item too, none for the others, and for the empty track in words of its own', () => {
    render(<StateBar counts={{ new: 6, learning: 1, review: 0, mastered: 58 }} total={246} rest={[['Not added yet', 181]]} label="x" />)
    const parts = [...document.querySelectorAll<HTMLElement>('.state-bar > span')]
    expect(parts.map((p) => [p.className, p.dataset.tip])).toEqual([
      ['w-learning', 'Learning: 1'],
      ['w-mastered', 'Mastered: 58'],
      ['w-new', 'New: 6'],
      ['w-rest', 'Not added yet: 181'],
    ])
    // drawn 0–1, 1–40, 40–44, 44–200
    const edges = [
      [0, 4],
      [4, 40],
      [40, 46],
      [46, 200],
    ]
    parts.forEach((p, i) => {
      p.getBoundingClientRect = () => ({ left: edges[i][0], right: edges[i][1] }) as DOMRect
    })
    const hit = document.querySelector('.state-hit')!,
      tip = () => document.querySelector('[role="tooltip"]')?.textContent ?? null
    const at = (clientX: number) => {
      fireEvent.pointerMove(hit, { clientX, pointerType: 'mouse' })
      return tip()
    }
    expect([2, 20, 43, 48, 120].map(at)).toEqual(['Learning: 1', 'Mastered: 58', 'New: 6', 'New: 6', 'Not added yet: 181'])
    fireEvent.pointerLeave(hit, { pointerType: 'mouse' })
    expect(tip()).toBeNull()
    fireEvent.pointerMove(hit, { clientX: 20, pointerType: 'touch' }) // a finger is no hover
    expect(tip()).toBeNull()
  })

  it('a thin part answers on 12 px, the nearest of two thin ones first', () => {
    const parts = [
      { left: 0, right: 100 },
      { left: 100, right: 104 },
      { left: 104, right: 110 },
      { left: 110, right: 200 },
    ]
    expect([95, 97, 101, 106, 112, 114, -9].map((x) => partAt(x, parts))).toEqual([0, 1, 1, 2, 2, 3, -1])
  })

  it('a tap, or the keyboard’s focus, shows all states at once; Esc and a tap elsewhere close it', () => {
    render(<StateBar counts={{ new: 6, learning: 1, review: 0, mastered: 58 }} total={65} label="x" />)
    const lines = () => [...document.querySelectorAll('.tip-line')].map((l) => l.textContent)
    const all = ['New: 6', 'Learning: 1', 'Mastered: 58']
    const bar = document.querySelector<HTMLElement>('.state-bar')!
    expect(bar.tabIndex).toBe(0)
    fireEvent.pointerDown(bar, { pointerType: 'touch' })
    fireEvent.click(bar)
    expect(lines()).toEqual(all)
    fireEvent.pointerDown(document.body, { pointerType: 'touch' })
    expect(lines()).toEqual([])
    fireEvent.pointerDown(document.body, { pointerType: 'mouse' })
    Object.assign(bar, { matches: () => true }) // :focus-visible
    fireEvent.focus(bar)
    expect(lines()).toEqual(all)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(lines()).toEqual([])
  })

  it('in a link or a button a tap does only what that does; its focus shows the states', () => {
    render(
      <a href="#/x">
        <StateBar counts={{ new: 1, learning: 0, review: 2, mastered: 0 }} total={10} rest={[['Not added yet', 7]]} label="x" />
      </a>,
    )
    const link = document.querySelector('a')!,
      bar = document.querySelector<HTMLElement>('.state-bar')!
    expect(bar.hasAttribute('tabindex')).toBe(false)
    fireEvent.pointerDown(bar, { pointerType: 'touch' })
    fireEvent.click(bar)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    Object.assign(link, { matches: () => true })
    fireEvent.focus(link)
    expect([...document.querySelectorAll('.tip-line')].map((l) => l.textContent)).toEqual(['New: 1', 'In review: 2', 'Not added yet: 7'])
    fireEvent.blur(link)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('no other component draws a state bar or legend', () => {
    const drawn =
      /className=(?:"[^"]*|\{(?:[^{}]|\{[^{}]*\})*)\b(state-bar|state-legend|state-key|state-swatch|state-counts|wall-swatch)\b|className=\{?`[^`\n]*\bw-\$\{/
    const off = Object.entries(sources).filter(([path, text]) => drawn.test(text) && !path.endsWith('/Appearance.tsx')) // a theme's swatches of its colours
    expect(off.map(([p]) => p)).toEqual([])
  })

  it("the state tokens colour only the bars, the legend's swatches, the status dots and a theme's preview", () => {
    const selectors = [...readCss().matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter((m) => m[2].includes('var(--state-')).map((m) => m[1].trim())
    expect(selectors.length).toBeGreaterThan(5)
    expect(selectors.filter((s) => !/^((\.is-small > )?\.state-bar|\.state-swatch|\.st-[a-z]+ \.st-dot|\.tc-state)/.test(s))).toEqual([])
  })
})
