/* The stroke GIFs still missing: made in the browser from the stroke data, one after another in the background, after the
   app has started, after an import and after the resources were downloaded. The recordings are the server's part
   (pronounce.py: on saving, on importing, and FILL once for what was there before). Each GIF is stored as soon as it is
   made, so an interrupted run goes on with the rest at the next start. It waits while a review is open. */
import { api, peek } from './api'
import { gifName, strokeGifFor, uploadMedia } from './media'

export interface MissingGif {
  type: 'character' | 'object'
  id: number
  glyph: string
}
/** GET /api/missing-media: `items`, what the app cannot complete by itself; `filling`, the recordings on their way. */
export interface MissingMedia {
  audio_installed: boolean
  strokes_installed: boolean
  filling: number
  gifs: MissingGif[]
  items: { id: number; hanzi: string; pinyin: string | null; recording: boolean; strokes: boolean }[]
}
export const MISSING_URL = '/api/missing-media'
export const loadMissing = () => api.get<MissingMedia>(MISSING_URL)
/** The last answer, if there is one. */
export const heldMissing = () => peek<MissingMedia>(MISSING_URL)

const START_MS = 3000
const PAUSE_MS = 60
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const reviewing = () => window.location.hash.startsWith('#/review')

let running: Promise<void> | null = null
const cannot = new Set<string>()
const keyOf = (g: MissingGif) => `${g.type}${g.id}`
/** Strokes it could not make a GIF of (this time): they are shown as missing, not tried again until the next start. */
export const gifFailed = (type: MissingGif['type'], id: number) => cannot.has(`${type}${id}`)
export const gifsLeft = (m: MissingMedia) => (m.gifs ?? []).filter((g) => !cannot.has(keyOf(g)))

async function run() {
  for (const g of gifsLeft(await loadMissing())) {
    while (reviewing()) await wait(1000)
    try {
      const blob = await strokeGifFor(g.glyph)
      if (blob) await uploadMedia('stroke', g.type === 'character' ? { character_id: g.id } : { object_id: g.id }, blob, gifName(g.glyph))
      else cannot.add(keyOf(g))
    } catch {
      cannot.add(keyOf(g))
    }
    await wait(PAUSE_MS) // between two of them the page gets its turn
  }
}

/** Make the missing GIFs, unless that is already under way. */
export function fillGifs(): Promise<void> {
  running ??= run()
    .catch(() => {})
    .finally(() => {
      running = null
    })
  return running
}

/** Once after the app has started. Returns what cancels it. */
export function fillGifsSoon(): () => void {
  const t = window.setTimeout(() => {
    void fillGifs()
  }, START_MS)
  return () => window.clearTimeout(t)
}
