/* An object that is also a character: the line under Glyph and Meaning in the object's dialogs. It suggests the link
   when the glyph is a character's ("日 is also a character (day). Link to it"), and once linked it says where the
   glyph comes from, plays the character's recording and offers to unlink. The form holds the link as character_id;
   it is saved with the form. Nothing is ever linked by itself. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, type GlyphMatches, type LinkedCharacter, type Obj } from '../api'
import Icon from './Icon'
import type { DialogField, DialogValues } from './ItemDialog'

type Patch = (p: Partial<DialogValues>) => void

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

/** The object's fields with the link: the glyph is read-only while it comes from a character. */
export function withLink(fields: DialogField[], o: Obj | null, onUnlink?: () => Promise<void>): DialogField[] {
  return fields.map((f) => {
    if (f.key === 'glyph') {
      return {
        ...f,
        render: (value, set, { values, invalid }) => (
          <input value={value} className={f.className} lang={f.lang} readOnly={!!values.character_id} aria-invalid={invalid || undefined}
                 title={values.character_id ? 'The glyph comes from the character' : undefined} onChange={(e) => set(e.target.value)} />
        ),
      }
    }
    if (f.key === 'meaning') return { ...f, after: ({ values, patch }) => <ObjectLinkLine o={o} values={values} patch={patch} onUnlink={onUnlink} /> }
    return f
  })
}

/** What is sent besides the fields. */
export const linkBody = (v: DialogValues): Record<string, unknown> => (v.character_id ? { character_id: Number(v.character_id) } : {})

function ObjectLinkLine({ o, values, patch, onUnlink }: { o: Obj | null; values: DialogValues; patch: Patch; onUnlink?: () => Promise<void> }) {
  const matches = useGlyphMatches(o?.character ? '' : values.glyph)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const root = useRef<HTMLDivElement>(null)
  // the pressed button goes away: on to the name, the field that is the object's own
  const toName = () => root.current?.parentElement?.querySelector<HTMLElement>('.field-meaning input')?.focus()
  const saved = o?.character ?? null
  const ch: LinkedCharacter | null = saved ?? matches?.character ?? null
  const linked = !!values.character_id && !!ch

  let line: ReactNode = null
  if (linked && asking) {
    line = (
      <>
        <span role="alert">Unlink from the character <span lang="zh-CN" className="glyph">{ch.hanzi}</span>? The object keeps its glyph, its card and the strokes. The recording stays with the character.</span>
        <button type="button" className="btn small" autoFocus onClick={() => { setAsking(false); toName() }}>Cancel</button>
        <button type="button" className="btn small danger" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await onUnlink?.(); toName(); patch({ character_id: '' }); setAsking(false) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
        }}>Unlink</button>
      </>
    )
  } else if (linked) {
    line = (
      <>
        <span>From character <a href={`#/characters/${ch.id}`} lang="zh-CN" className="glyph">{ch.hanzi}</a>{ch.keyword ? ` (${ch.keyword})` : ''}</span>
        {ch.audio_url && (
          <button type="button" className="btn ghost icon-btn small" aria-label={`Play ${ch.hanzi}`} title="Play the character’s recording"
                  onClick={() => { new Audio(ch.audio_url!).play().catch(() => {}) }}><Icon name="play" size={14} /></button>
        )}
        {saved
          ? <button type="button" className="btn small ghost" onClick={() => setAsking(true)}>Unlink from character</button>
          : <button type="button" className="btn small ghost" onClick={() => { toName(); patch({ character_id: '' }) }}>Do not link</button>}
      </>
    )
  } else if (ch && !saved && (!matches?.object || matches.object.id === o?.id)) {
    line = (
      <>
        <span role="status"><span lang="zh-CN" className="glyph">{ch.hanzi}</span> is also a character{ch.keyword ? ` (${ch.keyword})` : ''}.</span>
        <button type="button" className="btn small" onClick={() => {
          toName()
          patch({ character_id: String(ch.id), ...(values.meaning.trim() ? {} : { meaning: ch.keyword ?? '' }) })
        }}>Link to it</button>
      </>
    )
  }
  return line && <div className="dialog-link" ref={root}>{line}{err && <span className="error" role="alert">{err}</span>}</div>
}
