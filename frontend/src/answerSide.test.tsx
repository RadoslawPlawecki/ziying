// The answer side (one row per field, never marked; guest, place and objects as
// three columns), the writing quiz's messages (wrong direction, not this stroke yet, wrong stroke) and the
// suggestion naming direction mistakes.
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Character } from './api'
import { CharacterColumns } from './components/Details'
import { classifyMistake, FLASH_MS, meanDistance, MESSAGE_TEXT, StrokeFlash, TRACE_MS } from './components/WritingQuiz'
import { CompareRow } from './pages/Review'
import { suggestRating } from './quiz'
import { SettingsProvider } from './settings'
import { testSettings, tick } from './testUtils'

async function show(node: React.ReactNode) {
  render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
  await act(async () => {
    await tick()
  })
}
afterEach(cleanup)

describe('the answer comparison (never judged)', () => {
  it('the correct answer, then what was typed as it was typed, with nothing marked', async () => {
    await show(
      <dl>
        <CompareRow label="Keyword" correct="white" typed="whie" />
        <CompareRow label="Pinyin" correct="míngrì" typed="mǐngrì" />
      </dl>,
    )
    const [kw, py] = document.querySelectorAll('.tc-row')
    expect(kw.textContent).toBe('KeywordwhiteYou typed whie')
    expect(py.textContent).toBe('PinyinmíngrìYou typed mǐngrì')
    expect(document.querySelectorAll('.tc-row [class^="d-"], .tc-ok, svg')).toHaveLength(0)
  })

  it('an identical answer is shown all the same; an empty one is a dash', async () => {
    await show(
      <dl>
        <CompareRow label="Keyword" correct="white" typed="white" />
        <CompareRow label="Pinyin" correct="bái" typed="  " />
      </dl>,
    )
    expect([...document.querySelectorAll('.tc-typed')].map((d) => d.textContent)).toEqual(['You typed white', 'You typed —'])
  })
})

describe('guest, place and spot, objects', () => {
  const ch = {
    id: 1,
    hanzi: '白',
    keyword: 'white',
    pinyin: 'bái',
    tone: 2,
    level: 1,
    guest: { id: 1, initial: 'b-', name: 'Bernard', category: 'Neighbours', category_id: 1 },
    place: { id: 1, final: '-ai', name: 'Gardener’s shed', notes: null, level: null, missing: [], spots: [] },
    spot: { id: 2, place_id: 1, tone: 2, name: 'Staircase', notes: null, named: true },
    objects: [
      { id: 1, glyph: '日', meaning: 'sun' },
      { id: 2, glyph: '丿', meaning: 'drop' },
    ],
  } as unknown as Character

  it('three columns: the label in its category colour, the main value, a muted detail line; one line per object', async () => {
    await show(<CharacterColumns ch={ch} />)
    const cols = [...document.querySelectorAll('.answer-col')]
    expect(cols.map((c) => c.querySelector('.answer-col-label')!.className.split(' ')[1])).toEqual(['cat-guest', 'cat-place', 'cat-object'])
    expect(cols[0].querySelector('.answer-col-main')!.textContent).toBe('Bernard')
    expect(cols[0].querySelector('.answer-col-sub')!.textContent).toBe('b-, Neighbours')
    expect(cols[1].querySelector('.answer-col-main')!.textContent).toBe('Gardener’s shed')
    expect(cols[1].querySelector('.answer-col-sub')!.textContent).toBe('-ai, Staircase, tone 2')
    expect([...cols[2].querySelectorAll('.answer-object')].map((o) => o.textContent)).toEqual(['日sun', '丿drop'])
  })

  it('None where nothing is set', async () => {
    await show(<CharacterColumns ch={{ ...ch, guest: null, place: null, spot: null, objects: [] }} />)
    expect([...document.querySelectorAll('.answer-col-sub')].map((c) => c.textContent)).toEqual(['None', 'None', 'None'])
  })
})

describe('the writing quiz mistakes', () => {
  // two strokes: a horizontal one, then a vertical one (character units)
  const medians = [
    [
      [100, 500],
      [900, 500],
    ],
    [
      [500, 800],
      [500, 100],
    ],
  ]
  const along = (m: number[][], n = 8) =>
    Array.from({ length: n }, (_, i) => ({
      x: m[0][0] + ((m[1][0] - m[0][0]) * i) / (n - 1),
      y: m[0][1] + ((m[1][1] - m[0][1]) * i) / (n - 1),
    }))

  it('the library says backwards: Wrong direction, which tells where to start', () => {
    expect(
      classifyMistake(
        along([
          [900, 500],
          [100, 500],
        ]),
        medians,
        0,
        true,
      ),
    ).toBe('Wrong direction')
    expect(MESSAGE_TEXT['Wrong direction']).toBe('Wrong direction: start at the dot')
  })

  it('backwards: the drawn stroke in red, the right one traced twice from its start dot by a leading dot', () => {
    render(
      <StrokeFlash
        median={medians[0]}
        drawn={along([
          [900, 500],
          [100, 500],
        ])}
        size={300}
      />,
    )
    const svg = document.querySelector('.stroke-flash')!
    expect(svg.querySelector('.stroke-drawn')!.getAttribute('points')!.split(' ')).toHaveLength(8)
    const trace = svg.querySelector('.stroke-trace')!
    expect(trace.querySelector('animate')!.getAttribute('repeatCount')).toBe('2')
    expect(svg.querySelector('.stroke-lead animateMotion')!.getAttribute('dur')).toBe(`${TRACE_MS}ms`)
    // the start dot sits on the first point of the expected stroke (x 100 → 10 + 100 × 280 / 1024 px)
    expect(Number(svg.querySelector('.stroke-start')!.getAttribute('cx'))).toBeCloseTo(10 + (100 * 280) / 1024, 3)
    expect(FLASH_MS).toBeGreaterThanOrEqual(2 * TRACE_MS)
  })

  it('backwards with reduced motion: the stroke whole at once, no moving dot', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    render(<StrokeFlash median={medians[0]} drawn={[]} size={300} />)
    expect(document.querySelector('.stroke-lead')).toBeNull()
    expect(document.querySelector('.stroke-trace animate')).toBeNull()
    expect(document.querySelector('.stroke-trace')!.getAttribute('stroke-dashoffset')).toBe('0')
    vi.unstubAllGlobals()
  })

  it('the shape of a later stroke, from its start: Not this stroke yet', () => {
    expect(meanDistance(along(medians[1]), medians[1])).toBeLessThan(1)
    expect(classifyMistake(along(medians[1]), medians, 0, false)).toBe('Not this stroke yet')
  })

  it('anything else: Wrong stroke', () => {
    expect(
      classifyMistake(
        along([
          [100, 100],
          [300, 120],
        ]),
        medians,
        0,
        false,
      ),
    ).toBe('Wrong stroke')
    expect(classifyMistake([], medians, 0, false)).toBe('Wrong stroke')
  })

  it('the suggestion names direction mistakes', () => {
    const limits = { quiz_good_max_mistakes: 1, quiz_hard_max_mistakes: 3 }
    expect(suggestRating({ mistakes: 2, completed: true, attempted: true, backwards: 1 }, limits)).toEqual({
      rating: 2,
      reason: '2 mistakes, 1 in the wrong direction',
    })
    expect(suggestRating({ mistakes: 1, completed: true, attempted: true, backwards: 0 }, limits)!.reason).toBe('1 mistake')
  })
})
