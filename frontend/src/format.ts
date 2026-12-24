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
/** 6 December */
/** "20 Dec 2026": the short form for narrow columns (the peek panel's Status), still with the year. Our own
 *  three-letter months, so September is "Sep" in every browser. */
const MONTHS3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function formatDateShort(d: DateLike): string {
  const x = day(d)
  const n = Object.fromEntries(fmt({ day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(x).map((p) => [p.type, p.value]))
  return `${Number(n.day)} ${MONTHS3[Number(n.month) - 1]} ${n.year}`
}
export const formatDayMonth = (d: DateLike) => fmt({ day: 'numeric', month: 'long' }).format(day(d))
/** "7–13 December", or "30 November – 6 December" across months (and with the years when they differ). */
export function formatDayRange(a: DateLike, b: DateLike): string {
  const da = day(a), db = day(b)
  if (da.getFullYear() !== db.getFullYear()) return `${formatDate(da)} – ${formatDate(db)}`
  if (da.getMonth() !== db.getMonth()) return `${formatDayMonth(da)} – ${formatDayMonth(db)}`
  return `${formatDayOfMonth(da)}–${formatDayMonth(db)}`
}
/** December */
export const formatMonth = (d: DateLike) => fmt({ month: 'long' }).format(day(d))
/** 6 */
export const formatDayOfMonth = (d: DateLike) => fmt({ day: 'numeric' }).format(day(d))
/** Sunday; Sun (short); S (narrow) */
export const formatWeekday = (d: DateLike, style: 'long' | 'short' | 'narrow' = 'long') => fmt({ weekday: style }).format(day(d))
/** 14:05 */
export const formatTime = (d: DateLike) => fmt({ hour: '2-digit', minute: '2-digit', hour12: false }).format(toDate(d))
/** 6 December 2026, 14:05 */
export const formatDateTime = (d: DateLike) => `${formatDate(d)}, ${formatTime(d)}`

/** 1,234, 2.5 */
export const formatNumber = (n: number, digits = 0) =>
  new Intl.NumberFormat(LOCALE, { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n)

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
  ['year', 365 * 86400], ['month', 30 * 86400], ['week', 7 * 86400], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1],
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
 *  word agrees with what is shown: plural(1.02, 'month', 'months', 1) -> "1 month". */
export function plural(n: number, one: string, many = `${one}s`, digits = 0): string {
  const shown = Number(n.toFixed(digits))
  return `${formatNumber(shown, digits)} ${pluralRules.select(shown) === 'one' ? one : many}`
}

/** An interval in days as every label shows it: "6 days", "1 month", "2.5 months", "1.2 years". */
export function formatDays(days: number): string {
  const d = Math.round(days)
  if (d < 31) return plural(d, 'day')
  if (d < 365) return plural(d / 30.4, 'month', 'months', 1)
  return plural(d / 365, 'year', 'years', 1)
}

/** How long until a card comes back, from the server's numbers (interval_of() in reviews.py): seconds for a learning
 *  step ("5 minutes", "2 hours"), else days. */
export interface Interval { days: number | null; seconds: number | null }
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
  return names.length === 1
    ? `${head} was filled in automatically. Check it before saving.`
    : `${head} were filled in automatically. Check them before saving.`
}

/** When a card is due, the same everywhere (every list's Due column and the panels): the full date with its
 *  year, "27 December 2026", as the Words list always showed it; "—" when it has no due date (a new card). */
export function formatDue(d: DateLike | null | undefined): string {
  return d == null || d === '' ? '—' : formatDate(d)
}

/** A noun with a or an: the terms can be renamed, so the article follows the word ("an object", "a prop"). */
export const withArticle = (noun: string) => `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`
