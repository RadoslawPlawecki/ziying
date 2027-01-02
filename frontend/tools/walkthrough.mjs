// The whole walkthrough (ui-walkthrough.mjs) in parts side by side, each against an app of its own that this script starts on an
// empty temporary data folder, and stops and deletes at the end, also after a failure. Never the user's app or data.
//
//   node tools/walkthrough.mjs <resources folder> [parts, 4 by default] [round,round]
//
// The resources folder is what `ziying setup` downloaded (recordings, dictionary, stroke data): it is copied once, never changed.
// One long run instead: 1 as the number of parts.
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withScratchApp } from './scratch-app.mjs'

const [resources, asked = '4', only] = process.argv.slice(2)
const [, one, count] = /^(?:(\d+)\/)?(\d+)$/.exec(asked) ?? []
if (!resources || !existsSync(join(resources, 'audio')) || !(Number(count) >= 1) || (one && !(one >= 1 && Number(one) <= Number(count)))) {
  console.error(
    'usage: node tools/walkthrough.mjs <resources folder of a data folder where setup has run> [parts, or 2/4: the second of four alone] [round,round]',
  )
  process.exit(2)
}
const HERE = dirname(fileURLToPath(import.meta.url))

/** About how many seconds the slow rounds take, to share them out evenly; any other counts as 6. */
const SECONDS = {
  screenshots: 198,
  leaving: 120,
  whatsNewWidths: 20,
  redNumbers: 40,
  days: 109,
  shellAndPhone: 71,
  gaps: 53,
  filters: 51,
  linked: 51,
  reviewFoot: 42,
  createItems: 38,
  views: 38,
  missingFields: 32,
  narrow: 30,
  hanzi: 29,
  panelLines: 26,
  toggleAndTouch: 23,
  fieldsAndScene: 22,
  guidedSay: 21,
  forms: 21,
  motion: 20,
  answer: 18,
  whatsNew: 18,
  settings: 18,
  policy: 20,
  reviewHead: 17,
  readings: 16,
  rating: 16,
  navigation: 15,
  layers: 14,
  errors: 14,
  mobile: 13,
  panelSwap: 13,
  popovers: 12,
  categories: 8,
  openRows: 9,
}
const rounds =
  only?.split(',') ??
  spawnSync(process.execPath, [join(HERE, 'ui-walkthrough.mjs'), '--rounds'], { encoding: 'utf8' })
    .stdout.trim()
    .split(',')
const parts = Array.from({ length: Math.min(Number(count), rounds.length) }, () => ({ s: 0, rounds: [] }))
for (const r of [...rounds].sort((a, b) => (SECONDS[b] ?? 6) - (SECONDS[a] ?? 6))) {
  const p = parts.reduce((a, b) => (b.s < a.s ? b : a))
  p.s += SECONDS[r] ?? 6
  p.rounds.push(r)
}
// in the order of the walkthrough: `screenshots` leaves thousands of characters behind and comes last
for (const p of parts) p.rounds.sort((a, b) => rounds.indexOf(a) - rounds.indexOf(b))

if (one) parts.splice(0, parts.length, parts[one - 1]) // CI: each part on a computer of its own

const run = ({ rounds: mine }, i) =>
  withScratchApp(async ({ url, data }) => {
    const walk = spawn(process.execPath, [join(HERE, 'ui-walkthrough.mjs'), url, join(data, 'out')], {
      env: { ...process.env, WALK_ONLY: mine.join() },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let text = '',
      rest = ''
    const took = (chunk) => {
      text += chunk
      const lines = (rest + chunk).split('\n')
      rest = lines.pop()
      for (const l of lines) console.log(`${i + 1} ${((Date.now() - began) / 1000).toFixed(1).padStart(6)} ${l}`)
    }
    for (const s of [walk.stdout, walk.stderr]) s.setEncoding('utf8').on('data', took)
    const code = await new Promise((r) => walk.on('close', r))
    return { code, text }
  }, shared)

const began = Date.now()
// one copy for all parts: thousands of small files, a minute for each part's own (robocopy: several at a time)
const shared = join(mkdtempSync(join(tmpdir(), 'ziying-walk-')), 'resources')
if (process.platform === 'win32') spawnSync('robocopy', [resolve(resources), shared, '/E', '/MT:16', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'])
if (!existsSync(join(shared, 'audio'))) cpSync(resources, shared, { recursive: true })
const all = await Promise.allSettled(parts.map(run))
rmSync(dirname(shared), { recursive: true, force: true })
const texts = all.map((r) => (r.status === 'fulfilled' ? r.value.text : ''))
const bad = texts.flatMap((t) => t.split('\n').filter((l) => /^FAIL |^ {2}error: /.test(l)))
const ok = texts.reduce((n, t) => n + (t.match(/^ok /gm)?.length ?? 0), 0)
console.log(
  `\n${ok} steps ok, ${bad.length} failures or console errors, ${Math.round((Date.now() - began) / 1000)} s in ${parts.length} part${parts.length > 1 ? 's' : ''}`,
)
for (const b of bad) console.log(b)
for (const [i, r] of all.entries()) {
  if (r.status === 'rejected') console.log(`part ${i + 1} (${parts[i].rounds.join()}): ${r.reason.message}`)
  else if (r.value.code && !/^FAIL |^ {2}error: /m.test(r.value.text))
    console.log(`part ${i + 1} (${parts[i].rounds.join()}) stopped:\n${r.value.text.trim().split('\n').slice(-12).join('\n')}`)
}
process.exit(all.every((r) => r.status === 'fulfilled' && r.value.code === 0) ? 0 : 1)
