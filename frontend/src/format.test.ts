import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatBytes, formatDate, formatDateTime, formatDayMonth, formatDuration, formatNumber, formatPercent, formatRelative, formatTime,
  formatWeekday, plural,
} from './format'

describe('formatting is English (en-GB) whatever the browser language', () => {
  afterEach(() => vi.restoreAllMocks())

  it('ignores a Polish browser and system locale', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('pl-PL')
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['pl-PL', 'pl'])
    const d = new Date(2026, 11, 6, 14, 5)
    expect(formatDateTime(d)).toBe('6 Dec 2026, 14:05')
    expect(formatDate('2026-12-06')).toBe('6 Dec 2026')
    expect(formatDayMonth('2026-12-06')).toBe('6 Dec')
    expect(formatWeekday('2026-12-06')).toBe('Sunday')
    expect(formatTime(d)).toBe('14:05')
    expect(formatNumber(1234567)).toBe('1,234,567')
    expect(formatNumber(2.25, 1)).toBe('2.3')
    expect(formatPercent(0.875)).toBe('88%')
    // the same calls with the browser's own default would give Polish text
    expect(d.toLocaleDateString('pl-PL', { month: 'short' })).not.toBe('Dec')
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
    expect(plural(1, 'review')).toBe('1 review')
    expect(plural(1200, 'review')).toBe('1,200 reviews')
  })
})

