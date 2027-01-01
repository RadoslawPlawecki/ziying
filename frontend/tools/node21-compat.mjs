// Only for Node 21 (Vite 8 and Vitest need Node 20.19+ or 22.12+): their bundler passes a list of
// styles to util.styleText, which Node 21 accepts only one at a time; and jsdom loads parse5 with require(), which is a module since
// version 8, the first without known security holes. Not needed on Node 22.
// Used by `npm run build:node21` and `npm run test:node21`; remove once Node is upgraded.
import util from 'node:util'
import Module, { syncBuiltinESMExports } from 'node:module'

const original = util.styleText
util.styleText = (format, text, ...rest) => (Array.isArray(format) ? format.reduceRight((t, f) => original(f, t), text) : original(format, text, ...rest))
syncBuiltinESMExports()

const parse5 = await import('parse5')
const load = Module._load
Module._load = (request, ...rest) => (request === 'parse5' ? parse5 : load(request, ...rest))

// the tests run in processes of their own, which need the same
process.env.NODE_OPTIONS ??= `--import ${import.meta.url}`
