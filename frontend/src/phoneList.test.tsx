// A Library list on a phone (under 760 px): the item itself (its first two columns) and its Status, nothing else,
// so the list is never wider than the screen (a wider list made phone browsers zoom the whole page out).
import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GroupedList, { type Column } from './components/GroupedList'
import type { FoldState } from './listState'

type Row = { id: number; key: string; name: string; level: number; due: string; status: string }
const ROWS: Row[] = [{ id: 1, key: 'f-', name: 'Fiona', level: 2, due: '1 January 2027', status: 'new' }]
const COLUMNS: Column[] = [
  { key: 'initial', width: '3.5rem', label: 'Initial' }, { key: 'name', width: 'minmax(8rem, 1fr)', label: 'Name' },
  { key: 'level', width: '4.5rem', label: 'Level' }, { key: 'due', width: '8.5rem', label: 'Due' },
  { key: 'status', width: '7.5rem', label: 'Status' },
]
const fold = { isOpen: () => true } as unknown as FoldState

function list() {
  return render(
    <GroupedList<Row> groups={[{ key: 'all', label: '', count: 1, rows: ROWS }]} grouped={false} fold={fold} label="Guests"
      rowKey={(r) => r.id} columns={COLUMNS} onOpen={() => {}}
      renderRow={(r, show) => (
        <>
          {show('initial') && <span className="c-initial">{r.key}</span>}
          {show('name') && <span className="c-name">{r.name}</span>}
          {show('level') && <span className="c-level">{r.level}</span>}
          {show('due') && <span className="c-due">{r.due}</span>}
          {show('status') && <span className="c-status">{r.status}</span>}
        </>
      )} />,
  )
}
// jsdom has no matchMedia: one that matches the phone query or not
const phone = (matches: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({
  matches: matches && q === '(max-width: 759px)', media: q, onchange: null,
  addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
}) as MediaQueryList)

describe('a Library list on a phone', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the first two columns and Status, in the header, the template and every row', () => {
    phone(true)
    const { container } = list()
    const head = container.querySelector<HTMLElement>('.glist-colhead')!
    expect([...head.querySelectorAll('[role=columnheader]')].map((h) => h.textContent)).toEqual(['Initial', 'Name', 'Status'])
    expect(head.style.gridTemplateColumns).toBe('3.5rem minmax(8rem, 1fr) 7.5rem')
    const row = container.querySelector('.glist-row')!
    expect([...row.querySelectorAll('span')].map((s) => s.className)).toEqual(['c-initial', 'c-name', 'c-status'])
  })

  it('shows every column wider than a phone', () => {
    phone(false)
    const { container } = list()
    expect(container.querySelectorAll('.glist-colhead [role=columnheader]')).toHaveLength(5)
    expect(container.querySelectorAll('.glist-row span')).toHaveLength(5)
  })
})
