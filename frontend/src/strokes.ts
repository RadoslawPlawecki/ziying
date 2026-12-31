// Stroke-order GIFs, made in the browser from the local stroke data (hanzi-writer-data format):
// `strokes` are SVG paths and `medians` centre-line points on a 1024 x 1024 grid with the Y axis
// flipped, i.e. drawn with translate(0, 900) scale(1, -1).
//
// Each frame shows a 米字格 grid, every stroke in light grey, the finished strokes dark and the
// current stroke in red, revealed by a mask: a polyline along its median, about 150 units wide,
// with round caps and a dash array of `L*t, L+200`. Timing: one frame per ~60 units of stroke
// length (at least 6), 40 ms per frame, a 250 ms pause after each stroke and 1.8 s at the end.
//
// The GIF uses a theme-neutral paper background rather than transparency: GIF transparency is
// 1-bit, so anti-aliased edges would show a fringe on one of the two themes. The tile reads as
// a piece of paper in both light and dark themes.
import { applyPalette, GIFEncoder, quantize } from 'gifenc'
import { GIF_PALETTE, rgbCss } from './theme/themes'

export interface StrokeData {
  strokes: string[]
  medians: number[][][]
}

/** The GIF's own fixed colours (theme/themes.ts): a stored file does not follow the theme. */
export const GIF_COLOURS = GIF_PALETTE

export const FRAME_MS = 40
export const STROKE_PAUSE_MS = 250
export const END_MS = 1800
export const UNITS_PER_FRAME = 60
export const MIN_FRAMES = 6

export function medianLength(points: number[][]): number {
  let l = 0
  for (let i = 1; i < points.length; i++) l += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  return l
}

export interface Frame {
  stroke: number
  t: number
  delay: number
}

/** The frames of the animation: one blank-ish start frame, the partial strokes, then the end frame. */
export function framePlan(data: StrokeData): Frame[] {
  const frames: Frame[] = [{ stroke: 0, t: 0, delay: FRAME_MS * 5 }]
  data.medians.forEach((m, i) => {
    const n = Math.max(MIN_FRAMES, Math.round(medianLength(m) / UNITS_PER_FRAME))
    for (let k = 1; k <= n; k++) frames.push({ stroke: i, t: k / n, delay: FRAME_MS + (k === n ? STROKE_PAUSE_MS : 0) })
  })
  frames.push({ stroke: data.strokes.length, t: 0, delay: END_MS })
  return frames
}

function drawGrid(ctx: CanvasRenderingContext2D, size: number) {
  ctx.save()
  ctx.strokeStyle = rgbCss(GIF_COLOURS.grid)
  ctx.lineWidth = Math.max(1, size / 300)
  ctx.setLineDash([size / 50, size / 50])
  const lines = [
    [0, size / 2, size, size / 2],
    [size / 2, 0, size / 2, size],
    [0, 0, size, size],
    [size, 0, 0, size],
  ]
  for (const [a, b, c, d] of lines) {
    ctx.beginPath()
    ctx.moveTo(a, b)
    ctx.lineTo(c, d)
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.strokeRect(0.5, 0.5, size - 1, size - 1)
  ctx.restore()
}

type Ctx2D = CanvasRenderingContext2D
type MakeCanvas = (size: number) => { canvas: CanvasImageSource; ctx: Ctx2D } | null

const defaultCanvas: MakeCanvas = (size) => {
  if (typeof document === 'undefined') {
    // in strokeWorker.ts
    if (typeof OffscreenCanvas === 'undefined') return null
    const canvas = new OffscreenCanvas(size, size)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    return ctx ? { canvas, ctx: ctx as unknown as Ctx2D } : null
  }
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  return ctx ? { canvas, ctx } : null
}

const glyphTransform = (ctx: Ctx2D, size: number) => {
  const s = size / 1024
  ctx.setTransform(s, 0, 0, -s, 0, 900 * s)
}

/** Draw one frame of the plan onto ctx. `mask` is a scratch canvas of the same size. */
export function drawFrame(ctx: Ctx2D, mask: { canvas: CanvasImageSource; ctx: Ctx2D }, data: StrokeData, f: Frame, size: number) {
  const paths = data.strokes.map((d) => new Path2D(d))
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = rgbCss(GIF_COLOURS.paper)
  ctx.fillRect(0, 0, size, size)
  drawGrid(ctx, size)
  glyphTransform(ctx, size)
  paths.forEach((p, i) => {
    ctx.fillStyle = rgbCss(i < f.stroke ? GIF_COLOURS.done : GIF_COLOURS.outline)
    ctx.fill(p)
  })
  if (f.stroke < paths.length && f.t > 0) {
    const m = mask.ctx
    m.setTransform(1, 0, 0, 1, 0, 0)
    m.globalCompositeOperation = 'source-over'
    m.clearRect(0, 0, size, size)
    glyphTransform(m, size)
    m.fillStyle = rgbCss(GIF_COLOURS.current)
    m.fill(paths[f.stroke])
    m.globalCompositeOperation = 'destination-in'
    const pts = data.medians[f.stroke]
    const len = medianLength(pts)
    m.lineWidth = 150
    m.lineCap = 'round'
    m.lineJoin = 'round'
    m.setLineDash([len * f.t, len + 200])
    m.beginPath()
    m.moveTo(pts[0][0], pts[0][1])
    for (const [x, y] of pts.slice(1)) m.lineTo(x, y)
    m.strokeStyle = rgbCss(GIF_COLOURS.mask)
    m.stroke()
    m.setLineDash([])
    m.globalCompositeOperation = 'source-over'
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(mask.canvas, 0, 0)
  }
}

/** Encode RGBA frames as a looping GIF (Ziying's own player can still play it once: Settings). */
export function encodeGif(frames: { rgba: Uint8ClampedArray | Uint8Array; delay: number }[], width: number, height: number): Uint8Array {
  const gif = GIFEncoder()
  for (const f of frames) {
    const palette = quantize(f.rgba, 64)
    gif.writeFrame(applyPalette(f.rgba, palette), width, height, { palette, delay: f.delay, repeat: 0 }) // 0 = loop forever, also outside Ziying
  }
  gif.finish()
  return gif.bytes()
}

/** The stroke-order GIF of a glyph, or null where canvas is not available. */
export function makeStrokeGif(data: StrokeData, size = 300, makeCanvas: MakeCanvas = defaultCanvas): Uint8Array | null {
  const main = makeCanvas(size)
  const mask = makeCanvas(size)
  if (!main || !mask) return null
  const frames = framePlan(data).map((f) => {
    drawFrame(main.ctx, mask, data, f, size)
    return { rgba: main.ctx.getImageData(0, 0, size, size).data, delay: f.delay }
  })
  return encodeGif(frames, size, size)
}

/** Fetch local stroke data (installed by `ziying setup`); null when there is none. */
export async function loadStrokeData(url: string | null): Promise<StrokeData | null> {
  if (!url) return null
  try {
    const r = await fetch(url)
    if (!r.ok) return null
    const j = await r.json()
    return Array.isArray(j.strokes) && Array.isArray(j.medians) ? j : null
  } catch {
    return null
  }
}

export const strokeDataUrl = (glyph: string) => `/resources/strokes/${encodeURIComponent(glyph)}.json`
