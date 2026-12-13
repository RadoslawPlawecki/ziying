// v0.6.1 round 8: one dialog frame for every dialog, the "Used by" grid, the toasts, the mosaic's columns
// and the tone taken from the pinyin.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { Modal } from './components/Pickers'
import { Presence } from './components/Presence'
import ToastHost, { showToast } from './components/Toast'
import { cellsPerRow, cellsShown, UsedBySection, type UsedChar } from './components/UsedBy'
import { mosaicCellSize, mosaicColumns } from './pages/Dashboard'
import { toneFromPinyin } from './pinyinInput'
import { tick } from './testUtils'

afterEach(() => { cleanup(); clearApiCache(); vi.useRealTimers() })

describe('the dialog frame', () => {
  function Host({ onSave }: { onSave: () => void }) {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Open it</button>
        <Presence>{open && (
          <Modal title="Edit object 口" onClose={() => setOpen(false)} heading={<>Edit object <span className="title-glyph" lang="zh-CN">口</span></>}
                 footer={<><button type="button" className="btn">Suspend</button><span className="spacer" />
                   <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
                   <button type="button" className="btn primary" onClick={onSave}>Save</button></>}>
            <input aria-label="Meaning" />
          </Modal>
        )}</Presence>
      </>
    )
  }

  it('a header (title, close), a body, a footer; Esc closes and the focus goes back to the opener', async () => {
    render(<Host onSave={() => {}} />)
    const opener = screen.getByRole('button', { name: 'Open it' })
    opener.focus()
    fireEvent.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Edit object 口' })
    expect(dialog.className).toContain('modal-edit')
    expect([...dialog.children].map((c) => c.className)).toEqual(['modal-head', 'modal-body', 'modal-foot dialog-actions'])
    expect(dialog.querySelector('.modal-head h2 .title-glyph')!.getAttribute('lang')).toBe('zh-CN')
    expect(dialog.querySelector('.modal-head .modal-close')!.getAttribute('aria-label')).toBe('Close')
    expect(document.activeElement).toBe(screen.getByLabelText('Meaning')) // the first field of the body
    fireEvent.keyDown(window, { key: 'Escape' })
    await act(async () => { await tick(20) })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('Ctrl+Enter presses the primary action; Tab stays inside', async () => {
    const onSave = vi.fn()
    render(<Host onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open it' }))
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    expect(onSave).toHaveBeenCalledTimes(1)
    const save = screen.getByRole('button', { name: 'Save' })
    save.focus()
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' })) // wrapped to the first
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(save) // and back to the last
  })

  it('confirmations are 480 px wide (the narrow size)', () => {
    render(<Modal title="Delete it?" size="confirm" onClose={() => {}}><p>Sure?</p></Modal>)
    expect(screen.getByRole('dialog').className).toContain('modal-confirm')
  })
})

describe('Used by', () => {
  const chars = (n: number): UsedChar[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, hanzi: String.fromCharCode(0x4e00 + i), keyword: `kw${i + 1}`, pinyin: `py${i + 1}`, tone: 1 }))

  it('two rows at most: the last cell becomes "+n" when there are more', () => {
    expect(cellsPerRow(680)).toBe(17) // 36 px cells, 4 px apart
    expect(cellsShown(100, 60, 17)).toEqual({ chars: 33, more: 67 })
    expect(cellsShown(34, 34, 17)).toEqual({ chars: 34, more: 0 })
    expect(cellsShown(35, 35, 17)).toEqual({ chars: 33, more: 2 })
    expect(cellsShown(5, 5, 17)).toEqual({ chars: 5, more: 0 })
  })

  it('more than fit: the heading is the link (no separate Show all), hanzi cells with keyword and pinyin as tooltip; arrows move, a click opens', async () => {
    const onOpen = vi.fn()
    const onShowAll = vi.fn()
    render(<UsedBySection data={{ total: 100, characters: chars(60) }} total={100} allHref="#/library/characters?object_id=7" onOpen={onOpen} onShowAll={onShowAll} />)
    expect(document.querySelector('.used-head')!.textContent).toBe('Used by 100 characters')
    expect(screen.queryByText(/^Show all/)).toBeNull()
    const all = screen.getByRole('link', { name: 'Used by 100 characters' })
    expect(all.getAttribute('href')).toBe('#/library/characters?object_id=7')
    const cells = [...document.querySelectorAll<HTMLElement>('.used-cell')]
    expect(cells).toHaveLength(34) // 2 rows of 17 (jsdom: the default width), the last one "+67"
    expect(cells[33].textContent).toBe('+67')
    expect(cells[33].getAttribute('href')).toBe('#/library/characters?object_id=7')
    expect(cells[0].getAttribute('title')).toBe('kw1, py1')
    expect(cells.filter((c) => c.tabIndex === 0)).toHaveLength(1) // one Tab stop
    cells[0].focus()
    fireEvent.keyDown(cells[0], { key: 'ArrowRight' })
    expect(document.activeElement).toBe(cells[1])
    fireEvent.keyDown(cells[1], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(cells[18])
    fireEvent.keyDown(cells[18], { key: 'End' })
    expect(document.activeElement).toBe(cells[33])
    fireEvent.click(cells[2])
    expect(onOpen).toHaveBeenCalledWith(3)
    fireEvent.click(all)
    expect(onShowAll).toHaveBeenCalled()
  })

  it('all of them fit: the heading alone, plain text, no link', () => {
    render(<UsedBySection data={{ total: 4, characters: chars(4) }} total={4} allHref="#/x" onOpen={() => {}} />)
    expect(document.querySelector('.used-head')!.textContent).toBe('Used by 4 characters')
    expect(document.querySelector('.used-section a')).toBeNull()
    expect(document.querySelectorAll('.used-cell')).toHaveLength(4)
  })

  it('none: "Not used by any character yet"', () => {
    render(<UsedBySection data={{ total: 0, characters: [] }} total={0} allHref="#" onOpen={() => {}} />)
    expect(document.querySelector('.used-none')!.textContent).toBe('Not used by any character yet')
    expect(document.querySelector('.used-grid')).toBeNull()
  })
})

describe('round 9: the mosaic squares fill their column', () => {
  it('the column without the labels (84 px) over the longest level, 3 px apart, between 10 and 24 px', () => {
    expect(mosaicCellSize(660, 1, 8)).toBe(24)     // (660 - 84 - 21) / 8 = 69 → 24 at most
    expect(mosaicCellSize(400, 1, 20)).toBe(12)    // (400 - 84 - 57) / 20 = 12.95 → 12
    expect(mosaicCellSize(400, 1, 60)).toBe(10)    // too many: 10 at least, and the row wraps
    expect(mosaicCellSize(1000, 2, 12)).toBe(24)
    expect(mosaicCellSize(null, 1, 8)).toBe(10)
  })
})

describe('toasts', () => {
  it('bottom right, at most three, the newest last; left-aligned parts: icon, title, line, action, close', async () => {
    render(<ToastHost ms={60_000} />)
    act(() => { for (const t of ['一', '二', '三', '四']) showToast({ text: `${t} added to Level 1`, detail: '2 cards ready for review', link: { label: 'Open', href: '#/' } }) })
    const boxes = [...document.querySelectorAll('.toast-box')]
    expect(boxes.map((b) => b.querySelector('.toast-title')!.textContent)).toEqual(['二 added to Level 1', '三 added to Level 1', '四 added to Level 1'])
    expect([...boxes[2].children].map((c) => c.className)).toEqual(['toast-icon', 'toast-text', 'toast-action', 'toast-close'])
    expect(boxes[2].getAttribute('role')).toBe('status')
    fireEvent.click(boxes[2].querySelector('.toast-close')!)
    expect(document.querySelectorAll('.toast-box')).toHaveLength(2)
  })

  it('goes after its time, but not while hovered; an error stays until closed', async () => {
    vi.useFakeTimers()
    render(<ToastHost ms={5000} />)
    act(() => showToast({ text: 'Spots of -ei saved' }))
    const box = document.querySelector('.toast-box')!
    fireEvent.mouseEnter(box)
    act(() => { vi.advanceTimersByTime(8000) })
    expect(document.querySelector('.toast-box')).not.toBeNull()
    fireEvent.mouseLeave(box)
    act(() => { vi.advanceTimersByTime(5100) })
    expect(document.querySelector('.toast-box')).toBeNull()
    act(() => showToast({ kind: 'error', text: 'Couldn’t remove 冫', detail: 'Network error' }))
    act(() => { vi.advanceTimersByTime(60_000) })
    const err = document.querySelector('.toast-box')!
    expect(err.getAttribute('role')).toBe('alert')
    expect(err.className).toContain('is-error')
  })
})

describe('the mosaic and the tone', () => {
  it('one mosaic column per 25 levels, fewer only when the tile is narrower than 360 px a column', () => {
    expect(mosaicColumns(9, 1200)).toBe(1)
    expect(mosaicColumns(100, 1600)).toBe(4)
    expect(mosaicColumns(100, 800)).toBe(2)
    expect(mosaicColumns(26, null)).toBe(2)
    // the same before and after the sidebar folds (the width does not matter while it is wide enough)
    expect(mosaicColumns(40, 1100)).toBe(mosaicColumns(40, 1280))
  })

  it('the tone comes from the pinyin tone mark', () => {
    expect([toneFromPinyin('gān'), toneFromPinyin('hǎo'), toneFromPinyin('mǎ'), toneFromPinyin('lǜ'), toneFromPinyin('ma'), toneFromPinyin('hǎorén')])
      .toEqual([1, 3, 3, 4, null, null])
  })
})
