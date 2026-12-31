// Background patterns in every theme x variant, On and Off: screenshots of the sidebar, the dashboard's top
// band and an empty state, plus a contrast check of every text element inside a PatternSurface.
//
//   node tools/pattern-screenshots.mjs <base-url> <out-dir>
//
// Run it against a throwaway app with an EMPTY data folder (so the dashboard shows its empty state), never
// your own: it changes the appearance settings. For example:
//   uv run ziying --data <empty scratch folder> run --no-browser --port 8717
//   node tools/pattern-screenshots.mjs http://127.0.0.1:8717 <out-dir>
//
// The check: for each text node in a .pattern-surface, the colour it is drawn in against the background it
// sits on with the theme's accent laid over it at the pattern's opacity (its strongest point: a line fully
// covers that pixel). Text on a solid fill of its own inside the surface (a button, the current nav item)
// has no pattern under it and is skipped. Rules: the theme's text colour 7:1, other text 4.5:1, the logo
// 3:1. Failures go to patterns-contrast.json and the exit code is 1. With prefers-contrast: more it also
// checks that no pattern is drawn.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { outDir } from './outdir.mjs'

const [base, outArg] = process.argv.slice(2)
if (!base) {
  console.error('usage: node tools/pattern-screenshots.mjs <base-url> [out-dir]  (out-dir outside the repository; default: the temp folder)')
  process.exit(2)
}
const out = outDir(outArg, 'patterns')
console.log(`screenshots in ${out}`)
mkdirSync(out, { recursive: true })
const THEMES = ['focus', 'sky', 'ink', 'dunhuang', 'porcelain', 'classic'] // as in src/theme/themes.ts
const PARTS = { sidebar: 'aside.pattern-surface', band: 'header.page-band', empty: '.empty-state' }

async function put(settings) {
  const r = await fetch(`${base}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) })
  if (!r.ok) throw new Error(`PUT /api/settings: ${r.status} ${await r.text()}`)
}

/** In the page: every text element inside a pattern surface, measured against its background + pattern. */
function measure() {
  const rgba = (c) => {
    c = c.trim()
    if (c.startsWith('#')) return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1)
    const v = c
      .replace(/^rgba?\(|\)$/g, '')
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number)
    return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]
  }
  const lum = ([r, g, b]) => {
    const ch = (x) => {
      x /= 255
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
  }
  const ratio = (a, b) => {
    const [h, l] = [lum(a), lum(b)].sort((x, y) => y - x)
    return (h + 0.05) / (l + 0.05)
  }
  const mix = (f, b, a) => [0, 1, 2].map((i) => f[i] * a + b[i] * (1 - a))
  const results = []
  for (const surface of document.querySelectorAll('.pattern-surface')) {
    const pseudo = getComputedStyle(surface, '::before')
    if (pseudo.display === 'none' || pseudo.content === 'none') continue
    const alpha = parseFloat(pseudo.opacity)
    const accent = rgba(pseudo.backgroundColor)
    const text = rgba(getComputedStyle(surface).getPropertyValue('--text'))
    const walker = document.createTreeWalker(surface, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue
      const el = node.parentElement
      if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue
      // the first solid background from the text up: inside the surface (no pattern under it) or the surface's
      let n = el,
        inside = false,
        bg = null
      for (; n; n = n.parentElement) {
        const b = rgba(getComputedStyle(n).backgroundColor)
        if (b[3] > 0) {
          bg = b
          inside = n !== surface && surface.contains(n)
          break
        }
      }
      if (inside || !bg) continue
      const fg = rgba(getComputedStyle(el).color)
      const logo = !!el.closest('.brand-mark')
      const need = logo ? 3 : fg.slice(0, 3).join() === text.slice(0, 3).join() ? 7 : 4.5
      const r = ratio(fg, mix(accent, bg, alpha))
      results.push({ text: node.textContent.trim().slice(0, 40), surface: surface.className, ratio: +r.toFixed(2), need, ok: r >= need })
    }
  }
  return results
}

const browser = await chromium.launch()
const report = { failures: [], checked: 0, contrastMore: null }
const rows = []
try {
  for (const theme of THEMES)
    for (const mode of ['light', 'dark']) {
      const name = `${theme}-${mode}`
      const cells = []
      for (const patterns of ['on', 'off']) {
        await put({ appearance_mode: mode, [`${mode}_theme`]: theme, background_patterns: patterns })
        const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 })
        const page = await context.newPage()
        await page.goto(`${base}/#/`, { waitUntil: 'networkidle' })
        await page.evaluate(() => document.fonts.ready)
        if (!(await page.locator(PARTS.empty).count())) throw new Error('no empty state: run this against an empty data folder')
        for (const [part, sel] of Object.entries(PARTS)) {
          const file = `${name}-${patterns}-${part}.png`
          await page
            .locator(sel)
            .first()
            .screenshot({ path: join(out, file) })
          cells.push(file)
        }
        if (patterns === 'on') {
          const results = await page.evaluate(measure)
          report.checked += results.length
          report.failures.push(...results.filter((r) => !r.ok).map((r) => ({ variant: name, ...r })))
        }
        await context.close()
      }
      rows.push([name, cells])
      console.log(name)
    }

  // prefers-contrast: more switches the patterns off
  await put({ background_patterns: 'on' })
  const context = await browser.newContext({ contrast: 'more' })
  const page = await context.newPage()
  await page.goto(`${base}/#/`, { waitUntil: 'networkidle' })
  report.contrastMore = await page.evaluate(() => [...document.querySelectorAll('.pattern-surface')].map((s) => getComputedStyle(s, '::before').display))
  if (report.contrastMore.some((d) => d !== 'none')) report.failures.push({ variant: 'prefers-contrast: more', text: 'a pattern is drawn' })
  await context.close()

  // contact sheet: one row per variant; sidebar, band and empty state, On then Off
  const img = (f) => `data:image/png;base64,${readFileSync(join(out, f)).toString('base64')}`
  const sheet = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  const html = rows
    .map(
      ([name, c]) => `<h2>${name}</h2><div class="row">
      <figure class="side"><img src="${img(c[0])}"><figcaption>On</figcaption></figure>
      <figure class="side"><img src="${img(c[3])}"><figcaption>Off</figcaption></figure>
      <div class="stack"><img src="${img(c[1])}"><img src="${img(c[2])}"><span>On</span></div>
      <div class="stack"><img src="${img(c[4])}"><img src="${img(c[5])}"><span>Off</span></div></div>`,
    )
    .join('')
  await sheet.setContent(
    `<!doctype html><style>
    body { margin: 12px; font: 600 14px system-ui; } h2 { font-size: 15px; margin: 14px 0 6px; }
    .row { display: grid; grid-template-columns: 150px 150px 1fr 1fr; gap: 10px; align-items: start; }
    figure { margin: 0; } img { width: 100%; display: block; border: 1px solid gray; }
    .side img { height: 300px; object-fit: cover; object-position: top left; }
    .stack { display: grid; gap: 6px; }</style>${html}`,
    { waitUntil: 'load' },
  )
  await sheet.screenshot({ path: join(out, 'patterns-sheet.png'), fullPage: true })
} finally {
  await browser.close()
}
writeFileSync(join(out, 'patterns-contrast.json'), JSON.stringify(report, null, 1))
console.log(`checked ${report.checked} text elements, ${report.failures.length} failure(s)`)
if (report.failures.length) {
  console.log(report.failures)
  process.exit(1)
}
