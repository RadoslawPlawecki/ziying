import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatBytes, formatDate, formatDateShort, formatDateTime, formatDayMonth, formatDuration, formatMinutes, formatMonth, formatNumber, formatPercent,
  formatRelative, formatTime, formatWeekday, plural,
} from './format'

describe('formatting is English (en-GB) whatever the browser language', () => {
  afterEach(() => vi.restoreAllMocks())

  it('the short date has a three-letter month and always the year', () => {
    expect(formatDateShort('2026-12-20')).toBe('20 Dec 2026')
    expect(formatDateShort('2027-09-03')).toBe('3 Sep 2027') // Sep, never "Sept"
    expect(formatDateShort('2026-06-01T10:00:00Z')).toBe('1 Jun 2026')
  })

  it('ignores a Polish browser and system locale', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('pl-PL')
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['pl-PL', 'pl'])
    const d = new Date(2026, 11, 6, 14, 5)
    expect(formatDateTime(d)).toBe('6 December 2026, 14:05')
    expect(formatDate('2026-12-06')).toBe('6 December 2026')
    expect(formatDayMonth('2026-12-06')).toBe('6 December')
    expect(formatWeekday('2026-12-06')).toBe('Sunday')
    expect(formatWeekday('2026-12-06', 'narrow')).toBe('S') // the Streak tile's week
    expect(formatTime(d)).toBe('14:05')
    expect(formatNumber(1234567)).toBe('1,234,567')
    expect(formatNumber(2.25, 1)).toBe('2.3')
    expect(formatPercent(0.875)).toBe('88%')
    // the same calls with the browser's own default would give Polish text
    expect(d.toLocaleDateString('pl-PL', { month: 'short' })).not.toBe('Dec')
  })

  it('writes every month in full, in every date format', () => {
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
    MONTHS.forEach((name, m) => {
      const d = new Date(2026, m, 6, 9, 30)
      expect(formatDate(d)).toBe(`6 ${name} 2026`)
      expect(formatDateTime(d)).toBe(`6 ${name} 2026, 09:30`)
      expect(formatDayMonth(d)).toBe(`6 ${name}`)
      expect(formatMonth(d)).toBe(name)
      // never an abbreviation such as "Sept" or "Dec"
      for (const out of [formatDate(d), formatDateTime(d), formatDayMonth(d)])
        expect(out.split(/[\s,]+/).filter((w) => /^[A-Z]/.test(w))).toEqual([name])
    })
  })

  it('writes relative times in English', () => {
    const now = new Date(2026, 11, 6, 12, 0)
    expect(formatRelative(new Date(2026, 11, 9, 12, 0), now)).toBe('in 3 days')
    expect(formatRelative(new Date(2026, 11, 7, 12, 0), now)).toBe('tomorrow')
    expect(formatRelative(new Date(2026, 11, 6, 10, 0), now)).toBe('2 hours ago')
  })

  it('formats sizes, durations and counts', () => {
    expect(formatBytes(31_447_366)).toBe('30 MiB') // no-break space: never split over two lines
    expect(formatBytes(4096)).toBe('4 KiB')
    expect(formatDuration(187)).toBe('3:07')
    expect(formatMinutes(725)).toBe('12 min')
    expect(formatMinutes(20)).toBe('under a minute')
    expect(plural(1, 'review')).toBe('1 review')
    expect(plural(1200, 'review')).toBe('1,200 reviews')
  })
})

describe('the peek panel\'s hanzi column', () => {
  it('is as wide as the longest text, 2 to 4 hanzi; a longer word is cut and has a tooltip', async () => {
    const { hanziColumn, HANZI_MAX } = await import('./components/Peek')
    const hz = (texts: string[]) => (hanziColumn(texts) as Record<string, string>)['--hz']
    expect(hz([])).toBe('2')
    expect(hz(['一二'])).toBe('2')
    expect(hz(['一二', '一二三'])).toBe('3')
    expect(hz(['一二三四五六'])).toBe(String(HANZI_MAX))
  })
})
