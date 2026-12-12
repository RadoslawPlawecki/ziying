// Only for Node 21 (Vite 8 and Vitest need Node 20.19+ or 22.12+): their bundler passes a list of
// styles to util.styleText, which Node 21 accepts only one at a time. Not needed on Node 22.
// Used by `npm run build:node21` and `npm run test:node21`; remove once Node is upgraded.
import util from 'node:util'
import { syncBuiltinESMExports } from 'node:module'

const original = util.styleText
util.styleText = (format, text, ...rest) =>
  Array.isArray(format) ? format.reduceRight((t, f) => original(f, t), text) : original(format, text, ...rest)
syncBuiltinESMExports()
