// The edit dialog in two columns, one peek panel for characters and words (kept mounted, its
// neighbours loaded ahead), Review with nothing due (the page stays, a message says when), and the sidebar
// footer as ordinary rows.
import { LEVEL_AND_NOTES } from './components/dialogFields'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Character, Word } from './api'
import { clearApiCache } from './api'
import ItemDialog from './components/ItemDialog'
import NothingToReviewHost, { nothingParts, nothingText, openReview } from './components/NothingToReview'
import { PeekPanel } from './components/Peek'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

async function show(node: React.ReactNode) {
  const view = render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
  await act(async () => {
    await tick()
  })
  return view
}
afterEach(() => {
  cleanup()
  clearApiCache()
  vi.useRealTimers()
  window.location.hash = ''
})

describe('Review with nothing due', () => {
  const at = (y: number, m: number, d: number, h: number, mi = 0) => new Date(y, m - 1, d, h, mi)
  const now = at(2026, 12, 13, 10, 0)

  it('says when the next card is due: today, tomorrow, another day, another year, or nothing', () => {
    expect(nothingText(at(2026, 12, 13, 14, 20).toISOString(), now)).toBe('Nothing to review. Next card due at 14:20.')
    expect(nothingText(at(2026, 12, 14, 6, 0).toISOString(), now)).toBe('Nothing to review. Next card due tomorrow.')
    expect(nothingText(at(2026, 12, 16, 4, 0).toISOString(), now)).toBe('Nothing to review. Next card due on 16 December.')
    expect(nothingText(at(2027, 1, 2, 4, 0).toISOString(), now)).toBe('Nothing to review. Next card due on 2 January 2027.')
    expect(nothingText(at(2026, 12, 31, 23, 59).toISOString(), at(2026, 12, 31, 23, 0))).toBe('Nothing to review. Next card due at 23:59.')
    expect(nothingText(at(2027, 1, 1, 4, 0).toISOString(), at(2026, 12, 31, 23, 0))).toBe('Nothing to review. Next card due tomorrow.')
    expect(nothingText(at(2026, 12, 13, 4, 0).toISOString(), at(2026, 12, 13, 1, 0))).toBe('Nothing to review. Next card due later today.') // never 04:00
    expect(nothingText(at(2026, 12, 13, 5, 0).toISOString(), at(2026, 12, 13, 1, 0), 5)).toBe('Nothing to review. Next card due later today.')
    expect(nothingText(null, now)).toBe('Nothing to review.')
  })

  it('stays on the page and shows the message beside the control, read out; Esc closes it', async () => {
    const next = new Date(Date.now() + 3600_000).toISOString()
    mockFetch((u) => (u === '/api/review/status' ? { available: 0, next_due: next } : {}))
    window.location.hash = '#/levels'
    await show(
      <>
        <button type="button" id="trigger">
          Review
        </button>
        <NothingToReviewHost />
      </>,
    )
    await act(async () => {
      await openReview('/review?mode=due', document.getElementById('trigger'))
    })
    expect(window.location.hash).toBe('#/levels')
    const pop = document.querySelector('.nothing-pop')!
    expect(pop.querySelector('.nothing-title')!.textContent).toBe('Nothing to review')
    expect(pop.querySelector('.nothing-detail')!.textContent).toBe(nothingParts(next).detail)
    expect(pop.className).toContain('pop-anim')
    const live = document.getElementById('nothing-live')!
    expect(live.textContent).toBe(nothingText(next))
    fireEvent.keyDown(window, { key: 'Escape' })
    await act(async () => {
      await tick()
    })
    expect(document.querySelector('.nothing-pop')).toBeNull()
  })

  it('closes after 4 s and on a click outside', async () => {
    mockFetch(() => ({ available: 0, next_due: null }))
    await show(
      <>
        <button type="button" id="trigger">
          Review
        </button>
        <p id="out">elsewhere</p>
        <NothingToReviewHost />
      </>,
    )
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await act(async () => {
      await openReview('/review?mode=due', document.getElementById('trigger'))
    })
    expect(document.querySelector('.nothing-pop')?.textContent).toBe('Nothing to review')
    expect(document.querySelector('.nothing-detail')).toBeNull()
    await act(async () => {
      vi.advanceTimersByTime(4100)
    })
    expect(document.querySelector('.nothing-pop')).toBeNull()
    await act(async () => {
      await openReview('/review?mode=due', document.getElementById('trigger'))
    })
    fireEvent.mouseDown(document.getElementById('out')!)
    await act(async () => {
      await tick()
    })
    expect(document.querySelector('.nothing-pop')).toBeNull()
  })

  it('with cards to review it opens the review', async () => {
    mockFetch(() => ({ available: 3, next_due: null }))
    await show(
      <>
        <button type="button" id="trigger">
          Review
        </button>
        <NothingToReviewHost />
      </>,
    )
    await act(async () => {
      await openReview('/review?mode=due', document.getElementById('trigger'))
    })
    expect(window.location.hash).toBe('#/review?mode=due')
    expect(document.querySelector('.nothing-pop')).toBeNull()
  })
})

describe('the edit dialog', () => {
  const base = {
    entity: 'objects' as const,
    id: 1,
    title: 'object 口',
    keyText: '口',
    named: () => '口 Mouth',
    suspended: false,
    usedBy: 10,
    usedHref: '#/library/characters?object_id=1',
    onClose: () => {},
    onSaved: () => {},
    initial: { glyph: '口', meaning: 'Mouth', level: '', notes: '' },
    fields: [{ key: 'glyph', label: 'Glyph', required: true, narrow: true }, { key: 'meaning', label: 'Meaning', required: true }, ...LEVEL_AND_NOTES],
  }

  it('with a visual: a third column beside the fields; an empty Level says Auto; even buttons', async () => {
    await show(<ItemDialog {...base} visual={() => <div className="the-visual" />} />)
    const grid = document.querySelector('.item-dialog-fields.has-visual')!
    expect([...grid.querySelectorAll('.dialog-field > .field-label')].map((s) => s.textContent)).toEqual([
      'Glyph',
      'Meaning',
      'Level optional',
      'Notes optional',
    ])
    const level = grid.querySelector('input.level-input')!
    expect([level.getAttribute('placeholder'), level.getAttribute('data-tip')]).toEqual(['Auto', 'Uses the lowest level of its characters'])
    expect(grid.querySelector('.field-help')).toBeNull()
    expect(grid.lastElementChild!.querySelector('.the-visual')).not.toBeNull()
    const buttons = [...document.querySelectorAll('.dialog-actions .btn')]
    expect(buttons.map((b) => b.textContent)).toEqual(['Delete…', 'Cancel', 'SaveCtrl+Enter'])
    expect(buttons.some((b) => b.classList.contains('small'))).toBe(false)
  })
})

describe('the peek panel', () => {
  const char = (id: number, hanzi: string, over: Partial<Character> = {}): Character => ({
    id,
    hanzi,
    keyword: `kw${id}`,
    pinyin: `pin${id}`,
    tone: 1,
    reading: null,
    level: 8,
    lesson_order: id,
    scene: null,
    notes: null,
    sketch_path: null,
    stroke_gif_path: null,
    stroke_gif_url: null,
    source_url: null,
    guest: null,
    place: null,
    spot: null,
    level_title: null,
    objects: [],
    audio: [],
    missing: [],
    problems: [],
    status: 'review',
    cards: [
      { id: 10 + id, kind: 'scene_write', state: 'new', suspended: 0, due_at: null, interval_days: null, ease: null, reps: 0, lapses: 0 },
      { id: 20 + id, kind: 'scene_read', state: 'review', suspended: 0, due_at: '2026-12-20T03:00:00Z', interval_days: 6, ease: 2.5, reps: 2, lapses: 0 },
    ],
    words: [{ id: 5, text: '入口', pinyin: 'rùkǒu', meaning: 'entrance', level: 8, card_state: 'new', card_suspended: 0, card_due_at: null, status: 'new' }],
    ...over,
  })
  const word: Word = {
    id: 5,
    text: '入口',
    pinyin: 'rùkǒu',
    meaning: 'entrance; to import',
    level: 8,
    lesson_order: 1,
    notes: null,
    created_at: '',
    chars: [
      { hanzi: '入', character_id: 1, keyword: 'enter', pinyin: 'rù', missing: false, unlocks: true, status: 'review' },
      { hanzi: '口', character_id: null, keyword: null, pinyin: null, missing: true, unlocks: false, status: null },
    ],
    locked: false,
    reason: null,
    hint: null,
    status: 'review',
    card: { id: 30, state: 'review', suspended: 0, due_at: '2026-12-16T03:00:00Z', interval_days: 3, ease: 2.36 },
  }
  const fetches = () =>
    mockFetch((u) => {
      const m = u.match(/\/api\/content\/(characters|words)\/(\d+)$/)
      if (!m) return {}
      return m[1] === 'words' ? word : char(Number(m[2]), String.fromCharCode(0x4e00 + Number(m[2])))
    })

  it('a character: Edit and Close only, the card block, Memory, Status rows in card order, Words rows that open the word', async () => {
    fetches()
    const onOpen = vi.fn()
    await show(<PeekPanel item={{ kind: 'character', id: 1 }} onOpen={onOpen} onClose={() => {}} />)
    const panel = document.querySelector('aside.peek')!
    // the bar: Edit first, Close last; the level as a label under the divider, above the card
    expect(panel.querySelector('.peek-bar')!.textContent).toBe('EditE') // the E key cap inside Edit; Esc only in Close's tooltip; Edit on the left, Close on the right
    expect(panel.querySelector('.peek-body > .level-line > :first-child')!.textContent).toBe('Level 8') // under the divider, above the card
    expect([...panel.querySelector('.peek-bar')!.children].map((c) => c.className.split(' ').pop())).toEqual(['peek-edit', 'spacer', 'peek-close'])
    expect(panel.querySelector('.peek-text')!.textContent).toBe('kw1pin1Add file…Replay') // without audio: its own file can be added
    expect([...panel.querySelectorAll('.peek-section > h3')].map((h) => h.textContent)).toEqual(['Memory', 'Status', 'Words'])
    expect(panel.querySelector('.memory-grid')).not.toBeNull()
    const rows = [...panel.querySelectorAll('.card-rows li')].map((li) => [...li.querySelectorAll('b, .card-row-due, .st-chip')].map((c) => c.textContent))
    expect(rows).toEqual([
      ['Scene (read)', 'In review', expect.stringMatching(/^Due .+, interval 6 days$/)],
      ['Scene (write)', 'New', 'Not reviewed yet'],
    ])
    const w = panel.querySelector<HTMLButtonElement>('.peek-rows .peek-row')!
    expect(w.textContent).toBe('入口entrancerùkǒuNew')
    fireEvent.click(w)
    expect(onOpen).toHaveBeenCalledWith({ kind: 'word', id: 5 })
  })

  it('a word: the same structure; character rows open the character, a missing one says "Not added yet"; Word review in Status', async () => {
    fetches()
    const onOpen = vi.fn()
    await show(<PeekPanel item={{ kind: 'word', id: 5 }} onOpen={onOpen} onClose={() => {}} />)
    const panel = document.querySelector('aside.peek')!
    expect(panel.querySelector('.peek-bar')!.textContent).toBe('EditE') // the E key cap inside Edit; Esc only in Close's tooltip; Edit on the left, Close on the right
    expect(panel.querySelector('.peek-body > .level-line > :first-child')!.textContent).toBe('Level 8') // under the divider, above the card
    expect(panel.querySelector('.peek-word-big')!.textContent).toBe('入口')
    expect(panel.querySelector('.peek-text')!.textContent).toBe('entrance; to importrùkǒu')
    expect([...panel.querySelectorAll('.peek-section > h3')].map((h) => h.textContent)).toEqual(['Characters', 'Status'])
    const [one, two] = panel.querySelectorAll('.peek-rows li')
    expect(one.textContent).toBe('入enterrùIn review')
    expect(two.textContent).toBe('口Not added yet')
    expect(two.querySelector('button')).toBeNull()
    fireEvent.click(one.querySelector('button')!)
    expect(onOpen).toHaveBeenCalledWith({ kind: 'character', id: 1 })
    expect(panel.querySelector('.card-rows b')!.textContent).toBe('Word review')
  })

  it('stays mounted when the item changes, shows loaded items at once, loads the rows around it ahead', async () => {
    const calls = fetches()
    const rows = (
      <div>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="glist-row" data-key={`r:${i}`} />
        ))}
      </div>
    )
    const view = await show(
      <>
        {rows}
        <PeekPanel item={{ kind: 'character', id: 2 }} onOpen={() => {}} onClose={() => {}} listKind="character" />
      </>,
    )
    const urls = calls.map((c) => c.url)
    expect(urls).toEqual(expect.arrayContaining(['/api/content/characters/1', '/api/content/characters/2', '/api/content/characters/3']))
    expect(urls).not.toContain('/api/content/characters/4')
    const aside = document.querySelector('aside.peek')
    view.rerender(
      <SettingsProvider initial={testSettings()}>
        {rows}
        <PeekPanel item={{ kind: 'character', id: 3 }} onOpen={() => {}} onClose={() => {}} listKind="character" />
      </SettingsProvider>,
    )
    expect(document.querySelector('aside.peek')).toBe(aside) // the same panel
    expect(document.querySelector('.peek-skeleton')).toBeNull() // no loading state: it was loaded ahead
    // the old texts fade out first, then the new ones in: only one content at any time
    const contents = () => [...document.querySelectorAll('.peek-content')]
    expect(contents()).toHaveLength(1)
    expect(document.querySelector('.peek-body')!.className).toContain('is-out')
    expect(contents()[0].querySelector('.peek-main')!.textContent).toBe('kw2')
    await waitFor(() => expect(contents()[0].querySelector('.peek-main')!.textContent).toBe('kw3'))
    expect(contents()).toHaveLength(1)
    expect(document.querySelector('.peek-body')!.className).toContain('is-in')
    expect(document.querySelectorAll('.peek-section > h3:not(.is-kept)')).toHaveLength(0) // the headings both have stay
    await waitFor(() => expect(document.querySelector('.peek-body')!.className).toBe('peek-body'))
  })

  it('the old texts go only when their fade has ended, not after a time of its own (a busy computer starts the fade later)', async () => {
    fetches()
    let faded = () => {}
    const fade = {
      transitionProperty: 'opacity',
      finished: new Promise<void>((done) => {
        faded = done
      }),
    }
    const proto = Element.prototype as unknown as { getAnimations?: () => unknown[] }
    proto.getAnimations = () => [fade]
    try {
      const panel = (id: number) => <PeekPanel item={{ kind: 'character', id }} onOpen={() => {}} onClose={() => {}} />
      const view = await show(panel(2)),
        main = () => document.querySelector('.peek-main')!.textContent
      view.rerender(<SettingsProvider initial={testSettings()}>{panel(3)}</SettingsProvider>)
      await waitFor(() => expect(document.querySelector('.peek-body')!.className).toContain('is-out'))
      await act(async () => {
        await new Promise((r) => setTimeout(r, 250))
      }) // three times the 80 ms
      expect(main()).toBe('kw2')
      faded()
      await waitFor(() => expect(main()).toBe('kw3'))
    } finally {
      delete proto.getAnimations
    }
  })

  it('a slow answer: the item before it stays whole, its level, buttons and Edit too; of several quick clicks only the last one shows', async () => {
    const waiting: Record<string, () => void> = {}
    mockFetch((u) => {
      const id = Number(u.match(/characters\/(\d+)$/)?.[1])
      const c = char(id, String.fromCharCode(0x4e00 + id), { level: id, hsk: 1 })
      return id > 60
        ? new Promise((r) => {
            waiting[id] = () => r(c)
          })
        : c
    })
    const panel = (id: number) => <PeekPanel item={{ kind: 'character', id }} onOpen={() => {}} onClose={() => {}} />
    const view = await show(panel(60))
    const to = (id: number) => view.rerender(<SettingsProvider initial={testSettings()}>{panel(id)}</SettingsProvider>)
    const now = () => ({
      level: document.querySelector('.level-line')?.textContent,
      main: document.querySelector('.peek-main')?.textContent,
      edit: document.querySelector('.peek-edit')?.getAttribute('href'),
      label: document.querySelector('aside.peek')?.getAttribute('aria-label'),
    })
    const before = now()
    expect(before.level).toContain('Level 60')
    const seen = new Set<string>()
    const watch = new MutationObserver(() => seen.add(now().main ?? 'none'))
    watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
    to(61)
    to(62)
    to(63)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200))
    })
    expect(now()).toEqual(before)
    expect(document.querySelector('.peek-body')!.className).toBe('peek-body') // not even fading
    expect(document.querySelector('.peek-skeleton')).toBeNull()
    await act(async () => {
      waiting[61]()
      waiting[62]()
      await new Promise((r) => setTimeout(r, 200))
    })
    expect(now()).toEqual(before)
    await act(async () => {
      waiting[63]()
    })
    await waitFor(() => expect(now().main).toBe('kw63'))
    expect(now().level).toContain('Level 63')
    expect(now().edit).toContain('/63')
    watch.disconnect()
    expect([...seen].filter((m) => m !== 'kw60' && m !== 'kw63')).toEqual([])
  })
})
