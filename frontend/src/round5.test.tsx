// v0.6.1 round 5: the answer side (one row per field with the differences marked; guest, place and objects as
// three columns), the writing quiz's messages (wrong direction, not this stroke yet, wrong stroke) and the
// suggestion naming direction mistakes.
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Character } from './api'
import { CharacterColumns } from './components/Details'
import { classifyMistake, meanDistance } from './components/WritingQuiz'
import { CompareRow } from './pages/Review'
import { suggestRating } from './quiz'
import { SettingsProvider } from './settings'
import { testSettings, tick } from './testUtils'

async function show(node: React.ReactNode) {
  render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
  await act(async () => { await tick() })
}
afterEach(cleanup)

describe('the answer comparison', () => {
  it('a difference: the correct answer with the gap underlined, then what was typed with the wrong letters marked', async () => {
    await show(<dl><CompareRow label="Keyword" correct="white" typed="whie" /><CompareRow label="Pinyin" correct="míngrì" typed="mǐngrì" pinyin /></dl>)
    const [kw, py] = document.querySelectorAll('.tc-row')
    expect(kw.className).toContain('tc-different')
    expect(kw.querySelector('.tc-correct .d-missing')!.textContent).toBe('t')
    expect(kw.querySelector('.tc-typed')!.textContent).toBe('You typed whie') // once, "You typed" for screen readers only
    expect(kw.querySelector('.tc-typed .sr-only')!.textContent).toBe('You typed ')
    expect(py.querySelector('.tc-correct .d-tone')!.textContent).toBe('í')
    expect(py.querySelector('.tc-typed .d-tone')!.textContent).toBe('ǐ')
  })

  it('a wrong letter in the typed answer is in the Incorrect colour', async () => {
    await show(<dl><CompareRow label="Keyword" correct="white" typed="whxte" /></dl>)
    expect(document.querySelector('.tc-typed .d-wrong')!.textContent).toBe('x')
  })

  it('pinyin spaces never count', async () => {
    await show(<dl><CompareRow label="Pinyin" correct="míng rì" typed="míngrì" pinyin /></dl>)
    expect(document.querySelector('.tc-row')!.textContent).toBe('Pinyinmíng rìCorrect')
  })
})

describe('guest, place and spot, objects', () => {
  const ch = {
    id: 1, hanzi: '白', keyword: 'white', pinyin: 'bái', tone: 2, level: 1,
    guest: { id: 1, initial: 'b-', name: 'Bruce Lee', category: 'male', category_label: 'Male' },
    place: { id: 1, final: '-ai', name: 'Grandma’s house', notes: null, level: null, missing: [], spots: [] },
    spot: { id: 2, place_id: 1, tone: 2, name: 'Upstairs', notes: null, named: true },
    objects: [{ id: 1, glyph: '日', meaning: 'sun' }, { id: 2, glyph: '丿', meaning: 'drop' }],
  } as unknown as Character

  it('three columns: the label in its category colour, the main value, a muted detail line; one line per object', async () => {
    await show(<CharacterColumns ch={ch} />)
    const cols = [...document.querySelectorAll('.answer-col')]
    expect(cols.map((c) => c.querySelector('.answer-col-label')!.className.split(' ')[1])).toEqual(['cat-guest', 'cat-place', 'cat-object'])
    expect(cols[0].querySelector('.answer-col-main')!.textContent).toBe('Bruce Lee')
    expect(cols[0].querySelector('.answer-col-sub')!.textContent).toBe('b-, Male')
    expect(cols[1].querySelector('.answer-col-main')!.textContent).toBe('Grandma’s house')
    expect(cols[1].querySelector('.answer-col-sub')!.textContent).toBe('-ai, Upstairs, tone 2')
    expect([...cols[2].querySelectorAll('.answer-object')].map((o) => o.textContent)).toEqual(['日sun', '丿drop'])
  })

  it('None where nothing is set', async () => {
    await show(<CharacterColumns ch={{ ...ch, guest: null, place: null, spot: null, objects: [] }} />)
    expect([...document.querySelectorAll('.answer-col-sub')].map((c) => c.textContent)).toEqual(['None', 'None', 'None'])
  })
})

describe('the writing quiz mistakes', () => {
  // two strokes: a horizontal one, then a vertical one (character units)
  const medians = [[[100, 500], [900, 500]], [[500, 800], [500, 100]]]
  const along = (m: number[][], n = 8) => Array.from({ length: n }, (_, i) => ({
    x: m[0][0] + ((m[1][0] - m[0][0]) * i) / (n - 1), y: m[0][1] + ((m[1][1] - m[0][1]) * i) / (n - 1),
  }))

  it('the library says backwards: Wrong direction', () => {
    expect(classifyMistake(along([[900, 500], [100, 500]]), medians, 0, true)).toBe('Wrong direction')
  })

  it('the shape of a later stroke, from its start: Not this stroke yet', () => {
    expect(meanDistance(along(medians[1]), medians[1])).toBeLessThan(1)
    expect(classifyMistake(along(medians[1]), medians, 0, false)).toBe('Not this stroke yet')
  })

  it('anything else: Wrong stroke', () => {
    expect(classifyMistake(along([[100, 100], [300, 120]]), medians, 0, false)).toBe('Wrong stroke')
    expect(classifyMistake([], medians, 0, false)).toBe('Wrong stroke')
  })

  it('the suggestion names direction mistakes', () => {
    const limits = { quiz_good_max_mistakes: 1, quiz_hard_max_mistakes: 3 }
    expect(suggestRating({ mistakes: 2, completed: true, attempted: true, backwards: 1 }, limits))
      .toEqual({ rating: 2, reason: '2 strokes corrected, 1 wrong direction' })
    expect(suggestRating({ mistakes: 1, completed: true, attempted: true, backwards: 0 }, limits)!.reason).toBe('1 stroke corrected')
  })
})
