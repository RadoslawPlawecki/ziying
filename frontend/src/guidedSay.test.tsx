// Guided says a mistake, then the result, in the sentence under the keyword; the canvas's frame and a screen reader get the same.
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DrawingArea from './components/DrawingArea'
import type { DrawPadHandle } from './components/DrawPad'
import PromptLine from './components/PromptLine'
import type { QuizSay } from './components/WritingQuiz'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings } from './testUtils'
import type { DrawingMode } from './api'

type Quiz = {
  onMistake: (s: Record<string, unknown>) => void
  onCorrectStroke: (s: Record<string, unknown>) => void
  onComplete: (s: Record<string, unknown>) => void
}
let quiz: Quiz
vi.mock('hanzi-writer', () => ({
  default: {
    create: (_e: Element, _c: string, o: { charDataLoader: (c: string, ok: () => void, err: () => void) => void }) => {
      o.charDataLoader(
        '?',
        () => {},
        () => {},
      )
      return {
        quiz: (q: Quiz) => {
          quiz = q
        },
        cancelQuiz: () => {},
        updateColor: () => {},
      }
    },
  },
}))

let answer: () => Promise<Response> | unknown
beforeEach(() => {
  answer = () => ({
    strokes: [],
    medians: [
      [
        [0, 0],
        [1, 1],
      ],
      [
        [500, 500],
        [600, 600],
      ],
    ],
  })
  mockFetch((url) => (/strokes$/.test(url) ? answer() : {}))
  HTMLCanvasElement.prototype.getContext = (() => ({ scale() {}, clearRect() {} })) as unknown as typeof HTMLCanvasElement.prototype.getContext
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const BASE = 'Write the character stroke by stroke.',
  FREE = 'Draw the character, then compare.'
function Card({ work = 'a', frozen = false }: { work?: string; frozen?: boolean }) {
  const [say, setSay] = useState<QuizSay | null>(null),
    [mode, setMode] = useState<DrawingMode>('guided'),
    pad = useRef<DrawPadHandle>(null)
  return (
    <SettingsProvider initial={testSettings()}>
      <PromptLine text={mode === 'guided' ? BASE : FREE} other={mode === 'guided' ? FREE : BASE} say={mode === 'guided' ? say : null} />
      <button onClick={() => pad.current?.clear()}>wipe</button>
      <DrawingArea
        cardId={1}
        workKey={work}
        wide={300}
        mode={mode}
        strokes
        onMode={setMode}
        pad={pad}
        before={null}
        onQuiz={() => {}}
        onSay={setSay}
        frozen={frozen}
        glyph={null}
        drawn={false}
        correct={null}
      />
    </SettingsProvider>
  )
}
const wait = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
/** what is said, once the old text has gone: the sentence, the frame, the screen reader's line */
const now = async () => {
  await wait(40)
  const lines = [...document.querySelectorAll('.prompt-line > span:not(.prompt-room)')]
  return [
    lines.map((e) => e.textContent).join('|'),
    document.querySelector('.quiz-surface')?.className.replace(/quiz-surface ?/, '') ?? 'free',
    document.querySelector('[role=status]')?.textContent ?? '',
  ]
}
const start = async (node = <Card />) => {
  const r = render(node)
  await wait(10)
  return r
}
const mistake = (totalMistakes: number, isBackwards = false) =>
  act(() => quiz.onMistake({ totalMistakes, strokeNum: 0, isBackwards, drawnPath: { points: [{ x: 900, y: 0 }] } }))

describe('what Guided says', () => {
  it('a mistake for 2 s, a new one starts the time again; then the first sentence', async () => {
    await start()
    expect(await now()).toEqual([BASE, '', ''])
    mistake(1, true)
    expect(await now()).toEqual(['Wrong direction: start at the dot', 'is-wrong', 'Wrong direction: start at the dot'])
    await wait(1500)
    const heard = document.querySelector('[role=status] > span'),
      seen = document.querySelector('.prompt-line > .is-wrong')
    mistake(2, true) // the same words: heard again, nothing blinks
    expect([document.querySelector('[role=status] > span') === heard, document.querySelector('.prompt-line > .is-wrong') === seen]).toEqual([false, true])
    await wait(1800)
    expect((await now())[1]).toBe('is-wrong')
    await wait(150)
    expect(await now()).toEqual([BASE, '', ''])
  })

  it.each([
    [0, 'Finished with no mistakes'],
    [1, 'Finished with 1 correction'],
    [3, 'Finished with 3 corrections'],
  ])('the end with %i: %s, until the answer is asked for', async (totalMistakes, text) => {
    const r = await start()
    act(() => quiz.onComplete({ totalMistakes }))
    expect(await now()).toEqual([text, 'is-done', text])
    await wait(5000)
    expect(await now()).toEqual([text, 'is-done', text])
    r.rerender(<Card frozen />)
    expect((await now()).slice(1)).toEqual(['', ''])
  })

  it('a mistake in the last stroke comes first, then the end', async () => {
    await start()
    mistake(1)
    act(() => quiz.onComplete({ totalMistakes: 1 }))
    expect((await now()).slice(0, 2)).toEqual(['Wrong stroke', 'is-wrong'])
    await wait(2050)
    expect((await now()).slice(0, 2)).toEqual(['Finished with 1 correction', 'is-done'])
  })

  it('Clear, D and the next card bring back the first sentence and the frame', async () => {
    const r = await start()
    act(() => quiz.onComplete({ totalMistakes: 0 }))
    fireEvent.click(r.getByText('wipe'))
    expect(await now()).toEqual([BASE, '', ''])
    mistake(1)
    fireEvent.click(r.getByRole('radio', { name: /Free/ }))
    expect(await now()).toEqual([FREE, 'free', ''])
    fireEvent.click(r.getByRole('radio', { name: /Guided/ }))
    await wait(10)
    expect(await now()).toEqual([BASE, '', ''])
    mistake(1)
    r.rerender(<Card work="b" />)
    await wait(10)
    expect(await now()).toEqual([BASE, '', ''])
  })

  it('strokes that load slowly or not at all say so in the same place', async () => {
    let fail = (_: Error) => {}
    answer = () =>
      new Promise((_, no) => {
        fail = no
      })
    await start()
    expect((await now())[0]).toBe(BASE) // a quick load says nothing
    await wait(270)
    expect((await now())[0]).toBe('Loading the strokes…')
    await act(async () => {
      fail(new Error('no'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect((await now()).slice(0, 2)).toEqual(['The strokes could not load.', ''])
  })
})
