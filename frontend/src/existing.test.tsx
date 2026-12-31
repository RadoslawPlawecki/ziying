// What the user already has: said under the hanzi, word, initial, final or glyph as soon as it is typed, before anything is filled in; the
// rest of the form is dimmed and keeps its values, Save sends nothing and goes back to that field, Open (or Use, from a picker) leads on.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache, type Guest, type Match, type Obj } from './api'
import { SettingsProvider } from './settings'
import { errorResponse, mockFetch, testSettings, tick, type Call } from './testUtils'

vi.mock('./media', async (real) => ({ ...(await real<typeof import('./media')>()), strokeGifFor: async (glyph: string) => new Blob([glyph]) }))

type Item = { id: number; key: string; name: string | null; pinyin?: string; level: number | null; category?: string; category_id?: number }
let have: Record<string, Item[]>
let late: Record<string, Item> // what another tab added: the first lookup does not know it, Save is refused
let calls: Call[]
const reading = (pinyin: string, n: string, gloss: string) => ({
  pinyin,
  numbered: n,
  tone: Number(n.slice(-1)),
  gloss,
  short_gloss: gloss,
  syllable: n,
  audio_url: null,
})
const DU = {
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
  guest: null,
  place: null,
  hsk: 4,
  spot: null,
  level_title: null,
  objects: [],
  audio: [],
  cards: [],
  missing: [],
  problems: [],
  linked_object: null,
  words: [],
  other_readings: [],
}
beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  window.location.hash = ''
  URL.createObjectURL = vi.fn(() => 'blob:gif')
  window.HTMLCanvasElement.prototype.getContext = (() => null) as never
  Element.prototype.scrollIntoView = vi.fn()
  late = {}
  have = {
    characters: [
      { id: 7, key: '吐', name: 'to spit', pinyin: 'tǔ', level: 9 },
      { id: 5, key: '肚', name: 'belly', pinyin: 'dù', level: 9 },
    ],
    words: [{ id: 3, key: '休息', name: 'to rest', pinyin: 'xiūxi', level: 4 }],
    places: [{ id: 2, key: '-ei', name: 'Bakery', level: 3 }],
    guests: [{ id: 6, key: 'f-', name: 'Flora', level: 2, category: 'Work', category_id: 2 }],
    objects: [{ id: 8, key: '口', name: 'Wooden Frame', level: null }],
  }
  calls = mockFetch((url, method, body) => {
    const u = decodeURIComponent(url)
    if (u.startsWith('/api/existing')) {
      const q = new URLSearchParams(url.split('?')[1])
      return { item: have[q.get('entity')!].find((x) => x.key === q.get('key')) ?? null }
    }
    if (method !== 'GET') {
      const entity = u.split('/')[3],
        key = body?.hanzi ?? body?.text ?? body?.initial ?? body?.final ?? body?.glyph
      if (late[key]) {
        have[entity].push(late[key])
        return entity === 'words'
          ? errorResponse(400, { detail: 'exists', field: 'text' })
          : errorResponse(409, { detail: 'exists', field: { characters: 'hanzi', guests: 'initial', places: 'final', objects: 'glyph' }[entity] })
      }
      return { ...body, id: 99, level: 1 }
    }
    if (u.startsWith('/api/dictionary/'))
      return { hanzi: u.at(-1), dictionary_installed: true, strokes_installed: true, readings: [reading('mā', 'ma1', 'mother')], main: null }
    if (u.startsWith('/api/words/dictionary'))
      return { available: true, entries: [{ numbered: 'x', marked: 'rénkǒu', gloss: 'population', short_gloss: 'population' }] }
    if (u.startsWith('/api/words/level')) return { level: 4, from: '人', missing: [] }
    if (u.startsWith('/api/words/preview')) return { text: '', chars: [], locked: false, existing_id: null }
    if (u === '/api/content/words/9')
      return {
        id: 9,
        text: '人口',
        pinyin: 'rénkǒu',
        meaning: 'population',
        level: 4,
        notes: null,
        locked: false,
        reason: null,
        hint: null,
        chars: [],
        card: null,
      }
    if (u === '/api/content/characters/5') return DU
    if (u === '/api/content/characters/12')
      return {
        ...DU,
        id: 12,
        guest: { id: 1, initial: 'd-', name: 'Daniel' },
        place: { id: 1, final: '-u', name: 'Boathouse' },
        objects: [{ id: 4, glyph: '土', meaning: 'Clay', stroke_gif_path: null }],
      }
    if (u === '/api/content/places/1') return { id: 1, final: '-ao', name: 'Boathouse', notes: null, level: null, missing: [], spots: [], used_by: [] }
    if (u.startsWith('/api/suggest/palace')) return { guest: null, place: null }
    if (u.startsWith('/api/hsk')) return { hsk: 6 }
    if (u.startsWith('/api/lookup')) return []
    return {}
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.location.hash = ''
})

/** in steps: what one answer asks next is drawn, and asked, only between two act()s */
const settle = async (ms = 60) => {
  for (let left = ms; left > 0; left -= 20)
    await act(async () => {
      await tick(Math.min(20, left))
    })
}
const show = async (ui: React.ReactNode, ms?: number) => {
  render(<SettingsProvider initial={testSettings()}>{ui}</SettingsProvider>)
  await settle(ms)
}
const type = async (label: string, value: string, ms?: number) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
  await settle(ms)
}
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value
const card = () => document.querySelector<HTMLElement>('.existing-card')
const says = () =>
  card() &&
  [...card()!.querySelectorAll('p, .btn')]
    .map((x) => (x.classList.contains('parts') ? [...x.children].map((c) => c.textContent).join(', ') : x.textContent))
    .join(' | ')
const off = (label: string) => !!screen.getByLabelText(label).closest('[inert].is-dimmed')
const writes = () =>
  calls
    .filter((c) => c.method === 'POST' || c.method === 'PUT')
    .map((c) => c.body)
    .filter(Boolean)
const asked = (what: string) => calls.filter((c) => c.url.startsWith(what)).length
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const none = () => {}

describe('a character', () => {
  const open = async (id: number | null, prefill?: string) => {
    const { default: E } = await import('./pages/CharacterEditor')
    await show(<E id={id} prefill={prefill} />)
  }
  it('says it at once, before the dictionary is asked; nothing is filled in, everything else is dimmed, the cursor stays', async () => {
    await open(null)
    const input = screen.getByLabelText('Hanzi')
    input.focus()
    await type('Hanzi', '吐')
    expect(says()).toBe('You already have this character | to spit, tǔ, Level 9 | Open 吐')
    expect([asked('/api/dictionary'), value('Keyword'), value('Pinyin')]).toEqual([0, '', ''])
    expect(['Keyword', 'Pinyin', 'Level', 'Notes'].map((l) => screen.getAllByLabelText(new RegExp(`^${l}`))[0].closest('[inert].is-dimmed') !== null)).toEqual([
      true,
      true,
      true,
      true,
    ])
    expect([document.activeElement, input.getAttribute('aria-invalid'), input.closest('[inert]')]).toEqual([input, 'true', null])
    expect(document.getElementById(input.getAttribute('aria-describedby')!.split(' ').at(-1)!)!.getAttribute('role')).toBe('alert')
    expect(document.querySelector('.editor-foot .missing')).toBeNull()
    fireEvent.change(input, { target: { value: '妈' } })
    expect(card()).toBeNull() // before any answer
    await settle()
    expect([value('Keyword'), value('Pinyin'), off('Keyword')]).toEqual(['mother', 'mā', false])
  })
  it('what was typed stays and comes back with another hanzi', async () => {
    await open(null)
    await type('Hanzi', '妈')
    await type('Keyword', 'mum')
    await type('Hanzi', '吐')
    expect([!!card(), value('Keyword')]).toEqual([true, 'mum'])
    await type('Hanzi', '妈')
    expect([card(), value('Keyword'), value('Pinyin'), off('Keyword')]).toEqual([null, 'mum', 'mā', false])
  })
  it('Save, Save and add next and their keys send nothing and go to the Hanzi field, also when pressed before the answer', async () => {
    await open(null)
    fireEvent.change(screen.getByLabelText('Hanzi'), { target: { value: '吐' } })
    fireEvent.click(button(/^Save(?! and)/))
    await settle()
    const input = screen.getByLabelText('Hanzi')
    expect([document.activeElement === input, (input.scrollIntoView as ReturnType<typeof vi.fn>).mock.calls.length > 0]).toEqual([true, true])
    for (const press of [
      () => fireEvent.click(button(/^Save and add next/)),
      () => fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true }),
      () => fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true, shiftKey: true }),
    ]) {
      input.blur()
      press()
      await settle(10)
      expect(document.activeElement).toBe(input)
    }
    expect([writes(), document.querySelector('.editor-foot .error')]).toEqual([[], null])
  })
  it('Open asks only when something besides the hanzi was typed, and takes the place of the empty form', async () => {
    await open(null)
    await type('Hanzi', '吐')
    fireEvent.click(button('Open 吐'))
    await settle(10)
    expect(window.location.hash).toBe('#/characters/7')
    window.location.hash = ''
    await type('Hanzi', '妈')
    await type('Keyword', 'mum')
    await type('Hanzi', '吐')
    fireEvent.click(button('Open 吐'))
    await settle(10)
    expect([window.location.hash, !!screen.getByRole('dialog', { name: 'Discard changes?' })]).toEqual(['', true])
    fireEvent.click(button('Discard'))
    await settle(10)
    expect(window.location.hash).toBe('#/characters/7')
  })
  it('one added in another tab since: the refused Save shows the same card and no red line', async () => {
    late = { 妈: { id: 44, key: '妈', name: 'mother', pinyin: 'mā', level: 1 } }
    await open(12)
    await type('Hanzi', '妈')
    expect(card()).toBeNull()
    fireEvent.click(button(/^Save(?! and)/))
    await settle()
    expect([writes().length, says(), document.querySelector('.editor-foot .error'), document.activeElement]).toEqual([
      1,
      'You already have this character | mother, mā, Level 1 | Open 妈',
      null,
      screen.getByLabelText('Hanzi'),
    ])
  })
  it('a saved one: its own hanzi does not count, another that exists does; its values and Save stay', async () => {
    await open(5)
    expect(card()).toBeNull()
    await type('Hanzi', '吐')
    expect([says(), value('Keyword')]).toEqual(['You already have this character | to spit, tǔ, Level 9 | Open 吐', 'belly'])
    await type('Hanzi', '肚')
    expect([card(), value('Keyword'), value('Pinyin')]).toEqual([null, 'belly', 'dù'])
  })
  it('no answer from the server: the form goes on as before', async () => {
    const real = globalThis.fetch
    vi.stubGlobal(
      'fetch',
      vi.fn(async (u: string, i?: RequestInit) => (u.startsWith('/api/existing') ? errorResponse(500, { detail: 'x' }) : real(u, i))),
    )
    await open(null)
    await type('Hanzi', '吐')
    expect([card(), value('Keyword')]).toEqual([null, 'mother'])
  })
})

describe('a word and a place', () => {
  it('New word: no suggestions, no level; Create sends nothing; Open goes to its page', async () => {
    const { default: D } = await import('./components/NewWordDialog')
    const closed = vi.fn()
    await show(<D onCreated={none} onUndone={none} onClose={closed} />)
    await type('Word', '休息', 250)
    expect(says()).toBe('You already have this word | to rest, xiūxi, Level 4 | Open 休息')
    expect([asked('/api/words/dictionary'), asked('/api/words/level'), value('Pinyin'), off('Pinyin'), off('Level')]).toEqual([0, 0, '', true, true])
    fireEvent.click(button(/^Create(?! and)/))
    await settle()
    expect([writes(), document.activeElement]).toEqual([[], screen.getByLabelText('Word')])
    fireEvent.click(button('Open 休息'))
    await settle(10)
    expect([closed.mock.calls.length, window.location.hash]).toEqual([1, '#/words/3'])
  })
  it('New word: one added since is found by Create', async () => {
    late = { 人口: { id: 31, key: '人口', name: 'population', pinyin: 'rénkǒu', level: 4 } }
    const { default: D } = await import('./components/NewWordDialog')
    await show(<D onCreated={none} onUndone={none} onClose={none} />)
    await type('Word', '人口', 300)
    fireEvent.click(button(/^Create(?! and)/))
    await settle()
    expect([says()?.split(' | ')[0], document.querySelector('.modal .error, .field-error')]).toEqual(['You already have this word', null])
  })
  it('the page of a word: the same card, nothing sent, and its own word does not count', async () => {
    const { WordEditor } = await import('./pages/Words')
    await show(<WordEditor id={9} />, 250)
    expect(card()).toBeNull()
    await type('Word', '休息', 250)
    expect([says()?.split(' | ')[2], value('Pinyin'), off('Pinyin')]).toEqual(['Open 休息', 'rénkǒu', true])
    fireEvent.click(button(/^Save/))
    await settle()
    expect([writes(), document.activeElement]).toEqual([[], screen.getByLabelText('Word')])
    fireEvent.click(button('Open 休息'))
    await settle(10)
    expect(window.location.hash).toBe('#/words/3')
  })
  it('a place: a final that exists is not saved and stays with its card; Esc brings the saved one back', async () => {
    const { PlaceDetail } = await import('./pages/Places')
    await show(<PlaceDetail id={1} />)
    const final = screen.getAllByLabelText('Final').at(-1)!
    fireEvent.change(final, { target: { value: '-ei' } })
    fireEvent.blur(final)
    await settle()
    expect([says(), writes(), (final as HTMLInputElement).value, document.querySelector('p.error')]).toEqual([
      'You already have this place | Bakery, Level 3 | Open -ei',
      [],
      '-ei',
      null,
    ])
    fireEvent.keyDown(final, { key: 'Escape' })
    await settle()
    expect([card(), (final as HTMLInputElement).value]).toEqual([null, '-ao'])
    fireEvent.change(final, { target: { value: '-ou' } })
    fireEvent.blur(final)
    await settle()
    expect(writes()).toEqual([{ final: '-ou' }])
  })
})

describe('guests and objects', () => {
  const G = { id: 1, initial: 'm-', name: 'Mo', category: 'Neighbours', category_id: 1, notes: null, level: null, missing: [] } as unknown as Guest
  const O = {
    id: 1,
    glyph: '日',
    meaning: 'Sun',
    notes: null,
    level: null,
    missing: [],
    stroke_gif_path: null,
    has_stroke_data: true,
    character: null,
  } as unknown as Obj
  it('New guest: exact only ("f" is not "f-"); Open goes to the page of the list, asking only after more was typed', async () => {
    const { default: D } = await import('./components/CreateDialog')
    const { GUEST_FIELDS } = await import('./components/GuestDialog')
    const opened = vi.fn()
    await show(
      <D
        entity="guests"
        noun="guest"
        fields={GUEST_FIELDS}
        empty={{ initial: '', name: '', category_id: '', level: '', notes: '' }}
        nameOf={() => ''}
        onCreated={none}
        onUndone={none}
        onClose={none}
        onOpenExisting={opened}
      />,
    )
    await type('Initial', 'f')
    expect(card()).toBeNull()
    await type('Name', 'Frank')
    await type('Initial', 'f-')
    expect([says(), off('Name'), value('Name')]).toEqual(['You already have this guest | Flora, Level 2 | Open f-', true, 'Frank'])
    fireEvent.click(button('Open f-'))
    await settle(10)
    expect([opened.mock.calls, screen.getByText('Discard this new guest?') !== null]).toEqual([[], true])
    fireEvent.click(button('Discard'))
    await settle(10)
    expect(opened.mock.calls).toEqual([[6]])
  })
  it('editing: the initial or glyph of another one; the item itself does not count', async () => {
    const { default: GuestDialog } = await import('./components/GuestDialog')
    const { default: ObjectDialog } = await import('./components/ObjectDialog')
    await show(<GuestDialog g={G} onClose={none} onSaved={none} onOpenCharacter={none} />)
    await type('Initial', 'f-')
    fireEvent.click(button(/^Save/))
    await settle()
    expect([says()?.split(' | ')[2], writes()]).toEqual(['Open f-', []])
    fireEvent.click(button('Open f-'))
    await settle(10)
    expect(window.location.hash).toBe('#/library/guests?open=6')
    cleanup()
    await show(<ObjectDialog o={O} onClose={none} onSaved={none} onOpenCharacter={none} />)
    expect(card()).toBeNull()
    await type('Glyph', '口')
    expect(says()).toBe('You already have this object | Wooden Frame | Open 口')
    await type('Glyph', '日')
    expect(card()).toBeNull()
  })
})

describe('a dialog opened from a picker uses the one there is', () => {
  function Host({ type, first = [] }: { type: 'guest' | 'object'; first?: Match[] }) {
    const [one, setOne] = useState<Match | null>(null)
    const [many, setMany] = useState(first)
    const [P, setP] = useState<typeof import('./components/Pickers') | null>(null)
    if (!P) void import('./components/Pickers').then((m) => setP(m))
    return (
      P && (
        <>
          {type === 'guest' ? <P.EntityPicker type="guest" value={one} onChange={setOne} /> : <P.ObjectTokens value={many} onChange={setMany} />}
          <output>{JSON.stringify(type === 'guest' ? (one?.id ?? null) : many.map((m) => m.id))}</output>
        </>
      )
    )
  }
  const openFrom = async (what: string, text: string) => {
    const input = screen.getByRole('combobox', { name: what })
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: text } })
    await settle(150)
    fireEvent.click(screen.getByRole('option', { name: /^Create/ }))
    await settle()
  }
  const dialog = () => within(screen.getByRole('dialog'))
  it('a guest: Use Flora, also by Enter; Create is off; the typed text is not asked about; the focus is on the picker', async () => {
    await show(<Host type="guest" />)
    await openFrom('Guest', 'x-')
    fireEvent.change(dialog().getByLabelText('Name'), { target: { value: 'Frank' } })
    fireEvent.change(dialog().getByLabelText('Initial'), { target: { value: 'f-' } })
    await settle()
    expect([says(), dialog().getByRole<HTMLButtonElement>('button', { name: 'Create guest' }).disabled]).toEqual([
      'You already have this guest | Flora, Level 2 | Use Flora',
      true,
    ])
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    await settle(400)
    expect([document.querySelector('output')!.textContent, writes(), screen.queryByRole('dialog')]).toEqual(['6', [], null])
    expect(document.activeElement).toBe(button('Guest: f- Flora (Work). Change'))
  })
  it('an object: Use Wooden Frame adds it once; one in the list already says so and only closes', async () => {
    await show(<Host type="object" />)
    await openFrom('Objects', '口')
    fireEvent.submit(document.querySelector('.modal-form')!)
    await settle(400)
    expect([document.querySelector('output')!.textContent, document.activeElement]).toEqual(['[8]', screen.getByRole('combobox', { name: 'Objects' })])
    await openFrom('Objects', '口')
    expect(says()).toBe('This object is already in the list | Wooden Frame | Close')
    fireEvent.submit(document.querySelector('.modal-form')!)
    await settle(400)
    expect([document.querySelector('output')!.textContent, screen.queryByRole('dialog')]).toEqual(['[8]', null])
  })
})

describe('an empty day of the panel', () => {
  it('says in a sentence whose day it is: today or an earlier one (by the study day)', async () => {
    const { isToday } = await import('./format')
    const at = (h: number) => new Date(2026, 11, 31, h)
    expect([isToday('2026-12-31', 4, at(5)), isToday('2026-12-31', 4, at(3)), isToday('2026-12-30', 4, at(3)), isToday('2026-12-30', 4, at(5))]).toEqual([
      true,
      false,
      true,
      false,
    ])
  })
})
