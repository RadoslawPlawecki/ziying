// The history of a card: the dialog (header, columns, pages, arrow keys) and the clock that opens it from every list.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import HistoryModal from './components/History'
import { Modal } from './components/Pickers'
import { SettingsProvider } from './settings'
import type { Shortcut } from './shortcuts'
import { mockFetch, testSettings, tick, type Call } from './testUtils'
import { readCss } from './testSources'

beforeEach(() => {
  clearApiCache()
  window.localStorage.clear()
  vi.useFakeTimers({ now: new Date(2026, 11, 27, 12), shouldAdvanceTime: true })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const wrap = (node: React.ReactNode) => render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)

const answer = (id: number, over: object = {}) => ({
  id,
  reviewed_at: new Date(2026, 10, id, 14, 5).toISOString(),
  rating: 3,
  typed_answer: null,
  think_ms: 4500,
  state_after: 'review',
  interval_after: 19,
  ...over,
})
const answers = (n: number) => Array.from({ length: n }, (_, i) => answer(i + 1))
const due = new Date(2026, 11, 31, 4).toISOString()
const card = (over: object = {}) => ({ id: 1, kind: 'scene_read', state: 'review', lapses: 0, suspended: 0, due_at: due, ...over })
const show = async (over: object, history: object[], more: object = {}) => {
  mockFetch(() => ({ key: '一', name: 'one', card: card(over), history, ...more }))
  wrap(<HistoryModal cardId={1} onClose={() => {}} />)
  await waitFor(() => expect(document.querySelector('.modal-head h2')).not.toBeNull())
  await settle()
}
/** the listeners an answer brings are there a moment after it is drawn */
const settle = () =>
  act(async () => {
    await tick()
  })
const rows = () => [...document.querySelectorAll('.history-table.is-current tbody tr')].map((r) => [...r.children].map((c) => c.textContent))
const range = () => document.querySelector('.pager-range')?.textContent
const arrow = (name: string) => screen.getByRole('button', { name })
const key = (k: string, target: Element | Window = window) => fireEvent.keyDown(target, { key: k })

describe('the dialog', () => {
  it('a line per answer, the newest first, full dates with the year, the time in the tooltip, what was typed', async () => {
    await show({}, [
      answer(2, {
        reviewed_at: new Date(2025, 11, 2, 9).toISOString(),
        rating: 1,
        state_after: 'learning',
        interval_after: null,
        due_after: new Date(2025, 11, 2, 9, 10).toISOString(),
        typed_answer: 'One \u00b7 yì',
      }),
      answer(10, { rating: 1, replaced: 1 }),
      answer(12, { typed_keyword: 'One', typed_pinyin: 'yī' }),
    ])
    expect([...document.querySelectorAll('.history-table th')].map((h) => h.textContent)).toEqual(['Date', 'Rating', 'Answer', 'Time', 'Next review in'])
    expect(rows()).toEqual([
      ['12 November 2026', 'Good', 'One, yī', '4.5 s', '19 days'],
      ['2 December 2025', 'Incorrect', 'One, yì', '4.5 s', '10 minutes'],
    ])
    expect(document.querySelector<HTMLElement>('td.h-date')!.dataset.tip).toBe('12 November 2026, 14:05')
    expect(document.querySelector('.modal')!.textContent).not.toMatch(/\u00b7|ease|quiz|lapse/i)
  })
  const heads = () => [...document.querySelectorAll('.history-table th')].map((h) => h.textContent)
  it('beside typed answers: "Nothing typed", muted; on a drawn card "Guided" or "Free" instead, and what was typed in the past stays', async () => {
    await show({}, [answer(3, { typed_keyword: 'One' }), answer(1, { typed_answer: '  ' })])
    expect(
      rows()
        .map((r) => r[2])
        .sort(),
    ).toEqual(['Nothing typed', 'One'])
    cleanup()
    await show({ kind: 'scene_write' }, [
      answer(6, { drawing: 'guided' }),
      answer(5, { drawing: 'free' }),
      answer(3, { typed_answer: '十' }),
      answer(2, { quiz_mistakes: 0 }),
      answer(1, { typed_answer: '  ' }),
      answer(4, { typed_answer: '十', quiz_mistakes: 2 }),
    ])
    expect(heads()[2]).toBe('Answer')
    // two of them without a stored mode: strokes corrected, or none
    expect(
      rows()
        .map((r) => r[2])
        .sort(),
    ).toEqual(['Free', 'Free', 'Guided', 'Guided', '十', '十'])
    expect([...document.querySelectorAll('td.h-answer')].every((td) => (td.textContent === '十') === !td.querySelector('.muted'))).toBe(true)
  })
  it.each(['object', 'scene_write'])('%s, nothing typed at all: how it was drawn, under the same heading', async (kind) => {
    await show({ kind }, [answer(2, { drawing: 'guided' }), answer(1, { drawing: 'free' })])
    expect(heads()[2]).toBe('Answer')
    expect(
      rows()
        .map((r) => r[2])
        .sort(),
    ).toEqual(['Free', 'Guided'])
  })
  it.each(['guest', 'place', 'object', 'scene_read', 'scene_write', 'word_read'])(
    '%s: the same columns whatever its rows hold; the time always has one decimal',
    async (kind) => {
      await show({ kind }, [answer(12, { think_ms: 11000 })])
      expect(heads()).toEqual(['Date', 'Rating', 'Answer', 'Time', 'Next review in'])
      expect([rows()[0][2], rows()[0][3]]).toEqual([['object', 'scene_write'].includes(kind) ? 'Free' : 'Nothing typed', '11.0 s'])
      expect(document.querySelector('td.h-answer .muted')).not.toBeNull()
    },
  )

  const next = () => document.querySelector('.history-head .peek-summary')!.textContent
  it.each<[string, object]>([
    ['Next review on 31 December 2026', {}],
    ['Due today', { due_at: new Date(2026, 11, 20, 4).toISOString() }],
    ['Due today, 14:35', { state: 'learning', due_at: new Date(2026, 11, 27, 14, 35).toISOString() }],
    ['Suspended, no next review', { suspended: 1 }],
  ])('the second line: %s', async (text, over) => {
    await show(over, answers(1))
    expect(next()).toBe(text)
  })
  it('a new card: "Not reviewed yet" and no table', async () => {
    await show({ state: 'new', due_at: null }, [])
    expect(next()).toBe('Not reviewed yet')
    expect(document.querySelector('table')).toBeNull()
  })

  it.each(['one', 'to study or learn something thoroughly'])(
    'the header of one card: the name (%s) over the next review, the kind as a chip on the right, all of it read out',
    async (name) => {
      await show({}, answers(1), { name })
      const head = document.querySelector('.modal-head')!
      expect([...head.children].map((x) => x.className.split(' ').at(-1))).toEqual(['history-head', 'history-kind', 'modal-close'])
      expect([...head.querySelector('.history-head')!.children].map((x) => x.tagName)).toEqual(['H2', 'P'])
      expect(head.querySelector('.history-kind .kind-chip')!.textContent).toBe('Scene (read)')
      expect(head.querySelector('.kind-chip .st-dot, .kind-chip svg')).toBeNull()
      const said = document
        .querySelector('[role="dialog"]')!
        .getAttribute('aria-describedby')!
        .split(' ')
        .map((id) => document.getElementById(id)!.textContent)
        .join(' ')
      expect(said).toBe(`一${name} Scene (read) Next review on 31 December 2026`)
    },
  )

  it.each([
    [8, null, 1],
    [9, '1–8 of 9', 2],
    [17, '1–8 of 17', 3],
  ])('%i answers: "%s", %i pages, each drawn as high as the highest', async (n, text, pages) => {
    await show({}, answers(n))
    expect(rows()).toHaveLength(8)
    expect(range() ?? null).toBe(text)
    // every page lies on the same grid cell: the tallest one gives the height, so the arrows stay where they are
    expect(document.querySelectorAll('.history-pages > table')).toHaveLength(pages)
    expect(document.querySelectorAll('.history-pages > table[aria-hidden="true"]')).toHaveLength(pages - 1)
    const css = readCss()
    expect(/\.history-table \{ grid-area: 1 \/ 1[^}]*visibility: hidden/.test(css)).toBe(true)
  })
  it('the arrows, Page Up and Page Down turn the pages; ← → do nothing here; at the ends they are greyed, not gone; the range is announced', async () => {
    await show({}, answers(17))
    expect(document.querySelector('.pager-range')!.getAttribute('aria-live')).toBe('polite')
    expect([arrow('Previous page').getAttribute('aria-disabled'), arrow('Next page').getAttribute('aria-disabled')]).toEqual(['true', null])
    fireEvent.click(arrow('Next page'))
    expect([range(), rows().length]).toEqual(['9–16 of 17', 8])
    key('ArrowRight')
    key('ArrowLeft')
    key('ArrowLeft')
    expect(range()).toBe('9–16 of 17')
    expect([document.querySelector('.history-place'), screen.queryByRole('button', { name: 'Next card' })]).toEqual([null, null])
    key('PageDown')
    expect([range(), rows().map((r) => r[0])]).toEqual(['17 of 17', ['1 November 2026']])
    key('PageDown')
    fireEvent.click(arrow('Next page'))
    expect([range(), arrow('Next page').getAttribute('aria-disabled')]).toEqual(['17 of 17', 'true'])
    key('PageUp')
    key('PageUp')
    key('PageUp')
    expect(range()).toBe('1–8 of 17')
  })
  it('one page: Page Down scrolls as everywhere', async () => {
    await show({}, answers(8))
    expect(key('PageDown')).toBe(true) // not prevented
  })
  it('in a text field no key turns the page', async () => {
    mockFetch(() => ({ key: '一', name: 'one', card: card(), history: answers(9) }))
    wrap(
      <>
        <input aria-label="field" />
        <HistoryModal cardId={1} onClose={() => {}} />
      </>,
    )
    await waitFor(() => expect(range()).toBe('1–8 of 9'))
    await settle()
    key('PageDown', document.querySelector('input')!)
    expect(range()).toBe('1–8 of 9')
    key('PageDown')
    expect(range()).toBe('9 of 9')
  })

  it("a character's two cards: the one reviewed last first, a switch between them that starts at page 1", async () => {
    await show({ id: 5, kind: 'scene_write' }, answers(9), { others: [{ card: card({ id: 4 }), history: answers(10) }] })
    const options = () =>
      within(screen.getByRole('radiogroup', { name: 'Card' }))
        .getAllByRole('radio')
        .map((r) => [r.textContent, r.getAttribute('aria-checked')])
    expect(options()).toEqual([
      ['Scene (read)', 'false'],
      ['Scene (write)', 'true'],
    ])
    expect(document.querySelector('.kind-chip')).toBeNull()
    key('PageDown')
    expect(range()).toBe('9 of 9')
    fireEvent.click(screen.getByRole('radio', { name: 'Scene (read)' }))
    expect([options()[0][1], range()]).toEqual(['true', '1–8 of 10'])
    key('ArrowRight', screen.getByRole('radio', { name: 'Scene (read)' })) // on the switch they change the card, not the page
    expect([options()[1][1], range()]).toEqual(['true', '1–8 of 9'])
  })

  it('the switch changes the next review and the table and moves nothing: both cards keep their place, and the pager stays for the shorter one', async () => {
    await show({ id: 5, kind: 'scene_write' }, answers(9), {
      others: [{ card: card({ id: 4, due_at: new Date(2027, 1, 11, 4).toISOString() }), history: answers(2) }],
    })
    expect(document.querySelector('.history-kind [role="radiogroup"]')).not.toBeNull()
    const drawn = () => document.querySelectorAll('.history-cards > .history-pages').length
    expect([next(), rows().length, range(), drawn()]).toEqual(['Next review on 31 December 2026', 8, '1–8 of 9', 2])
    fireEvent.click(screen.getByRole('radio', { name: 'Scene (read)' }))
    expect([next(), rows().length, range(), drawn()]).toEqual(['Next review on 11 February 2027', 2, '1–2 of 2', 2])
    expect(document.querySelectorAll('.history-table:not([aria-hidden])')).toHaveLength(1)
  })

  it('on top of another dialog Esc closes only the history; what was typed there stays and the clock has the focus', async () => {
    mockFetch(() => ({ key: 'zh-', name: 'Zachary', card: card({ kind: 'guest' }), history: answers(2) }))
    function Edit() {
      const [open, setOpen] = useState(true),
        [past, setPast] = useState(false)
      return open ? (
        <Modal title="Edit" onClose={() => setOpen(false)}>
          <input aria-label="Name" />
          <button type="button" onClick={() => setPast(true)}>
            clock
          </button>
          {past && <HistoryModal cardId={1} onClose={() => setPast(false)} />}
        </Modal>
      ) : null
    }
    wrap(<Edit />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'typed' } })
    const clock = screen.getByRole('button', { name: 'clock' })
    act(() => clock.focus())
    fireEvent.click(clock)
    await waitFor(() => expect(document.querySelector('.history-table')).not.toBeNull())
    await settle()
    key('Escape', document.activeElement!)
    await waitFor(() => expect(document.querySelector('.history-table')).toBeNull())
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('typed')
    await waitFor(() => expect(document.activeElement).toBe(clock))
  })
})

describe('the clock in the lists', () => {
  const own = {
    notes: null,
    level: 1,
    level_effective: 1,
    missing: [],
    used_by: 1,
    card_state: 'review',
    card_due_at: due,
    card_id: 1,
    status: 'review',
    reviewed: true,
  }
  const spots = [1, 2, 3, 4, 5].map((tone) => ({ tone, name: `s${tone}`, notes: null }))
  const lists: Record<string, object[]> = {
    guests: [
      { ...own, id: 1, initial: 'zh-', name: 'Zachary', category: 'Neighbours', category_id: 1 },
      { ...own, id: 2, initial: 'r-', name: 'Robert', category: 'Neighbours', category_id: 1, card_state: 'new', status: 'new', reviewed: false },
    ],
    places: [{ ...own, id: 1, final: '-ong', name: 'Lighthouse', spots }],
    objects: [{ ...own, id: 1, glyph: '日', meaning: 'sun', linked: null }],
    characters: [
      {
        id: 1,
        hanzi: '午',
        keyword: 'noon',
        pinyin: 'wǔ',
        tone: 3,
        level: 1,
        hsk: 1,
        missing: [],
        audio_count: 0,
        has_gif: 0,
        status: 'review',
        reviewed: true,
      },
    ],
    words: [
      {
        id: 1,
        text: '人口',
        pinyin: 'rénkǒu',
        meaning: 'population',
        level: 1,
        hsk: 2,
        chars: [],
        locked: false,
        status: 'review',
        card: { id: 9, state: 'review', suspended: 0, due_at: due, interval_days: 3, reviewed: true },
      },
    ],
  }
  let calls: Call[]
  beforeEach(() => {
    vi.resetModules()
    calls = mockFetch((url) => {
      if (url.endsWith('/history')) return { key: 'k', name: 'n', card: card(), history: answers(1) }
      if (url === '/api/levels') return [{ number: 1, characters: 1, mastered: 0, due_now: 1, by_kind: {} }]
      return lists[url.replace('/api/content/', '')] ?? []
    })
  })
  const list = async (page: string, query = 'group=none') => {
    window.history.replaceState(null, '', '#/library')
    const { default: Page } = await import(`./pages/${page}.tsx`)
    const { SettingsProvider: Provider } = await import('./settings')
    render(
      <Provider initial={testSettings()}>
        <Page params={new URLSearchParams(query)} />
      </Provider>,
    )
    await act(async () => {
      await tick(30)
    })
  }
  const clock = () => [...document.querySelectorAll<HTMLButtonElement>('.row-history')].find((b) => !b.getAttribute('aria-label')!.includes('r-,'))!

  it.each([
    ['Characters', 'History of 午', 'History of 午, character', '/api/content/characters/1/history'],
    ['Words', 'History of 人口', 'History of 人口, word', '/api/content/words/1/history'],
    ['Guests', 'History of zh-', 'History of zh-, guest', '/api/content/guests/1/history'],
    ['Places', 'History of -ong', 'History of -ong, place', '/api/content/places/1/history'],
    ['Objects', 'History of 日', 'History of 日, object', '/api/content/objects/1/history'],
  ])(
    '%s: the clock opens the history and not the row; it is loaded only then (with its neighbours), and the focus goes to the row',
    async (page, tip, name, url) => {
      await list(page)
      expect([clock().dataset.tip, clock().getAttribute('aria-label')]).toEqual([tip, name])
      expect(clock().parentElement!.lastElementChild!).toBe(clock()) // after the audio and GIF marks
      expect(calls.some((c) => c.url.endsWith('/history'))).toBe(false)
      const at = window.location.hash
      fireEvent.click(clock())
      await waitFor(() => expect(document.querySelector('.history-table')).not.toBeNull())
      expect(calls.find((c) => c.url.endsWith('/history'))!.url).toBe(url)
      await settle()
      expect([window.location.hash, document.querySelectorAll('[role="dialog"]').length, document.querySelector('aside.peek')]).toEqual([at, 1, null])
      key('Escape', document.activeElement!)
      await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull())
      await waitFor(() => expect(document.activeElement).toBe(clock().closest('.glist-row')))
    },
  )
  it('Levels: every kind of row has one', async () => {
    await list('Levels', '')
    expect([...document.querySelectorAll<HTMLElement>('.row-history')].map((b) => b.dataset.tip).sort()).toEqual(
      ['History of zh-', 'Not reviewed yet', 'History of -ong', 'History of 日', 'History of 午', 'History of 人口'].sort(),
    )
  })
  it('the row still opens its item', async () => {
    await list('Guests')
    fireEvent.click(document.querySelector('.glist-row')!)
    await waitFor(() => expect(document.querySelector('[role="dialog"] input')).not.toBeNull())
    expect(document.querySelector('.history-table')).toBeNull()
  })
  it('a card without reviews: greyed, "Not reviewed yet", and nothing opens, by H either', async () => {
    await list('Guests')
    const none = [...document.querySelectorAll<HTMLButtonElement>('.row-history')].find((b) => b.getAttribute('aria-label') === 'History of r-, guest')!
    expect([none.dataset.tip, none.getAttribute('aria-disabled'), none.classList.contains('is-off')]).toEqual(['Not reviewed yet', 'true', true])
    fireEvent.click(none)
    act(() => none.closest<HTMLElement>('.glist-row')!.focus())
    key('h', document.activeElement!)
    await act(async () => {
      await tick(30)
    })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })
  it('H opens the history of the row in focus, not without one and never while typing', async () => {
    await list('Characters')
    key('h', document.body)
    const search = screen.getByRole('searchbox')
    act(() => search.focus())
    key('h', search)
    await act(async () => {
      await tick(30)
    })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    act(() => document.querySelector<HTMLElement>('.glist-row')!.focus())
    key('h', document.activeElement!)
    await waitFor(() => expect(document.querySelector('.history-table')).not.toBeNull())
  })
  it('H is in the list of shortcuts next to P, and nothing else uses it', async () => {
    const { SHORTCUTS } = await import('./shortcuts')
    const all = Object.entries(SHORTCUTS as Record<string, Shortcut>)
    const ids = all.map(([id]) => id)
    expect(ids.indexOf('listHistory')).toBe(ids.indexOf('listPlay') + 1)
    expect(all.filter(([, s]) => s.combos.some((c) => c.key === 'h' && !c.mod)).map(([id]) => id)).toEqual(['listHistory'])
  })
  it("a phone's rows have no clock", async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), addEventListener() {}, removeEventListener() {} }))
    await list('Guests')
    expect(document.querySelectorAll('.glist-row').length).toBeGreaterThan(0)
    expect(clock()).toBeUndefined()
  })
})

describe('from row to row', () => {
  const own = {
    notes: null,
    level: 1,
    level_effective: 1,
    missing: [],
    used_by: 1,
    card_state: 'review',
    card_due_at: due,
    card_id: 1,
    status: 'review',
    reviewed: true,
  }
  const char = (id: number, hanzi: string, level = 1) => ({
    id,
    hanzi,
    keyword: `k${id}`,
    pinyin: 'wǔ',
    tone: 3,
    level,
    hsk: 1,
    missing: [],
    audio_count: 0,
    has_gif: 0,
    status: 'review',
    reviewed: true,
  })
  const lists: Record<string, object[]> = {
    guests: [
      { ...own, id: 1, initial: 'zh-', name: 'Zachary', category: 'Neighbours', category_id: 1 },
      { ...own, id: 2, initial: 'r-', name: 'Robert', category: 'Neighbours', category_id: 1, card_state: 'new', status: 'new', reviewed: false },
    ],
    places: [],
    objects: [],
    characters: [char(1, '午'), char(2, '中'), char(3, '国'), char(9, '天', 2)],
    words: [{ id: 1, text: '人口', pinyin: 'rénkǒu', meaning: 'population', level: 1, hsk: 2, chars: [], locked: true, status: 'locked', card: null }],
  }
  // zh- (10 answers), r- (none), then the characters: read 1 or 9 answers, write 2, reviewed last: 午 write, the others read; the word has no card
  const past = (entity: string, id: number) => {
    if (entity === 'words') return { card: null, key: '人口', name: 'population', history: [], others: [] }
    if (entity === 'guests')
      return {
        key: id === 1 ? 'zh-' : 'r-',
        name: id === 1 ? 'Zachary' : 'Robert',
        card: card({ id: 100 + id, kind: 'guest', ...(id === 2 ? { state: 'new', due_at: null } : {}) }),
        history: id === 1 ? answers(10) : [],
        others: [],
      }
    const read = { card: card({ id: id * 10, kind: 'scene_read' }), history: answers(id === 2 ? 9 : 1) },
      write = { card: card({ id: id * 10 + 1, kind: 'scene_write' }), history: answers(2) }
    const [a, b] = id === 1 ? [write, read] : [read, write]
    return { key: ['', '午', '中', '国'][id] ?? '天', name: `k${id}`, ...a, others: [b] }
  }
  let calls: Call[], late: Promise<void> | null
  beforeEach(() => {
    vi.resetModules()
    late = null
    window.history.replaceState(null, '', '#/levels')
    calls = mockFetch(async (url) => {
      const m = /content\/([a-z]+)\/(\d+)\/history/.exec(url)
      if (m) {
        if (late) await late
        return past(m[1], Number(m[2]))
      }
      if (url === '/api/levels') return [1, 2].map((number) => ({ number, characters: 1, mastered: 0, due_now: 1, by_kind: {} }))
      return lists[url.replace('/api/content/', '')] ?? []
    })
  })
  const levels = async () => {
    const { default: Page } = await import('./pages/Levels.tsx')
    const { SettingsProvider: Provider } = await import('./settings')
    render(
      <Provider initial={testSettings()}>
        <Page params={new URLSearchParams()} />
      </Provider>,
    )
    await act(async () => {
      await tick(30)
    })
  }
  const row = (k: string) => document.querySelector<HTMLElement>(`.glist-row[data-key="r:${k}"]`)!
  const open = async (k: string) => {
    fireEvent.click(row(k).querySelector('.row-history')!)
    await waitFor(() => expect(document.querySelector('.history-place')).not.toBeNull())
    await settle()
  }
  const press = async (k: string, target: Element = document.activeElement ?? document.body) => {
    key(k, target)
    await act(async () => {
      await tick(20)
    })
  }
  const at = () => [
    document.querySelector('.history-place')!.textContent,
    document.querySelector('.history-head h2')!.firstElementChild?.textContent ?? document.querySelector('.history-head h2')!.firstChild!.textContent,
  ]
  const place = () => at()[0]
  const card1 = () => document.querySelector('.history-kind [aria-checked="true"]')?.textContent ?? document.querySelector('.kind-chip')?.textContent ?? null
  const off = () => ['Previous card', 'Next card'].map((n) => arrow(n).getAttribute('aria-disabled'))

  it("every row in the list's order, a character once, on into the next level and back; only the ends of the list are greyed, and go nowhere", async () => {
    await levels()
    await open('g1')
    expect([place(), off(), arrow('Next card').dataset.tip, arrow('Previous card').dataset.tip]).toEqual([
      'Level 1 1 of 6',
      ['true', null],
      'Next card',
      'Previous card',
    ])
    await press('ArrowLeft')
    fireEvent.click(arrow('Previous card'))
    await settle()
    expect(place()).toBe('Level 1 1 of 6')
    const seen = [document.querySelector('.history-head h2')!.textContent]
    for (let i = 0; i < 5; i++) {
      if (i % 2) fireEvent.click(arrow('Next card'))
      await (i % 2
        ? act(async () => {
            await tick(20)
          })
        : press('ArrowRight'))
      seen.push(document.querySelector('.history-head h2')!.textContent)
    }
    const shown = [...document.querySelectorAll('.glist-group')][0].querySelectorAll('.glist-row .cell-hanzi')
    expect(seen.map((x) => /^(zh-|r-|午|中|国|人口)/.exec(x!)?.[1])).toEqual([...shown].map((x) => x.textContent))
    expect([place(), off()]).toEqual(['Level 1 6 of 6', [null, null]])
    await press('ArrowRight')
    expect([at(), off()]).toEqual([
      ['Level 2 1 of 1', '天'],
      [null, 'true'],
    ])
    await press('ArrowRight')
    expect(at()).toEqual(['Level 2 1 of 1', '天'])
    await press('ArrowLeft')
    expect([place(), off()]).toEqual(['Level 1 6 of 6', [null, null]])
  })
  it('a card without answers and an item without a card are not skipped: a sentence, no table and no pager', async () => {
    await levels()
    await open('g1')
    await press('ArrowRight')
    const body = () => [
      document.querySelector('.history-head p.muted')!.textContent,
      document.querySelector('.modal-body')!.textContent,
      document.querySelector('.history-table'),
      document.querySelector('.pager'),
      card1(),
    ]
    expect(body()).toEqual(['Not reviewed yet', 'Your answers will show here after the first review.', null, null, 'Guest review'])
    for (let i = 0; i < 4; i++) await press('ArrowRight')
    expect([place(), ...body()]).toEqual([
      'Level 1 6 of 6',
      'Not reviewed yet',
      'Your answers will show here after the first review.',
      null,
      null,
      'Word review',
    ])
  })
  it('write stays chosen on the next characters, also with other kinds between; each card starts at its first page', async () => {
    await levels()
    await open('c1')
    expect(card1()).toBe('Scene (write)') // the one reviewed last
    await press('ArrowRight')
    expect([card1(), rows().length]).toEqual(['Scene (write)', 2])
    fireEvent.click(screen.getByRole('radio', { name: 'Scene (read)' }))
    await press('PageDown')
    expect(range()).toBe('9 of 9')
    await press('ArrowLeft')
    expect([card1(), rows().length]).toEqual(['Scene (read)', 1])
    await press('ArrowLeft')
    await press('ArrowLeft') // r-, zh-
    expect([card1(), range()]).toEqual(['Guest review', '1–8 of 10'])
    for (let i = 0; i < 3; i++) await press('ArrowRight')
    expect([at()[1], card1(), range()]).toEqual(['中', 'Scene (read)', '1–8 of 9'])
    fireEvent.click(screen.getByRole('radio', { name: 'Scene (write)' })) // as high as its own two answers
    expect([rows().length, document.querySelector('.pager'), document.querySelectorAll('.history-table').length]).toEqual([2, null, 1])
  })
  it('← → on the switch: its own when a key brought the focus there, the next card after a click; at first the focus is elsewhere', async () => {
    await levels()
    await open('c2')
    const radio = (name: string) => screen.getByRole('radio', { name })
    expect(document.activeElement!.closest('[role="radiogroup"]')).toBeNull()
    act(() => radio('Scene (read)').focus())
    await press('ArrowRight')
    expect([place(), card1()]).toEqual(['Level 1 4 of 6', 'Scene (write)'])
    // a click, while the focus from the key is still there: it goes to the dialog, and no click puts it back
    expect(fireEvent.mouseDown(radio('Scene (read)'))).toBe(false)
    fireEvent.click(radio('Scene (read)'))
    expect([document.activeElement!.getAttribute('role'), card1()]).toEqual(['dialog', 'Scene (read)'])
    await press('ArrowRight')
    expect([place(), card1()]).toEqual(['Level 1 5 of 6', 'Scene (read)'])
  })
  it('the card shown stays until the next one is there, and an answer that comes too late is dropped', async () => {
    await levels()
    let go = () => {}
    await open('c2') // 国 and 午 are loaded ahead
    expect(
      calls
        .filter((c) => c.url.endsWith('/history'))
        .map((c) => c.url)
        .sort(),
    ).toEqual([1, 2, 3].map((n) => `/api/content/characters/${n}/history`))
    late = new Promise((r) => {
      go = r
    })
    await press('ArrowRight')
    expect(at()).toEqual(['Level 1 5 of 6', '国'])
    await press('ArrowRight')
    expect(at()).toEqual(['Level 1 5 of 6', '国']) // the word is on its way
    await press('ArrowLeft')
    go()
    await act(async () => {
      await tick(20)
    })
    expect(at()).toEqual(['Level 1 5 of 6', '国'])
  })
  it('on closing, the row of the last card shown has the focus and is in view', async () => {
    await levels()
    await open('g1')
    await press('ArrowRight')
    await press('ArrowRight')
    const focus = vi.spyOn(row('c1'), 'focus')
    await press('Escape')
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(row('c1'))) // an effect's cleanup: a moment after the dialog has gone
    expect(focus).toHaveBeenCalledWith({ preventScroll: false })
  })
  it("the list's filters and order decide: rows left out are not counted, the arrows follow what is shown", async () => {
    const { default: GroupedList, ALWAYS_OPEN } = await import('./components/GroupedList')
    const { SettingsProvider: Provider } = await import('./settings')
    render(
      <Provider initial={testSettings()}>
        <GroupedList
          label="x"
          grouped
          fold={ALWAYS_OPEN}
          columns={[{ key: 'a', width: '1fr' }]}
          rowKey={(n: number) => `c${n}`}
          groups={[{ key: '1', label: 'Level 1', count: 2, rows: [3, 1] }]}
          history={(n) => ({ entity: 'characters', id: n, name: String(n), noun: 'character' })}
          renderRow={(_n, _s, clock) => <>{clock}</>}
        />
      </Provider>,
    )
    await open('c3')
    expect(at()).toEqual(['Level 1 1 of 2', '国'])
    await press('ArrowRight')
    expect([at(), off()]).toEqual([
      ['Level 1 2 of 2', '午'],
      [null, 'true'],
    ])
  })
  it('a row of a folded level is not skipped; its level opens only when the history closes on it', async () => {
    await levels()
    const head = () => document.querySelector('.glist-head[data-group="2"] .glist-toggle')!
    fireEvent.click(head())
    await act(async () => {
      await tick(30)
    })
    expect(head().getAttribute('aria-expanded')).toBe('false')
    await open('c3')
    await press('ArrowRight')
    await press('ArrowRight')
    expect([at(), head().getAttribute('aria-expanded')]).toEqual([['Level 2 1 of 1', '天'], 'false'])
    await press('ArrowLeft')
    await press('Escape')
    await act(async () => {
      await tick(300)
    })
    expect([head().getAttribute('aria-expanded'), document.activeElement]).toEqual(['false', document.querySelector('[data-key="r:w1"]')])
    await open('c3')
    await press('ArrowRight')
    await press('ArrowRight')
    await press('Escape')
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-key="r:c9"]')))
    expect(head().getAttribute('aria-expanded')).toBe('true')
  })
  it('works in every list, with its groups, search, filters and order; without groups only the place', async () => {
    const own2 = (id: number, over: object) => ({ ...own, id, ...over }),
      chars = (n: number) => ({ hsk: n, tone: 1, status: 'review' })
    const all: Record<string, object[]> = {
      guests: [
        own2(1, { initial: 'zh-', name: 'Zachary', category: 'Neighbours', category_id: 1 }),
        own2(2, { initial: 'b-', name: 'Bernard', category: 'Work', category_id: 2 }),
        own2(3, { initial: 'd-', name: 'Daniel', category: 'Neighbours', category_id: 1, level_effective: 2 }),
      ],
      places: [own2(1, { final: '-ang', name: 'Town hall', spots: [] }), own2(2, { final: '-a', name: 'Market', spots: [], level_effective: 2 })],
      objects: [own2(1, { glyph: '口', meaning: 'Mouth', level_effective: 2 }), own2(2, { glyph: '冫', meaning: 'Ice' })],
      characters: [
        { ...char(1, '午', 2), ...chars(1) },
        { ...char(2, '中'), ...chars(2) },
        { ...char(3, '国'), ...chars(1) },
      ],
      words: [
        {
          id: 1,
          text: '人口',
          pinyin: 'rénkǒu',
          meaning: 'population',
          level: 2,
          hsk: 2,
          chars: [],
          status: 'review',
          card: { id: 9, state: 'review', suspended: 0, due_at: due, interval_days: 3, reviewed: true },
        },
        { id: 2, text: '中国', pinyin: 'Zhōngguó', meaning: 'China', level: 1, hsk: 1, chars: [], status: 'new', card: null },
      ],
    }
    mockFetch((url) => {
      const m = /content\/([a-z]+)\/(\d+)\/history/.exec(url),
        it = all[m?.[1] ?? '']?.find((x) => (x as { id: number }).id === Number(m![2])) as Record<string, string> | undefined
      if (m) return { card: card(), key: it!.initial ?? it!.final ?? it!.glyph ?? it!.hanzi ?? it!.text, name: '', history: answers(1), others: [] }
      return all[url.replace('/api/content/', '')] ?? []
    })
    const pages: [string, string, string][] = [
      // the page, its address, every step in order
      ['Guests', '', 'Neighbours 1 of 2 d- | Neighbours 2 of 2 zh- | Work 1 of 1 b-'],
      ['Guests', 'group=none', '1 of 3 b- | 2 of 3 d- | 3 of 3 zh-'],
      ['Guests', 'group=none&category=1', '1 of 2 d- | 2 of 2 zh-'],
      ['Guests', 'group=none&q=zac', '1 of 1 zh-'],
      ['Guests', 'group=none&dir=desc', '1 of 3 zh- | 2 of 3 d- | 3 of 3 b-'],
      ['Places', 'group=none', '1 of 2 -a | 2 of 2 -ang'],
      ['Objects', '', 'Level 1 1 of 1 冫 | Level 2 1 of 1 口'],
      ['Characters', '', 'Level 1 1 of 2 中 | Level 1 2 of 2 国 | Level 2 1 of 1 午'],
      ['Words', '', 'Level 1 1 of 1 中国 | Level 2 1 of 1 人口'],
    ]
    for (const [name, query, want] of pages) {
      window.localStorage.clear()
      window.history.replaceState(null, '', `#/library/${name.toLowerCase()}?${query}`)
      const { default: Page } = (await import(`./pages/${name}.tsx`)) as { default: React.ComponentType<{ params: URLSearchParams }> }
      const { SettingsProvider: Provider } = await import('./settings')
      render(
        <Provider initial={testSettings()}>
          <Page params={new URLSearchParams(query)} />
        </Provider>,
      )
      await act(async () => {
        await tick(30)
      })
      fireEvent.click([...document.querySelectorAll('.row-history')].find((x) => x.getAttribute('aria-disabled') !== 'true')!)
      await waitFor(() => expect(document.querySelector('.history-place'), name).not.toBeNull())
      await settle()
      const seen: string[] = []
      for (let i = 0; i < 9 && !off()[0]; i++) await press('ArrowLeft')
      for (let i = 0; i < 9; i++) {
        seen.push(`${place()} ${document.querySelector('.history-head h2')!.childNodes[0].textContent}`)
        if (off()[1]) break
        await press('ArrowRight')
      }
      expect([name, query, seen.join(' | ')]).toEqual([name, query, want])
      cleanup()
    }
  })
  it('the arrows hang from the top, whatever is under them; the keys are in the list of shortcuts', async () => {
    const css = readCss()
    expect(css).toMatch(/\.modal\.history\.moves \{[^}]*align-self: flex-start; margin-top: var\(--top\)/)
    expect(css).toMatch(/\.modal\.history\.moves \.modal-head \{ align-items: flex-start; \}/)
    const { shortcutSheet } = await import('./shortcuts')
    const caps = shortcutSheet([])
      .flatMap((g) => g.rows)
      .filter((r) => /in a history|page of answers|on their switch/.test(r.label))
      .map((r) => r.caps)
    expect(caps).toEqual([['→'], ['←'], ['←', '→'], ['Page Down'], ['Page Up']])
  })
})
