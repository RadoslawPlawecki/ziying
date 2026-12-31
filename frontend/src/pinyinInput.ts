/* Tone numbers become tone marks while pinyin is typed: "jiao4" -> "jiào", "ren2kou3" -> "rénkǒu".

   A digit 1-4 right after a pinyin syllable puts the mark on it (standard placement: a or e, else the o
   of "ou", else the last vowel); 5 is the neutral tone, so the digit just goes away. v and u: are
   written ü. The syllable is the longest valid one ending at the digit, so "mahao3" marks "hao", not
   "mahao". A digit after letters that are not a syllable is left as typed. */
import type React from 'react'

const INITIALS = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w', '']
const FINALS = new Set([
  'a',
  'o',
  'e',
  'er',
  'ai',
  'ei',
  'ao',
  'ou',
  'an',
  'en',
  'ang',
  'eng',
  'ong',
  'i',
  'ia',
  'ie',
  'iao',
  'iu',
  'ian',
  'in',
  'iang',
  'ing',
  'iong',
  'u',
  'ua',
  'uo',
  'uai',
  'ui',
  'uan',
  'un',
  'uang',
  'ueng',
  'ue',
  'ü',
  'üe',
  'üan',
  'ün',
])
const MARKS = ['', '\u0304', '\u0301', '\u030C', '\u0300'] // tone 1-4: macron, acute, caron, grave

function isSyllable(s: string): boolean {
  return INITIALS.some((i) => s.startsWith(i) && FINALS.has(s.slice(i.length)))
}

/** The few syllables without an initial and a final (嗯, 哼, 呣, 欸), as the dictionary writes them. */
const BARE = new Set(['n', 'ng', 'm', 'hm', 'hng', 'ê', 'r'])

/** One pinyin syllable, with at most one tone mark ("gān", "lüè", "de"). */
export function isPinyinSyllable(s: string): boolean {
  const marks = s.normalize('NFD').match(/[\u0304\u0301\u030C\u0300]/g) ?? []
  const base = s
    .normalize('NFD')
    .replace(/[\u0304\u0301\u030C\u0300]/g, '')
    .normalize('NFC')
    .toLowerCase()
  return marks.length < 2 && (isSyllable(base) || BARE.has(base))
}

/** Put the tone mark on one syllable (lower case, ü already normalised). */
export function markSyllable(base: string, tone: number): string {
  if (tone < 1 || tone > 4) return base
  let at = base.search(/[ae]/)
  if (at < 0) at = base.indexOf('ou')
  if (at < 0) {
    for (let i = base.length - 1; i >= 0; i--)
      if ('iouü'.includes(base[i])) {
        at = i
        break
      }
  }
  if (at < 0) return base
  return (base.slice(0, at + 1) + MARKS[tone] + base.slice(at + 1)).normalize('NFC')
}

function convertRun(run: string, tone: number): string | null {
  const plain = run.replace(/u:/gi, 'ü').replace(/v/g, 'ü').replace(/V/g, 'Ü')
  const lower = plain.toLowerCase()
  for (let start = 0; start < lower.length; start++) {
    let syl = lower.slice(start)
    if (/^[ln]ue$/.test(syl)) syl = syl[0] + 'üe' // lüe, nüe
    if (!isSyllable(syl)) continue
    let marked = markSyllable(syl, tone)
    if (plain[start] !== lower[start]) marked = marked[0].toUpperCase() + marked.slice(1) // keep a capital (Běijīng)
    return plain.slice(0, start) + marked
  }
  return null
}

/** Convert every "syllable + digit" in the text; the caret keeps its place relative to the text around it. */
export function liveTones(text: string, caret: number | null = null): { value: string; caret: number | null } {
  let shift = 0
  const value = text.replace(/([A-Za-zÜüVv:]+)([1-5])/g, (whole, run: string, digit: string, offset: number) => {
    const out = convertRun(run, Number(digit))
    if (out === null) return whole
    if (caret !== null && offset + whole.length <= caret) shift += whole.length - out.length
    return out
  })
  return { value, caret: caret === null ? null : caret - shift }
}

/** onChange helper for a pinyin input: converts tone numbers and keeps the caret where the user is typing. */
export function pinyinChange(e: React.ChangeEvent<HTMLInputElement>, set: (value: string) => void) {
  const el = e.target
  const { value, caret } = liveTones(el.value, el.selectionStart)
  set(value)
  if (value !== el.value && caret !== null) {
    // not over a selection made in the meantime (Enter right after the digit selects the whole field)
    requestAnimationFrame(() => {
      if (document.activeElement === el && el.selectionStart === el.selectionEnd) el.setSelectionRange(caret, caret)
    })
  }
}

/** What was typed, when it is one of `others` ("hao4" as "hào"), else null. */
export function anotherReading(typed: string, others: string[] | undefined): string | null {
  const plain = (s: string) => liveTones(s).value.normalize('NFC').trim().toLowerCase()
  return others?.find((r) => plain(r) === plain(typed)) ?? null
}

const MARK_TONE: Record<string, number> = {
  ā: 1,
  ē: 1,
  ī: 1,
  ō: 1,
  ū: 1,
  ǖ: 1,
  á: 2,
  é: 2,
  í: 2,
  ó: 2,
  ú: 2,
  ǘ: 2,
  ǎ: 3,
  ě: 3,
  ǐ: 3,
  ǒ: 3,
  ǔ: 3,
  ǚ: 3,
  à: 4,
  è: 4,
  ì: 4,
  ò: 4,
  ù: 4,
  ǜ: 4,
}

/** The tone of a single syllable from its tone mark (gān → 1), or null when it has none or several. */
export function toneFromPinyin(pinyin: string): number | null {
  const tones = [...pinyin.normalize('NFC').toLowerCase()].map((c) => MARK_TONE[c]).filter(Boolean)
  return tones.length === 1 ? tones[0] : null
}
