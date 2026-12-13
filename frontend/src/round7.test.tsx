// v0.6.1 round 7: the "Nothing to review" message in two lines (time and date never break), the coloured
// Memory grid of the peek panel, and the edit dialog (glyph, level, characters, Delete for an item in use).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Character } from './api'
import { clearApiCache } from './api'
import { MemoryGrid } from './components/Details'
import ItemDialog from './components/ItemDialog'
import { nothingParts } from './components/NothingToReview'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

async function show(node: React.ReactNode) {
  render(<SettingsProvider initial={testSettings()}>{node}</SettingsProvider>)
  await act(async () => { await tick() })
}
afterEach(() => { cleanup(); clearApiCache(); window.location.hash = '' })
const NB = ' '

describe('Nothing to review', () => {
  const now = new Date(2026, 11, 13, 10, 0)
  it('two lines, no full stop; "at 04:00" and "16 December" are held together', () => {
    expect(nothingParts(new Date(2026, 11, 14, 4, 0).toISOString(), now)).toEqual({ title: 'Nothing to review', detail: `Next card due tomorrow at${NB}04:00` })
    expect(nothingParts(new Date(2026, 11, 13, 14, 20).toISOString(), now).detail).toBe(`Next card due at${NB}14:20`)
    expect(nothingParts(new Date(2026, 11, 16, 4, 0).toISOString(), now).detail).toBe(`Next card due on 16${NB}December`)
    expect(nothingParts(new Date(2027, 0, 2, 4, 0).toISOString(), now).detail).toBe(`Next card due on 2${NB}January${NB}2027`)
    expect(nothingParts(null, now)).toEqual({ title: 'Nothing to review', detail: null })
  })
})

describe('Memory in the peek panel', () => {
  const ch = {
    id: 1, hanzi: '白', keyword: 'white', pinyin: 'bái', tone: 2, level: 1,
    guest: { id: 1, initial: 'b-', name: 'Bruce Lee', category: 'male', category_label: 'Male' },
    place: { id: 1, final: '-an', name: 'Bath house' }, spot: { id: 2, place_id: 1, tone: 4, name: 'Bathroom', notes: null, named: true },
    objects: [{ id: 1, glyph: '日', meaning: 'sun' }, { id: 2, glyph: '丿', meaning: 'drop' }],
  } as unknown as Character

  it('a two-column grid: the labels in their category colours, the name over a muted detail, one object per line', async () => {
    await show(<MemoryGrid ch={ch} />)
    const grid = document.querySelector('dl.memory-grid')!
    expect([...grid.querySelectorAll('dt')].map((d) => [d.className, d.textContent])).toEqual([
      ['cat-guest', 'Guest'], ['cat-place', 'Place and spot'], ['cat-object', 'Objects'],
    ])
    const [guest, place, objects] = grid.querySelectorAll('dd')
    expect([guest.querySelector('.memory-main')!.textContent, guest.querySelector('.memory-sub')!.textContent]).toEqual(['Bruce Lee', 'b-, Male'])
    expect([place.querySelector('.memory-main')!.textContent, place.querySelector('.memory-sub')!.textContent]).toEqual(['Bath house', '-an, Bathroom, tone 4'])
    expect([...objects.querySelectorAll('.memory-object')].map((o) => [o.querySelector('.glyph')!.textContent, o.lastElementChild!.textContent]))
      .toEqual([['日', 'sun'], ['丿', 'drop']])
  })
})

describe('the edit dialog', () => {
  const props = (over: Record<string, unknown> = {}) => ({
    entity: 'objects' as const, id: 7, title: 'object 一', keyText: '一', suspended: false, usedBy: 10, usedHref: '#/library/characters?object_id=7',
    onClose: () => {}, onSaved: () => {}, initial: { glyph: '一', meaning: 'One', level: '', notes: '' },
    heading: <>Edit object <span className="title-glyph" lang="zh-CN">一</span></>,
    fields: [
      { key: 'glyph', label: 'Glyph', required: true, className: 'glyph', lang: 'zh-CN' }, { key: 'meaning', label: 'Meaning', required: true },
      { key: 'level', label: 'Level', kind: 'level' as const, hint: 'From its characters: 1' }, { key: 'notes', label: 'Notes', kind: 'notes' as const },
    ],
    ...over,
  })

  it('the glyph in the CJK fonts (input and title); Level with its hint on one line; Notes grows; Suspend explains itself', async () => {
    await show(<ItemDialog {...props()} />)
    expect(document.querySelector('.modal h2')!.innerHTML).toContain('<span class="title-glyph" lang="zh-CN">一</span>')
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('Edit object 一')
    const glyph = document.querySelector('input.glyph')!
    expect(glyph.getAttribute('lang')).toBe('zh-CN')
    const row = document.querySelector('.level-row')!
    expect([...row.children].map((e) => e.tagName + (e.className ? `.${e.className.split(' ').join('.')}` : ''))).toEqual(['INPUT.level-input', 'SPAN.field-help'])
    expect(document.querySelector('textarea.notes-grow')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Suspend' }).getAttribute('title')).toBe('Stop showing it in reviews. Nothing is deleted; Unsuspend brings it back with its history.')
  })

  it('Delete is active for an item in use; the next step says why, offers Suspend and deletes nothing', async () => {
    const calls = mockFetch(() => ({}))
    await show(<ItemDialog {...props()} />)
    const del = screen.getByRole('button', { name: 'Delete…' })
    expect((del as HTMLButtonElement).disabled).toBe(false)
    expect(del.className).toContain('danger-text')
    fireEvent.click(del)
    await act(async () => { await tick() })
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('Object 一 is in use')
    expect(document.body.textContent).toContain('Used by 10 characters: change them first. Nothing has been deleted.')
    expect(screen.queryByRole('button', { name: 'Delete for good' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Suspend from review instead' }))
    await act(async () => { await tick() })
    expect(calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/content/objects/7/suspend'])
  })

  it('an unused item keeps the type-to-confirm delete', async () => {
    await show(<ItemDialog {...props({ usedBy: 0 })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete…' }))
    await act(async () => { await tick() })
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('Delete object 一 for good?')
    expect((screen.getByRole('button', { name: 'Delete for good' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
// the object dialog's characters: round8.test.tsx (the Used by grid)
