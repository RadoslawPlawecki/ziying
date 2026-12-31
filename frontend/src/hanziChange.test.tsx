// Another hanzi (or word) in a form: what was filled in by itself follows it, what the user chose stays and is named in a line with
// Clear, the saved hanzi brings the saved values back, a late answer for the old one is dropped, and Save waits for the answers.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick, type Call } from './testUtils'

vi.mock('./media', async (real) => ({
  ...(await real<typeof import('./media')>()),
  strokeGifFor: async (glyph: string) => (glyph === '龘' ? null : new Blob([glyph])),
}))

const reading = (pinyin: string, numbered: string, gloss: string, audio = true) => ({
  pinyin,
  numbered,
  tone: Number(numbered.slice(-1)),
  gloss,
  short_gloss: gloss,
  syllable: numbered,
  audio_url: audio ? `/a/${numbered}.mp3` : null,
})
const DICT: Record<string, { main?: string; readings: ReturnType<typeof reading>[] }> = {
  吐: { main: 'tǔ', readings: [reading('tǔ', 'tu3', 'to spit'), reading('tù', 'tu4', 'to vomit')] },
  肚: { main: 'dù', readings: [reading('dǔ', 'du3', 'tripe'), reading('dù', 'du4', 'belly')] },
  兔: { readings: [reading('tù', 'tu4', 'rabbit')] },
  日: { readings: [reading('rì', 'ri4', 'sun')] }, // no guest for r-
  龘: { readings: [reading('dá', 'da2', 'dragons in flight', false), reading('tà', 'ta4', 'x', false)] }, // no main reading, no strokes
}
const guest = (id: number, initial: string, name: string) => ({
  id,
  initial,
  name,
  category: 'Neighbours',
  category_id: 1,
  notes: null,
  level: null,
  missing: [],
})
const place = (id: number, final: string, name: string) => ({ id, final, name })
const TOBIAS = guest(1, 'tu-', 'Tobias'),
  DANIEL = guest(2, 'du-', 'Daniel'),
  ROOM = place(1, '-Ø', 'Meeting room')
const palace = (p: string) => ({ guest: /^t[uǔù]/.test(p) ? TOBIAS : /^d[uǔùú]/.test(p) ? DANIEL : null, place: /^[td][uǔùú]$/.test(p) ? ROOM : null })
const TU = {
  id: 7,
  hanzi: '吐',
  keyword: 'to spit',
  pinyin: 'tǔ',
  tone: 3,
  reading: 'tu3',
  level: 9,
  lesson_order: 1,
  scene: null as string | null,
  notes: null,
  sketch_path: null,
  stroke_gif_path: 'strokes/0a1b2c3d-5410.gif',
  stroke_gif_url: '/media/strokes/0a1b2c3d-5410.gif',
  source_url: null,
  guest: TOBIAS as typeof TOBIAS | null,
  place: ROOM,
  hsk: 6,
  spot: { place_id: 1, tone: 3, name: 'Bench', notes: null, named: true },
  level_title: null,
  objects: [{ id: 4, glyph: '口', meaning: 'Wooden Frame', stroke_gif_path: null }],
  audio: [{ id: 1, path: 'audio/syllables/tu3.mp3', label: 'tu3', source: 'auto', url: '/media/audio/syllables/tu3.mp3' }],
  cards: [],
  missing: [],
  problems: [],
  linked_object: null,
  words: [],
  other_readings: [],
}
let saved: typeof TU
let calls: Call[]
/** answers held back until the test lets them go: a time would be over too early on a busy computer */
let slow: Record<string, Promise<void>>
const hold = (key: string) => {
  let go = () => {}
  slow[key] = new Promise<void>((done) => {
    go = done
  })
  return go
}
beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  saved = TU
  slow = {}
  URL.createObjectURL = vi.fn(() => 'blob:gif')
  window.HTMLCanvasElement.prototype.getContext = (() => null) as never
  calls = mockFetch(async (url, method) => {
    const u = decodeURIComponent(url)
    if (u.startsWith('/api/dictionary/')) {
      const h = u.split('/').at(-1)!,
        d = DICT[h] ?? { readings: [] }
      await slow[h]
      return {
        hanzi: h,
        dictionary_installed: true,
        strokes_installed: true,
        readings: d.readings,
        main: d.main ? { pinyin: d.main, meaning: d.readings.find((r) => r.pinyin === d.main)!.gloss } : null,
      }
    }
    if (u.startsWith('/api/suggest/palace')) {
      await slow.palace
      return palace(u.split('pinyin=')[1])
    }
    if (u.startsWith('/api/recording')) return { syllable: 'tu4', audio_url: '/a/tu4.mp3' }
    if (u.startsWith('/api/hsk/characters/')) return { hsk: u.endsWith('肚') ? 4 : 6 }
    if (u.startsWith('/api/spot')) return { spot: { place_id: 1, tone: Number(u.split('tone=')[1]), name: 'Coat rack', notes: null, named: true } }
    if (u.startsWith('/api/glyph')) return { character: null, object: null }
    if (u.startsWith('/api/lookup?type=object')) return [{ id: 4, key: '口', name: 'Wooden Frame', level: null, rank: 0, label: '口 Wooden Frame' }]
    if (u.startsWith('/api/lookup')) return [{ id: 9, key: 'x-', name: 'Xander', level: null, rank: 0, label: 'x- Xander' }]
    if (u.startsWith('/api/content/characters')) return method === 'GET' ? saved : { ...saved, id: 7 }
    return {}
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** in steps: what one answer asks next is drawn, and asked, only between two act()s */
const settle = async (ms = 60) => {
  for (let left = ms; left > 0; left -= 20)
    await act(async () => {
      await tick(Math.min(20, left))
    })
}
async function open(id: number | null) {
  const { default: CharacterEditor } = await import('./pages/CharacterEditor')
  render(
    <SettingsProvider initial={testSettings()}>
      <CharacterEditor id={id} />
    </SettingsProvider>,
  )
  await settle()
}
const hanzi = async (h: string, ms?: number) => {
  fireEvent.change(screen.getByLabelText('Hanzi'), { target: { value: h } })
  await settle(ms)
}
const text = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const picked = (what: string) =>
  document
    .querySelector(`[aria-label^="${what}: "]`)
    ?.getAttribute('aria-label')
    ?.replace(/^\w+: (.*)\. Change$/, '$1') ?? null
const state = () => [
  text('Keyword').value,
  text('Pinyin').value,
  (document.querySelector('.reading-row input[type="hidden"], .reading-row select') as HTMLInputElement | null)?.value ?? text('Tone').value,
  picked('Guest'),
  picked('Place'),
]
const stayed = () => document.querySelector('.stayed-note p')?.textContent ?? null
const pickGuest = async () => {
  if (picked('Guest')) fireEvent.click(screen.getByRole('button', { name: 'Remove guest' }))
  fireEvent.focus(screen.getByRole('combobox', { name: 'Guest' }))
  fireEvent.change(screen.getByRole('combobox', { name: 'Guest' }), { target: { value: 'Xander' } })
  await settle(250)
  fireEvent.click(screen.getByRole('option', { name: /Xander/ }))
  await settle(20)
}
const put = () => calls.filter((c) => (c.method === 'PUT' || c.method === 'POST') && c.body).at(-1)?.body

describe('a new character', () => {
  it('吐 → 肚 → a hanzi whose syllable has no guest or place: everything filled in follows, nothing of the one before is left', async () => {
    await open(null)
    await hanzi('吐')
    expect(state()).toEqual(['to spit', 'tǔ', '3', 'tu- Tobias (Neighbours)', '-Ø Meeting room'])
    await hanzi('肚')
    expect(state()).toEqual(['belly', 'dù', '4', 'du- Daniel (Neighbours)', '-Ø Meeting room'])
    expect(screen.getByText('HSK 4')).toBeTruthy()
    await hanzi('日')
    expect(state()).toEqual(['sun', 'rì', '4', null, null])
    expect(stayed()).toBeNull()
  })
  it('typed through an empty field, as an input method does, it is the same', async () => {
    await open(null)
    await hanzi('吐')
    await hanzi('')
    await hanzi('d')
    await hanzi('肚')
    expect(state()).toEqual(['belly', 'dù', '4', 'du- Daniel (Neighbours)', '-Ø Meeting room'])
  })
  it('several readings without a known main one: the pinyin is empty until one is chosen, then the guest and place follow it', async () => {
    await open(null)
    await hanzi('吐')
    await hanzi('龘')
    expect(state()).toEqual(['', '', '', null, null])
    await hanzi('肚')
    fireEvent.click(screen.getByRole('radio', { name: 'Use dǔ' }))
    await settle()
    expect(state()).toEqual(['tripe', 'dǔ', '3', 'du- Daniel (Neighbours)', '-Ø Meeting room'])
  })
  it('a guest chosen by hand and objects stay and are named; Clear takes them out, the guest of the new hanzi comes in, Undo puts them back', async () => {
    const { default: ToastHost } = await import('./components/Toast')
    render(<ToastHost />)
    await open(null)
    await hanzi('吐')
    await pickGuest()
    fireEvent.change(text('Keyword'), { target: { value: 'my spit' } })
    await hanzi('肚')
    expect(state()).toEqual(['my spit', 'dù', '4', 'x- Xander', '-Ø Meeting room'])
    expect(stayed()).toBe('Keyword and guest were chosen for 吐. Check them before saving.')
    fireEvent.click(within(document.querySelector<HTMLElement>('.stayed-note')!).getByRole('button', { name: 'Clear' }))
    await settle()
    expect(state()).toEqual(['belly', 'dù', '4', 'du- Daniel (Neighbours)', '-Ø Meeting room'])
    expect(stayed()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await settle()
    expect([state()[0], state()[3], stayed()]).toEqual(['my spit', 'x- Xander', 'Keyword and guest were chosen for 吐. Check them before saving.'])
    fireEvent.change(text('Keyword'), { target: { value: 'my belly' } }) // changed now: it is 肚's
    expect(stayed()).toBe('Guest was chosen for 吐. Check it before saving.')
  })
  it('a pinyin typed for the old hanzi does not count for the new one, unless that can be read so; one typed before any hanzi stays', async () => {
    await open(null)
    fireEvent.change(text('Pinyin'), { target: { value: 'tù' } })
    await settle(350)
    await hanzi('吐')
    expect(state().slice(0, 3)).toEqual(['to vomit', 'tù', '4'])
    await hanzi('兔')
    expect(state().slice(0, 3)).toEqual(['rabbit', 'tù', '4'])
    await hanzi('肚')
    expect(state().slice(0, 4)).toEqual(['belly', 'dù', '4', 'du- Daniel (Neighbours)'])
  })
  it('the pinyin changed by hand: the automatic guest and place follow, one without a match empties the field; a chosen guest stays', async () => {
    await open(null)
    await hanzi('吐')
    fireEvent.change(text('Pinyin'), { target: { value: 'dù' } })
    await settle(400)
    expect(state().slice(3)).toEqual(['du- Daniel (Neighbours)', '-Ø Meeting room'])
    fireEvent.change(text('Pinyin'), { target: { value: 'rì' } })
    await settle(400)
    expect(state().slice(3)).toEqual([null, null])
    await pickGuest()
    fireEvent.change(text('Pinyin'), { target: { value: 'tù' } })
    await settle(400)
    expect(state()).toEqual(['to vomit', 'tù', '4', 'x- Xander', '-Ø Meeting room'])
  })
  it('a pinyin typed right after the hanzi, before its answer is here, stays', async () => {
    const go = hold('肚')
    await open(null)
    await hanzi('吐')
    await hanzi('肚', 5)
    fireEvent.change(text('Pinyin'), { target: { value: 'dú' } })
    await settle(20)
    go()
    await settle(400)
    expect(state().slice(1)).toEqual(['dú', '2', 'du- Daniel (Neighbours)', '-Ø Meeting room'])
  })
  it('Save pressed right after the pinyin was typed waits for its guest, place and recording, and does not ask for them', async () => {
    await open(null)
    await hanzi('龘')
    fireEvent.change(screen.getByRole('combobox', { name: 'Objects' }), { target: { value: '口' } })
    await settle(250)
    fireEvent.click(screen.getByRole('option', { name: /Wooden Frame/ }))
    fireEvent.change(text('Keyword'), { target: { value: 'dragons' } })
    fireEvent.change(text('Level'), { target: { value: '9' } })
    const go = hold('palace')
    fireEvent.change(text('Pinyin'), { target: { value: 'tù' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save(?! and)/ }))
    await settle(400)
    expect(put()).toBeUndefined()
    expect(document.querySelectorAll('.invalid')).toHaveLength(0)
    go()
    await settle()
    expect(put()).toMatchObject({ hanzi: '龘', pinyin: 'tù', tone: 4, guest_id: TOBIAS.id, place_id: ROOM.id, audio_auto: 'tu4' })
  })
  it('a slow answer for the old hanzi never overwrites the new one', async () => {
    const go = hold('吐')
    await open(null)
    await hanzi('吐', 10)
    await hanzi('肚')
    expect(state()[1]).toBe('dù')
    go()
    await settle(100)
    expect(state()).toEqual(['belly', 'dù', '4', 'du- Daniel (Neighbours)', '-Ø Meeting room'])
  })
})

describe('a saved character', () => {
  it('only opening it changes nothing', async () => {
    await open(7)
    expect(state()).toEqual(['to spit', 'tǔ', '3', 'tu- Tobias (Neighbours)', '-Ø Meeting room'])
    expect(document.querySelector('.auto-hint')).toBeNull()
  })
  it('吐 → 肚 → 吐: its automatic values follow, the objects stay and are named, and all the saved values come back', async () => {
    await open(7)
    await hanzi('肚')
    expect(state()).toEqual(['belly', 'dù', '4', 'du- Daniel (Neighbours)', '-Ø Meeting room'])
    expect(stayed()).toBe('Objects were chosen for 吐. Check them before saving.')
    expect(document.querySelector('.level-line')!.textContent).toBe('Level 9HSK 4')
    fireEvent.change(text('Keyword'), { target: { value: 'tummy' } })
    await hanzi('吐')
    expect(state()).toEqual(['to spit', 'tǔ', '3', 'tu- Tobias (Neighbours)', '-Ø Meeting room'])
    expect([stayed(), document.querySelector('.auto-hint'), document.querySelector('.level-line')!.textContent]).toEqual([null, null, 'Level 9HSK 6'])
    fireEvent.click(screen.getByRole('button', { name: /^Save(?! and)/ }))
    await settle()
    const body = put()
    expect([body.hanzi, body.keyword, body.pinyin, body.guest_id, 'audio_auto' in body, 'audio_remove' in body, 'stroke_gif_path' in body]).toEqual([
      '吐',
      'to spit',
      'tǔ',
      1,
      false,
      false,
      false,
    ])
  })
  it('what was typed for the other hanzi is there again when it is typed again', async () => {
    await open(7)
    await hanzi('肚')
    fireEvent.change(text('Keyword'), { target: { value: 'tummy' } })
    await hanzi('吐')
    await hanzi('肚')
    expect([state()[0], stayed()]).toEqual(['tummy', 'Objects were chosen for 吐. Check them before saving.'])
  })
  it('its own keyword, guest, recording and GIF stay and are named; its own pinyin follows; Save sends no other recording', async () => {
    saved = {
      ...TU,
      keyword: 'yuck',
      guest: guest(9, 'x-', 'Xander'),
      pinyin: 'tù',
      tone: 4,
      stroke_gif_path: 'strokes/0a1b2c3d-mine.gif',
      scene: 'A scene',
      audio: [{ id: 2, path: 'audio/0a1b2c3d-voice.mp3', label: null as unknown as string, source: 'user', url: '/media/audio/0a1b2c3d-voice.mp3' }],
    }
    await open(7)
    await hanzi('肚')
    expect(state()).toEqual(['yuck', 'dù', '4', 'x- Xander (Neighbours)', '-Ø Meeting room'])
    expect(stayed()).toBe('Keyword, guest, objects, scene, your recording and your stroke GIF were chosen for 吐. Check them before saving.')
    fireEvent.click(screen.getByRole('button', { name: /^Save(?! and)/ }))
    await settle()
    const body = put()
    expect([body.hanzi, body.pinyin, 'audio_auto' in body, 'audio_remove' in body, 'stroke_gif_path' in body]).toEqual(['肚', 'dù', false, false, false])
  })
  it('Save pressed before the answers are here waits for them: the old guest is never stored with the new hanzi', async () => {
    const go = hold('肚')
    await open(7)
    await hanzi('肚', 5)
    fireEvent.click(screen.getByRole('button', { name: /^Save(?! and)/ }))
    await settle(10)
    expect(put()).toBeUndefined()
    go()
    await settle(300)
    const body = put()
    expect([body.hanzi, body.pinyin, body.guest_id, body.audio_auto, body.reading]).toEqual(['肚', 'dù', 2, 'du4', 'du4'])
  })
  it('a hanzi without stroke data does not keep the strokes of the old one', async () => {
    await open(7)
    await hanzi('龘')
    fireEvent.click(screen.getByRole('radio', { name: 'Use dá' }))
    await settle()
    await pickGuest()
    fireEvent.focus(screen.getByRole('combobox', { name: 'Place' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Place' }), { target: { value: 'x' } })
    await settle(250)
    fireEvent.click(screen.getByRole('option', { name: /Xander/ }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /^Save(?! and)/ }))
    await settle()
    expect([put().stroke_gif_path, put().audio_auto]).toEqual([null, null])
  })
})

describe('words', () => {
  const E: Record<string, object[]> = {
    休息: [{ numbered: 'xiu1 xi5', marked: 'xiūxi', gloss: 'rest', short_gloss: 'rest' }],
    人口: [{ numbered: 'ren2 kou3', marked: 'rénkǒu', gloss: 'population', short_gloss: 'population' }],
    东西: [
      { numbered: 'dong1 xi1', marked: 'dōngxī', gloss: 'east and west', short_gloss: 'east and west' },
      { numbered: 'dong1 xi5', marked: 'dōngxi', gloss: 'thing', short_gloss: 'thing' },
    ],
  }
  const WORD = {
    id: 5,
    text: '休息',
    pinyin: 'xiūxi',
    meaning: 'rest',
    level: 3,
    notes: 'mine',
    locked: false,
    reason: null,
    hint: null,
    chars: [],
    card: null,
  }
  beforeEach(() => {
    calls = mockFetch(async (url, method) => {
      const u = decodeURIComponent(url),
        t = u.split('text=')[1]?.split('&')[0]
      if (u.startsWith('/api/words/dictionary')) {
        await slow[t]
        return { available: true, entries: E[t] ?? [] }
      }
      if (u.startsWith('/api/words/level')) return { level: 3, from: '息', missing: [] }
      if (u.startsWith('/api/words/preview')) return { text: t, chars: [], locked: false, existing_id: null }
      if (u.startsWith('/api/content/words')) return method === 'GET' ? WORD : { ...WORD, id: 6 }
      return {}
    })
  })
  const type = async (label: string, value: string, ms = 220) => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
    await settle(ms)
  }
  const values = () => [text('Pinyin').value, text('Meaning').value]
  it('New word: pinyin and meaning follow the word; a meaning typed for it stays and is named, its pinyin does not', async () => {
    const { default: NewWordDialog } = await import('./components/NewWordDialog')
    render(
      <SettingsProvider initial={testSettings()}>
        <NewWordDialog onCreated={() => {}} onUndone={() => {}} onClose={() => {}} />
      </SettingsProvider>,
    )
    await type('Word', '休息')
    expect(values()).toEqual(['xiūxi', 'rest'])
    await type('Word', '人口')
    expect(values()).toEqual(['rénkǒu', 'population'])
    await type('Meaning', 'people', 20)
    await type('Pinyin', 'rēnkǒu', 20)
    await type('Word', '东西')
    expect([...values(), stayed()]).toEqual(['', 'people', 'Meaning was chosen for 人口. Check it before saving.'])
    fireEvent.click(screen.getByRole('radio', { name: 'Use dōngxi' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    await settle()
    expect([...values(), stayed()]).toEqual(['dōngxi', 'thing', null])
  })
  it('New word: Create pressed at once waits for the answer', async () => {
    const { default: NewWordDialog } = await import('./components/NewWordDialog')
    render(
      <SettingsProvider initial={testSettings()}>
        <NewWordDialog onCreated={() => {}} onUndone={() => {}} onClose={() => {}} />
      </SettingsProvider>,
    )
    await type('Word', '休息')
    await type('Word', '人口', 5)
    fireEvent.click(screen.getByRole('button', { name: /^Create(?! and)/ }))
    expect(put()).toBeUndefined()
    await settle(300)
    expect([put().text, put().pinyin, put().meaning]).toEqual(['人口', 'rénkǒu', 'population'])
  })
  it('a saved word: 休息 → 人口 → 休息, a slow answer in between changes nothing', async () => {
    const { WordEditor } = await import('./pages/Words')
    render(
      <SettingsProvider initial={testSettings()}>
        <WordEditor id={5} />
      </SettingsProvider>,
    )
    await settle(220)
    await type('Word', '人口', 500)
    expect([...values(), stayed()]).toEqual(['rénkǒu', 'population', 'Notes were chosen for 休息. Check them before saving.'])
    await type('Word', '休息')
    expect([...values(), stayed(), document.querySelector('.auto-hint')]).toEqual(['xiūxi', 'rest', null, null])
    clearApiCache()
    const go = hold('人口')
    await type('Word', '人口', 170)
    await type('Word', '休息', 170)
    go()
    await settle(200)
    expect(values()).toEqual(['xiūxi', 'rest'])
  })
})
