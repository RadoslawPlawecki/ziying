// New word fills in its level: the highest of its characters' (content.word_level() on the server), whose it is behind the "?"
// after the label, a character not added yet said under the field, a level typed by hand kept until the word changes, nothing carried to the next word.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsProvider } from './settings'
import { mockFetch, testSettings, tick } from './testUtils'

// 总 level 13, 是 level 10; 口 not added
const LEVELS: Record<string, { level: number | null; from: string | null; missing: string[] }> = {
  总是: { level: 13, from: '总', missing: [] },
  是口: { level: 10, from: '是', missing: ['口'] },
  口口: { level: null, from: null, missing: ['口'] },
  是是: { level: 10, from: '是', missing: [] },
}
let posted: Record<string, unknown>[]
beforeEach(() => {
  vi.resetModules()
  posted = []
  mockFetch((url, method, body) => {
    if (url.startsWith('/api/words/level')) return LEVELS[decodeURIComponent(url.split('text=')[1])]
    if (url.startsWith('/api/words/dictionary')) return { available: true, entries: [] }
    if (url === '/api/content/words' && method === 'POST') {
      posted.push(body as Record<string, unknown>)
      return { id: posted.length, text: (body as { text: string }).text, pinyin: 'x', level: 1 }
    }
    return {}
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

let closed = 0
async function open(initial?: { text: string; pinyin: string; meaning: string }) {
  const { default: NewWordDialog } = await import('./components/NewWordDialog')
  closed = 0
  render(
    <SettingsProvider initial={testSettings()}>
      <NewWordDialog
        initial={initial}
        onCreated={() => {}}
        onUndone={() => {}}
        onClose={() => {
          closed++
        }}
      />
    </SettingsProvider>,
  )
  await act(async () => {
    await tick()
  })
  const dialog = screen.getByRole('dialog')
  const box = (name: RegExp) => within(dialog).getByRole('textbox', { name }) as HTMLInputElement
  const hint = () => dialog.querySelector('.field-level .field-hint, .field-level [id$="-help"]')?.textContent ?? null
  /** what the "?" after the label says, null without one; it opens on hover */
  const help = () => {
    const b = within(dialog).queryByRole('button', { name: 'How the level was chosen' })
    if (!b) return null
    fireEvent.mouseEnter(b)
    const said = screen.getByRole('tooltip').textContent
    fireEvent.mouseLeave(b)
    return said
  }
  return { dialog, word: () => box(/^Word/), level: () => box(/^Level/), hint, help }
}
const type = (el: HTMLInputElement, value: string) => fireEvent.change(el, { target: { value } })

describe('New word: the level', () => {
  it('the highest level of its characters wins, and says whose it is', async () => {
    const d = await open()
    type(d.word(), '总是')
    await waitFor(() => expect(d.level().value).toBe('13'))
    expect([d.hint(), d.help()]).toEqual([null, 'Taken from 总, the character with the highest level. You can change it.'])
  })

  it('a character not added yet: the others decide and it is named; none added: the field stays empty', async () => {
    const d = await open()
    type(d.word(), '是口')
    await waitFor(() => expect(d.level().value).toBe('10'))
    expect([d.hint(), d.help()]).toEqual(['口 is not added yet', 'Taken from 是, the character with the highest level. You can change it.'])
    type(d.word(), '口口')
    await waitFor(() => expect(d.hint()).toBe('口 is not added yet'))
    expect([d.level().value, d.help()]).toEqual(['', null]) // filled by the app before: taken away with the word; nothing to explain
  })

  it('a level typed by hand stays; a changed word works it out again', async () => {
    const d = await open()
    type(d.word(), '总是')
    await waitFor(() => expect(d.level().value).toBe('13'))
    type(d.level(), '20')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300))
    })
    expect([d.level().value, d.hint(), d.help()]).toEqual(['20', null, 'Suggested: 13, from 总, the character with the highest level.'])
    type(d.word(), '是是')
    await waitFor(() => expect(d.level().value).toBe('10'))
  })

  it('the "?" is a button after the field, so Tab reaches Level first; Esc closes its tooltip, not the dialog', async () => {
    const d = await open()
    expect(d.help()).toBeNull()
    type(d.word(), '总是')
    await waitFor(() => expect(d.level().value).toBe('13'))
    const b = within(d.dialog).getByRole('button', { name: 'How the level was chosen' })
    expect(d.level().compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(b)
    expect(screen.getByRole('tooltip').id).toBe(b.getAttribute('aria-describedby'))
    fireEvent.keyDown(b, { key: 'Escape' })
    expect([screen.queryByRole('tooltip'), closed]).toEqual([null, 0])
    fireEvent.click(b)
    fireEvent.pointerDown(d.word()) // a tap elsewhere
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('opened from a suggestion: the level is filled in and the focus goes to Create, nothing being missing', async () => {
    const d = await open({ text: '总是', pinyin: 'zǒngshì', meaning: 'always' })
    await waitFor(() => expect(d.level().value).toBe('13'))
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('.btn.primary')))
    // the filled-in level is the app's, not a change of the user's: Esc closes without asking
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect([closed, screen.queryByText(/^Discard this new/)]).toEqual([1, null])
  })

  it('Create and add another: the next word gets its own level, none carried over', async () => {
    const d = await open()
    type(d.word(), '总是')
    await waitFor(() => expect(d.level().value).toBe('13'))
    type(within(d.dialog).getByRole('textbox', { name: /^Pinyin/ }) as HTMLInputElement, 'zǒngshì')
    type(within(d.dialog).getByRole('textbox', { name: /^Meaning/ }) as HTMLInputElement, 'always')
    fireEvent.click(within(d.dialog).getByRole('button', { name: /^Create and add another/ }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].level).toBe(13)
    await waitFor(() => expect(d.word().value).toBe(''))
    expect(d.level().value).toBe('')
    type(d.word(), '是是')
    await waitFor(() => expect(d.level().value).toBe('10'))
  })
})
