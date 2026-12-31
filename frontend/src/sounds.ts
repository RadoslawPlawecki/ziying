/* Rating sounds: a short, quiet tone when a card is rated, synthesised with the Web Audio API (no audio files).
   The pitch rises from Incorrect to Too easy; Incorrect is a soft two-note fall. Each note has a soft attack
   and release, so it never clicks. Nothing plays while the window is hidden. */
import type { Rating } from './api'

export interface Note {
  freq: number
  ms: number
}

/** The notes of each rating: 80–150 ms in all. */
export const RATING_TONES: Record<Rating, Note[]> = {
  1: [
    { freq: 262, ms: 70 },
    { freq: 196, ms: 80 },
  ], // C4 → G3, a low soft fall
  2: [{ freq: 294, ms: 110 }], // D4, low
  3: [{ freq: 440, ms: 110 }], // A4, mid
  4: [{ freq: 659, ms: 110 }], // E5, high
}

/** Peak gain at 100 %: a sine at this level is quiet next to the character recordings. */
export const MAX_GAIN = 0.22
const ATTACK = 0.012 // s
const SILENT = 0.0001 // exponential ramps cannot reach 0

type Ctx = AudioContext
let ctx: Ctx | null = null

function context(): Ctx | null {
  if (ctx) return ctx
  const AC: typeof AudioContext | undefined = (window as any).AudioContext ?? (window as any).webkitAudioContext
  if (!AC) return null
  try {
    ctx = new AC()
  } catch {
    return null
  }
  return ctx
}

/** For tests: forget the shared context. */
export function resetAudioContext() {
  ctx = null
}

export interface SoundSettings {
  enabled: boolean
  volume: number
}

/** Play the tone of a rating. Returns false when nothing was played (off, silent, hidden window, no Web Audio). */
export function playRatingSound(rating: Rating, { enabled, volume }: SoundSettings): boolean {
  if (!enabled || volume <= 0) return false
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return false
  const ac = context()
  if (!ac) return false
  try {
    if (ac.state === 'suspended') void ac.resume?.()
    const peak = (MAX_GAIN * Math.min(100, volume)) / 100
    let t = ac.currentTime + 0.005
    for (const note of RATING_TONES[rating]) {
      const end = t + note.ms / 1000
      const osc = ac.createOscillator()
      const gain = ac.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(note.freq, t)
      gain.gain.setValueAtTime(SILENT, t)
      gain.gain.exponentialRampToValueAtTime(peak, t + ATTACK)
      gain.gain.exponentialRampToValueAtTime(SILENT, end)
      osc.connect(gain)
      gain.connect(ac.destination)
      osc.start(t)
      osc.stop(end + 0.02)
      t = end
    }
    return true
  } catch {
    return false // a sound must never get in the way of rating
  }
}
