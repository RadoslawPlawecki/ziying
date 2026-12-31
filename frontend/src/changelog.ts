/* CHANGELOG.md, the only text of the What's new page, bundled when the frontend is built (tests/test_changelog.py checks
   its format). Its introduction lists one sentence a series ("- **0.8**: …"); "1.0" is the sentence of the band Version 1,
   "Before 1.0" that of the band before it. Then the versions: an optional one-sentence summary, and groups of changes.
   changelogTable() puts them in the page's three levels: major, series (0.8), version. */
import text from '../../CHANGELOG.md?raw'

export interface ChangeGroup {
  title: string
  items: string[]
}
export interface Version {
  version: string
  date: string | null
  summary: string
  groups: ChangeGroup[]
}

export const UNRELEASED = 'Unreleased'

export function parseChangelog(md: string): Version[] {
  const out: Version[] = []
  for (const line of md.split(/\r?\n/)) {
    const head = /^## \[(.+?)\](?: - (\d{4}-\d{2}-\d{2}))?\s*$/.exec(line)
    const last = out[out.length - 1]
    if (head) out.push({ version: head[1], date: head[2] ?? null, summary: '', groups: [] })
    else if (!last) continue // the file's own title and introduction
    else if (line.startsWith('### ')) last.groups.push({ title: line.slice(4).trim(), items: [] })
    else if (line.startsWith('- ')) last.groups[last.groups.length - 1]?.items.push(line.slice(2).trim())
    else if (line.trim()) last.summary = `${last.summary} ${line.trim()}`.trim()
  }
  return out
}

/** The sentences of the introduction, before the first version: { '0.8': '…', 'Before 1.0': '…' }. */
export function parseSentences(md: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of md.split(/^## /m)[0].split(/\r?\n/)) {
    const m = /^- \*\*(.+?)\*\*: (.+)$/.exec(line.trim())
    if (m) out[m[1]] = m[2].trim()
  }
  return out
}

export const CHANGELOG = parseChangelog(text)
export const SENTENCES = parseSentences(text)
export const changeCount = (v: Version) => v.groups.reduce((n, g) => n + g.items.length, 0)

/** Below 0: a is older than b. Compared number by number, so 0.10.0 comes after 0.9.0. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0)
    if (d) return d
  }
  return 0
}

/** `own`: x.y.0, whose changes stand under the series' row; `versions`: the others, newest first; from `date` to `until`. */
export interface Series {
  name: string
  date: string | null
  until: string | null
  sentence: string
  own: Version | null
  versions: Version[]
}
/** `title`: "Version 1", "Before 1.0"; null while there is no 1.0.0: no bands then. `release`: x.0.0, only here, never a row. */
export interface Major {
  title: string | null
  date: string | null
  since: boolean
  sentence: string
  release: Version | null
  series: Series[]
}

export const BEFORE = 'Before 1.0'

export function changelogTable(versions: Version[], sentences: Record<string, string>): Major[] {
  const released = versions.filter((v) => v.version !== UNRELEASED).sort((a, b) => compareVersions(b.version, a.version))
  const bands = released.some((v) => v.version === '1.0.0')
  const part = (v: Version) => v.version.split('.').map(Number)
  const first = (list: Version[]) => list[list.length - 1]?.date ?? null // the date of the first one
  const by = (list: Version[], key: (v: Version) => string) => {
    const groups = new Map<string, Version[]>()
    for (const v of list) groups.set(key(v), [...(groups.get(key(v)) ?? []), v])
    return [...groups]
  }
  return by(released, (v) => (bands ? String(part(v)[0]) : '')).map(([major, all]) => {
    const release = (major !== '' && major !== '0' && all.find((v) => v.version === `${major}.0.0`)) || null
    return {
      title: major === '' ? null : major === '0' ? BEFORE : `Version ${major}`,
      date: release?.date ?? first(all),
      since: major === '0',
      release,
      sentence: major === '' ? '' : (sentences[major === '0' ? BEFORE : `${major}.0`] ?? ''),
      series: by(
        all.filter((v) => v !== release),
        (v) => part(v).slice(0, 2).join('.'),
      ).map(([name, list]) => {
        const own = list.find((v) => part(v)[2] === 0) ?? null
        // the sentence of 1.0 is the band's
        return {
          name,
          date: first(list),
          until: list[0]?.date ?? null,
          sentence: release && name === `${major}.0` ? '' : (sentences[name] ?? ''),
          own,
          versions: list.filter((v) => v !== own),
        }
      }),
    }
  })
}
