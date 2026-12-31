import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/* Which libraries are really in the built files: libraries.json beside them, a name, version and licence each. The tests compare
   it with THIRD_PARTY_NOTICES.md (tests/test_third_party.py). Workers are built on their own and before, so they only add to it. */
interface Library {
  name: string
  version: string
  licence: string
}
const found = new Map<string, Library>()

function add(id: string) {
  const path = id.replaceAll('\\', '/')
  // the few lines Rolldown and Vite put in themselves
  const own = path.startsWith('\0rolldown/') ? 'node_modules/rolldown' : path.startsWith('\0vite/') ? 'node_modules/vite' : null
  const folder = own ?? /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+/.exec(path.replace(/^\0/, ''))?.[0]
  if (!folder || found.has(folder)) return
  const p = JSON.parse(readFileSync(`${folder}/package.json`, 'utf8')) as { name: string; version: string; license?: string | { type: string } }
  found.set(folder, { name: p.name, version: p.version, licence: typeof p.license === 'object' ? p.license.type : (p.license ?? '') })
}

export default function libraries(worker = false): Plugin {
  return {
    name: 'ziying-libraries',
    generateBundle(_, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk') for (const [id, m] of Object.entries(file.modules)) if (m.renderedLength > 0) add(id)
      }
      if (worker) return
      const list = [...found.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
      this.emitFile({ type: 'asset', fileName: 'libraries.json', source: `${JSON.stringify(list, null, 1)}\n` })
    },
  }
}
