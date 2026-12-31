/* The month names under Next N days and over Activity: one rule for both. Full names ("December") when every one of them
   has 8 px to its neighbours; otherwise all of them switch to three letters ("Dec") together, never mixed; and if two of
   those still collide, the one covering less of the chart goes. Worked out again whenever the chart's width changes. */
import { useLayoutEffect, useState, type RefObject } from 'react'

export const MONTH_GAP = 8

export interface MonthMark {
  /** the column it stands over */
  col: number
  name: string
  /** how many columns the month covers in the chart */
  span: number
}

/** The months of a chart's columns (a name over the first column of each, null over the others) as marks. */
export function monthMarks(names: (string | null)[]): MonthMark[] {
  const at = names.flatMap((name, col) => (name ? [{ col, name }] : []))
  return at.map((m, i) => ({ ...m, span: (at[i + 1]?.col ?? names.length) - m.col }))
}

/** Our own three letters, the same as format.ts has them: "Sep", never "Sept". */
const short = (name: string) => name.slice(0, 3)

/** The text over each column. `x`: where a column starts, `width`: how wide a text is, `end`: where the chart ends. */
export function fitMonths(marks: MonthMark[], columns: number, x: (col: number) => number, width: (text: string) => number, end = Infinity): (string | null)[] {
  const out: (string | null)[] = Array.from({ length: columns }, () => null)
  const clash = (a: string, m: MonthMark, n: MonthMark) => x(m.col) + width(a) + MONTH_GAP > x(n.col)
  const full = marks.every((m, i) => (marks[i + 1] ? !clash(m.name, m, marks[i + 1]) : x(m.col) + width(m.name) <= end))
  const left = [...marks]
  if (!full) {
    for (let i = 0; i + 1 < left.length;) {
      if (!clash(short(left[i].name), left[i], left[i + 1])) {
        i++
        continue
      }
      left.splice(left[i].span < left[i + 1].span ? i : i + 1, 1)
      i = Math.max(0, i - 1)
    }
  }
  for (const m of left) out[m.col] = full ? m.name : short(m.name)
  return out
}

/** The widths of the names and their three letters, measured in `box` with the class the chart draws them in. */
function measure(box: HTMLElement, className: string, texts: string[]): Map<string, number> {
  const ruler = document.createElement('span')
  ruler.className = className
  ruler.style.cssText = 'position:absolute;visibility:hidden;width:max-content;white-space:nowrap'
  box.appendChild(ruler)
  const out = new Map(
    texts.map((t) => {
      ruler.textContent = t
      return [t, ruler.getBoundingClientRect().width]
    }),
  )
  ruler.remove()
  return out
}

/** fitMonths() for a chart on screen: `box` holds the names (class `className`), its columns start at x(col). */
export function useMonthAxis(
  box: RefObject<HTMLElement | null>,
  className: string,
  names: (string | null)[],
  x: (col: number) => number,
  end?: number,
): (string | null)[] {
  const [widths, setWidths] = useState<Map<string, number>>(() => new Map())
  const marks = monthMarks(names)
  const key = [...new Set(marks.map((m) => m.name))].sort().join()
  useLayoutEffect(() => {
    let live = true
    const read = () => {
      if (live && box.current && key)
        setWidths(
          measure(
            box.current,
            className,
            key.split(',').flatMap((n) => [n, short(n)]),
          ),
        )
    }
    read()
    document.fonts?.ready.then(read).catch(() => {}) // again once the font is in
    return () => {
      live = false
    }
  }, [key, className, box])
  return fitMonths(marks, names.length, x, (t) => widths.get(t) ?? 0, end)
}
