/* Audio and stroke animations, on Import and backup: they are added by themselves (pronounce.py, mediaFill.ts), so this
   lists only what could not be: a character whose syllable has no recording, or whose strokes are not in the data, each
   with a button to add a file of one's own. The character's page and its side panel have the same button (AddFile). */
import { useEffect, useRef, useState } from 'react'
import { focusSetting } from '../focusSetting'
import { plural } from '../format'
import { uploadMedia } from '../media'
import { fillGifs, gifFailed, gifsLeft, heldMissing, loadMissing, type MissingMedia as Missing } from '../mediaFill'
import { failed, fileAdded, itemTitle } from '../toastText'
import { showToast } from './Toast'

type Kind = 'audio' | 'stroke'
const WHAT: Record<Kind, string> = { audio: 'recording', stroke: 'stroke animation' }
export const ADD_FILE = 'Add file…'

/** "Add file…": the user's own recording or stroke GIF for a character, stored at once. `title`: "休 xiū". */
export function AddFile({ id, title, kind, onAdded }: { id: number; title: string; kind: Kind; onAdded: () => void }) {
  const [busy, setBusy] = useState(false)
  const add = async (f: File | undefined) => {
    if (!f || busy) return
    setBusy(true)
    try {
      await uploadMedia(kind, { character_id: id }, f, f.name)
      showToast({ text: fileAdded(WHAT[kind], title) })
      onAdded()
    } catch (e) {
      showToast({ kind: 'error', text: failed.other((e as Error).message) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <label className="btn small file-btn">
      {ADD_FILE}
      <input
        type="file"
        className="sr-only"
        accept={kind === 'audio' ? 'audio/*' : 'image/gif'}
        disabled={busy}
        aria-label={`${ADD_FILE} ${WHAT[kind]} of ${title}`}
        onChange={(e) => {
          void add(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </label>
  )
}

const POLL_MS = 1000

/** `asked`: the global search led here (`#/import?field=media`). */
export default function MissingMedia({ asked }: { asked?: boolean }) {
  const [m, setM] = useState<Missing | null>(heldMissing)
  const load = () =>
    loadMissing()
      .then(setM)
      .catch(() => {})
  useEffect(() => {
    load()
  }, [])
  const box = useRef<HTMLElement>(null)
  const ready = !!m
  useEffect(() => {
    if (asked && ready && box.current) focusSetting(box.current)
  }, [asked, ready])
  const gifs = m ? gifsLeft(m).length : 0
  const busy = !!m && (m.filling > 0 || gifs > 0)
  useEffect(() => {
    if (!busy) return
    if (gifs) void fillGifs()
    const t = window.setTimeout(load, POLL_MS)
    return () => window.clearTimeout(t)
  }, [m]) // eslint-disable-line react-hooks/exhaustive-deps
  const rows = !m
    ? []
    : [
        ...(m.items ?? []).flatMap((i) => [
          ...(i.recording ? [{ ...i, kind: 'audio' as Kind }] : []),
          ...(i.strokes ? [{ ...i, kind: 'stroke' as Kind }] : []),
        ]),
        ...(m.gifs ?? [])
          .filter((g) => g.type === 'character' && gifFailed('character', g.id))
          .map((g) => ({ id: g.id, hanzi: g.glyph, pinyin: null, kind: 'stroke' as Kind })),
      ]
  const absent = m ? ([!m.audio_installed && 'Recordings', !m.strokes_installed && 'Stroke data'].filter(Boolean) as string[]) : []
  const adding = [m?.filling ? plural(m.filling, 'recording') : '', gifs ? plural(gifs, 'stroke animation') : ''].filter(Boolean).join(' and ')
  return (
    <section ref={box} aria-labelledby="sec-media" data-setting="media" className="card-block">
      <h2 id="sec-media">Audio and stroke animations</h2>
      {m && (
        <>
          {adding && <p role="status">Adding {adding}…</p>}
          {absent.length > 0 && (
            <p>
              {absent.join(' and ')} {absent.length === 1 && absent[0] === 'Stroke data' ? 'is' : 'are'}
              {' not downloaded yet. '}
              <a href="#/settings?field=resources">Download resources</a>
            </p>
          )}
          {!busy && !absent.length && !rows.length && <p>Everything is complete</p>}
          {rows.length > 0 && (
            <ul className="plain-list media-list">
              {rows.map((r) => (
                <li key={`${r.kind}${r.id}`}>
                  <a className="media-glyph" lang="zh-CN" href={`#/characters/${r.id}`}>
                    {r.hanzi}
                  </a>
                  <span>{r.pinyin}</span>
                  <span className="muted">has no {WHAT[r.kind]}</span>
                  <AddFile id={r.id} title={itemTitle(r.hanzi, r.pinyin)} kind={r.kind} onAdded={load} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
