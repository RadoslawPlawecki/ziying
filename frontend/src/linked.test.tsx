// A character that is also an object: the line in the object's dialogs, the character form's checkbox, the list's
// chip, the peek row, the delete question and the finder on Import and backup.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache, type Character, type GlyphMatches, type Obj } from './api'
import { withArticle } from './format'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick, type Call } from './testUtils'

const DAY = { id: 7, hanzi: '日', keyword: 'day', audio_url: '/media/audio/ri4.mp3' }
const sun = (over: Partial<Obj> = {}): Obj => ({
  id: 3, glyph: '日', meaning: 'Sun', notes: null, level: null, stroke_gif_path: 'strokes/x.gif', missing: [], used_by: 0,
  card_id: 30, card_state: 'new', card_suspended: 0, card_due_at: null, level_effective: 5, has_stroke_data: true, character: null, ...over,
})

const played: string[] = []
beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  window.history.replaceState(null, '', '#/library/objects')
  played.length = 0
  window.HTMLMediaElement.prototype.play = vi.fn(function (this: HTMLMediaElement) { played.push(this.src); return Promise.resolve() })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function show(node: React.ReactNode) {
  render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
  await act(async () => { await tick() })
}
const wait = (ms = 260) => act(async () => { await tick(ms) })

/** The Objects page with these rows; /api/glyph answers with `matches`. */
async function objectsPage(rows: Obj[], matches: GlyphMatches = { character: null, object: null }, params = ''): Promise<Call[]> {
  const calls = mockFetch((url, method) => {
    if (url.startsWith('/api/glyph')) return matches
    if (url === '/api/content/objects' && method === 'GET') return rows
    if (url === '/api/content/objects') return rows[0] ?? sun()
    if (/objects\/\d+\/characters/.test(url)) return { total: 0, characters: [] }
    return {}
  })
  const { default: ObjectsPage } = await import('./pages/Objects')
  await show(<ObjectsPage params={new URLSearchParams(params)} />)
  return calls
}
const glyph = () => document.querySelector<HTMLInputElement>('.item-dialog input.glyph')!
const meaning = () => document.querySelector<HTMLInputElement>('.field-meaning input')!
const line = () => document.querySelector('.dialog-link')

describe('New object', () => {
  const open = async (matches: GlyphMatches) => {
    const calls = await objectsPage([sun({ id: 1, glyph: '口' })], matches)
    fireEvent.click(screen.getByRole('button', { name: /New object/ }))
    fireEvent.change(glyph(), { target: { value: '日' } })
    await wait()
    return calls
  }

  it('suggests the character with the typed glyph; linking takes the keyword, locks the glyph and sends the link', async () => {
    const calls = await open({ character: DAY, object: null })
    expect(line()!.textContent).toContain('日 is also a character (day).')
    expect(glyph().readOnly).toBe(false) // only a suggestion
    fireEvent.click(screen.getByRole('button', { name: 'Link to it' }))
    expect([glyph().readOnly, meaning().value, document.activeElement === meaning()]).toEqual([true, 'day', true])
    expect(line()!.querySelector('a')!.getAttribute('href')).toBe('#/characters/7')
    fireEvent.change(meaning(), { target: { value: 'Sun' } })
    fireEvent.click(screen.getByRole('button', { name: /^Create(?! and)/ }))
    await wait(30)
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ glyph: '日', meaning: 'Sun', character_id: 7 })
  })

  it('keeps a name typed before linking, and Do not link frees the glyph', async () => {
    await open({ character: DAY, object: null })
    fireEvent.change(meaning(), { target: { value: 'Sun' } })
    fireEvent.click(screen.getByRole('button', { name: 'Link to it' }))
    expect(meaning().value).toBe('Sun')
    fireEvent.click(screen.getByRole('button', { name: 'Do not link' }))
    expect(glyph().readOnly).toBe(false)
  })

  it('says nothing when no character has the glyph, or when an object already has it', async () => {
    await open({ character: null, object: null })
    expect(line()).toBeNull()
    cleanup()
    await open({ character: DAY, object: { id: 99, glyph: '日', meaning: 'Sun', character_id: null } })
    expect(line()).toBeNull()
  })
})

describe('a linked object', () => {
  it('carries no mark in the list: its name cell is the name alone', async () => {
    await objectsPage([sun({ character: DAY }), sun({ id: 4, glyph: '冫', meaning: 'Ice' })])
    expect([...document.querySelectorAll('.glist-row .cell-main')].map((c) => c.textContent)).toEqual(['Sun', 'Ice'])
  })

  it('the filter keeps the linked or the others', async () => {
    const rows = [sun({ character: DAY }), sun({ id: 4, glyph: '冫', meaning: 'Ice' })]
    await objectsPage(rows, undefined, 'linked=yes')
    expect([...document.querySelectorAll('.cell-hanzi')].map((c) => c.textContent)).toEqual(['日'])
    cleanup()
    await objectsPage(rows, undefined, 'linked=no')
    expect([...document.querySelectorAll('.cell-hanzi')].map((c) => c.textContent)).toEqual(['冫'])
  })

  it('its dialog says where the glyph comes from, plays the recording and unlinks only after a question', async () => {
    const calls = await objectsPage([sun({ character: DAY })], undefined, 'open=3')
    expect(glyph().readOnly).toBe(true)
    expect(line()!.textContent).toContain('From character 日 (day)')
    fireEvent.click(screen.getByRole('button', { name: 'Play 日' }))
    expect(played[0]).toContain('ri4.mp3')
    fireEvent.click(screen.getByRole('button', { name: 'Unlink from character' }))
    expect(line()!.textContent).toContain('The recording stays with the character.')
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
    fireEvent.click(line()!.querySelector('.danger')!)
    await wait(30)
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ url: '/api/content/objects/3', body: { character_id: null } })
  })

  it('an object that could be linked is linked on Save, without another change', async () => {
    const calls = await objectsPage([sun()], { character: DAY, object: { id: 3, glyph: '日', meaning: 'Sun', character_id: null } }, 'open=3')
    await wait()
    fireEvent.click(screen.getByRole('button', { name: 'Link to it' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await wait(30)
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ character_id: 7 })
  })
})

const character = (over: Partial<Character> = {}): Character => ({
  id: 7, hanzi: '日', keyword: 'day', pinyin: 'rì', tone: 4, reading: null, level: 5, lesson_order: 1, scene: null, notes: null, sketch_path: null,
  stroke_gif_path: null, stroke_gif_url: null, source_url: null, guest: { id: 1, initial: 'r-', name: 'R', category: 'male', notes: null, level: null, missing: [] },
  place: { id: 1, final: '-i', name: 'I' }, spot: { place_id: 1, tone: 4, name: 'Door', notes: null, named: true }, level_title: null,
  objects: [{ id: 4, glyph: '冫', meaning: 'Ice', stroke_gif_path: null }], audio: [], cards: [], missing: [], problems: [], linked_object: null, ...over,
})

describe('the character form', () => {
  const edit = async (ch: Character, object: GlyphMatches['object'] = null) => {
    const calls = mockFetch((url) => {
      if (url.startsWith('/api/content/characters')) return ch
      if (url.startsWith('/api/glyph')) return { character: DAY, object }
      if (url.startsWith('/api/spot')) return { spot: ch.spot }
      if (url.startsWith('/api/dictionary')) return { readings: [], dictionary_installed: false, strokes_installed: false }
      return {}
    })
    const { default: CharacterEditor } = await import('./pages/CharacterEditor')
    await show(<CharacterEditor id={7} />)
    await wait()
    return calls
  }
  const box = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Also use as an object' })
  const name = () => screen.getByLabelText<HTMLInputElement>('Object name')
  const saved = async (calls: Call[]) => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await wait(30)
    return calls.find((c) => c.method === 'PUT')!.body
  }

  it('is not an object unless ticked; the name follows the keyword until it is typed', async () => {
    const calls = await edit(character())
    expect(box().checked).toBe(false)
    fireEvent.click(box())
    expect(name().value).toBe('day')
    fireEvent.change(screen.getByLabelText('Keyword'), { target: { value: 'daytime' } })
    expect(name().value).toBe('daytime')
    fireEvent.change(name(), { target: { value: 'Sun' } })
    fireEvent.change(screen.getByLabelText('Keyword'), { target: { value: 'day' } })
    expect(name().value).toBe('Sun')
    expect(await saved(calls)).toMatchObject({ as_object: true, object_name: 'Sun' })
  })

  it('unticked, it sends nothing about an object', async () => {
    expect(await saved(await edit(character()))).not.toHaveProperty('as_object')
  })

  it('an object with this glyph keeps its name, and the form says it will be linked', async () => {
    await edit(character(), { id: 3, glyph: '日', meaning: 'Sun', character_id: null })
    fireEvent.click(box())
    expect(name().value).toBe('Sun')
    expect(screen.getByText(/exists already: it is linked on Save and keeps its card/)).toBeTruthy()
  })

  it('linked: ticked and locked, with a link to the object; a new keyword does not touch the name', async () => {
    const calls = await edit(character({ linked_object: { id: 3, glyph: '日', meaning: 'Sun', used_by_others: 0 } }))
    expect([box().checked, box().disabled]).toEqual([true, true])
    expect(screen.getByRole('link', { name: 'Open the object' }).getAttribute('href')).toBe('#/library/objects?open=3')
    fireEvent.change(screen.getByLabelText('Keyword'), { target: { value: 'daytime' } })
    expect(await saved(calls)).toMatchObject({ keyword: 'daytime', object_name: 'Sun' })
  })
})

describe('deleting a linked character', () => {
  const ask = async (usedByOthers: number) => {
    const onDelete = vi.fn(async () => {})
    const { DeleteDialog } = await import('./components/ItemActions')
    await show(<DeleteDialog what="日" keyText="日" suspended={false} onSuspend={async () => {}} onClose={() => {}} onDelete={onDelete}
                             linked={{ id: 3, glyph: '日', meaning: 'Sun', used_by_others: usedByOthers }} />)
    return onDelete
  }
  const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
  const type = () => fireEvent.change(screen.getByRole('textbox'), { target: { value: '日' } })

  it.each([['Delete both', true], ['Keep object', false]])('%s', async (choice, withObject) => {
    const onDelete = await ask(0)
    expect(screen.getByText('Also delete the object “Sun”?')).toBeTruthy()
    expect([button('Delete both').disabled, button('Keep object').disabled, button('Cancel').disabled]).toEqual([true, true, false])
    type()
    fireEvent.click(button(choice))
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(withObject))
  })

  it('the object stays while other characters use it, and the dialog says so', async () => {
    await ask(2)
    type()
    expect([button('Delete both').disabled, button('Keep object').disabled]).toEqual([true, false])
    expect(screen.getByText(/2 other characters use it/)).toBeTruthy()
  })
})

describe('elsewhere', () => {
  it('the Memory section of the peek panel links to the object', async () => {
    mockFetch(() => ({}))
    const { MemoryGrid } = await import('./components/Details')
    await show(<MemoryGrid ch={character({ linked_object: { id: 3, glyph: '日', meaning: 'Sun', used_by_others: 0 } })} />)
    expect(screen.getByText('Also an object')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Sun' }).getAttribute('href')).toBe('#/library/objects?open=3')
    cleanup()
    await show(<MemoryGrid ch={character()} />)
    expect(screen.queryByText('Also an object')).toBeNull()
  })

  it('Import and backup lists the candidates with nothing chosen and links only the chosen ones', async () => {
    const found = [
      { id: 3, glyph: '日', meaning: 'Sun', character_id: 7, keyword: 'day', pinyin: 'rì', level: 5 },
      { id: 4, glyph: '口', meaning: 'Mouth', character_id: 8, keyword: 'mouth', pinyin: 'kǒu', level: 1 },
    ]
    const calls = mockFetch((url, method) => (url === '/api/object-links' ? (method === 'POST' ? { linked: 1 } : found) : { folder: '', data_folder: '', backups: [] }))
    const { default: ImportPage } = await import('./pages/ImportExport')
    await show(<ImportPage />)
    expect(calls.some((c) => c.url === '/api/object-links')).toBe(false) // only when asked
    fireEvent.click(screen.getByRole('button', { name: 'Find characters that are also objects' }))
    await wait(30)
    const boxes = screen.getAllByRole<HTMLInputElement>('checkbox')
    expect(boxes.map((b) => b.checked)).toEqual([false, false])
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Link selected' }).disabled).toBe(true)
    fireEvent.click(boxes[1])
    fireEvent.click(screen.getByRole('button', { name: 'Link 1 selected' }))
    await wait(30)
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ object_ids: [4] })
  })

  it('the article follows a renamed term', () => {
    expect([withArticle('object'), withArticle('prop')]).toEqual(['an object', 'a prop'])
  })
})
