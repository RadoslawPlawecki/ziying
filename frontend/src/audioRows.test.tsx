// The Audio card of the character form: one row for each reading, the chosen one plays what the character has; the user's own file, its
// name and "Remove my file"; "Remove the recording" and "Add the recording again"; a saved character's audio changes only when it is changed.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick, type Call } from './testUtils'

vi.mock('./media', async (real) => ({ ...(await real<typeof import('./media')>()), strokeGifFor: async () => null }))

const reading = (pinyin: string, n: string, gloss: string, audio = true) => ({
  pinyin,
  numbered: n,
  tone: Number(n.slice(-1)),
  gloss,
  short_gloss: gloss,
  syllable: n,
  audio_url: audio ? `/a/${n}.mp3` : null,
})
const DICT: Record<string, { main?: string; readings: object[] }> = {
  肚: { main: 'dù', readings: [reading('dǔ', 'du3', 'tripe'), reading('dù', 'du4', 'belly')] },
  兔: { readings: [reading('tù', 'tu4', 'rabbit')] },
  龘: { readings: [reading('dá', 'da2', 'dragons in flight', false)] },
}
const AUTO = [{ id: 1, path: 'audio/syllables/du4.mp3', label: 'du4', source: 'auto', url: '/media/du4.mp3' }]
const OWN = [{ id: 2, path: 'audio/0a1b2c3d-my-voice.mp3', label: null, source: 'user', url: '/media/mine.mp3' }]
let audio: object[]
const DU = () => ({
  id: 5,
  hanzi: '肚',
  keyword: 'belly',
  pinyin: 'dù',
  tone: 4,
  reading: 'du4',
  level: 9,
  lesson_order: 1,
  scene: null,
  notes: null,
  sketch_path: null,
  stroke_gif_path: null,
  stroke_gif_url: null,
  source_url: null,
  guest: { id: 1, initial: 'd-', name: 'Daniel' },
  place: { id: 1, final: '-u', name: 'Boathouse' },
  hsk: 4,
  spot: { place_id: 1, tone: 4, name: 'Long shelf', named: true },
  level_title: null,
  objects: [{ id: 4, glyph: '土', meaning: 'Clay', stroke_gif_path: null }],
  audio,
  cards: [],
  missing: [],
  problems: [],
  linked_object: null,
  words: [],
  other_readings: [],
})
let calls: Call[]
let played: string[]
beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  audio = AUTO
  played = []
  URL.createObjectURL = vi.fn(() => 'blob:mine')
  URL.revokeObjectURL = vi.fn()
  vi.stubGlobal(
    'Audio',
    class {
      src: string
      constructor(src: string) {
        this.src = src
      }
      play() {
        played.push(this.src)
        return Promise.resolve()
      }
    },
  )
  calls = mockFetch((url, method) => {
    const u = decodeURIComponent(url)
    if (u.startsWith('/api/dictionary/')) {
      const d = DICT[u.at(-1)!] ?? { readings: [] }
      return {
        hanzi: u.at(-1),
        dictionary_installed: true,
        audio_installed: true,
        strokes_installed: true,
        readings: d.readings,
        main: d.main ? { pinyin: d.main, meaning: 'belly' } : null,
      }
    }
    if (u.startsWith('/api/recording')) return u.includes('dū') ? { syllable: 'du1', audio_url: '/a/du1.mp3' } : { syllable: null, audio_url: null }
    if (u.startsWith('/api/suggest/palace')) return { guest: null, place: null }
    if (u.startsWith('/api/spot')) return { spot: DU().spot }
    if (u.startsWith('/api/content/characters')) return DU()
    if (u === '/api/media' && method === 'POST') return DU()
    return {}
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const settle = async (ms = 80) => {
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
const type = async (label: string, value: string, ms?: number) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
  await settle(ms)
}
const card = () => document.querySelector<HTMLElement>('.audio-card')!
/** pinyin, what is beside it, the action; "off: why" when play is off, "[]" around the row with a border */
const rows = () =>
  [...card().querySelectorAll('.reading')].map((r) => {
    const play = r.querySelector<HTMLElement>('.play')!
    const text = [
      r.querySelector('.reading-pinyin')!.textContent,
      ...[...r.querySelectorAll('.reading-text p')].map((p) => p.textContent),
      r.querySelector('.reading-action')?.textContent,
    ]
      .filter(Boolean)
      .join(', ')
    return `${r.classList.contains('is-chosen') ? `[${text}]` : text}${play.getAttribute('aria-disabled') ? ` off: ${play.dataset.tip}` : ''}`
  })
const buttons = () => [...card().querySelectorAll('.button-row > *')].map((b) => b.textContent)
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle(40)
}
const play = (i: number) => {
  fireEvent.click(card().querySelectorAll('.play')[i])
  return played.at(-1)
}
const addFile = async (name = 'my-voice.mp3') => {
  fireEvent.change(card().querySelector('input[type=file]')!, { target: { files: [new File(['x'], name, { type: 'audio/mpeg' })] } })
  await settle(40)
}
const save = async () => {
  await press(/^Save(?! and)/)
  await settle()
  const b = calls.filter((c) => c.method === 'PUT' && c.body).at(-1)!.body
  return { auto: b.audio_auto, remove: b.audio_remove, pinyin: b.pinyin }
}
const uploads = () => calls.filter((c) => c.url === '/api/media').length

describe('a new character', () => {
  it('empty: what to do and Add file…, nothing else', async () => {
    await open(null)
    expect([card().querySelector('.audio-body')!.textContent, rows()]).toEqual(['Type a hanzi to look up its readings.Add file…', []])
  })
  it('several readings: a row each, the chosen one with a border; no second row for its recording, no 多音字', async () => {
    await open(null)
    await type('Hanzi', '肚')
    expect(rows()).toEqual(['dǔ, tripe, Use', '[dù, belly, Chosen]'])
    expect(card().querySelector('p')!.textContent).toBe('肚 has several readings. Choose the one in your scene.')
    expect(buttons()).toEqual(['Use my own file…', 'Remove the recording'])
    expect([play(0), play(1)]).toEqual(['/a/du3.mp3', '/a/du4.mp3'])
    fireEvent.click(screen.getByRole('radio', { name: 'Use dǔ' }))
    await settle()
    expect([rows(), screen.getByLabelText<HTMLInputElement>('Pinyin').value, screen.getByLabelText<HTMLInputElement>('Keyword').value]).toEqual([
      ['[dǔ, tripe, Chosen]', 'dù, belly, Use'],
      'dǔ',
      'tripe',
    ])
  })
  it('my own file: its name under the meaning, play plays it, another reading keeps it, Remove my file brings the recording back', async () => {
    await open(null)
    await type('Hanzi', '肚')
    await addFile()
    expect([rows(), buttons(), play(1)]).toEqual([['dǔ, tripe, Use', '[dù, belly, my-voice.mp3, Chosen]'], ['Use my own file…', 'Remove my file'], 'blob:mine'])
    fireEvent.click(screen.getByRole('radio', { name: 'Use dǔ' }))
    await settle()
    expect(rows()).toEqual(['[dǔ, tripe, my-voice.mp3, Chosen]', 'dù, belly, Use'])
    await press('Remove my file')
    expect([rows(), buttons(), play(0)]).toEqual([['[dǔ, tripe, Chosen]', 'dù, belly, Use'], ['Use my own file…', 'Remove the recording'], '/a/du3.mp3'])
  })
  it('Remove the recording turns play off and offers it again', async () => {
    await open(null)
    await type('Hanzi', '兔')
    expect([rows(), buttons()]).toEqual([['tù, rabbit'], ['Use my own file…', 'Remove the recording']]) // one reading: no border, no choice
    expect(card().textContent).not.toContain('several')
    await press('Remove the recording')
    expect([rows(), buttons()]).toEqual([['tù, rabbit off: The recording is removed'], ['Use my own file…', 'Add the recording again']])
    await press('Add the recording again')
    expect([rows(), play(0)]).toEqual([['tù, rabbit'], '/a/tu4.mp3'])
  })
  it('a reading without a recording: play is off and says why, only a file can be added', async () => {
    await open(null)
    await type('Hanzi', '龘')
    expect([rows(), buttons()]).toEqual([['dá, dragons in flight off: There is no recording of dá'], ['Add file…']])
  })
  it('a pinyin that is no reading of the dictionary has a row of its own; a file added before any hanzi too', async () => {
    await open(null)
    await addFile('early.mp3')
    expect([rows(), play(0)]).toEqual([['early.mp3'], 'blob:mine'])
    await press('Remove my file')
    await type('Hanzi', '兔')
    await type('Pinyin', 'dū', 500)
    expect([rows(), play(1)]).toEqual([['tù, rabbit, Use', '[dū, Chosen]'], '/a/du1.mp3'])
  })
})

describe('a saved character', () => {
  it('looks the same and changes nothing by itself', async () => {
    await open(5)
    expect([rows(), buttons(), play(1)]).toEqual([['dǔ, tripe, Use', '[dù, belly, Chosen]'], ['Use my own file…', 'Remove the recording'], '/media/du4.mp3'])
    expect(await save()).toEqual({ pinyin: 'dù' })
  })
  it('its own file plays and has its name; it goes only when it is removed, and the recording of the reading comes in', async () => {
    audio = OWN
    await open(5)
    expect([rows()[1], buttons()[1], play(1)]).toEqual(['[dù, belly, my-voice.mp3, Chosen]', 'Remove my file', '/media/mine.mp3'])
    await addFile('new.mp3')
    await press('Remove my file') // a new file taken back: the saved one is still there
    expect(rows()[1]).toBe('[dù, belly, my-voice.mp3, Chosen]')
    await press('Remove my file')
    expect([rows()[1], play(1)]).toEqual(['[dù, belly, Chosen]', '/a/du4.mp3'])
    fireEvent.click(screen.getByRole('radio', { name: 'Use dǔ' }))
    await settle()
    expect(rows()).toEqual(['[dǔ, tripe, Chosen]', 'dù, belly, Use']) // it does not come back with another reading
    expect(await save()).toEqual({ auto: 'du3', remove: true, pinyin: 'dǔ' })
  })
  it('the recording removed, then a file of my own', async () => {
    await open(5)
    await press('Remove the recording')
    expect(rows()[1]).toBe('[dù, belly, Chosen] off: The recording is removed')
    await addFile()
    expect([await save(), uploads()]).toEqual([{ pinyin: 'dù' }, 1])
  })
  it('saved without a recording there is one for: it can be added', async () => {
    audio = []
    await open(5)
    expect(buttons()).toEqual(['Use my own file…', 'Add the recording again'])
    await press('Add the recording again')
    expect((await save()).auto).toBe('du4')
  })
})
