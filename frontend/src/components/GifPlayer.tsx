import { decompressFrames, parseGIF, type ParsedFrame } from 'gifuct-js'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { prefersReducedMotion } from '../motion'
import { Tipped } from './TipButton'

export interface GifHandle {
  restart: () => void
  stop: () => void
}

/** Plays a GIF on a canvas so it can be restarted from its first frame (Space), played once and
 *  held on its last frame, or looped. Without canvas support it falls back to a plain <img>.
 *  Under reduced motion it starts on its last frame and plays once, only when asked to. */
export default function GifPlayer({
  src,
  file,
  autoplay: wantsAutoplay,
  loop: wantsLoop,
  size = 160,
  label,
  ref,
}: {
  src: string
  /** the GIF itself, when it is not on the server yet: the page may only ask the app for data, not an address of its own (blob:) */
  file?: Blob | null
  autoplay: boolean
  loop: boolean
  size?: number
  label: string
  ref?: Ref<GifHandle>
}) {
  const still = prefersReducedMotion()
  const autoplay = wantsAutoplay && !still
  const loop = wantsLoop && !still
  const canvas = useRef<HTMLCanvasElement>(null)
  const frames = useRef<ParsedFrame[]>([])
  const timer = useRef<number | null>(null)
  const [fallback, setFallback] = useState(false)
  const [dims, setDims] = useState<[number, number]>([size, size])
  const [playing, setPlaying] = useState(false)

  const stop = () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    setPlaying(false)
  }

  const draw = (i: number, ctx: CanvasRenderingContext2D, scratch: HTMLCanvasElement) => {
    const f = frames.current[i]
    if (i === 0) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    const prev = frames.current[i - 1]
    if (prev && prev.disposalType === 2) ctx.clearRect(prev.dims.left, prev.dims.top, prev.dims.width, prev.dims.height)
    scratch.width = f.dims.width
    scratch.height = f.dims.height
    const sctx = scratch.getContext('2d')
    if (!sctx) return
    sctx.putImageData(new ImageData(new Uint8ClampedArray(f.patch), f.dims.width, f.dims.height), 0, 0)
    ctx.drawImage(scratch, f.dims.left, f.dims.top)
  }

  const showLast = () => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !frames.current.length) return
    const scratch = document.createElement('canvas')
    frames.current.forEach((_, i) => draw(i, ctx, scratch))
  }

  const play = () => {
    stop()
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !frames.current.length) return
    const scratch = document.createElement('canvas')
    let i = 0
    setPlaying(true)
    const step = () => {
      draw(i, ctx, scratch)
      const delay = frames.current[i].delay || 100
      i += 1
      if (i < frames.current.length) timer.current = window.setTimeout(step, delay)
      else if (loop) {
        i = 0
        timer.current = window.setTimeout(step, delay)
      } else {
        timer.current = null
        setPlaying(false)
      } // hold the last frame
    }
    step()
  }

  useImperativeHandle(ref, () => ({ restart: play, stop }))

  useEffect(() => {
    let live = true
    frames.current = []
    if (!canvas.current?.getContext?.('2d')) {
      setFallback(true)
      return
    }
    ;(file ? file.arrayBuffer() : fetch(src).then((r) => r.arrayBuffer()))
      .then((buf) => {
        if (!live) return
        const gif = parseGIF(buf)
        frames.current = decompressFrames(gif, true)
        setDims([gif.lsd.width, gif.lsd.height])
        // the canvas is resized by the state change; draw on the next tick
        window.setTimeout(() => {
          if (!live) return
          if (autoplay) play()
          else showLast()
        }, 0)
      })
      .catch(() => live && setFallback(true))
    return () => {
      live = false
      stop()
    }
  }, [src]) // eslint-disable-line react-hooks/exhaustive-deps

  if (fallback) return <img className="gif-tile" src={src} alt={label} width={size} height={size} data-autoplay={autoplay ? 'true' : 'false'} />
  return (
    <Tipped
      as="canvas"
      ref={canvas}
      className="gif-tile"
      width={dims[0]}
      height={dims[1]}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
      data-autoplay={autoplay ? 'true' : 'false'}
      data-playing={playing ? 'true' : 'false'}
      onClick={play}
      tip="Click or press Space to play again"
      describe
    />
  )
}
