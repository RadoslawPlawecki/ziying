// Every date, time and number the interface shows goes through this module. The locale is always
// en-GB, whatever the browser or system language, with full month names: "6 December 2026, 14:05".

export const LOCALE = 'en-GB'

type DateLike = string | number | Date

const toDate = (d: DateLike) => (d instanceof Date ? d : new Date(d))
/** A date-only string (2026-12-06) is a calendar day, not midnight UTC. */
const day = (d: DateLike) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`) : toDate(d))

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, opts)

/** 6 December 2026 */
export const formatDate = (d: DateLike) => fmt({ day: 'numeric', month: 'long', year: 'numeric' }).format(day(d))
/** "20 Dec 2026": the short form for a card's row. Our own three-letter months, so September is "Sep" in every browser. */
const MONTHS3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function formatDateShort(d: DateLike): string {
  const x = day(d)
  const n = Object.fromEntries(
    fmt({ day: 'numeric', month: 'numeric', year: 'numeric' })
      .formatToParts(x)
      .map((p) => [p.type, p.value]),
  )
  return `${Number(n.day)} ${MONTHS3[Number(n.month) - 1]} ${n.year}`
}
/** "12 Dec", with its year only when it is not the current one: a date in a narrow column. */
export function formatDayShort(d: DateLike, now: DateLike = Date.now()): string {
  const s = formatDateShort(d)
  return day(d).getFullYear() === toDate(now).getFullYear() ? s.replace(/ \d+$/, '') : s
}
/** 6 December */
export const formatDayMonth = (d: DateLike) => fmt({ day: 'numeric', month: 'long' }).format(day(d))
/** "7–13 December", or "30 November – 6 December" across months (and with the years when they differ). */
export function formatDayRange(a: DateLike, b: DateLike): string {
  const da = day(a),
    db = day(b)
  if (da.getFullYear() !== db.getFullYear()) return `${formatDate(da)} – ${formatDate(db)}`
  if (da.getMonth() !== db.getMonth()) return `${formatDayMonth(da)} – ${formatDayMonth(db)}`
  return `${formatDayOfMonth(da)}–${formatDayMonth(db)}`
}
/** The same with its year: "23–28 December 2026", "28 November – 4 December 2026", "28 December 2026 – 4 January 2027"; one
 *  day: "23 December 2026". */
export function formatDateRange(a: DateLike, b: DateLike): string {
  const from = day(a),
    to = day(b)
  if (formatDate(from) === formatDate(to)) return formatDate(to)
  return from.getFullYear() === to.getFullYear() ? `${formatDayRange(from, to)} ${to.getFullYear()}` : formatDayRange(from, to)
}
/** December */
export const formatMonth = (d: DateLike) => fmt({ month: 'long' }).format(day(d))
/** 6 */
export const formatDayOfMonth = (d: DateLike) => fmt({ day: 'numeric' }).format(day(d))
/** Sunday; Sun (short); S (narrow) */
export const formatWeekday = (d: DateLike, style: 'long' | 'short' | 'narrow' = 'long') => fmt({ weekday: style }).format(day(d))
/** A date with its weekday, always with a comma after it: "Friday, 11 December 2026". `year` false leaves the
 *  year out and `style` 'short' the weekday's end: "Fri, 1 January". The only place that puts a weekday before a date. */
export function formatWeekdayDate(d: DateLike, { year = true, style = 'long' }: { year?: boolean; style?: 'long' | 'short' } = {}): string {
  return `${formatWeekday(d, style)}, ${year ? formatDate(d) : formatDayMonth(d)}`
}
/** 14:05 */
export const formatTime = (d: DateLike) => fmt({ hour: '2-digit', minute: '2-digit', hour12: false }).format(toDate(d))
/** 6 December 2026, 14:05 */
export const formatDateTime = (d: DateLike) => `${formatDate(d)}, ${formatTime(d)}`

/** 1,234, 2.5 */
export const formatNumber = (n: number, digits = 0) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n)

/** "11.0 s": how long an answer took, always with one decimal, so a column of them lines up */
export const formatSeconds = (ms: number) => `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(ms / 1000)} s`

export const formatPercent = (fraction: number) => new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: 0 }).format(fraction)

/** 1.2 MiB, 830 KiB: a no-break space keeps the number and the unit on one line */
export function formatBytes(n: number): string {
  if (n >= 1048576) return `${formatNumber(n / 1048576, 1)} MiB`
  return `${formatNumber(Math.max(1, Math.round(n / 1024)))} KiB`
}

/** "12 min", "under a minute" (a phase's length on the transition screen) */
export const formatMinutes = (seconds: number) => (seconds < 60 ? 'under a minute' : `${formatNumber(Math.round(seconds / 60))} min`)

/** 3:07 */
export const formatDuration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86400],
  ['month', 30 * 86400],
  ['week', 7 * 86400],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
]

/** "in 3 days", "2 hours ago", "tomorrow" */
export function formatRelative(d: DateLike, now: DateLike = Date.now()): string {
  const secs = (toDate(d).getTime() - toDate(now).getTime()) / 1000
  const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' })
  for (const [unit, size] of UNITS) {
    if (Math.abs(secs) >= size || unit === 'second') return rtf.format(Math.round(secs / size), unit)
  }
  return rtf.format(0, 'second')
}

const pluralRules = new Intl.PluralRules(LOCALE)
/** Plural helper for English counts: plural(3, 'card') -> "3 cards". The number is rounded to `digits` first, so the
 *  word agrees with what is shown: plural(1.02, 'day', 'days', 1) -> "1 day". */
export function plural(n: number, one: string, many = `${one}s`, digits = 0): string {
  const shown = Number(n.toFixed(digits))
  return `${formatNumber(shown, digits)} ${pluralRules.select(shown) === 'one' ? one : many}`
}

/** An interval in days as every label shows it, never rounded: whole days up to 364 ("33 days"), then years of 365
 *  days and the days left ("1 year 40 days", "2 years"). */
export function formatDays(days: number): string {
  const d = Math.round(days)
  if (d < 365) return plural(d, 'day')
  return [plural(Math.floor(d / 365), 'year'), d % 365 ? plural(d % 365, 'day') : ''].filter(Boolean).join(' ')
}

/** How long until a card comes back, from the server's numbers (interval_of() in reviews.py): seconds for a learning
 *  step ("5 minutes", "2 hours"), else days. */
export interface Interval {
  days: number | null
  seconds: number | null
}
export function formatInterval({ days, seconds }: Interval): string {
  if (seconds == null) return formatDays(days ?? 0)
  const minutes = Math.max(1, Math.round(seconds / 60))
  return minutes < 60 ? plural(minutes, 'minute') : plural(Math.round(minutes / 60), 'hour')
}

/** The note under a form whose fields were filled in for you, naming them in plain words:
 *  "Level was filled in automatically. Check it before saving." or
 *  "Level and pinyin were filled in automatically. Check them before saving." */
export function filledNote(names: string[]): string {
  if (!names.length) return ''
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  const head = list.charAt(0).toUpperCase() + list.slice(1)
  return names.length === 1 ? `${head} was filled in automatically. Check it before saving.` : `${head} were filled in automatically. Check them before saving.`
}

/** When a card is due, in the Due column of every table: the full date, always with its year, "30 December 2026"; in a
 *  phone's row (`short`) "30 Dec", with the year only when it is another one; "—" when it has no due date (a new card). */
export function formatDue(d: DateLike | null | undefined, short = false): string {
  return d == null || d === '' ? '—' : short ? formatDayShort(d) : formatDate(d)
}

/** The study day a moment belongs to, as a number that grows by one a day: it starts at `dayStart` o'clock. */
function studyDay(d: DateLike, dayStart: number): number {
  const x = new Date(toDate(d).getTime() - dayStart * 3600_000)
  return Math.round(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86_400_000)
}
export const DAY_START = 4 // settings.py day_start_hour's default
/** Is this the study day of now? `date`: the server's "2026-12-30". */
export function isToday(date: string, dayStart = DAY_START, now: DateLike = Date.now()): boolean {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000 === studyDay(now, dayStart)
}

interface Due {
  state: string
  suspended?: number | boolean
  due_at: string | null
  interval_days?: number | null
}
/** When a card is due, on its own row: "Due today", "Due 11 January 2027"; on a phone (`short`) "Due 27 Dec", with the year
 *  only when it is another one. The time only for a learning card due today, "Due today, 14:35": every other card comes
 *  with its study day, so its time says nothing. */
export function cardDue(c: Due, dayStart = DAY_START, now: DateLike = Date.now(), short = false): string {
  if (c.suspended) return 'Not in reviews'
  if (c.state === 'new' || !c.due_at) return NOT_REVIEWED
  const today = studyDay(now, dayStart),
    due = studyDay(c.due_at, dayStart)
  if (due > today) return `Due ${short ? formatDayShort(c.due_at, now) : formatDate(c.due_at)}`
  return c.state !== 'review' && due === today ? `Due today, ${formatTime(c.due_at)}` : 'Due today'
}
/** The same with the interval of a card in review: "Due 11 January 2027, interval 16 days". */
export function cardLine(c: Due, dayStart = DAY_START, now: DateLike = Date.now(), short = false): string {
  const due = cardDue(c, dayStart, now, short)
  return c.state === 'review' && !c.suspended && c.interval_days ? `${due}, interval ${formatDays(c.interval_days)}` : due
}

export const NOT_REVIEWED = 'Not reviewed yet'
/** When a card comes next, under the title of its history: "Next review on 30 December 2026", "Due today", "Due today, 14:35"
 *  (a learning card), "Suspended, no next review", "Not reviewed yet". */
export function nextReview(c: Due, dayStart = DAY_START, now: DateLike = Date.now()): string {
  if (c.suspended) return 'Suspended, no next review'
  if (c.state === 'new' || !c.due_at) return NOT_REVIEWED
  const today = studyDay(now, dayStart),
    due = studyDay(c.due_at, dayStart)
  if (due > today) return `Next review on ${formatDate(c.due_at)}`
  return c.state !== 'review' && due === today ? `Due today, ${formatTime(c.due_at)}` : 'Due today'
}

/** A noun with a or an: the terms can be renamed, so the article follows the word ("an object", "a thing"). */
export const withArticle = (noun: string) => `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`
