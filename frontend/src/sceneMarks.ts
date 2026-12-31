/* The formatting of a scene, kept in its plain text: **bold**, *italic*, lines starting with "- " as a list, and
   {guest:Nora}, {place:…}, {object:…}, {keyword:…} highlights (the keys stay when the terms are renamed). A mark stays within
   its line, and one that is not closed is ordinary text, so a scene written before this reads as it did. parseScene()
   makes a small tree that SceneText.tsx draws as React elements: no HTML is ever read from the text. */

export const HIGHLIGHTS = ['guest', 'place', 'object', 'keyword'] as const
export type Highlight = (typeof HIGHLIGHTS)[number]
/** What a highlight is called: the renameable terms (`t`), and the character's own keyword. */
export const highlightName = (h: Highlight, t: (k: string) => string) => (h === 'keyword' ? 'Keyword' : t(h))
export type Mark = 'bold' | 'italic' | Highlight
export type Inline = { type: 'text'; text: string } | { type: Mark; children: Inline[] }
export type Block = { type: 'lines'; children: Inline[] } | { type: 'list'; items: Inline[][] }

const MARKS = /\*\*(\S|\S.*?\S)\*\*(?!\*)|\*([^\s*]|[^\s*].*?[^\s*])\*(?!\*)|\{(guest|place|object|keyword):\s*([^{}\n]*[^{}\s])\s*\}/gu
const ITEM = /^\s*- (.*\S)\s*$/

function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  const plain = (s: string) => {
    const last = out[out.length - 1]
    if (!s) return
    if (last?.type === 'text') last.text += s
    else out.push({ type: 'text', text: s })
  }
  let at = 0
  MARKS.lastIndex = 0
  for (const m of text.matchAll(MARKS)) {
    if (m[0][0] === '*' && /\d/.test(text[m.index - 1] ?? '')) continue // 5*3*2 is a sum
    plain(text.slice(at, m.index))
    if (m[1] != null) out.push({ type: 'bold', children: parseInline(m[1]) })
    else if (m[2] != null) out.push({ type: 'italic', children: parseInline(m[2]) })
    else out.push({ type: m[3] as Highlight, children: parseInline(m[4]) })
    at = m.index + m[0].length
  }
  plain(text.slice(at))
  return out
}

export function parseScene(text: string): Block[] {
  const blocks: Block[] = []
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const item = ITEM.exec(line)
    const last = blocks[blocks.length - 1]
    if (item) {
      if (last?.type === 'list') last.items.push(parseInline(item[1]))
      else blocks.push({ type: 'list', items: [parseInline(item[1])] })
    } else if (last?.type === 'lines') last.children.push({ type: 'text', text: '\n' }, ...parseInline(line))
    else blocks.push({ type: 'lines', children: parseInline(line) })
  }
  return blocks
}

// --------------------------------------------------------------------------- lines, as the editor holds them
/** A stretch of a line with one formatting. `unit`: which highlight of the line it belongs to, so that two beside each other
 *  stay two ({guest:a}{guest:b}). */
export interface Run {
  text: string
  bold: boolean
  italic: boolean
  hl: Highlight | null
  unit?: number
}
/** One line of the text: a list item or not, its runs, and the text it was read from. */
export interface Line {
  item: boolean
  runs: Run[]
  raw: string | null
}

const flat = (nodes: Inline[], m: Omit<Run, 'text'>, units = { n: 0 }): Run[] =>
  nodes.flatMap((n) =>
    n.type === 'text'
      ? [{ text: n.text, ...m }]
      : flat(
          n.children,
          n.type === 'bold' ? { ...m, bold: true } : n.type === 'italic' ? { ...m, italic: true } : { ...m, hl: n.type, unit: units.n++ },
          units,
        ),
  )
const PLAIN = { bold: false, italic: false, hl: null }

export function parseLine(raw: string): Line {
  const text = raw.replace(/\r$/, '')
  const item = ITEM.exec(text)
  return { item: !!item, runs: flat(parseInline(item ? item[1] : text), PLAIN), raw }
}
export const linesOf = (text: string): Line[] => text.split('\n').map(parseLine)

/* Two lines that read the same are the same here: bold and italic do not show on a space, a highlight does not reach over
   the spaces at its ends, and a list item has none at its ends. */
interface Char extends Omit<Run, 'text'> {
  c: string
}
const charsOf = (runs: Run[]): Char[] => runs.flatMap(({ text, ...m }) => Array.from(text, (c) => ({ c, ...m })))
const space = (c: Char | undefined) => !!c && /\s/.test(c.c)
function settled(runs: Run[], item: boolean): Char[] {
  let chars = charsOf(runs)
  if (item) {
    const from = chars.findIndex((c) => !space(c))
    chars = from < 0 ? [] : chars.slice(from, chars.length - [...chars].reverse().findIndex((c) => !space(c)))
  }
  return chars.map((ch, i) => {
    if (!space(ch)) return ch
    let hl = ch.hl
    for (const step of [-1, 1]) {
      let j = i
      while (space(chars[j]) && chars[j].hl === ch.hl) j += step
      if (chars[j]?.hl !== ch.hl) hl = null
    }
    return { c: ch.c, bold: false, italic: false, hl, unit: hl ? ch.unit : undefined }
  })
}
export function sameLine(a: Pick<Line, 'item' | 'runs'>, b: Pick<Line, 'item' | 'runs'>): boolean {
  if (a.item !== b.item) return false
  const x = settled(a.runs, a.item),
    y = settled(b.runs, b.item)
  return x.length === y.length && x.every((c, i) => c.c === y[i].c && c.bold === y[i].bold && c.italic === y[i].italic && c.hl === y[i].hl)
}

type Key = 'bold' | 'italic' | 'hl'
const ORDERS: Key[][] = [
  ['bold', 'italic', 'hl'],
  ['hl', 'bold', 'italic'],
  ['italic', 'bold', 'hl'],
  ['hl', 'italic', 'bold'],
  ['bold', 'hl', 'italic'],
  ['italic', 'hl', 'bold'],
]

/** The text with its marks, the first of `order` outermost. A mark hugs the words: spaces at its ends go outside it. */
function write(chars: Char[], order: Key[]): string {
  const [key, ...rest] = order
  if (!key) return chars.map((c) => c.c).join('')
  let out = ''
  for (let a = 0; a < chars.length;) {
    let b = a + 1
    while (
      b < chars.length &&
      ((chars[b][key] === chars[a][key] && (key !== 'hl' || chars[b].unit === chars[a].unit)) ||
        // a space between two words of one mark goes with them
        (key !== 'hl' && chars[a][key] && space(chars[b]) && chars.slice(b).find((c) => !space(c))?.[key]))
    )
      b++
    const part = chars.slice(a, b)
    const on = part[0][key]
    const first = part.findIndex((c) => !space(c))
    if (!on || first < 0) out += write(part, rest)
    else {
      let end = part.length
      while (space(part[end - 1])) end--
      const text = write(part.slice(first, end), rest)
      const plain = (cs: Char[]) => cs.map((c) => c.c).join('')
      const mark = key === 'bold' ? `**${text}**` : key === 'italic' ? `*${text}*` : `{${on}:${text}}`
      out += plain(part.slice(0, first)) + mark + plain(part.slice(end))
    }
    a = b
  }
  return out
}

/** `now` is `was` without some signs of marks, and no formatted word has become a plain one. */
function onlyMarksGone(was: Char[], now: Char[]): boolean {
  const set = (c: Char) => c.bold || c.italic || c.hl
  let j = 0
  for (let i = 0; i < was.length; i++) {
    const c = was[i]
    if (now[j]?.c === c.c && (!set(c) || set(now[j]))) {
      j++
      continue
    }
    const sign = /^(?:[*}]|\{(?:guest|place|object|keyword):\s*)/.exec(
      was
        .slice(i, i + 12)
        .map((x) => x.c)
        .join(''),
    )
    if (!sign) return false
    i += sign[0].length - 1
  }
  return j === now.length
}

/** The text of one line. A line that still reads as the text it came from keeps that text, letter for letter. A mark the
 *  format cannot say there (a highlight with a brace in it) is left out. */
export function lineText({ item, runs, raw }: Line): string {
  if (raw != null && sameLine(parseLine(raw), { item, runs })) return raw
  const chars = settled(runs, item)
  if (item && !chars.length) return ''
  const tryAs = (cs: Char[]): string | null => {
    const want = cs.map(({ c, ...m }) => ({ text: c, ...m }))
    const found = ORDERS.map((o) => (item ? '- ' : '') + write(cs, o)).filter((t) => sameLine(parseLine(t), { item, runs: want }))
    return found.sort((a, b) => a.length - b.length)[0] ?? null
  }
  const whole = tryAs(chars)
  if (whole != null) return whole
  // signs typed around formatted words make other marks with them: *word* and a star more on each side is **word**
  if (chars.some((c) => /[*{}]/.test(c.c))) {
    for (const o of ORDERS) {
      const text = (item ? '- ' : '') + write(chars, o)
      if (onlyMarksGone(chars, settled(parseLine(text).runs, item))) return text
    }
  }
  // leave out as little as possible: one mark of one stretch, then all of one kind
  const kinds: Key[] = ['italic', 'bold', 'hl']
  const without = (cs: Char[], key: Key, on = (_: number) => true) => cs.map((c, i) => (on(i) ? { ...c, [key]: key === 'hl' ? null : false } : c))
  for (const key of kinds) {
    for (let a = 0; a < chars.length;) {
      let b = a + 1
      while (b < chars.length && chars[b][key] === chars[a][key]) b++
      const [from, to] = [a, b]
      const less = chars[a][key] ? tryAs(without(chars, key, (i) => i >= from && i < to)) : null
      if (less != null) return less
      a = b
    }
  }
  let rest = chars
  for (const key of kinds) {
    rest = without(rest, key)
    const less = tryAs(rest)
    if (less != null) return less
  }
  return (item ? '- ' : '') + chars.map((c) => c.c).join('') // read again, it may turn out formatted: the editor then shows that
}

/** The text of the whole scene; a list item without text is left out. */
export const sceneText = (lines: Line[]): string =>
  lines
    .filter((l) => !l.item || l.runs.some((r) => r.text.trim()))
    .map(lineText)
    .join('\n')
