import { decompressFrames, parseGIF } from 'gifuct-js'
import { describe, expect, it } from 'vitest'
import { encodeGif, END_MS, framePlan, FRAME_MS, makeStrokeGif, medianLength, STROKE_PAUSE_MS, type StrokeData } from './strokes'

// Made-up stroke data in the hanzi-writer-data shape (not taken from any real character).
const FIXTURE: StrokeData = {
  strokes: ['M 100 500 L 900 500 L 900 560 L 100 560 Z', 'M 470 100 L 530 100 L 530 800 L 470 800 Z', 'M 200 200 L 260 200 L 260 260 L 200 260 Z'],
  medians: [
    [
      [120, 530],
      [880, 530],
    ], // 760 units
    [
      [500, 780],
      [500, 120],
    ], // 660 units
    [
      [210, 230],
      [250, 230],
    ], // 40 units: the minimum of 6 frames applies
  ],
}

/** A stand-in for a 2D canvas: records nothing, returns pixels that change with each frame. */
function fakeCanvas(size: number) {
  let frame = 0
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(target, prop) {
      if (prop === 'getImageData')
        return () => {
          frame += 1
          const data = new Uint8ClampedArray(size * size * 4)
          for (let i = 0; i < data.length; i += 4) {
            const on = (i / 4) % size < frame * 3
            data[i] = on ? 27 : 250
            data[i + 1] = on ? 28 : 248
            data[i + 2] = on ? 31 : 243
            data[i + 3] = 255
          }
          return { data }
        }
      if (prop in target) return target[prop as string]
      return () => {}
    },
    set(target, prop, value) {
      target[prop as string] = value
      return true
    },
  })
  return { canvas: {} as CanvasImageSource, ctx: ctx as unknown as CanvasRenderingContext2D }
}

;(globalThis as Record<string, unknown>).Path2D ??= class {
  d?: string
  constructor(d?: string) {
    this.d = d
  }
}

describe('stroke GIF', () => {
  it('plans one frame per ~60 units of stroke, at least 6, with pauses', () => {
    expect(medianLength(FIXTURE.medians[0])).toBe(760)
    const plan = framePlan(FIXTURE)
    const perStroke = [0, 1, 2].map((s) => plan.filter((f) => f.t > 0 && f.stroke === s).length)
    expect(perStroke).toEqual([13, 11, 6])
    expect(plan.length).toBe(1 + 13 + 11 + 6 + 1)
    expect(plan.filter((f) => f.delay === FRAME_MS + STROKE_PAUSE_MS)).toHaveLength(3)
    expect(plan[plan.length - 1]).toEqual({ stroke: 3, t: 0, delay: END_MS })
  })

  it('encodes a valid GIF from fixture stroke data that plays once', () => {
    const size = 48
    const bytes = makeStrokeGif(FIXTURE, size, fakeCanvas)!
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(new TextDecoder().decode(bytes.slice(0, 6))).toBe('GIF89a')
    expect(bytes[bytes.length - 1]).toBe(0x3b) // trailer
    const gif = parseGIF(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
    expect(gif.lsd.width).toBe(size)
    const frames = decompressFrames(gif, true)
    expect(frames).toHaveLength(framePlan(FIXTURE).length)
    expect(frames[frames.length - 1].delay).toBe(END_MS)
    // loops: gifenc writes the looping (NETSCAPE) block for repeat 0
    expect(new TextDecoder().decode(bytes)).toContain('NETSCAPE2.0')
  })

  it('encodes raw frames with their delays', () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4).fill(200)
    const bytes = encodeGif(
      [
        { rgba, delay: 40 },
        { rgba, delay: 1800 },
      ],
      4,
      4,
    )
    const frames = decompressFrames(parseGIF(bytes.slice().buffer as ArrayBuffer), true)
    expect(frames.map((f) => f.delay)).toEqual([40, 1800])
  })

  it('returns null where canvas is not available', () => {
    expect(makeStrokeGif(FIXTURE, 48, () => null)).toBeNull()
  })
})
