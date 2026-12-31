// Import and backup: the preview loads by itself from the file's content, read once; Apply sends the same content.
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import { guessKind } from './importFile'
import ImportPage from './pages/ImportExport'
import { SettingsProvider } from './settings'
import { errorResponse, testSettings, tick } from './testUtils'

afterEach(() => {
  cleanup()
  clearApiCache()
  vi.unstubAllGlobals()
})

// jsdom's files cannot be read by themselves yet
const read = (b: Blob): Promise<string> =>
  new Promise((ok) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.readAsText(b)
  })
Blob.prototype.arrayBuffer ??= async function (this: Blob) {
  return new Uint8Array([...(await read(this))].map((c) => c.charCodeAt(0))) as unknown as ArrayBuffer
}

const report = (over = {}) => ({
  dry_run: true,
  applied: false,
  counts: { characters: { added: 12, updated: 3, unchanged: 112 } },
  changes: [],
  changes_total: 0,
  warnings: [],
  errors: [],
  cards_created: 24,
  ...over,
})
interface Sent {
  name: string
  text: string
  dry: string
  entity: string | null
}

async function show(answer: (s: Sent, n: number) => unknown = (s) => report(s.dry === 'false' ? { dry_run: false, applied: true } : {})) {
  const sent: Sent[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      let out: unknown = {}
      if (url === '/api/backups') out = { folder: 'b', data_folder: 'C:/data', backups: [{ name: 'a.zip', size: 6000, modified: '2026-12-30T13:00:00' }] }
      if (url === '/api/import') {
        const fd = init!.body as FormData,
          f = fd.get('file') as File
        const s = { name: f.name, text: await read(f), dry: String(fd.get('dry_run')), entity: fd.get('entity') as string | null }
        sent.push(s)
        out = await answer(s, sent.length)
      }
      return out instanceof Response ? out : new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  const view = render(
    <SettingsProvider initial={testSettings()}>
      <ImportPage />
    </SettingsProvider>,
  )
  await act(async () => {
    await tick()
  })
  const input = () => view.container.querySelector<HTMLInputElement>('.import-row input[type=file]')!
  // done once the page has settled: the file read, its answer drawn, nothing more on its way
  const settle = async () => {
    let last = ''
    for (let same = 0; same < 4;) {
      await act(async () => {
        await tick()
      })
      const now = view.container.innerHTML + sent.length
      same = now === last ? same + 1 : 0
      last = now
    }
  }
  const choose = async (f: File) => {
    fireEvent.change(input(), { target: { files: [f] } })
    await settle()
  }
  const card = () => view.container.querySelector<HTMLElement>('.import-card')!
  const buttons = () => [...card().querySelectorAll('.import-row .btn')].map((b) => b.textContent)
  return { ...view, sent, settle, input, choose, card, buttons }
}
const file = (name: string, text = 'x') => new File([text], name)

describe('Import content', () => {
  it('before a file: a sentence, Choose file and what it takes; no Preview, no Apply, nothing greyed out', async () => {
    const v = await show()
    expect(v.buttons()).toEqual(['Choose file'])
    expect(v.card().querySelector('.import-row')!.textContent).toBe('Choose fileJSON or CSV')
    expect(v.card().querySelector('[aria-disabled], :disabled, .is-off')).toBeNull()
    expect(v.card().textContent).not.toMatch(/No file chosen|Choose a file first/)
    expect([...v.card().querySelectorAll('.csv-templates a')].map((a) => a.textContent)).toEqual([
      'Characters',
      'Words',
      'Guests',
      'Places',
      'Spots',
      'Objects',
    ])
    expect(v.card().querySelector('details')!.open).toBe(false)
  })

  it('the preview comes by itself; Apply sends what was read when the file was chosen; then Imported and Choose file', async () => {
    const v = await show()
    let text = 'first'
    const f = file('my-characters.csv')
    f.arrayBuffer = async () => new Uint8Array([...text].map((c) => c.charCodeAt(0))) as unknown as ArrayBuffer
    await v.choose(f)
    expect(v.sent).toEqual([{ name: 'my-characters.csv', text: 'first', dry: 'true', entity: 'characters' }])
    expect(v.buttons()).toEqual(['Change', 'Cancel', 'Apply'])
    expect([...v.card().querySelectorAll('.import-counts th')].map((t) => t.textContent)).toEqual(['Preview', 'Added', 'Updated', 'Unchanged'])
    expect([...v.card().querySelectorAll('.import-counts td')].map((t) => t.textContent)).toEqual(['Characters', '12', '3', '112'])
    expect(v.card().textContent).toContain('24 new review cards')
    text = 'changed on disk'
    fireEvent.click(v.getByText('Apply'))
    await v.settle()
    expect(v.sent[1]).toEqual({ name: 'my-characters.csv', text: 'first', dry: 'false', entity: 'characters' })
    expect(v.card().querySelector('.import-counts th')!.textContent).toBe('Imported')
    expect(v.buttons()).toEqual(['Choose file'])
    expect(document.activeElement).toBe(v.input())
  })

  it('problems: all of them in place of the table, no Apply; the same file can be chosen again', async () => {
    const v = await show((_, n) => report(n === 1 ? { counts: {}, errors: ['guest q-: name is missing', 'guest x-: You can have at most 12 categories'] } : {}))
    await v.choose(file('bad.json', 'a'))
    expect(v.buttons()).toEqual(['Change', 'Cancel'])
    expect([...v.card().querySelectorAll('.import-lines li')].map((l) => l.textContent)).toEqual([
      'guest q-: name is missing',
      'guest x-: You can have at most 12 categories',
    ])
    expect(v.card().textContent).toContain('Fix the file, then choose it again.')
    expect(v.card().querySelector('.import-counts')).toBeNull()
    expect(v.input().value).toBe('')
    await v.choose(file('bad.json', 'b'))
    expect(v.sent[1].text).toBe('b')
    expect(v.buttons()).toEqual(['Change', 'Cancel', 'Apply'])
  })

  it('a file the server cannot read at all is one problem; a stopped server is not the file’s fault', async () => {
    const v = await show(() => errorResponse(400, { detail: 'Invalid JSON: line 1' }))
    await v.choose(file('x.json'))
    expect([...v.card().querySelectorAll('.import-lines li')].map((l) => l.textContent)).toEqual(['Invalid JSON: line 1'])
    cleanup()
    clearApiCache()
    const w = await show(() => {
      throw new TypeError('Failed to fetch')
    })
    await w.choose(file('x.json'))
    await waitFor(() => expect(w.card().querySelector('.part-error')).not.toBeNull())
    expect(w.card().textContent).not.toContain('Fix the file')
    expect(w.buttons()).toEqual(['Change', 'Cancel'])
  })

  it('a CSV whose name says nothing: asks, then previews; a guess can be changed; Cancel goes back', async () => {
    const v = await show()
    await v.choose(file('list.csv'))
    expect(v.sent).toHaveLength(0)
    expect(v.card().querySelector('.import-row')!.textContent).toContain('What does it hold?')
    const pick = async (name: string) => {
      fireEvent.click(v.getByLabelText('What the CSV file holds'))
      fireEvent.click([...document.querySelectorAll('[role=option]')].find((o) => o.textContent === name)!)
      await v.settle()
    }
    await pick('Words')
    expect(v.sent.map((s) => s.entity)).toEqual(['words'])
    await pick('Guests')
    expect(v.sent.map((s) => s.entity)).toEqual(['words', 'guests'])
    await act(async () => {
      fireEvent.click(v.getByText('Cancel'))
    })
    expect(v.buttons()).toEqual(['Choose file'])
    expect(v.card().querySelector('.import-counts')).toBeNull()
  })

  it('a file that cannot be read: said under Choose file; an answer that comes late is not shown', async () => {
    const late: ((r: unknown) => void)[] = []
    const v = await show((_, n) =>
      n === 1
        ? new Promise((r) => {
            late.push(r)
          })
        : report({ cards_created: 7 }),
    )
    const gone = file('x.json')
    gone.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotFoundError'))
    await v.choose(gone)
    expect(v.card().querySelector('.field-error')!.textContent).toMatch(/^This file can’t be read/)
    expect(v.buttons()).toEqual(['Choose file'])
    await v.choose(file('one.json'))
    await v.choose(file('two.json'))
    expect(v.card().querySelector('.field-error')).toBeNull()
    await act(async () => {
      late[0](report({ cards_created: 99 }))
      await tick()
    })
    expect(v.card().textContent).toContain('7 new review cards')
  })

  it('guesses the kind as the command line does', () => {
    expect(['my-characters.csv', 'Words 2.csv', 'guest.csv', 'places.csv', 'spots.csv', 'object-list.csv', 'list.csv'].map(guessKind)).toEqual([
      'characters',
      'words',
      'guests',
      'places',
      'spots',
      'objects',
      null,
    ])
  })
})
