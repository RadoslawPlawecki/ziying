/* Characters with an HSK filter, Missing: the characters of those levels not added yet, as a grid of tiles (hanzi, its main
   reading, what that one means), the most useful first (hsk_missing() in reviews.py). A meaning goes on to a second line, then "…"
   with all of it in the tooltip; a row is as high as its highest tile. A tile opens the side panel (MissingContent in Peek.tsx) and
   keeps the accent border while it is shown there. One tab stop: the arrow keys move between the tiles, Home and End to
   the ends, Enter opens the panel; closing it gives the tile the focus back. */
import { useEffect, useRef, useState } from 'react'
import type { MissingChar } from '../api'
import { hskLabels } from '../hsk'
import { matches } from '../listState'
import TipButton from './TipButton'

/** Whether the tile's meaning ends in "…". */
const isCut = (tile: HTMLElement) => {
  const e = tile.querySelector('.miss-meaning')
  return !!e && e.scrollHeight > e.clientHeight + 1
}

export default function HskMissing({
  missing,
  levels,
  q,
  open,
  onOpen,
}: {
  missing: MissingChar[]
  levels: number[]
  q: string
  /** the character shown in the side panel */
  open: string | null
  onOpen: (hanzi: string) => void
}) {
  const shown = missing.filter((m) => matches(q, [m.hanzi, m.pinyin, m.meaning, m.search]))
  const grid = useRef<HTMLUListElement>(null)
  const [at, setAt] = useState(0)
  const stop = Math.min(at, Math.max(0, shown.length - 1))
  useEffect(() => {
    if (open) {
      const i = shown.findIndex((m) => m.hanzi === open)
      if (i >= 0) setAt(i)
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!missing.length) return <p className="muted miss-none">You have added all {hskLabels(levels)} characters.</p>
  if (!shown.length) return <p className="muted miss-none">No missing characters match this search.</p>
  const tiles = () => [...(grid.current?.querySelectorAll<HTMLButtonElement>('.miss-tile') ?? [])]
  const go = (i: number) => {
    const n = Math.max(0, Math.min(shown.length - 1, i))
    setAt(n)
    tiles()[n]?.focus()
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const all = tiles()
    const top = all[0]?.offsetTop
    const cols = Math.max(1, all.findIndex((t) => t.offsetTop !== top) === -1 ? all.length : all.findIndex((t) => t.offsetTop !== top))
    const to = { ArrowRight: stop + 1, ArrowLeft: stop - 1, ArrowDown: stop + cols, ArrowUp: stop - cols, Home: 0, End: shown.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    go(to)
  }
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the focus is in the parts, the arrow keys move it
    <ul ref={grid} className="plain-list miss-grid" aria-label={`Characters of ${hskLabels(levels)} not added yet`} onKeyDown={onKey}>
      {shown.map((m, i) => (
        <li key={m.hanzi}>
          <TipButton
            className="miss-tile"
            data-hanzi={m.hanzi}
            tabIndex={i === stop ? 0 : -1}
            aria-current={open === m.hanzi || undefined}
            aria-label={[m.hanzi, m.pinyin, m.meaning].filter(Boolean).join(', ')}
            tip={(tile) => (isCut(tile) ? m.meaning : null)}
            onFocus={() => setAt(i)}
            onClick={() => onOpen(m.hanzi)}
          >
            <span className="miss-hanzi" lang="zh-CN">
              {m.hanzi}
            </span>
            {m.pinyin && <span className="miss-pinyin">{m.pinyin}</span>}
            {m.meaning && <span className="miss-meaning">{m.meaning}</span>}
          </TipButton>
        </li>
      ))}
    </ul>
  )
}
