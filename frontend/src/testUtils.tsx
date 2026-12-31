/* Helpers shared by the component tests: settings for the provider and a scripted fetch. */
import { vi } from 'vitest'
import type { SettingsResponse } from './api'
import { DEFAULT_LABELS } from './settings'

export function testSettings(over: Record<string, unknown> = {}): SettingsResponse {
  return {
    settings: {
      scheduler: { name: 'sm2-steps', params: {} },
      new_per_day: 10,
      new_words_per_day: 5,
      word_unlock: 'introduced',
      introduce_lowest_level_first: true,
      labels_preset: 'memory-palace',
      labels: {},
      appearance_mode: 'dark',
      light_theme: 'sky',
      dark_theme: 'focus',
      ui_font: 'source-sans-3',
      scene_font: 'same',
      background_patterns: 'on',
      sidebar_library_open: true,
      day_start_hour: 4,
      mastered_interval_days: 21,
      autoplay_audio: true,
      autoplay_gif: true,
      loop_gif: false,
      rating_sounds: false,
      rating_sound_volume: 40,
      quiz_good_max_mistakes: 0,
      quiz_hard_max_mistakes: 2,
      drawing_mode: 'by_state',
      ...over,
    },
    guest_categories: [
      { id: 1, name: 'Neighbours', guests: 0 },
      { id: 2, name: 'Work', guests: 0 },
    ],
    labels: { preset: 'memory-palace', labels: { ...DEFAULT_LABELS }, presets: {}, preset_titles: {}, keys: Object.keys(DEFAULT_LABELS) },
  }
}

export interface Call {
  method: string
  url: string
  body: any
}
type Handler = (url: string, method: string, body: any) => unknown | Response | undefined

/** fetch answering from `handler` (a value becomes a JSON 200 response; undefined → {}); every call is logged. */
export function mockFetch(handler: Handler): Call[] {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : null
      calls.push({ method, url, body })
      const got = handler(url, method, body)
      const out = got instanceof Promise ? await got : got // a promise: an answer that takes its time
      if (out instanceof Response) return out
      return new Response(JSON.stringify(out ?? {}), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  return calls
}

export const errorResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

export const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms))

/** What each toast on screen says, its two lines joined by " / ". */
export const toastTexts = () => [...document.querySelectorAll('.toast-text')].map((t) => [...t.children].map((l) => l.textContent).join(' / '))
