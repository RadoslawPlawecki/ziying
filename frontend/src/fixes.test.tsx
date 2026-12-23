import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rowMessage } from './components/ItemDialog'
import { Disclosure } from './components/GroupedList'
import ToastHost, { showToast, showUndoToast, UNDO_MS } from './components/Toast'

afterEach(cleanup)

describe('the error under a row of narrow fields', () => {
  it('names the missing fields together, in as few words as fit', () => {
    expect(rowMessage([{ label: 'Initial', error: 'Initial is required' }, { label: 'Name' }])).toEqual(['Initial is required'])
    expect(rowMessage([{ label: 'Initial', error: 'Initial is required' }, { label: 'Name', error: 'Name is required' }]))
      .toEqual(['Initial and name are required'])
    expect(rowMessage([{ label: 'Glyph', error: 'That key already exists' }, { label: 'Meaning', error: 'Meaning is required' }]))
      .toEqual(['Meaning is required', 'That key already exists'])
    expect(rowMessage([{ label: 'Level' }, { label: 'Notes' }])).toEqual([])
  })
})

describe('a disclosure ("Review a range of levels")', () => {
  it('is a full-width box, not the inline disclosure button style; its title stays the first thing in it', () => {
    render(<Disclosure title="Review a range of levels"><p>inside</p></Disclosure>)
    const btn = screen.getByRole('button', { name: 'Review a range of levels' })
    const box = btn.parentElement!
    expect(box.className).toBe('disclosure-box')
    expect(box.classList.contains('disclosure')).toBe(false)
    fireEvent.click(btn)
    expect(box.firstElementChild).toBe(btn)
    expect(screen.getByText('inside')).toBeTruthy()
  })
})

describe('the countdown bar of a toast', () => {
  const bars = () => [...document.querySelectorAll<HTMLElement>('.toast-bar')]
  it('only where the time matters: over the lifetime of an action toast (5 s, Undo 8 s), hidden from screen readers; a plain confirmation and an error have none', () => {
    vi.useFakeTimers()
    render(<ToastHost />)
    act(() => {
      showToast({ text: 'Settings saved', kind: 'success' })
      showToast({ text: 'Backup made', link: { label: 'Open', href: '#/import' } })
      showUndoToast('日 suspended', () => {})
    })
    expect(bars().map((b) => [b.closest('.toast-box')!.querySelector('.toast-title')!.textContent, b.style.animationDuration, b.getAttribute('aria-hidden')]))
      .toEqual([['Backup made', '5000ms', 'true'], ['日 suspended', `${UNDO_MS}ms`, 'true']])
    act(() => { vi.advanceTimersByTime(4100) }) // the plain one goes after 4 s, the others stay
    expect([...document.querySelectorAll('.toast-title')].map((t) => t.textContent)).toEqual(['Backup made', '日 suspended'])
    act(() => { showToast({ text: 'Failed', kind: 'error' }) })
    expect(document.querySelector('.toast-box.is-error .toast-bar')).toBeNull()
    vi.useRealTimers()
  })

  it('pauses with the timer on hover and focus, and runs on after', () => {
    render(<ToastHost />)
    act(() => { showToast({ text: 'Backup made', link: { label: 'Open', href: '#/import' } }) })
    const box = document.querySelector('.toast-box')!
    const bar = bars()[0]
    expect(bar.style.animationPlayState).toBe('running')
    fireEvent.mouseEnter(box)
    expect(bar.style.animationPlayState).toBe('paused')
    fireEvent.mouseLeave(box)
    expect(bar.style.animationPlayState).toBe('running')
    fireEvent.focus(screen.getByRole('button', { name: 'Close' }))
    expect(bar.style.animationPlayState).toBe('paused')
  })
})

describe('one alignment rule for a toast', () => {
  it('icon, title, action and × on the title line (grid row 1); the muted line under the title; the hanzi at the title size', async () => {
    render(<ToastHost />)
    act(() => { showToast({ text: '本子 added', detail: '1 card ready for review', link: { label: 'Open', href: '#/' } }); showUndoToast('本子 suspended', () => {}) })
    const css = readFileSync(join(__dirname, 'index.css'), 'utf8')
    const rule = (sel: string) => css.split(/\r?\n/).find((l) => l.startsWith(`${sel} {`)) ?? ''
    const body = (sel: string) => new RegExp(`^\\${sel} \\{([^}]*)\\}`, 'm').exec(css)?.[1] ?? ''
    for (const sel of ['.toast-icon', '.toast-title', '.toast-close']) expect(body(sel), sel).toContain('grid-row: 1')
    expect(css).toMatch(/\.toast-action \{\s*grid-row: 1;[^}]*height: var\(--toast-line\)/)
    expect(rule('.toast-detail')).toMatch(/grid-row: 2; grid-column: 2 \/ -1/)
    expect(rule('.toast-title')).toContain('line-height: var(--toast-line)')
    expect(rule('.toast-hanzi')).toContain('font-size: 1em')
    const hanzi = document.querySelector('.toast-title .toast-hanzi')!
    expect(hanzi.textContent).toBe('本子')
    expect(hanzi.classList.contains('hanzi')).toBe(true) // the CJK stack
  })
})

describe('the shared checkbox', () => {
  it('is the only checkbox: a label with the box, then its text, 12 px apart', async () => {
    const { default: Checkbox } = await import('./components/Checkbox')
    let on = false
    render(<Checkbox checked={false} onChange={(v) => { on = v }}>Show light mode</Checkbox>)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show light mode' }))
    expect(on).toBe(true)
    const css = readFileSync(join(__dirname, 'index.css'), 'utf8')
    expect(css).toContain('.check { display: inline-flex; gap: var(--space-3); align-items: center;')
    // no checkbox is written by hand anywhere else
    const files = (readdirSync(__dirname, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx') && !f.includes('.test.') && !f.endsWith('Checkbox.tsx'))
    expect(files.filter((f) => /type="checkbox"/.test(readFileSync(join(__dirname, f), 'utf8')))).toEqual([])
  })
})

describe('reading rows', () => {
  it('a reading: play, pinyin, Use or Chosen, the meaning; the recording a row of the same list with its state in the action column', async () => {
    const { ReadingList, ReadingRow, RecordingRow } = await import('./components/ReadingRows')
    let used = ''
    render(
      <ReadingList>
        <ReadingRow pinyin="tǐ" gloss="body" audio="/a.mp3" chosen onUse={() => { used = 'tǐ' }} />
        <ReadingRow pinyin="tī" gloss="see 體己" audio={null} chosen={false} onUse={() => { used = 'tī' }} />
        <RecordingRow url="/a.mp3" pinyin="tǐ" text="recording" state="Added when you save" />
      </ReadingList>,
    )
    const rows = [...document.querySelectorAll('.reading-list > .reading')]
    expect(rows.map((r) => r.className)).toEqual(['reading chosen', 'reading', 'reading recording'])
    expect(rows[0].querySelector('.reading-chosen')?.textContent).toContain('Chosen')
    fireEvent.click(screen.getByRole('button', { name: 'Use tī' }))
    expect(used).toBe('tī')
    expect(rows[2].textContent).toBe('tǐrecordingAdded when you save') // no comma
    expect(rows[2].querySelector('.reading-action.reading-state')?.textContent).toBe('Added when you save')
    expect(rows[2].querySelector('.play')).toBeTruthy()
  })
})

describe('a failed Create or Save', () => {
  it('shakes each invalid field once and focuses the first; under reduced motion only the focus', async () => {
    const { findInvalid, invalidFields } = await import('./components/invalidFields')
    render(
      <form>
        <div className="field"><input aria-label="Initial" aria-invalid="true" /></div>
        <div className="field"><input aria-label="Name" /></div>
        <div className="field invalid"><input aria-label="Level" /></div>
      </form>,
    )
    const form = document.querySelector('form')!
    expect(findInvalid(form).map((f) => f.control?.getAttribute('aria-label'))).toEqual(['Initial', 'Level'])
    invalidFields(form)
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Initial')
  })
})

describe('Next N days by keyboard', () => {
  it('one tab stop; the arrow keys, Home and End move between the days; a click or Enter opens the day', async () => {
    const { Forecast } = await import('./pages/Dashboard')
    const days = Array.from({ length: 5 }, (_, i) => ({ date: `2026-12-${String(22 + i).padStart(2, '0')}`, count: i + 1 }))
    const opened: number[] = []
    render(<Forecast initial={days} range={5} onDay={(i) => opened.push(i)} />)
    const hits = () => [...document.querySelectorAll<HTMLButtonElement>('.fc-hit')]
    expect(hits().map((h) => h.tabIndex)).toEqual([0, -1, -1, -1, -1])
    act(() => hits()[0].focus())
    fireEvent.keyDown(hits()[0], { key: 'ArrowRight' })
    expect(document.activeElement).toBe(hits()[1])
    expect(hits().map((h) => h.tabIndex)).toEqual([-1, 0, -1, -1, -1])
    fireEvent.keyDown(hits()[1], { key: 'End' })
    expect(document.activeElement).toBe(hits()[4])
    fireEvent.keyDown(hits()[4], { key: 'ArrowRight' }) // stays on the last
    expect(document.activeElement).toBe(hits()[4])
    fireEvent.keyDown(hits()[4], { key: 'Home' })
    expect(document.activeElement).toBe(hits()[0])
    fireEvent.click(hits()[0])
    expect(opened).toEqual([0])
  })
})

describe('a side panel', () => {
  it('names Esc in the tooltip of its close button, with no cap, and gives the focus back to what opened it', async () => {
    const { PeekFrame } = await import('./components/Peek')
    render(<button type="button">bar</button>)
    const bar = screen.getByRole('button', { name: 'bar' })
    act(() => bar.focus())
    let closed = 0
    const panel = render(<PeekFrame title="Due today" onClose={() => { closed++ }}><button type="button">row</button></PeekFrame>)
    expect(document.querySelector('.peek-bar kbd:not(.peek-edit kbd)')).toBeNull()
    expect(document.querySelector('.peek-close')!.getAttribute('title')).toBe('Close\u2002Esc')
    act(() => screen.getByRole('button', { name: 'row' }).focus())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(closed).toBe(1)
    panel.unmount()
    expect(document.activeElement).toBe(bar)
  })
})
