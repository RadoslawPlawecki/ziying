// The API client: idempotency keys on writes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, clearApiCache } from './api'

type Sent = { method: string; url: string; key: string | null }

function stubFetch(delay = 0) {
  const sent: Sent[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    sent.push({ method: init?.method ?? 'GET', url, key: headers['Idempotency-Key'] ?? null })
    if (delay) await new Promise((r) => setTimeout(r, delay))
    return new Response(JSON.stringify({ url }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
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

  it('a caller\'s key is sent as it is; a dropped connection is retried once with the same key', async () => {
    let n = 0
    const keys: (string | null)[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      keys.push(((init?.headers ?? {}) as Record<string, string>)['Idempotency-Key'] ?? null)
      if (n++ === 0) throw new TypeError('Failed to fetch')
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
    await api.post('/api/sessions/1/answer', { card_id: 1, rating: 3 }, { key: 'card-7' })
    expect(keys).toEqual(['card-7', 'card-7'])
  })
})
