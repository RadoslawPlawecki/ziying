/* The first column of the side panel's lists (index.css --peek-col): room for 3 hanzi at 24 px and the gap, the same for every item,
   so that the meanings beside it never move from one item to another. A longer word is written smaller, on one line. */
import type { CSSProperties } from 'react'

/** The size of a text in the first column: 72 px of hanzi, a little more from 5 on, never under 12 px. */
export function rowHanziSize(text: string): number {
  const n = [...text].filter((c) => /\p{Script=Han}/u.test(c)).length
  return n <= 3 ? 24 : n === 4 ? 18 : n === 5 ? 16 : n === 6 ? 14 : 12
}

export default function RowHanzi({ text, className = 'peek-row-hanzi' }: { text: string; className?: string }) {
  return (
    <span className={className} lang="zh-CN" style={{ '--row-hanzi': `${rowHanziSize(text)}px` } as CSSProperties}>
      {text}
    </span>
  )
}
