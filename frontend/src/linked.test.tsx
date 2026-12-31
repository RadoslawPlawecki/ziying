// A character that is also an object: the row with Unlink and its Undo in the object's dialog and the character form, the form's checkbox, the
// filter and the delete question.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache, type Character, type GlyphMatches, type Obj } from './api'
import { withArticle } from './format'
import ToastHost from './components/Toast'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick, type Call } from './testUtils'

const DAY = { id: 7, hanzi: '日', keyword: 'day', audio_url: '/media/audio/ri4.mp3' }
const sun = (over: Partial<Obj> = {}): Obj => ({
  id: 3,
  glyph: '日',
  meaning: 'Sun',
  notes: null,
  level: null,
  stroke_gif_path: 'strokes/x.gif',
  missing: [],
  used_by: 0,
  card_id: 30,
  card_state: 'new',
  card_suspended: 0,
  card_due_at: null,
  level_effective: 5,
  has_stroke_data: true,
  character: null,
  ...over,
})

const played: string[] = []
beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  window.history.replaceState(null, '', '#/library/objects')
  played.length = 0
  window.HTMLMediaElement.prototype.play = vi.fn(function (this: HTMLMediaElement) {
    played.push(this.src)
    return Promise.resolve()
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function show(node: React.ReactNode) {
  render(
    <SettingsProvider initial={testSettings()}>
      {node}
      <ToastHost />
    </SettingsProvider>,
  )
  await act(async () => {
    await tick()
  })
}
const wait = (ms = 260) =>
  act(async () => {
    await tick(ms)
  })

/** The Objects page with these rows; /api/glyph answers with `matches`. */
async function objectsPage(rows: Obj[], matches: GlyphMatches = { character: null, object: null }, params = ''): Promise<Call[]> {
  const calls = mockFetch((url, method) => {
    if (url.startsWith('/api/glyph')) return matches
    if (url === '/api/content/objects' && method === 'GET') return rows
    if (url === '/api/content/objects') return rows[0] ?? sun()
    if (/objects\/\d+\/characters/.test(url)) return { total: 0, characters: [] }
    if (url.endsWith('/unlink')) return WAS
    return {}
  })
  const { default: ObjectsPage } = await import('./pages/Objects')
  await show(<ObjectsPage params={new URLSearchParams(params)} />)
  return calls
}
const glyph = () => document.querySelector<HTMLInputElement>('.item-dialog input.glyph')!
const meaning = () => document.querySelector<HTMLInputElement>('.field-meaning input')!
const line = () => document.querySelector<HTMLElement>('.link-row')
/** The link as the server answers it on unlinking, and as Undo sends it back. */
const WAS = { character_id: 7, stroke_gif_path: 'strokes/own.gif' }
const sent = (calls: Call[]) => calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.url, c.body])
const UNLINK = ['POST', '/api/content/objects/3/unlink', {}],
  RELINK = ['POST', '/api/content/objects/3/relink', WAS]
const unlink = async () => {
  fireEvent.click(within(line()!).getByRole('button', { name: 'Unlink' }), { detail: 1 })
  await wait(30)
}
const undo = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await wait(30)
}
const toast = () => document.querySelector('.toast-text')?.textContent

describe('New object', () => {
  it('never offers a link, even when a character has the glyph: the character form links', async () => {
    const calls = await objectsPage([sun({ id: 1, glyph: '口' })], { character: DAY, object: null })
    fireEvent.click(screen.getByRole('button', { name: /New object/ }))
    fireEvent.change(glyph(), { target: { value: '日' } })
    await wait()
    expect(line()).toBeNull()
    expect(glyph().readOnly).toBe(false)
    fireEvent.change(meaning(), { target: { value: 'Sun' } })
    fireEvent.click(screen.getByRole('button', { name: /^Create(?! and)/ }))
    await wait(30)
    expect(calls.find((c) => c.method === 'POST')!.body).not.toHaveProperty('character_id')
  })
})

describe('a linked object', () => {
  it('the filter keeps the linked or the others', async () => {
    const rows = [sun({ character: DAY }), sun({ id: 4, glyph: '冫', meaning: 'Ice' })]
    await objectsPage(rows, undefined, 'linked=yes')
    expect([...document.querySelectorAll('.cell-hanzi')].map((c) => c.textContent)).toEqual(['日'])
    cleanup()
    await objectsPage(rows, undefined, 'linked=no')
    expect([...document.querySelectorAll('.cell-hanzi')].map((c) => c.textContent)).toEqual(['冫'])
  })

  it('its dialog says "Also a character" with a link, the glyph read-only; Unlink unlinks at once, no dialog and no menu', async () => {
    const calls = await objectsPage([sun({ character: DAY })], undefined, 'open=3')
    expect(glyph().readOnly).toBe(true)
    expect(line()!.textContent).toBe('Also a character: 日 (day)Unlink')
    expect(line()!.querySelector('a')!.getAttribute('href')).toBe('#/characters/7')
    fireEvent.change(meaning(), { target: { value: 'Sunshine' } })
    const button = within(line()!).getByRole('button', { name: 'Unlink' })
    expect([button.className, button.dataset.tip]).toEqual(['btn small', 'Keep both, but stop sharing the strokes'])
    await unlink()
    expect([sent(calls), toast(), document.querySelectorAll('[aria-modal]').length]).toEqual([[UNLINK], '日 and Sun unlinked', 1])
    expect(line()).toBeNull()
    expect([glyph().readOnly, meaning().value]).toEqual([false, 'Sunshine']) // what was typed stays
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await wait(30)
    expect(calls.filter((c) => c.method === 'PUT').at(-1)!.body).toEqual({ meaning: 'Sunshine' }) // a save never touches the link
  })

  it('Undo in its dialog sends the link back as it was: the row is there again, what was typed stays, the glyph is the shared one', async () => {
    const calls = await objectsPage([sun({ character: DAY })], undefined, 'open=3')
    await unlink()
    fireEvent.change(glyph(), { target: { value: '目' } })
    fireEvent.change(meaning(), { target: { value: 'Sunshine' } })
    await undo()
    expect(sent(calls)).toEqual([UNLINK, RELINK])
    expect([line()!.textContent, glyph().value, glyph().readOnly, meaning().value]).toEqual(['Also a character: 日 (day)Unlink', '日', true, 'Sunshine'])
    expect(toast()).toBeUndefined()
  })

  it('with the keyboard, the focus stays in the dialog and Ctrl+Z is Undo', async () => {
    const calls = await objectsPage([sun({ character: DAY })], undefined, 'open=3')
    fireEvent.click(within(line()!).getByRole('button', { name: 'Unlink' }), { detail: 0 })
    await wait(60)
    expect(document.activeElement!.getAttribute('role')).toBe('dialog')
    fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true })
    await wait(30)
    expect(sent(calls)).toEqual([UNLINK, RELINK])
  })
})

const character = (over: Partial<Character> = {}): Character => ({
  id: 7,
  hanzi: '日',
  keyword: 'day',
  pinyin: 'rì',
  tone: 4,
  reading: null,
  level: 5,
  lesson_order: 1,
  scene: null,
  notes: null,
  sketch_path: null,
  stroke_gif_path: null,
  stroke_gif_url: null,
  source_url: null,
  guest: { id: 1, initial: 'r-', name: 'R', category: 'Neighbours', category_id: 1, notes: null, level: null, missing: [] },
  place: { id: 1, final: '-i', name: 'I' },
  spot: { place_id: 1, tone: 4, name: 'Doorstep', notes: null, named: true },
  level_title: null,
  objects: [{ id: 4, glyph: '冫', meaning: 'Ice', stroke_gif_path: null }],
  audio: [],
  cards: [],
  missing: [],
  problems: [],
  linked_object: null,
  ...over,
})

describe('the character form', () => {
  const edit = async (ch: Character, object: GlyphMatches['object'] = null) => {
    const calls = mockFetch((url) => {
      if (url.startsWith('/api/content/characters')) return ch
      if (url.startsWith('/api/glyph')) return { character: DAY, object }
      if (url.endsWith('/unlink')) return WAS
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

  it('is not an object unless ticked; the name is empty with the keyword as its placeholder, and a typed one is sent', async () => {
    const calls = await edit(character())
    expect(box().checked).toBe(false)
    fireEvent.click(box())
    expect([name().value, name().placeholder]).toEqual(['', 'day'])
    fireEvent.change(screen.getByLabelText('Keyword'), { target: { value: 'daytime' } })
    expect([name().value, name().placeholder]).toEqual(['', 'daytime'])
    fireEvent.change(name(), { target: { value: 'Sun' } })
    expect(await saved(calls)).toMatchObject({ as_object: true, object_name: 'Sun' })
  })

  it('left empty, the name is not sent: the object takes the keyword (or keeps its own) on Save', async () => {
    const calls = await edit(character())
    fireEvent.click(box())
    const body = await saved(calls)
    expect(body).toMatchObject({ as_object: true })
    expect(body).not.toHaveProperty('object_name')
  })

  it('unticked, it sends nothing about an object', async () => {
    expect(await saved(await edit(character()))).not.toHaveProperty('as_object')
  })

  it('an object with this glyph keeps its name, and the form says it will be linked', async () => {
    await edit(character(), { id: 3, glyph: '日', meaning: 'Sun', character_id: null, unlinked: 1 })
    fireEvent.click(box())
    expect([name().value, name().placeholder]).toEqual(['', 'Sun'])
    expect(screen.getByText(/exists already: it is linked on Save and keeps its card/)).toBeTruthy()
  })

  it('an object with this glyph that was never unlinked: linked on Save by itself, no checkbox', async () => {
    const calls = await edit(character(), { id: 3, glyph: '日', meaning: 'Sun', character_id: null, unlinked: 0 })
    expect(line()!.textContent).toBe('Also an object: Sun, linked on Save.')
    expect(screen.queryByRole('checkbox', { name: 'Also use as an object' })).toBeNull()
    expect(await saved(calls)).not.toHaveProperty('as_object')
  })

  it('linked: a row with a link to the object, and a save sends nothing about it; Unlink keeps what was typed', async () => {
    const calls = await edit(character({ linked_object: { id: 3, glyph: '日', meaning: 'Sun', used_by_others: 0 } }))
    expect(line()!.textContent).toBe('Also an object: SunUnlink')
    expect(within(line()!).getByRole('link', { name: 'Sun' }).getAttribute('href')).toBe('#/library/objects?open=3')
    fireEvent.change(screen.getByLabelText('Keyword'), { target: { value: 'daytime' } })
    await unlink()
    expect([sent(calls), toast()]).toEqual([[UNLINK], '日 and Sun unlinked'])
    expect([line(), box().checked, screen.getByLabelText<HTMLInputElement>('Keyword').value]).toEqual([null, false, 'daytime'])
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await wait(30)
    expect(calls.filter((c) => c.method === 'PUT').at(-1)!.body).not.toHaveProperty('as_object')
  })
})

describe('Undo of Unlink on the character page', () => {
  const page = async (fail = false) => {
    const calls = mockFetch((url) => {
      if (url.endsWith('/unlink')) return WAS
      if (url.endsWith('/relink') && fail) throw new Error('offline')
      if (url.startsWith('/api/content/characters')) return character({ linked_object: { id: 3, glyph: '日', meaning: 'Sun', used_by_others: 0 } })
      if (url.startsWith('/api/glyph')) return { character: DAY, object: null }
      if (url.startsWith('/api/dictionary')) return { readings: [], dictionary_installed: false, strokes_installed: false }
      return {}
    })
    const { default: CharacterEditor } = await import('./pages/CharacterEditor')
    await show(<CharacterEditor id={7} />)
    await wait()
    return calls
  }
  const ticked = () => screen.queryByRole<HTMLInputElement>('checkbox', { name: 'Also use as an object' })

  it('sends the link back as it was and shows the row again; what was typed stays and a box ticked meanwhile counts no more', async () => {
    const calls = await page()
    fireEvent.change(screen.getByLabelText('Keyword'), { target: { value: 'daytime' } })
    await unlink()
    fireEvent.click(ticked()!)
    await undo()
    expect(sent(calls)).toEqual([UNLINK, RELINK])
    expect([line()!.textContent, ticked(), screen.getByLabelText<HTMLInputElement>('Keyword').value]).toEqual(['Also an object: SunUnlink', null, 'daytime'])
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await wait(30)
    expect(calls.find((c) => c.method === 'PUT')!.body).not.toHaveProperty('as_object')
  })

  it('from the keyboard: the focus goes to the checkbox, and Ctrl+Z there is Undo', async () => {
    const calls = await page()
    fireEvent.click(within(line()!).getByRole('button', { name: 'Unlink' }), { detail: 0 })
    await wait(60)
    expect(document.activeElement).toBe(ticked())
    fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true })
    await wait(30)
    expect(sent(calls)).toEqual([UNLINK, RELINK])
  })

  it('an Undo the server did not take says so, and the page still shows them apart', async () => {
    await page(true)
    await unlink()
    await undo()
    expect([line(), document.querySelectorAll('.toast-box.error, .toast-box.is-error, .toast-box[role="alert"]').length]).toEqual([null, 1])
  })
})

describe('deleting a linked character', () => {
  const ask = async (usedByOthers: number) => {
    const onDelete = vi.fn(async () => {})
    const { DeleteDialog } = await import('./components/ItemActions')
    await show(
      <DeleteDialog
        what="日"
        keyText="日"
        suspended={false}
        onSuspend={async () => {}}
        onClose={() => {}}
        onDelete={onDelete}
        linked={{ id: 3, glyph: '日', meaning: 'Sun', used_by_others: usedByOthers }}
      />,
    )
    return onDelete
  }
  const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
  const type = () => fireEvent.change(screen.getByRole('textbox'), { target: { value: '日' } })

  it.each([
    ['Delete both', true],
    ['Keep object', false],
  ])('%s', async (choice, withObject) => {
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
  it('the article follows a renamed term', () => {
    expect([withArticle('object'), withArticle('thing')]).toEqual(['an object', 'a thing'])
  })
})
