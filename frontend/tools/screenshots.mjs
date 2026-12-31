// Screenshots of every theme x variant, for checking the themes by eye.
//
//   node tools/screenshots.mjs <base-url> <out-dir> [ui-font ...]
//
// Run it against a throwaway copy of the app, never your own data folder: it changes the appearance settings
// and starts review sessions (it never rates a card). For example:
//   uv run ziying --data <scratch folder with content and resources> run --no-browser --port 8715
//   node tools/screenshots.mjs http://127.0.0.1:8715 <out-dir> source-sans-3 inter
//
// For each font and theme x variant it saves the dashboard, a scene · read answer side mid-animation, the
// Places view and Settings → Appearance, and writes contact-<font>.png: the dashboards of all 12 variants.
// It also records which font files the dashboard downloads at startup (fonts-at-startup.json).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { outDir } from './outdir.mjs'

const [base, outArg, ...fontArgs] = process.argv.slice(2)
if (!base) {
  console.error('usage: node tools/screenshots.mjs <base-url> [out-dir] [ui-font ...]  (out-dir outside the repository; default: the temp folder)')
  process.exit(2)
}
const out = outDir(outArg, 'themes')
console.log(`screenshots in ${out}`)
const fonts = fontArgs.length ? fontArgs : ['source-sans-3']
const THEMES = ['focus', 'sky', 'ink', 'dunhuang', 'porcelain', 'classic'] // as in src/theme/themes.ts
const VIEW = { width: 1280, height: 860 }
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

async function put(settings) {
  const r = await fetch(`${base}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) })
  if (!r.ok) throw new Error(`PUT /api/settings: ${r.status} ${await r.text()}`)
}

async function open(browser, path, onRequest) {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1, colorScheme: 'light' })
  let page = await context.newPage()
  await page.goto(`${base}/${path}`, { waitUntil: 'networkidle' })
  if (onRequest) {
    // a returning visit, as at every start but the first: the inline script has the stored appearance
    await page.close()
    page = await context.newPage()
    page.on('request', (r) => onRequest(r.url()))
    await page.goto(`${base}/${path}`, { waitUntil: 'networkidle' })
  }
  await page.evaluate(() => document.fonts.ready)
  await pause(250)
  return { context, page }
}

const browser = await chromium.launch()
const startup = {}
try {
  for (const font of fonts) {
    const dir = join(out, font)
    mkdirSync(dir, { recursive: true })
    const shots = []
    for (const theme of THEMES) {
      for (const mode of ['light', 'dark']) {
        const name = `${theme}-${mode}`
        await put({ appearance_mode: mode, [`${mode}_theme`]: theme, ui_font: font, scene_font: 'same' })

        const requested = []
        let { context, page } = await open(browser, '#/', (u) => {
          if (u.endsWith('.woff2')) requested.push(u.split('/').pop())
        })
        await page.screenshot({ path: join(dir, `${name}-dashboard.png`), fullPage: true })
        startup[`${font} ${name}`] = requested
        shots.push(`${name}-dashboard.png`)
        await context.close()

        ;({ context, page } = await open(browser, '#/review?kinds=scene_read&mode=new'))
        const field = page.locator('.card-layout input').first()
        if (await field.count()) {
          await field.fill('green')
          await page.keyboard.press('Enter')
          await pause(900) // mid-animation: the first strokes drawn, the current one in the accent colour
        }
        await page.screenshot({ path: join(dir, `${name}-scene-read.png`), fullPage: true })
        await context.close()

        ;({ context, page } = await open(browser, '#/places'))
        await page.screenshot({ path: join(dir, `${name}-places.png`), fullPage: true })
        await context.close()

        ;({ context, page } = await open(browser, '#/settings'))
        await page.locator('section.appearance').screenshot({ path: join(dir, `${name}-appearance.png`) })
        await context.close()
        console.log(font, name)
      }
    }
    // contact sheet: the 12 dashboards, two per row (light | dark), labelled
    const sheet = await browser.newPage({ viewport: { width: 1320, height: 800 } })
    // a page made with setContent cannot load file:// images: embed them
    const img = (s) => `data:image/png;base64,${readFileSync(join(dir, s)).toString('base64')}`
    const cells = shots.map((s) => `<figure><img src="${img(s)}"><figcaption>${s.replace('-dashboard.png', '')}</figcaption></figure>`).join('')
    await sheet.setContent(
      `<!doctype html><style>
      body { margin: 12px; font: 600 15px system-ui; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      figure { margin: 0; } img { width: 100%; height: 400px; object-fit: cover; object-position: top left; border: 1px solid gray; display: block; }
      figcaption { padding: 4px 0; }</style>${cells}`,
      { waitUntil: 'load' },
    )
    await sheet.screenshot({ path: join(out, `contact-${font}.png`), fullPage: true })
    await sheet.close()
  }
} finally {
  await browser.close()
}
writeFileSync(join(out, 'fonts-at-startup.json'), JSON.stringify(startup, null, 1))
