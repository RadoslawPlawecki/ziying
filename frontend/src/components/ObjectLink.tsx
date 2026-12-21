/* An object that is also a character: the line under Glyph and Meaning in the object's dialogs. The dialogs never link
   or unlink: that is the character form's "Also use as an object" alone. A linked object's dialog says so, "Also a
   character: 日" with a link to the character, and its glyph is read-only (it comes from the character). */
import { useEffect, useState } from 'react'
import { api, type GlyphMatches, type Obj } from '../api'
import type { DialogField } from './ItemDialog'

const LOOKUP_DELAY_MS = 200

/** What already has this glyph: a character, an object or neither (null while it is not known). */
export function useGlyphMatches(glyph: string): GlyphMatches | null {
  const [found, setFound] = useState<{ glyph: string; m: GlyphMatches } | null>(null)
  const one = [...glyph.trim()].length === 1 ? glyph.trim() : ''
  useEffect(() => {
    if (!one) return
    let live = true
    const t = window.setTimeout(() => {
      api.get<GlyphMatches>(`/api/glyph?glyph=${encodeURIComponent(one)}`).then((m) => { if (live) setFound({ glyph: one, m }) }).catch(() => {})
    }, LOOKUP_DELAY_MS)
    return () => { live = false; window.clearTimeout(t) }
  }, [one])
  return one && found?.glyph === one ? found.m : null
}

/** The object's fields: the glyph is read-only while it comes from a character, and the line under the name says which. */
export function withLink(fields: DialogField[], o: Obj | null): DialogField[] {
  const ch = o?.character ?? null
  if (!ch) return fields
  return fields.map((f) => {
    if (f.key === 'glyph') {
      return {
        ...f,
        render: (value) => (
          <input value={value} className={f.className} lang={f.lang} readOnly title="The glyph comes from the character" />
        ),
      }
    }
    if (f.key === 'meaning') {
      return {
        ...f,
        after: () => (
          <div className="dialog-link">
            <span>Also a character: <a href={`#/characters/${ch.id}`} lang="zh-CN" className="glyph">{ch.hanzi}</a>{ch.keyword ? ` (${ch.keyword})` : ''}</span>
          </div>
        ),
      }
    }
    return f
  })
}
