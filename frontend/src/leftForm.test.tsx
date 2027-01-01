// A form left while the server still works on it: whatever its answer is, the page opened since stays as it is, with what was
// typed there, and a save or a deletion that failed is said in a toast. While the form is open it says so itself.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MotionGlobalConfig } from 'motion/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import App, { canLeave, setLeaveGuard } from './App'
import { justEnded } from './justEnded'
import { MOTION } from './motion'
import { SettingsProvider } from './settings'
import { errorResponse, mockFetch, testSettings, tick, toastTexts, type Call } from './testUtils'

const fade = MOTION as { page: number },
  usual = fade.page
const own = { notes: null, missing: [], used_by: 0, status: 'review', reviewed: true, card_id: 1, card_state: 'review', card_suspended: 0, card_interval: 9 }
const SPOTS = [1, 2, 3, 4, 5].map((tone) => ({ place_id: 1, tone, name: `Spot ${tone}`, notes: null, named: true, characters: [] }))
const PLACE = { ...own, id: 1, final: '-a', name: 'Town hall', level: 1, level_effective: 1, spots: SPOTS, used_by: [] }
const GUESTS = [
  { ...own, id: 1, initial: 'd-', name: 'Daniel', category: null, category_id: null, level: 1, level_effective: 1 },
  { ...own, id: 2, initial: 'l-', name: 'Linda', category: null, category_id: null, level: 1, level_effective: 1 },
]
const character = (id: number) => ({
  id,
  hanzi: id === 1 ? '一' : '二',
  keyword: `kw${id}`,
  pinyin: 'yī',
  tone: 1,
  reading: null,
  level: 1,
  lesson_order: id,
  scene: null,
  notes: null,
  stroke_gif_path: null,
  stroke_gif_url: null,
  source_url: null,
  guest: GUESTS[0],
  place: { id: 1, final: '-a', name: 'Town hall' },
  spot: SPOTS[0],
  objects: [{ id: 4, glyph: '冫', meaning: 'Ice', stroke_gif_path: null }],
  audio: [],
  cards: [],
  missing: [],
  problems: [],
  linked_object: null,
  words: [],
  status: 'review',
})
/** As the list has it: names instead of the parts themselves. */
const listed = (id: number) => ({ ...character(id), guest: 'd-', guest_name: 'Daniel', place: '-a', place_name: 'Town hall', spot: 'Spot 1', objects: '冫' })
const WORD = { id: 5, text: '一二', pinyin: 'yī èr', meaning: 'one two', level: 1, notes: null, locked: false, chars: [], card: null, status: 'review' }

/** The requests whose answer waits: "PUT /api/content/words/5". */
let held: Map<string, (answer: unknown) => void>
let holding: string[]
let taken: unknown // what /api/existing finds
let calls: Call[]
/** The answer to a held request arrives. */
const answer = async (what: string, a: unknown = {}) => {
  await waitFor(() => expect([...held.keys()]).toContain(what))
  await act(async () => {
    held.get(what)!(a)
    await tick(60)
  })
  held.delete(what)
}
const refused = () => errorResponse(422, { detail: 'The disk is full' })

beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  held = new Map()
  holding = []
  taken = null
  justEnded.id = null
  calls = mockFetch((url, method) => {
    const what = `${method} ${url.split('?')[0]}`
    const now = () => {
      const m = /^\/api\/content\/characters\/(\d+)/.exec(url)
      if (m) return character(Number(m[1]))
      if (url.startsWith('/api/content/characters')) return [listed(1), listed(2)]
      if (url === '/api/content/words/5') return WORD
      if (url === '/api/content/guests') return GUESTS
      if (url === '/api/content/places/1') return PLACE
      if (url.startsWith('/api/existing')) return { item: taken }
      if (url.startsWith('/api/dictionary/')) return { readings: [], dictionary_installed: true, strokes_installed: true }
      if (url.startsWith('/api/glyph')) return { character: null, object: null }
      if (url.startsWith('/api/spot')) return { spot: SPOTS[0] }
      if (url.startsWith('/api/words/')) return { available: true, entries: [], chars: [], locked: false, existing_id: null }
      if (url.startsWith('/resources/')) return new Response('', { status: 404 })
      if (url === '/api/levels') return [{ number: 1, characters: 2, mastered: 0, due_now: 1, by_kind: {} }]
      if (url === '/api/sessions') return { session_id: 1 }
      if (url === '/api/sessions/1/next')
        return {
          done: false,
          phase: 'reviews',
          card: null,
          counts: {},
          reviewed: 5,
          progress: { done: 5, left: 0 },
          transition: { reviewed: 5, seconds: 30, new_cards: 3 },
        }
      if (url.startsWith('/api/content/')) return []
      return {}
    }
    return holding.includes(what) ? new Promise((r) => held.set(what, (a) => r(a))) : now()
  })
})
afterEach(() => {
  cleanup()
  setLeaveGuard(null)
  fade.page = usual
  MotionGlobalConfig.skipAnimations = true
  vi.unstubAllGlobals()
})

const settle = (ms = 60) =>
  act(async () => {
    await tick(ms)
  })
const hash = () => window.location.hash
/** The page shown, not one that is still fading out. */
const page = () => document.querySelector<HTMLElement>('.page-frame:not([inert])')!
/** Another page, and the one before has faded out. */
const go = async (to: string) => {
  act(() => {
    window.location.hash = to
  })
  await settle(40)
  await waitFor(() => expect(document.querySelectorAll('.page-frame')).toHaveLength(1))
  await waitFor(() => expect(page().firstElementChild).not.toBeNull())
}
const back = async () => {
  act(() => window.history.back())
  await settle(250)
}
async function app(at: string) {
  window.history.replaceState(null, '', at)
  render(
    <SettingsProvider initial={testSettings()}>
      <App />
    </SettingsProvider>,
  )
  await waitFor(() => expect(page()?.firstElementChild).toBeTruthy())
  await settle()
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string | RegExp, value: string, root: HTMLElement = page()) => fireEvent.change(within(root).getByLabelText(label), { target: { value } })

interface Form {
  form: string
  list: string
  at: string
  key: string
  name: string
  url: string
  change?: [string, string]
}
const CHARACTER: Form = { form: 'character', list: '#/library/characters', at: '#/characters/1', key: '一', name: '一 yī', url: '/api/content/characters/1', change: ['Keyword', 'first'] } // prettier-ignore
const WORDS: Form = { form: 'word', list: '#/library/words', at: '#/words/5', key: '一二', name: '一二 yī èr', url: '/api/content/words/5', change: ['Meaning', 'twelve'] } // prettier-ignore
const PLACES: Form = { form: 'place', list: '#/library/places', at: '#/places/1', key: '-a', name: 'Place -a', url: '/api/content/places/1' }

const shown = (f: Form) => waitFor(() => expect(page().textContent).toContain(f.key))
/** Saved or deleted from the keyboard and the buttons, its answer still on its way. */
const start = async (f: Form, how: 'save' | 'delete', method = how === 'save' ? 'PUT' : 'DELETE') => {
  holding = [`${method} ${f.url}`]
  await shown(f)
  if (how === 'save') {
    type(...f.change!)
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
  } else {
    press(/^Delete/)
    const box = await screen.findByRole('dialog')
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: f.key } })
    fireEvent.click(within(box).getByRole('button', { name: 'Delete for good' }))
  }
  await waitFor(() => expect([...held.keys()]).toEqual(holding))
  const [what] = holding
  holding = []
  return what
}
const ok = (f: Form) => (f.form === 'word' ? WORD : f.form === 'character' ? character(1) : PLACE)

const WAYS: [Form, 'save' | 'delete'][] = [
  [CHARACTER, 'save'],
  [WORDS, 'save'],
  [CHARACTER, 'delete'],
  [WORDS, 'delete'],
  [PLACES, 'delete'],
]
const each = WAYS.map(([f, how]) => ({ f, how, name: `${how} a ${f.form}` }))

describe.each(each)('$name, then another page before the answer', ({ f, how }) => {
  it('another list stays, also when the form was opened right at its address', async () => {
    await app(f.at)
    const what = await start(f, how)
    await go('#/library/guests')
    await answer(what, ok(f))
    await settle(120)
    expect(hash()).toBe('#/library/guests')
    expect(toastTexts()).toHaveLength(1) // and it says that it worked
  })

  it('another list stays when the form was opened from a list: nothing goes back from it', async () => {
    await app(f.list)
    await go(f.at)
    const what = await start(f, how)
    await go('#/library/guests')
    await answer(what, ok(f))
    await settle(120)
    expect(hash()).toBe('#/library/guests')
  })

  it('the form of another character stays', async () => {
    await app(f.list)
    await go(f.at)
    const what = await start(f, how)
    await go('#/characters/2')
    type('Keyword', 'second')
    await answer(what, ok(f))
    await settle(120)
    expect(hash()).toBe('#/characters/2')
    expect(within(page()).getByLabelText<HTMLInputElement>('Keyword').value).toBe('second')
  })

  it('the same form opened again stays: from the list, and by Back', async () => {
    await app(f.list)
    await go(f.at)
    let what = await start(f, how)
    await go('#/library/guests')
    await go(f.at)
    await answer(what, ok(f))
    await settle(120)
    expect(hash()).toBe(f.at)

    what = await start(f, how)
    await go('#/library/objects')
    await back()
    expect(hash()).toBe(f.at) // the same entry of the history, opened again
    await answer(what, ok(f))
    await settle(120)
    expect(hash()).toBe(f.at)
  })

  it('a page with unsaved changes keeps them, and still asks before it is left', async () => {
    await app(f.list)
    await go(f.at)
    const what = await start(f, how)
    await go('#/library/guests')
    fireEvent.click(await screen.findByText('Linda'))
    const box = await screen.findByRole('dialog', { name: /^Edit guest/ })
    type(/^Notes/, 'Waves.', box)
    await answer(what, ok(f))
    await settle(120)
    expect([hash(), within(box).getByLabelText<HTMLTextAreaElement>(/^Notes/).value]).toEqual(['#/library/guests', 'Waves.'])
    await act(async () => expect(canLeave('/levels')).toBe(false))
    expect(box.isConnected && box.textContent).toContain('Discard changes?')
  })

  it('what fails is said in a toast that names the item, and in the form while that is open', async () => {
    await app(f.list)
    await go(f.at)
    await answer(await start(f, how), refused())
    expect(toastTexts()).toEqual([])
    expect(document.querySelector('.error')!.textContent).toBe('The disk is full')
    if (how === 'delete') {
      press('Cancel')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    const what = await start(f, how)
    await go('#/library/guests')
    await answer(what, refused())
    const item = how === 'delete' && f.form !== 'place' ? (f.form === 'word' ? 'Word 一二' : '一') : f.name
    expect(toastTexts()).toEqual([`${item} was not ${how === 'save' ? 'saved' : 'deleted'} / The disk is full`])
    expect(hash()).toBe('#/library/guests')
  })
})

describe('a form left while it saves', () => {
  it('"Save and add next" opens no empty form over the page opened since', async () => {
    await app('#/characters/1')
    await shown(CHARACTER)
    holding = ['PUT /api/content/characters/1']
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true, shiftKey: true })
    await go('#/library/guests')
    await answer(holding[0], character(1))
    await settle(120)
    expect(hash()).toBe('#/library/guests')
  })

  it('saved, but its recording was not: the toast says which of the two', async () => {
    await app('#/characters/1')
    await shown(CHARACTER)
    fireEvent.change(document.querySelector('input[type="file"][accept="audio/*"]')!, {
      target: { files: [new File(['x'], 'yi.mp3', { type: 'audio/mpeg' })] },
    })
    holding = ['POST /api/media']
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(held.size).toBe(1))
    await go('#/library/guests')
    await answer(holding[0], refused())
    expect(toastTexts()).toEqual(['The recording of 一 yī was not saved / The disk is full'])
  })

  it('opened again while it fades out it is a new form, and stays', async () => {
    await app('#/library/characters')
    await go('#/characters/1')
    const what = await start(CHARACTER, 'save')
    fade.page = 3000 // drawing a page takes longer here than the fade itself
    MotionGlobalConfig.skipAnimations = false
    const before = page()
    act(() => {
      window.location.hash = '#/library/objects'
    })
    await waitFor(() => expect(document.querySelectorAll('.page-frame')).toHaveLength(2))
    act(() => {
      window.location.hash = '#/characters/1'
    })
    await waitFor(() => expect(page()).toBe(before)) // on its way out, and back
    await waitFor(() => expect(within(page()).getByLabelText<HTMLInputElement>('Keyword').value).toBe('kw1'))
    await answer(what, character(1))
    await settle(120)
    expect(hash()).toBe('#/characters/1')
  })
})

describe('the place page, which saves its fields by itself', () => {
  const leaveWith = async (label: string, value: string) => {
    await app('#/library/places')
    await go('#/places/1')
    await shown(PLACES)
    const field = within(page()).getByLabelText(label)
    fireEvent.change(field, { target: { value } })
    fireEvent.blur(field)
  }
  it('a field that was not saved once the page was left: a toast', async () => {
    holding = ['PUT /api/content/places/1']
    await leaveWith('Name', 'Library')
    await go('#/library/guests')
    await answer(holding[0], refused())
    expect(toastTexts()).toEqual(['-a Town hall was not saved / The disk is full'])
  })
  it('a final that another place has: a toast too', async () => {
    holding = ['GET /api/existing']
    await leaveWith('Final', '-ei')
    await go('#/library/guests')
    await answer(holding[0], { item: { id: 9, key: '-ei', name: 'Library', level: 1 } })
    expect(toastTexts()).toEqual(['-a Town hall was not saved / -ei already exists'])
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  })
  it('spots that were not saved: a toast', async () => {
    vi.stubGlobal('confirm', () => true)
    await app('#/places/1')
    await shown(PLACES)
    press(/^Edit/)
    fireEvent.change(screen.getByDisplayValue('Spot 1'), { target: { value: 'Reading corner' } })
    holding = ['PUT /api/content/places/1/spots']
    press(/^Save/)
    await go('#/library/guests')
    await answer(holding[0], refused())
    expect(toastTexts()).toEqual(['-a Town hall was not saved / The disk is full'])
  })
})

describe('a dialog left while it saves', () => {
  /** Linda's dialog, on the page at `at`, saving a new note; then `to`, the changes given up. */
  const leaveDialog = async (at: string, to: string) => {
    await app(at)
    const box = await screen.findByRole('dialog', { name: /^Edit guest/ })
    type(/^Notes/, 'Waves.', box)
    holding = ['PUT /api/content/guests/2']
    fireEvent.click(within(box).getByRole('button', { name: /^Save/ }))
    await waitFor(() => expect(held.size).toBe(1))
    act(() => {
      window.location.hash = to
    })
    fireEvent.click(await within(box).findByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(hash()).toBe(to))
    await go(to)
  }
  it('in Levels: nothing goes back from the page opened since', async () => {
    await leaveDialog('#/levels?open=guest-2', '#/library/objects')
    await answer('PUT /api/content/guests/2', GUESTS[1])
    await settle(150)
    expect(hash()).toBe('#/library/objects')
  })
  it('deleted in Levels: the same', async () => {
    await app('#/levels')
    await go('#/levels?open=guest-2')
    await screen.findByRole('dialog', { name: /^Edit guest/ })
    press(/^Delete/)
    const sure = await screen.findByRole('dialog', { name: /for good/ })
    fireEvent.change(within(sure).getByRole('textbox'), { target: { value: 'l-' } })
    holding = ['DELETE /api/content/guests/2']
    fireEvent.click(within(sure).getByRole('button', { name: 'Delete for good' }))
    await go('#/library/objects')
    await answer(holding[0], {})
    await settle(150)
    expect(hash()).toBe('#/library/objects')
  })
  it('the guard of the page opened since stays', async () => {
    await leaveDialog('#/library/guests?open=2', '#/places/1')
    await shown(PLACES)
    press(/^Edit/)
    fireEvent.change(screen.getByDisplayValue('Spot 1'), { target: { value: 'Reading corner' } })
    await answer('PUT /api/content/guests/2', GUESTS[1])
    const asked = vi.fn(() => false)
    vi.stubGlobal('confirm', asked)
    expect([canLeave('/levels'), asked.mock.calls.length]).toEqual([false, 1])
  })
  it('what fails is said in a toast', async () => {
    await leaveDialog('#/library/guests?open=2', '#/library/objects')
    await answer('PUT /api/content/guests/2', refused())
    expect(toastTexts()).toEqual(['l- Linda was not saved / The disk is full'])
  })
  it('a new guest that was not created: a toast', async () => {
    await app('#/library/guests?new=1')
    const box = await screen.findByRole('dialog', { name: 'New guest' })
    type('Initial', 'm-', box)
    type('Name', 'Martin', box)
    holding = ['POST /api/content/guests']
    await settle(100)
    fireEvent.keyDown(within(box).getByLabelText('Name'), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(held.size).toBe(1))
    await go('#/library/objects')
    await answer(holding[0], refused())
    expect(toastTexts()).toEqual(['m- Martin was not saved / The disk is full'])
  })
})

describe('a review', () => {
  it('left while it ends: the page opened since stays, and the ratings of the summary stay closed', async () => {
    await app('#/review?mode=due')
    await screen.findByText('5 cards in under a minute')
    holding = ['POST /api/sessions/1/end']
    fireEvent.keyDown(window, { key: 'Escape' })
    await go('#/library/guests')
    await answer(holding[0], { reviewed: 5, new_milestones: [{ kind: 'x' }] })
    await settle(120)
    expect([hash(), justEnded.id, window.sessionStorage.getItem('ziying-new-milestones')]).toEqual(['#/library/guests', null, null])
  })
  it('asked for, then another page: it does not open over that one', async () => {
    await app('#/library/guests')
    holding = ['GET /api/review/status']
    fireEvent.click(document.querySelector('.sidebar a.nav-item[data-nav="review"]')!)
    await go('#/library/objects')
    await answer(holding[0], { available: 3, next_due: null })
    await settle(120)
    expect(hash()).toBe('#/library/objects')
  })
})

it('a guard is taken away by what set it, never one set since', () => {
  const release = setLeaveGuard(() => true)
  const other = setLeaveGuard(() => false)
  release()
  expect(canLeave()).toBe(false)
  other()
  expect(canLeave()).toBe(true)
})
