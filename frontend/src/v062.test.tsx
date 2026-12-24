// v0.6.2: the due dates and the auto-filled note in plain words, the word's hanzi size in its box
import { describe, expect, it } from 'vitest'
import { filledNote, formatDue } from './format'
import { itemDue } from './components/ItemFilters'
import { wordSize } from './components/Peek'

describe('v0.6.2', () => {
  it('due (round 2): the full date with its year everywhere, as in Words; a dash for none', () => {
    expect(formatDue('2026-12-27T08:00:00')).toBe('27 December 2026')
    expect(formatDue('2026-09-30T08:00:00')).toBe('30 September 2026')
    expect(formatDue(null)).toBe('—')
  })

  it('an item whose card is new has no due date', () => {
    expect(itemDue({ card_state: 'new', card_due_at: '2026-12-01T00:00:00Z' })).toBe('—')
    expect(itemDue({ card_state: null })).toBe('—')
  })

  it('the auto-filled note names what was filled in, in plain words', () => {
    expect(filledNote(['level'])).toBe('Level was filled in automatically. Check it before saving.')
    expect(filledNote(['level', 'pinyin'])).toBe('Level and pinyin were filled in automatically. Check them before saving.')
    expect(filledNote(['keyword', 'pinyin', 'tone'])).toBe('Keyword, pinyin and tone were filled in automatically. Check them before saving.')
  })

  it('the word fits its 160 px box: 56 px up to 2 characters, smaller for 3 and 4', () => {
    expect([1, 2, 3, 4, 6].map(wordSize)).toEqual([56, 56, 44, 34, 28])
  })
})

describe('v0.6.2 round 2: the mosaic cell size', () => {
  it('32 px unless the longest level would take more than two lines, then 24 px', async () => {
    const { mosaicCell } = await import('./pages/Dashboard')
    expect(mosaicCell(null, 100)).toBe(32)
    expect(mosaicCell(1000, 40)).toBe(32)  // 27 a line: 2 lines
    expect(mosaicCell(1000, 55)).toBe(24)  // 3 lines at 32
    expect(mosaicCell(500, 28)).toBe(32)   // 14 a line: exactly 2 lines
    expect(mosaicCell(500, 29)).toBe(24)   // 3 lines at 32
  })
  it('every page reserves the height of the tallest one', async () => {
    const { tallestPage } = await import('./pages/Dashboard')
    // 104 px: 3 cells of 32 a line. A line is 40 px with its padding, each further one 36
    expect(tallestPage([1, 1, 1, 1, 1, 4, 1], 104, 32, 32)).toBe(200) // 5 lines against 3
    expect(tallestPage([1, 1, 1, 1, 1, 3, 4, 7, 0, 1], 104, 32, 32)).toBe(5 * 40 + 3 * 36) // the second page
    expect(tallestPage([4], 103.98, 32, 32)).toBe(76)
    expect(tallestPage([4], 103, 32, 32)).toBe(76) // 2 a line: 2 lines
    expect(tallestPage([], 104, 32, 32)).toBe(0)
  })
})

describe('v0.6.2 round 2: the review card of a guest, place or object', () => {
  it('"Used in" lists the characters without counting them', async () => {
    const { render, screen } = await import('@testing-library/react')
    const { UsedIn } = await import('./components/CardLayout')
    const chips = Array.from({ length: 13 }, (_, i) => ({ key: i, href: '#', hanzi: '好', text: 'Good' }))
    render(<UsedIn title="Used in" noCount noun="character" nouns="characters" empty="None" chips={chips} />)
    const box = screen.getByRole('region', { name: 'Used in' })
    expect(box.querySelector('h3')!.textContent).toBe('Used in')
    expect(screen.getByRole('button', { name: 'Show all' })).toBeTruthy()
    expect(box.textContent).not.toMatch(/\d/)
  }, 20_000) // its first step imports the card's whole module graph, slow while every test file runs at once
})
