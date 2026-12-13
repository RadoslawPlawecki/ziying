import { describe, expect, it } from 'vitest'
import { diffAnswer, normalise } from './answerDiff'

const show = (parts: { text: string; kind: string }[]) => parts.map((p) => (p.kind === 'same' ? p.text : `[${p.kind}:${p.text}]`)).join('')

describe('the answer diff', () => {
  it('a missing letter: an underlined gap in the correct answer, the typed text as it was', () => {
    const d = diffAnswer('white', 'whie')
    expect(d.status).toBe('different')
    expect(show(d.correct)).toBe('whi[missing:t]e')
    expect(show(d.typed)).toBe('whie')
  })

  it('a wrong letter: marked in the typed answer', () => {
    const d = diffAnswer('white', 'whxte')
    expect(show(d.correct)).toBe('wh[missing:i]te')
    expect(show(d.typed)).toBe('wh[wrong:x]te')
    expect(show(diffAnswer('white', 'whites').typed)).toBe('white[wrong:s]') // a letter too many
  })

  it('a tone difference is marked on the vowel only', () => {
    const d = diffAnswer('míngrì', 'mǐngrì', true)
    expect(d.status).toBe('different')
    expect(show(d.correct)).toBe('m[tone:í]ngrì')
    expect(show(d.typed)).toBe('m[tone:ǐ]ngrì')
    expect(show(diffAnswer('lǜ', 'lü', true).typed)).toBe('l[tone:ü]') // ü keeps its dots: only the tone differs
  })

  it('an empty field is skipped', () => {
    expect(diffAnswer('white', '   ').status).toBe('skipped')
    expect(diffAnswer('white', '').typed).toEqual([])
  })

  it('case and extra spaces never count; in pinyin no space counts, tone marks do', () => {
    expect(diffAnswer('White', '  white ').status).toBe('correct')
    expect(diffAnswer('ice  cream', 'ice cream').status).toBe('correct')
    expect(diffAnswer('míng rì', 'míngrì', true).status).toBe('correct')
    expect(diffAnswer('míng rì', 'mingri', true).status).toBe('different')
    expect(show(diffAnswer('míng rì', 'mingrì', true).correct)).toBe('m[tone:í]ng rì') // the space stays where it was
    expect(normalise(' a   b ', true)).toBe('ab')
  })
})
