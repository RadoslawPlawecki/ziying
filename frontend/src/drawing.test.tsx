// Writing cards: Guided | Free above the canvas and the key D, for the shown card this once; C clears in both; a free
// drawing beside the correct character; a suggested rating in Guided only.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReviewPage from './pages/Review'
import SettingsPage from './pages/Settings'
import { rateGuard } from './rateGuard'
import { SettingsProvider } from './settings'
import { testSettings } from './testUtils'
import type { DrawingMode } from './api'

interface QuizOpts {
  onMistake: (s: object) => void
  onCorrectStroke: (s: object) => void
  onComplete: (s: object) => void
}
const { quizzes } = vi.hoisted(() => ({ quizzes: [] as QuizOpts[] }))
vi.mock('hanzi-writer', () => ({
  default: {
    create: (_el: HTMLElement, _c: string, opts: { charDataLoader: (c: string, ok: (d: unknown) => void, no: () => void) => void }) => {
      opts.charDataLoader(
        '?',
        () => {},
        () => {},
      )
      return {
        quiz: (q: QuizOpts) => {
          quizzes.push(q)
        },
        cancelQuiz() {},
        updateColor() {},
        animateCharacter() {},
        loopCharacterAnimation() {},
        showCharacter() {},
        hideCharacter() {},
        pauseAnimation() {},
        resumeAnimation() {},
      }
    },
  },
}))

const tick = (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
const press = (key: string, target: Element | Window = document.activeElement ?? window) =>
  act(async () => {
    fireEvent.keyDown(target, { key })
  })
const posted: { url: string; body: any }[] = []

/** A session of writing cards, one after another. */
const CROSS = [
  [
    [100, 500],
    [900, 500],
  ],
  [
    [500, 800],
    [500, 100],
  ],
]
/** `medians`: the strokes of every card's character, y upwards */
async function review(
  cards: { drawing: DrawingMode | null; strokes?: boolean; kind?: string; state?: string; prompt?: object }[],
  medians: number[][][] = CROSS,
) {
  let at = 0
  const card = (i: number) => ({
    card_id: 10 + i,
    kind: 'scene_write',
    kind_label: 'Scene (write)',
    state: 'new',
    level: 1,
    prompt: { keyword: `Key ${i}` },
    strokes: true,
    ...cards[i],
    buttons: [1, 2, 3, 4].map((r) => ({ rating: r, label: '', days: r, seconds: null })),
    reps: 0,
    lapses: 0,
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (init?.method === 'POST') posted.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
      if (url === '/api/sessions') return json({ session_id: 1 })
      if (url === '/api/sessions/1/next') return json({ done: false, card: card(at), counts: { learning: 0, review: 0, new: 1 }, reviewed: at })
      if (url === '/api/sessions/1/answer') {
        at += 1
        return json({ days: 1, seconds: null, due_at: '2027-01-28T03:00:00+00:00', title: '土 tǔ' })
      }
      if (url.endsWith('/strokes'))
        return json({
          strokes: medians.map(([p, q]) => `M ${p.join(' ')} L ${q.join(' ')}`),
          medians,
        })
      if (url.endsWith('/answer'))
        return json({
          card_id: 10 + at,
          kind: 'scene_write',
          used_by: [],
          item: {
            name: 'Name',
            text: '人口',
            meaning: 'Meaning',
            spots: [],
            chars: [],
            id: 1,
            hanzi: '土',
            keyword: `Key ${at}`,
            pinyin: 'tǔ',
            tone: 3,
            guest: null,
            place: null,
            spot: null,
            objects: [],
            scene: null,
            notes: null,
            audio: [],
          },
        })
      return json({})
    }),
  )
  render(
    <SettingsProvider initial={testSettings({ quiz_good_max_mistakes: 0, quiz_hard_max_mistakes: 2 })}>
      <ReviewPage params={new URLSearchParams('mode=due')} />
    </SettingsProvider>,
  )
  await screen.findByText('Key 0')
  await tick()
}
const chosen = () =>
  within(screen.getByRole('radiogroup', { name: 'Drawing' }))
    .getAllByRole('radio')
    .filter((r) => r.getAttribute('aria-checked') === 'true')
    .map((r) => r.querySelector('.segment-label')!.textContent)
const shown = () => (document.querySelector('.quiz') ? 'guided' : document.querySelector('.drawpad') ? 'free' : null)

/** One stroke on the free canvas. */
async function draw() {
  const c = document.querySelector('.drawpad canvas')!
  await act(async () => {
    fireEvent.pointerDown(c, { pointerId: 1, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(c, { pointerId: 1, clientX: 60, clientY: 60 })
    fireEvent.pointerUp(c, { pointerId: 1 })
  })
}

const clearRect = vi.fn()
beforeEach(() => {
  rateGuard.ms = 0
  posted.length = 0
  quizzes.length = 0
  clearRect.mockClear()
  window.HTMLMediaElement.prototype.pause = vi.fn()
  window.HTMLCanvasElement.prototype.setPointerCapture = vi.fn()
  window.HTMLCanvasElement.prototype.getContext = (() => ({ scale() {}, clearRect, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} })) as never
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Guided and Free', () => {
  it('a card starts in its own mode; D or a click switches this card only', async () => {
    await review([{ drawing: 'guided' }, { drawing: 'guided' }, { drawing: 'free' }])
    expect([shown(), chosen()]).toEqual(['guided', ['Guided']])
    ;(document.activeElement as HTMLElement).blur()
    await press('d')
    expect([shown(), chosen()]).toEqual(['free', ['Free']])
    await press('Enter')
    await press('3')
    await screen.findByText('Key 1')
    expect([shown(), chosen()]).toEqual(['guided', ['Guided']]) // its default again
    fireEvent.click(screen.getByRole('radio', { name: 'Free' }))
    expect(shown()).toBe('free')
    await press('Enter')
    await press('3')
    await screen.findByText('Key 2')
    expect([shown(), chosen()]).toEqual(['free', ['Free']])
  })

  it('nothing to type and nothing takes the focus: D, C and Enter act at once, on every card', async () => {
    const top = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    await review([{ drawing: 'free' }, { drawing: 'guided' }, { drawing: 'free', kind: 'object', prompt: { meaning: 'Key 2' } }])
    const idle = () => expect([document.activeElement, document.querySelector('input, textarea')]).toEqual([document.body, null])
    idle()
    clearRect.mockClear()
    await press('c')
    expect(clearRect).toHaveBeenCalledTimes(1)
    await press('d')
    expect(shown()).toBe('guided')
    top.mockClear()
    const down = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(300) // read on, down the answer
    await press('Enter')
    expect(document.querySelector('.answer-field, .typed-compare')).toBeNull()
    expect(top).not.toHaveBeenCalled() // the answer opens where the question was
    await press('3')
    await screen.findByText('Key 1')
    expect(top).toHaveBeenCalledWith(0, 0) // the next card starts at the top
    idle()
    await press('d')
    expect(shown()).toBe('free')
    await press('Enter')
    await press('3')
    await screen.findByText('Key 2')
    idle()
    await press('Enter')
    await press('3')
    // the mode is stored as it was when the answer was shown; no text goes with it
    expect(posted.filter((p) => p.url.endsWith('/answer')).map((p) => [p.body.drawing, p.body.typed_answer])).toEqual([
      ['guided', null],
      ['free', null],
      ['free', null],
    ])
    top.mockRestore()
    down.mockRestore()
  })

  it('a stroke takes the focus, and C and D act right after it', async () => {
    await review([{ drawing: 'free' }])
    clearRect.mockClear()
    await draw()
    expect(document.activeElement).toBe(document.querySelector('.drawpad canvas'))
    await press('c')
    expect(clearRect).toHaveBeenCalledTimes(1)
    await press('d')
    expect(shown()).toBe('guided')
    const host = document.querySelector('.quiz-host')!
    fireEvent.pointerDown(host)
    expect(document.activeElement).toBe(host)
    const before = quizzes.length
    await press('c')
    expect(quizzes.length).toBe(before + 1) // the guided drawing starts again
  })

  it('Free: the drawing beside the correct character, Space writes its strokes again; nothing drawn: only the correct one', async () => {
    await review([{ drawing: 'free' }, { drawing: 'free' }])
    await draw()
    await press('Enter')
    await waitFor(() => expect(document.querySelectorAll('.correct-strokes .stroke-num')).toHaveLength(2))
    const boxes = () => [...document.querySelectorAll<HTMLElement>('.drawpad-surface, .correct-box')].map((b) => [b.style.width, b.style.height])
    expect([document.querySelector('.pad-caption')?.textContent, document.querySelector('figcaption')?.textContent]).toEqual(['Yours', 'Correct'])
    expect(boxes()).toEqual([
      ['300px', '300px'],
      ['300px', '300px'],
    ])
    const plays = () => document.querySelector('.correct-strokes svg[data-play]')!.getAttribute('data-play')
    expect(plays()).toBe('0')
    await press(' ', window)
    expect(plays()).toBe('1')
    expect(document.querySelectorAll('.correct-strokes animate')).toHaveLength(2)
    await press('3', window)
    await screen.findByText('Key 1')
    await press('Enter')
    await waitFor(() => expect(document.querySelector('.correct-strokes')).not.toBeNull())
    expect(document.querySelector('.drawpad')).toBeNull()
  })

  it('without stroke data there is no control, D does nothing, and the correct character is a glyph', async () => {
    await review([{ drawing: 'free', strokes: false }])
    expect(screen.queryByRole('radiogroup', { name: 'Drawing' })).toBeNull()
    ;(document.activeElement as HTMLElement).blur()
    await press('d')
    expect(shown()).toBe('free')
    await press('Enter')
    await waitFor(() => expect(document.querySelector('.correct-glyph')?.textContent).toBe('土'))
  })
})

describe('the toolbar', () => {
  const clear = () => document.querySelector<HTMLButtonElement>('.writing-head .pad-clear')!
  const cap = () => [...document.querySelectorAll('.writing-head .segment')].find((s) => s.querySelector('kbd'))!.querySelector('.segment-label')!.textContent
  it('over the canvas in both modes, nothing under it; D stands in the mode it leads to; Clear is off while the canvas is empty', async () => {
    await review([{ drawing: 'free' }])
    expect([cap(), clear().disabled, document.querySelector('.drawpad')!.children.length]).toEqual(['Guided', true, 1])
    await draw()
    expect(clear().disabled).toBe(false)
    fireEvent.click(clear())
    expect(clear().disabled).toBe(true)
    await draw()
    await press('d')
    expect([cap(), clear().disabled]).toEqual(['Free', true]) // a new, empty canvas
    await act(async () => quizzes.at(-1)!.onMistake({ totalMistakes: 1, strokeNum: 0, isBackwards: false, drawnPath: { points: [] } }))
    expect(clear().disabled).toBe(true) // a wrong stroke does not stay
    await act(async () => quizzes.at(-1)!.onCorrectStroke({ totalMistakes: 1 }))
    expect(clear().disabled).toBe(false)
    await press('c')
    expect(clear().disabled).toBe(true)
  })
  it('the caps of D and C on every canvas, D only in the mode it leads to; the switch keeps the same parts in both states', async () => {
    const layout = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(0)
    await review([{ drawing: 'free' }, { drawing: 'free', kind: 'object', prompt: { meaning: 'Key 1' } }])
    const row = () => ({
      width: document.querySelector<HTMLElement>('.writing-head')!.style.width,
      canvas: document.querySelector<HTMLElement>('.drawpad-surface, .quiz-surface')!.style.width,
      caps: [...document.querySelectorAll('.writing-head kbd')].map((k) => `${k.parentElement!.textContent}`),
    })
    expect(row()).toEqual({ width: '300px', canvas: '300px', caps: ['GuidedD', 'Clear C'] })
    await press('Enter')
    await press('3')
    await screen.findByText('Key 1')
    expect(row()).toEqual({ width: '260px', canvas: '260px', caps: ['GuidedD', 'Clear C'] }) // an object's canvas
    await press('d')
    expect([shown(), row().caps]).toEqual(['guided', ['FreeD', 'Clear C']])
    layout.mockRestore()
  })
  it('the focus ring is there after Tab only: not on a new card, after a click, while drawing or after a key', async () => {
    await review([{ drawing: 'free' }])
    const canvas = () => document.querySelector<HTMLElement>('.drawpad canvas, .quiz-host')!
    const ring = () => canvas().hasAttribute('data-ring')
    expect([document.activeElement === canvas(), ring()]).toEqual([false, false])
    fireEvent.keyDown(window, { key: 'a' }) // the browser would show a ring for a click after a key press
    await draw()
    act(() => canvas().focus())
    expect(ring()).toBe(false)
    act(() => canvas().blur())
    fireEvent.keyDown(window, { key: 'Tab' })
    act(() => canvas().focus())
    expect([canvas().tabIndex, ring()]).toEqual([0, true])
    fireEvent.pointerDown(canvas())
    expect(ring()).toBe(false)
    await press('d')
    expect([shown(), document.activeElement === canvas(), ring()]).toEqual(['guided', false, false])
    expect(canvas().tabIndex).toBe(0)
  })
  it('after a free drawing is compared, "Yours" and "Correct" stand in its place, over the canvases', async () => {
    await review([{ drawing: 'free' }])
    await draw()
    await press('Enter')
    await waitFor(() => expect(document.querySelector('.correct-strokes')).not.toBeNull())
    expect(document.querySelector('.writing-head')).toBeNull()
    expect([
      document.querySelector('.drawpad')!.firstElementChild!.textContent,
      document.querySelector('.correct-strokes')!.firstElementChild!.textContent,
    ]).toEqual(['Yours', 'Correct'])
  })
})

describe('"Yours" after a free drawing: a number where each stroke began', () => {
  // jsdom has no pointer events with a place: mouse events of their names
  const at = (type: string, [x, y]: [number, number]) =>
    fireEvent(document.querySelector('.drawpad canvas')!, new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }))
  const stroke = (from: [number, number], ...to: [number, number][]) =>
    act(async () => {
      at('pointerdown', from)
      for (const p of to) at('pointermove', p)
      at('pointerup', to.at(-1) ?? from)
    })
  const discs = (box = '.drawpad') =>
    [...document.querySelectorAll(`${box} .stroke-num`)].map((g) => {
      const c = g.querySelector('circle')!
      return [g.textContent, Number(c.getAttribute('cx')), Number(c.getAttribute('cy')), Number(c.getAttribute('r'))]
    })
  const show = async (strokes = 2) => {
    await press('Enter')
    await waitFor(() => expect(document.querySelectorAll('.correct-strokes .stroke-num')).toHaveLength(strokes))
  }
  beforeEach(() => {
    window.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 300 }) as DOMRect
  })
  afterEach(() => {
    delete (window.HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).getBoundingClientRect
  })

  it('only after Show answer, in the order drawn; what draws nothing has none, and no number is left out', async () => {
    await review([{ drawing: 'free' }])
    await stroke([30, 60], [90, 60], [200, 70])
    await stroke([150, 150]) // pressed and let go
    await stroke([150, 150], [150, 150]) // a tap that reports a move to where it is
    expect(discs()).toEqual([])
    await stroke([120, 90], [120, 240])
    expect(document.querySelectorAll('.stroke-num')).toHaveLength(0)
    await show()
    expect(discs()).toEqual([
      ['1', 30, 60, 9],
      ['2', 120, 90, 9],
    ])
    expect(discs('.correct-strokes').map((d) => [d[0], d[3]])).toEqual([
      ['1', 9],
      ['2', 9],
    ])
    expect(document.querySelector('.rate.suggested')).toBeNull() // the drawing is not rated
  })
  it('a tap alone leaves the canvas empty: Clear stays off, and only the correct character is shown', async () => {
    await review([{ drawing: 'free' }])
    await stroke([150, 150], [150, 150])
    expect(document.querySelector<HTMLButtonElement>('.pad-clear')!.disabled).toBe(true)
    await show()
    expect(document.querySelector('.drawpad')).toBeNull()
  })
  it('Clear, another mode and the next card forget them', async () => {
    await review([{ drawing: 'free' }, { drawing: 'free' }])
    await stroke([30, 60], [90, 60])
    await press('c')
    await stroke([60, 90], [90, 90])
    await press('d')
    await press('d')
    expect(shown()).toBe('free')
    await stroke([120, 150], [90, 90])
    await press('c')
    await stroke([150, 210], [90, 90])
    await show()
    expect(discs()).toEqual([['1', 150, 210, 9]])
    await press('3', window)
    await screen.findByText('Key 1')
    await tick()
    await stroke([90, 30], [90, 90])
    await show()
    expect(discs()).toEqual([['1', 90, 30, 9]])
  })
  it('on a phone, where the square is shown smaller: at the same place in it, the disc as big; whole inside it at an edge', async () => {
    vi.stubGlobal('innerWidth', 390)
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /max-width: 759px/.test(q), addEventListener() {}, removeEventListener() {} }))
    await review([{ drawing: 'free' }])
    await stroke([150, 75], [90, 60]) // half way across, a quarter down
    await stroke([1, 299], [90, 60])
    await show()
    const side = parseFloat(document.querySelector<HTMLElement>('.drawpad-surface')!.style.width)
    expect(side).toBe(148) // two squares and 12 px in the 308 px of the card
    expect(discs()).toEqual([
      ['1', side / 2, side / 4, 9],
      ['2', 9, side - 2 - 9, 9],
    ])
  })
  it('nothing about the drawing is sent', async () => {
    await review([{ drawing: 'free' }])
    await stroke([30, 60], [90, 60])
    await show()
    await press('3', window)
    await waitFor(() => expect(posted.some((p) => p.url.endsWith('/answer'))).toBe(true))
    expect(Object.keys(posted.find((p) => p.url.endsWith('/answer'))!.body).sort()).toEqual([
      'answered_at',
      'card_id',
      'drawing',
      'quiz_mistakes',
      'rating',
      'source',
      'think_ms',
      'typed_answer',
    ])
  })

  describe('a red number for what is wrong or missing', () => {
    /** 在, roughly, y upwards */
    const ZAI = [
      [
        [250, 590],
        [745, 660],
      ],
      [
        [470, 840],
        [420, 585],
        [50, 155],
      ],
      [
        [260, 430],
        [285, 0],
      ],
      [
        [425, 315],
        [765, 360],
      ],
      [
        [560, 515],
        [580, 140],
      ],
      [
        [370, 95],
        [885, 110],
      ],
    ]
    const SIDE = 300
    const draw = async (...numbers: number[]) => {
      for (const n of numbers) {
        const m = ZAI[Math.abs(n) - 1].map(([x, y]): [number, number] => [(x * SIDE) / 1024, ((900 - y) * SIDE) / 1024])
        const [from, ...to] = n < 0 ? m.reverse() : m // below 0: from the wrong end
        await stroke(from, ...to)
      }
    }
    const red = (box: string) => [...document.querySelectorAll(`${box} .stroke-num.is-wrong`)].map((g) => Number(g.textContent))
    const reds = () => [red('.drawpad'), red('.correct-strokes')]
    const said = () => [
      document.getElementById(document.querySelector('.drawpad canvas')?.getAttribute('aria-describedby') ?? '')?.textContent ?? null,
      document.querySelector('.correct-replay')?.getAttribute('aria-description') ?? null,
    ]
    /** the page's text without what only screen readers get */
    const onScreen = () => {
      const copy = document.querySelector('.review')!.cloneNode(true) as Element
      copy.querySelectorAll('[hidden]').forEach((x) => x.remove())
      return copy.textContent
    }
    const loads = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/strokes')).length

    it.each([
      ['every stroke right', [1, 2, 3, 4, 5, 6], [], [], null, null],
      ['two swapped', [1, 2, 3, 5, 4, 6], [4, 5], [], 'Strokes 4 and 5 are out of order or wrong', null],
      ['one from the wrong end', [1, -2, 3, 4, 5, 6], [2], [], 'Stroke 2 is out of order or wrong', null],
      ['one missing', [1, 2, 3, 4, 5], [], [6], null, 'Stroke 6 was not drawn'],
      ['the first half', [1, 2, 3], [], [4, 5, 6], null, 'Strokes 4, 5 and 6 were not drawn'],
    ])('%s', async (_name, drawn, yours, correct, sayYours, sayCorrect) => {
      await review([{ drawing: 'free' }], ZAI)
      await draw(...drawn)
      expect(document.querySelectorAll('.stroke-num')).toHaveLength(0)
      expect(loads()).toBe(0)
      await show(6)
      expect(reds()).toEqual([yours, correct])
      expect(said()).toEqual([sayYours, sayCorrect])
      expect(loads()).toBe(1) // for both squares
      expect(onScreen()).not.toMatch(/out of order|not drawn|missing/i) // only screen readers get it
      expect(document.querySelector('.rate.suggested')).toBeNull()
    })
    it('one too many', async () => {
      await review([{ drawing: 'free' }], ZAI)
      await draw(1, 2, 3, 4, 5, 6)
      await stroke([270, 15], [270, 90])
      await show(6)
      expect(reds()).toEqual([[7], []])
    })
    it('writing the strokes again keeps the red discs; the strokes themselves never change', async () => {
      await review([{ drawing: 'free' }], ZAI)
      await draw(1, 2, 3, 5, 4)
      await show(6)
      expect(reds()).toEqual([[4, 5], [6]])
      const paths = () => [...document.querySelectorAll('.correct-strokes svg[data-play] g[transform] path')].map((x) => x.getAttributeNames().join())
      expect(new Set(paths())).toEqual(new Set(['d']))
      await press(' ')
      expect(document.querySelectorAll('.correct-strokes animate')).toHaveLength(6)
      expect(reds()).toEqual([[4, 5], [6]])
      expect(clearRect).not.toHaveBeenCalled() // the drawing is not painted again
    })
    it('Clear, another mode and the next card forget the strokes', async () => {
      await review([{ drawing: 'free' }, { drawing: 'free' }], ZAI)
      await draw(6, 5)
      await press('c')
      await draw(4, 3)
      await press('d')
      await press('d')
      await draw(1, 2, 3, 4, 5, 6)
      await show(6)
      expect(reds()).toEqual([[], []])
      await press('3', window)
      await screen.findByText('Key 1')
      await tick()
      await draw(1, 2, 3, 4, 6, 5)
      await show(6)
      expect(reds()).toEqual([[5, 6], []])
    })
    it('nothing drawn, or no stroke data: nothing is red', async () => {
      await review([{ drawing: 'free' }, { drawing: 'free', strokes: false }], ZAI)
      await show(6)
      expect(reds()).toEqual([[], []])
      expect(said()).toEqual([null, null])
      await press('3', window)
      await screen.findByText('Key 1')
      await tick()
      await draw(6, 1)
      await press('Enter')
      await waitFor(() => expect(document.querySelector('.correct-glyph')).not.toBeNull())
      expect(discs().map((d) => d[0])).toEqual(['1', '2'])
      expect(reds()).toEqual([[], []])
      expect(said()).toEqual([null, null])
    })
  })
})

describe('the suggested rating', () => {
  const mistake = () => act(async () => quizzes.at(-1)!.onMistake({ totalMistakes: 1, strokeNum: 0, isBackwards: true, drawnPath: { points: [] } }))
  const finish = (n = 0) => act(async () => quizzes.at(-1)!.onComplete({ totalMistakes: n }))
  const suggested = () => document.querySelector('.rate.suggested')?.getAttribute('data-rating') ?? null
  const line = () => document.querySelector('.suggestion')?.textContent ?? null
  const none = () => expect([suggested(), line(), document.querySelector('#suggestion-reason')]).toEqual([null, null, null])

  it('Guided suggests; strokes corrected before Clear still count', async () => {
    await review([{ drawing: 'guided' }])
    await mistake()
    ;(document.activeElement as HTMLElement).blur()
    await press('c')
    await finish()
    await press('Enter')
    expect([suggested(), line()]).toEqual(['2', 'Suggested from your drawing: Too hard, 1 mistake, 1 in the wrong direction']) // one stroke corrected: not Good
    await press('2')
    expect(posted.find((p) => p.url.endsWith('/answer'))!.body.quiz_mistakes).toBe(1)
  })

  it('Free suggests nothing and stores no corrections, also after a switch from Guided', async () => {
    await review([{ drawing: 'guided' }])
    await mistake()
    ;(document.activeElement as HTMLElement).blur()
    await press('d')
    await press('Enter')
    none()
    await press('3')
    expect(posted.find((p) => p.url.endsWith('/answer'))!.body.quiz_mistakes).toBeNull()
  })
})

// a guided canvas reports once more while it goes: that must not reach the card after it (feedback of 29 December)
describe('the card after a guided drawing', () => {
  const act1 = (what: 'mistake' | 'finish') =>
    act(async () => {
      const q = quizzes.at(-1)!
      if (what === 'mistake') q.onMistake({ totalMistakes: 1, strokeNum: 0, isBackwards: false, drawnPath: { points: [] } })
      else q.onComplete({ totalMistakes: 1 })
    })
  const shownNone = () =>
    expect([document.querySelector('.rate.suggested'), document.querySelector('.suggestion'), document.querySelector('#suggestion-reason')]).toEqual([
      null,
      null,
      null,
    ])
  const answers = () => posted.filter((p) => p.url.endsWith('/answer')).map((p) => p.body.quiz_mistakes)
  const PROMPTS = { guest: { initial: 'tu-' }, place: { final: '-ei' }, scene_read: { hanzi: '找' }, word_read: { word: '人口' } }

  it.each(Object.entries(PROMPTS).flatMap(([kind, prompt]) => ['new', 'learning', 'review'].map((state) => [kind, state, prompt] as const)))(
    '%s, %s: no canvas, never a suggestion',
    async (kind, state, prompt) => {
      await review([{ drawing: 'guided' }, { drawing: null, strokes: false, kind, state, prompt }])
      await act1('mistake')
      await act1('finish')
      await press('Enter', window)
      expect(document.querySelector('.rate.suggested')).not.toBeNull()
      await press('2', window)
      await waitFor(() => expect(document.querySelector(`.review.kind-${kind}`)).not.toBeNull())
      await tick()
      await press('Enter', window)
      await waitFor(() => expect(document.querySelectorAll('.rate')).toHaveLength(4))
      shownNone()
      await press('Enter', window)
      expect(answers()).toEqual([1, null])
    },
  )

  it.each(['guided', 'free'] as const)('a %s card not drawn on: no suggestion, no mistakes of the card before, also after D twice', async (drawing) => {
    await review([{ drawing: 'guided' }, { drawing }])
    await act1('mistake')
    await press('Enter', window)
    shownNone() // shown before it was finished
    await press('3', window)
    await screen.findByText('Key 1')
    ;(document.activeElement as HTMLElement).blur()
    await press('d')
    await press('d')
    await press('Enter', window)
    shownNone()
    await press('3', window)
    expect(answers()).toEqual([1, null])
  })
})

describe('Settings: Drawing mode', () => {
  it.each([
    ['by_state', false],
    ['guided', false],
    ['free', true],
  ] as const)('%s: the two limits of the guided drawing are off: %s', async (mode, off) => {
    const data = { ...testSettings({ drawing_mode: mode }), param_docs: {}, default_params: {}, version: '0' }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => new Response(JSON.stringify(url === '/api/settings' ? data : {}), { status: url === '/api/settings' ? 200 : 404 })),
    )
    render(
      <SettingsProvider initial={testSettings()}>
        <SettingsPage />
      </SettingsProvider>,
    )
    const inputs = await screen.findAllByLabelText(/^Guided drawing: suggest/)
    expect(inputs.map((i) => (i as HTMLInputElement).disabled)).toEqual([off, off])
    expect(!!screen.queryByText('Free drawing checks no strokes, so it suggests no rating.')).toBe(off)
  })
})
