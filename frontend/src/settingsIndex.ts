/* Every setting by its name, for the global search ("lapse" opens Settings at Lapse multiplier) and for Settings'
   sections (a phone shows one section a page, opened from pages/More.tsx). The Settings page marks each field with `data-setting` = its id;
   `#/settings?field=<id>` opens its section, scrolls it into view and focuses it. */
import type { AppSettings } from './api'
import type { Labels } from './settings'

export type SettingsSection = 'appearance' | 'vocabulary' | 'categories' | 'review' | 'sound' | 'scheduler' | 'resources' | 'reset'

/** The sections, in the page's order, named as their headings. */
export const settingsSections = (L: Labels): { id: SettingsSection; label: string }[] => [
  { id: 'appearance', label: 'Appearance' },
  { id: 'vocabulary', label: 'Vocabulary' },
  { id: 'categories', label: `${L.t('guest')} categories` },
  { id: 'review', label: 'Review and playback' },
  { id: 'sound', label: 'Sound' },
  { id: 'scheduler', label: 'Scheduler' },
  { id: 'resources', label: 'Resources' },
  { id: 'reset', label: 'Reset progress' },
]

export const NUMBERS: [keyof AppSettings, string][] = [
  ['new_per_day', 'New cards per day (words not included)'],
  ['new_words_per_day', 'New words per day'],
  ['mastered_interval_days', 'Characters are mastered when all their cards have an interval of at least (days)'],
  ['day_start_hour', 'Each study day starts at (hour, local time)'],
]
/** Guided drawing only: free drawing checks no strokes, so it suggests nothing. */
export const GUIDED_NUMBERS: [keyof AppSettings, string][] = [
  ['quiz_good_max_mistakes', 'Guided drawing: suggest Good up to (strokes corrected)'],
  ['quiz_hard_max_mistakes', 'Guided drawing: suggest Too hard up to (strokes corrected)'],
]
/** How a writing card's canvas starts; the review's own control changes it for one card. */
export const DRAWING_MODES: [AppSettings['drawing_mode'], string][] = [
  ['by_state', 'By card state: guided while learning, then free'],
  ['guided', 'Always guided'],
  ['free', 'Always free'],
]
export const BOOLS: [keyof AppSettings, string][] = [
  ['introduce_lowest_level_first', 'Introduce new cards only from the lowest level that still has new cards'],
  ['autoplay_audio', 'Play audio when the answer is shown'],
  ['autoplay_gif', 'Play stroke GIF when the answer is shown'],
  ['loop_gif', 'Loop the GIF (otherwise it plays once and holds the last frame)'],
]
/** The scheduler's parameters (PARAM_DOCS in scheduler/sm2_steps.py), named as Settings names them. */
export const PARAM_KEYS = [
  'learning_steps_minutes',
  'relearning_steps_minutes',
  'graduating_interval_hard',
  'graduating_interval_good',
  'graduating_interval_easy',
  'second_interval',
  'starting_ease',
  'ease_delta_incorrect',
  'ease_delta_hard',
  'ease_delta_good',
  'ease_delta_easy',
  'minimum_ease',
  'hard_multiplier',
  'easy_bonus',
  'lapse_multiplier',
  'minimum_lapse_interval',
  'maximum_interval',
  'fuzz',
  'fuzz_min_interval',
  'slow_answer_seconds',
  'slow_answer_factor',
]
export const paramLabel = (k: string) => k.charAt(0).toUpperCase() + k.slice(1).replaceAll('_', ' ')

/** `href`: what is not on the Settings page (Import and backup's section), and the page it is on. */
export interface SettingEntry {
  id: string
  label: string
  section: SettingsSection | null
  words?: string
  href?: string
  page?: string
}

export function settingsIndex(L: Labels): SettingEntry[] {
  return [
    { id: 'mode', label: 'Mode', section: 'appearance', words: 'light dark system appearance' },
    { id: 'light-theme', label: 'Light theme', section: 'appearance', words: 'colours appearance' },
    { id: 'dark-theme', label: 'Dark theme', section: 'appearance', words: 'colours appearance night' },
    { id: 'patterns', label: 'Background patterns', section: 'appearance' },
    { id: 'ui-font', label: 'UI font', section: 'appearance', words: 'typeface' },
    { id: 'scene-font', label: 'Scene font', section: 'appearance', words: 'typeface' },
    { id: 'labels-preset', label: 'Vocabulary preset', section: 'vocabulary', words: 'labels names terms' },
    { id: 'labels-edit', label: 'Edit every label', section: 'vocabulary', words: 'labels names terms rename' },
    { id: 'guest-categories', label: `${L.t('guest')} categories`, section: 'categories', words: 'group name add' },
    ...NUMBERS.map(([k, label]) => ({ id: k, label, section: 'review' as const })),
    { id: 'word_unlock', label: `When a ${L.lc('word')} unlocks`, section: 'review', words: 'locked' },
    ...BOOLS.map(([k, label]) => ({ id: k, label, section: 'review' as const })),
    { id: 'drawing_mode', label: 'Drawing mode', section: 'review', words: 'guided free writing strokes' },
    ...GUIDED_NUMBERS.map(([k, label]) => ({ id: k, label, section: 'review' as const, words: 'writing quiz' })),
    { id: 'rating-sounds', label: 'Rating sounds', section: 'sound', words: 'audio' },
    { id: 'volume', label: 'Rating sound volume', section: 'sound', words: 'audio loud' },
    ...PARAM_KEYS.map((k) => ({ id: `param-${k}`, label: paramLabel(k), section: 'scheduler' as const, words: 'scheduler interval' })),
    { id: 'rebuild', label: 'Rebuild schedules from history', section: 'scheduler', words: 'recompute' },
    { id: 'resources', label: 'Download resources', section: 'resources', words: 'recordings dictionary strokes setup offline' },
    {
      id: 'media',
      label: 'Audio and stroke animations',
      section: null,
      words: 'recordings missing gif sound',
      href: '/import?field=media',
      page: 'Import and backup',
    },
    { id: 'reset-progress', label: 'Reset progress', section: 'reset', words: 'clear start over' },
  ]
}

/** The settings whose name (or other words) has every word of the query, at the start of a word. */
export function findSettings(query: string, L: Labels): SettingEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return settingsIndex(L).filter((e) => {
    const hay = ` ${e.label} ${e.words ?? ''}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ')
    return words.every((w) => hay.includes(` ${w}`))
  })
}

export const sectionOf = (id: string, L: Labels) => settingsIndex(L).find((e) => e.id === id)?.section ?? null
