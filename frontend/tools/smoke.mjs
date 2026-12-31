// The short run through the app in a real browser, for every push (.github/workflows/ci.yml): eight paths a user takes, on a scratch app
// with the example content and nothing downloaded. Any console error fails it, too.
//
//   node tools/smoke.mjs [folder]        what it keeps when it fails: a screenshot and a trace (npx playwright show-trace <file>)
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { withScratchApp } from './scratch-app.mjs'

const out = process.argv[2]
const EXAMPLE = fileURLToPath(new URL('../../examples/example-content.json', import.meta.url))

async function smoke({ url }) {
  const browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-GB' })
  await context.tracing.start({ screenshots: true, snapshots: true })
  const page = await context.newPage(),
    errors = []
  page.setDefaultTimeout(15_000)
  // nothing is downloaded here, so the app finds no stroke data: that one answer is right. Every failed request is named by `response`
  const noStrokes = (r) => r.status() === 404 && /^\/(resources\/strokes\/[^/]+\.json|api\/cards\/\d+\/strokes)$/.test(r.url().slice(url.length))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource: the server responded')) errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400 && !noStrokes(r)) errors.push(`${r.status()} ${r.request().method()} ${r.url().slice(url.length)}`)
  })
  const api = async (path, method = 'GET', body) =>
    (await fetch(url + path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json()
  const go = (hash) => page.goto(`${url}/${hash}`)
  const until = async (what, ask) => {
    // the server's answer, asked until it is there
    for (let n = 0; n < 60; n++) {
      if (await ask()) return
      await page.waitForTimeout(250)
    }
    throw new Error(`never happened: ${what}`)
  }
  const nextCard = () => page.waitForFunction(() => !document.querySelector('.rating-buttons') && document.querySelector('.reveal-row'))
  /** One new card of a kind: shown, `before` the answer, rated Good, the rating undone, rated again. */
  const review = async (kind, before) => {
    await go('#/')
    await page.waitForSelector('.page.dash') // out of the review before,
    await page.waitForFunction(() => document.querySelectorAll('main .page-frame').length <= 1) // which has faded out
    const [card] = await Promise.all([page.waitForResponse((r) => /\/api\/cards\/\d+\/answer$/.test(r.url())), go(`#/review?mode=new&kinds=${kind}`)])
    await page.waitForSelector('.reveal-row')
    await before?.()
    await page.keyboard.press('Enter')
    const id = Number(/cards\/(\d+)\//.exec(card.url())[1])
    const rated = async () => (await api(`/api/cards/${id}/history`)).history.length
    await page.waitForSelector('.rating-buttons')
    await page.waitForTimeout(400) // a rating counts after 300 ms (rateGuard.ts)
    await page.keyboard.press('3')
    await until('the rating is saved', async () => (await rated()) === 1)
    await nextCard()
    // Undo: the same card, as a question again
    await Promise.all([page.waitForResponse((r) => r.url().endsWith(`/api/cards/${id}/answer`)), page.keyboard.press('Control+z')])
    await until('the rating is undone', async () => (await rated()) === 0)
    await page.waitForSelector('.reveal-row')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.rating-buttons')
    await page.waitForTimeout(400)
    await page.keyboard.press('4')
    await until('the second rating is saved', async () => (await rated()) === 1)
    await nextCard()
  }

  const paths = {
    'import the example content': async () => {
      await go('#/import')
      await page.locator('input[type=file]').setInputFiles(EXAMPLE)
      await page.getByRole('button', { name: 'Apply', exact: true }).click()
      await until('18 characters', async () => (await api('/api/content/characters')).length === 18)
      await api('/api/settings', 'PUT', { rating_sounds: false, new_per_day: 100 })
    },
    'review a guest': () => review('guest'),
    'review a scene, read': () => review('scene_read'),
    'review a scene, written: drawn by hand': () =>
      review('scene_write', async () => {
        const box = await page.locator('.drawpad canvas, .drawpad-surface').first().boundingBox()
        await page.mouse.move(box.x + 60, box.y + 60)
        await page.mouse.down()
        await page.mouse.move(box.x + 180, box.y + 70, { steps: 8 })
        await page.mouse.move(box.x + 120, box.y + 200, { steps: 8 })
        await page.mouse.up()
        await page.locator('button:not([aria-disabled=true]):not(:disabled)', { hasText: 'Clear' }).waitFor() // something is drawn
      }),
    'add a character': async () => {
      await go('#/characters/new')
      await page.locator('.hanzi-input').fill('早')
      const field = (label) => page.locator('.field', { hasText: label }).locator('input').first()
      await field('Keyword').fill('Early')
      await field('Level').fill('1')
      await field('Pinyin').fill('zǎo')
      await page.getByRole('combobox', { name: 'Objects', exact: true }).fill('日')
      await page.getByRole('option', { name: /Sun/ }).click()
      await page.keyboard.press('Control+s')
      await until('早 is saved', async () => (await api('/api/content/characters')).some((c) => c.hanzi === '早'))
    },
    'edit a guest': async () => {
      await go('#/library/guests')
      await page.locator('.glist-row', { hasText: 'Henry' }).click()
      await page.locator('.modal textarea').first().fill('Waves from the window.')
      await page.keyboard.press('Control+Enter')
      await until('the note is saved', async () => (await api('/api/content/guests')).some((g) => g.name === 'Henry' && g.notes === 'Waves from the window.'))
    },
    'open a history': async () => {
      await go('#/library/guests?status=review')
      const reviewed = (await api('/api/content/guests')).find((g) => g.reviewed)
      await page.locator('.glist-row', { hasText: reviewed.name }).locator('.row-history').click()
      await page.locator('.modal', { hasText: 'Too easy' }).waitFor()
    },
    'make a backup': async () => {
      const before = (await api('/api/backups')).backups.length
      await go('#/import')
      await page.getByRole('button', { name: 'Back up now' }).click()
      await until('one more backup', async () => (await api('/api/backups')).backups.length === before + 1)
    },
  }
  let failed = ''
  for (const [name, path] of Object.entries(paths)) {
    const t = Date.now()
    try {
      await path()
      if (errors.length) throw new Error(`console errors: ${errors.join('; ')}`)
      console.log(`ok   ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`)
    } catch (e) {
      failed = name
      console.log(`FAIL ${name}: ${e.message}`)
      if (out) {
        mkdirSync(out, { recursive: true })
        await page.screenshot({ path: join(out, 'failed.png') })
      }
      break // each path stands on the ones before it
    }
  }
  await context.tracing.stop(failed && out ? { path: join(out, 'trace.zip') } : undefined)
  await browser.close()
  return !failed
}

process.exit((await withScratchApp(smoke)) ? 0 : 1)
