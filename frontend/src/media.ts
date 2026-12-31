import { api } from './api'
import { loadStrokeData, makeStrokeGif, strokeDataUrl, type StrokeData } from './strokes'

let worker: Worker | null = null
let asked = 0
const waiting = new Map<number, { data: StrokeData; done: (bytes: Uint8Array | null) => void }>()
let noWorker = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined'

/** The GIF's bytes, made in a worker so the page never stands still; on the page itself only without one. */
function gifBytes(data: StrokeData): Promise<Uint8Array | null> {
  if (noWorker) return Promise.resolve(makeStrokeGif(data))
  if (!worker) {
    worker = new Worker(new URL('./strokeWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; bytes: Uint8Array | null }>) => {
      waiting.get(e.data.id)?.done(e.data.bytes)
      waiting.delete(e.data.id)
    }
    worker.onerror = () => {
      // it could not start: what was asked of it is made here
      noWorker = true
      for (const w of waiting.values()) w.done(makeStrokeGif(w.data))
      waiting.clear()
    }
  }
  const id = ++asked
  return new Promise((done) => {
    waiting.set(id, { data, done })
    worker!.postMessage({ id, data })
  })
}

/** Make the stroke-order GIF of a glyph from the local stroke data; null when there is none. */
export async function strokeGifFor(glyph: string, url: string | null = strokeDataUrl(glyph)): Promise<Blob | null> {
  const data = await loadStrokeData(url)
  if (!data) return null
  const bytes = await gifBytes(data)
  return bytes ? new Blob([bytes as BlobPart], { type: 'image/gif' }) : null
}

export async function uploadMedia(kind: 'audio' | 'stroke' | 'sketch', owner: { character_id?: number; object_id?: number }, file: Blob, name: string) {
  const fd = new FormData()
  fd.append('file', file, name)
  fd.append('kind', kind)
  if (kind === 'audio') fd.append('label', name) // as the user called it: the server keeps file names ASCII
  if (owner.character_id != null) fd.append('character_id', String(owner.character_id))
  if (owner.object_id != null) fd.append('object_id', String(owner.object_id))
  return api.post<any>('/api/media', fd)
}

/** A safe file name for a glyph's GIF: the code point, since the server keeps names ASCII. */
export const gifName = (glyph: string) => `${[...glyph].map((c) => c.codePointAt(0)!.toString(16)).join('-')}.gif`
