/* Every text a toast shows, in one place, so they read alike: a line that says what happened, and only when there is
   something to add a second one that says what follows or why. No full stops at the ends of the lines.
   The item and the result are strong (weight 600), the rest is muted. A rating's toast names the item, or the card's type
   where the name would answer the next card; no date: the exact one is on the item's page. showToast() takes only what these functions make. */
import type { AppSettings } from './api'
import { formatDays, formatInterval, plural, type Interval } from './format'
import type { Labels } from './settings'
import { BOOLS, DRAWING_MODES, GUIDED_NUMBERS, NUMBERS, paramLabel } from './settingsIndex'

type Line = { text: string; strong: boolean }[]
export interface ToastText {
  what: Line
  next?: Line
}

/** say`${'干 gān'} saved`: what is put in is strong; soft() keeps it muted. */
function say(words: TemplateStringsArray, ...values: (string | { soft: string })[]): ToastText {
  const out: Line = []
  words.forEach((w, i) => {
    if (w) out.push({ text: w, strong: false })
    const v = values[i]
    if (v !== undefined) out.push(typeof v === 'string' ? { text: v, strong: true } : { text: v.soft, strong: false })
  })
  return { what: out }
}
const soft = (text: string) => ({ soft: text })
const also = (a: ToastText, b: ToastText): ToastText => ({ what: a.what, next: b.what })

/** "休息 xiūxi", "f- Flora": the key with the pinyin or the name, when there is one. */
export const itemTitle = (key: string, name?: string | null) => [key, name].filter(Boolean).join(' ')

// ------------------------------------------------------------------ items
export const added = (item: string, level?: number | null) => (level == null ? say`${item} added` : say`${item} added to level ${soft(String(level))}`)
export const saved = (item: string) => say`${item} saved`
/** "Zachary moved to Level 3": saved, and its level is another one now (null: no character uses it, so it has none) */
export const moved = (name: string, level: number | null) => (level == null ? say`${name} is in no level now` : say`${name} moved to ${`Level ${level}`}`)
export const deleted = (item: string) => say`${item} deleted`
/** All the item's cards: "年 nián suspended" */
export const suspendedItem = (item: string, on: boolean) => (on ? say`${item} suspended` : say`${item} resumed`)
/** One card: "Scene (read) for 年 nián suspended"; without the item where its name would answer the card on screen. */
export const suspendedCard = (kind: string, item: string | null, on: boolean) => {
  const done = soft(on ? 'suspended' : 'resumed')
  return item ? say`${soft(kind)} for ${item} ${done}` : say`${kind} ${done}`
}
/** "大学 dàxué hidden": a word taken out of the Dashboard's suggestions */
export const wordHidden = (word: string) => say`${word} won’t be suggested again`
/** "谢谢 is suggested again" */
export const wordShown = (word: string) => say`${word} is suggested again`
/** "Recording added to 休 xiū" */
export const fileAdded = (what: string, item: string) => say`${what.charAt(0).toUpperCase() + what.slice(1)} added to ${item}`
export const spotsSaved = (spots: string, place: string) => say`${soft(spots)} of ${place} saved`
/** "Keyword and objects cleared": Clear in the line about what stayed after another hanzi (StayedNote.tsx) */
export const cleared = (names: string[]) => {
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
  return say`${list.charAt(0).toUpperCase() + list.slice(1)} cleared`
}
/** "口 and Wooden Frame unlinked": the character and the object's name */
export const objectUnlinked = (glyph: string, name: string) => say`${glyph} and ${name} unlinked`

/** "School renamed to Work", a guest category */
export const renamed = (from: string, to: string) => say`${from} renamed to ${to}`
/** "Work deleted", under it "9 guests have no category now" */
export const categoryDeleted = (name: string, guests: number, L: Labels) =>
  guests
    ? also(deleted(name), say`${soft(`${plural(guests, L.lc('guest'), L.lc('guests'))} ${guests === 1 ? 'has' : 'have'} no category now`)}`)
    : deleted(name)
/** "Work is back" */
export const categoryBack = (name: string) => say`${name} is back`

// ------------------------------------------------------------------ ratings
/** An answer as the server stored it: its interval, and when the card is due. */
export interface Rated extends Interval {
  due_at: string
}

/** "Next review in 46 days", "Next review tomorrow"; a learning step: "Back in 5 minutes" */
const back = (r: Rated): ToastText =>
  r.seconds != null
    ? say`Back in ${soft(formatInterval(r))}`
    : Math.round(r.days ?? 0) === 1
      ? say`Next review tomorrow`
      : say`Next review in ${soft(formatDays(r.days ?? 0))}`
/** "干 gān rated Too easy", under it "Next review in 46 days"; `card`: its item, or its type ("Scene (read) rated Good") where
 *  the item's name would answer the card on screen. */
export const rated = (card: string, rating: string, r: Rated) => also(say`${card} rated ${rating}`, back(r))
export const ratingChanged = (item: string, rating: string, r: Rated) => also(say`Rating of ${item} changed to ${rating}`, back(r))
export const ratingUndone = (item: string) => say`Rating of ${item} undone`
export const nothingToUndo = () => say`There is nothing to undo`

// ------------------------------------------------------------------ settings, backups
export const backupMade = (file: string) => say`Backup ${file} made`
export const schedulesRebuilt = (cards: number, reviews: number) => say`Schedules of ${plural(cards, 'card')} rebuilt from ${soft(plural(reviews, 'review'))}`

const UNLOCK: Record<string, string> = { introduced: 'introduced', review: 'in review', mastered: 'mastered' }
const days = (v: unknown) => plural(Number(v), 'day')
/** A setting's short name, and its value in words when that is not the value itself; an on/off setting has no value. */
const SETTING: Partial<Record<keyof AppSettings, [(L: Labels) => string, ((v: unknown) => string)?]>> = {
  new_per_day: [() => 'Daily new cards'],
  new_words_per_day: [(L) => `Daily new ${L.lc('words')}`],
  mastered_interval_days: [() => 'Interval of a mastered character', days],
  day_start_hour: [() => 'Start of the study day', (v) => `${String(v).padStart(2, '0')}:00`],
  word_unlock: [(L) => `Unlocking of ${L.lc('words')}`, (v) => UNLOCK[String(v)] ?? String(v)],
  drawing_mode: [() => 'Drawing mode', (v) => (DRAWING_MODES.find(([k]) => k === v)?.[1] ?? String(v)).split(':')[0]],
  quiz_good_max_mistakes: [(L) => `Guided drawing’s limit for ${L.rating(3)}`],
  quiz_hard_max_mistakes: [(L) => `Guided drawing’s limit for ${L.rating(2)}`],
  introduce_lowest_level_first: [() => 'Lowest level first'],
  autoplay_audio: [() => 'Audio with the answer'],
  autoplay_gif: [() => 'Stroke GIF with the answer'],
  loop_gif: [() => 'Looping of the GIF'],
}
/** The settings the Settings page saves together, as [key, name]; each needs a name in SETTING (a test checks). */
export const SAVED_TOGETHER = [...NUMBERS, ...GUIDED_NUMBERS, ...BOOLS].map(([k]) => k).concat('word_unlock', 'drawing_mode')
const value = (v: unknown) => (Array.isArray(v) ? v.join(' and ') : String(v))

/** What a toast calls the settings that are saved at once, each on its own. */
const AT_ONCE: Partial<Record<keyof AppSettings, string>> = {
  rating_sounds: 'Rating sounds',
  rating_sound_volume: 'Rating sound volume',
  labels: 'Labels',
  labels_preset: 'Label preset',
  appearance_mode: 'Mode',
  light_theme: 'Light theme',
  dark_theme: 'Dark theme',
  ui_font: 'UI font',
  scene_font: 'Scene font',
  background_patterns: 'Background patterns',
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
/** The names of what is not `before` any more. */
function changedNames(before: AppSettings | null, patch: Partial<AppSettings>, L: Labels): string[] {
  const keys = (Object.keys(patch) as (keyof AppSettings)[]).filter((k) => k !== 'scheduler' && !same(before?.[k], patch[k]))
  const was = before?.scheduler.params ?? {},
    params = patch.scheduler?.params ?? {}
  return [
    ...(keys.includes('labels') ? keys.filter((k) => k !== 'labels_preset') : keys).map((k) => SETTING[k]?.[0](L) ?? AT_ONCE[k] ?? paramLabel(k)),
    ...Object.keys(params)
      .filter((k) => !same(was[k], params[k]))
      .map(paramLabel),
  ]
}

/** What Save changed: "Daily new cards set to 10", "Looping of the GIF turned off", "3 settings saved" */
export function settingsSaved(before: AppSettings, after: AppSettings, L: Labels): ToastText {
  const changes: ToastText[] = SAVED_TOGETHER.filter((k) => !same(before[k], after[k])).map((k) => {
    const [name, words] = SETTING[k] ?? [() => paramLabel(k)]
    const v = after[k]
    if (typeof v === 'boolean') return say`${name(L)} turned ${v ? 'on' : 'off'}`
    return say`${name(L)} set to ${words ? words(v) : value(v)}`
  })
  const params = after.scheduler.params
  for (const k of Object.keys(params)) {
    if (same(before.scheduler.params[k], params[k])) continue
    changes.push(params[k] == null ? say`${paramLabel(k)} turned ${'off'}` : say`${paramLabel(k)} set to ${value(params[k])}`)
  }
  if (!changes.length) return say`No setting changed`
  return changes.length === 1 ? changes[0] : say`${plural(changes.length, 'setting')} saved`
}

// ------------------------------------------------------------------ what went wrong
const line = (s: string) => s.trim().replace(/\.$/, '')
/** The failure, then the reason as the server gave it. */
const because = (t: ToastText, reason: string) => (reason.trim() ? also(t, say`${soft(line(reason))}`) : t)
export const failed = {
  /** a save that failed once its form was left: the form itself says it while it is open */
  save: (item: string, reason: string) => because(say`${item} was not saved`, reason),
  /** the item was saved, its recording or strokes were not */
  file: (what: string, item: string, reason: string) => because(say`${soft(what)} of ${item} was not saved`, reason),
  backup: (reason: string) => because(say`${'The backup'} was not made`, reason),
  delete: (item: string, reason: string) => because(say`${item} was not deleted`, reason),
  /** "The change to Rating sounds was not saved", "3 settings were not saved": what was sent, against what was saved before */
  settings: (before: AppSettings | null, patch: Partial<AppSettings>, L: Labels, reason: string) => {
    const names = changedNames(before, patch, L)
    return because(
      names.length === 1
        ? say`The change to ${names[0]} was not saved`
        : names.length
          ? say`${plural(names.length, 'setting')} were not saved`
          : say`${'Your settings'} were not saved`,
      reason,
    )
  },
  rebuild: (reason: string) => because(say`${'The schedules'} were not rebuilt`, reason),
  download: (reason: string) => because(say`${'The download'} was not started`, reason),
  reset: (reason: string) => because(say`${'Your progress'} was not reset`, reason),
  rename: (item: string, reason: string) => because(say`${item} was not renamed`, reason),
  rating: (item: string | null, reason: string) => because(item ? say`Rating of ${item} was not saved` : say`The rating was not saved`, reason),
  undo: (reason: string) => because(say`The rating was not undone`, reason),
  other: (reason: string) => say`${soft(line(reason))}`,
}
