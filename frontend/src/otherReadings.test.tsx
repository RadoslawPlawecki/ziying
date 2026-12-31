// A character's other readings: asked once before the answer of a Scene (read) card, said under a word's characters.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WordChip } from './api'
import { firstSense, OtherReadings, ReadHere } from './components/OtherReadings'
import ReviewPage from './pages/Review'
import { anotherReading } from './pinyinInput'
import { rateGuard } from './rateGuard'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings } from './testUtils'

beforeEach(() => {
  rateGuard.ms = 0
  window.HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve())
  window.HTMLMediaElement.prototype.pause = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const settle = (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })

async function review({ others = ['hào'], scene = true } = {}) {
  let shown = 0
  const calls = mockFetch((url, method) => {
    if (url === '/api/sessions' && method === 'POST') return { session_id: 1 }
    if (/^\/api\/sessions\/1\/next/.test(url)) {
      return {
        done: false,
        counts: { learning: 0, review: 5, new: 0 },
        reviewed: shown++,
        card: {
          card_id: 1,
          kind: 'scene_read',
          kind_label: 'Scene (read)',
          state: 'learning',
          level: 1,
          reps: 1,
          lapses: 0,
          prompt: { hanzi: '好', has_scene: scene, other_readings: others },
          buttons: [1, 2, 3, 4].map((rating) => ({ rating, label: '', days: 1, seconds: null })),
        },
      }
    }
    if (url === '/api/sessions/1/answer') return { days: 1, seconds: null, due_at: '2027-01-28T03:00:00+00:00', title: '好 hǎo' }
    if (/\/answer$/.test(url))
      return {
        card_id: 1,
        kind: 'scene_read',
        used_in_words: [],
        used_in_words_count: 0,
        media: {},
        item: { id: 1, hanzi: '好', keyword: 'good', pinyin: 'hǎo', tone: 3, guest: null, place: null, spot: null, objects: [], scene: null },
      }
    return {}
  })
  render(
    <SettingsProvider initial={testSettings()}>
      <ReviewPage params={new URLSearchParams('mode=due')} />
    </SettingsProvider>,
  )
  await screen.findByRole('button', { name: /Show answer/ })
  await settle()
  return calls
}
const pinyin = () => screen.getByRole('textbox', { name: 'Pinyin' }) as HTMLInputElement
const type = (text: string) => fireEvent.change(pinyin(), { target: { value: text } })
const enter = async () => {
  await act(async () => {
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' })
  })
  await settle()
}
const note = () => document.querySelector('.reading-note')?.textContent ?? null
const answered = () => document.querySelector('.rating-panel') !== null

describe('another reading typed on a Scene (read) card', () => {
  it('is said under the field, which gets the focus with its text selected; the next Enter shows the answer', async () => {
    await review()
    expect(note()).toBe('')
    type('hào')
    expect(note()).toBe('') // never while typing
    await enter()
    expect(note()).toBe('hào is another reading, not the one in your scene')
    expect(document.querySelector('.reading-note')!.getAttribute('role')).toBe('status')
    expect(answered()).toBe(false)
    expect(document.body.textContent).not.toContain('hǎo') // never the right one
    expect(document.activeElement).toBe(pinyin())
    expect([pinyin().selectionStart, pinyin().selectionEnd]).toEqual([0, 3])
    type('hǎo')
    expect(note()).not.toBe('') // it stays until the answer
    await enter()
    expect(answered()).toBe(true)
    expect(note()).toBeNull()
    expect([...document.querySelectorAll('.typed-compare .tc-row')].at(-1)!.textContent).toContain('hǎo')
  })

  it('a second time shows the answer, by the button too', async () => {
    await review()
    type('hao4')
    expect(pinyin().value).toBe('hào')
    fireEvent.click(screen.getByRole('button', { name: /Show answer/ }))
    expect(note()).toContain('hào')
    fireEvent.click(screen.getByRole('button', { name: /Show answer/ }))
    await settle()
    expect(answered()).toBe(true)
  })

  it.each(['hǎo', 'hāo', 'xyz', ''])('%j shows the answer at once', async (typed) => {
    await review()
    if (typed) type(typed)
    await enter()
    expect(answered()).toBe(true)
  })

  it('stops again when the card is shown again', async () => {
    await review()
    type('hào')
    await enter()
    await enter()
    await act(async () => {
      fireEvent.keyDown(window, { key: '1', code: 'Digit1' })
    })
    await screen.findByRole('button', { name: /Show answer/ })
    await settle()
    expect(note()).toBe('')
    type('hào')
    await enter()
    expect([note() !== '', answered()]).toEqual([true, false])
  })

  it('without a scene it is the one you learned; without other readings nothing stops', async () => {
    await review({ scene: false })
    type('hào')
    await enter()
    expect(note()).toBe('hào is another reading, not the one you learned')
    cleanup()
    await review({ others: [] })
    type('diǎo')
    await enter()
    expect(answered()).toBe(true)
  })

  it('"hao4", "Hào" and a decomposed à are the same', () => {
    expect(['hao4', ' Hào ', 'hào'.normalize('NFD'), 'hao', 'hǎo', ''].map((t) => anotherReading(t, ['hào']))).toEqual(['hào', 'hào', 'hào', null, null, null])
    expect(anotherReading('hào', undefined)).toBeNull()
    expect(anotherReading('lu:4', ['lǜ'])).toBe('lǜ')
  })
})

describe('the reading in a word', () => {
  const chip = (over: Partial<WordChip>): WordChip => ({
    hanzi: '好',
    character_id: 1,
    keyword: 'good; well',
    missing: false,
    unlocks: true,
    pinyin: 'hǎo',
    reading: 'hào',
    reading_meaning: 'to be fond of',
    other: true,
    scene: true,
    ...over,
  })
  const lines = (...chars: WordChip[]) => {
    const { container } = render(
      <SettingsProvider initial={testSettings()}>
        <ReadHere chars={chars} />
      </SettingsProvider>,
    )
    return [...container.querySelectorAll('p')].map((p) => p.textContent)
  }
  it('one line for each character read another way, with the first sense only', () => {
    expect(lines(chip({ hanzi: '爱', reading: 'ài', pinyin: 'ài', other: false }), chip({}))).toEqual(['好 is read hào here. Your scene has hǎo (good).'])
    cleanup()
    expect(lines(chip({ scene: false }), chip({ scene: false }), chip({ hanzi: '相', reading: 'xiàng', pinyin: 'xiāng', keyword: null }))).toEqual([
      '好 is read hào here. You learned hǎo (good).',
      '相 is read xiàng here. Your scene has xiāng.',
    ])
    cleanup()
    expect(lines(chip({ other: false }))).toEqual([])
    expect([firstSense("target; bull's eye"), firstSense('type (of thing or person)'), firstSense(null)]).toEqual(['target', 'type (of thing or person)', ''])
  })

  it('a word of your own opens, another is only its text', () => {
    const open = vi.fn()
    render(
      <OtherReadings
        onWord={open}
        readings={[
          { pinyin: 'hào', meaning: 'to be fond of', word: { text: '爱好', id: 7 } },
          { pinyin: 'x', meaning: 'y', word: { text: '呕吐', id: null } },
        ]}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '爱好' }))
    expect(open).toHaveBeenCalledWith(7)
    expect(screen.getByText('呕吐').tagName).toBe('SPAN')
  })
})
