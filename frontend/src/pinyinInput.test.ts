import { describe, expect, it } from 'vitest'
import { liveTones, markSyllable } from './pinyinInput'

const v = (s: string) => liveTones(s).value

describe('tone numbers become tone marks while typing', () => {
  it('marks one syllable by the standard rules', () => {
    expect(v('jiao4')).toBe('jiào')
    expect(v('tu3')).toBe('tǔ')
    expect(v('ma1')).toBe('mā')
    expect(v('gou3')).toBe('gǒu')   // the o of ou
    expect(v('liu2')).toBe('liú')   // the last vowel
    expect(v('gui4')).toBe('guì')
    expect(v('xue2')).toBe('xué')
    expect(v('er2')).toBe('ér')
    expect(v('ai4')).toBe('ài')
  })

  it('writes ü for v, u: and lue/nue', () => {
    expect(v('lv4')).toBe('lǜ')
    expect(v('nu:3')).toBe('nǚ')
    expect(v('lue4')).toBe('lüè')
    expect(v('ju4')).toBe('jù') // after j q x y the u stays u
  })

  it('5 is the neutral tone: the digit goes away', () => {
    expect(v('de5')).toBe('de')
    expect(v('ma5')).toBe('ma')
  })

  it('marks only the syllable before the digit, after earlier syllables', () => {
    expect(v('ren2kou3')).toBe('rénkǒu')
    expect(v('rénkou3')).toBe('rénkǒu')
    expect(v('mahao3')).toBe('mahǎo')
    expect(v('pinyin1')).toBe('pinyīn')
    expect(v('ren2 kou3')).toBe('rén kǒu')
    expect(v('xi1 an1')).toBe('xī ān')
    expect(v('Bei3jing1')).toBe('Běijīng')
  })

  it('leaves what is not a syllable as typed', () => {
    expect(v('abc3')).toBe('abc3')
    expect(v('tu')).toBe('tu')
    expect(v('tu6')).toBe('tu6')
    expect(v('3')).toBe('3')
    expect(v('tǔ')).toBe('tǔ')
  })

  it('keeps the caret where the user is typing', () => {
    // "ren2|kou" -> "rén|kou": one character fewer before the caret
    expect(liveTones('ren2kou', 4)).toEqual({ value: 'rénkou', caret: 3 })
    // a conversion after the caret does not move it
    expect(liveTones('ren kou3', 3)).toEqual({ value: 'ren kǒu', caret: 3 })
  })

  it('markSyllable ignores tones outside 1-4', () => {
    expect(markSyllable('ma', 5)).toBe('ma')
    expect(markSyllable('ma', 0)).toBe('ma')
  })
})
