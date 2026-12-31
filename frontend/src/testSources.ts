/* Reading the app's own sources in a test, whatever their layout: what a test looks for never depends on where a line ends. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** A stylesheet with a line for each rule, `.a, .b { color: red; gap: 0; }`, a whole @media on one line; without its comments. */
export function ruleLines(css: string): string {
  let out = '',
    depth = 0
  for (const c of css
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')) {
    if (c === '{') depth++
    else if (c === '}') depth--
    out += c
    if (depth === 0 && (c === '}' || c === ';')) out += '\n'
  }
  return out.replace(/^ /gm, '')
}

/** index.css, a line for each rule. */
export const readCss = () => ruleLines(readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8'))

/** What stands in the parentheses after `name(`, for every call, without the space at its start. */
export function callArguments(code: string, name: RegExp): string[] {
  return [...code.matchAll(new RegExp(`(?:${name.source})\\(\\s*`, 'g'))].map((m) => {
    let i = m.index + m[0].length,
      depth = 1
    const from = i
    for (; i < code.length && depth; i++) depth += code[i] === '(' ? 1 : code[i] === ')' ? -1 : 0
    return code.slice(from, i - 1)
  })
}
