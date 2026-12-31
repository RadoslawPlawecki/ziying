// Month names on both charts, the message with nothing to review, a day's cards in the panel, what is
// missing of recordings and stroke animations, and the level headers.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { daySummary, withGone, type DayCard } from './components/DayPanel'
import GroupedList from './components/GroupedList'
import MissingMedia from './components/MissingMedia'
import { fitMonths, monthMarks } from './components/monthAxis'
import NothingToReviewHost, { NOTHING_MS, openReview } from './components/NothingToReview'
import MasteredNote from './components/MasteredNote'
import { NEW_THIS_WEEK, PeekPanel, reviewedDay, type PeekItem } from './components/Peek'
import { Presence } from './components/Presence'
import ToastHost from './components/Toast'
import { Heatmap, newWeekFit } from './pages/Dashboard'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

beforeEach(() => {
  clearApiCache()
  window.location.hash = '#/'
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const wrap = (node: React.ReactNode) =>
  render(
    <SettingsProvider initial={testSettings()}>
      {node}
      <ToastHost />
    </SettingsProvider>,
  )

describe('month names on a chart', () => {
  const at = (cols: Record<number, string>, n: number) => Array.from({ length: n }, (_, i) => cols[i] ?? null)
  const fit = (names: (string | null)[], px: number, end?: number) =>
    fitMonths(
      monthMarks(names),
      names.length,
      (i) => i * px,
      (t) => t.length * 7,
      end,
    ).filter(Boolean)
  const names = at({ 0: 'December', 4: 'January', 8: 'February' }, 12)
  it('full with 8 px between every two of them, else all in three letters, never mixed', () => {
    expect(fit(names, 16)).toEqual(['December', 'January', 'February']) // 56 + 8 = 4 columns of 16
    expect(fit(names, 15.9)).toEqual(['Dec', 'Jan', 'Feb'])
    expect(fit(names, 16, 180)).toEqual(['Dec', 'Jan', 'Feb']) // the last one would stick out
    expect(fit(at({ 0: 'September', 12: 'October' }, 13), 16)).toEqual(['September', 'October'])
  })
  it('two that still collide: the one with fewer weeks goes', () => {
    expect(fit(at({ 0: 'December', 1: 'January', 6: 'February' }, 12), 10)).toEqual(['Jan', 'Feb'])
    expect(fit(at({ 0: 'October', 4: 'November', 11: 'December' }, 12), 5)).toEqual(['Nov', 'Dec'])
    expect(
      fitMonths(
        [],
        3,
        (i) => i,
        () => 0,
      ),
    ).toEqual([null, null, null])
  })
})

describe('nothing to review', () => {
  const pop = () => document.querySelector('.nothing-pop:not(.is-leaving)')
  const open = async (id = 'trigger') => {
    await act(async () => {
      await openReview('/review?mode=due', document.getElementById(id))
    })
  }
  const start = async () => {
    mockFetch(() => ({ available: 0, next_due: null }))
    wrap(
      <>
        <button type="button" id="trigger">
          Review
        </button>
        <p id="out">elsewhere</p>
        <NothingToReviewHost />
      </>,
    )
    await act(async () => {
      await tick()
    }) // the test's own address change is over
    await open()
    expect(pop()).not.toBeNull()
  }
  it('closes on the first scroll, a click, a key and a page change', async () => {
    await start()
    const ways: [string, () => void][] = [
      ['scroll', () => fireEvent.scroll(document.getElementById('out')!)],
      ['click', () => fireEvent.mouseDown(document.getElementById('out')!)],
      ['key', () => fireEvent.keyDown(document.body, { key: 'x' })],
      ['page', () => window.dispatchEvent(new HashChangeEvent('hashchange'))],
    ]
    for (const [name, close] of ways) {
      await open()
      expect(pop(), name).not.toBeNull()
      act(close)
      expect(pop(), name).toBeNull()
    }
  })
  it('4 s, standing still under the pointer; pressed again they start afresh, with one message only', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await start()
    const pass = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms)
      })
    await pass(NOTHING_MS - 600)
    fireEvent.mouseEnter(pop()!)
    await pass(3 * NOTHING_MS)
    expect(pop()).not.toBeNull()
    fireEvent.mouseLeave(pop()!)
    await pass(200)
    fireEvent.mouseDown(document.getElementById('trigger')!)
    await open()
    expect(document.querySelectorAll('.nothing-pop')).toHaveLength(1)
    await pass(NOTHING_MS - 600)
    expect(pop()).not.toBeNull()
    expect(screen.getByRole('status', { name: '' }).textContent).toBe('Nothing to review.')
    await pass(900)
    expect(pop()).toBeNull()
  })
})

describe('Activity', () => {
  it("the line under a day's title, one or many", () => {
    expect(daySummary({ reviews: 88, recall: 0.97, cards: [] })).toBe('88 reviews with 97% recalled')
    expect(daySummary({ reviews: 1, recall: 1, cards: [] })).toBe('1 review with 100% recalled')
    expect(daySummary({ reviews: 0, recall: null, cards: [] })).toBe('0 reviews')
  })

  const days = Array.from({ length: 21 }, (_, i) => ({ date: `2026-12-${String(i + 7).padStart(2, '0')}`, count: i % 2, points: i % 2 })) // Monday 7 to Sunday 27
  it("a day with reviews opens, one without does not; one tab stop, the arrow keys move, Enter is the button's own", () => {
    const onDay = vi.fn()
    wrap(<Heatmap days={days} onDay={onDay} />)
    const cell = (d: string) => document.querySelector<HTMLButtonElement>(`[data-day="${d}"]`)!
    expect([...document.querySelectorAll<HTMLElement>('button.heat')].filter((b) => b.tabIndex === 0)).toEqual([cell('2026-12-27')])
    fireEvent.click(cell('2026-12-15')) // no reviews
    expect(cell('2026-12-15').getAttribute('aria-disabled')).toBe('true')
    expect(onDay).not.toHaveBeenCalled()
    fireEvent.click(cell('2026-12-16'))
    expect(onDay).toHaveBeenCalledWith('2026-12-16')
    act(() => cell('2026-12-16').focus())
    for (const [key, to] of [
      ['ArrowDown', '17'],
      ['ArrowLeft', '10'],
      ['ArrowUp', '09'],
      ['ArrowLeft', '09'],
      ['End', '27'],
      ['ArrowRight', '27'],
      ['Home', '07'],
    ]) {
      fireEvent.keyDown(document.activeElement!, { key })
      expect((document.activeElement as HTMLElement).dataset.day, key).toBe(`2026-12-${to}`)
    }
  })
})

describe("a day's cards in the panel", () => {
  const card = (id: number, kind: string, key: string, over: object = {}) =>
    ({ id, kind, item_id: id * 10, item_key: key, item_name: `name ${id}`, first: 3, last: 3, answers: 1, incorrect: 0, ...over }) as DayCard
  const GUEST = { id: 20, initial: 'f-', name: 'Flora', category: 'Work', category_id: 2, level: null, notes: null, used_by: 0, card_suspended: 0 }
  const start = (first: PeekItem = reviewedDay('2026-12-15')) => {
    let deleted = false
    const all = [
      card(1, 'scene_read', '一', { group: 1, first: 1, last: 3, answers: 3, incorrect: 2 }),
      card(2, 'guest', 'f-', { group: 3 }),
      card(3, 'place', '-ei', { group: 3, last: 2, answers: 2 }),
    ]
    const calls = mockFetch((url, method) => {
      if (url.startsWith('/api/activity/day')) {
        const cards = all.filter((c) => !deleted || c.id !== 2)
        return { date: '2026-12-15', reviews: deleted ? 4 : 5, recall: deleted ? 0.5 : 0.6, cards }
      }
      if (url === '/api/content/guests/20' && method === 'DELETE') {
        deleted = true
        return {}
      }
      if (url === '/api/content/guests') return deleted ? [] : [GUEST]
      if (url === '/api/content/characters/10')
        return {
          id: 10,
          hanzi: '一',
          keyword: 'one',
          pinyin: 'yī',
          tone: 1,
          level: 1,
          audio: [{ url: '/a.mp3' }],
          cards: [],
          words: [],
          objects: [],
          guest: null,
          place: null,
          spot: null,
        }
      return { items: [], total: 0 }
    })
    const onChange = vi.fn()
    function Page() {
      const [it, setIt] = useState<PeekItem | null>(first)
      return <Presence>{it && <PeekPanel item={it} onOpen={setIt} onClose={() => setIt(null)} onChange={onChange} />}</Presence>
    }
    wrap(<Page />)
    return { calls, onChange }
  }
  const rows = () => [...document.querySelectorAll<HTMLElement>('.glist-row')]
  const ready = () => waitFor(() => expect(rows()).toHaveLength(3))

  it("its title, the day's numbers under it, the cards under their ratings, empty ones left out", async () => {
    start()
    await ready()
    expect(document.querySelector('.peek-title')!.textContent).toBe('Reviewed on Tuesday, 15 December 2026')
    expect(document.querySelector('.peek-summary')!.textContent).toBe('5 reviews with 60% recalled')
    const heads = [...document.querySelectorAll('.glist-head')]
    expect(heads.map((h) => [h.querySelector('.glist-label')!.textContent, h.querySelector('.glist-count')!.textContent])).toEqual([
      ['Incorrect', '1'],
      ['Good', '2'],
    ])
    expect(heads.map((h) => h.querySelector('.rate-dot')!.className)).toEqual(['rate-dot rate-1', 'rate-dot rate-3'])
    expect(heads.some((h) => h.querySelector('button'))).toBe(false) // they do not fold
    expect(rows().map((r) => r.querySelector('.peek-row-text .muted')!.textContent)).toEqual([
      'Scene (read), then Good, 3 answers',
      'Guest review',
      'Place review, then Too hard',
    ])
  })
  it('a character opens in the panel; the back arrow returns to the day, on the same row', async () => {
    start()
    await ready()
    fireEvent.click(rows()[0])
    fireEvent.click(await screen.findByRole('button', { name: 'Back to Reviewed on Tuesday, 15 December 2026' }))
    await waitFor(() => expect(document.querySelector('.peek-title')).not.toBeNull())
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset.key).toBe('r:1'))
    expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull()
  })
  it('a guest opens its dialog over the panel; Esc closes only the dialog, the focus back on the row', async () => {
    start()
    await ready()
    const row = rows()[1]
    row.focus()
    fireEvent.click(row)
    const dialog = await screen.findByRole('dialog', { name: 'Edit guest f-' })
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true)) // it listens to keys from the same moment on
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 4000 })
    expect(document.querySelector('aside.peek:not(.is-leaving)')).not.toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(rows()[1])) // given back in an effect, just after the dialog has gone
  })
  it('a place opens its page', async () => {
    start()
    await ready()
    fireEvent.click(rows()[2])
    expect(window.location.hash).toBe('#/places/30')
  })
  it("deleted from there, an item stays as a plain row and the numbers are the server's without it", async () => {
    const { onChange } = start()
    await ready()
    fireEvent.click(rows()[1])
    fireEvent.click(await screen.findByRole('button', { name: 'Delete…' }))
    const box = await screen.findByRole('dialog', { name: /Delete/ })
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'f-' } })
    await act(async () => {
      fireEvent.click(
        within(box)
          .getAllByRole('button', { name: /^Delete/ })
          .at(-1)!,
      )
      await tick(30)
    })
    await waitFor(() => expect(document.querySelector('.peek-summary')!.textContent).toBe('4 reviews with 50% recalled'))
    expect(rows()).toHaveLength(3)
    expect([rows()[1].tabIndex, rows()[1].querySelector('.peek-row-text .muted')!.textContent]).toEqual([-1, 'Guest review, deleted'])
    expect([...document.querySelectorAll('.glist-count')].map((c) => c.textContent)).toEqual(['1', '1']) // it does not count
    expect(onChange).toHaveBeenCalled() // the page behind loads again: the square of Activity
  })
  it('the deleted ones stand where they stood', () => {
    const [a, b, c] = [card(1, 'guest', 'a'), card(2, 'guest', 'b'), card(3, 'guest', 'c')]
    expect(withGone([a, c], [{ at: 1, card: b }]).map((r) => [r.card.id, r.gone])).toEqual([
      [1, false],
      [2, true],
      [3, false],
    ])
    expect(
      withGone(
        [],
        [
          { at: 2, card: c },
          { at: 0, card: a },
        ],
      ).map((r) => r.card.id),
    ).toEqual([1, 3])
  })
})

describe('the panel of New this week', () => {
  it("all of them in the tile's order, pinyin and level under the keyword, the state; a row opens the character and Back returns", async () => {
    const items = [
      ['休', 'rest', 'xiū', 13, 'learning'],
      ['一', 'one', 'yī', 1, 'review'],
    ].map(([hanzi, keyword, pinyin, level, status], i) => ({ id: i + 1, hanzi, keyword, pinyin, level, status }))
    mockFetch((url) =>
      url.startsWith('/api/activity/new-this-week')
        ? { total: 2, items }
        : {
            id: 1,
            hanzi: '休',
            keyword: 'rest',
            pinyin: 'xiū',
            tone: 1,
            level: 13,
            audio: [],
            cards: [],
            words: [],
            objects: [],
            guest: null,
            place: null,
            spot: null,
          },
    )
    function Page() {
      const [it, setIt] = useState<PeekItem | null>(NEW_THIS_WEEK)
      return <Presence>{it && <PeekPanel item={it} onOpen={setIt} onClose={() => setIt(null)} />}</Presence>
    }
    wrap(<Page />)
    const rows = () => [...document.querySelectorAll('.glist-row')]
    await waitFor(() => expect(rows()).toHaveLength(2))
    expect([document.querySelector('.peek-title')!.textContent, document.querySelector('.peek-summary')!.textContent]).toEqual([
      'New this week',
      '2 characters',
    ])
    expect(rows().map((r) => [...r.querySelectorAll('.peek-row-hanzi, .peek-row-text > span, .st-chip')].map((c) => c.textContent))).toEqual([
      ['休', 'rest', 'xiū, level 13', 'Learning'],
      ['一', 'one', 'yī, level 1', 'In review'],
    ])
    fireEvent.click(rows()[0])
    fireEvent.click(await screen.findByRole('button', { name: 'Back to New this week' }))
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset.key).toBe('r:1'))
  })
  it('the tile: as many columns as fit, two rows at least, no higher than its neighbour, four rows alone', () => {
    // 380 px: 8 columns of 40 and 8 between; a row is 48, "+N more" 32
    expect(newWeekFit(28, 380, 170, true)).toMatchObject({ cols: 8, shown: 24, minHeight: 88 + 32 }) // 3 rows and the line: 168
    expect(newWeekFit(28, 380, 184, true).shown).toBe(28) // 4 rows without the line: 184
    expect(newWeekFit(28, 380, 60, true).shown).toBe(16) // a low neighbour: two rows win
    expect(newWeekFit(5, 380, 400, true)).toMatchObject({ shown: 5, minHeight: 40 })
    expect(newWeekFit(28, 200, 900, false)).toMatchObject({ cols: 4, shown: 16 })
  })
})

describe('when a card counts as mastered', () => {
  it.each([
    [21, 'Mastered: interval of 21 days or more. Change'],
    [1, 'Mastered: interval of 1 day or more. Change'],
  ])('%i', (days, text) => {
    const base = testSettings()
    render(
      <SettingsProvider initial={{ ...base, settings: { ...base.settings, mastered_interval_days: days } }}>
        <MasteredNote />
      </SettingsProvider>,
    )
    expect(document.querySelector('.mastered-note')!.textContent).toBe(text)
    expect(screen.getByRole('link', { name: 'Change when a card counts as mastered' }).getAttribute('href')).toBe('#/settings?field=mastered_interval_days')
  })
})

describe('audio and stroke animations', () => {
  const base = { audio_installed: true, strokes_installed: true, filling: 0, gifs: [], items: [] }
  const section = () => screen.getByRole('region', { name: 'Audio and stroke animations' })
  const show = async (m: object) => {
    const calls = mockFetch((_u, method) => (method === 'POST' ? {} : { ...base, ...m }))
    wrap(<MissingMedia />)
    await act(async () => {
      await tick()
    })
    return calls
  }
  it('complete: one line and nothing else', async () => {
    await show({})
    expect([...section().querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Everything is complete'])
  })
  it("what cannot be completed: hanzi, pinyin with its mark, what is missing, a file of one's own", async () => {
    const calls = await show({ items: [{ id: 7, hanzi: '休', pinyin: 'xiū', recording: true, strokes: false }] })
    expect([...section().querySelectorAll('li')].map((l) => [...l.children].map((c) => c.textContent))).toEqual([
      ['休', 'xiū', 'has no recording', 'Add file…'],
    ])
    expect(section().textContent).not.toMatch(/xiu1|Everything/)
    await act(async () => {
      fireEvent.change(section().querySelector('input')!, { target: { files: [new File(['x'], 'xiu.mp3', { type: 'audio/mpeg' })] } })
      await tick()
    })
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/media'])
    expect(document.querySelector('.toast-text')!.textContent).toBe('Recording added to 休 xiū')
  })
  it('while it is adding, and before anything was downloaded', async () => {
    await show({ filling: 3 })
    expect(section().textContent).toContain('Adding 3 recordings…')
    expect(section().textContent).not.toContain('complete')
    cleanup()
    clearApiCache()
    await show({ audio_installed: false, strokes_installed: false })
    expect(section().textContent).toContain('Recordings and Stroke data are not downloaded yet. Download resources')
  })
})

describe('level headers', () => {
  it("the name and the count reserve the list's widest, only in a list with bars", () => {
    const list = (bars: boolean) => (
      <GroupedList
        label="Levels"
        grouped
        fold={{ closed: new Set(), isOpen: () => false, toggle: () => {}, setAll: () => {} } as never}
        columns={[{ key: 'a', width: '1fr' }]}
        rowKey={(r: number) => r}
        renderRow={() => null}
        groups={[
          [1, 7],
          [10, 112],
        ].map(([n, count]) => ({ key: String(n), label: `Level ${n}`, count, rows: [], progress: bars ? <i /> : undefined }))}
      />
    )
    wrap(list(true))
    expect([...document.querySelectorAll<HTMLElement>('.glist-label, .glist-count')].map((e) => e.dataset.widest)).toEqual([
      'Level 10',
      '112',
      'Level 10',
      '112',
    ])
    cleanup()
    wrap(list(false))
    expect(document.querySelector('.has-bars, [data-widest]')).toBeNull()
  })
})
