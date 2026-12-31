/* Readings as rows of one grid (index.css .reading-list): the character form's Audio card and the New word dialog's dictionary
   entries. A row is one reading: play, pinyin, meaning, and Use or "✓ Chosen" (boxes of one size) where there is something to choose
   from. Play is the reading's recording, in the chosen row the one the character has: the user's own file has its name under the
   meaning. Without a recording play is off and says why. The chosen row looks as every chosen option (index.css .is-chosen). */
import type { ReactNode } from 'react'
import Icon from './Icon'
import TipButton from './TipButton'

/** The rows, on one column grid; `play` off (the New word dialog) leaves out the play column; `choice`: one of several is chosen. */
export function ReadingList({ children, play = true, choice = true, label }: { children: ReactNode; play?: boolean; choice?: boolean; label?: string }) {
  return (
    <div className={play ? 'reading-list' : 'reading-list no-play'} role={choice ? 'radiogroup' : 'group'} aria-label={label}>
      {children}
    </div>
  )
}

/** `why`: what the button says when there is nothing to play. */
function PlayButton({ url, label, why }: { url: string | null; label: string; why: string }) {
  return (
    <TipButton
      className="btn ghost icon-btn play"
      off={!url}
      tip={url ? '' : why}
      describe
      aria-label={label}
      onClick={() => {
        if (url) new Audio(url).play().catch(() => {})
      }}
    >
      <Icon name="play" />
    </TipButton>
  )
}

/** One reading. `audio`: its recording (undefined: no play column); `onUse`: none, no action (a single entry). */
export function ReadingRow({
  pinyin,
  gloss,
  audio,
  why = `There is no recording of ${pinyin}`,
  file,
  chosen,
  onUse,
}: {
  pinyin: string
  gloss: string | null | undefined
  audio?: string | null
  /** why there is nothing to play */
  why?: string
  /** the name of the user's own file, which plays instead */
  file?: string | null
  chosen: boolean
  onUse?: () => void
}) {
  return (
    <div className={chosen && onUse ? 'reading is-chosen' : 'reading'}>
      {audio !== undefined && <PlayButton url={audio} label={file ? `Play ${file}` : `Play ${pinyin}`} why={why} />}
      <span className="reading-pinyin">{pinyin}</span>
      <div className="reading-text">
        {gloss && <p>{gloss}</p>}
        {file && <p className="reading-file">{file}</p>}
      </div>
      {onUse && (
        <span className="reading-action">
          <button
            type="button"
            role="radio"
            aria-checked={chosen}
            className={chosen ? 'reading-box chosen-mark' : 'btn small reading-box'}
            onClick={chosen ? undefined : onUse}
            aria-label={`Use ${pinyin}`}
          >
            {chosen ? (
              <>
                <Icon name="check" size={14} />
                Chosen
              </>
            ) : (
              'Use'
            )}
          </button>
        </span>
      )}
    </div>
  )
}
