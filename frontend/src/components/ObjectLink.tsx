/* A character that is also an object. The server links the two when they have the same glyph (link_same_glyph() in
   content.py), except a pair unlinked by hand. The character's form says "Also an object: Sun", the object's dialog "Also
   a character: 日 (day)", each a row with a link to the other one and an Unlink button; there the glyph is read-only
   (it comes from the character). */
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { api, type GlyphMatches, type Obj } from '../api'
import { failed, objectUnlinked } from '../toastText'
import type { DialogField } from './ItemDialog'
import { showToast, showUndoToast, toastOf } from './Toast'
import TipButton, { TipInput } from './TipButton'

const LOOKUP_DELAY_MS = 200

/** What already has this glyph: a character, an object or neither (null while it is not known). */
export function useGlyphMatches(glyph: string): GlyphMatches | null {
  const [found, setFound] = useState<{ glyph: string; m: GlyphMatches } | null>(null)
  const one = [...glyph.trim()].length === 1 ? glyph.trim() : ''
  useEffect(() => {
    if (!one) return
    let live = true
    const t = window.setTimeout(() => {
      api
        .get<GlyphMatches>(`/api/glyph?glyph=${encodeURIComponent(one)}`)
        .then((m) => {
          if (live) setFound({ glyph: one, m })
        })
        .catch(() => {})
    }, LOOKUP_DELAY_MS)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [one])
  return one && found?.glyph === one ? found.m : null
}

const say = (e: unknown) => showToast({ kind: 'error', text: failed.other((e as Error).message) })

/** The row of a link: what the item also is, and Unlink, at once with Undo. Both keep their name, notes and cards; the
 *  server answers the link as it was, and Undo sends that back. */
export function LinkRow({
  objectId,
  glyph,
  name,
  children,
  onChange,
}: {
  objectId: number
  /** the character and the object's name, for the toast */ glyph: string
  name: string
  children: ReactNode
  onChange: (linked: boolean) => void
}) {
  const row = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const byKey = useRef(false)
  // the button goes with the row: the keyboard goes on from the checkbox that took its place, or from the dialog (no text field: Ctrl+Z is Undo here)
  useEffect(() => {
    const form = row.current?.parentElement
    return () => {
      if (byKey.current && form) (form.querySelector<HTMLElement>('.check input') ?? form.closest<HTMLElement>('[aria-modal]'))?.focus({ preventScroll: true })
    }
  }, [])
  const unlink = async (e: MouseEvent) => {
    byKey.current = e.detail === 0 // Enter or Space
    if (busy) return
    setBusy(true)
    try {
      const was = await api.post<{ character_id: number; stroke_gif_path: string | null }>(`/api/content/objects/${objectId}/unlink`)
      showUndoToast(toastOf('link', objectId), objectUnlinked(glyph, name), () => {
        api
          .post(`/api/content/objects/${objectId}/relink`, was)
          .then(() => onChange(true))
          .catch(say)
      })
      onChange(false)
    } catch (x) {
      say(x)
      setBusy(false)
      byKey.current = false
    }
  }
  return (
    <div className="link-row" ref={row}>
      <span>{children}</span>
      <TipButton className="btn small" describe tip="Keep both, but stop sharing the strokes" onClick={unlink}>
        Unlink
      </TipButton>
    </div>
  )
}

/** The glyph of a linked object. Undo of Unlink puts it back when another one was typed meanwhile. */
function LinkedGlyph({ glyph, value, set, field }: { glyph: string; value: string; set: (v: string) => void; field: DialogField }) {
  useEffect(() => {
    if (value !== glyph) set(glyph)
  })
  return <TipInput value={glyph} className={field.className} lang={field.lang} readOnly tip="The glyph comes from the character" />
}

/** The object's fields: the glyph is read-only while it comes from a character, and the row under the name says which. */
export function withLink(fields: DialogField[], o: Obj, onChange: (linked: boolean) => void): DialogField[] {
  const ch = o.character ?? null
  if (!ch) return fields
  return fields.map((f) => {
    if (f.key === 'glyph') {
      return {
        ...f,
        render: (value, set) => <LinkedGlyph glyph={o.glyph} value={value} set={set} field={f} />,
      }
    }
    if (f.key === 'meaning') {
      return {
        ...f,
        after: () => (
          <LinkRow objectId={o.id} glyph={o.glyph} name={o.meaning ?? o.glyph} onChange={onChange}>
            {'Also a character: '}
            <a href={`#/characters/${ch.id}`} lang="zh-CN" className="glyph">
              {ch.hanzi}
            </a>
            {ch.keyword ? ` (${ch.keyword})` : ''}
          </LinkRow>
        ),
      }
    }
    return f
  })
}
