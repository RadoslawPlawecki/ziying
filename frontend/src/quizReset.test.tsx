/* The writing quiz starts afresh for every card shown, also when the same card comes back (a learning step):
   its message ("2 strokes corrected so far") and its state never carry over. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

type QuizOpts = { onMistake: (s: { totalMistakes: number }) => void }
const writers: { quiz?: QuizOpts; cancelled: boolean; opts: Record<string, unknown>; played: number }[] = []

vi.mock('hanzi-writer', () => ({
  default: {
    create: (_el: Element, _c: string, opts: { charDataLoader: (c: string, ok: (d: unknown) => void, err: (e: unknown) => void) => void }) => {
      const w = { quiz: undefined as QuizOpts | undefined, cancelled: false, opts: opts as unknown as Record<string, unknown>, played: 0 }
      writers.push(w)
      opts.charDataLoader('?', () => {}, () => {})
      return {
        quiz: (q: QuizOpts) => { w.quiz = q },
        cancelQuiz: () => { w.cancelled = true },
        updateColor: () => {},
        hideCharacter: async () => { w.played += 1 },
        showCharacter: async () => {},
        highlightStroke: async () => {},
        animateStroke: async () => {},
      }
    },
  },
}))

afterEach(() => { cleanup(); vi.unstubAllGlobals(); writers.length = 0 })

const card = { card_id: 7, kind: 'scene_write', kind_label: 'Scene (write)', state: 'learning', level: 1, prompt: { keyword: 'Soil' }, quiz: true,
  buttons: [1, 2, 3, 4].map((r) => ({ rating: r, label: '', interval: '1 d', days: 1 })), reps: 1, lapses: 0 }

describe('writing quiz between cards', () => {
  it('resets its message and state when the next card loads, even the same card again', async () => {
    let step = 0
    mockFetch((url, method) => {
      if (url === '/api/sessions' && method === 'POST') return { session_id: 1 }
      if (url === '/api/sessions/1/next') {
        const n = { done: false, phase: 'reviews', card, counts: { learning: 1, review: 0, new: 0 }, reviewed: step, progress: { done: step, left: 1 } }
        step += 1
        return n
      }
      if (url === '/api/cards/7/strokes') return { strokes: [], medians: [] }
      if (url === '/api/cards/7/answer') return { card_id: 7, kind: 'scene_write', used_by: [], item: { id: 1, hanzi: '土', keyword: 'Soil', pinyin: 'tǔ', objects: [], audio: [] }, media: {} }
      return {}
    })
    window.HTMLMediaElement.prototype.pause = vi.fn()
    const { default: ReviewPage } = await import('./pages/Review')
    render(<SettingsProvider initial={testSettings()}><ReviewPage params={new URLSearchParams('mode=due')} /></SettingsProvider>)
    await act(async () => { await tick(40) })
    expect(writers.filter((w) => w.quiz)).toHaveLength(1)
    const status = () => document.querySelector('.quiz-status')?.textContent

    act(() => writers.find((w) => w.quiz)!.quiz!.onMistake({ totalMistakes: 2 }))
    expect(status()).toBe('2 strokes corrected so far')

    fireEvent.keyDown(window, { key: 'Enter' })
    await act(async () => { fireEvent.keyDown(window, { key: '1' }) }) // Incorrect: the same card comes straight back
    await act(async () => { await tick(40) })

    expect(screen.getByText('Soil')).toBeTruthy()
    // (the answer side's stroke animation is a writer too; only quizzes count here)
    const quizzes = writers.filter((w) => w.quiz)
    expect(step).toBe(2)
    expect(quizzes).toHaveLength(2) // a new quiz, not the old one reused
    expect(quizzes[0].cancelled).toBe(true)
    expect(status()).not.toContain('corrected')
    expect(document.querySelectorAll('.quiz')).toHaveLength(1)
  })
})

describe('reduced motion', () => {
  const reduced = (on: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
  const strokeData = () => mockFetch(() => ({ strokes: ['M 0 0', 'M 1 1'], medians: [[[0, 0], [1, 1]], [[0, 0], [1, 1]]] }))

  it('the strokes play by themselves, but under reduced motion only when asked to', async () => {
    const { GlyphSlot } = await import('./components/CardLayout')
    for (const on of [false, true]) {
      reduced(on)
      strokeData()
      render(<SettingsProvider initial={testSettings()}><GlyphSlot glyph="土" mode="animate" /></SettingsProvider>)
      await act(async () => { await tick(30) })
      const w = writers.at(-1)!
      expect([w.opts.showCharacter, w.played]).toEqual(on ? [true, 0] : [false, 1])
      await act(async () => { fireEvent.click(screen.getByRole('img', { name: 'Stroke order of 土' })) })
      expect(w.played).toBe(on ? 1 : 2)
      cleanup()
    }
  })

  it('the writing quiz draws without fades or flashes', async () => {
    const { default: WritingQuiz } = await import('./components/WritingQuiz')
    for (const on of [false, true]) {
      reduced(on)
      strokeData()
      render(<SettingsProvider initial={testSettings()}><WritingQuiz cardId={1} onChange={() => {}} /></SettingsProvider>)
      await act(async () => { await tick() })
      const { strokeFadeDuration, drawingFadeDuration, highlightOnComplete } = writers.at(-1)!.opts
      expect([strokeFadeDuration, drawingFadeDuration, highlightOnComplete]).toEqual(on ? [0, 0, false] : [undefined, undefined, undefined])
      cleanup()
    }
  })
})
