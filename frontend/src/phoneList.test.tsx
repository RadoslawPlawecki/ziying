// A Library list on a phone (under 760 px): two-line rows, the item (its first column, as wide as its content, 48 to
// 96 px) across both, its main text and Status on the first line, its pinyin, level and due date on the second (they
// wrap, never cut), a chevron at the end; nothing else, so the list is never wider than the screen (a wider list made
// phone browsers zoom the whole page out). No column header.
import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GroupedList, { type Column } from './components/GroupedList'
import type { FoldState } from './listState'

type Row = { id: number; key: string; name: string; level: number; due: string; status: string }
const ROWS: Row[] = [{ id: 1, key: 'f-', name: 'Flora', level: 2, due: '1 January 2027', status: 'new' }]
const COLUMNS: Column[] = [
  { key: 'initial', width: '3.5rem', label: 'Initial' },
  { key: 'name', width: 'minmax(8rem, 1fr)', label: 'Name' },
  { key: 'level', width: '4.5rem', label: 'Level' },
  { key: 'due', width: '8.5rem', label: 'Due' },
  { key: 'status', width: '7.5rem', label: 'Status' },
]
const fold = { isOpen: () => true } as unknown as FoldState

function list() {
  return render(
    <GroupedList<Row>
      groups={[{ key: 'all', label: '', count: 1, rows: ROWS }]}
      grouped={false}
      fold={fold}
      label="Guests"
      rowKey={(r) => r.id}
      columns={COLUMNS}
      onOpen={() => {}}
      renderRow={(r, show) => (
        <>
          {show('initial') && <span className="c-initial">{r.key}</span>}
          {show('name') && <span className="c-name">{r.name}</span>}
          {show('level') && <span className="c-level">{r.level}</span>}
          {show('due') && <span className="c-due">{r.due}</span>}
          {show('status') && <span className="cell-status">{r.status}</span>}
        </>
      )}
    />,
  )
}
// jsdom has no matchMedia: one that matches the phone query or not
const phone = (matches: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    (q: string) =>
      ({
        matches: matches && q === '(max-width: 759px)',
        media: q,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  )

describe('a Library list on a phone', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the first two columns, level, due and Status in two-line rows, with no column header', () => {
    phone(true)
    const { container } = list()
    expect(container.querySelector('.glist')!.classList.contains('phone')).toBe(true)
    expect(container.querySelector('.glist-colhead')).toBeNull()
    const row = container.querySelector<HTMLElement>('.glist-row')!
    expect([...row.children].map((s) => s.className)).toEqual(['c-initial', 'glist-line1', 'glist-line2', 'glist-chev'])
    expect([...row.querySelector('.glist-line1')!.children].map((s) => s.className)).toEqual(['c-name', 'cell-status'])
    expect([...row.querySelector('.glist-line2')!.children].map((s) => s.className)).toEqual(['c-level', 'c-due'])
    expect(row.style.gridTemplateColumns).toBe('clamp(48px, 3.5rem, 96px) minmax(0, 1fr) 20px')
  })

  it('shows every column wider than a phone', () => {
    phone(false)
    const { container } = list()
    expect(container.querySelectorAll('.glist-colhead [role=columnheader]')).toHaveLength(5)
    expect(container.querySelectorAll('.glist-row span')).toHaveLength(5)
  })
})
