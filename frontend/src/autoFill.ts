/* What the character form fills in by itself (CharacterEditor.tsx): from the hanzi its reading, keyword, recording and stroke GIF, from the
   pinyin the guest and the place. A value of the user's own is never replaced: it stays and is named in a line (StayedNote.tsx). */
import type { DictionaryEntry, Reading } from './api'

/** The keyword suggested by the dictionary: its first meaning ('earth; dust' -> 'earth'). */
export const firstMeaning = (gloss: string) => {
  const parts = gloss
    .split(/[;/]/)
    .map((x) => x.replace(/\(.*?\)/g, '').trim())
    .filter(Boolean)
  // skip proper names ('Tu ethnic group'), surnames and cross-references
  const plain = parts.find((x) => !/^[A-Z]/.test(x) && !/surname|variant of|used in|^see |^CL:/i.test(x))
  return (plain ?? parts[0] ?? '').split(',')[0].trim()
}

const same = (a: string, b: string) => a.trim().normalize('NFC') === b.trim().normalize('NFC')

/** The dictionary's reading with this pinyin. */
export const readingOf = (d: DictionaryEntry | null, pinyin: string): Reading | null =>
  (pinyin.trim() && d?.readings.find((r) => same(r.pinyin, pinyin))) || null

/** The reading a hanzi gets by itself: its only one, or of several the main one (known for the characters of the HSK lists). */
export const mainReadingOf = (d: DictionaryEntry | null): Reading | null =>
  !d ? null : d.readings.length === 1 ? d.readings[0] : readingOf(d, d.main?.pinyin ?? '')

/** The keyword a reading brings: the main reading of several has the meaning its tile shows, any other its first one. */
export function keywordOf(d: DictionaryEntry | null, r: Reading | null, tile = false): string {
  if (!r) return ''
  const main = d?.main && (tile || d.readings.length > 1) && same(d.main.pinyin, r.pinyin) ? d.main.meaning : ''
  return main || firstMeaning(r.gloss || r.short_gloss || '')
}

/** A GIF the user uploaded; one made here has the hanzi's code point as its name (gifName()). */
export const isOwnGif = (path: string | null | undefined): boolean =>
  !!path &&
  !/^[0-9a-f]{4,6}(-[0-9a-f]{4,6})*\.gif$/.test(
    path
      .split('/')
      .at(-1)!
      .replace(/^[0-9a-f]{8}-/, ''),
  )

/** What of a saved character is the same as what its hanzi and its pinyin give by themselves: it follows another hanzi. */
export interface SavedAuto {
  keyword: boolean
  pinyin: boolean
  guest: boolean
  place: boolean
}
export const NOTHING_AUTO: SavedAuto = { keyword: false, pinyin: false, guest: false, place: false }
export function savedAuto(
  c: { keyword: string | null; pinyin: string | null; guest: { id: number } | null; place: { id: number } | null },
  d: DictionaryEntry | null,
  palace: { guest?: { id: number } | null; place?: { id: number } | null } | null,
): SavedAuto {
  const r = readingOf(d, c.pinyin ?? '')
  const keywords = [keywordOf(d, r), keywordOf(d, r, true)].filter(Boolean).map((k) => k.toLowerCase())
  return {
    keyword: keywords.includes((c.keyword ?? '').trim().toLowerCase()),
    pinyin: !!r && r === mainReadingOf(d),
    guest: !!c.guest && palace?.guest?.id === c.guest.id,
    place: !!c.place && palace?.place?.id === c.place.id,
  }
}

const listed = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : (xs[0] ?? ''))
/** "Objects were chosen for 吐. Check them before saving.": what stayed after another hanzi was typed. `many`: a name in the plural. */
export function stayedText(names: { name: string; many?: boolean }[], hanzi: string[]): string {
  const list = listed(names.map((n) => n.name))
  const many = names.length > 1 || !!names[0]?.many
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} ${many ? 'were' : 'was'} chosen for ${listed(hanzi)}. Check ${many ? 'them' : 'it'} before saving.`
}
