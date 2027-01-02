// The API client: idempotency keys on writes, and the cache a write drops (stale-while-revalidate).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { affects, api, clearApiCache, isFresh, isHanzi, peek } from './api'

type Sent = { method: string; url: string; key: string | null }

function stubFetch(delay = 0) {
  const sent: Sent[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>
      sent.push({ method: init?.method ?? 'GET', url, key: headers['Idempotency-Key'] ?? null })
      if (delay) await new Promise((r) => setTimeout(r, delay))
      return new Response(JSON.stringify({ url }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  return sent
}

beforeEach(() => clearApiCache())
afterEach(() => vi.unstubAllGlobals())

describe('idempotency keys', () => {
  it('every write carries a key, a read none; the same write sent again while the first is on its way gets its key', async () => {
    const sent = stubFetch(10)
    await api.get('/api/sidebar')
    await Promise.all([api.post('/api/content/objects', { glyph: '冫' }), api.post('/api/content/objects', { glyph: '冫' })])
    await api.post('/api/content/objects', { glyph: '冫' }) // later: a new action, a new key
    await api.put('/api/settings', { new_per_day: 5 })
    await api.del('/api/content/objects/1')
    const [read, a, b, later, put, del] = sent
    expect(read.key).toBeNull()
    expect(a.key).toBeTruthy()
    expect(b.key).toBe(a.key)
    expect(later.key).not.toBe(a.key)
    expect([put.key, del.key].every(Boolean)).toBe(true)
  })

  it("a caller's key is sent as it is; a dropped connection is retried once with the same key", async () => {
    let n = 0
    const keys: (string | null)[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        keys.push(((init?.headers ?? {}) as Record<string, string>)['Idempotency-Key'] ?? null)
        if (n++ === 0) throw new TypeError('Failed to fetch')
        return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )
    await api.post('/api/sessions/1/answer', { card_id: 1, rating: 3 }, { key: 'card-7' })
    expect(keys).toEqual(['card-7', 'card-7'])
  })
})

describe('the cache a write drops', () => {
  it('an answer drops counts and lists but keeps the settings and the backups; a backup drops only the backups', async () => {
    const answer = affects('/api/sessions/3/answer')
    expect(['/api/dashboard', '/api/sidebar', '/api/levels', '/api/content/characters', '/api/forecast?days=30'].every(answer)).toBe(true)
    expect(['/api/settings', '/api/backups', '/api/about'].some(answer)).toBe(false)
    expect(affects('/api/cards/12/suspend')('/api/dashboard')).toBe(true)
    expect(affects('/api/content/objects')('/api/settings')).toBe(false)
    expect(affects('/api/content/objects')('/api/content/characters')).toBe(true)
    const backup = affects('/api/backups')
    expect([backup('/api/backups'), backup('/api/dashboard')]).toEqual([true, false])
    expect(affects('/api/settings')('/api/about')).toBe(true) // settings, restore, import: everything
  })

  it('fresh copies open their page at once; a write drops the ones it affects, and the rest stay', async () => {
    stubFetch()
    await api.get('/api/dashboard')
    await api.get('/api/settings')
    expect([isFresh('/api/dashboard'), isFresh('/api/settings')]).toEqual([true, true])
    await api.post('/api/sessions/1/answer', { card_id: 1, rating: 3 })
    expect(peek('/api/dashboard')).toBeNull()
    expect(isFresh('/api/dashboard')).toBe(false)
    expect(isFresh('/api/settings')).toBe(true)
  })

  it('a copy older than a minute is no longer fresh', async () => {
    stubFetch()
    const now = Date.now()
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now)
    await api.get('/api/levels')
    spy.mockReturnValue(now + 61_000)
    expect(isFresh('/api/levels')).toBe(false)
    expect(peek('/api/levels')).not.toBeNull() // still there to show under a refresh, but the page waits
    spy.mockRestore()
  })
})

it('a Chinese character, a compatibility one too, and no Korean one', () => {
  expect(['好', '\uF900', '한', 'a'].map(isHanzi)).toEqual([true, true, false, false])
})
