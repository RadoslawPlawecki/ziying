// Where the screenshot scripts write: a folder outside the repository (screenshots are for checking the work,
// never kept in the repo). Without one, a folder in the system temp directory.
import { tmpdir } from 'node:os'
import { dirname, relative, resolve, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

export function outDir(arg, name) {
  const out = resolve(arg || resolve(tmpdir(), `ziying-${name}`))
  const rel = relative(REPO, out)
  if (!rel.startsWith('..') && !isAbsolute(rel)) {
    console.error(`${out} is inside the repository: give a folder outside it (screenshots are never kept in the repo)`)
    process.exit(2)
  }
  return out
}
