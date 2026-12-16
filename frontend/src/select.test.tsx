import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Field from './components/Field'
import { Modal } from './components/Pickers'
import Select from './components/Select'

afterEach(cleanup)
const COLOURS: [string, string][] = [['r', 'Red'], ['g', 'Green'], ['b', 'Blue'], ['bk', 'Black']]

function Picker({ start = '', onChange }: { start?: string; onChange?: (v: string) => void }) {
  const [v, setV] = useState(start)
  return <Field label="Colour" hint="Any"><Select value={v} options={COLOURS} onChange={(x) => { setV(x); onChange?.(x) }} /></Field>
}
const box = () => screen.getByRole('combobox', { name: 'Colour' })
const key = (k: string, more: object = {}) => fireEvent.keyDown(document.activeElement!, { key: k, ...more })
const active = () => document.getElementById(box().getAttribute('aria-activedescendant') ?? '')?.textContent
const shown = () => box().querySelector('.select-text')!.textContent

describe('the shared select', () => {
  it('is named by its field; arrows, Home and End move, Enter picks, the chosen option is checked', () => {
    render(<Picker />)
    expect(document.getElementById(box().getAttribute('aria-describedby')!)!.textContent).toBe('Any')
    expect(shown()).toBe('Choose…')
    box().focus()
    key('ArrowDown')
    expect(box().getAttribute('aria-expanded')).toBe('true')
    expect(active()).toBe('Red')
    key('End'); expect(active()).toBe('Black')
    key('ArrowDown'); expect(active()).toBe('Black')
    key('Home'); key('ArrowDown'); expect(active()).toBe('Green')
    key('Enter')
    expect(shown()).toBe('Green')
    expect(box().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(box())
    key(' ')
    const chosen = screen.getByRole('option', { selected: true })
    expect(chosen.textContent).toBe('Green')
    expect(chosen.querySelector('svg')).not.toBeNull()
  })

  it('a typed letter jumps, the same one again goes on, more letters narrow; Tab picks, Esc leaves the value', () => {
    vi.useFakeTimers()
    try {
      const picked: string[] = []
      render(<Picker onChange={(v) => picked.push(v)} />)
      box().focus()
      key('b'); expect(active()).toBe('Blue')
      key('b'); expect(active()).toBe('Black')
      vi.advanceTimersByTime(1000)
      key('b'); key('l'); key('u'); expect(active()).toBe('Blue')
      key('Escape')
      expect(picked).toEqual([])
      key('ArrowDown'); key('ArrowDown'); key('Tab')
      expect(picked).toEqual(['g'])
    } finally { vi.useRealTimers() }
  })

  it('in a dialog: the first Esc closes the list, the second the dialog', async () => {
    const onClose = vi.fn()
    render(<Modal title="Paint" onClose={onClose}><Picker start="r" /></Modal>)
    box().focus()
    key('Enter')
    expect(screen.getByRole('listbox')).toBeTruthy()
    await act(async () => { key('Escape') })
    expect(onClose).not.toHaveBeenCalled()
    expect(box().getAttribute('aria-expanded')).toBe('false')
    key('Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a press outside closes it', () => {
    render(<Picker />)
    fireEvent.click(box())
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.mouseDown(document.body)
    expect(box().getAttribute('aria-expanded')).toBe('false')
  })

  it('no native select is left in the frontend', () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
      const p = join(dir, n)
      return statSync(p).isDirectory() ? files(p) : /\.(tsx?|css)$/.test(n) && !/\.test\./.test(n) ? [p] : []
    })
    const native = /<select\b|<option\b|createElement\(\s*['"]select['"]|(^|[\s,>])select(?=[\s.:,[{])[^;]*\{/m
    expect(files(join(process.cwd(), 'src')).filter((f) => {
      const text = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      return f.endsWith('.css') ? native.test(text) : /<select\b|<option\b|createElement\(\s*['"]select['"]/.test(text)
    })).toEqual([])
  })
})

describe('the dialogs of guests and objects', () => {
  const press = async (init: object) => { await act(async () => { fireEvent.keyDown(document.activeElement!, init); await new Promise((r) => setTimeout(r, 0)) }) }
  const serve = (fn: (url: string, method: string, body: unknown) => unknown) => {
    const calls: { url: string; method: string; body: unknown }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const c = { url: String(url), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }
      calls.push(c)
      const r = fn(c.url, c.method, c.body)
      return r === undefined ? new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })
        : new Response(JSON.stringify(r), { status: 200, headers: { 'content-type': 'application/json' } })
    }))
    return calls
  }
  afterEach(() => vi.unstubAllGlobals())

  it('New guest: Custom shows a field for its name, which is saved with the guest', async () => {
    const calls = serve((url, method) => (method === 'POST' ? { id: 1, initial: 'f-', name: 'F', category: 'custom', notes: null } : url.includes('/guests') ? [] : {}))
    const { default: GuestsPage } = await import('./pages/Guests')
    const { SettingsProvider } = await import('./settings')
    const { testSettings } = await import('./testUtils')
    await act(async () => { render(<SettingsProvider initial={testSettings()}><GuestsPage params={new URLSearchParams()} /></SettingsProvider>) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'New guest' })) })
    fireEvent.change(screen.getByLabelText('Initial'), { target: { value: 'f-' } })
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'F' } })
    expect(screen.queryByLabelText('Custom label')).toBeNull()
    screen.getByLabelText('Category').focus()
    await press({ key: 'ArrowDown' }); await press({ key: 'End' }); await press({ key: 'Enter' })
    fireEvent.change(screen.getByLabelText('Custom label'), { target: { value: 'Family' } })
    await press({ key: 'Enter', ctrlKey: true })
    expect(calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.url, c.body])).toEqual([
      ['POST', '/api/content/guests', { initial: 'f-', name: 'F', category: 'custom', level: null, notes: null }],
      ['PUT', '/api/settings', { guest_custom_category_label: 'Family' }],
    ])
  })

  it('New object: the box says what to do, then looks the glyph up 200 ms after the last letter', async () => {
    const calls = serve((url) => (url.startsWith('/resources/strokes/') ? undefined : url.includes('/objects') ? [] : {}))
    const { default: ObjectsPage } = await import('./pages/Objects')
    await act(async () => { render(<ObjectsPage params={new URLSearchParams()} />) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'New object' })) })
    const visual = () => document.querySelector('.dialog-visual-box')!.textContent
    expect(visual()).toBe('Type a glyph to see its strokes')
    fireEvent.change(screen.getByLabelText('Glyph'), { target: { value: 'x' } })
    fireEvent.change(screen.getByLabelText('Glyph'), { target: { value: 'xy' } })
    await act(async () => { await new Promise((r) => setTimeout(r, 260)) })
    expect(calls.filter((c) => c.url.startsWith('/resources')).map((c) => c.url)).toEqual(['/resources/strokes/xy.json'])
    expect(visual()).toBe('No stroke data for this glyph')
    expect(screen.queryByRole('button', { name: 'Replay the stroke order' })).toBeNull()
  })
})
