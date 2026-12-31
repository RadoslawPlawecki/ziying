/* The words that can be read already (suggested_words() in reviews.py): the Dashboard's rows, and the side panel with all of
   them by HSK level, where a word can be taken out of the suggestions (✕), and the hidden ones, to suggest again. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, type Suggested, type SuggestedWord } from '../api'
import { formatNumber } from '../format'
import { hskLabel } from '../hsk'
import { useSettledWidth } from '../layoutMove'
import { MOTION } from '../motion'
import { failed, itemTitle, wordHidden, wordShown } from '../toastText'
import Icon from './Icon'
import RowHanzi from './RowHanzi'
import TipButton, { Tipped } from './TipButton'
import { toastOf, showToast, showUndoToast } from './Toast'

export const NO_WORDS = 'No new words yet. Learn a few more characters.'
/** Every word there is was hidden. */
export const NONE_LEFT = 'You’ve hidden all the words you can read.'
export const NO_MEANING = 'No meaning in the dictionary'

/** A meaning as its separate meanings: split at ";", without what is in brackets, each once. */
export function meaningParts(meaning: string): string[] {
  const seen = new Set<string>()
  return meaning
    .split(';')
    .map((p) =>
      p
        .replace(/\s*\([^()]*\)/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim(),
    )
    .filter((p) => p && !seen.has(p) && (seen.add(p), true))
}

/** As many whole meanings as fit in `lines` lines, never one cut in the middle; when even the first needs more, it wraps
 *  to a second line (`onTwo`: the tile makes room for it). The whole meaning in the tooltip. */
export function FitMeaning({ w, lines, onTwo }: { w: SuggestedWord; lines: 1 | 2; onTwo?: (two: boolean) => void }) {
  const box = useRef<HTMLSpanElement>(null)
  const probe = useRef<HTMLSpanElement>(null)
  const [, width] = useSettledWidth(box)
  const parts = useMemo(() => meaningParts(w.meaning), [w.meaning])
  const [count, setCount] = useState(parts.length)
  useLayoutEffect(() => {
    const p = probe.current
    if (!p || !parts.length) return
    const line = parseFloat(getComputedStyle(p).lineHeight) || 20
    const fits = (n: number) => {
      p.textContent = parts.slice(0, n).join('; ')
      return p.scrollHeight <= line * lines + 1
    }
    let n = parts.length
    while (n > 1 && !fits(n)) n--
    onTwo?.(!fits(n))
    p.textContent = ''
    setCount(n)
  }, [width, parts, lines]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Tipped ref={box} className={`sug-meaning${w.meaning ? '' : ' muted'}`} tip={w.meaning ? itemTitle(w.pinyin, w.meaning) : null} describe>
      {parts.length ? parts.slice(0, Math.max(1, count)).join('; ') : NO_MEANING}
      <span ref={probe} className="sug-probe" aria-hidden="true" />
    </Tipped>
  )
}

/** The tile's words: a row each (the word, the meanings that fit, its HSK level and Add), as high as the tile's height
 *  allows (index.css: --sug-rows, --sug-two). `room`: the rows there is room for. A row is one place, not one word, so when
 *  the words change and a place needs another height, it moves there. */
export function WordLines({ words, room, onAdd, children }: { words: SuggestedWord[]; room: number; onAdd: (w: SuggestedWord) => void; children?: ReactNode }) {
  const [two, setTwo] = useState<Record<string, boolean>>({})
  const texts = words.map((w) => w.text).join(' ')
  const [moving, setMoving] = useState({ texts, on: false })
  if (moving.texts !== texts) setMoving({ texts, on: true })
  useEffect(() => {
    if (!moving.on) return
    const t = window.setTimeout(() => setMoving((m) => ({ ...m, on: false })), MOTION.move + 50)
    return () => window.clearTimeout(t)
  }, [moving])
  const style = { '--sug-rows': room, '--sug-two': words.filter((w) => two[w.text]).length } as React.CSSProperties
  return (
    <ul className={`plain-list sug-list${moving.on ? ' is-moving' : ''}`} style={style}>
      {words.map((w, i) => (
        <li key={i} className={`sug-row${two[w.text] ? ' is-two' : ''}`}>
          <span className="sug-hanzi" lang="zh-CN">
            {w.text}
          </span>
          <FitMeaning w={w} lines={1} onTwo={(is) => setTwo((t) => (!!t[w.text] === is ? t : { ...t, [w.text]: is }))} />
          <span className="sug-hsk">{hskLabel(w.hsk)}</span>
          <span className="sug-actions">
            <AddWord w={w} onAdd={onAdd} />
          </span>
        </li>
      ))}
      {children}
    </ul>
  )
}
export const AddWord = ({ w, onAdd }: { w: SuggestedWord; onAdd: (w: SuggestedWord) => void }) => (
  <button type="button" className="btn small" aria-label={`Add ${w.text}`} aria-haspopup="dialog" onClick={() => onAdd(w)}>
    Add
  </button>
)

/** "Show 3 hidden": the way to the hidden words, in the tile and in the panel's header; nothing while none is hidden. */
export const HiddenLink = ({ n, onOpen }: { n: number; onOpen: () => void }) => (
  <button type="button" className="tile-link sug-hidden-link" onClick={onOpen}>
    Show {formatNumber(n)} hidden
  </button>
)

/** The side panel: every suggested word under its HSK level, or (`hidden`, a view of its own with a back arrow: Peek.tsx)
 *  the words taken out, to suggest again; after the last one it goes back (`onBack`). */
export function SuggestedWords({
  data,
  onAdd,
  onChange,
  hidden: hiddenView = false,
  onBack,
}: {
  data: Suggested
  onAdd: (w: SuggestedWord) => void
  onChange: () => void
  hidden?: boolean
  onBack?: () => void
}) {
  const say = (e: unknown) => {
    showToast({ kind: 'error', text: failed.other((e as Error).message) })
  }
  const set = async (w: SuggestedWord, hidden: boolean) => {
    await api.post('/api/words/suggestions/hidden', { text: w.text, hidden })
    onChange()
  }
  const hide = (w: SuggestedWord) =>
    set(w, true)
      .then(() =>
        showUndoToast(toastOf('word', w.text), wordHidden(w.text), () => {
          set(w, false).catch(say)
        }),
      )
      .catch(say)
  const again = (w: SuggestedWord) =>
    set(w, false)
      .then(() => {
        if (data.hidden.length <= 1) onBack?.() // the last one: back to the list
        showUndoToast(toastOf('word', w.text), wordShown(w.text), () => {
          set(w, true).catch(say)
        })
      })
      .catch(say)
  const levels = useMemo(() => {
    const by = new Map<number, SuggestedWord[]>()
    for (const w of data.words) by.set(w.hsk, [...(by.get(w.hsk) ?? []), w])
    return [...by.entries()]
  }, [data.words])

  if (hiddenView) {
    return (
      <section className="peek-list sug-panel" aria-label="Hidden words">
        <ul className="plain-list sug-list sug-panel-list">
          {data.hidden.map((w) => (
            <li key={w.text} className="sug-row">
              <RowHanzi className="sug-hanzi" text={w.text} />
              <FitMeaning w={w} lines={2} />
              <span className="sug-actions">
                <button
                  type="button"
                  className="btn small"
                  aria-label={`Suggest ${w.text} again`}
                  onClick={() => {
                    void again(w)
                  }}
                >
                  Suggest again
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>
    )
  }
  return (
    <section className="peek-list sug-panel" aria-label="Words">
      {data.words.length === 0 ? (
        <p className="muted">{data.hidden.length ? NONE_LEFT : NO_WORDS}</p>
      ) : (
        levels.map(([level, words]) => (
          <div key={level} className="sug-group" role="group" aria-label={hskLabel(level)}>
            <div className="glist-head sug-head">
              <span className="glist-toggle is-fixed">
                <span className="glist-label">{hskLabel(level)}</span>
                <span className="glist-count">{formatNumber(words.length)}</span>
              </span>
            </div>
            <ul className="plain-list sug-list sug-panel-list">
              {words.map((w) => (
                <li key={w.text} className="sug-row">
                  <RowHanzi className="sug-hanzi" text={w.text} />
                  <FitMeaning w={w} lines={2} />
                  <span className="sug-actions">
                    <AddWord w={w} onAdd={onAdd} />
                    <TipButton
                      className="tool-btn sug-x"
                      aria-label={`Don’t suggest ${w.text}`}
                      tip={`Don’t suggest ${w.text}`}
                      onClick={() => {
                        void hide(w)
                      }}
                    >
                      <Icon name="close" size={14} />
                    </TipButton>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  )
}
