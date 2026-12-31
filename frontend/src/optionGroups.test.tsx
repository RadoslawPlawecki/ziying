// The groups of options in Settings (themes, fonts, the segmented controls): a second click does nothing, and the ring is
// for the keyboard, around the whole option.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearApiCache } from './api'
import AppearanceSettings from './components/Appearance'
import ToastHost from './components/Toast'
import { SettingsProvider } from './settings'
import SegmentedControl from './components/SegmentedControl'
import { installClicks } from './clicks'
import { mockFetch, testSettings, tick, type Call } from './testUtils'
import { readCss } from './testSources'

const settle = () =>
  act(async () => {
    await tick(40)
  })
let calls: Call[]
beforeEach(async () => {
  clearApiCache()
  calls = mockFetch((_url, method, body) => (method === 'PUT' ? testSettings(body) : testSettings()))
  render(
    <SettingsProvider initial={testSettings()}>
      <AppearanceSettings />
      <ToastHost />
    </SettingsProvider>,
  )
  await settle()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const saves = () => calls.filter((c) => c.method === 'PUT').map((c) => c.body)
const press = async (el: HTMLElement, times: number) => {
  for (let i = 0; i < times; i++) fireEvent.click(el)
  await settle()
}

describe('options in Settings', () => {
  it('one click chooses and saves once; two and many clicks do no more', async () => {
    const cases: [string, RegExp, string][] = [
      ['UI font', /^Inter/, 'ui_font'],
      ['Scene font', /^Literata/, 'scene_font'],
      ['Light theme', /Xuan/, 'light_theme'],
      ['Dark theme', /Xuan/, 'dark_theme'],
      ['Mode', /^Light/, 'appearance_mode'],
      ['Background patterns', /^Off/, 'background_patterns'],
    ]
    for (const [group, name, key] of cases) {
      const box = screen.getByRole('radiogroup', { name: group })
      const option = within(box).getByRole('radio', { name })
      for (const times of [1, 2, 6]) await press(option, times)
      expect([group, saves().filter((b) => key in b).length]).toEqual([group, 1])
      expect(
        within(box)
          .getAllByRole('radio')
          .filter((r) => (r as HTMLInputElement).checked || r.getAttribute('aria-checked') === 'true'),
      ).toEqual([within(box).getByRole('radio', { name })])
    }
    expect(document.querySelectorAll('.toast-box')).toHaveLength(0)
  })

  it('a segmented control whose value waits for the server: the second click of a double click changes nothing more', () => {
    const onChange = vi.fn()
    render(
      <SegmentedControl
        label="Sounds"
        value="off"
        options={[
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ]}
        onChange={onChange}
      />,
    )
    const on = within(screen.getByRole('radiogroup', { name: 'Sounds' })).getByRole('radio', { name: 'On' })
    for (let i = 0; i < 4; i++) fireEvent.click(on)
    expect(onChange.mock.calls).toEqual([['on']])
  })

  it('the second press of a double click selects no text on an option, and still a word in a field', () => {
    const stop = installClicks()
    const press2 = (el: Element, detail: number) => fireEvent.mouseDown(el, { detail }) // false: prevented
    const font = screen.getByRole('radio', { name: /^Inter/ }).closest('label')!
    const input = document.body.appendChild(document.createElement('label')).appendChild(document.createElement('input'))
    expect([
      press2(font.querySelector('span')!, 1),
      press2(font.querySelector('span')!, 2),
      press2(screen.getByRole('radio', { name: /^Off/ }), 2),
      press2(input, 2),
      press2(document.querySelector('h2')!, 2),
    ]).toEqual([true, false, false, true, true])
    input.parentElement!.remove()
    stop()
  })

  it('the styles: a click draws no ring on a radio button, a checkbox or a slider; the keyboard draws it around the option; no text is selected', () => {
    const css = readCss()
    expect(css).not.toMatch(/(^|,\s*)input:focus\s*[,{]/m)
    expect(css).toContain("input:focus:where(:not([type='radio'], [type='checkbox'], [type='range']))")
    expect(css).toContain(':is(.theme-card, .font-option):has(input:focus-visible) { outline: 2px solid var(--focus-ring)')
    expect(css).toContain(':is(.theme-card, .font-option) input:focus-visible { outline: none; }')
    expect(css).toMatch(/:is\(\.theme-card, \.font-option, \.segment, \.reading-box\) \{ user-select: none; \}/)
  })
})
