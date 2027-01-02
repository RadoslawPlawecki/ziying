// Thin typed wrapper around the local API. Field names are the memory-palace terms; what the
// interface shows for them comes from useLabels() (src/settings.tsx).
import { isGateway } from './connection'

export type Kind = 'guest' | 'place' | 'object' | 'scene_read' | 'scene_write' | 'word_read'
export const KINDS: Kind[] = ['guest', 'place', 'object', 'scene_read', 'scene_write', 'word_read']
/** The marker colour (CSS class dot-…) of each card kind. */
export const KIND_DOT: Record<Kind, string> = {
  guest: 'guest',
  place: 'place',
  object: 'object',
  scene_read: 'scene',
  scene_write: 'scene',
  word_read: 'word',
}

export type Rating = 1 | 2 | 3 | 4
/** A rating button; `disabled` when the session rules switch it off (Too easy after Incorrect). */
export interface Button {
  rating: Rating
  label: string
  days: number | null
  seconds: number | null
  disabled?: boolean
}

export interface CharRef {
  id: number
  hanzi: string
  keyword: string | null
  pinyin: string | null
  level: number
}

/** One of the user's own guest categories, in their order. */
export interface GuestCategory {
  id: number
  name: string
  guests: number
}

interface CardCols {
  card_id?: number | null
  card_state?: string | null
  card_suspended?: number | null
  used_by?: number
  /** its status (content.item_status() on the server): Mastered is a card in review at the mastered interval or more */
  status?: 'new' | 'learning' | 'review' | 'mastered' | 'suspended' | 'attention' | null
  /** when its own card is due (null while it is new) */
  card_due_at?: string | null
  card_interval?: number | null
  /** its card has been reviewed, so there is a history */
  reviewed?: boolean
  /** the level its card is reviewed with (own, or the lowest of its characters) */
  level_effective?: number | null
  level_from_characters?: number | null
}

export interface Guest extends CardCols {
  id: number
  initial: string
  name: string | null
  /** its name; null: in none */ category: string | null
  category_id: number | null
  notes: string | null
  level: number | null
  image_path?: string | null
  missing: string[]
}
export interface Spot {
  id: number | null
  place_id: number
  tone: number
  name: string | null
  notes: string | null
  characters?: CharRef[]
  character_count?: number
}
export interface Place extends CardCols {
  id: number
  final: string
  name: string | null
  notes: string | null
  level: number | null
  missing: string[]
  spots: Spot[]
}
export interface Obj extends CardCols {
  id: number
  glyph: string
  meaning: string | null
  notes: string | null
  level: number | null
  image_path?: string | null
  stroke_gif_path: string | null
  missing: string[]
  /** false: no stroke data for this glyph, so no GIF can be made; null: stroke data not installed */
  has_stroke_data?: boolean | null
  /** the character it is linked to: its glyph and stroke GIF are shared */
  character?: LinkedCharacter | null
}
/** The character an object also is. */
export interface LinkedCharacter {
  id: number
  hanzi: string
  keyword: string | null
  audio_url: string | null
}
/** The object a character also is; used_by_others = the other characters that have it as a component. */
export interface LinkedObject {
  id: number
  glyph: string
  meaning: string | null
  used_by_others: number
}
/** GET /api/glyph: what already has a glyph. */
export interface GlyphMatches {
  character: LinkedCharacter | null
  /** unlinked: its link to this glyph's character was taken away by hand, so it is not linked again by itself */
  object: { id: number; glyph: string; meaning: string | null; character_id: number | null; unlinked: number } | null
}
export interface ResolvedSpot {
  place_id: number
  tone: number
  name: string | null
  notes: string | null
  named: boolean
}

/** One result of /api/lookup: an existing guest, place or object. */
export interface Match {
  id: number
  key: string
  name: string | null
  level: number | null
  rank: number
  label: string
  complete?: boolean
  category?: string | null
  category_id?: number | null
}

export interface Audio {
  id: number
  path: string
  label: string | null
  source: 'auto' | 'user'
  url: string
}

export interface Character {
  id: number
  hanzi: string
  /** its HSK level (hsk.ts: 7 is "HSK 7–9"), null when it is not in the lists */
  hsk?: number | null
  keyword: string | null
  pinyin: string | null
  tone: number | null
  reading: string | null
  level: number
  lesson_order: number | null
  scene: string | null
  notes: string | null
  sketch_path: string | null
  stroke_gif_path: string | null
  stroke_gif_url: string | null
  source_url: string | null
  guest: Guest | null
  place: { id: number; final: string; name: string | null } | null
  spot: ResolvedSpot | null
  level_title: string | null
  objects: { id: number; glyph: string; meaning: string | null; stroke_gif_path: string | null }[]
  linked_object?: LinkedObject | null
  other_readings?: OtherReading[]
  audio: Audio[]
  cards: {
    id: number
    kind: Kind
    state: string
    /** as shown: with mastered and suspended */ status?: string
    suspended: number
    due_at: string | null
    interval_days: number | null
    ease?: number | null
    reps: number
    lapses: number
  }[]
  /** words that use this character, with their card */
  words?: {
    id: number
    text: string
    pinyin: string
    meaning: string
    level: number
    card_state: string | null
    card_suspended: number | null
    card_due_at: string | null
    status?: WordStatus
  }[]
  /** as in the list: new, learning, review, mastered, suspended or attention */
  status?: CharacterRow['status']
  missing: string[]
  problems: string[]
}

export interface CharacterRow {
  id: number
  hanzi: string
  keyword: string | null
  pinyin: string | null
  tone: number | null
  level: number
  lesson_order: number | null
  missing: string[]
  guest: string | null
  place: string | null
  spot: string | null
  audio_count: number
  has_gif: number
  objects: string | null
  hsk?: number | null
  /** the first recording, for the row's play button */
  audio_url?: string | null
  guest_id: number | null
  place_id: number | null
  guest_name: string | null
  place_name: string | null
  /** the ids of its objects, comma-separated in scene order */
  object_ids: string | null
  status: 'attention' | 'suspended' | 'mastered' | 'learning' | 'new' | 'review'
  /** Incorrect answers on its cards in the last 30 days */
  misses?: number
  /** one of its cards has been reviewed */
  reviewed?: boolean
}

export interface CardCounts {
  cards_total: number
  /** the Levels page's chips: review = in review below the mastered interval */
  progress?: { new: number; learning: number; review: number; mastered: number }
  states: { new: number; learning: number; young: number; mature: number; suspended: number; paused: number; locked?: number }
  /** Learning cards and reviews due before the study day ends, including reviews due later today. */
  due_today: number
  /** Cards due now (learning, and reviews due by now): what a review session shows besides new cards. Levels' Review N. */
  due_now: number
  /** Cards a review session would offer now: due and learning cards, plus new cards within today's limits. */
  available: number
}
export interface LevelRow extends CardCounts {
  /** The same for this level and every level below it ("Up to N"). */
  available_up_to: number
  number: number
  title: string | null
  notes: string | null
  characters: number
  mastered: number
  words: number
  cards: Partial<Record<Kind, number>>
  by_kind: Partial<Record<Kind, CardCounts>>
}

export type AppearanceMode = 'light' | 'dark' | 'system'

export interface AppSettings {
  scheduler: { name: string; params: Record<string, unknown> }
  new_per_day: number
  new_words_per_day: number
  word_unlock: WordUnlock
  introduce_lowest_level_first: boolean
  labels_preset: string
  labels: Record<string, string>
  /** Appearance (see theme/appearance.ts): the mode, the theme family for each resolved mode, the fonts. */
  appearance_mode: AppearanceMode
  light_theme: string
  dark_theme: string
  ui_font: string
  scene_font: string
  background_patterns: 'on' | 'subtle' | 'off'
  /** the Library section of the sidebar is unfolded */
  sidebar_library_open: boolean
  day_start_hour: number
  mastered_interval_days: number
  autoplay_audio: boolean
  autoplay_gif: boolean
  loop_gif: boolean
  rating_sounds: boolean
  rating_sound_volume: number
  quiz_good_max_mistakes: number
  quiz_hard_max_mistakes: number
  /** writing reviews: draw freely, then compare with the numbered strokes and rate (off: the stroke-by-stroke quiz) */
  drawing_mode: 'by_state' | DrawingMode
}

export interface LabelsPayload {
  preset: string
  labels: Record<string, string>
  presets: Record<string, Record<string, string>>
  preset_titles: Record<string, string>
  keys: string[]
}

export interface SettingsResponse {
  settings: AppSettings
  guest_categories: GuestCategory[]
  labels: LabelsPayload
  schedulers?: string[]
  param_docs?: Record<string, Record<string, string>>
  default_params?: Record<string, Record<string, unknown>>
  version?: string
}

/** Session scope + filters, as sent to POST /api/sessions and kept in the review URL. */
export interface SessionScope {
  kinds?: string | null
  mode?: 'due' | 'overdue' | 'new'
  level?: number | null
  level_from?: number | null
  level_to?: number | null
  up_to?: number | null
}

export type DrawingMode = 'guided' | 'free'

/** The prompt side of a card: never the answer, never audio or GIF. */
export interface ReviewCard {
  card_id: number
  kind: Kind
  kind_label: string
  state: string
  level: number | null
  prompt: {
    initial?: string
    final?: string
    meaning?: string
    hanzi?: string
    keyword?: string
    word?: string
    /** scene_read */ has_scene?: boolean
    other_readings?: string[]
  }
  /** a writing card: how its canvas starts (by the drawing_mode setting and the card's state); null on the others */
  drawing?: DrawingMode | null
  /** the character has stroke data; without it only free drawing works */
  strokes?: boolean
  buttons: Button[]
  reps: number
  lapses: number
}

export interface AnswerSide {
  card_id: number
  kind: Kind
  item: any
  used_by: CharRef[] | undefined
  /** character cards: words that contain the character (at most 8) */
  used_in_words?: { id: number; text: string; meaning: string }[]
  /** character cards: how many words contain it in all */
  used_in_words_count?: number
  /** absent on word cards: words have no audio */
  media?: { audio: string | null; audio_all?: string[]; gif: string | null }
}

export interface QueueCounts {
  learning: number
  review: number
  new: number
  new_words?: number
}

export type SessionPhase = 'reviews' | 'new'
/** GET /api/sessions/{id}/next: a card, a transition between the phases (no card), or done. `progress`
 *  counts within the current phase; `counts` and `reviewed` are for the whole session. */
export interface NextResponse {
  done: boolean
  card?: ReviewCard | null
  counts: QueueCounts
  reviewed: number
  /** naming the item of the card before (the last answer, or `after`) could give this card's answer away (a transition: the first new card's) */
  spoiler?: boolean
  phase?: SessionPhase
  progress?: { done: number; left: number }
  transition?: { reviewed: number; seconds: number; new_cards: number }
}

export interface Milestone {
  key: string
  title: string
  reached_at: string
  dismissed: boolean
}

export interface Summary {
  session_id: number
  filter: Record<string, unknown>
  reviewed: number
  unique_cards: number
  counts: Record<string, number>
  points: number
  seconds: number
  avg_think_seconds: number | null
  started_at: string
  ended_at: string | null
  phases?: PhaseSummary[]
  incorrect_cards: IncorrectCard[]
  /** every card with its answers, in the order the cards came up */
  cards: SummaryCard[]
  new_milestones?: Milestone[]
}

export interface PhaseSummary {
  phase: SessionPhase
  reviewed: number
  unique_cards: number
  counts: Record<string, number>
  points: number
  seconds: number
}
interface CardLinks {
  card_id: number
  kind: Kind
  label: string
  display: string
  name: string | null
  /** how a toast names it: "年 nián", "f- Flora" */
  title: string
  character_id: number | null
  guest_id: number | null
  place_id: number | null
  object_id: number | null
  word_id: number | null
}
export interface IncorrectCard extends CardLinks {
  incorrect_count: number
  first_incorrect_at: string
}
/** One answer of a session: `changed` when its rating was changed afterwards; `too_easy` false when the card was rated
 *  Incorrect before it in the session. */
export interface SummaryAnswer {
  id: number
  rating: Rating
  changed: boolean
  days: number | null
  seconds: number | null
  due_at: string
  too_easy: boolean
}
export interface SummaryCard extends CardLinks {
  answers: SummaryAnswer[]
}

export interface HeatDay {
  date: string
  count: number
  points: number
}

export interface ProgressRow {
  kind: 'characters' | 'words' | 'guests' | 'places' | 'objects'
  total: number
  new: number
  learning: number
  review: number
  mastered: number
}
export interface ForecastDay {
  date: string
  count: number
}

export interface Dashboard {
  items: { characters: number; guests: number; places: number; objects: number; words: number }
  cards_total: number
  /** every card that can be reviewed now (reviews.due_count): the badges and the forecast's today bar show it too */
  due_now: number
  due_review: number
  overdue: number
  learning: number
  new_available: number
  new_today: number
  new_introduced_today: number
  new_words_available: number
  new_words_today: number
  locked_words: number
  words_learned: number
  paused: number
  needs_attention: number
  suspended: number
  reviews_today: number
  /** today's goal is every due card: reviews done so far and cards still left (due, learning, new for today) */
  goal: { done: number; left: number }
  /** cards still to do x the median answer time of the last 14 days, in minutes; null with under 20 answers */
  estimate_minutes: number | null
  /** the characters with the most Incorrect answers in the last 30 days (at least 2 each): the top 6, and how many in all */
  hardest: (WallChar & { misses: number })[]
  hardest_total: number
  /** characters first reviewed in the last 7 days, newest first (at most 12) */
  new_this_week: { total: number; items: WallChar[] }
  /** the Progress tile: per kind, how many there are and how many learning, in review and mastered (new: the rest) */
  progress: ProgressRow[]
  /** per HSK level: how many characters it has, how many of them are added, and those by state (they add up to `added`) */
  hsk: HskLevel[]
  /** the first words of HSK made only of characters already started, not in Words yet and not hidden, and how many in all */
  suggestions: Suggested
  streak: { current: number; longest: number }
  mastered: { total: number; this_week: number; per_level: { level: number; mastered: number; characters: number }[] }
  heatmap: HeatDay[]
  /** the tiles to show: each once it has something real to show (dashboard_tiles() in reviews.py); only `start` without characters */
  tiles: DashTile[]
  milestones: Milestone[]
  forecast: ForecastDay[]
  /** answers of the last `days` days: recall = share not Incorrect; median time from prompt to reveal */
  activity: { days: number; answers: number; recall: number | null; median_think_ms: number | null }
  by_kind: Partial<Record<Kind, { total: number; due: number; new: number }>>
  levels: number[]
  /** this calendar week, Monday to Sunday by study days, with its first and last date */
  week: { current: WeekStats; start: string; end: string }
}

export type DashTile =
  | 'start'
  | 'today'
  | 'streak'
  | 'progress'
  | 'hsk'
  | 'forecast'
  | 'activity'
  | 'hardest'
  | 'new_this_week'
  | 'week'
  | 'milestones'
  | 'sessions'

export interface HskLevel {
  level: number
  total: number
  added: number
  new: number
  learning: number
  review: number
  mastered: number
}
export interface SuggestedWord {
  text: string
  hsk: number
  /** empty without a dictionary */ pinyin: string
  meaning: string
}
/** `hidden`: only in the full list (GET /api/words/suggestions) */
export interface Suggested {
  total: number
  words: SuggestedWord[]
  hidden: SuggestedWord[]
  hidden_total: number
}
/** A character of the HSK lists not added yet (GET /api/hsk/missing): `words`, how many HSK words it makes readable with
 *  the characters started already; `pinyin` and `meaning`, its main reading (readings.py) and what that one means first;
 *  `search`, all its common readings with their meanings */
export interface MissingChar {
  hanzi: string
  hsk: number
  words: number
  pinyin: string
  meaning: string
  search: string
}
export interface MissingList {
  levels: number[]
  missing: MissingChar[]
}
/** One for the side panel (GET /api/hsk/missing/{hanzi}): the words it makes readable, the lowest HSK level first */
export interface MissingDetail {
  hanzi: string
  hsk: number
  added: boolean
  readings: { pinyin: string; meaning: string; audio_url: string | null }[]
  other_readings?: OtherReading[]
  words: SuggestedWord[]
}

export type CharStatus = 'new' | 'learning' | 'review' | 'mastered' | 'suspended' | 'attention'
export interface WallChar {
  id: number
  hanzi: string
  keyword: string | null
  pinyin: string | null
  status: CharStatus
}

export interface SessionRow {
  id: number
  started_at: string
  ended_at: string | null
  filter_json: string
  reviewed: number
  recalled: number
  last_review: string
}

export interface WeekStats {
  reviews: number
  recall: number | null
  median_think_ms: number | null
  per_active_day: number | null
  active_days: number
  mastered: number
}

export interface About {
  version: string
  repository_url: string | null
}
export type SearchKind = 'character' | 'word' | 'guest' | 'place' | 'object'
export interface SearchItem {
  id: number
  key: string
  name: string | null
  pinyin: string | null
  level: number | null
}
export interface SearchGroup {
  kind: SearchKind
  total: number
  items: SearchItem[]
}
export interface SidebarCounts {
  due: number
  characters: number
  words: number
  guests: number
  places: number
  objects: number
  attention: number
}

export interface NeedsAttention {
  guests: AttentionRow[]
  places: AttentionRow[]
  objects: AttentionRow[]
  characters: AttentionRow[]
  total: number
}
export interface AttentionRow {
  id: number
  key: string
  name: string | null
  level?: number
  problems: string[]
  /** the fields to fill in, and what the row already has */
  fields: string[]
  values: Record<string, string | number | null>
  spot?: { place_id: number; place: string; place_name: string | null; tone: number }
}

export interface Reading {
  pinyin: string
  numbered: string
  tone: number
  gloss: string
  short_gloss: string
  syllable: string | null
  audio_url: string | null
}
export interface DictionaryEntry {
  hanzi: string
  dictionary_installed: boolean
  audio_installed: boolean
  strokes_installed: boolean
  /** the reading and the meaning on a missing character's tile; null outside the HSK lists */
  main?: { pinyin: string; meaning: string } | null
  readings: Reading[]
  several: boolean
  stroke_data_url: string | null
}

export interface ResourceStatus {
  folder: string
  ffmpeg: boolean
  resources: {
    key: string
    title: string
    installed: boolean
    download_size: number
    license: string
    homepage: string
    details: Record<string, unknown> | null
  }[]
  job: { running: boolean; log: string[]; error: string | null; progress: Record<string, [number, number]>; finished_at: string | null }
}

/** The server does not answer: it is not running. */
export class OfflineError extends Error {
  constructor() {
    super('Ziying is not running')
  }
}

/** An API error; `missing` lists the required fields a save is missing. Its message can be shown; what a fault of the
 *  server itself (5xx) said is only in `detail`, with the request. */
export class ApiError extends Error {
  status: number
  detail: string
  missing: string[]
  problems: string[]
  /** the field a duplicate key is in (409), e.g. "glyph" */
  field: string | null
  constructor(status: number, message: string, missing: string[] = [], problems: string[] = [], field: string | null = null, request = '') {
    super(status >= 500 ? 'Something went wrong' : message)
    this.status = status
    this.detail = [request, `${status} ${message}`].filter(Boolean).join('\n')
    this.missing = missing
    this.problems = problems
    this.field = field
  }
}

/** A new idempotency key: the server runs a write once per key and answers a repeat with the first answer. */
export function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

async function request<T>(method: string, url: string, body?: unknown, key?: string): Promise<T> {
  const init: RequestInit = { method, headers: {} }
  const headers = init.headers as Record<string, string>
  if (body instanceof FormData) init.body = body
  else if (body !== undefined) {
    init.body = JSON.stringify(body)
    headers['Content-Type'] = 'application/json'
  }
  if (key) headers['Idempotency-Key'] = key
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (e) {
    // the connection dropped: a write is sent once more with the same key, so it is not done twice
    if (!key || !(e instanceof TypeError)) throw e instanceof TypeError ? new OfflineError() : e
    try {
      res = await fetch(url, init)
    } catch {
      throw new OfflineError()
    }
  }
  if (isGateway(res.status)) throw new OfflineError()
  if (!res.ok) {
    let msg = res.statusText || 'The request failed'
    let missing: string[] = []
    let problems: string[] = []
    let field: string | null = null
    try {
      const j = await res.json()
      msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail)
      missing = j.missing ?? []
      problems = j.problems ?? []
      field = j.field ?? null
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, msg, missing, problems, field, `${method} ${url}`)
  }
  return res.json() as Promise<T>
}

/* Stale-while-revalidate: an in-memory copy of every GET answer, so a page opens with its data at once (and a
   sidebar link can load a page's data while hovered). A page still asks the server each time it opens and replaces
   the copy. A change (POST, PUT, DELETE) drops the copies it can affect (`affects()`), before it is sent and again
   when it is done, so a page it touched waits for fresh data instead of showing old numbers; the others keep theirs.
   A copy older than FRESH_MS opens its page only after the fresh answer (or the 300 ms wait in App). */
const cache = new Map<string, { data: unknown; at: number }>()
const inflight = new Map<string, Promise<unknown>>()
export const FRESH_MS = 60_000

/** The last answer for `url`, if there is one (no request). */
export function peek<T>(url: string): T | null {
  return (cache.get(url)?.data as T | undefined) ?? null
}
/** True when `url` has an answer no change has dropped since, younger than FRESH_MS: its page can show it at once. */
export function isFresh(url: string): boolean {
  const e = cache.get(url)
  return !!e && Date.now() - e.at < FRESH_MS
}
export function clearApiCache() {
  cache.clear()
  inflight.clear()
}

function cachedGet<T>(url: string): Promise<T> {
  const running = inflight.get(url)
  if (running) return running as Promise<T>
  const gen = generation
  const p = request<T>('GET', url)
    .then((d) => {
      if (gen === generation) cache.set(url, { data: d, at: Date.now() })
      return d
    })
    .finally(() => {
      if (inflight.get(url) === p) inflight.delete(url)
    })
  inflight.set(url, p)
  return p
}

/* What a write can change, by the GET addresses it leaves alone. A review (answers, undo, suspension) changes counts,
   states and due dates everywhere, but not the settings, the dictionaries or the backups; an edit of content leaves
   the settings and the dictionaries; a backup changes only the list of backups. Anything else (settings, import,
   restore, rebuild, setup) drops every copy. */
const NEVER_CHANGED = ['/api/about', '/api/hsk/characters/', '/api/words/dictionary', '/api/dictionary/', '/api/lookup']
export function affects(writeUrl: string): (getUrl: string) => boolean {
  const w = writeUrl.split('?')[0]
  const keep = (prefixes: string[]) => (u: string) => !prefixes.some((p) => u.startsWith(p))
  if (w === '/api/backups') return (u) => u.startsWith('/api/backups')
  if (w.startsWith('/api/sessions') || /^\/api\/(cards(\/\d+)?|content\/[a-z]+\/\d+)\/suspend$/.test(w)) {
    return keep([...NEVER_CHANGED, '/api/settings', '/api/resources', '/api/search', '/api/backups'])
  }
  if (w.startsWith('/api/content/guests')) return keep([...NEVER_CHANGED, '/api/resources']) // the settings count the guests of each category
  if (w.startsWith('/api/content') || w.startsWith('/api/levels') || w.startsWith('/api/words') || w === '/api/media') {
    return keep([...NEVER_CHANGED, '/api/settings', '/api/resources'])
  }
  return () => true
}

let generation = 0
function drop(writeUrl: string) {
  const hit = affects(writeUrl)
  for (const u of [...cache.keys()]) if (hit(u)) cache.delete(u)
  for (const u of [...inflight.keys()]) if (hit(u)) inflight.delete(u)
}
function change<T>(url: string, p: Promise<T>): Promise<T> {
  generation++
  drop(url)
  return p.finally(() => {
    generation++
    drop(url)
  })
}

/* Every write carries an idempotency key. The caller may give one (an answer's key is the shown card's, so a second
   Enter is the same answer); otherwise the same write sent again while the first is still on its way gets the first
   one's key, and the server does it once. A file upload always gets a key of its own. */
const writing = new Map<string, { key: string; n: number }>()
function write<T>(method: string, url: string, body: unknown, key?: string): Promise<T> {
  if (key || body instanceof FormData) return change(url, request<T>(method, url, body, key ?? newKey()))
  const sig = `${method} ${url} ${body === undefined ? '' : JSON.stringify(body)}`
  const entry = writing.get(sig) ?? { key: newKey(), n: 0 }
  entry.n++
  writing.set(sig, entry)
  return change(url, request<T>(method, url, body, entry.key)).finally(() => {
    if (--entry.n === 0 && writing.get(sig) === entry) writing.delete(sig)
  })
}

export interface WriteOptions {
  /** the idempotency key: the same key for a repeat of the same action */ key?: string
}

export const api = {
  get: <T>(url: string) => cachedGet<T>(url),
  /** never from the copies kept: what another tab may have changed */
  fresh: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown, o?: WriteOptions) => write<T>('POST', url, body ?? {}, o?.key),
  put: <T>(url: string, body: unknown, o?: WriteOptions) => write<T>('PUT', url, body, o?.key),
  del: <T>(url: string, o?: WriteOptions) => write<T>('DELETE', url, undefined, o?.key),
}

export const mediaUrl = (path: string) => `/media/${path}`
/** U+F900 to U+FAFF as escapes: typed as characters they can turn into the usual ones, and the range then takes in Korean. */
export const isHanzi = (s: string) => /[⺀-鿿\uF900-\uFAFF\u{20000}-\u{2FA1F}]/u.test(s)

// ------------------------------------------------------------------ words
export type WordUnlock = 'introduced' | 'review' | 'mastered'
export type WordStatus = 'locked' | 'new' | 'learning' | 'review' | 'mastered' | 'suspended'
/** One character of a word: the character card (keyword) or missing from the database. */
export interface WordChip {
  hanzi: string
  character_id: number | null
  keyword: string | null
  missing: boolean
  unlocks: boolean
  pinyin?: string | null
  status?: CharacterRow['status'] | null
  /** how this word reads it and what that means (missing without the dictionary); `other`: not the reading it is learned with */
  reading?: string
  reading_meaning?: string | null
  other?: boolean
  scene?: boolean
}
/** a reading of a character besides the one it is learned with, and a word that uses it (id: one of the user's own) */
export interface OtherReading {
  pinyin: string
  meaning: string
  word: { text: string; id: number | null }
}
export interface Word {
  id: number
  text: string
  pinyin: string
  meaning: string
  level: number
  lesson_order: number | null
  notes: string | null
  created_at: string
  chars: WordChip[]
  locked: boolean
  reason: string | null
  hint: string | null
  status: WordStatus
  card: { id: number; state: string; suspended: number; due_at: string | null; interval_days: number | null; ease?: number | null; reviewed?: boolean } | null
}
export interface WordPreview {
  text: string
  chars: WordChip[]
  locked: boolean
  reason: string | null
  hint: string | null
  existing_id: number | null
  rule: WordUnlock
}
/** `readable`: every meaning, references to other entries as pinyin ("See guòlái"); missing from an older app */
export interface WordDictEntry {
  numbered: string
  marked: string
  gloss: string
  short_gloss: string
  readable?: string
  /** the one a new word gets, of several */ chosen?: boolean
}
