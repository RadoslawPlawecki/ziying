/* "Used by N characters" of a guest, place or object: a heading and a grid of hanzi, 36 × 36 cells, at most
   two rows. When they all fit, the heading is plain text; when they do not, the heading is a link to the
   Characters list filtered by the item and the last cell is "+n" to the same list. Each cell names keyword and pinyin in its tooltip and opens the
   character's peek panel. The grid is one Tab stop: arrow keys move between the cells, Home/End to the ends,
   Enter opens. */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { api, peek } from '../api'
import { plural } from '../format'
import TipButton, { Tipped } from './TipButton'

export interface UsedChar {
  id: number
  hanzi: string
  keyword: string | null
  pinyin: string | null
  tone: number | null
}
export interface UsedChars {
  total: number
  characters: UsedChar[]
}

const CELL = 36
const GAP = 4
const ROWS = 2

/** The characters of an item, from the cache at once when they were loaded before. */
export function useUsedChars(entity: string, id: number): UsedChars | null {
  const url = `/api/content/${entity}/${id}/characters?limit=60`
  const [data, setData] = useState<UsedChars | null>(() => {
    const d = peek<UsedChars>(url)
    return Array.isArray(d?.characters) ? d : null
  })
  useEffect(() => {
    let live = true
    api
      .get<UsedChars>(url)
      .then((d) => {
        if (live && Array.isArray(d?.characters)) setData(d)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [url])
  return data
}

/** How many cells fit in one row of `width` px. */
export function cellsPerRow(width: number) {
  return Math.max(1, Math.floor((width + GAP) / (CELL + GAP)))
}

/** The cells to show: every character when they fit in `rows` rows, else the first ones and "+n". */
export function cellsShown(total: number, loaded: number, perRow: number, rows = ROWS): { chars: number; more: number } {
  const room = perRow * rows
  if (total <= room) return { chars: Math.min(loaded, total), more: 0 }
  const chars = Math.min(loaded, room - 1)
  return { chars, more: total - chars }
}

export function UsedByGrid({
  data,
  total,
  allHref,
  onOpen,
  onShowAll,
  label,
  rows = ROWS,
  onOverflow,
}: {
  data: UsedChar[]
  total: number
  allHref: string
  onOpen: (id: number) => void
  /** before following "Show all" or "+n" (the dialog closes) */
  onShowAll?: () => void
  /** names the grid for screen readers */
  label: string
  /** at most this many rows (Infinity: all of them, as in a place's spot) */
  rows?: number
  /** told whether some characters do not fit (the last cell is "+n") */
  onOverflow?: (overflows: boolean) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [perRow, setPerRow] = useState(17)
  const [active, setActive] = useState(0)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      if (el.clientWidth) setPerRow(cellsPerRow(el.clientWidth))
    }
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [])
  const { chars, more } = cellsShown(total, data.length, perRow, rows)
  const count = chars + (more ? 1 : 0)
  useEffect(() => {
    onOverflow?.(more > 0)
  }, [more, onOverflow])
  const at = Math.min(active, Math.max(0, count - 1))
  const move = (e: KeyboardEvent) => {
    const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: perRow, ArrowUp: -perRow }
    let next = at
    if (e.key in step) next = at + step[e.key]
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = count - 1
    else return
    e.preventDefault()
    next = Math.max(0, Math.min(count - 1, next))
    setActive(next)
    box.current?.querySelectorAll<HTMLElement>('.used-cell')[next]?.focus()
  }
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the focus is in the parts, the arrow keys move it
    <div ref={box} className="used-grid" role="group" aria-label={label} onKeyDown={move} style={{ gridTemplateColumns: `repeat(auto-fill, ${CELL}px)` }}>
      {data.slice(0, chars).map((c, i) => (
        <TipButton
          key={c.id}
          className="used-cell"
          lang="zh-CN"
          tabIndex={i === at ? 0 : -1}
          tip={[c.keyword, c.pinyin].filter(Boolean).join(', ')}
          aria-label={[c.hanzi, c.keyword, c.pinyin].filter(Boolean).join(', ')}
          onFocus={() => setActive(i)}
          onClick={() => onOpen(c.id)}
        >
          {c.hanzi}
        </TipButton>
      ))}
      {more > 0 && (
        <Tipped
          as="a"
          className="used-cell used-more"
          href={allHref}
          tabIndex={chars === at ? 0 : -1}
          tip={`Show all ${total}`}
          aria-label={`${more} more: show all ${total}`}
          onFocus={() => setActive(chars)}
          onClick={onShowAll}
        >
          +{more}
        </Tipped>
      )}
    </div>
  )
}

/** The whole section: the header row and the grid, or "Not used by any character yet". */
export function UsedBySection({
  data,
  total,
  allHref,
  onOpen,
  onShowAll,
}: {
  data: UsedChars | null
  total: number
  allHref: string
  onOpen: (id: number) => void
  onShowAll?: () => void
}) {
  const n = data?.total ?? total
  const [overflows, setOverflows] = useState(false)
  const title = `Used by ${plural(n, 'character')}`
  return (
    <section className="used-section" aria-label="Used by">
      {n === 0 ? (
        <p className="muted used-none">Not used by any character yet</p>
      ) : (
        <>
          <h3 className="used-head">
            {overflows ? (
              <Tipped as="a" href={allHref} onClick={onShowAll} tip={`Show all ${n} in Characters`} describe>
                {title}
              </Tipped>
            ) : (
              title
            )}
          </h3>
          {data && (
            <UsedByGrid data={data.characters} total={n} allHref={allHref} onOpen={onOpen} onShowAll={onShowAll} label={title} onOverflow={setOverflows} />
          )}
        </>
      )}
    </section>
  )
}
