/* The fonts of Settings → Appearance: one for the interface and one for the scene text. The open fonts are
   bundled (src/assets/fonts, copied by tools/copy-fonts.mjs, Latin + Latin Extended with every pinyin tone
   letter) and only downloaded when shown. fontCss() maps the choices, set as data-ui-font and
   data-scene-font on <html> (or on a preview box), to --font-ui and --font-scene; components read only those
   variables. Chinese characters always use the system's CJK fonts (--font-hanzi); no CJK font is
   bundled, except the small subset for rare components missing from system fonts (COMPONENTS_FONT). */

export interface FontChoice {
  id: string
  name: string
  /** The CSS font-family stack. */
  stack: string
  /** The bundled family's folder in src/assets/fonts and its weights; none for system or "same as UI". */
  dir?: string
  weights?: number[]
  licence?: string
}

/** 38 rare components (𤴓, 𠂉) for when none of the system's fonts has them: its unicode-range (assets/fonts/components.css)
 *  names just those, so every other character stays with the system. scripts/rare_glyphs.py makes it and lists the glyphs
 *  of your data that are in neither. */
export const COMPONENTS_FONT = { dir: 'ziying-components', name: 'Ziying Components' }
export const HANZI_STACK = "'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Source Han Sans SC', 'Ziying Components', sans-serif"
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif"
const SERIF = "Georgia, 'Times New Roman', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', serif"
const OFL = 'SIL Open Font License 1.1'

export const UI_FONTS: FontChoice[] = [
  { id: 'source-sans-3', name: 'Source Sans 3', stack: `'Source Sans 3', ${SANS}`, dir: 'source-sans-3', weights: [400, 500, 700], licence: OFL },
  { id: 'inter', name: 'Inter', stack: `'Inter', ${SANS}`, dir: 'inter', weights: [400, 500, 700], licence: OFL },
  { id: 'ibm-plex-sans', name: 'IBM Plex Sans', stack: `'IBM Plex Sans', ${SANS}`, dir: 'ibm-plex-sans', weights: [400, 500, 700], licence: OFL },
  { id: 'system', name: 'System', stack: SANS },
]

export const SCENE_FONTS: FontChoice[] = [
  { id: 'same', name: 'Same as the UI font', stack: 'var(--font-ui)' },
  { id: 'literata', name: 'Literata', stack: `'Literata', ${SERIF}`, dir: 'literata', weights: [400, 500], licence: OFL },
  { id: 'source-serif-4', name: 'Source Serif 4', stack: `'Source Serif 4', ${SERIF}`, dir: 'source-serif-4', weights: [400, 500], licence: OFL },
]

/** The display font: page titles and the big numbers of tiles, set by the theme, not a setting. Xuan uses
 *  Barlow Condensed SemiBold (tabular figures); every other family keeps the UI font. Barlow has no ǐ ǒ ǖ…
 *  (pinyin falls back letter by letter), so it is never used for pinyin or body text. */
export const DISPLAY_FONTS: FontChoice[] = [
  { id: 'barlow-condensed', name: 'Barlow Condensed', stack: "'Barlow Condensed', var(--font-ui)", dir: 'barlow-condensed', weights: [600], licence: OFL },
]
export const DISPLAY_FONT_OF_THEME: Record<string, string> = { xuan: 'barlow-condensed' }

export const DEFAULT_UI_FONT = 'source-sans-3'
export const DEFAULT_SCENE_FONT = 'same'
export const BUNDLED_FONTS = [...UI_FONTS, ...SCENE_FONTS, ...DISPLAY_FONTS].filter((f) => f.dir)

/** The font variables. A box that sets its own data-ui-font / data-scene-font (a font option, the preview)
 *  gets its own values; it must also set font-family: var(--font-ui), as an inherited font-family is fixed. */
export function fontCss(): string {
  const ui = (f: FontChoice) => `[data-ui-font='${f.id}'] { --font-ui: ${f.stack}; }`
  const scene = (f: FontChoice) => `[data-scene-font='${f.id}'] { --font-scene: ${f.stack}; }`
  return [
    `:root { --font-ui: ${UI_FONTS[0].stack}; --font-scene: var(--font-ui); --font-hanzi: ${HANZI_STACK}; --font-display: var(--font-ui); }`,
    ...UI_FONTS.map(ui),
    ...SCENE_FONTS.map(scene),
    ...Object.entries(DISPLAY_FONT_OF_THEME).map(
      ([theme, id]) => `[data-theme='${theme}'] { --font-display: ${DISPLAY_FONTS.find((f) => f.id === id)!.stack}; }`,
    ),
  ].join('\n')
}
