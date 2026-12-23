/* Readings as rows of one grid (index.css .reading-list): the character form's Audio card and the New word
   dialog's dictionary entries. Each row two lines, as high as its content: line 1 play | pinyin | text | action
   (Use, or "✓ Chosen", the selected state: a box of the same size, not a button); line 2 the meaning across the
   row, up to 3 lines, whole in its title only when cut. The chosen row has a border. A recording is a row of the
   same grid: play, "tǐ recording", its state in the action column. */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import Icon from './Icon'

/** The rows, on one column grid; `play` off (the New word dialog) leaves out the play column. */
export function ReadingList({ children, play = true, label }: { children: ReactNode; play?: boolean; label?: string }) {
  return <div className={play ? 'reading-list' : 'reading-list no-play'} role="group" aria-label={label}>{children}</div>
}

export function PlayButton({ url, label }: { url: string | null; label: string }) {
  if (!url) return <button type="button" className="btn ghost icon-btn play" disabled aria-label="No recording" title="No recording"><Icon name="play" /></button>
  return (
    <button type="button" className="btn ghost icon-btn play" aria-label={label} onClick={() => { new Audio(url).play().catch(() => {}) }}><Icon name="play" /></button>
  )
}

/** A reading's meaning across its row, up to 3 lines; its whole text in a tooltip only when it is longer. */
export function Gloss({ text }: { text: string | null | undefined }) {
  const el = useRef<HTMLParagraphElement>(null)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const e = el.current
    if (!e) return
    const check = () => setCut(e.scrollHeight > e.clientHeight + 1)
    check()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    watch?.observe(e)
    return () => watch?.disconnect()
  }, [text])
  return text ? <p ref={el} className="reading-gloss" title={cut ? text : undefined}>{text}</p> : null
}

/** One reading. `audio`: its recording (undefined: no play column); `onUse`: none, no action (a single entry). */
export function ReadingRow({ pinyin, gloss, audio, chosen, onUse }: {
  pinyin: string
  gloss: string | null | undefined
  audio?: string | null
  chosen: boolean
  onUse?: () => void
}) {
  return (
    <div className={chosen ? 'reading chosen' : 'reading'}>
      {audio !== undefined && <PlayButton url={audio} label={`Play ${pinyin}`} />}
      <span className="reading-pinyin">{pinyin}</span>
      {onUse && (
        <span className="reading-action">
          {chosen
            ? <span className="reading-box reading-chosen"><Icon name="check" size={14} /><span aria-hidden="true">Chosen</span><span className="sr-only">Chosen reading</span></span>
            : <button type="button" className="btn small reading-box" onClick={onUse} aria-label={`Use ${pinyin}`}>Use</button>}
        </span>
      )}
      <Gloss text={gloss} />
    </div>
  )
}

/** The attached recording as a row: play, "tǐ recording" (or "Your file"), its state in the action column. */
export function RecordingRow({ url, pinyin, text, state, title }: {
  url: string | null
  pinyin: string
  text: string
  state: string
  title?: string
}) {
  return (
    <div className="reading recording" title={title}>
      {url ? <PlayButton url={url} label="Play the attached audio" /> : <span className="play-room" />}
      <span className="reading-pinyin">{pinyin}</span>
      <span className="reading-text">{text}</span>
      <span className="reading-action reading-state muted">{state}</span>
    </div>
  )
}
