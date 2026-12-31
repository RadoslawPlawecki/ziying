// The made-up content of the walkthrough and the screenshots: examples/example-content.json, the one set all tests use too
// (more names: tests/names.json). Never anything of a real collection.
import { readFileSync } from 'node:fs'

export const content = () => JSON.parse(readFileSync(new URL('../../examples/example-content.json', import.meta.url), 'utf8'))

/** The spots no character uses, some of them without a name, as in a collection that is still growing. */
export function unnamedSpots(c) {
  const used = new Set(c.characters.map((x) => x.place + x.tone))
  c.places.forEach((p, i) =>
    p.spots.forEach((s, j) => {
      if ((i + j) % 4 === 3 && !used.has(p.final + s.tone)) s.name = null
    }),
  )
  return c
}
