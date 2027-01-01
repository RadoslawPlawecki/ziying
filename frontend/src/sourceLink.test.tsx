// The source of a character: only a web address is a link and can be saved; something else from an earlier version is shown as text and
// stays while it is unchanged. And a GIF that is not on the server yet is read from the file itself.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache, type Character } from './api'
import GifPlayer from './components/GifPlayer'
import { CharacterBody } from './components/Details'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick, type Call } from './testUtils'

const SAID = 'Start the link with http:// or https://'
const OTHER = ['javascript:1', 'data:text/html,x', 'ftp://example.com', 'example.com', 'Dictionary, page 3']
const character = (source_url: string | null) =>
  ({
    id: 7,
    hanzi: '吐',
    keyword: 'to spit',
    pinyin: 'tǔ',
    tone: 3,
    reading: 'tu3',
    level: 9,
    lesson_order: 1,
    scene: null,
    notes: null,
    sketch_path: null,
    stroke_gif_path: null,
    stroke_gif_url: null,
    source_url,
    guest: { id: 1, initial: 'tu-', name: 'Tobias', notes: null, image_path: null, category: null, category_id: null },
    place: { id: 1, final: '-Ø', name: 'Meeting room' },
    hsk: 6,
    spot: { place_id: 1, tone: 3, name: 'Bench', notes: null, named: true },
    level_title: null,
    objects: [{ id: 4, glyph: '口', meaning: 'Mouth', stroke_gif_path: null }],
    audio: [],
    cards: [],
    missing: [],
    problems: [],
    linked_object: null,
    words: [],
    other_readings: [],
  }) as unknown as Character

let calls: Call[], stored: string | null
beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  stored = null
  calls = mockFetch((url) => {
    if (url.startsWith('/api/content/characters')) return character(stored)
    if (url.startsWith('/api/dictionary/')) return { readings: [], dictionary_installed: true, strokes_installed: true, main: null }
    if (url.startsWith('/api/spot')) return { spot: { place_id: 1, tone: 3, name: 'Bench', notes: null, named: true } }
    if (url.startsWith('/api/glyph')) return { character: null, object: null }
    return {}
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(() => tick(20))
}

describe('the source of a character', () => {
  it('is a link when it is a web address, else text', () => {
    const shown = (source: string) => {
      cleanup()
      render(
        <SettingsProvider initial={testSettings()}>
          <CharacterBody ch={character(source)} />
        </SettingsProvider>,
      )
      return document.querySelector('a')
    }
    for (const fine of ['https://example.com/x', 'http://example.com', 'HTTPS://example.com']) expect(shown(fine)?.getAttribute('href')).toBe(fine)
    for (const other of OTHER) {
      expect(shown(other)).toBeNull()
      expect(screen.getByText(`Source: ${other}`)).toBeTruthy()
    }
  })

  it('in the editor: the message is under its field and nothing is sent; the one it came with stays as it is', async () => {
    stored = 'Dictionary, page 3'
    const { default: CharacterEditor } = await import('./pages/CharacterEditor')
    render(
      <SettingsProvider initial={testSettings()}>
        <CharacterEditor id={7} />
      </SettingsProvider>,
    )
    await settle()
    const field = screen.getByLabelText<HTMLInputElement>(/^Source link/)
    const save = async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Save(?! and)/ }))
      await settle()
    }
    const sent = () => calls.filter((c) => c.method === 'PUT').map((c) => (c.body as { source_url: string }).source_url)
    for (const other of OTHER.slice(0, 4)) {
      fireEvent.change(field, { target: { value: other } })
      await save()
      const error = document.getElementById(field.getAttribute('aria-describedby') ?? '')
      expect(error?.textContent).toBe(SAID)
      expect(sent()).toEqual([])
    }
    fireEvent.change(field, { target: { value: stored } })
    fireEvent.change(screen.getByLabelText('Keyword'), { target: { value: 'to throw up' } })
    expect(screen.queryByText(SAID)).toBeNull()
    await save()
    expect(sent()).toEqual([stored])
  })
})

it('a GIF that was just made is read from the file, never from an address of the page', async () => {
  const context = window.HTMLCanvasElement.prototype.getContext
  window.HTMLCanvasElement.prototype.getContext = (() => ({})) as never
  const read = vi.fn(async () => new ArrayBuffer(0))
  const file = Object.assign(new Blob(['GIF89a']), { arrayBuffer: read }) // jsdom's Blob has none
  render(<GifPlayer src="blob:gif" file={file} autoplay loop label="Strokes" />)
  await settle()
  expect(read).toHaveBeenCalledOnce()
  expect(calls.filter((c) => c.url.startsWith('blob:'))).toEqual([])
  window.HTMLCanvasElement.prototype.getContext = context
})
