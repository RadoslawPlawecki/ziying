// Makes stroke-order GIFs off the page's own thread: one takes about a quarter of a second, and a long list of them is
// made in the background while the app is in use (mediaFill.ts). Asked through strokeGifFor() in media.ts.
import { makeStrokeGif, type StrokeData } from './strokes'

self.onmessage = (e: MessageEvent<{ id: number; data: StrokeData }>) => {
  let bytes: Uint8Array | null = null
  try {
    bytes = makeStrokeGif(e.data.data)
  } catch {
    /* strokes it cannot draw: none */
  }
  self.postMessage({ id: e.data.id, bytes })
}
