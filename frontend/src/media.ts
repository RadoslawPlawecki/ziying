import { api } from './api'
import { loadStrokeData, makeStrokeGif, strokeDataUrl } from './strokes'

/** Make the stroke-order GIF of a glyph from the local stroke data; null when there is none. */
export async function strokeGifFor(glyph: string, url: string | null = strokeDataUrl(glyph)): Promise<Blob | null> {
  const data = await loadStrokeData(url)
  if (!data) return null
  const bytes = makeStrokeGif(data)
  return bytes ? new Blob([bytes as BlobPart], { type: 'image/gif' }) : null
}

export async function uploadMedia(kind: 'audio' | 'stroke' | 'sketch', owner: { character_id?: number; object_id?: number }, file: Blob, name: string) {
  const fd = new FormData()
  fd.append('file', file, name)
  fd.append('kind', kind)
  if (owner.character_id != null) fd.append('character_id', String(owner.character_id))
  if (owner.object_id != null) fd.append('object_id', String(owner.object_id))
  return api.post<any>('/api/media', fd)
}

/** A safe file name for a glyph's GIF: the code point, since the server keeps names ASCII. */
export const gifName = (glyph: string) => `${[...glyph].map((c) => c.codePointAt(0)!.toString(16)).join('-')}.gif`
