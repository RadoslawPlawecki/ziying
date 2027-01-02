// Which characters count as Chinese: a character or a word, and what is an object's glyph and drawn in the hanzi font.
import { expect, it } from 'vitest'
import { glyphParts, hasGlyph, isCharacter, isGlyph, isHanzi } from './hanzi'

const COMPATIBLE = '\uF900'

it('a character or a word: 〇 too, no radicals, strokes, kana or Korean', () => {
  for (const c of ['好', '〇', '㐀', COMPATIBLE, '\u{20000}', '\u{3134F}']) expect([isCharacter(c), isHanzi(c), isGlyph(c)], c).toEqual([true, true, true])
  for (const c of ['⺡', '⼀', '㇐', '々']) expect([isCharacter(c), isHanzi(c), isGlyph(c)], c).toEqual([false, false, true])
  for (const c of ['か', 'カ', '한', 'ㅎ', 'ㄅ', 'a', '，', '']) expect([isCharacter(c), isHanzi(c), isGlyph(c)], c).toEqual([false, false, false])
  expect([isCharacter('二〇'), isHanzi('二〇'), isHanzi('二a')]).toEqual([false, true, false])
})

it('a text is cut where the hanzi font starts and ends', () => {
  expect(glyphParts('⺡ and 二〇 added')).toEqual(['', '⺡', ' and ', '二〇', ' added'])
  expect(glyphParts('かな, 한')).toEqual(['かな, 한'])
  expect([hasGlyph('the 好'), hasGlyph('f-')]).toEqual([true, false])
})
