// The due dates and the auto-filled note in plain words, the word's hanzi size in its box
import { describe, expect, it } from 'vitest'
import { filledNote, formatDue } from './format'
import { itemDue } from './components/ItemFilters'
import { wordSize } from './components/Peek'

describe('dates, the filled-in note and the hanzi', () => {
  it('due: the full date, always with its year; short on a phone, the year only when it is another one; a dash for none', () => {
    const year = new Date().getFullYear()
    expect(formatDue('2026-12-27T08:00:00')).toBe('27 December 2026')
    expect(formatDue(`${year}-09-30T08:00:00`)).toBe(`30 September ${year}`)
    expect(formatDue(`${year}-09-30T08:00:00`, true)).toBe('30 Sep')
    expect(formatDue(`${year + 1}-02-07T08:00:00`, true)).toBe(`7 Feb ${year + 1}`)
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
