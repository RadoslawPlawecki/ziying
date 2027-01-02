/* The theme registry: the single source of every colour in Ziying.

   A theme is a family (Ink and seal, Dunhuang…) with a light and a dark variant. Each variant defines every
   token below; themeCss() turns them into CSS variables on [data-theme='<id>'][data-mode='light|dark'], which
   the Vite plugin (vite-theme-plugin.ts) inlines into index.html. Components read only var(--token).
   Which variant is shown is decided by the appearance settings (see appearance.ts).

   Contrast rules for every variant are checked by contrast.test.ts; the one value changed from the spec's
   starting points: Dunhuang light accent #1f7a69 -> #1e7665 (4.38:1 -> 4.63:1 on the background). */

import { patternDeclarations } from './patterns.ts'

export const TOKENS = [
  'bg',
  'surface',
  'surface-raised',
  'border',
  'input-bg',
  'text',
  'text-secondary',
  'text-muted', // text-muted: placeholders only
  'accent',
  'accent-hover',
  'on-accent',
  'accent-soft',
  'focus-ring', // on-accent: text on accent fills
  'success',
  'warning',
  'danger',
  'cat-guest',
  'cat-place',
  'cat-object',
  'heatmap-0',
  'heatmap-1',
  'heatmap-2',
  'heatmap-3',
  'heatmap-4',
  'stroke-ink',
  'stroke-current',
  'stroke-outline',
  'grid-line', // stroke animation, writing quiz, 米字格
  'scrollbar',
  'selection',
  'overlay',
  'shadow',
  'rate-border',
  // since v0.6: hover and header rows, the strongest ink (titles, big numbers), the fill of primary buttons
  // (Xuan's is a touch brighter than its vermilion text), and the four rating colours with the text on them
  'surface-2',
  'ink-strong',
  'accent-fill',
  'rate-1',
  'rate-2',
  'rate-3',
  'rate-4',
  'rate-text',
  // since v0.7: the learning states, an ordered ramp of each family's own (STATES); for the status dots, Progress and the HSK bars
  'state-new',
  'state-learning',
  'state-in-review',
  'state-mastered',
  // since v0.9: the character's meaning in a scene, a soft grey (keywordTint)
  'scene-keyword',
  // since v0.10.2: a stroke's number, its fill, its ring and the number itself (discOf); a wrong one is --wrong-ink in index.css
  'disc',
  'disc-ring',
  'disc-text',
] as const
export type Token = (typeof TOKENS)[number]
export type Palette = Record<Token, string>
export type ResolvedMode = 'light' | 'dark'

export interface Theme {
  id: string
  name: string
  /** The Chinese name, shown beside the English one ('' when there is none). */
  hanzi: string
  description: string
  light: Palette
  dark: Palette
}

/** Tokens added in v0.6. Families from before define only the others: extend() derives these, so they look
 *  exactly as before (hover = surface-raised, strongest ink = text, button fill = accent, the shared rating
 *  colours). Xuan sets them all itself. */
type V6Token = 'surface-2' | 'ink-strong' | 'accent-fill' | 'rate-1' | 'rate-2' | 'rate-3' | 'rate-4' | 'rate-text'
export const RATING_PASTELS = {
  'rate-1': '#f27b6f',
  'rate-2': '#f4a85c',
  'rate-3': '#c6e27a',
  'rate-4': '#8fd694',
  'rate-text': '#1a1a1a',
} as const
/** The same four meanings, red, orange, yellow-green and green, as strong as the family's own colours are; both variants
 *  (Xuan sets its own, darker, with light text by day). */
const RATINGS: Record<string, Partial<typeof RATING_PASTELS> | Record<string, string>> = {
  focus: { 'rate-1': '#e3877b', 'rate-2': '#e4ae74', 'rate-3': '#c6d18c', 'rate-4': '#93c49b' },
  ink: { 'rate-1': '#e0836f', 'rate-2': '#dfac6e', 'rate-3': '#c4c981', 'rate-4': '#92bd93' },
  dunhuang: { 'rate-1': '#d98570', 'rate-2': '#dba966', 'rate-3': '#c2c07b', 'rate-4': '#8db391' },
  porcelain: { 'rate-1': '#e8907c', 'rate-2': '#e8b681', 'rate-3': '#c5d797', 'rate-4': '#8bcaa9' },
}
/** The state tokens (since v0.7): each family's in STATES below. */
type StateToken = `state-${'new' | 'learning' | 'in-review' | 'mastered'}` | 'scene-keyword' | DiscToken
type DiscToken = 'disc' | 'disc-ring' | 'disc-text'
function extend(p: Omit<Palette, V6Token | StateToken>): Omit<Palette, StateToken> {
  return { ...p, 'surface-2': p['surface-raised'], 'ink-strong': p.text, 'accent-fill': p.accent, ...RATING_PASTELS }
}

type BaseTheme = Omit<Theme, 'light' | 'dark'> & { light: Omit<Palette, StateToken>; dark: Omit<Palette, StateToken> }

const BASE_THEMES: BaseTheme[] = [
  {
    id: 'sky',
    name: 'Sky after rain',
    hanzi: '雨过天青',
    description: 'The pale celadon of Song dynasty Ru ware: calm and airy.',
    light: extend({
      bg: '#eef2ee',
      surface: '#f8faf7',
      'surface-raised': '#e2e8e4',
      border: '#cfdad5',
      'input-bg': '#f8faf7',
      text: '#1e2a2a',
      'text-secondary': '#4c5b59',
      'text-muted': '#667371',
      accent: '#2f6f6a',
      'accent-hover': '#2c6560',
      'on-accent': '#ffffff',
      'accent-soft': '#e0e9e6',
      'focus-ring': '#2f6f6a',
      success: '#2b6e2f',
      warning: '#7a4f00',
      danger: '#b3261e',
      'cat-guest': '#a3366f',
      'cat-place': '#2f6aa8',
      'cat-object': '#9a5a12',
      'heatmap-0': '#e2e8e4',
      'heatmap-1': '#acc4bf',
      'heatmap-2': '#80a5a1',
      'heatmap-3': '#568a85',
      'heatmap-4': '#2f6f6a',
      'stroke-ink': '#1e2a2a',
      'stroke-current': '#2f6f6a',
      'stroke-outline': '#d2d7d4',
      'grid-line': '#cfdad5',
      scrollbar: '#a5aeab',
      selection: '#bcd0cd',
      overlay: 'rgba(20, 20, 20, 0.35)',
      shadow: 'rgba(16, 31, 16, 0.18)',
      'rate-border': '#cfdad5',
    }),
    dark: extend({
      bg: '#141b1b',
      surface: '#1c2525',
      'surface-raised': '#262f2f',
      border: '#2c3a39',
      'input-bg': '#141b1b',
      text: '#e8efec',
      'text-secondary': '#a9bab6',
      'text-muted': '#94a4a0',
      accent: '#7cc4b8',
      'accent-hover': '#8ccac0',
      'on-accent': '#141b1b',
      'accent-soft': '#283837',
      'focus-ring': '#7cc4b8',
      success: '#8fd694',
      warning: '#f4c95d',
      danger: '#ff8f80',
      'cat-guest': '#e07fb8',
      'cat-place': '#7fb4e8',
      'cat-object': '#f0b54a',
      'heatmap-0': '#262f2f',
      'heatmap-1': '#405c58',
      'heatmap-2': '#55817a',
      'heatmap-3': '#69a39a',
      'heatmap-4': '#7cc4b8',
      'stroke-ink': '#e8efec',
      'stroke-current': '#7cc4b8',
      'stroke-outline': '#3b4645',
      'grid-line': '#2c3a39',
      scrollbar: '#576361',
      selection: '#395551',
      overlay: 'rgba(0, 0, 0, 0.6)',
      shadow: 'rgba(0, 0, 0, 0.25)',
      'rate-border': 'rgba(0, 0, 0, 0.2)',
    }),
  },
  {
    id: 'xuan',
    name: 'Xuan paper',
    hanzi: '宣纸',
    description: 'Ink-and-vermilion posters: cream paper, black ink and a vermilion seal; ink at night.',
    // the dark variant has its own name: Ink night 墨夜 (VARIANT_NAMES)
    light: {
      bg: '#F4EAD3',
      surface: '#FBF4E4',
      'surface-raised': '#EEE0C2',
      'surface-2': '#EEE0C2',
      border: '#D8C6A2',
      'input-bg': '#FBF4E4',
      text: '#1E1915',
      'text-secondary': '#5A4E41',
      'text-muted': '#665948',
      'ink-strong': '#15110E',
      accent: '#B0301A',
      'accent-hover': '#A42D17',
      'accent-fill': '#BC3519',
      'on-accent': '#FBF4E4',
      'accent-soft': '#F2DCC8',
      'focus-ring': '#B0301A',
      success: '#3B6B48',
      warning: '#8B5A0E',
      danger: '#B0301A',
      'cat-guest': '#A3366F',
      'cat-place': '#1F6A73',
      'cat-object': '#5E5A1E',
      'heatmap-0': '#EEE0C2',
      'heatmap-1': '#E1B79C',
      'heatmap-2': '#D08A70',
      'heatmap-3': '#C05E45',
      'heatmap-4': '#B0301A',
      'stroke-ink': '#1E1915',
      'stroke-current': '#B0301A',
      'stroke-outline': '#E3D5B8',
      'grid-line': '#D8C6A2',
      scrollbar: '#B5A281',
      selection: '#EBC3B0',
      overlay: 'rgba(30, 25, 21, 0.35)',
      shadow: 'rgba(30, 25, 21, 0.12)',
      'rate-border': '#D8C6A2',
      'rate-1': '#B0301A',
      'rate-2': '#94600F',
      'rate-3': '#66691f',
      'rate-4': '#2f6b4a',
      'rate-text': '#FBF4E4',
    },
    dark: {
      bg: '#15110E',
      surface: '#1F1915',
      'surface-raised': '#2A221C',
      'surface-2': '#2A221C',
      border: '#3B3029',
      'input-bg': '#15110E',
      text: '#F3E9D6',
      'text-secondary': '#BCAE97',
      'text-muted': '#AA9C86',
      'ink-strong': '#FFF6E6',
      accent: '#E8603D',
      'accent-hover': '#E26A4B',
      'accent-fill': '#DB5035',
      'on-accent': '#1A1411',
      'accent-soft': '#3A2620',
      'focus-ring': '#E8603D',
      success: '#7DB58C',
      warning: '#D9A245',
      danger: '#E8603D',
      'cat-guest': '#E07FB8',
      'cat-place': '#6CC3C9',
      'cat-object': '#BDB56A',
      'heatmap-0': '#2A221C',
      'heatmap-1': '#5B3325',
      'heatmap-2': '#8D432D',
      'heatmap-3': '#BB5235',
      'heatmap-4': '#E8603D',
      'stroke-ink': '#F3E9D6',
      'stroke-current': '#E8603D',
      'stroke-outline': '#463A31',
      'grid-line': '#3B3029',
      scrollbar: '#5E5046',
      selection: '#5B3126',
      overlay: 'rgba(0, 0, 0, 0.6)',
      shadow: 'rgba(0, 0, 0, 0.3)',
      'rate-border': 'rgba(0, 0, 0, 0.2)',
      'rate-1': '#E8603D',
      'rate-2': '#D9A245',
      'rate-3': '#bcbd6a',
      'rate-4': '#7DB58C',
      'rate-text': '#1A1411',
    },
  },
  {
    id: 'focus',
    name: 'Focus',
    hanzi: '',
    description: 'The neutral theme: warm paper by day, graphite at night.',
    light: extend({
      bg: '#f7f6f3',
      surface: '#ffffff',
      'surface-raised': '#edebe7',
      border: '#dedbd4',
      'input-bg': '#ffffff',
      text: '#1b1c1f',
      'text-secondary': '#55585f',
      'text-muted': '#6e7177',
      accent: '#c8431b',
      'accent-hover': '#ae3d1c',
      'on-accent': '#ffffff',
      'accent-soft': '#f8e8e4',
      'focus-ring': '#c8431b',
      success: '#2b6e2f',
      warning: '#7a4f00',
      danger: '#b3261e',
      'cat-guest': '#a3366f',
      'cat-place': '#2f6aa8',
      'cat-object': '#9a5a12',
      'heatmap-0': '#edebe7',
      'heatmap-1': '#e2b9aa',
      'heatmap-2': '#d98f77',
      'heatmap-3': '#d06848',
      'heatmap-4': '#c8431b',
      'stroke-ink': '#1b1c1f',
      'stroke-current': '#c8431b',
      'stroke-outline': '#dadadc',
      'grid-line': '#dedbd4',
      scrollbar: '#aeafb0',
      selection: '#eec7bb',
      overlay: 'rgba(20, 20, 20, 0.35)',
      shadow: 'rgba(33, 26, 6, 0.18)',
      'rate-border': '#dedbd4',
    }),
    dark: extend({
      bg: '#17181c',
      surface: '#202227',
      'surface-raised': '#2a2c31',
      border: '#2c2e34',
      'input-bg': '#17181c',
      text: '#f1f1f3',
      'text-secondary': '#b4b6bd',
      'text-muted': '#9ea0a6',
      accent: '#ef6a3e',
      'accent-hover': '#ef7e59',
      'on-accent': '#17181c',
      'accent-soft': '#392b2a',
      'focus-ring': '#ef6a3e',
      success: '#8fd694',
      warning: '#f4c95d',
      danger: '#ff8f80',
      'cat-guest': '#e07fb8',
      'cat-place': '#7fb4e8',
      'cat-object': '#f0b54a',
      'heatmap-0': '#2a2c31',
      'heatmap-1': '#653f35',
      'heatmap-2': '#964e38',
      'heatmap-3': '#c45c3b',
      'heatmap-4': '#ef6a3e',
      'stroke-ink': '#f1f1f3',
      'stroke-current': '#ef6a3e',
      'stroke-outline': '#414348',
      'grid-line': '#2c2e34',
      scrollbar: '#5e5f64',
      selection: '#5e382e',
      overlay: 'rgba(0, 0, 0, 0.6)',
      shadow: 'rgba(0, 0, 0, 0.25)',
      'rate-border': 'rgba(0, 0, 0, 0.2)',
    }),
  },
  {
    id: 'ink',
    name: 'Ink and seal',
    hanzi: '墨与朱',
    description: "Like a scholar's desk: paper, black ink and a cinnabar seal; an ink stone at night.",
    light: extend({
      bg: '#f4efe4',
      surface: '#fbf8f1',
      'surface-raised': '#ebe5d7',
      border: '#ded5c3',
      'input-bg': '#fbf8f1',
      text: '#1c1a17',
      'text-secondary': '#5e574c',
      'text-muted': '#766f65',
      accent: '#a8361f',
      'accent-hover': '#93321e',
      'on-accent': '#ffffff',
      'accent-soft': '#f1e1d8',
      'focus-ring': '#a8361f',
      success: '#2b6e2f',
      warning: '#7a4f00',
      danger: '#b3261e',
      'cat-guest': '#a3366f',
      'cat-place': '#2f6aa8',
      'cat-object': '#9a5a12',
      'heatmap-0': '#ebe5d7',
      'heatmap-1': '#d7b0a0',
      'heatmap-2': '#c68572',
      'heatmap-3': '#b75c47',
      'heatmap-4': '#a8361f',
      'stroke-ink': '#1c1a17',
      'stroke-current': '#a8361f',
      'stroke-outline': '#d8d5cd',
      'grid-line': '#ded5c3',
      scrollbar: '#b1aba0',
      selection: '#e2beb2',
      overlay: 'rgba(20, 20, 20, 0.35)',
      shadow: 'rgba(34, 25, 6, 0.18)',
      'rate-border': '#ded5c3',
    }),
    dark: extend({
      bg: '#161514',
      surface: '#201e1c',
      'surface-raised': '#2a2826',
      border: '#34302b',
      'input-bg': '#161514',
      text: '#efe9df',
      'text-secondary': '#b8afa2',
      'text-muted': '#a1998e',
      accent: '#e0674c',
      'accent-hover': '#e27a62',
      'on-accent': '#161514',
      'accent-soft': '#372722',
      'focus-ring': '#e0674c',
      success: '#8fd694',
      warning: '#f4c95d',
      danger: '#ff8f80',
      'cat-guest': '#e07fb8',
      'cat-place': '#7fb4e8',
      'cat-object': '#f0b54a',
      'heatmap-0': '#2a2826',
      'heatmap-1': '#613b31',
      'heatmap-2': '#8e4b3b',
      'heatmap-3': '#b85944',
      'heatmap-4': '#e0674c',
      'stroke-ink': '#efe9df',
      'stroke-current': '#e0674c',
      'stroke-outline': '#413e39',
      'grid-line': '#34302b',
      scrollbar: '#5f5a54',
      selection: '#5a342a',
      overlay: 'rgba(0, 0, 0, 0.6)',
      shadow: 'rgba(0, 0, 0, 0.25)',
      'rate-border': 'rgba(0, 0, 0, 0.2)',
    }),
  },
  {
    id: 'dunhuang',
    name: 'Dunhuang',
    hanzi: '敦煌',
    description: 'Mineral mural colours (malachite, ochre, cinnabar, rouge) on a sand wall; warm.',
    light: extend({
      bg: '#f3ebdd',
      surface: '#fbf6ec',
      'surface-raised': '#ebe1cf',
      border: '#dfd2bb',
      'input-bg': '#fbf6ec',
      text: '#2a211b',
      'text-secondary': '#65574a',
      'text-muted': '#7c6f62',
      accent: '#1e7665',
      'accent-hover': '#20695a',
      'on-accent': '#ffffff',
      'accent-soft': '#e0e7dc',
      'focus-ring': '#1e7665',
      success: '#2b6e2f',
      warning: '#7a4f00',
      danger: '#b3261e',
      'cat-guest': '#a3366f',
      'cat-place': '#9a6420',
      'cat-object': '#b4442a',
      'heatmap-0': '#ebe1cf',
      'heatmap-1': '#aec1af',
      'heatmap-2': '#7aa695',
      'heatmap-3': '#4b8e7c',
      'heatmap-4': '#1e7665',
      'stroke-ink': '#2a211b',
      'stroke-current': '#1e7665',
      'stroke-outline': '#dad3c8',
      'grid-line': '#dfd2bb',
      scrollbar: '#b3a89b',
      selection: '#b9d0c4',
      overlay: 'rgba(20, 20, 20, 0.35)',
      shadow: 'rgba(35, 25, 6, 0.18)',
      'rate-border': '#dfd2bb',
    }),
    dark: extend({
      bg: '#1f1a17',
      surface: '#2a231e',
      'surface-raised': '#342d27',
      border: '#3a302a',
      'input-bg': '#1f1a17',
      text: '#f3e9da',
      'text-secondary': '#c4b29b',
      'text-muted': '#ad9d88',
      accent: '#5cc0a9',
      'accent-hover': '#73c6b0',
      'on-accent': '#1f1a17',
      'accent-soft': '#30362f',
      'focus-ring': '#5cc0a9',
      success: '#8fd694',
      warning: '#f4c95d',
      danger: '#ff8f80',
      'cat-guest': '#e07fb8',
      'cat-place': '#e6b673',
      'cat-object': '#ef8a6b',
      'heatmap-0': '#342d27',
      'heatmap-1': '#40594e',
      'heatmap-2': '#4a7e6e',
      'heatmap-3': '#53a08c',
      'heatmap-4': '#5cc0a9',
      'stroke-ink': '#f3e9da',
      'stroke-current': '#5cc0a9',
      'stroke-outline': '#4c423a',
      'grid-line': '#3a302a',
      scrollbar: '#695e52',
      selection: '#395248',
      overlay: 'rgba(0, 0, 0, 0.6)',
      shadow: 'rgba(0, 0, 0, 0.25)',
      'rate-border': 'rgba(0, 0, 0, 0.2)',
    }),
  },
  {
    id: 'porcelain',
    name: 'Blue and white',
    hanzi: '青花',
    description: 'Cobalt on white porcelain: the highest contrast.',
    light: extend({
      bg: '#f6f8fb',
      surface: '#ffffff',
      'surface-raised': '#e9edf3',
      border: '#d5dce8',
      'input-bg': '#ffffff',
      text: '#0f1f3d',
      'text-secondary': '#45536b',
      'text-muted': '#616d81',
      accent: '#1f4fa0',
      'accent-hover': '#1d4891',
      'on-accent': '#ffffff',
      'accent-soft': '#e4eaf4',
      'focus-ring': '#1f4fa0',
      success: '#2b6e2f',
      warning: '#7a4f00',
      danger: '#b3261e',
      'cat-guest': '#a3366f',
      'cat-place': '#2f6aa8',
      'cat-object': '#9a5a12',
      'heatmap-0': '#e9edf3',
      'heatmap-1': '#acbeda',
      'heatmap-2': '#7a96c5',
      'heatmap-3': '#4b72b2',
      'heatmap-4': '#1f4fa0',
      'stroke-ink': '#0f1f3d',
      'stroke-current': '#1f4fa0',
      'stroke-outline': '#d6d9de',
      'grid-line': '#d5dce8',
      scrollbar: '#a6aeba',
      selection: '#bccae2',
      overlay: 'rgba(20, 20, 20, 0.35)',
      shadow: 'rgba(16, 27, 43, 0.18)',
      'rate-border': '#d5dce8',
    }),
    dark: extend({
      bg: '#0e1424',
      surface: '#161e33',
      'surface-raised': '#21283d',
      border: '#26314b',
      'input-bg': '#0e1424',
      text: '#e9eef8',
      'text-secondary': '#a9b6cf',
      'text-muted': '#939fb8',
      accent: '#8fb2f0',
      'accent-hover': '#9cbbf1',
      'on-accent': '#0e1424',
      'accent-soft': '#25304a',
      'focus-ring': '#8fb2f0',
      success: '#8fd694',
      warning: '#f4c95d',
      danger: '#ff8f80',
      'cat-guest': '#e07fb8',
      'cat-place': '#7fb4e8',
      'cat-object': '#f0b54a',
      'heatmap-0': '#21283d',
      'heatmap-1': '#425173',
      'heatmap-2': '#5e749f',
      'heatmap-3': '#7794c9',
      'heatmap-4': '#8fb2f0',
      'stroke-ink': '#e9eef8',
      'stroke-current': '#8fb2f0',
      'stroke-outline': '#363f55',
      'grid-line': '#26314b',
      scrollbar: '#545d71',
      selection: '#3a4a6c',
      overlay: 'rgba(0, 0, 0, 0.6)',
      shadow: 'rgba(0, 0, 0, 0.25)',
      'rate-border': 'rgba(0, 0, 0, 0.2)',
    }),
  },
  {
    id: 'classic',
    name: 'Classic',
    hanzi: '',
    description: 'The original navy theme.',
    light: extend({
      bg: '#f5f7fa',
      surface: '#ffffff',
      'surface-raised': '#e9edf3',
      border: '#d8dee8',
      'input-bg': '#ffffff',
      text: '#111827',
      'text-secondary': '#4b5563',
      'text-muted': '#666e7a',
      accent: '#2563eb',
      'accent-hover': '#2258ce',
      'on-accent': '#ffffff',
      'accent-soft': '#e5ecfd',
      'focus-ring': '#2563eb',
      success: '#2b6e2f',
      warning: '#7a4f00',
      danger: '#b3261e',
      'cat-guest': '#a3366f',
      'cat-place': '#2f6aa8',
      'cat-object': '#9a5a12',
      'heatmap-0': '#e9edf3',
      'heatmap-1': '#aec4f1',
      'heatmap-2': '#7da1ef',
      'heatmap-3': '#5081ed',
      'heatmap-4': '#2563eb',
      'stroke-ink': '#111827',
      'stroke-current': '#2563eb',
      'stroke-outline': '#d7dadd',
      'grid-line': '#d8dee8',
      scrollbar: '#a8aeb6',
      selection: '#bed0f9',
      overlay: 'rgba(20, 20, 20, 0.35)',
      shadow: 'rgba(16, 27, 43, 0.18)',
      'rate-border': '#d8dee8',
    }),
    dark: extend({
      bg: '#111827',
      surface: '#1f2937',
      'surface-raised': '#2a3341',
      border: '#2e3a4b',
      'input-bg': '#111827',
      text: '#f3f4f6',
      'text-secondary': '#9ca3af',
      'text-muted': '#89919d',
      accent: '#60a5fa',
      'accent-hover': '#76b1f9',
      'on-accent': '#111827',
      'accent-soft': '#27384e',
      'focus-ring': '#60a5fa',
      success: '#8fd694',
      warning: '#f4c95d',
      danger: '#ff8f80',
      'cat-guest': '#e07fb8',
      'cat-place': '#7fb4e8',
      'cat-object': '#f0b54a',
      'heatmap-0': '#2a3341',
      'heatmap-1': '#3a5578',
      'heatmap-2': '#4872a7',
      'heatmap-3': '#548cd1',
      'heatmap-4': '#60a5fa',
      'stroke-ink': '#f3f4f6',
      'stroke-current': '#60a5fa',
      'stroke-outline': '#3a4451',
      'grid-line': '#2e3a4b',
      scrollbar: '#505764',
      selection: '#324e72',
      overlay: 'rgba(0, 0, 0, 0.6)',
      shadow: 'rgba(0, 0, 0, 0.25)',
      'rate-border': 'rgba(0, 0, 0, 0.2)',
    }),
  },
]

/** The state colours of each family, a ramp of its own palette from New to Mastered: Sky after rain grey, ochre and two
 *  greens; Xuan, Focus and Ink their paper and ink tones with ochre for Learning, no green (at night In review is sand:
 *  most cards are in that state, and a grey looked dull); Dunhuang muted ochre and malachite; Blue and white and Classic slate blues. contrast.test.ts:
 *  neighbours at least ΔE00 17 apart, the other pairs, the accent and the category colours 15; In review and Mastered
 *  15 L* apart. */
const STATES: Record<string, Record<ResolvedMode, Record<Exclude<StateToken, 'scene-keyword' | DiscToken>, string>>> = {
  sky: {
    light: { 'state-new': '#818790', 'state-learning': '#e5b35f', 'state-in-review': '#7cad6b', 'state-mastered': '#41793f' },
    dark: { 'state-new': '#737578', 'state-learning': '#a97f31', 'state-in-review': '#4a7147', 'state-mastered': '#6ea369' },
  },
  xuan: {
    light: { 'state-new': '#8e8a84', 'state-learning': '#d9ad66', 'state-in-review': '#6f5f53', 'state-mastered': '#2e2722' },
    dark: { 'state-new': '#706a63', 'state-learning': '#a8752f', 'state-in-review': '#caa98b', 'state-mastered': '#f3eadb' },
  },
  focus: {
    light: { 'state-new': '#8e8c87', 'state-learning': '#dcb067', 'state-in-review': '#61615c', 'state-mastered': '#26272a' },
    dark: { 'state-new': '#72736f', 'state-learning': '#ab7832', 'state-in-review': '#c5ad8e', 'state-mastered': '#f0efec' },
  },
  ink: {
    light: { 'state-new': '#908e87', 'state-learning': '#d8ab68', 'state-in-review': '#686259', 'state-mastered': '#26231f' },
    dark: { 'state-new': '#6f6c66', 'state-learning': '#a97630', 'state-in-review': '#c5ad8e', 'state-mastered': '#f2ede4' },
  },
  dunhuang: {
    light: { 'state-new': '#857f77', 'state-learning': '#d9a962', 'state-in-review': '#93ad8a', 'state-mastered': '#4f5b39' },
    dark: { 'state-new': '#7a726a', 'state-learning': '#a38045', 'state-in-review': '#56704f', 'state-mastered': '#b0bd95' },
  },
  porcelain: {
    light: { 'state-new': '#8e8d90', 'state-learning': '#b9cbdf', 'state-in-review': '#5b7882', 'state-mastered': '#233147' },
    dark: { 'state-new': '#7e7b7c', 'state-learning': '#42536d', 'state-in-review': '#6585a3', 'state-mastered': '#d3dfec' },
  },
  classic: {
    light: { 'state-new': '#8a8c92', 'state-learning': '#bac8d8', 'state-in-review': '#586f77', 'state-mastered': '#1f2f42' },
    dark: { 'state-new': '#8b8587', 'state-learning': '#47576d', 'state-in-review': '#698699', 'state-mastered': '#d8e1ea' },
  },
}

/** Families whose accent is a red itself: a normal disc is an outline there, so that a red one stands out. */
const OUTLINED_DISCS = ['xuan', 'focus', 'ink']
const discOf = (id: string, p: Omit<Palette, StateToken>): Record<DiscToken, string> =>
  OUTLINED_DISCS.includes(id)
    ? { disc: p.surface, 'disc-ring': p['text-secondary'], 'disc-text': p.text }
    : { disc: p['accent-fill'], 'disc-ring': p['accent-fill'], 'disc-text': p['on-accent'] }

/** The highlight of the character's meaning in a scene: the family's text colour, thinned to a grey (at night in the
 *  navy families a sand, or it would be a blue like the place's), so it stands on any surface like the 25 % tints of the guest, place and object, and is never stronger than they are (contrast.test.ts). */
const NAVY = ['porcelain', 'classic']
const keywordTint = (text: string, alpha: number) => `rgba(${[1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16)).join(', ')}, ${alpha})`

export const THEMES: Theme[] = BASE_THEMES.map((t) => ({
  ...t,
  light: { ...t.light, ...RATINGS[t.id], ...STATES[t.id].light, 'scene-keyword': keywordTint(t.light.text, 0.1), ...discOf(t.id, t.light) },
  dark: {
    ...t.dark,
    ...RATINGS[t.id],
    ...STATES[t.id].dark,
    'scene-keyword': keywordTint(NAVY.includes(t.id) ? '#f3ead9' : t.dark.text, 0.13),
    ...discOf(t.id, t.dark),
  },
}))

export const THEME_IDS = THEMES.map((t) => t.id)
export const DEFAULT_LIGHT_THEME = 'sky'
export const DEFAULT_DARK_THEME = 'sky'

/** A variant with a name of its own (shown in Settings → Appearance instead of the family's). */
export const VARIANT_NAMES: Record<string, Partial<Record<ResolvedMode, { name: string; hanzi: string }>>> = {
  xuan: { light: { name: 'Xuan paper', hanzi: '宣纸' }, dark: { name: 'Ink night', hanzi: '墨夜' } },
}

export const themeById = (id: string) => THEMES.find((t) => t.id === id)

/** The same in every theme and variant: the white paper behind uploaded sketches. (The rating colours were
 *  shared until v0.6; they are tokens now, the same pastels in every family but Xuan.) */
export const SHARED = { 'sketch-bg': '#ffffff' } as const

/** Colours baked into the stroke-order GIFs made in the browser (strokes.ts). A GIF is a stored file, so it
 *  keeps these whatever the theme; dark variants invert it on screen (--gif-filter in index.css). */
export const GIF_PALETTE = {
  paper: [250, 248, 243],
  grid: [222, 216, 204],
  outline: [214, 211, 204],
  done: [27, 28, 31],
  current: [214, 52, 36],
  mask: [0, 0, 0],
} as const

/** [r, g, b] -> a CSS colour, for canvas drawing. */
export const rgbCss = (c: readonly number[]) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`

/** The select chevron in the variant's secondary text colour (a data URI cannot read a CSS variable). */
function chevron(colour: string) {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'><path d='M2 4l4 4 4-4' fill='none' ` +
    `stroke='${colour}' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`
}

function declarations(p: Palette) {
  return [...TOKENS.map((t) => `--${t}: ${p[t]};`), `--chevron: ${chevron(p['text-secondary'])};`].join(' ')
}

/** The app icon (the browser tab), exactly as in v0.5.0: a bold 字 in the on-accent colour on an accent tile,
 *  so it follows the theme. No outline: it would close up the counters of the glyph at small sizes. */
export function faviconSvg(p: Pick<Palette, 'accent' | 'on-accent'>) {
  return (
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='12' fill='${p.accent}'/>` +
    `<text x='32' y='48' font-size='44' font-weight='700' text-anchor='middle' fill='${p['on-accent']}' ` +
    `font-family='PingFang SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif'>字</text></svg>`
  )
}
/** The icon in index.html before the theme is applied: the one v0.5.0 shipped (its default teal). */
export const FAVICON_FALLBACK = { accent: '#2f6f6a', 'on-accent': '#ffffff' }
export const faviconHref = (p: Pick<Palette, 'accent' | 'on-accent'>) => `data:image/svg+xml,${encodeURIComponent(faviconSvg(p))}`

/** Every theme x variant as CSS. The attribute selectors work on any element, so a theme card or the
 *  preview can show another variant by setting data-theme and data-mode on its own box. Before the
 *  attributes are set (they are, before first paint) the page uses the default light theme. */
export function themeCss(): string {
  const fallback = themeById(DEFAULT_LIGHT_THEME)!.light
  const lines = [
    `:root { ${Object.entries(SHARED)
      .map(([k, v]) => `--${k}: ${v};`)
      .join(' ')} }`,
    `:root:not([data-theme]) { ${declarations(fallback)} ${patternDeclarations(DEFAULT_LIGHT_THEME, 'light')} }`,
  ]
  for (const t of THEMES)
    for (const mode of ['light', 'dark'] as const)
      lines.push(`[data-theme='${t.id}'][data-mode='${mode}'] { ${declarations(t[mode])} ${patternDeclarations(t.id, mode)} }`)
  return lines.join('\n')
}
