/* What is wrong in the character form, a short sentence for each field that says what to do (CharacterEditor.tsx shows it under the
   field). The same rules as the server's (character_problems() in content.py), and pinyin that is no syllable at all. */
import { withArticle } from './format'
import { isPinyinSyllable, markSyllable, toneFromPinyin } from './pinyinInput'

export type CharacterField = 'hanzi' | 'keyword' | 'pinyin' | 'tone' | 'level' | 'guest' | 'place' | 'spot' | 'objects'

export interface CharacterValues {
  hanzi: string
  keyword: string
  pinyin: string
  tone: string
  level: string
  guest: boolean
  place: boolean
  objects: number
  /** the spot of this place and tone has a name; null while there is none to name */
  spotNamed: boolean | null
}

type Term = 'guest' | 'place' | 'spot' | 'object'

function pinyinProblem(typed: string, tone: string): Partial<Record<'pinyin' | 'tone', string>> {
  const p = typed.trim().normalize('NFC')
  if (!p) return { pinyin: 'Add the pinyin' }
  if (!isPinyinSyllable(p)) {
    const parts = p.split(/\s+/)
    if (parts.length > 1 && parts.every(isPinyinSyllable)) return { pinyin: 'Add one syllable only' }
    return { pinyin: `${p} is not pinyin. Try gān or gan1` }
  }
  const marked = toneFromPinyin(p)
  if (!tone) return {}
  if (marked == null) return tone === '5' ? {} : { pinyin: `${p} has no tone mark. Try ${markSyllable(p.toLowerCase(), Number(tone))}` }
  return String(marked) === tone ? {} : { tone: `${p} is tone ${marked}. Choose it, or change the pinyin` }
}

/** The wrong fields, in the order of the form; `term`: the name of a guest, place, spot or object in the settings. */
export function characterProblems(v: CharacterValues, term: (t: Term) => string): Partial<Record<CharacterField, string>> {
  const length = [...v.hanzi.trim()].length
  const out: Partial<Record<CharacterField, string>> = {}
  if (length !== 1) out.hanzi = length ? 'Add one hanzi only' : 'Add a hanzi'
  if (!v.keyword.trim()) out.keyword = 'Add a keyword'
  const { pinyin, tone } = pinyinProblem(v.pinyin, v.tone)
  if (pinyin) out.pinyin = pinyin
  if (!v.tone) out.tone = 'Choose a tone'
  else if (tone) out.tone = tone
  if (!v.level.trim()) out.level = 'Add a level'
  if (!v.guest) out.guest = `Choose ${withArticle(term('guest'))}`
  if (!v.place) out.place = `Choose ${withArticle(term('place'))}`
  if (v.spotNamed === false) out.spot = `Name the ${term('spot')}`
  if (!v.objects) out.objects = `Add at least one ${term('object')}`
  return out
}
