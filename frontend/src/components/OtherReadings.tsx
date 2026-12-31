/* A character's readings besides the one it is learned with (readings.py says which count): the section of the panels and the
   character page, the line under a word that reads one of its characters another way, and the note under the Pinyin field of a
   Scene (read) card. */
import { useLayoutEffect, useRef } from 'react'
import type { OtherReading, WordChip } from '../api'
import { useLabels } from '../settings'

/** Each reading, its meaning and a word that uses it; a word of one's own opens (`onWord`, else its page). */
export function OtherReadings({ readings, onWord }: { readings: OtherReading[]; onWord?: (id: number) => void }) {
  return (
    <ul className="plain-list other-readings">
      {readings.map((r) => (
        <li key={r.pinyin}>
          <b>{r.pinyin}</b>
          <span className="muted">{r.meaning}</span>
          {r.word.id === null ? (
            <span className="or-word" lang="zh-CN">
              {r.word.text}
            </span>
          ) : onWord ? (
            <button type="button" className="or-word" lang="zh-CN" onClick={() => onWord(r.word.id!)}>
              {r.word.text}
            </button>
          ) : (
            <a className="or-word" lang="zh-CN" href={`#/words/${r.word.id}`}>
              {r.word.text}
            </a>
          )}
        </li>
      ))}
    </ul>
  )
}

/** The first of the meanings in a keyword: "target; bull's eye" → "target". */
export const firstSense = (keyword: string | null | undefined) => (keyword ?? '').split(';')[0].trim()

/** "好 is read hào here. Your scene has hǎo (good).": a line for each character this word reads another way. */
export function ReadHere({ chars }: { chars: WordChip[] }) {
  const L = useLabels()
  const lines = chars.filter((c, i) => c.other && c.pinyin && chars.findIndex((x) => x.hanzi === c.hanzi && x.reading === c.reading) === i)
  if (!lines.length) return null
  return (
    <div className="read-here">
      {lines.map((c) => (
        <p key={`${c.hanzi}${c.reading}`}>
          <b lang="zh-CN">{c.hanzi}</b> is read <b>{c.reading}</b> here. {c.scene ? `Your ${L.lc('scene')} has` : 'You learned'} <b>{c.pinyin}</b>
          {firstSense(c.keyword) && ` (${firstSense(c.keyword)})`}.
        </p>
      ))}
    </div>
  )
}

/** "hào is another reading, not the one in your scene", opening under the Pinyin field; always there, empty and without height, so
 *  that a screen reader hears it appear. One line in every font: smaller where it does not fit, never under SMALL. */
const SIZE = 14,
  SMALL = 11
export function ReadingNote({ reading, scene }: { reading: string | null; scene: boolean }) {
  const L = useLabels()
  const line = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const p = line.current
    if (!p || !reading) return
    const fit = () => {
      p.style.fontSize = `${SIZE}px`
      if (p.scrollWidth <= p.clientWidth) return
      const size = Math.floor(((SIZE * p.clientWidth) / p.scrollWidth) * 4) / 4
      p.style.fontSize = `${Math.max(SMALL, size)}px`
      p.classList.toggle('may-wrap', size < SMALL)
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [reading, scene])
  return (
    <div className={`reading-note${reading ? ' is-on' : ''}`} role="status">
      <div>
        {reading && (
          <p ref={line}>
            <b>{reading}</b> is another reading, not the one {scene ? `in your ${L.lc('scene')}` : 'you learned'}
          </p>
        )}
      </div>
    </div>
  )
}
