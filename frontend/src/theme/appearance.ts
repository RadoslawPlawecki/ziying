/* Appearance: three separate settings and two fonts.

   - mode: light | dark | system. `system` follows the OS (prefers-color-scheme) and switches live.
   - lightTheme: the theme family used whenever the mode resolves to light.
   - darkTheme: the theme family used whenever the mode resolves to dark.
   - resolvedMode: what the mode is right now (light or dark).
   The active palette is the theme chosen for the resolved mode, in that mode's variant: <html
   data-theme="ink" data-mode="light">. The fonts are data-ui-font and data-scene-font (fonts.ts); the
   background patterns (on, subtle, off) are data-patterns (see PatternSurface).

   The same applyAppearance() runs twice: inline in index.html before first paint (bootScript(), from the
   copy kept in localStorage) and in React once the server's settings have loaded. */
import { DEFAULT_SCENE_FONT, DEFAULT_UI_FONT, SCENE_FONTS, UI_FONTS } from './fonts.ts'
import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME, THEME_IDS, THEMES, type ResolvedMode } from './themes.ts'

export type Mode = 'light' | 'dark' | 'system'
export const MODES: Mode[] = ['light', 'dark', 'system']
export type Patterns = 'on' | 'subtle' | 'off'
export const PATTERNS: Patterns[] = ['on', 'subtle', 'off']

export interface Appearance {
  mode: Mode
  lightTheme: string
  darkTheme: string
  uiFont: string
  sceneFont: string
  patterns: Patterns
}

export const DEFAULT_APPEARANCE: Appearance = {
  mode: 'system',
  lightTheme: DEFAULT_LIGHT_THEME,
  darkTheme: DEFAULT_DARK_THEME,
  uiFont: DEFAULT_UI_FONT,
  sceneFont: DEFAULT_SCENE_FONT,
  patterns: 'on',
}

export const STORAGE_KEY = 'ziying.appearance'
export const DARK_QUERY = '(prefers-color-scheme: dark)'

/** The allowed values of each field, handed to applyAppearance (which must not import anything: it is also
 *  inlined into index.html). */
export const CHOICES = {
  mode: MODES as string[],
  lightTheme: THEME_IDS,
  darkTheme: THEME_IDS,
  uiFont: UI_FONTS.map((f) => f.id),
  sceneFont: SCENE_FONTS.map((f) => f.id),
  patterns: PATTERNS as string[],
}

/**
 * Check `a` against `choices` (unknown values fall back to `defaults`, logged once per value), resolve the
 * mode and set the attributes on `el` (none when it is null). Self-contained on purpose: bootScript() inlines
 * its source.
 */
export function applyAppearance(
  el: HTMLElement | null,
  a: Partial<Appearance> | null,
  prefersDark: boolean,
  defaults: Appearance,
  choices: Record<keyof Appearance, string[]>,
  logged?: Record<string, boolean>,
): { appearance: Appearance; resolvedMode: 'light' | 'dark' } {
  const out = { ...defaults }
  const keys = Object.keys(defaults) as (keyof Appearance)[]
  for (const k of keys) {
    const v = a ? a[k] : undefined
    if (v === undefined || v === null) continue
    if (choices[k].indexOf(v as string) >= 0) (out as Record<string, string>)[k] = v as string
    else if (logged && !logged[k + '=' + v]) {
      logged[k + '=' + v] = true
      console.warn('Ziying: unknown ' + k + ' "' + v + '", using "' + defaults[k] + '"')
    }
  }
  const resolvedMode = out.mode === 'system' ? (prefersDark ? 'dark' : 'light') : out.mode
  if (el) {
    el.setAttribute('data-theme', resolvedMode === 'dark' ? out.darkTheme : out.lightTheme)
    el.setAttribute('data-mode', resolvedMode)
    el.setAttribute('data-ui-font', out.uiFont)
    el.setAttribute('data-scene-font', out.sceneFont)
    el.setAttribute('data-patterns', out.patterns)
  }
  return { appearance: out as Appearance, resolvedMode }
}

const warned: Record<string, boolean> = {}

export const prefersDark = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(DARK_QUERY).matches

/** Check and resolve with the app's defaults and choices; set the attributes on `el` (e.g. <html>) if given. */
export function apply(a: Partial<Appearance> | null, dark = prefersDark(), el: HTMLElement | null = null) {
  return applyAppearance(el, a, dark, DEFAULT_APPEARANCE, CHOICES, warned)
}

/** Keep a copy for the next start, read by the inline script before the settings arrive. */
export function remember(a: Appearance) {
  try {
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(a))
  } catch {
    /* private mode */
  }
}

export function remembered(): Partial<Appearance> | null {
  try {
    return JSON.parse(window.localStorage?.getItem(STORAGE_KEY) ?? 'null')
  } catch {
    return null
  }
}

/** The theme family the mode resolves to, e.g. for a label "System (now dark)". */
export const resolve = (mode: Mode, dark: boolean): ResolvedMode => (mode === 'system' ? (dark ? 'dark' : 'light') : mode)

/** Each theme's background, for the browser's bar on a phone (<meta name="theme-color">; later applyBrowserBar() in css.ts). */
const BACKGROUNDS = Object.fromEntries(THEMES.map((t) => [t.id, { light: t.light.bg, dark: t.dark.bg }]))

/** The inline <script> for index.html: runs before first paint, before any module script. */
export function bootScript(): string {
  return `(function () {
  var applyAppearance = ${applyAppearance.toString()};
  var stored = null;
  try { stored = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}) || 'null'); } catch (e) {}
  var dark = !!(window.matchMedia && window.matchMedia(${JSON.stringify(DARK_QUERY)}).matches);
  applyAppearance(document.documentElement, stored, dark, ${JSON.stringify(DEFAULT_APPEARANCE)}, ${JSON.stringify(CHOICES)}, {});
  var bar = document.querySelector('meta[name="theme-color"]'), on = document.documentElement;
  if (bar) bar.setAttribute('content', ${JSON.stringify(BACKGROUNDS)}[on.getAttribute('data-theme')][on.getAttribute('data-mode')]);
})();`
}
