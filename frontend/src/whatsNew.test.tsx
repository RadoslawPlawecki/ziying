/* The changelog: the bundled file parses, every version is drawn; the table of What's new, from 0.8.x alone to 2.0.0: bands,
   series and versions, which of them are open at first, and what opening and closing do; the dot by the version. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHANGELOG, changeCount, changelogTable, compareVersions, parseChangelog, parseSentences, SENTENCES, UNRELEASED } from './changelog'
import { actionMatches, paletteActions, type PaletteContext } from './components/CommandSearch'
import Sidebar, { resetAboutCache } from './components/Sidebar'
import { activeItem, documentTitle, moreDepth, WHATS_NEW } from './nav'
import MorePage from './pages/More'
import WhatsNewPage, { ChangeTable } from './pages/WhatsNew'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings } from './testUtils'
import { isNew, noteStart, SEEN_KEY, seenVersion } from './whatsNew'

/** A version with `n` changes ("0.8.7 change 1", …), and a sentence when they are more than three (x.y.0 has none). */
const entry = (version: string, date: string, n: number) => {
  const items = Array.from({ length: n }, (_, i) => `- ${version} change ${i + 1}.`)
  const half = Math.ceil(n / 2)
  return `## [${version}] - ${date}\n\n${n > 3 && !version.endsWith('.0') ? `Sentence of ${version}.\n\n` : ''}### Added\n${items.slice(0, half).join('\n')}\n${n > 1 ? `\n### Fixed\n${items.slice(half).join('\n')}\n` : ''}`
}
const ENTRIES: Record<string, string> = {
  '2.0.0': entry('2.0.0', '2028-01-10', 2),
  '1.1.2': entry('1.1.2', '2027-05-18', 5),
  '1.1.1': entry('1.1.1', '2027-05-11', 1),
  '1.1.0': entry('1.1.0', '2027-05-03', 6),
  '1.0.1': entry('1.0.1', '2027-04-09', 2),
  '1.0.0': entry('1.0.0', '2027-04-01', 4),
  '0.10.0': entry('0.10.0', '2027-03-01', 2),
  '0.9.0': entry('0.9.0', '2027-02-20', 5),
  '0.8.7': entry('0.8.7', '2026-12-28', 8),
  '0.8.6': entry('0.8.6', '2026-12-27', 4),
  '0.8.3': entry('0.8.3', '2026-12-24', 1),
  '0.8.1': entry('0.8.1', '2026-12-23', 3),
}
const INTRO = `# Changelog

Intro.

- **2.0**: Sentence of version 2.
- **1.1**: Sentence of 1.1.
- **1.0**: Sentence of version 1.
- **0.9**: Sentence of 0.9.
- **0.8**: Sentence of 0.8.
- **Before 1.0**: Sentence before 1.0.

## [Unreleased]

### Added
- Not out yet.

`
/** The changelog from its newest version down to 0.8.1. */
const upTo = (newest: string) =>
  INTRO +
  Object.entries(ENTRIES)
    .filter(([v]) => compareVersions(v, newest) <= 0)
    .map(([, t]) => t)
    .join('\n')
const about = (version: string) =>
  mockFetch((u) => (u === '/api/about' ? { version, repository_url: 'https://example.org/x' } : u === '/api/settings' ? testSettings() : undefined))
const openPage = async (newest: string, { installed = newest, unreleased = false } = {}) => {
  about(installed)
  const md = upTo(newest)
  const r = render(<WhatsNewPage versions={parseChangelog(md)} sentences={parseSentences(md)} unreleased={unreleased} />)
  await screen.findByRole('link', { name: /^Changelog on GitHub/ })
  return r
}
const text = (e: Element | null | undefined) => e?.textContent ?? ''
const cells = (item: Element, e: Element = item.querySelector('.wn-head') ?? item) => [
  text(e.querySelector('.wn-num')),
  text(e.querySelector('.wn-mark')),
  text(e.querySelector('.wn-date')),
]
const all = (sel: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(sel)]
const bands = () => all('.wn-band').map((b) => [...cells(b), text(b.querySelector('.wn-say'))])
/** The rows marked "Installed", by their number: a series, a version or a band. */
const installedOn = () => [...all('.wn-band'), ...all('.wn-series'), ...all('.wn-version')].filter((e) => cells(e)[1] === 'Installed').map((e) => cells(e)[0])
/** The row of a version: x.y.0 has the one of its series, x.0.0 the band, any other its own. */
const rowOf = (v: string) => {
  const [major, minor, patch] = v.split('.')
  return patch !== '0' ? v : minor === '0' && major !== '0' ? `Version ${major}` : `${major}.${minor}`
}
/** Every row that opens, by its number: open or not. */
const opened = () => Object.fromEntries(all('.wn-row').map((b) => [text(b.querySelector('.wn-num')), b.getAttribute('aria-expanded') === 'true']))
const button = (n: string) => all('.wn-row').find((b) => text(b.querySelector('.wn-num')) === n)!
const box = (n: string) => document.getElementById(button(n).getAttribute('aria-controls')!)!
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 400))
  }) // the fold's motion

beforeEach(() => {
  resetAboutCache()
  localStorage.clear()
  vi.stubGlobal('scrollTo', () => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CHANGELOG.md', () => {
  it('parses: Unreleased, then dated versions, newest first, none without changes', () => {
    expect(CHANGELOG[0].version).toBe(UNRELEASED)
    const released = CHANGELOG.slice(1)
    expect(released.at(-1)!.version).toBe('0.1.0')
    for (const [i, v] of released.entries()) {
      expect(v.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(changeCount(v)).toBeGreaterThan(0)
      expect(!!v.summary).toBe(changeCount(v) > 3 && !v.version.endsWith('.0'))
      if (i) expect(compareVersions(released[i - 1].version, v.version)).toBeGreaterThan(0)
    }
  })
  it('the introduction gives the sentences of the series, and nothing below it does', () => {
    expect(SENTENCES['0.8']).toBe('Formatted scenes, drawing with or without help, and Undo for a wrong rating.')
    expect(
      parseSentences('# C\n\nText.\n\n- **1.1**: One: two.\n- **Before 1.0**: Three.\n- no entry\n\n## [Unreleased]\n\n### Added\n- **0.1**: Not here.\n'),
    ).toEqual({ 1.1: 'One: two.', 'Before 1.0': 'Three.' })
  })
  it('compares versions by number', () => {
    expect(['0.9.0', '0.10.0', '0.8.7'].sort(compareVersions)).toEqual(['0.8.7', '0.9.0', '0.10.0'])
    expect(compareVersions('1.0', '1.0.0')).toBe(0)
  })
  it('after an update only the versions newer than the one seen are open and marked, never the older ones', async () => {
    const installed = CHANGELOG[1].version,
      before = CHANGELOG[2].version
    localStorage.setItem(SEEN_KEY, before)
    about(installed)
    render(<WhatsNewPage />)
    await screen.findByRole('link', { name: /^Changelog on GitHub/ })
    const open = Object.entries(opened())
      .filter(([, on]) => on)
      .map(([n]) => n)
    const series = installed.split('.').slice(0, 2).join('.')
    expect(new Set(open)).toEqual(new Set(rowOf(installed).startsWith('Version') ? [] : [series, rowOf(installed)]))
    expect(installedOn()).toEqual([rowOf(installed)])
    expect(all('.wn-series').map((s) => cells(s)[0])).toEqual([...new Set(CHANGELOG.slice(1).map((v) => v.version.split('.').slice(0, 2).join('.')))])
    // no older version, whatever was added to the file about it, is ever new
    for (const v of CHANGELOG.slice(2)) expect(isNew(v.version, before, installed), v.version).toBe(false)
  })
  it('is drawn whole: every version, sentence, group and change', async () => {
    about(CHANGELOG[1].version)
    const { container } = render(<WhatsNewPage unreleased />)
    await screen.findByRole('link', { name: /^Changelog on GitHub/ })
    const lists = (root: ParentNode) => all('.wn-group', root).map((g) => ({ title: text(g.querySelector('.wn-type')), items: all('li', g).map(text) }))
    for (const v of CHANGELOG.filter((x) => x.groups.length)) {
      const e = container.querySelector(`[data-version="${v.version}"]`)
      if (!e) {
        expect(v.version).toMatch(/\.0$/)
        expect(all('li', container).map(text)).toEqual(expect.arrayContaining(v.groups.flatMap((g) => g.items)))
        continue
      }
      expect([lists(e), text(e.querySelector('.wn-say'))], v.version).toEqual([v.groups, v.summary])
    }
  })
})

describe('What’s new: the levels', () => {
  it('0.8.x only: no bands; the series with the dates from its first version to its last and its sentence; full dates', async () => {
    await openPage('0.8.7')
    expect(bands()).toEqual([])
    expect(all('.wn-series').map((s) => [...cells(s), text(s.querySelector('.wn-say'))])).toEqual([['0.8', '', '23–28 December 2026', 'Sentence of 0.8.']])
    expect(all('.wn-version').map((e) => cells(e))).toEqual([
      ['0.8.7', 'Installed', '28 December 2026'],
      ['0.8.6', '', '27 December 2026'],
      ['0.8.3', '', '24 December 2026'],
      ['0.8.1', '', '23 December 2026'],
    ])
  })
  it('0.9.0: a second series, its changes right under its row, never a row of their own', async () => {
    await openPage('0.9.0')
    expect(bands()).toEqual([])
    expect(all('.wn-series').map((e) => cells(e))).toEqual([
      ['0.9', 'Installed', '20 February 2027'],
      ['0.8', '', '23–28 December 2026'],
    ])
    expect(document.querySelector('[data-version="0.9.0"]')).toBeNull()
    expect(all('li', box('0.9'))).toHaveLength(5)
    expect(box('0.9').firstElementChild!.className).toBe('wn-changes')
  })
  it.each([
    ['0.9.0', '0.9', 'x.y.0: the row of its series'],
    ['1.1.0', '1.1', 'x.y.0 with patch versions after it: the row of its series, none of theirs'],
    ['0.8.7', '0.8.7', 'a patch version with a row that opens: its own, not that of its series'],
    ['1.1.1', '1.1.1', 'a patch version with few changes: its own, not that of its series'],
    ['1.0.0', 'Version 1', 'x.0.0: the band'],
  ])('%s is installed: the mark is on %s and nowhere else (%s)', async (installed, row) => {
    await openPage(installed)
    expect(rowOf(installed)).toBe(row)
    expect(installedOn()).toEqual([row])
    cleanup()
    await openPage('2.0.0', { installed }) // also when newer versions are in the file
    expect(installedOn()).toEqual([row])
  })
  it('1.0.0 alone: its changes stand under the band Version 1, always visible; everything before it under Before 1.0', async () => {
    await openPage('1.0.0')
    expect(bands()).toEqual([
      ['Version 1', 'Installed', '1 April 2027', 'Sentence of version 1.'],
      ['Before 1.0', '', 'from 23 December 2026', 'Sentence before 1.0.'],
    ])
    const major = all('.wn-major')[0]
    expect([all('.wn-release li', major).length, all('.wn-series', major).length, all('.wn-band button').length]).toEqual([4, 0, 0])
    expect(major.querySelector('.wn-release')!.closest('[hidden]')).toBeNull()
    expect(all('.wn-series').map((s) => cells(s)[0])).toEqual(['0.10', '0.9', '0.8'])
    expect(Object.values(opened())).not.toContain(true)
  })
  it('1.0.1: the series 1.0 holds only the fixes, without a sentence; 1.0.0 stays under the band', async () => {
    await openPage('1.0.1')
    const major = all('.wn-major')[0]
    expect(all('.wn-release li', major)).toHaveLength(4)
    expect(all('.wn-series', major).map((s) => [...cells(s), text(s.querySelector('.wn-say'))])).toEqual([['1.0', '', '9 April 2027', '']])
    expect(all('.wn-version', major).map((e) => cells(e))).toEqual([['1.0.1', 'Installed', '9 April 2027']])
    expect(document.querySelectorAll('[data-version="1.0.0"]')).toHaveLength(1)
  })
  it('1.1.x and 2.0.0: a band each, newest first, 2.0.0 the same way as 1.0.0', async () => {
    await openPage('2.0.0')
    expect(bands().map((b) => [b[0], b[1], b[3]])).toEqual([
      ['Version 2', 'Installed', 'Sentence of version 2.'],
      ['Version 1', '', 'Sentence of version 1.'],
      ['Before 1.0', '', 'Sentence before 1.0.'],
    ])
    expect(all('.wn-major').map((m) => all('.wn-series', m).map((s) => cells(s)[0]))).toEqual([[], ['1.1', '1.0'], ['0.10', '0.9', '0.8']])
  })
  it('a series over two years: both full dates, which may break after the dash; the button says them', async () => {
    cleanup()
    const versions = parseChangelog('## [0.9.1] - 2027-01-04\n\n### Fixed\n- One.\n\n## [0.9.0] - 2026-12-28\n\n### Added\n- Two.\n')
    const [major] = changelogTable(versions, {})
    expect([major.series[0].date, major.series[0].until]).toEqual(['2026-12-28', '2027-01-04'])
    render(<ChangeTable majors={[major]} installed="0.9.1" seen={null} />)
    const date = document.querySelector('.wn-series .wn-date')!
    expect([text(date), date.children.length]).toEqual(['28 December 2026 – 4 January 2027', 2])
    expect(document.querySelector('.wn-row')!.getAttribute('aria-label')).toBe('0.9, 28 December 2026 – 4 January 2027')
  })
  it('a missing sentence leaves its place empty', () => {
    const t = changelogTable(parseChangelog(upTo('1.0.0')), {})
    expect(t.map((m) => [m.title, m.sentence, m.series.map((s) => s.sentence)])).toEqual([
      ['Version 1', '', []],
      ['Before 1.0', '', ['', '', '']],
    ])
  })
  it('more than three changes: a chevron and the version’s sentence, one button; up to three: neither, always in view', async () => {
    await openPage('0.8.7')
    expect(all('.wn-version').map((v) => [v.dataset.version, !!v.querySelector('button.wn-row .chev'), text(v.querySelector('.wn-say'))])).toEqual([
      ['0.8.7', true, 'Sentence of 0.8.7.'],
      ['0.8.6', true, 'Sentence of 0.8.6.'],
      ['0.8.3', false, ''],
      ['0.8.1', false, ''],
    ])
    expect(button('0.8.6').getAttribute('aria-label')).toBe('0.8.6, 27 December 2026: Sentence of 0.8.6.')
    expect(document.querySelector('[data-version="0.8.3"] li')!.closest('[hidden]')).toBeNull()
  })
})

describe('What’s new: what is open', () => {
  it('at first: the installed version and its series, nothing else', async () => {
    await openPage('1.1.2')
    expect(opened()).toEqual({ '1.1': true, '1.1.2': true, '1.0': false, '0.10': false, '0.9': false, '0.8': false, '0.8.7': false, '0.8.6': false })
  })
  it('after an update: every new version and its series, also an older one; "New" beside them', async () => {
    localStorage.setItem(SEEN_KEY, '0.8.6')
    await openPage('1.1.2')
    expect(opened()).toEqual({ '1.1': true, '1.1.2': true, '1.0': true, '0.10': true, '0.9': true, '0.8': true, '0.8.7': true, '0.8.6': false })
    expect(bands().map((b) => b[1])).toEqual(['New', ''])
    expect([...all('.wn-series > .wn-head'), ...all('.wn-version')].filter((e) => cells(e)[1] === 'New').map((e) => cells(e)[0])).toEqual([
      '1.1',
      '0.10',
      '0.9',
      '1.1.1',
      '1.0.1',
      '0.8.7',
    ])
    expect(isNew('0.10.0', '0.8.7', '0.9.0')).toBe(false) // newer than what runs
  })
  it('on the first visit nothing is new', async () => {
    await openPage('0.9.0')
    expect(all('.wn-mark').map(text)).toEqual(['Installed'])
    expect(seenVersion()).toBe('0.9.0')
  })
  it('a series closed and opened again keeps the state of its versions', async () => {
    await openPage('0.8.7')
    fireEvent.click(button('0.8.6'))
    fireEvent.click(button('0.8.7'))
    await settle()
    fireEvent.click(button('0.8'))
    await settle()
    expect([opened()['0.8'], box('0.8').getAttribute('hidden')]).toEqual([false, 'until-found'])
    fireEvent.click(button('0.8'))
    await settle()
    expect([opened(), box('0.8').hasAttribute('hidden'), box('0.8.6').hasAttribute('hidden'), box('0.8.7').getAttribute('hidden')]).toEqual([
      { '0.8': true, '0.8.7': false, '0.8.6': true },
      false,
      false,
      'until-found',
    ])
  })
  it('closed from its stuck row, a version or a series keeps that row where it is: the page scrolls up by what is above it', async () => {
    await openPage('0.8.7')
    const top = (e: Element, y: number) => {
      e.getBoundingClientRect = () => ({ top: y, bottom: y, height: 300 }) as DOMRect
    }
    for (const [n, itemTop, rowTop] of [
      ['0.8.7', -400, 40],
      ['0.8', -900, 0],
    ] as const) {
      const to = vi.fn()
      vi.stubGlobal('scrollTo', to)
      window.scrollY = 1000
      const b = button(n)
      top(b.closest(n === '0.8' ? '.wn-series' : '.wn-version')!, itemTop)
      top(b.parentElement!, rowTop)
      b.focus()
      fireEvent.click(b)
      await settle()
      const last = to.mock.calls.at(-1)!,
        y = typeof last[0] === 'object' ? last[0].top : last[1]
      expect([n, Math.round(y), b.getAttribute('aria-expanded'), document.activeElement === b]).toEqual([n, 1000 + itemTop - rowTop, 'false', true])
    }
  })
  it('the browser’s search opens the version with the match and the series around it at once', async () => {
    await openPage('0.9.0')
    const inner = box('0.8.6'),
      outer = box('0.8')
    expect([inner.getAttribute('hidden'), outer.getAttribute('hidden')]).toEqual(['until-found', 'until-found'])
    act(() => {
      inner.dispatchEvent(new Event('beforematch', { bubbles: true }))
    }) // the browser tells only the version
    expect([opened()['0.8.6'], opened()['0.8'], inner.hasAttribute('hidden'), outer.hasAttribute('hidden'), outer.style.height]).toEqual([
      true,
      true,
      false,
      false,
      '',
    ])
  })
  it('shows Unreleased only when asked to (a development build)', async () => {
    const { unmount } = await openPage('0.9.0')
    expect(screen.queryByText('Not out yet.')).toBeNull()
    unmount()
    await openPage('0.9.0', { unreleased: true })
    expect(screen.getByText('Not out yet.')).toBeTruthy()
  })
  it('a phone: the sentence is no part of the sticky button', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), addEventListener() {}, removeEventListener() {} }))
    await openPage('0.8.7')
    expect([all('.wn-row .wn-say').length, all('.wn-under').map(text)]).toEqual([0, ['Sentence of 0.8.', 'Sentence of 0.8.7.', 'Sentence of 0.8.6.']])
  })
  it('has an address, a title and an action; the links lead to GitHub', async () => {
    expect([activeItem(WHATS_NEW), documentTitle(WHATS_NEW, (k) => k), moreDepth(WHATS_NEW, new URLSearchParams())]).toEqual([
      'whats-new',
      'What’s new – Zìyǐng',
      1,
    ])
    const ctx = {
      L: { t: (k: string) => k, lc: (k: string) => k },
      due: 0,
      levels: null,
      touch: true,
      repo: 'https://example.org/x',
      setMode: () => {},
      shortcuts: () => {},
      backup: () => {},
    } as unknown as PaletteContext
    for (const q of ['what’s new', "what's new", 'whats new', 'changelog', 'version']) expect(paletteActions(q, ctx).map((a) => a.id)).toContain('whats-new')
    expect(paletteActions('source code', ctx).map((a) => a.id)).toEqual(['source'])
    expect(paletteActions('source code', { ...ctx, repo: null })).toEqual([])
    expect(actionMatches({ label: 'What’s new', words: [] }, 'backup')).toBe(false)
    await openPage('0.8.7')
    expect(all('.wn-links a').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Changelog on GitHub', 'https://example.org/x/blob/master/CHANGELOG.md'],
      ['Source code', 'https://example.org/x'],
    ])
  })
})

describe('the dot by the version', () => {
  const row = () => screen.findByRole('link', { name: /^What’s new, version 0\.10\.0/ })
  const sidebar = (path = '/') =>
    render(
      <SettingsProvider>
        <Sidebar path={path} collapsed={false} onToggle={() => {}} counts={null} onSearch={() => {}} />
      </SettingsProvider>,
    )
  it('is not there on the very first start, which only notes the version', async () => {
    about('0.10.0')
    sidebar()
    expect((await row()).getAttribute('aria-label')).toBe('What’s new, version 0.10.0')
    expect(seenVersion()).toBe('0.10.0')
    noteStart('0.11.0') // an update does not move the note by itself
    expect(seenVersion()).toBe('0.10.0')
  })
  it('shows after an update and goes when the page was opened', async () => {
    localStorage.setItem(SEEN_KEY, '0.8.7')
    about('0.10.0')
    sidebar()
    const link = await row()
    expect(link.querySelector('.news-dot')!.nextElementSibling!.textContent).toBe('0.10.0') // right before the number
    expect([link.getAttribute('aria-label'), !!link.querySelector('.news-dot'), link.getAttribute('href')]).toEqual([
      'What’s new, version 0.10.0, new changes',
      true,
      '#/whats-new',
    ])
    await openPage('0.10.0')
    expect([link.getAttribute('aria-label'), !!link.querySelector('.news-dot')]).toEqual(['What’s new, version 0.10.0', false])
    expect(all('.wn-series').map((s) => cells(s)[1])).toEqual(['Installed', 'New', '']) // the page still says what was new when it opened
  })
  it('is the current page while What’s new is open', async () => {
    about('0.10.0')
    sidebar(WHATS_NEW)
    const link = await row()
    expect([link.getAttribute('aria-current'), link.classList.contains('active')]).toEqual(['page', true])
  })
  it('folded: a tooltip with the version', async () => {
    about('0.10.0')
    render(
      <SettingsProvider>
        <Sidebar path="/" collapsed onToggle={() => {}} counts={null} onSearch={() => {}} />
      </SettingsProvider>,
    )
    expect((await row()).dataset.tip).toBe('What’s new, 0.10.0')
  })
  it('stands by the version on the More page too', async () => {
    localStorage.setItem(SEEN_KEY, '0.8.7')
    about('0.10.0')
    render(
      <SettingsProvider>
        <MorePage counts={null} />
      </SettingsProvider>,
    )
    const link = await row()
    expect([link.getAttribute('aria-label'), link.getAttribute('href')]).toEqual(['What’s new, version 0.10.0, new changes', '#/whats-new'])
  })
})
