// A rating given while the server is down: kept on the card and in sessionStorage, sent again with the same key and its
// original time, never twice; leaving asks; the timer waits.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import App from './App'
import { checking } from './connection'
import { keptAnswer } from './keptAnswer'
import { rateGuard } from './rateGuard'
import { SettingsProvider } from './settings'
import { testSettings, toastTexts } from './testUtils'

const settle = (ms = 30) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
const press = async (key: string) => {
  await act(async () => {
    fireEvent.keyDown(document.activeElement ?? window, { key, code: /\d/.test(key) ? `Digit${key}` : key })
  })
  await settle()
}

/** The server: what it stored, by key, and how it fails. */
const server = {
  down: false,
  loseReply: false,
  noNext: false,
  hang: false,
  held: null as Promise<void> | null,
  stored: new Map<string, { rating: number; answered_at: string }>(),
  attempts: [] as { key: string; at: string }[],
}
function serve() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (server.down) throw new TypeError('Failed to fetch')
      const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
      if (url === '/api/settings') return json(testSettings())
      if (url === '/api/sessions') return json({ session_id: 1 })
      if (url.startsWith('/api/sessions/1/next')) {
        const n = server.stored.size
        if (n && server.noNext) throw new TypeError('Failed to fetch')
        return json({
          done: false,
          card: {
            card_id: 10 + n,
            kind: 'guest',
            kind_label: 'Guest',
            state: 'review',
            level: 1,
            prompt: { initial: `f${n}-` },
            reps: 1,
            lapses: 0,
            buttons: [1, 2, 3, 4].map((r) => ({ rating: r, label: '', days: r, seconds: null })),
          },
          counts: { learning: 0, review: 5, new: 0 },
          reviewed: n,
        })
      }
      if (url === '/api/sessions/1/answer') {
        const key = (init!.headers as Record<string, string>)['Idempotency-Key']
        server.attempts.push({ key, at: body.answered_at })
        server.stored.set(key, server.stored.get(key) ?? body)
        if (server.hang) return new Promise<Response>(() => {})
        await server.held
        if (server.loseReply) {
          server.down = true
          throw new TypeError('Failed to fetch')
        }
        return json({ days: 3, seconds: null, due_at: '2027-01-28T03:00:00+00:00', title: 'f- Flora' })
      }
      if (/\/api\/cards\/\d+\/answer/.test(url))
        return json({ card_id: 10, kind: 'guest', used_by: [], item: { id: 1, initial: 'f-', name: 'Flora', notes: null } })
      return json({})
    }),
  )
}
async function open(hash = '#/review?mode=due') {
  window.history.replaceState(null, '', hash)
  render(
    <SettingsProvider initial={testSettings()}>
      <App />
    </SettingsProvider>,
  )
  // the card is here, with its answer loaded ahead: a key before that would go nowhere
  await waitFor(() => expect(document.querySelector('.reveal-row, .rating-panel')).not.toBeNull())
  await settle(400)
}
const initial = () => document.querySelector('.review .label-key, .review .lh-label, .review-body')?.textContent ?? ''
const waitLine = () => document.querySelector('.rate-wait span')?.textContent ?? null
const LINE = 'Ziying is not running. Your answer is kept and will be saved when it is back.'

beforeEach(() => {
  Object.assign(server, { down: false, loseReply: false, noNext: false, hang: false, held: null })
  server.stored.clear()
  server.attempts.length = 0
  clearApiCache()
  keptAnswer.drop()
  rateGuard.ms = 0
  checking.ms = 80
  window.HTMLMediaElement.prototype.pause = vi.fn()
  vi.stubGlobal('scrollTo', () => {})
  serve()
})
afterEach(() => {
  cleanup()
  checking.ms = 3000
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('an answer the server did not take', () => {
  it('the next card does not load: the message says the type, as the name could answer that card once it is here', async () => {
    await open()
    await press('Enter')
    server.noNext = true
    await press('3')
    await waitFor(() => expect(document.querySelector('.toast-text')?.textContent).toContain('Guest review rated Good'))
  })

  it('server stopped before rating: the card, the rating and the reason stay; saved once with its own time when it is back', async () => {
    await open()
    await press('Enter')
    server.down = true
    const before = Date.now()
    await press('3')
    const after = Date.now()
    expect(waitLine()).toBe(LINE)
    expect(screen.queryByText('Ziying is not running')).toBeNull() // no page instead of the review
    expect(initial()).toContain('Flora')
    const b = [...document.querySelectorAll<HTMLButtonElement>('.rate')]
    expect(b.map((x) => [x.disabled, x.getAttribute('aria-pressed')])).toEqual([
      [true, null],
      [true, null],
      [false, 'true'],
      [true, null],
    ])
    const timer = document.querySelector('.review-timer')!.textContent
    await settle(1300)
    expect(document.querySelector('.review-timer')!.textContent).toBe(timer) // it stands still
    await press('4') // nothing else can be rated meanwhile
    await press('3')
    expect(server.attempts).toHaveLength(0)
    server.down = false
    await waitFor(() => expect(initial()).toContain('f1-'))
    expect(server.attempts).toHaveLength(1)
    const [stored] = server.stored.values()
    expect(stored.rating).toBe(3)
    expect(Date.parse(stored.answered_at)).toBeGreaterThanOrEqual(before)
    expect(Date.parse(stored.answered_at)).toBeLessThanOrEqual(after)
    expect([keptAnswer.get(), sessionStorage.getItem('ziying-kept-answer'), waitLine()]).toEqual([null, null, null])
    expect(toastTexts()).toEqual(['f- Flora rated Good / Next review in 3 days'])
  }, 15000)

  it('stored, but the reply was lost: the same key and time again, one answer; the dialog does not claim it is unsaved', async () => {
    await open()
    await press('Enter')
    server.loseReply = true
    await press('4')
    await waitFor(() => expect(waitLine()).toBe(LINE))
    await press('Escape')
    expect(screen.getByRole('dialog', { name: 'Your last answer may not be saved' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }))
    server.loseReply = false
    server.down = false
    await waitFor(() => expect(initial()).toContain('f1-'))
    expect(server.stored.size).toBe(1)
    expect(new Set(server.attempts.map((a) => `${a.key} ${a.at}`)).size).toBe(1)
  }, 15000)

  it('a reload while it waits: the same card and rating, then saved in its session; from another address too', async () => {
    for (const at of ['#/review?mode=due', '#/library/words']) {
      server.down = false
      server.stored.clear()
      server.attempts.length = 0
      await open()
      await press('Enter')
      server.down = true
      await press('2')
      const kept = JSON.parse(sessionStorage.getItem('ziying-kept-answer')!)
      cleanup()
      keptAnswer.forget()
      await open(at)
      expect(window.location.hash).toBe('#/review?mode=due')
      await waitFor(() => expect(waitLine()).toBe(LINE))
      expect(document.querySelector('.rate[aria-pressed="true"]')!.getAttribute('data-rating')).toBe('2')
      expect(initial()).toContain('Flora')
      server.down = false
      await waitFor(() => expect(initial()).toContain('f1-'))
      expect(server.attempts).toEqual([{ key: kept.key, at: kept.body.answered_at }])
      cleanup()
    }
  }, 20000)

  it('a reload while the answer is on its way: sent again with its key, stored once', async () => {
    await open()
    await press('Enter')
    server.hang = true
    await press('3')
    expect(waitLine()).toBeNull()
    expect(server.stored.size).toBe(1) // stored, the reply never came
    cleanup()
    keptAnswer.forget()
    server.hang = false
    await open()
    await waitFor(() => expect(initial()).toContain('f1-'))
    expect([server.stored.size, new Set(server.attempts.map((a) => `${a.key} ${a.at}`)).size, keptAnswer.get()]).toEqual([1, 1, null])
  }, 15000)

  it('End while an answer is on its way: it is saved first, or the dialog asks', async () => {
    await open()
    await press('Enter')
    server.loseReply = true
    let release = () => {}
    server.held = new Promise<void>((done) => {
      release = done
    })
    // two presses, as a browser gives them: the page is drawn between them
    await press('3')
    await press('Escape')
    expect([server.attempts.length, window.location.hash, screen.queryByRole('dialog')]).toEqual([1, '#/review?mode=due', null]) // End waits for the reply
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/end'))).toBe(false)
    release()
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Your last answer may not be saved' })).toBeTruthy())
  }, 15000)

  it('without storage it is kept in memory', async () => {
    await open()
    await press('Enter')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('no')
    })
    server.down = true
    await press('3')
    expect(waitLine()).toBe(LINE)
    server.down = false
    await waitFor(() => expect(server.stored.size).toBe(1))
  }, 15000)

  it.each(['Escape', 'link'])(
    'leaving (%s) asks once; Stay stays, Leave without saving drops it for good',
    async (way) => {
      await open()
      await press('Enter')
      server.down = true
      await press('3')
      const leave = async () => {
        if (way === 'Escape') await press('Escape')
        else {
          await act(async () => {
            window.location.hash = '/library/words'
          })
          await settle(100)
        }
      }
      await leave()
      const dialog = screen.getByRole('dialog', { name: 'Your last answer is not saved yet' })
      expect([...dialog.querySelectorAll('.modal-foot button')].map((b) => b.textContent)).toEqual(['Stay', 'Leave without saving'])
      fireEvent.click(screen.getByRole('button', { name: 'Stay' }))
      await settle(300)
      expect(waitLine()).toBe(LINE)
      await leave()
      fireEvent.click(screen.getByRole('button', { name: 'Leave without saving' }))
      await settle(600)
      expect(window.location.hash).toBe(way === 'Escape' ? '#/' : '#/library/words')
      server.down = false
      await settle(300)
      expect([server.attempts.length, keptAnswer.get(), sessionStorage.getItem('ziying-kept-answer')]).toEqual([0, null, null])
    },
    15000,
  )
})

describe('the server gone at another moment of a review', () => {
  it('Undo says why it failed, not that there is nothing to undo', async () => {
    await open()
    await press('Enter')
    await press('3')
    await waitFor(() => expect(initial()).toContain('f1-'))
    server.down = true
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(toastTexts()).toEqual(['The rating was not undone / Ziying is not running']))
  })
  it('End leads out of the review', async () => {
    await open()
    await press('Enter')
    await press('3')
    await waitFor(() => expect(initial()).toContain('f1-'))
    server.down = true
    await press('Escape')
    await settle(500)
    expect(window.location.hash).toBe('#/summary/1')
    expect(document.querySelector('.page-frame:not([inert]) h1')!.textContent).toBe('Ziying is not running')
  })
})
