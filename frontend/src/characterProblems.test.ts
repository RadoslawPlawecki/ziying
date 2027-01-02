import { describe, expect, it } from 'vitest'
import { characterProblems, type CharacterValues } from './characterProblems'
import { isPinyinSyllable } from './pinyinInput'

const OK: CharacterValues = { hanzi: '干', keyword: 'dry', pinyin: 'gān', tone: '1', level: '1', guest: true, place: true, objects: 1, spotNamed: true }
const say = (v: Partial<CharacterValues>) => characterProblems({ ...OK, ...v }, (t) => t)

describe('What is wrong in the character form', () => {
  it('nothing in a complete one; every empty field at once, in the order of the form', () => {
    expect(say({})).toEqual({})
    const all = say({ hanzi: '', keyword: ' ', pinyin: '', tone: '', level: '', guest: false, place: false, objects: 0, spotNamed: null })
    expect(Object.entries(all)).toEqual([
      ['hanzi', 'Add a hanzi'],
      ['keyword', 'Add a keyword'],
      ['pinyin', 'Add the pinyin'],
      ['tone', 'Choose a tone'],
      ['level', 'Add a level'],
      ['guest', 'Choose a guest'],
      ['place', 'Choose a place'],
      ['objects', 'Add at least one object'],
    ])
  })
  it('wrong pinyin is said while other fields are empty', () => {
    expect(say({ pinyin: 'zzz', keyword: '', tone: '' })).toEqual({
      keyword: 'Add a keyword',
      pinyin: 'zzz is not pinyin. Try gān or gan1',
      tone: 'Choose a tone',
    })
  })
  it('pinyin and tone that do not agree, more than one syllable, more than one hanzi, a spot without a name', () => {
    expect(say({ pinyin: 'gan' })).toEqual({ pinyin: 'gan has no tone mark. Try gān' })
    expect(say({ pinyin: 'hǎo', tone: '4' })).toEqual({ tone: 'hǎo is tone 3. Choose it, or change the pinyin' })
    expect(say({ pinyin: 'de', tone: '5' })).toEqual({})
    expect(say({ pinyin: 'nǐ hǎo' })).toEqual({ pinyin: 'Add one syllable only' })
    expect(say({ spotNamed: false })).toEqual({ spot: 'Name the spot' })
  })
  it('one Chinese character, unless the character is saved with something else already', () => {
    const wrong = { hanzi: 'Enter one Chinese character' }
    for (const h of ['你好', 'a', 'か', '한', '⺡', '㇐', '々']) expect(say({ hanzi: h }), h).toEqual(wrong)
    for (const h of ['〇', ' 干 ', '\u{20000}']) expect(say({ hanzi: h }), h).toEqual({})
    const saved = (hanzi: string) => characterProblems({ ...OK, hanzi }, (t) => t, '⺡')
    expect([saved('⺡'), saved('干'), saved('㇐')]).toEqual([{}, {}, wrong])
  })
  it('renamed terms', () => {
    expect(characterProblems({ ...OK, guest: false, objects: 0 }, (t) => ({ guest: 'visitor', object: 'thing' } as Record<string, string>)[t] ?? t)).toEqual({
      guest: 'Choose a visitor',
      objects: 'Add at least one thing',
    })
  })
  it('a syllable: also the rare ones of the dictionary', () => {
    for (const s of ['gān', 'lüè', 'nǚ', 'ér', 'yo', 'ń', 'ǹg', 'hng', 'ê', 'zhuàng', 'Zhōng']) expect(isPinyinSyllable(s), s).toBe(true)
    for (const s of ['zzz', 'gan1', 'nǐhǎo', 'xx', '', 'hello']) expect(isPinyinSyllable(s), s).toBe(false)
  })
})
