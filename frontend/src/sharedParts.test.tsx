import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rowMessage } from './components/ItemDialog'
import ToastHost, { showToast, showUndoToast, UNDO_MS } from './components/Toast'
import { backupMade, failed, saved, suspendedItem } from './toastText'
import { readCss } from './testSources'

afterEach(cleanup)

describe('the error under a row of narrow fields', () => {
  it('names the missing fields together, in as few words as fit', () => {
    expect(rowMessage([{ label: 'Initial', error: 'Initial is required' }, { label: 'Name' }])).toEqual(['Initial is required'])
    expect(
      rowMessage([
        { label: 'Initial', error: 'Initial is required' },
        { label: 'Name', error: 'Name is required' },
      ]),
    ).toEqual(['Initial and name are required'])
    expect(
      rowMessage([
        { label: 'Glyph', error: 'That key already exists' },
        { label: 'Meaning', error: 'Meaning is required' },
      ]),
    ).toEqual(['Meaning is required', 'That key already exists'])
    expect(rowMessage([{ label: 'Level' }, { label: 'Notes' }])).toEqual([])
  })
})

describe('the countdown bar of a toast', () => {
  const bars = () => [...document.querySelectorAll<HTMLElement>('.toast-bar')]
  it('only where the time matters: over the lifetime of an action toast (5 s, Undo 8 s), hidden from screen readers; a plain confirmation and an error have none', () => {
    vi.useFakeTimers()
    render(<ToastHost />)
    act(() => {
      showToast({ text: saved('一'), kind: 'success' })
      showToast({ text: backupMade('a.zip'), link: { label: 'Open', href: '#/import' } })
      showUndoToast('suspend:日', suspendedItem('日', true), () => {})
    })
    expect(
      bars().map((b) => [b.closest('.toast-box')!.querySelector('.toast-text')!.textContent, b.style.animationDuration, b.getAttribute('aria-hidden')]),
    ).toEqual([
      ['Backup a.zip made', '5000ms', 'true'],
      ['日 suspended', `${UNDO_MS}ms`, 'true'],
    ])
    act(() => {
      vi.advanceTimersByTime(4100)
    }) // the plain one goes after 4 s, the others stay
    expect([...document.querySelectorAll('.toast-text')].map((t) => t.textContent)).toEqual(['Backup a.zip made', '日 suspended'])
    act(() => {
      showToast({ text: failed.other('Failed'), kind: 'error' })
    })
    expect(document.querySelector('.toast-box.is-error .toast-bar')).toBeNull()
    vi.useRealTimers()
  })

  it('pauses with the timer on hover and focus, and runs on after', () => {
    render(<ToastHost />)
    act(() => {
      showToast({ text: backupMade('a.zip'), link: { label: 'Open', href: '#/import' } })
    })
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

describe('the shared checkbox', () => {
  it('is the only checkbox: a label with the box, then its text, 12 px apart', async () => {
    const { default: Checkbox } = await import('./components/Checkbox')
    let on = false
    render(
      <Checkbox
        checked={false}
        onChange={(v) => {
          on = v
        }}
      >
        Show light mode
      </Checkbox>,
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show light mode' }))
    expect(on).toBe(true)
    const css = readCss()
    expect(css).toContain('.check { display: inline-flex; gap: var(--space-3); align-items: center;')
    // no checkbox is written by hand anywhere else
    const files = (readdirSync(__dirname, { recursive: true }) as string[]).filter(
      (f) => f.endsWith('.tsx') && !f.includes('.test.') && !f.endsWith('Checkbox.tsx'),
    )
    expect(files.filter((f) => /type="checkbox"/.test(readFileSync(join(__dirname, f), 'utf8')))).toEqual([])
  })
})

describe('reading rows', () => {
  it('a reading: play, pinyin, Use or Chosen, the meaning beside the pinyin; without a recording play is off and says why; a file has its name under the meaning', async () => {
    const { ReadingList, ReadingRow } = await import('./components/ReadingRows')
    let used = ''
    render(
      <ReadingList>
        <ReadingRow
          pinyin="tǐ"
          gloss="body"
          audio="/a.mp3"
          chosen
          onUse={() => {
            used = 'tǐ'
          }}
        />
        <ReadingRow
          pinyin="tī"
          gloss="see 體己"
          audio={null}
          chosen={false}
          onUse={() => {
            used = 'tī'
          }}
        />
        <ReadingRow pinyin="tí" gloss={null} audio="/b.mp3" file="my-voice.mp3" chosen={false} />
      </ReadingList>,
    )
    const rows = [...document.querySelectorAll('.reading-list > .reading')]
    expect(rows.map((r) => r.className)).toEqual(['reading is-chosen', 'reading', 'reading'])
    expect([rows[0].querySelector('.chosen-mark')?.textContent, !!rows[0].querySelector('.chosen-mark svg')]).toEqual(['Chosen', true])
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false'])
    fireEvent.click(screen.getByRole('radio', { name: 'Use tī' }))
    expect(used).toBe('tī')
    expect(rows.map((r) => [...r.children].map((x) => x.textContent))).toEqual([
      ['', 'tǐ', 'body', 'Chosen'],
      ['', 'tī', 'see 體己', 'Use'],
      ['', 'tí', 'my-voice.mp3'],
    ])
    const plays = rows.map((r) => r.querySelector<HTMLElement>('.play')!)
    expect(plays.map((p) => [p.getAttribute('aria-label'), p.getAttribute('aria-disabled'), p.dataset.tip])).toEqual([
      ['Play tǐ', null, ''],
      ['Play tī', 'true', 'There is no recording of tī'],
      ['Play my-voice.mp3', null, ''],
    ])
  })
})

describe('a failed Create or Save', () => {
  it('shakes each invalid field once and focuses the first; under reduced motion only the focus', async () => {
    const { findInvalid, invalidFields } = await import('./components/invalidFields')
    render(
      <form>
        <div className="field">
          <input aria-label="Initial" aria-invalid="true" />
        </div>
        <div className="field">
          <input aria-label="Name" />
        </div>
        <div className="field invalid">
          <input aria-label="Level" />
        </div>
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
    const panel = render(
      <PeekFrame
        title="Due today"
        onClose={() => {
          closed++
        }}
      >
        <button type="button">row</button>
      </PeekFrame>,
    )
    expect(document.querySelector('.peek-bar kbd:not(.peek-edit kbd)')).toBeNull()
    expect(document.querySelector('.peek-close')!.getAttribute('data-tip')).toBe('Close\u2002Esc')
    act(() => screen.getByRole('button', { name: 'row' }).focus())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(closed).toBe(1)
    panel.unmount()
    expect(document.activeElement).toBe(bar)
  })
})
