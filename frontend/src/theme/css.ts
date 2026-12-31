import { faviconHref, themeById, type ResolvedMode, type Token } from './themes.ts'

/** A token's value where `el` is (it may sit in a preview box with another theme), for code that cannot use
 *  CSS variables: Hanzi Writer draws into its own SVG. Falls back to the text colour (tests have no CSS). */
export function token(name: Token, el: Element = document.documentElement): string {
  const style = getComputedStyle(el)
  return style.getPropertyValue(`--${name}`).trim() || style.color || 'currentColor'
}

/** The theme family and mode in effect, e.g. 'ink-dark': a dependency for code that must redraw. */
export function useThemeKey(appearance: { lightTheme: string; darkTheme: string }, resolvedMode: 'light' | 'dark') {
  return `${resolvedMode === 'dark' ? appearance.darkTheme : appearance.lightTheme}-${resolvedMode}`
}

/** Hanzi Writer's colours from the tokens where `el` is. */
export const writerColours = (el: Element) => ({
  strokeColor: token('stroke-ink', el),
  drawingColor: token('stroke-ink', el),
  highlightColor: token('stroke-current', el),
  outlineColor: token('stroke-outline', el),
})

type Recolourable = { updateColor: (name: 'strokeColor' | 'drawingColor' | 'highlightColor' | 'outlineColor', value: string) => unknown }

/** Recolour a live writer after a theme change, without restarting its animation or quiz. */
export function recolour(writer: Recolourable | null, el: Element | null) {
  if (!writer || !el) return
  for (const [name, value] of Object.entries(writerColours(el)))
    try {
      void writer.updateColor(name as keyof ReturnType<typeof writerColours>, value)
    } catch {
      /* no stroke data */
    }
}

/** The browser's bar on a phone in the page's background. */
export function applyBrowserBar(themeId: string, mode: ResolvedMode, doc: Document = document) {
  const theme = themeById(themeId)
  if (!theme) return
  let meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) {
    meta = doc.createElement('meta')
    meta.name = 'theme-color'
    doc.head.appendChild(meta)
  }
  meta.content = theme[mode].bg
}

/** Point the tab icon at the theme family and mode in effect. */
export function applyFavicon(themeId: string, mode: ResolvedMode, doc: Document = document) {
  const theme = themeById(themeId)
  if (!theme) return
  let link = doc.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) {
    link = doc.createElement('link')
    link.rel = 'icon'
    doc.head.appendChild(link)
  }
  link.type = 'image/svg+xml'
  const href = faviconHref(theme[mode])
  if (link.getAttribute('href') !== href) link.setAttribute('href', href)
}
