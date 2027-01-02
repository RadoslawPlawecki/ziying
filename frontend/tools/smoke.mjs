// The short run through the app in a real browser, for every push (.github/workflows/ci.yml): nine paths a user takes, on a scratch app
// with the example content and nothing downloaded; then another website, which must neither read nor change anything. Any console error
// fails it, too, and anything the page's Content-Security-Policy refuses.
//
//   node tools/smoke.mjs [folder]        what it keeps when it fails: a screenshot and a trace (npx playwright show-trace <file>)
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { watchPolicy, withScratchApp } from './scratch-app.mjs'

const out = process.argv[2]
const EXAMPLE = fileURLToPath(new URL('../../examples/example-content.json', import.meta.url))

async function smoke({ url }) {
  const port = new URL(url).port
  // any name that ends in .example leads to this computer, as a website's own name could
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP *.example 127.0.0.1'] })
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-GB' })
  await watchPolicy(context)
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

  /** A page on another host name: it sends a form to the import, and asks the API for everything and for a change. */
  const otherWebsite = async () => {
    const site = createServer((_, res) => res.setHeader('Content-Type', 'text/html').end('<!doctype html><title>Another website</title>'))
    await new Promise((ok) => site.listen(0, '127.0.0.1', ok))
    const other = await browser.newPage()
    const content = JSON.stringify({ format: 'ziying-content/1', guests: [{ initial: 'f-', name: 'Flora' }] }) // the app itself would take this
    try {
      const everything = async () =>
        JSON.stringify([
          await api('/api/content/guests'),
          await api('/api/content/characters'),
          (await api('/api/backups')).backups,
          await api('/api/settings'),
        ])
      const before = await everything()
      await other.goto(`http://website.example:${site.address().port}/`)
      const got = await other.evaluate(
        async ([app, content]) => {
          const ask = (path, options) =>
            fetch(app + path, options).then(
              async (r) => `${r.type} ${r.status} ${(await r.text()).length}`,
              () => 'nothing',
            )
          const form = () => {
            const f = new FormData()
            f.append('file', new Blob([content]), 'content.json')
            f.append('dry_run', 'false')
            return f
          }
          return {
            read: await ask('/api/content/characters'),
            blind: await ask('/api/content/characters', { mode: 'no-cors' }),
            write: await ask('/api/import', { method: 'POST', body: form() }),
            blindWrite: await ask('/api/import', { method: 'POST', body: form(), mode: 'no-cors' }),
            remove: await ask('/api/content/guests/1', { method: 'DELETE' }),
          }
        },
        [url, content],
      )
      const readable = Object.entries(got).filter(([, v]) => v !== 'nothing' && v !== 'opaque 0 0')
      if (readable.length) throw new Error(`another website could read: ${JSON.stringify(readable)}`)
      // a form of its own: the answer is a page, so it is the whole window that goes there
      const [answer] = await Promise.all([
        other.waitForResponse((r) => r.url() === `${url}/api/import`),
        other.evaluate(
          ([app, content]) => {
            const f = Object.assign(document.createElement('form'), { method: 'post', action: `${app}/api/import`, enctype: 'multipart/form-data' })
            const file = Object.assign(document.createElement('input'), { type: 'file', name: 'file' })
            const t = new DataTransfer()
            t.items.add(new File([content], 'content.json'))
            file.files = t.files
            f.append(file, Object.assign(document.createElement('input'), { name: 'dry_run', value: 'false' }))
            document.body.append(f)
            f.submit()
          },
          [url, content],
        ),
      ])
      if (answer.status() !== 403) throw new Error(`the form of another website: ${answer.status()}`)
      if ((await everything()) !== before) throw new Error('another website changed something')
    } finally {
      await other.close()
      site.close()
    }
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
    'a form with unsaved changes asks before Back leaves it': async () => {
      await go('#/library/characters')
      await page.locator('.glist-row').first().waitFor()
      await go('#/characters/new')
      const keyword = page.locator('.field', { hasText: 'Keyword' }).locator('input').first(),
        question = page.getByRole('dialog', { name: 'Discard changes?' }),
        at = () => page.evaluate(() => location.hash)
      await keyword.fill('Typed')
      await page.evaluate(() => history.back())
      await question.getByRole('button', { name: 'Keep editing' }).click()
      await question.waitFor({ state: 'detached' })
      if ((await at()) !== '#/characters/new' || (await keyword.inputValue()) !== 'Typed') throw new Error(`Keep editing: ${await at()}`)
      await page.evaluate(() => history.back())
      await question.getByRole('button', { name: 'Discard', exact: true }).click()
      await page.waitForFunction(() => location.hash === '#/library/characters')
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
    'the page runs no script but its own': async () => {
      const other = await context.newPage(),
        said = []
      other.on('console', (m) => said.push(m.text()))
      await other.goto(url)
      const ran = await other.evaluate(() => {
        const s = document.createElement('script')
        s.textContent = 'window.__ran = true'
        document.head.append(s)
        return window.__ran === true
      })
      for (let n = 0; n < 20 && !said.some((t) => t.startsWith('refused by the page')); n++) await other.waitForTimeout(100)
      await other.close()
      if (ran || !said.some((t) => t.startsWith('refused by the page'))) throw new Error('an added script ran, or nobody noticed')
    },
    'another website reads and changes nothing': () => otherWebsite(),
    'the app answers under its own address only': async () => {
      const other = await browser.newPage()
      const answer = await other.goto(`http://ziying.example:${port}/`)
      await other.close()
      if (answer.status() !== 400) throw new Error(`the page under another name: ${answer.status()}`)
      const own = await fetch(`${url}/`)
      if (own.status !== 200) throw new Error(`the page under its own address: ${own.status}`)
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
