import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SettingsResponse } from './api'
import Sidebar from './components/Sidebar'
import ReviewPage, { typedPayload } from './pages/Review'
import { DEFAULT_LABELS, SettingsProvider } from './settings'

function settings(over: Record<string, unknown> = {}, labels: Record<string, string> = {}): SettingsResponse {
  return {
    settings: {
      scheduler: { name: 'sm2-steps', params: {} },
      new_per_day: 10,
      new_words_per_day: 5,
      word_unlock: 'introduced',
      introduce_lowest_level_first: true,
      labels_preset: 'memory-palace',
      labels: {},
      appearance_mode: 'dark',
      light_theme: 'sky',
      dark_theme: 'focus',
      ui_font: 'source-sans-3',
      scene_font: 'same',
      background_patterns: 'on',
      sidebar_library_open: true,
      day_start_hour: 4,
      mastered_interval_days: 21,
      autoplay_audio: true,
      autoplay_gif: true,
      loop_gif: false,
      rating_sounds: false,
      rating_sound_volume: 40,
      quiz_good_max_mistakes: 0,
      quiz_hard_max_mistakes: 2,
      drawing_mode: 'by_state',
      ...over,
    },
    guest_categories: [
      { id: 1, name: 'Neighbours', guests: 0 },
      { id: 2, name: 'Work', guests: 0 },
    ],
    labels: { preset: 'custom', labels: { ...DEFAULT_LABELS, ...labels }, presets: {}, preset_titles: {}, keys: Object.keys(DEFAULT_LABELS) },
  }
}

const CARD = {
  card_id: 7,
  kind: 'scene_read',
  kind_label: 'Scene (read)',
  state: 'new',
  level: 14,
  prompt: { hanzi: '土' },
  quiz: false,
  buttons: [1, 2, 3, 4].map((r) => ({ rating: r, label: '', days: r, seconds: null })),
  reps: 0,
  lapses: 0,
}
const ANSWER = {
  card_id: 7,
  kind: 'scene_read',
  used_by: [],
  item: {
    id: 1,
    hanzi: '土',
    keyword: 'Clay',
    pinyin: 'tǔ',
    tone: 3,
    guest: null,
    place: null,
    spot: null,
    objects: [],
    scene: 'A {keyword:Clay} scene.',
    notes: null,
    sketch_path: null,
    source_url: null,
    audio: [],
    stroke_gif_url: '/media/strokes/tu.gif',
  },
  media: { audio: '/media/audio/syllables/tu3.mp3', gif: '/media/strokes/tu.gif' },
}

let posted: { url: string; body: unknown }[] = []

function mockApi() {
  posted = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (init?.method === 'POST') posted.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
      if (url === '/api/sessions' && init?.method === 'POST') return json({ session_id: 1 })
      if (url === '/api/sessions/1/next') return json({ done: false, card: CARD, counts: { learning: 0, review: 0, new: 1 }, reviewed: 0 })
      if (url === '/api/sessions/1/answer') return json({ days: 13, seconds: null, due_at: '2027-01-28T03:00:00+00:00', title: '土 tǔ' })
      if (url === '/api/cards/7/answer') return json(ANSWER)
      if (url.startsWith('/resources/strokes/')) return new Response('', { status: 404 }) // no stroke data: the stored GIF
      return json({})
    }),
  )
}

const play = vi.fn(() => Promise.resolve())

beforeEach(() => {
  mockApi()
  play.mockClear()
  window.HTMLMediaElement.prototype.play = play
  window.HTMLMediaElement.prototype.pause = vi.fn()
  window.HTMLCanvasElement.prototype.getContext = (() => null) as never
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function startReview(over: Record<string, unknown> = {}) {
  render(
    <SettingsProvider initial={settings(over)}>
      <ReviewPage params={new URLSearchParams('mode=due')} />
    </SettingsProvider>,
  )
  await screen.findByText('土')
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20))
  }) // the answer side is fetched ahead
}

describe('free drawing', () => {
  it('a writing card drawn freely: a plain pad, then the character with its strokes numbered beside it; the user rates', async () => {
    window.HTMLCanvasElement.prototype.getContext = (() => ({ scale() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} })) as never
    const WRITE = { ...CARD, kind: 'scene_write', kind_label: 'Scene (write)', prompt: { keyword: 'Clay' }, drawing: 'free', strokes: true }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })
        if (init?.method === 'POST') posted.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
        if (url === '/api/sessions' && init?.method === 'POST') return json({ session_id: 1 })
        if (url === '/api/sessions/1/next') return json({ done: false, card: WRITE, counts: { learning: 0, review: 0, new: 1 }, reviewed: 0 })
        if (url === '/api/sessions/1/answer') return json({ days: 13, seconds: null, due_at: '2027-01-28T03:00:00+00:00', title: '土 tǔ' })
        if (url === '/api/cards/7/answer') return json({ ...ANSWER, kind: 'scene_write' })
        if (url === '/api/cards/7/strokes')
          return json({
            strokes: ['M 100 100 L 900 100', 'M 500 800 L 500 0'],
            medians: [
              [
                [100, 500],
                [900, 500],
              ],
              [
                [500, 800],
                [500, 100],
              ],
            ],
          })
        return json({})
      }),
    )
    render(
      <SettingsProvider initial={settings({ drawing_mode: 'free' })}>
        <ReviewPage params={new URLSearchParams('mode=due')} />
      </SettingsProvider>,
    )
    await screen.findByText('Draw the character, then compare.', { ignore: '.prompt-room' })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    }) // the key handler of the new card is attached
    expect(document.querySelector('.drawpad')).not.toBeNull()
    expect(document.querySelector('.quiz')).toBeNull()
    expect(document.querySelector('.correct-strokes')).toBeNull() // not before the answer
    fireEvent.keyDown(window, { key: 'Enter' })
    await waitFor(() => expect(document.querySelectorAll('.correct-strokes .stroke-num')).toHaveLength(2))
    expect([...document.querySelectorAll('.correct-strokes text')].map((t) => t.textContent)).toEqual(['1', '2'])
    expect(document.querySelectorAll('.correct-strokes path')).toHaveLength(2)
    expect(document.querySelector('#suggestion-reason')).toBeNull() // no suggested rating: the user compares
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    })
    expect(posted.filter((p) => p.url.endsWith('/answer')).map((p) => (p.body as { rating: number }).rating)).toEqual([3])
  })

  it('a word card after a freely drawn writing card has no drawing pad: Meaning, then Pinyin, the Tab cap in Meaning', async () => {
    window.HTMLCanvasElement.prototype.getContext = (() => ({ scale() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} })) as never
    const WRITE = { ...CARD, kind: 'scene_write', kind_label: 'Scene (write)', prompt: { keyword: 'Clay' }, drawing: 'free', strokes: true }
    const WORD = { ...CARD, card_id: 8, kind: 'word_read', kind_label: 'Word', prompt: { word: '土地' }, drawing: null, strokes: false }
    let served = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })
        if (init?.method === 'POST') posted.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
        if (url === '/api/sessions' && init?.method === 'POST') return json({ session_id: 1 })
        if (url === '/api/sessions/1/next') {
          served += 1
          return json({ done: false, card: served === 1 ? WRITE : WORD, counts: { learning: 0, review: 0, new: 2 }, reviewed: served - 1 })
        }
        if (url === '/api/sessions/1/answer') return json({ days: 13, seconds: null, due_at: '2027-01-28T03:00:00+00:00', title: '土 tǔ' })
        if (url === '/api/cards/7/answer') return json({ ...ANSWER, kind: 'scene_write' })
        if (url === '/api/cards/7/strokes')
          return json({
            strokes: ['M 100 100 L 900 100'],
            medians: [
              [
                [100, 500],
                [900, 500],
              ],
            ],
          })
        return json({})
      }),
    )
    render(
      <SettingsProvider initial={settings({ drawing_mode: 'free' })}>
        <ReviewPage params={new URLSearchParams('mode=due')} />
      </SettingsProvider>,
    )
    await screen.findByText('Draw the character, then compare.', { ignore: '.prompt-room' })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    }) // the key handler of the new card is attached
    fireEvent.keyDown(window, { key: 'Enter' })
    await waitFor(() => expect(document.querySelector('.correct-strokes')).not.toBeNull())
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    })
    await screen.findByText('土地')
    expect(document.querySelector('.card-layout.card-word_read')).not.toBeNull()
    expect(document.querySelector('.drawpad, .correct-strokes, .writing')).toBeNull()
    expect([...document.querySelectorAll('.answer-pair > .answer-field .field-label')].map((l) => l.textContent)).toEqual(['Meaning', 'Pinyin'])
    const caps = () => [...document.querySelectorAll('.answer-pair > .answer-field')].map((f) => f.querySelector('.field-head .key-hint')?.textContent ?? '')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Meaning')))
    expect(caps()).toEqual(['', 'Tab'])
    fireEvent.keyDown(screen.getByLabelText('Meaning'), { key: 'Tab' })
    expect(caps()).toEqual(['Tab', ''])
    expect(['Meaning', 'Pinyin'].map((l) => document.getElementById(screen.getByLabelText(l).getAttribute('aria-describedby')!)?.textContent)).toEqual([
      'Press Tab to move to Pinyin',
      'Press Tab to move to Meaning',
    ])
  })
})

describe('review playback', () => {
  it('the prompt side shows no media; revealing starts the audio and the GIF', async () => {
    await startReview()
    expect(document.body.innerHTML).not.toContain('/media/')
    expect(document.querySelector('[data-autoplay]')).toBeNull()
    expect(play).not.toHaveBeenCalled()
    // the prompt shows the character once, in the glyph slot
    expect(screen.getAllByText('土')).toHaveLength(1)
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(play).toHaveBeenCalledTimes(1)
    // the answer plays the stroke order in the same slot instead of the static character
    await waitFor(() => expect(document.querySelector('.glyph-slot .gif-tile')?.getAttribute('data-autoplay')).toBe('true'))
    expect(screen.queryByText('土')).toBeNull()
    expect(document.querySelectorAll('.glyph-slot')).toHaveLength(1)
    expect(screen.getAllByText('Clay')[0].closest('.char-header')).not.toBeNull()
    // P replays the audio
    fireEvent.keyDown(window, { key: 'p' })
    expect(play).toHaveBeenCalledTimes(2)
    // nothing is rated until the user presses 1-4
    expect(posted.filter((p) => p.url.endsWith('/answer'))).toHaveLength(0)
    await act(async () => {
      fireEvent.keyDown(window, { key: '2' })
    })
    expect(posted.filter((p) => p.url.endsWith('/answer')).map((p) => (p.body as { rating: number }).rating)).toEqual([2])
  })

  it('a card without stroke data or GIF can still be rated, twice in a row', async () => {
    // hanzi-writer throws synchronously from showCharacter once its data failed to load (e.g. a component);
    // that used to leave the rating lock on, so neither 1-4 nor the buttons did anything
    ANSWER.media.gif = null as never
    ANSWER.item.stroke_gif_url = null as never
    try {
      await startReview()
      fireEvent.keyDown(window, { key: 'Enter' })
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20))
      }) // stroke data 404s
      await act(async () => {
        fireEvent.keyDown(window, { key: '3' })
      })
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20))
      })
      fireEvent.keyDown(window, { key: 'Enter' })
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20))
      })
      await act(async () => {
        fireEvent.keyDown(window, { key: '4' })
      })
      const ratings = posted.filter((p) => p.url.endsWith('/answer')).map((p) => (p.body as { rating: number }).rating)
      expect(ratings).toEqual([3, 4])
    } finally {
      ANSWER.media.gif = '/media/strokes/tu.gif'
      ANSWER.item.stroke_gif_url = '/media/strokes/tu.gif'
    }
  })

  it('scene_read: Tab and Shift+Tab stay in the keyword and pinyin fields', async () => {
    await startReview()
    const keyword = screen.getByLabelText('Keyword') as HTMLInputElement
    const pinyin = screen.getByLabelText('Pinyin') as HTMLInputElement
    expect(document.activeElement).toBe(keyword)
    fireEvent.keyDown(keyword, { key: 'Tab' })
    expect(document.activeElement).toBe(pinyin)
    fireEvent.keyDown(pinyin, { key: 'Tab' }) // never into the page: back to the keyword
    expect(document.activeElement).toBe(keyword)
    fireEvent.keyDown(keyword, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(pinyin)
    fireEvent.keyDown(pinyin, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(keyword)
  })

  it('the scene, with the keyword highlighted in it, is nowhere on the page before the answer is shown', async () => {
    await startReview() // the answer is fetched ahead by now
    expect(document.querySelector('.scene-mark')).toBeNull()
    expect(document.documentElement.outerHTML).not.toMatch(/Clay|\{keyword/)
    fireEvent.keyDown(screen.getByLabelText('Pinyin'), { key: 'Enter' })
    await waitFor(() => expect(document.querySelector('.scene-mark.is-keyword')?.textContent).toBe('Clay'))
  })

  it('scene_read: the Tab key cap stands after the label of the field that Tab goes to, none without the focus; screen readers get a sentence', async () => {
    await startReview()
    const keyword = screen.getByLabelText('Keyword') as HTMLInputElement
    const pinyin = screen.getByLabelText('Pinyin') as HTMLInputElement
    const caps = () => [...document.querySelectorAll<HTMLElement>('.key-hint')].map((k) => [k.tagName, k.textContent, k.previousElementSibling?.textContent])
    act(() => keyword.focus())
    expect(caps()).toEqual([['KBD', 'Tab', 'Pinyin']])
    fireEvent.keyDown(keyword, { key: 'Tab' })
    expect(document.activeElement).toBe(pinyin)
    expect(caps()).toEqual([['KBD', 'Tab', 'Keyword']])
    fireEvent.keyDown(pinyin, { key: 'Tab', shiftKey: true })
    expect(caps()).toEqual([['KBD', 'Tab', 'Pinyin']])
    expect(document.querySelector('.key-hint')!.getAttribute('aria-hidden')).toBe('true')
    // "Optional" stays the last in both heads, and neither field keeps room for a cap
    expect([...document.querySelectorAll('.field-head')].map((h) => h.lastElementChild!.textContent)).toEqual(['Optional', 'Optional'])
    expect(document.querySelector('.hint-input')).toBeNull()
    const said = (el: HTMLElement) => document.getElementById(el.getAttribute('aria-describedby')!)?.textContent
    expect([said(keyword), said(pinyin)]).toEqual(['Press Tab to move to Pinyin', 'Press Tab to move to Keyword'])
    act(() => keyword.blur())
    expect(caps()).toEqual([])
    act(() => pinyin.focus())
    fireEvent.keyDown(pinyin, { key: 'Enter' })
    await waitFor(() => expect(document.querySelector('.typed-compare')).not.toBeNull())
    expect(caps()).toEqual([])
  })

  it('scene_read: the pinyin field turns tone numbers into marks and stays editable', async () => {
    await startReview()
    const pinyin = screen.getByLabelText('Pinyin') as HTMLInputElement
    for (const [typed, shown] of [
      ['lv4', 'lǜ'],
      ['ni3', 'nǐ'],
      ['ma5', 'ma'],
      ['tu3', 'tǔ'],
    ]) {
      fireEvent.change(pinyin, { target: { value: typed } })
      expect(pinyin.value).toBe(shown)
    }
    fireEvent.change(pinyin, { target: { value: 'tǔ x' } }) // still editable after the conversion
    expect(pinyin.value).toBe('tǔ x')
    expect(pinyin.readOnly).toBe(false)
  })

  it('scene_read: Enter reveals; the answer shows what was typed; keyword and pinyin are logged apart', async () => {
    await startReview()
    const keyword = screen.getByLabelText('Keyword') as HTMLInputElement
    const pinyin = screen.getByLabelText('Pinyin') as HTMLInputElement
    fireEvent.change(keyword, { target: { value: ' clay ' } })
    fireEvent.change(pinyin, { target: { value: 'tu3' } })
    fireEvent.keyDown(pinyin, { key: 'Enter' }) // Enter in either field shows the answer
    const lines = await screen.findByLabelText('Your answer')
    const rows = [...lines.querySelectorAll('.tc-row')].map((r) => r.textContent)
    expect(rows).toEqual(['You typed', 'KeywordClayYou typed clay', 'PinyintǔYou typed tǔ']) // the heading row, then plain rows, never marked
    expect(lines.querySelector('.tc-head')!.textContent).toBe('You typed')
    expect(lines.querySelectorAll('svg')).toHaveLength(0)
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    })
    const body = posted.find((p) => p.url.endsWith('/answer'))!.body as Record<string, unknown>
    expect(body).toMatchObject({ rating: 3, typed_keyword: 'clay', typed_pinyin: 'tǔ' })
    expect(body).not.toHaveProperty('typed_answer')
  })

  it('an empty field shows as "nothing" on the answer side', async () => {
    await startReview()
    fireEvent.change(screen.getByLabelText('Pinyin'), { target: { value: 'tǔ' } })
    fireEvent.keyDown(window, { key: 'Enter' })
    const lines = await screen.findByLabelText('Your answer')
    expect(lines.querySelectorAll('.tc-row')[1].textContent).toBe('KeywordClayYou typed —')
  })

  it('builds the logged answer: two columns for two-field cards, typed_answer for the others', () => {
    expect(typedPayload('scene_read', ' clay ', 'tǔ')).toEqual({ typed_keyword: 'clay', typed_pinyin: 'tǔ' })
    expect(typedPayload('scene_read', '', ' ')).toEqual({ typed_keyword: null, typed_pinyin: null })
    expect(typedPayload('word_read', 'half', '')).toEqual({ typed_keyword: 'half', typed_pinyin: null })
    expect(typedPayload('guest', ' Charles ', 'ignored')).toEqual({ typed_answer: 'Charles' })
    expect(typedPayload('guest', '', '')).toEqual({ typed_answer: null })
  })

  it('with the playback settings off nothing autoplays', async () => {
    await startReview({ autoplay_audio: false, autoplay_gif: false })
    fireEvent.keyDown(window, { key: 'Enter' })
    await waitFor(() => expect(document.querySelector('.glyph-slot .gif-tile')?.getAttribute('data-autoplay')).toBe('false'))
    expect(play).not.toHaveBeenCalled()
  })

  it('shows the card type and rating labels from the custom labels', async () => {
    render(
      <SettingsProvider initial={settings({}, { review_scene_read: 'Reading drill', rating_2: 'Hard' })}>
        <ReviewPage params={new URLSearchParams('mode=due')} />
      </SettingsProvider>,
    )
    expect(await screen.findByText('Reading drill')).toBeTruthy()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(await screen.findByText('Hard')).toBeTruthy()
  })
})

describe('labels', () => {
  it('the sidebar: main pages, the Library in the custom vocabulary, counts, the current page marked', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ version: '0.6.0', repository_url: null }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
      ),
    )
    const counts = { due: 4, characters: 62, words: 0, guests: 21, places: 13, objects: 30, attention: 0 }
    render(
      <SettingsProvider initial={settings({}, { guests: 'Visitors', places: 'Venues', objects: 'Things' })}>
        <Sidebar path="/library/guests" collapsed={false} onToggle={() => {}} counts={counts} onSearch={() => {}} />
      </SettingsProvider>,
    )
    const items = Array.from(document.querySelectorAll('.sidebar .nav-item')).map((a) => a.querySelector('.nav-text')?.textContent)
    // Needs attention is hidden while nothing needs it
    // then the footer
    expect(items).toEqual([
      'Dashboard',
      'Review',
      'Levels',
      'Characters',
      'Words',
      'Visitors',
      'Venues',
      'Things',
      'Import and backup',
      'Settings',
      'Dark',
      'What’s new',
    ])
    expect(document.querySelector('.sidebar a[aria-current="page"] .nav-text')?.textContent).toBe('Visitors')
    expect(document.querySelector('a[href="#/review?mode=due"] .nav-count')?.textContent).toBe('4')
    expect(document.querySelector('a[href="#/library/words"] .nav-count')).toBeNull() // 0: no count
    expect(document.querySelector('.sidebar .brush-mark')).toBeNull() // v0.6.1: the current item is a tint, no brush mark
    expect(document.querySelector('.side-section-head .nav-text')?.textContent).toBe('Library') // sentence case
    expect(document.querySelector('.sidebar .brand-mark')?.textContent).toBe('字影') // the logo, no seal
  })
})

describe('word cards', () => {
  const WORD_CARD = { ...CARD, card_id: 9, kind: 'word_read', kind_label: 'Word review', prompt: { word: '人口' } }
  const WORD_ANSWER = {
    card_id: 9,
    kind: 'word_read',
    item: {
      id: 3,
      text: '人口',
      pinyin: 'rénkǒu',
      meaning: 'Population',
      notes: 'A note.',
      level: 14,
      chars: [
        { hanzi: '人', character_id: 5, keyword: 'Person', missing: false, unlocks: true },
        { hanzi: '口', character_id: null, keyword: null, missing: true, unlocks: false },
      ],
    },
  }
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })
        if (init?.method === 'POST') posted.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
        if (url === '/api/sessions' && init?.method === 'POST') return json({ session_id: 1 })
        if (url === '/api/sessions/1/next') return json({ done: false, card: WORD_CARD, counts: { learning: 0, review: 0, new: 1 }, reviewed: 0 })
        if (url === '/api/sessions/1/answer') return json({ days: 13, seconds: null, due_at: '2027-01-28T03:00:00+00:00', title: '土 tǔ' })
        if (url === '/api/cards/9/answer') return json(WORD_ANSWER)
        return json({})
      }),
    )
  })

  it('shows the word, then meaning, pinyin and character chips; no audio and P does nothing', async () => {
    render(
      <SettingsProvider initial={settings()}>
        <ReviewPage params={new URLSearchParams('mode=due')} />
      </SettingsProvider>,
    )
    expect((await screen.findByText('人口')).className).toContain('word-slot')
    expect(screen.getByLabelText('Meaning')).toBeTruthy()
    expect(screen.getByLabelText('Pinyin')).toBeTruthy()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
    fireEvent.keyDown(window, { key: 'Enter' })
    // in the header and, as the correct answer, next to what was typed
    expect((await screen.findAllByText('Population')).length).toBe(2)
    expect(screen.getAllByText('rénkǒu').length).toBe(2)
    expect(screen.getByText('Person').closest('a')?.getAttribute('href')).toBe('#/characters/5')
    expect(screen.getByText('Create character card').closest('a')?.getAttribute('href')).toBe('#/characters/new?hanzi=%E5%8F%A3')
    expect(document.querySelector('audio, .audio-btn, [aria-label*="audio" i]')).toBeNull()
    expect(document.body.textContent).not.toContain('P audio')
    fireEvent.keyDown(window, { key: 'p' })
    expect(play).not.toHaveBeenCalled()
  })
  it('meaning and pinyin work like keyword and pinyin: Tab stays in them, both are logged apart', async () => {
    render(
      <SettingsProvider initial={settings()}>
        <ReviewPage params={new URLSearchParams('mode=due')} />
      </SettingsProvider>,
    )
    await screen.findByText('人口')
    const meaning = screen.getByLabelText('Meaning') as HTMLInputElement
    const pinyin = screen.getByLabelText('Pinyin') as HTMLInputElement
    meaning.focus()
    fireEvent.keyDown(meaning, { key: 'Tab' })
    expect(document.activeElement).toBe(pinyin)
    fireEvent.keyDown(pinyin, { key: 'Tab' })
    expect(document.activeElement).toBe(meaning)
    fireEvent.change(meaning, { target: { value: 'population' } })
    fireEvent.change(pinyin, { target: { value: 'ren2kou3' } })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
    fireEvent.keyDown(meaning, { key: 'Enter' })
    await screen.findByLabelText('Your answer')
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    })
    expect(posted.find((p) => p.url.endsWith('/answer'))!.body).toMatchObject({ typed_keyword: 'population', typed_pinyin: 'rénkǒu' })
  })
})

describe('word editor', () => {
  it('lists what is missing before Save is enabled', async () => {
    const { wordMissing } = await import('./pages/Words')
    const f = { text: '', pinyin: '', meaning: '', level: '', order: '', notes: '' }
    expect(wordMissing(f)).toEqual(['word', 'pinyin', 'meaning', 'level'])
    expect(wordMissing({ ...f, text: '人', pinyin: 'ren', meaning: 'x', level: '1' })).toEqual(['word (at least 2 hanzi)', 'pinyin (with tone marks)'])
    expect(wordMissing({ ...f, text: '人口', pinyin: 'ren2 kou3', meaning: 'Population', level: '14' })).toEqual([])
    expect(wordMissing({ ...f, text: '人口', pinyin: 'rénkǒu', meaning: 'Population', level: '14' })).toEqual([])
  })
})

describe('word editor suggestions', () => {
  const ENTRIES: Record<string, { numbered: string; marked: string; gloss: string; short_gloss: string; chosen?: boolean }[]> = {
    看好: [
      { numbered: 'kan4 hao3', marked: 'kànhǎo', gloss: 'to regard as having good prospects', short_gloss: 'to regard as having good prospects', chosen: true },
      { numbered: 'kan1 hao3', marked: 'kānhǎo', gloss: 'to keep an eye on', short_gloss: 'to keep an eye on' },
    ],
    人口: [{ numbered: 'ren2 kou3', marked: 'rénkǒu', gloss: 'population/people', short_gloss: 'population; people' }],
    干净: [
      { numbered: 'gan1 jing4', marked: 'gānjìng', gloss: 'clean/neat', short_gloss: 'clean; neat' },
      { numbered: 'gan1 jing5', marked: 'gānjing', gloss: 'clean (colloquial)', short_gloss: 'clean (colloquial)' },
    ],
  }
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })
        const text = decodeURIComponent(url.split('text=')[1] ?? '')
        if (url.startsWith('/api/words/dictionary')) return json({ available: true, entries: ENTRIES[text] ?? [] })
        if (url.startsWith('/api/content/words/')) return json({ id: 5, text: '好人', pinyin: '', meaning: '', level: 1, notes: null, chars: [], card: null })
        if (url.startsWith('/api/words/preview')) return json({ text, chars: [], locked: false, reason: null, existing_id: null, rule: 'introduced' })
        return json({})
      }),
    )
  })
  // first the answer that there is no such word yet, then what the dictionary has
  const wait = async () => {
    for (const ms of [20, 250])
      await act(async () => {
        await new Promise((r) => setTimeout(r, ms))
      })
  }

  it('fills pinyin and meaning from a single dictionary entry, like the character editor; several entries wait for a choice', async () => {
    const { WordEditor } = await import('./pages/Words')
    render(
      <SettingsProvider initial={settings()}>
        <WordEditor id={5} />
      </SettingsProvider>,
    )
    await wait() // the saved word
    const [word] = screen.getAllByRole('textbox') as HTMLInputElement[]
    const pinyin = () => (screen.getByLabelText('Pinyin') as HTMLInputElement).value
    const meaning = () => (screen.getByLabelText('Meaning') as HTMLInputElement).value
    fireEvent.change(word, { target: { value: '人口' } })
    await wait()
    expect(pinyin()).toBe('rénkǒu')
    expect(meaning()).toBe('population; people')
    expect(screen.getByRole('status').textContent).toContain('Pinyin and meaning were filled in automatically. Check them before saving.')
    // another word: the earlier suggestions are cleared and nothing is chosen for it
    fireEvent.change(word, { target: { value: '干净' } })
    await wait()
    expect(pinyin()).toBe('')
    expect(meaning()).toBe('')
    fireEvent.click(screen.getByRole('radio', { name: 'Use gānjìng' }))
    expect(pinyin()).toBe('gānjìng')
    // the chosen row: a border and "Chosen" in the action column (no filled button); the other row keeps its Use
    const rows = [...document.querySelectorAll('.dict-box .reading')]
    expect(rows.map((r) => r.classList.contains('is-chosen'))).toEqual([true, false])
    expect(rows[0].querySelector('.chosen-mark')?.textContent).toContain('Chosen')
    expect(document.querySelector('.dict-box .btn.primary')).toBeNull()
    // a meaning typed by hand is kept when another entry is chosen
    fireEvent.change(screen.getByLabelText('Meaning'), { target: { value: 'tidy' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Use gānjing' }))
    expect(pinyin()).toBe('gānjing')
    expect(meaning()).toBe('tidy')
  })

  it('of several entries, the one chosen for the word fills the fields by itself; another one is a click away', async () => {
    const { WordEditor } = await import('./pages/Words')
    render(
      <SettingsProvider initial={settings()}>
        <WordEditor id={5} />
      </SettingsProvider>,
    )
    await wait()
    const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: '看好' } })
    await wait()
    expect([value('Pinyin'), value('Meaning')]).toEqual(['kànhǎo', 'to regard as having good prospects'])
    expect(document.querySelector('.dict-box')!.textContent).toContain('看好 has 2 dictionary entries (CC-CEDICT). Choose another one if you mean that:')
    expect([...document.querySelectorAll('.dict-box .reading')].map((r) => r.classList.contains('is-chosen'))).toEqual([true, false])
    fireEvent.click(screen.getByRole('radio', { name: 'Use kānhǎo' }))
    expect([value('Pinyin'), value('Meaning')]).toEqual(['kānhǎo', 'to keep an eye on'])
  })
})
