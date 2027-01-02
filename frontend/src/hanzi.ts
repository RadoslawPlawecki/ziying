/* Which characters count as Chinese. Two sets, the same on the server (src/ziying/hanzi.py): tests/test_hanzi.py compares them.
   Escapes only: a compatibility character typed here can turn into the usual one on the way, and the range would then take in Korean. */

/** What a character or a word is written with: 〇, the ideographs with extension A, the compatibility ones, and the later extensions. */
const CHARACTER = String.raw`\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{3134f}`
/** The glyph of an object, and what is drawn in the hanzi font: these, 々, the radicals and the strokes. No kana and no Korean. */
const GLYPH = CHARACTER + String.raw`\u3005\u2e80-\u2fdf\u31c0-\u31ef`

const ONE = new RegExp(`^[${CHARACTER}]$`, 'u')
const ALL = new RegExp(`^[${CHARACTER}]+$`, 'u')
const GLYPHS = new RegExp(`^[${GLYPH}]+$`, 'u')
const ANY_GLYPH = new RegExp(`[${GLYPH}]`, 'u')
const GLYPH_RUN = new RegExp(`([${GLYPH}]+)`, 'u')

/** One Chinese character: what a new character may be, and what the dictionary is asked about. */
export const isCharacter = (s: string) => ONE.test(s)
/** Chinese characters and nothing else, as a word is written. */
export const isHanzi = (s: string) => ALL.test(s)
/** Could be the glyph of an object. */
export const isGlyph = (s: string) => GLYPHS.test(s)
/** Something in it belongs in the hanzi font. */
export const hasGlyph = (s: string) => ANY_GLYPH.test(s)
/** A text cut where the hanzi font starts and ends: every second part is in it. */
export const glyphParts = (s: string) => s.split(GLYPH_RUN)
