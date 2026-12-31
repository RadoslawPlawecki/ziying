/* An object's edit dialog, its stroke order on the right: opened by its row in the library and by its row in a day's panel
   (DayPanel.tsx). StrokePreview is the same column of the New object dialog. */
import { useEffect, useRef, useState } from 'react'
import { mediaUrl, type Obj } from '../api'
import { fillGifs } from '../mediaFill'
import { gifName, strokeGifFor, uploadMedia } from '../media'
import { useLabels } from '../settings'
import { loadStrokeData, strokeDataUrl } from '../strokes'
import { itemTitle } from '../toastText'
import { GlyphSlot } from './CardLayout'
import { ownCard } from './CardRows'
import { LEVEL_AND_NOTES } from './dialogFields'
import type { GifHandle } from './GifPlayer'
import type { ItemDialogProps } from './GuestDialog'
import Icon from './Icon'
import ItemDialog, { type DialogField } from './ItemDialog'
import { withLink } from './ObjectLink'
import TipButton from './TipButton'

/** The fields of an object, editing and new. */
export const OBJECT_FIELDS: DialogField[] = [
  { key: 'glyph', label: 'Glyph', required: true, className: 'glyph', lang: 'zh-CN', narrow: true },
  { key: 'meaning', label: 'Meaning', required: true },
  ...LEVEL_AND_NOTES,
]

export default function ObjectDialog({ o: given, ...on }: ItemDialogProps & { o: Obj }) {
  const L = useLabels()
  const [link, setLink] = useState({ character: given.character ?? null, on: true }) // Unlink and its Undo, before the list has loaded again
  const o = { ...given, character: link.on ? (given.character ?? link.character) : null }
  const [busy, setBusy] = useState(false)
  const [noData, setNoData] = useState(false) // tried, and there are no strokes for it
  const makeGif = async () => {
    setBusy(true)
    try {
      const blob = await strokeGifFor(o.glyph)
      if (!blob) setNoData(true)
      else {
        await uploadMedia('stroke', { object_id: o.id }, blob, gifName(o.glyph))
        on.onSaved()
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <ItemDialog
      entity="objects"
      id={o.id}
      title={`${L.lc('object')} ${o.glyph}`}
      keyText={o.glyph}
      named={(v) => itemTitle(v.glyph, v.meaning)}
      suspended={!!o.card_suspended}
      heading={
        <>
          Edit {L.lc('object')}{' '}
          <span className="title-glyph" lang="zh-CN">
            {o.glyph}
          </span>
        </>
      }
      usedBy={o.used_by ?? 0}
      usedHref={`#/library/characters?object_id=${o.id}`}
      {...on}
      onSaved={() => {
        if (!o.character) void fillGifs()
        return on.onSaved()
      }}
      initial={{ glyph: o.glyph, meaning: o.meaning ?? '', level: o.level != null ? String(o.level) : '', notes: o.notes ?? '' }}
      cards={ownCard('object', o)}
      fields={withLink(OBJECT_FIELDS, o, (linked) => {
        setLink((l) => ({ ...l, on: linked }))
        on.onSaved()
      })}
      deleteNote={
        o.character && (
          <>
            The character <span lang="zh-CN">{o.character.hanzi}</span> stays as it is.
          </>
        )
      }
      visual={(v) =>
        v.glyph.trim() === o.glyph ? (
          <ObjectStrokes o={o} none={o.has_stroke_data === false || noData} busy={busy} onMakeGif={makeGif} />
        ) : (
          <StrokePreview glyph={v.glyph.trim()} />
        )
      }
    />
  )
}

const PREVIEW_DELAY_MS = 200

/** The strokes of a glyph while it is typed (a new object, or another glyph for this one), from the local stroke
 *  data: the live animation with Replay, or a line saying why there is none. The GIF is made on saving. */
export function StrokePreview({ glyph }: { glyph: string }) {
  const strokes = useRef<GifHandle>(null)
  // the glyph that was looked up last, and whether it has strokes
  const [found, setFound] = useState<{ glyph: string; has: boolean } | null>(null)
  useEffect(() => {
    if (!glyph) return
    let live = true
    const t = window.setTimeout(() => {
      loadStrokeData(strokeDataUrl(glyph)).then((d) => {
        if (live) setFound({ glyph, has: !!d?.strokes.length })
      })
    }, PREVIEW_DELAY_MS)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [glyph])
  const known = found?.glyph === glyph ? found : null
  return (
    <div className="dialog-visual">
      <div className="dialog-visual-box" aria-live="polite">
        {known?.has ? (
          <>
            <GlyphSlot key={glyph} glyph={glyph} mode="animate" size={VISUAL_SIZE} ref={strokes} />
            <ReplayButton onClick={() => strokes.current?.restart()} />
          </>
        ) : (
          <p className="dialog-visual-none">{!glyph ? 'Type a glyph to see its strokes' : known ? 'No stroke data for this glyph' : ''}</p>
        )}
      </div>
    </div>
  )
}

/** The strokes in the dialog's 200 x 156 box. */
const VISUAL_SIZE = 154

function ReplayButton({ onClick }: { onClick: () => void }) {
  return (
    <TipButton className="btn ghost icon-btn dialog-replay" onClick={onClick} aria-label="Replay the stroke order" tip="Replay">
      <Icon name="replay" size={14} />
    </TipButton>
  )
}

/** The dialog's right column: the stroke order on the paper background, Replay in its corner, and what can be
 *  done about a missing GIF. */
function ObjectStrokes({ o, none, busy, onMakeGif }: { o: Obj; none: boolean; busy: boolean; onMakeGif: () => void }) {
  const strokes = useRef<GifHandle>(null)
  return (
    <div className="dialog-visual">
      <div className="dialog-visual-box">
        <GlyphSlot key={o.id} glyph={o.glyph} mode="animate" size={VISUAL_SIZE} ref={strokes} gif={o.stroke_gif_path ? mediaUrl(o.stroke_gif_path) : null} />
        <ReplayButton onClick={() => strokes.current?.restart()} />
      </div>
      {!o.stroke_gif_path &&
        (none || o.has_stroke_data === null ? (
          <span className="muted tiny">
            {o.has_stroke_data === null ? 'Stroke data is not installed (Settings → Resources).' : `No stroke data for ${o.glyph}, so no GIF can be made.`}
          </span>
        ) : (
          <button type="button" className="btn small" disabled={busy} onClick={onMakeGif}>
            Make the stroke GIF
          </button>
        ))}
    </div>
  )
}
