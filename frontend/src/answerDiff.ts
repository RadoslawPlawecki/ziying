/* What was typed against the correct answer, for the answer side of a card. Case and extra spaces never count;
   in pinyin no space counts ("míng rì" = "míngrì") but tone marks do. The parts mark, in the correct answer,
   the letters that were left out (missing) and, in the typed one, the letters that are wrong (wrong); a letter
   right but for its tone mark is "tone" on both sides. */

export type DiffKind = 'same' | 'missing' | 'wrong' | 'tone'
export interface DiffPart { text: string; kind: DiffKind }
export interface AnswerDiff {
  status: 'correct' | 'skipped' | 'different'
  correct: DiffPart[]
  typed: DiffPart[]
}

const TONE_MARKS = /[̀́̄̌]/g
/** A letter without its tone mark (ü keeps its dots). */
const toneless = (ch: string) => ch.normalize('NFD').replace(TONE_MARKS, '').normalize('NFC').toLowerCase()
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The text as compared: NFC, spaces collapsed (pinyin: removed), trimmed. */
export function normalise(text: string, pinyin = false): string {
  const t = text.normalize('NFC').trim().replace(/\s+/g, ' ')
  return pinyin ? t.replace(/ /g, '') : t
}

/** Merge neighbouring parts of the same kind. */
function join(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = []
  for (const p of parts) {
    const last = out[out.length - 1]
    if (last && last.kind === p.kind) last.text += p.text
    else out.push({ ...p })
  }
  return out
}

export function diffAnswer(correctText: string, typedText: string, pinyin = false): AnswerDiff {
  const shownCorrect = correctText.normalize('NFC').trim().replace(/\s+/g, ' ')
  const typedShown = normalise(typedText, false)
  if (!typedShown) return { status: 'skipped', correct: [{ text: shownCorrect, kind: 'same' }], typed: [] }
  // compare letters only where they count: pinyin spaces are left out of the alignment and shown as they are
  const a = [...shownCorrect]
  const keep = a.map((ch) => !(pinyin && ch === ' '))
  const ca = a.filter((_, i) => keep[i])
  const tb = [...(pinyin ? typedShown.replace(/ /g, '') : typedShown)]
  if (ca.length === tb.length && ca.every((ch, i) => same(ch, tb[i]))) {
    return { status: 'correct', correct: [{ text: shownCorrect, kind: 'same' }], typed: [{ text: typedShown, kind: 'same' }] }
  }
  // edit distance: a letter right but for its tone costs less than a wrong one, so it lines up with its vowel
  const sub = (x: string, y: string) => (same(x, y) ? 0 : toneless(x) === toneless(y) ? 0.5 : 1)
  const n = ca.length, m = tb.length
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + sub(ca[i - 1], tb[j - 1]))
    }
  }
  const cParts: DiffKind[] = new Array(n).fill('same')
  const tParts: DiffPart[] = []
  let i = n, j = m
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + sub(ca[i - 1], tb[j - 1])) {
      const s = sub(ca[i - 1], tb[j - 1])
      const kind: DiffKind = s === 0 ? 'same' : s === 0.5 ? 'tone' : 'wrong'
      cParts[i - 1] = kind === 'wrong' ? 'missing' : kind
      tParts.unshift({ text: tb[j - 1], kind })
      i--; j--
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      cParts[i - 1] = 'missing'
      i--
    } else {
      tParts.unshift({ text: tb[j - 1], kind: 'wrong' })
      j--
    }
  }
  // back onto the shown correct answer, spaces included
  const correct: DiffPart[] = []
  let k = 0
  a.forEach((ch, idx) => { correct.push({ text: ch, kind: keep[idx] ? cParts[k++] : 'same' }) })
  return { status: 'different', correct: join(correct), typed: join(tParts) }
}
