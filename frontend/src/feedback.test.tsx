import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CreatePlaceDialog } from './components/Pickers'
import { Heatmap } from './pages/Dashboard'
import SettingsPage from './pages/Settings'
import { DEFAULT_LABELS, SettingsProvider } from './settings'
import type { SettingsResponse } from './api'

const SETTINGS = {
  settings: { labels: {}, appearance_mode: 'dark' },
  category_labels: { male: 'Male', female: 'Female', fictional: 'Fictional', custom: 'Custom' },
  labels: { preset: 'custom', labels: DEFAULT_LABELS, presets: {}, preset_titles: {}, keys: Object.keys(DEFAULT_LABELS) },
} as unknown as SettingsResponse

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('activity', () => {
  it('shows the points and reviews of a day, today by default', () => {
    const days = [
      { date: '2026-12-04', count: 3, points: 7 },
      { date: '2026-12-05', count: 0, points: 0 },
      { date: '2026-12-06', count: 2, points: 6 },
    ]
    render(<SettingsProvider initial={SETTINGS}><Heatmap days={days} /></SettingsProvider>)
    expect(screen.getByText(/Today: 6 points · 2 reviews/)).toBeTruthy()
    const day = screen.getByRole('button', { name: /4 December 2026: 7 points · 3 reviews/ })
    fireEvent.click(day)
    expect(document.querySelector('.heat-readout')?.textContent).toContain('7 points · 3 reviews')
    // the totals moved into the numbers beside the heatmap (each: label, then value)
    const stats = document.querySelector('.activity-stats')?.textContent ?? ''
    expect(stats).toContain('reviews in 16 weeks · 13 points')
    expect(stats).toContain('longest streak–') // not given here
    expect(stats).toContain('points on the best day, 4 December7')
  })

  it('shows recall and the typical answer time of the last 30 days', () => {
    const days = [{ date: '2026-12-06', count: 4, points: 10 }]
    render(<SettingsProvider initial={SETTINGS}><Heatmap days={days} activity={{ days: 30, answers: 4, recall: 0.75, median_think_ms: 3200 }} longestStreak={5} /></SettingsProvider>)
    const stats = document.querySelector('.activity-stats')?.textContent ?? ''
    expect(stats).toContain('recalled, last 30 days75%')
    expect(stats).toContain('typical answer time3.2 s')
    expect(stats).toContain('longest streak5 days')
  })
})

describe('creating from the character editor', () => {
  it('a new place gets the character’s level, which can be changed', async () => {
    const posted: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      posted.push(JSON.parse(String(init?.body)))
      return new Response(JSON.stringify({ id: 4, final: '-ei', name: 'Flat', level: 3 }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
    const created = vi.fn()
    render(<SettingsProvider initial={SETTINGS}><CreatePlaceDialog text="-ei" level="3" onClose={() => {}} onCreated={created} /></SettingsProvider>)
    const level = screen.getByLabelText(/Level/) as HTMLInputElement
    expect(level.value).toBe('3')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Flat' } })
    fireEvent.change(level, { target: { value: '5' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Create/ })) })
    expect(posted).toEqual([{ final: '-ei', name: 'Flat', level: 5 }])
    expect(created).toHaveBeenCalled()
  })
})

describe('reset progress', () => {
  it('needs the phrase typed by hand before it resets', async () => {
    const posted: { url: string; body: unknown }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (init?.method === 'POST') { posted.push({ url, body: JSON.parse(String(init.body)) }); return json({ reviews: 5, cards: 31, backup: 'ziying-before-reset-progress-x.zip' }) }
      if (url === '/api/progress') return json({ reviews: 5, sessions: 2, cards_started: 4, cards: 31, mastered: 0, milestones: 0, phrase: 'reset progress' })
      if (url === '/api/settings') return json({ ...SETTINGS, settings: { ...SETTINGS.settings, scheduler: { name: 'sm2-steps', params: {} } }, version: '0.2.0' })
      if (url === '/api/resources') return json({ resources: [], job: { running: false, log: [] }, ffmpeg: true, folder: '' })
      return json({})
    }))
    render(<SettingsProvider initial={SETTINGS}><SettingsPage /></SettingsProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Reset progress…' }))
    const dialog = screen.getByRole('dialog')
    const go = screen.getAllByRole('button', { name: 'Reset progress' }).find((b) => dialog.contains(b)) as HTMLButtonElement
    expect(go.disabled).toBe(true)
    const input = dialog.querySelector('input') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'reset' } })
    expect(go.disabled).toBe(true)
    fireEvent.submit(go.closest('form')!)
    expect(posted).toEqual([])
    fireEvent.change(input, { target: { value: 'Reset progress' } })
    expect(go.disabled).toBe(false)
    await act(async () => { fireEvent.click(go) })
    expect(posted).toEqual([{ url: '/api/progress/reset', body: { phrase: 'Reset progress' } }])
    expect(await screen.findByText(/Backup made first: ziying-before-reset-progress-x.zip/)).toBeTruthy()
  })
})

describe('deleting is behind suspending', () => {
  it('the delete dialog offers Suspend first and deletes only after the key is typed', async () => {
    const { DeleteDialog } = await import('./components/ItemActions')
    const onDelete = vi.fn(async () => {})
    const onSuspend = vi.fn(async () => {})
    const onClose = vi.fn()
    render(<DeleteDialog what="土" keyText="土" suspended={false} onDelete={onDelete} onSuspend={onSuspend} onClose={onClose} />)
    const del = screen.getByRole('button', { name: 'Delete for good' }) as HTMLButtonElement
    expect(del.disabled).toBe(true)
    fireEvent.submit(del.closest('form')!)
    expect(onDelete).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Suspend from review instead' })) })
    expect(onSuspend).toHaveBeenCalled()
    expect(onDelete).not.toHaveBeenCalled()
    cleanup()
    render(<DeleteDialog what="土" keyText="土" suspended onDelete={onDelete} onSuspend={onSuspend} onClose={onClose} />)
    expect(screen.queryByRole('button', { name: 'Suspend from review instead' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '土' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete for good' })) })
    expect(onDelete).toHaveBeenCalledTimes(1)
  })
})

describe('typing a hanzi fills in what it can', () => {
  it('fills keyword, pinyin, tone, guest and place, and says so', async () => {
    window.HTMLCanvasElement.prototype.getContext = (() => null) as never
    window.localStorage.setItem('ziying-last-level', '3')
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } })
      if (url.startsWith('/api/dictionary/')) return json({
        hanzi: '土', dictionary_installed: true, strokes_installed: true,
        readings: [{ pinyin: 'tǔ', numbered: 'tu3', tone: 3, gloss: 'Tu ethnic group/earth/dust/clay', short_gloss: 'Tu ethnic group; earth; dust; clay', syllable: 'tu3', audio_url: '/media/audio/tu3.mp3' }],
      })
      if (url.startsWith('/api/suggest/palace')) return json({
        guest: { id: 1, initial: 't-', name: 'Tom', category: 'male', category_label: 'Male' },
        place: { id: 2, final: '-u', name: 'Bakery', spots: [] },
      })
      if (url.startsWith('/api/spot')) return json({ spot: { place_id: 2, tone: 3, name: 'Oven', notes: null, named: true } })
      return json({}, 404)
    }))
    const { default: CharacterEditor } = await import('./pages/CharacterEditor')
    render(<SettingsProvider initial={SETTINGS}><CharacterEditor id={null} /></SettingsProvider>)
    fireEvent.change(screen.getByLabelText('Hanzi'), { target: { value: '土' } })
    await act(async () => { await new Promise((r) => setTimeout(r, 400)) })
    expect((screen.getByLabelText(/^Keyword/) as HTMLInputElement).value).toBe('earth')
    expect((screen.getByPlaceholderText('tǔ or tu3') as HTMLInputElement).value).toBe('tǔ')
    expect((screen.getByLabelText('Level') as HTMLInputElement).value).toBe('3')
    expect(document.body.textContent).toContain('Tom')
    expect(document.body.textContent).toContain('Bakery')
    const hint = document.querySelector('.auto-hint')?.textContent ?? ''
    for (const w of ['keyword', 'pinyin', 'tone', 'level', 'guest', 'place']) expect(hint).toContain(w)
    // editing a field takes it off the list
    fireEvent.change(screen.getByLabelText(/^Keyword/), { target: { value: 'soil' } })
    expect(document.querySelector('.auto-hint')?.textContent).not.toContain('keyword')
  })
})

describe('toast', () => {
  it('shows a confirmation with a link and goes away on its own', async () => {
    const { default: ToastHost, showToast } = await import('./components/Toast')
    render(<ToastHost ms={50} />)
    act(() => showToast({ text: '十 added to level 1', detail: 'Its 2 cards are ready for review.', link: { label: 'Open', href: '#/characters/1' } }))
    expect(document.querySelector('.toast-title')?.textContent).toBe('十 added to level 1')
    expect(document.querySelector('.toast-title [lang="zh-CN"]')?.textContent).toBe('十')
    expect(screen.getByText('Its 2 cards are ready for review.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('#/characters/1')
    await act(async () => { await new Promise((r) => setTimeout(r, 80)) })
    expect(document.querySelector('.toast-title')).toBeNull()
  })
  it('says where a saved character went and whether it can be reviewed', async () => {
    const { savedMessage } = await import('./pages/CharacterEditor')
    expect(savedMessage({ hanzi: '十', level: 1, missing: [] }, true))
      .toEqual({ text: '十 added to level 1', detail: 'Its 2 cards are ready for review.' })
    expect(savedMessage({ hanzi: '十', level: 1, missing: [] }, false).text).toBe('十 updated (level 1)')
    expect(savedMessage({ hanzi: '十', level: 1, missing: ['guest'] }, true).detail).toMatch(/needs attention/)
  })
})

describe('grouping by level', () => {
  it('orders levels from the lowest and puts rows without a level last', async () => {
    const { groupRows, levelOrder } = await import('./components/LibraryHeader')
    const rows = [{ l: 3 }, { l: null }, { l: 1 }, { l: 3 }]
    const groups = groupRows(rows, (r) => String(r.l ?? 'none'), (k) => (k === 'none' ? 'No level yet' : `Level ${k}`), levelOrder('asc'))
    expect(groups.map((g) => [g.label, g.count])).toEqual([['Level 1', 1], ['Level 3', 2], ['No level yet', 1]])
    // descending: the highest level first, rows without a level still last
    expect(groupRows(rows, (r) => String(r.l ?? 'none'), String, levelOrder('desc')).map((g) => g.key)).toEqual(['3', '1', 'none'])
  })
})

describe('level cell', () => {
  it('asks for a level when there is neither its own nor one from characters', async () => {
    const { LevelCell } = await import('./components/EditCell')
    const onSave = vi.fn(async () => {})
    render(<LevelCell item={{ level: null, level_from_characters: null }} name="丨" onSave={onSave} />)
    const input = screen.getByLabelText('Level of 丨')
    expect(input.getAttribute('placeholder')).toBe('Set level')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    fireEvent.change(input, { target: { value: '3' } })
    fireEvent.blur(input)
    expect(onSave).toHaveBeenCalledWith(3)
  })
  it('shows the level from characters greyed, without a warning', async () => {
    const { LevelCell } = await import('./components/EditCell')
    render(<LevelCell item={{ level: null, level_from_characters: 2 }} name="一" onSave={async () => {}} />)
    const input = screen.getByLabelText('Level of 一')
    expect(input.getAttribute('placeholder')).toBe('2')
    expect(input.getAttribute('aria-invalid')).toBeNull()
  })
})
