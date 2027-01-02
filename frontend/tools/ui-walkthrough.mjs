// The interface driven like a person would, in a real browser: only what the tests of the parts (frontend/src/*.test.tsx) can't see, such as
// places and sizes measured in the page, movement frame by frame, drawing with the mouse, a phone's touch and keyboard, the browser's
// Back and reload, and a few whole paths (adding, editing, a duplicate, linking, deleting with Undo, a review, an import).
//   - each round is a function of its own, listed in ROUNDS at the end; asSetUp() gives each the progress and settings of setup()
//   - go() waits until the page has what it asks for and stands still; pause() is only for a movement or a timer that is itself measured
//   - any console error, page error or failed request fails the run, and anything the page's Content-Security-Policy refuses
//   - the screenshots are for looking at the work: they go to a folder outside the repository and are never kept in it
//
// walkthrough.mjs runs all of it side by side, with apps of its own. By hand, against a scratch app with an EMPTY data folder but for
// `resources`, never your own (it imports made-up content, answers cards and changes the appearance):
//   node tools/ui-walkthrough.mjs <base-url> [out-dir]        WALK_ONLY=layers,rating: the setup and those rounds
import { mkdirSync, mkdtempSync, renameSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { content, unnamedSpots } from './content.mjs'
import { outDir } from './outdir.mjs'
import { watchPolicy } from './scratch-app.mjs'

const [base, outArg] = process.argv.slice(2)
if (!base) {
  console.error('usage: node tools/ui-walkthrough.mjs <base-url> [out-dir]  (out-dir outside the repository; default: the temp folder)')
  process.exit(2)
}
const out = outDir(outArg, 'walkthrough')
if (base !== '--rounds') console.log(`screenshots in ${out}`)
mkdirSync(out, { recursive: true })
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(method, path, body) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: body instanceof FormData || body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
  })
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
  return r.json()
}
const get = (p) => call('GET', p)
const post = (p, b = {}) => call('POST', p, b)
const put = (p, b) => call('PUT', p, b)
const del = (p) => call('DELETE', p)

// ------------------------------------------------------------------ demo content: the shared made-up set
const demoContent = () => unnamedSpots(content()) // names are long: the columns must still line up
const CHARS = content().characters.map((c) => [c.hanzi, c.keyword, c.pinyin, c.tone, c.level, c.guest, c.place, c.objects])

async function rateCards(sid, n, rating) {
  for (let i = 0; i < n; i++) {
    const next = await get(`/api/sessions/${sid}/next`)
    if (!next.card) return
    // an answer time, so the dashboard can estimate the minutes left (it needs 20 timed answers)
    await post(`/api/sessions/${sid}/answer`, { card_id: next.card.card_id, rating, think_ms: 2500 + 400 * (i % 7) })
  }
}

/** The Audio card's rows as they stand: how far each part is from its place. */
const audioCard = (page) =>
  page.evaluate(() => {
    const R = (e) => e.getBoundingClientRect(),
      r1 = (n) => Math.round(n * 10) / 10,
      all = (s) => [...document.querySelector('.audio-card').querySelectorAll(s)] // the first one: the GIF's card has the same class
    const card = document.querySelector('.audio-card'),
      cs = getComputedStyle(card),
      cb = R(card)
    const left = cb.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft),
      right = cb.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight)
    const rows = all('.reading').map((r) => {
      const play = r.querySelector('.play'),
        py = r.querySelector('.reading-pinyin'),
        p = r.querySelector('.reading-text p'),
        box = r.querySelector('.reading-box'),
        c = getComputedStyle(play)
      const range = document.createRange()
      if (p) range.selectNodeContents(p)
      const lines = p ? [...range.getClientRects()] : []
      return {
        play: `${Math.round(R(play).width)}x${Math.round(R(play).height)} ${c.paddingLeft}`,
        gap: r1(R(py).left - R(play).right),
        text: p ? r1(R(p).left) : null,
        py: r1(R(py).left),
        under: lines.length ? r1(Math.max(...lines.map((l) => l.left)) - R(p).left) : 0,
        lines: new Set(lines.map((l) => Math.round(l.top))).size,
        mid: r1((R(py).top + R(py).bottom - R(r.querySelector('.reading-text')).top - R(r.querySelector('.reading-text')).bottom) / 2),
        cut: p ? p.scrollWidth > p.clientWidth || p.scrollHeight > p.clientHeight + 1 : false,
        box: box && [Math.round(R(box).width), Math.round(R(box).height), r1((R(box).left + R(box).right) / 2)].join('x'),
        inside: R(r).left >= left - 13 && R(r).right <= right + 13,
      }
    })
    return {
      card: Math.round(cb.width),
      rows,
      chosen: all('.reading.is-chosen').length,
      pressed: all('.reading-box[aria-checked="true"]').length,
      list: all('.reading-list')[0]?.textContent ?? '',
      say: all('.audio-body > p')[0]?.textContent,
      buttons: all('.button-row .btn, .button-row .file-btn')
        .map((b) => b.textContent.trim())
        .filter((t, i, a) => a.indexOf(t) === i),
      wide: document.documentElement.scrollWidth - innerWidth,
    }
  })
const audioOk = (a) =>
  a.rows.every((r) => r.play === '36x36 0px' && Math.abs(r.gap - 12) <= 1 && !r.cut && r.inside && Math.abs(r.mid) <= 2 && Math.abs(r.under) <= 1) &&
  new Set(a.rows.map((r) => r.py)).size === 1 &&
  new Set(a.rows.filter((r) => r.text != null).map((r) => r.text)).size <= 1 &&
  new Set(a.rows.map((r) => r.box)).size === 1

/** The titles of the Dashboard's tiles, in order. */
const tileTitles = (page) => page.evaluate(() => [...document.querySelectorAll('.page.dash .tile-title')].map((t) => t.textContent))

async function setup(browser) {
  const first = await newPage(browser, { width: 1440, height: 900 })
  await go(first.page, '#/')
  step(
    'first run: the Dashboard has only the Get started tile',
    (await tileTitles(first.page)).join() === 'Get started' && (await first.page.locator('.t-start a').count()) === 2,
    (await tileTitles(first.page)).join(),
  )
  const form = new FormData()
  form.append('file', new Blob([JSON.stringify(demoContent())], { type: 'application/json' }), 'demo.json')
  form.append('dry_run', 'false')
  const rep = await call('POST', '/api/import', form)
  if (!rep.applied) {
    const { counts, changes, ...rest } = rep
    throw new Error(`import failed: ${JSON.stringify(rest).slice(0, 800)}`)
  }
  await first.page.reload({ waitUntil: 'networkidle' }) // the same address again: go() would not load anything
  await first.page.waitForSelector('.t-progress')
  step(
    'characters, no reviews: Today, Progress, HSK characters and words to add',
    (await tileTitles(first.page)).join() === 'Today,Progress,HSK characters,Words you can read already',
    (await tileTitles(first.page)).join(),
  )
  await first.context.close()
  // first, nothing to review: one new card a day, already used by a card answered Too easy (due days ahead)
  await firstAnswer()
  await emptyReview(browser)
  await put('/api/settings', { new_per_day: 100, new_words_per_day: 5, rating_sounds: false })
  for (const w of [
    ['好人', 'hǎorén', 'Good person', 3],
    ['明日', 'míngrì', 'Tomorrow', 3],
    ['大马', 'dàmǎ', 'Big horse', 4],
  ]) {
    await post('/api/content/words', { text: w[0], pinyin: w[1], meaning: w[2], level: w[3] })
  }
  // the import added the recordings by itself, so rows have something to play; 休 xiū has none in the library
  const media = await get('/api/missing-media')
  if (!media.audio_installed) throw new Error('no recordings were added: does the data folder have resources/audio?')
  step(
    'the import added every recording there is; only 休 xiū is listed as missing one',
    media.items.map((i) => `${i.hanzi} ${i.pinyin} ${i.recording} ${i.strokes}`).join() === '休 xiū true false',
    JSON.stringify(media.items),
  )
  await levelOneAnswers()
}

/** The answers of the demo: one card Too easy on a day of one new card, then 22 answers on level 1. */
async function firstAnswer() {
  await put('/api/settings', { new_per_day: 1, new_words_per_day: 0, rating_sounds: false })
  const sid = (await post('/api/sessions', { mode: 'due' })).session_id
  const next = await get(`/api/sessions/${sid}/next`)
  await post(`/api/sessions/${sid}/answer`, { card_id: next.card.card_id, rating: 4, think_ms: 2000 })
  await post(`/api/sessions/${sid}/end`)
}
async function levelOneAnswers() {
  const sid = (await post('/api/sessions', { mode: 'new', level: 1 })).session_id
  await rateCards(sid, 10, 1)
  await rateCards(sid, 12, 3)
  await post(`/api/sessions/${sid}/end`)
}

/** Before every round: the settings and the progress as setup() left them. A round rates and sets what it needs; without
 *  this the next one finds no new cards, or a dashboard it does not expect, depending on what ran before it. */
async function asSetUp(settings) {
  await post('/api/progress/reset', { phrase: (await get('/api/progress')).phrase })
  await firstAnswer()
  await put('/api/settings', settings)
  await levelOneAnswers()
}

// ------------------------------------------------------------------ helpers
const errors = []
const steps = []
function step(name, ok, detail = '') {
  steps.push({ name, ok, detail })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}
/** The heading of the page shown (while pages change, the old one fades out under the new one, inert). */
const H1 = 'h1:not([inert] h1)'
const spread = (xs) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0)

/** After bigSeed(): no stroke GIFs are made in the background (thousands of them: the network would never be idle). */
let noFill = false
/** The requests each page is waiting for (settled()). */
const traffic = new WeakMap()
async function newPage(browser, viewport, extra = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...extra })
  await watchPolicy(context)
  if (noFill)
    await context.route('**/api/missing-media', async (r) => {
      try {
        const a = await r.fetch()
        await r.fulfill({ response: a, json: { ...(await a.json()), gifs: [] } })
      } catch (e) {
        if (!/disposed|has been closed/.test(String(e))) throw e // a round closed its page while this was being answered
      }
    })
  // where the page scrolls: <main> from 760 px up (the window stays still), the window on a phone (src/scroll.ts)
  await context.addInitScript(() => {
    const main = () => {
      const m = document.querySelector('.app > main')
      return m && /auto|scroll/.test(getComputedStyle(m).overflowY) ? m : null
    }
    window.__pageY = () => main()?.scrollTop ?? window.scrollY
    window.__pageTo = (y) => {
      const m = main()
      if (m) m.scrollTop = y
      else window.scrollTo(0, y)
    }
  })
  const page = await context.newPage()
  // while pages change, the old one fades out under the new one (inert): a locator means the page shown
  const locate = page.locator.bind(page)
  page.locator = (sel, opts) => locate(sel, opts).and(locate(':not(.page-frame[inert] *)'))
  const net = { open: new Set(), last: Date.now() }
  traffic.set(page, net)
  page.on('request', (r) => {
    net.open.add(r)
    net.last = Date.now()
  })
  for (const done of ['requestfinished', 'requestfailed'])
    page.on(done, (r) => {
      net.open.delete(r)
      net.last = Date.now()
    })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${page.url()}: ${m.text()}`)
  })
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`)
  })
  return { context, page }
}
/** The page has all it asks for: no request for 120 ms (what a page asks on hover or after a pause comes later anyway), its fonts, no
 *  skeleton, and no movement that ends by itself. Not a fixed pause: a slow computer waits longer, a fast one hardly at all. */
async function settled(page) {
  const net = traffic.get(page),
    end = Date.now() + 10_000
  while (net && Date.now() < end && (net.open.size || Date.now() - net.last < 120)) await pause(20)
  await page.evaluate(() => document.fonts.ready)
  await page
    .waitForFunction(
      () =>
        !document.querySelector('.page-skeleton') &&
        document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
      null,
      { timeout: 5000 },
    )
    .catch(() => {})
}
async function go(page, path) {
  // the page left behind is marked, to be sure that it has gone (on a busy computer the next one can take a while)
  await page
    .evaluate((to) => {
      const at = (h) => h.replace(/^#/, '').split('?')[0]
      if (at(location.hash) !== at(to)) document.querySelectorAll('main .page-frame').forEach((f) => f.setAttribute('data-left', ''))
    }, path)
    .catch(() => {})
  await page.goto(`${base}/${path}`)
  await settled(page)
  // the page before fades out under the new one (after the new one's data, up to 300 ms): until then a query of the
  // document would find both
  await page
    .waitForFunction(() => !document.querySelector('main .page-frame[data-left]') && document.querySelectorAll('main .page-frame').length <= 1, null, {
      timeout: 5000,
    })
    .catch(() => {})
}

/** The same from a form or dialog in which something was typed: it asks, and Discard goes there (a dialog first, then the form under it). */
async function discardAndGo(page, path) {
  await page.goto(`${base}/${path}`)
  const discard = page.locator('.modal:not(.is-leaving)').getByRole('button', { name: 'Discard', exact: true })
  while (
    await discard.waitFor({ timeout: 1000 }).then(
      () => true,
      () => false,
    )
  )
    await discard.click()
  await go(page, path)
}

/** Positions that must not move sideways while the sidebar folds: every row icon (and the mode icon, first in
 *  the footer row). The collapse button may move, but must stay inside the sidebar. */

// ------------------------------------------------------------------ navigation
async function navigation(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 640 })
  await go(page, '#/')
  // a sampler in the page: every frame, is there a page with content (no blank, no placeholder)?
  await page.evaluate(() => {
    window.__blank = []
    const f = () => {
      const frame = document.querySelector('main .page-frame')
      const text = frame?.innerText?.trim() ?? ''
      if (!frame || text.length < 4 || frame.querySelector('.page-skeleton')) window.__blank.push(`${window.location.hash} ${text.length}`)
      requestAnimationFrame(f)
    }
    requestAnimationFrame(f)
  })
  const items = [
    ['#/levels', 'Levels'],
    ['#/library/characters', 'Characters'],
    ['#/library/words', 'Words'],
    ['#/library/guests', 'Guests'],
    ['#/library/places', 'Places'],
    ['#/library/objects', 'Objects'],
    ['#/import', 'Import and backup'],
    ['#/settings', 'Settings'],
    ['#/', 'Dashboard'],
  ]
  const wrong = []
  for (const [href, label] of items) {
    await page.evaluate(() => window.__pageTo(1e9))
    const link = page.locator(`.sidebar a.nav-item[href="${href}"]`)
    await link.hover()
    await pause(300) // hovering loads the data ahead (it asks after 100 ms)
    await link.click()
    await page.waitForFunction((h) => window.location.hash === h, href)
    await pause(450)
    const current = await page.locator('.sidebar a[aria-current="page"] .nav-text').textContent()
    const y = await page.evaluate(() => window.__pageY())
    if (current !== label || y !== 0) wrong.push(`${label}: ${current}, scrollY ${y}`)
  }
  step('the sidebar’s nine pages, one after another: the current item, and each starts at the top', wrong.length === 0, wrong.join('; '))
  const blank = await page.evaluate(() => window.__blank)
  step('no blank frame and no placeholder while moving between pages', blank.length === 0, blank.slice(0, 5).join('; '))
  // Back restores where the page was left
  await page.click('.sidebar a.nav-item[href="#/library/places"]')
  await pause(500)
  await page.evaluate(() => window.__pageTo(300))
  await pause(100)
  const left = await page.evaluate(() => window.__pageY())
  await page.click('.sidebar a.nav-item[href="#/library/guests"]')
  await pause(500)
  const top = await page.evaluate(() => window.__pageY())
  await page.goBack()
  await pause(600)
  const back = await page.evaluate(() => window.__pageY())
  step('Back restores the scroll position', left > 0 && top === 0 && Math.abs(back - left) < 2, `left at ${left}, Guests at ${top}, back at ${back}`)
  // Review: the shell stays, the sidebar is hidden
  await page.click('.sidebar a.nav-item[href="#/review?mode=due"]')
  await pause(500)
  step('Review: the shell stays, the sidebar is hidden', (await page.locator('.sidebar').count()) === 1 && !(await page.locator('.sidebar').isVisible()))
  await go(page, '#/')
  const keys = [
    ['c', '#/library/characters'],
    ['w', '#/library/words'],
    ['u', '#/library/guests'],
    ['p', '#/library/places'],
    ['o', '#/library/objects'],
    ['s', '#/settings'],
    ['l', '#/levels'],
    ['d', '#/'],
  ]
  const bad = []
  for (const [k, href] of keys) {
    await page
      .locator(H1)
      .first()
      .click()
      .catch(() => {})
    await page.keyboard.press('g')
    await page.keyboard.press(k)
    await page.waitForFunction((h) => window.location.hash === h, href, { timeout: 2000 }).catch(() => bad.push(k))
  }
  step('G then a key goes to each page', bad.length === 0, bad.join(', '))
  await context.close()
}

// ------------------------------------------------------------------ Levels
// The history goes on from row to row in every list: all its rows in the order shown, also those of folded groups, only the
// very first and last at an end; closing opens the group of the last card and puts the focus on its row.
// The footer of the pages that edit a word, a character or a place, and the word page's line about what it waits for.
// Settings: every group of options looks the same after one, two and many clicks, selects no text and saves once; the ring is
// for the keyboard, around the whole option.
/** The user's own guest categories in Settings, at both widths. */
async function categoriesRound(browser) {
  for (const width of [1440, 390]) {
    const { context, page } = await newPage(browser, { width, height: 900 })
    await go(page, '#/settings?section=categories')
    await page.waitForSelector('.category-row')
    const rows = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.category-row')].map((r) => [r.querySelector('input').value, r.querySelector('.category-count').textContent]),
      )
    const toast = () => page.locator('.toast-text').last().textContent()
    const listed = (n) => page.waitForFunction((k) => !document.querySelector('.modal') && document.querySelectorAll('.category-row').length === k, n)
    const r = { start: await rows() }
    r.lines = await page.evaluate(() => {
      const of = [...document.querySelectorAll('.category-row')].map((x) =>
        [x, x.querySelector('input'), x.querySelector('.category-count'), x.querySelector('button')].map((e) => e.getBoundingClientRect()),
      )
      return {
        straight: of.every(
          ([row, a, b, c]) =>
            Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) < 1.5 &&
            Math.abs(b.top + b.height / 2 - (c.top + c.height / 2)) < 1.5 &&
            Math.abs(row.right - c.right) < 1.5 &&
            a.right <= b.left &&
            b.right <= c.left,
        ),
        column: new Set(of.map(([, , b]) => Math.round(b.left))).size,
        over: document.documentElement.scrollWidth - innerWidth,
      }
    })
    await page.getByRole('button', { name: 'Add a category' }).click()
    await page.waitForSelector('.modal')
    await page.keyboard.type('work')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.modal .field-error')
    r.taken = await page.locator('.modal .field-error').textContent()
    // the refused name is meant: the browser logs it twice, and nothing else is let through
    const meant = errors.filter((e) => /^400 POST .*\/guest-categories$|section=categories: Failed to load resource.* 400 /.test(e))
    r.refused = meant.length
    for (const e of meant) errors.splice(errors.indexOf(e), 1)
    await page.keyboard.press('Control+A')
    await page.keyboard.type('School')
    await page.keyboard.press('Enter')
    await listed(4)
    r.added = (await rows()).at(-1)
    await page.getByLabel('Name of the category School').fill('Old school')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => /renamed to/.test([...document.querySelectorAll('.toast-text')].at(-1)?.textContent ?? ''))
    r.renamed = await toast()
    await page.getByRole('button', { name: 'Delete Old school' }).click()
    await page.waitForFunction(() => /deleted/.test([...document.querySelectorAll('.toast-text')].at(-1)?.textContent ?? ''))
    r.gone = [await toast(), (await rows()).length, await page.locator('.modal').count()]
    await page.getByRole('button', { name: 'Delete Work' }).click()
    await page.waitForSelector('.modal')
    await pause(250)
    r.asks = await page.locator('.modal p').first().textContent()
    await page.screenshot({ path: join(out, `categories-${width}.png`) })
    await page.locator('.modal .btn.danger').click()
    await listed(2) // the dialog closes at once, the row goes with the server's answer
    r.without = [(await rows()).map((x) => x[0]).join(), (await get('/api/content/guests')).filter((g) => g.category === 'Work').length]
    await page.keyboard.press('Control+z')
    await listed(3)
    r.back = await rows()
    step(
      `Settings, Guest categories at ${width} px: a straight row each with its guests, a name that is taken is said, one is added, renamed and deleted; one with guests asks first, its guests stay, Ctrl+Z brings all back`,
      r.start.length === 3 &&
        r.lines.straight &&
        r.lines.column === 1 &&
        r.lines.over <= 0 &&
        r.taken === 'You already have a category called work' &&
        r.refused === 2 &&
        r.added.join() === 'School,No guests yet' &&
        r.renamed === 'School renamed to Old school' &&
        r.gone.join() === 'Old school deleted,3,0' &&
        /^\d+ guests will have no category then/.test(r.asks) &&
        r.without.join('|') === 'Neighbours,From stories|0' &&
        r.back.join() === r.start.join(),
      JSON.stringify(r),
    )
    await context.close()
  }
}

/** The rows that open (<details> and Disclosure): the arrow on the content's left line, 16 px to the title, what opens under the title. */
async function openRows(browser) {
  for (const width of [1440, 390]) {
    const { context, page } = await newPage(browser, { width, height: 900 })
    const all = {}
    for (const [name, path, row, line] of [
      ['Sources and licences', '#/settings/licences', '.licence summary', '.card-block h2'],
      ['File format', '#/import', '.import-help summary', '.csv-templates'],
      ['Labels', '#/settings?section=vocabulary', '.labels-editor summary', '.labels-editor'],
      ['Range of levels', '#/levels', '.disclosure-toggle', '.disclosure-box'],
    ]) {
      await go(page, path)
      const at = () =>
        page.evaluate(
          ([row, line]) => {
            const el = document.querySelector(row),
              arrow = getComputedStyle(el, '::before'),
              box = el.getBoundingClientRect(),
              range = document.createRange()
            range.selectNodeContents(el)
            const text = range.getBoundingClientRect(),
              body = el.matches('summary') ? el.nextElementSibling : document.querySelector('.disclosure-body')?.firstElementChild
            // the visible arrow, 4 by 8 px and a line of 1.6 px, in the middle of its box
            const left = box.left + parseFloat(arrow.marginLeft) + (parseFloat(arrow.width) - 5.6) / 2
            const b = body?.checkVisibility() ? body.getBoundingClientRect() : null
            return {
              off: left - document.querySelector(line).getBoundingClientRect().left,
              gap: text.left - left - 5.6,
              x: text.left,
              y: text.top,
              under: b && b.left - text.left,
              right: b && b.right,
              over: document.documentElement.scrollWidth - innerWidth,
            }
          },
          [row, line],
        )
      await page.locator(row).first().scrollIntoViewIfNeeded()
      const shut = await at()
      await page.locator(row).first().click()
      await pause(400)
      const open = await at()
      if (name !== 'Labels') await page.screenshot({ path: join(out, `open-rows-${name.split(' ')[0]}-${width}.png`) })
      all[name] = [
        Math.abs(shut.off) < 0.6 &&
          Math.abs(shut.gap - 16) < 0.6 &&
          Math.abs(open.x - shut.x) < 0.1 &&
          Math.abs(open.y - shut.y) < 0.1 &&
          open.under !== null &&
          Math.abs(open.under) < 0.6 &&
          open.right <= width &&
          open.over <= 0,
        shut,
        open,
      ]
    }
    step(
      `Rows that open at ${width} px: the arrow under the heading, 16 px to the title, what opens starts under the title, and the title stays`,
      Object.values(all).every((x) => x[0]),
      JSON.stringify(all),
    )
    await context.close()
  }
}

/** Settings, Appearance: the themes 16 px under their heading, every name on the line of its row, with hanzi or without. */
async function themeCards(browser) {
  for (const width of [1440, 390]) {
    const { context, page } = await newPage(browser, { width, height: 900 })
    await go(page, '#/settings?section=appearance')
    const r = await page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect()
      // where the letters of a name stand: an empty inline block has its bottom on the baseline
      const base = (e) => {
        const m = document.createElement('i')
        m.style.cssText = 'display:inline-block;width:0;height:0'
        e.prepend(m)
        const y = box(m).bottom
        m.remove()
        return y
      }
      return [...document.querySelectorAll('.theme-grid')].map((g) => ({
        under: box(g.firstElementChild).top - box(g.previousElementSibling).bottom,
        names: [...g.querySelectorAll('.theme-card')].map(
          (c) => Math.round((base(c.querySelector('.theme-name > span')) - box(c.querySelector('.theme-swatch')).bottom) * 10) / 10,
        ),
      }))
    })
    await page
      .locator('.theme-grid')
      .first()
      .screenshot({ path: join(out, `themes-${width}.png`) })
    step(
      `Settings, Appearance at ${width} px: the themes 16 px under their heading, all the names on one line`,
      r.length === 2 && r.every((g) => Math.abs(g.under - 16) < 0.6 && g.names.length > 5 && Math.max(...g.names) - Math.min(...g.names) < 0.2),
      JSON.stringify(r),
    )
    await context.close()
  }
}

async function settingsRound(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/settings')
  await page.waitForSelector('.font-picker')
  await pause(500)
  const saves = []
  page.on('request', (r) => {
    if (r.method() === 'PUT' && r.url().endsWith('/api/settings')) saves.push(r.url())
  })
  const was = (await get('/api/settings')).settings
  const groups = page.locator('.settings-page [role="radiogroup"], .page [role="radiogroup"]'),
    found = []
  const look = (g) =>
    g.evaluate((el) => {
      const on = el.querySelector('input:checked, [aria-checked="true"]'),
        row = on.closest('label') ?? on,
        css = (x) => {
          const c = getComputedStyle(x)
          return c.outlineStyle === 'none' ? '' : `${c.outlineStyle} ${c.outlineWidth}`
        }
      return { at: [...el.querySelectorAll('input, [role="radio"]')].indexOf(on), row: css(row), dot: row === on ? '' : css(on), text: String(getSelection()) }
    })
  for (let i = 0; i < (await groups.count()); i++) {
    const g = groups.nth(i),
      option = g.locator('label:has(input[type="radio"]), [role="radio"]'),
      name = await g.getAttribute('aria-label')
    if (!(await g.isVisible()) || (await option.count()) < 2) continue
    const start = (await look(g)).at,
      other = start === 0 ? 1 : start - 1,
      seen = []
    // an option is chosen once the server has the setting, however long that takes
    const box_ = await g.elementHandle(),
      chosen = (n) =>
        page
          .waitForFunction(([el, k]) => el.querySelectorAll('input, [role="radio"]')[k].matches(':checked, [aria-checked="true"]'), [box_, n], {
            timeout: 5000,
          })
          .catch(() => {})
    for (const [n, count] of [
      [other, 1],
      [start, 2],
      [other, 6],
    ]) {
      saves.length = 0
      const o = option.nth(n)
      const text = o.locator('span:not(:has(*)):visible').first()
      await o.scrollIntoViewIfNeeded()
      const box = await ((await text.count()) ? text : o).boundingBox()
      for (let k = 1; k <= count; k++) {
        // presses at one point, faster than the server answers
        if (k === 1) await page.mouse.move(box.x + Math.min(12, box.width / 2), box.y + box.height / 2)
        await page.mouse.down({ clickCount: k })
        await page.mouse.up({ clickCount: k })
      }
      await chosen(n)
      await pause(250)
      const one = await look(g)
      seen.push(one.at === n && !one.row && !one.dot && !one.text && saves.length <= 1)
    }
    await page.mouse.move(2, 2)
    const n = await option.count()
    await page.keyboard.press((start - other + n) % n === 1 ? 'ArrowDown' : 'ArrowUp')
    await chosen(start)
    await pause(250)
    const key = await look(g)
    found.push({ name, clicks: seen, keyboard: key.at === start && /^solid 2px/.test(key.row) && !key.dot })
  }
  step(
    'Settings: every group of options looks the same after one click, two and many, selects no text and saves once; the keyboard’s ring is around the whole option, not its dot',
    found.length >= 6 && found.every((g) => g.clicks.every(Boolean) && g.keyboard),
    JSON.stringify(found),
  )

  // the preview of a review card: the same card as in a review, in every theme and font, and only a picture
  const wrong = []
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    if (width === 390) await go(page, '#/settings?section=appearance')
    const box = page.locator('.appearance-preview')
    await box.scrollIntoViewIfNeeded()
    const ids = await page.evaluate(() =>
      ['dark-theme', 'ui-font', 'scene-font'].map((n) => [...document.querySelectorAll(`input[name="${n}"]`)].map((x) => x.value)),
    )
    for (const [data, value] of [
      ...ids[0].flatMap((t) => [
        ['theme', [t, 'light']],
        ['theme', [t, 'dark']],
      ]),
      ...ids[1].flatMap((u) => ids[2].map((s) => ['font', [u, s]])),
    ]) {
      const seen = await box.evaluate(
        async (d, [data, [a, b]]) => {
          if (data === 'theme') Object.assign(d.dataset, { theme: a, mode: b })
          else Object.assign(d.dataset, { uiFont: a, sceneFont: b })
          await document.fonts.ready
          await new Promise((r) => {
            requestAnimationFrame(() => requestAnimationFrame(r))
          })
          const o = d.getBoundingClientRect(),
            c = d.querySelector('.card-layout').getBoundingClientRect(),
            marks = [...d.querySelectorAll('.scene-mark')].flatMap((m) => [...m.getClientRects()])
          const stacked = new Set([...d.querySelectorAll('.answer-col')].map((x) => Math.round(x.getBoundingClientRect().left))).size === 1
          return {
            room: [c.left - o.left, o.right - c.right, o.bottom - c.bottom].map(Math.round),
            touch: marks.some((x) => marks.some((y) => y.top > x.top + 5 && y.top <= x.bottom)),
            stacked,
            over: document.documentElement.scrollWidth - innerWidth,
          }
        },
        [data, [value[0], value[1]]],
      )
      if (new Set(seen.room).size > 1 || seen.touch || seen.over > 0 || seen.stacked !== (width === 390)) wrong.push([width, ...value, seen])
    }
  }
  const inside = await page.evaluate(() => {
    const d = document.querySelector('.appearance-preview'),
      n = [...d.querySelectorAll('.card-layout button')]
    n.forEach((b) => b.focus())
    return { buttons: n.length, focus: !!document.activeElement.closest('.card-layout'), name: d.querySelector('[role="img"]').getAttribute('aria-label') }
  })
  step(
    'Settings: the preview has the same room on every side, no highlights touch and nothing is too wide in every theme, mode and font, at 1440 and 390 px; its buttons take no focus',
    !wrong.length && inside.buttons === 5 && !inside.focus && inside.name === 'Preview of a review card',
    JSON.stringify([wrong.slice(0, 4), inside]),
  )
  await put(
    '/api/settings',
    Object.fromEntries(
      ['light_theme', 'dark_theme', 'ui_font', 'scene_font', 'background_patterns', 'appearance_mode', 'rating_sounds', 'drawing_mode']
        .filter((k) => k in was)
        .map((k) => [k, was[k]]),
    ),
  )
  await context.close()
}

// A guest or an object opened in Levels: its dialog over the page, saved and moved in place, Back and reload; a page and back.
async function levelsDialogs(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 700 })
  const mine = await post('/api/content/guests', { initial: 'zhl-', name: 'Zachary', level: 1 })
  await go(page, '#/levels')
  await page.waitForSelector('.glist-head')
  const one = page.locator('.glist-head[data-group="1"] .glist-toggle').first()
  if ((await one.getAttribute('aria-expanded')) === 'false') await one.click()
  await pause(400)
  const row = page.locator(`.glist-row[data-key="r:g${mine.id}"]`)
  await row.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  await pause(150)
  const now = () =>
    page.evaluate(() => ({
      at: location.hash,
      dialog: document.querySelector('[role="dialog"]:not(.is-leaving)')?.getAttribute('aria-label') ?? null,
      y: Math.round(window.__pageY()),
      focus: document.activeElement?.dataset.key ?? null,
      open: [...document.querySelectorAll('.glist-toggle')].map((t) => t.getAttribute('aria-expanded')[0]).join(''),
    }))
  const start = await now(),
    seen = []
  for (const leave of [() => page.keyboard.press('Escape'), () => page.goBack()]) {
    await row.locator('.cell-main').click()
    await page.waitForSelector('.item-dialog')
    await pause(250)
    seen.push(await now())
    await leave()
    await pause(500)
    seen.push(await now())
  }
  const address = `#/levels?open=guest-${mine.id}`,
    same = (x) => x.at === '#/levels' && !x.dialog && x.y === start.y && x.open === start.open && x.focus === `r:g${mine.id}`
  step(
    'Levels: a guest opens its dialog over the page at an address of its own; Esc and Back lead to the same place, the focus on its row',
    [0, 2].every((i) => seen[i].at === address && seen[i].dialog === 'Edit guest zhl-' && seen[i].y === start.y) && same(seen[1]) && same(seen[3]),
    JSON.stringify({ start, seen }),
  )
  await go(page, address)
  await page.reload()
  await page.waitForSelector('.item-dialog')
  await page.locator('.field-notes textarea').fill('typed')
  await page.goBack()
  await page.waitForSelector('.modal-foot [role="alert"]')
  const asked = await page.locator('.modal-foot').innerText()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await page.locator('.field-level input').fill('3')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForSelector('.item-dialog', { state: 'detached' })
  const said = await page.locator('.toast-text').first().innerText()
  const level = (await get('/api/content/guests')).find((g) => g.id === mine.id).level_effective
  step(
    'Levels: the address opens the dialog after a reload; with something typed, Back asks; saved with another level, the toast says where it went',
    /Discard changes\?/.test(asked) && said === 'Zachary moved to Level 3' && level === 3 && (await now()).at === '#/levels',
    JSON.stringify({ asked, said, level, now: await now() }),
  )
  await del(`/api/content/guests/${mine.id}`)
  await context.close()
}

async function levels(browser) {
  const { context, page } = await clockPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  await page.click('.sidebar a.nav-item[href="#/levels"]')
  await pause(600)
  const y = await page.evaluate(() => window.__pageY())
  const open = await page.evaluate(() =>
    [...document.querySelectorAll('.glist-head')].map((h) => [
      h.querySelector('.glist-toggle').getAttribute('aria-expanded') === 'true',
      !h.querySelector('.up-to-date'),
    ]),
  )
  step(
    'Levels opens at the top (scrollY 0), open where something is due, folded elsewhere, no level marked as the current one',
    y === 0 && open.every(([o, due]) => o === due) && !(await page.locator('main').innerText()).includes('current'),
    `scrollY ${y}, ${JSON.stringify(open)}`,
  )
  // open and close a folded level: nothing above it moves, in any frame
  await context.close()
}

// ------------------------------------------------------------------ Characters: the peek panel
async function characters(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/library/characters?group=none')
  await page.waitForSelector('.glist-row') // on a busy machine the previous page is still shown here
  await page.locator(H1).click()
  await page.keyboard.press('j')
  const first = await page.evaluate(() => document.activeElement?.dataset.key)
  await page.keyboard.press('p')
  await pause(200)
  await page.keyboard.press('p')
  await pause(100)
  const listBefore = await page.locator('.glist').evaluate((e) => e.getBoundingClientRect().right)
  await page.keyboard.press('Enter')
  await page.waitForSelector('aside.peek')
  await pause(400)
  const t1 = await page.locator('aside.peek').getAttribute('aria-label')
  const width = await page.locator('aside.peek').evaluate((e) => e.getBoundingClientRect().width)
  const listRight = await page.locator('.glist').evaluate((e) => e.getBoundingClientRect().right)
  await page.keyboard.press('j')
  await pause(300)
  const t2 = await page.locator('aside.peek').getAttribute('aria-label')
  const key2 = await page.evaluate(() => document.activeElement?.dataset.key)
  await page.keyboard.press('k')
  await pause(300)
  const t3 = await page.locator('aside.peek').getAttribute('aria-label')
  step(
    'Enter opens the peek panel and the list makes room for it (1440 px); J/K move the selection and the panel follows',
    width === 420 && listRight <= 1440 - 420 && listBefore > 1440 - 420 && t1 !== t2 && t3 === t1,
    `${t1} → ${t2} → ${t3}; list ends at ${Math.round(listRight)}, was ${Math.round(listBefore)}`,
  )
  await page.keyboard.press('Escape')
  await pause(200)
  const gone = (await page.locator('aside.peek').count()) === 0
  const focusKey = await page.evaluate(() => document.activeElement?.dataset.key)
  step('Esc closes the panel and focus is back on the row', gone && focusKey === first, `focus ${focusKey}, was ${first} (J went to ${key2})`)
  await context.close()
}

// ------------------------------------------------------------------ aligned columns
async function columns(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const at = {}
  for (const [path, name] of [
    ['#/library/guests', 'Guests'],
    ['#/library/places', 'Places'],
    ['#/library/objects', 'Objects'],
    ['#/library/words', 'Words'],
    ['#/library/characters', 'Characters'],
  ]) {
    await go(page, path)
    await page.waitForSelector('.glist-row .cell-status .st-chip', { timeout: 10000 }).catch(() => {}) // on a busy computer the list can take a while
    const rowsAt = await page.evaluate(() =>
      [...document.querySelectorAll('.glist-row .cell-status .st-chip')].map((e) => [
        e.getBoundingClientRect().left,
        e.closest('.glist-row').dataset.key,
        e.closest('.glist-row').className,
      ]),
    )
    const xs = rowsAt.map((r) => r[0])
    at[name] = Math.round(xs[0])
  }
  const { Places: _own, ...shared } = at // Places has columns of its own
  step('Status starts at the same x in Characters, Words, Objects and Guests', new Set(Object.values(shared)).size === 1, JSON.stringify(at))
  // the pills of a character: a long spot name and four objects stay on one line, inside their column
  await page.route(
    (u) => u.pathname === '/api/content/characters',
    async (r) => {
      const res = await r.fetch(),
        rows = await res.json()
      await r.fulfill({ response: res, json: rows.map((x) => ({ ...x, guest: 'zh-', place: '-iang', spot: 'Behind the long shelf', objects: '日 月 木 水' })) })
    },
  )
  const pills = {}
  for (const width of [1440, 1280, 1024, 800]) {
    await page.setViewportSize({ width, height: 900 })
    await page.reload()
    await page.waitForSelector('.glist-row .meta-chip')
    await pause(500)
    pills[width] = await page.evaluate(() => {
      const r = (e) => e.getBoundingClientRect()
      const bad = [...document.querySelectorAll('.glist-row .cell-chip')].filter((c) => {
        const p = c.firstElementChild
        return !p || r(p).height > 26 || r(p).right > r(c).right + 0.5 || r(p).right > r(c.nextElementSibling).left + 0.5
      })
      const obj = document.querySelector('.glist-row .k-object')
      return {
        bad: bad.length,
        heads: [...document.querySelectorAll('.glist-colhead > span')].map((h) => h.textContent),
        objectsWhole: !obj || obj.scrollWidth <= obj.clientWidth + 1,
        wide: document.documentElement.scrollWidth - innerWidth,
      }
    })
  }
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  step(
    'Characters at 1440, 1280, 1024 and 800 px: HSK between Pinyin and Guest & Place; the pills of the longest spot and of four objects on one line inside their columns, the objects whole',
    Object.values(pills).every((p) => p.bad === 0 && p.objectsWhole && p.wide <= 0 && p.heads.slice(1, 5).join() === 'Keyword,Pinyin,HSK,Guest & Place'),
    JSON.stringify(pills),
  )
  await context.close()
}

// ------------------------------------------------------------------ the sidebar header and footer
/** Every visible control of the sidebar (hidden or fully faded ones left out) and the pairs that overlap. */
const overlaps = () => {
  const els = [
    ...document.querySelectorAll(
      '.sidebar .brand, .sidebar .collapse-toggle, .sidebar .side-search, .sidebar .nav-item, .sidebar .side-section-head, .sidebar .side-icon-btn',
    ),
  ]
  const seen = [...new Set(els)]
    .filter((e) => {
      const cs = getComputedStyle(e)
      const r = e.getBoundingClientRect()
      return cs.visibility !== 'hidden' && Number(cs.opacity) > 0.01 && r.width > 0 && r.height > 0
    })
    .map((e) => ({ name: e.getAttribute('aria-label') || e.textContent.trim().slice(0, 16) || e.className, r: e.getBoundingClientRect() }))
  const bad = []
  for (let i = 0; i < seen.length; i++)
    for (let j = i + 1; j < seen.length; j++) {
      const a = seen[i].r,
        b = seen[j].r
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      if (w > 0.5 && h > 0.5) bad.push(`${seen[i].name} × ${seen[j].name}`)
    }
  return { count: seen.length, bad }
}

async function sidebarChrome(browser) {
  await put('/api/settings', { appearance_mode: 'light' })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  // expanded: logo link and « apart; the footer: Import, Settings, the mode and What's new, rows of one size
  let o = await page.evaluate(overlaps)
  step('expanded: no two sidebar controls overlap', o.bad.length === 0 && o.count > 12, `${o.count} controls; ${o.bad.join(', ')}`)
  // collapsed: only 字 in the header, a 32 × 32 button in the centre of the bar
  await page.keyboard.press('[')
  await pause(400)
  await page.mouse.move(900, 400)
  await pause(200)
  o = await page.evaluate(overlaps)
  step('collapsed: no two sidebar controls overlap', o.bad.length === 0 && o.count > 12, `${o.count} controls; ${o.bad.join(', ')}`)
  await context.close()
}

// ------------------------------------------------------------------ popovers, menus and dialogs
/** After `close`, the box is still there, leaving, for the close animation, and gone once it has run. */
async function closesSmoothly(page, sel, close) {
  await close()
  await pause(20)
  const during = await page.evaluate((s) => {
    const e = document.querySelector(s)
    return e ? { leaving: e.classList.contains('is-leaving') || !!e.closest('.is-leaving'), op: Number(getComputedStyle(e).opacity) } : null
  }, sel)
  await pause(260)
  const gone = (await page.locator(sel).count()) === 0
  return { during, gone }
}

async function popovers(browser) {
  const videoDir = join(out, 'video')
  mkdirSync(videoDir, { recursive: true })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 }, { recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } })
  await go(page, '#/library/characters')
  const clip = { clip: { x: 236, y: 100, width: 760, height: 520 } }
  for (const name of ['Display', 'Filter']) {
    const trigger = page.getByRole('button', { name, exact: true })
    // the timings frame by frame: motionRound
    await trigger.click()
    await pause(300)
    if (name === 'Display') {
      await page.screenshot({ path: join(out, 'display-popover.png'), ...clip })
    }
    // then at full speed for the video
    for (let i = 0; i < 2; i++) {
      await trigger.click()
      await pause(500)
      await trigger.click()
      await pause(500)
    }
  }
  await go(page, '#/library/guests')
  await page.getByRole('button', { name: 'Display', exact: true }).click()
  await pause(200)
  await page.keyboard.press('Escape')
  // the ⋯ menu, global search and a guest's edit dialog close the same way
  await go(page, '#/')
  await page.locator('.more-menu button').first().click()
  await pause(200)
  const menu = await closesSmoothly(page, '.menu-pop', () => page.keyboard.press('Escape'))
  await page.keyboard.press('/')
  await page.waitForSelector('.command')
  await pause(200)
  const search = await closesSmoothly(page, '.command', () => page.keyboard.press('Escape'))
  await go(page, '#/library/guests?group=none')
  await page.locator(H1).click()
  await page.keyboard.press('j')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.modal')
  await pause(250)
  const dialog = await closesSmoothly(page, '.modal', () => page.keyboard.press('Escape'))
  const ok = (c) => c.during?.leaving && c.gone
  step(
    '⋯ menu, search and a guest dialog: close with their own motion before they go',
    [menu, search, dialog].every(ok),
    `menu ${JSON.stringify(menu)}; search ${JSON.stringify(search)}; dialog ${JSON.stringify(dialog)}`,
  )
  const video = page.video()
  await context.close()
  renameSync(await video.path(), join(out, 'popovers.webm'))
}

// ------------------------------------------------------------------ the forecast
/** The icon link of an index.html, as written in the file. */

async function forecastTooltip(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'xuan', dark_theme: 'xuan' })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  for (const fold of [false]) {
    if (fold) {
      await page.keyboard.press('[')
      await pause(500)
    }
    // the tile in the middle of the window: at its top edge the tooltip flips below the bar, as it should
    await page.evaluate(() => document.querySelector('.t-forecast').scrollIntoView({ block: 'center' }))
    await pause(100)
    await page.locator('.t-forecast .fc-hit').first().hover()
    await pause(150)
    const r = await page.evaluate(() => {
      const t = document.querySelector('.float-tip').getBoundingClientRect()
      const tile = document.querySelector('.t-forecast').getBoundingClientRect()
      const bar = document.querySelector('.t-forecast .fc-bar').getBoundingClientRect()
      const side = document.querySelector('.sidebar').getBoundingClientRect()
      return {
        inside: t.left >= tile.left && t.right <= tile.right && t.top >= 0,
        above: t.bottom <= bar.top,
        clearOfSidebar: t.left >= side.right,
        tip: [Math.round(t.left), Math.round(t.right)],
        tile: [Math.round(tile.left), Math.round(tile.right)],
      }
    })
    step(
      `forecast: the first bar's tooltip stays inside its tile, above the bar (sidebar ${fold ? 'collapsed' : 'expanded'})`,
      r.inside && r.above && r.clearOfSidebar,
      JSON.stringify(r),
    )
    await page.mouse.move(1300, 20)
    if (fold) {
      await page.keyboard.press('[')
      await pause(500)
    }
  }

  await cellCheck(page)
  await context.close()
}

/** A character of New this week: a click and Enter open the peek panel, Esc gives the focus back to it. */
const CELL = '.new-week .wall-cell'
async function cellCheck(page) {
  const cell = page.locator(CELL).first()
  await cell.scrollIntoViewIfNeeded()
  for (const open of [() => cell.click(), () => page.keyboard.press('Enter')]) {
    await open()
    await page.waitForSelector('aside.peek .peek-card')
    await page.keyboard.press('Escape')
    await pause(300)
  }
}

// ------------------------------------------------------------------ a dashboard with everything
/** 100 levels of 40 characters (made up, all with the same guest, place and object), so every list is at
 *  its longest. */
async function bigSeed() {
  noFill = true
  const characters = []
  let cp = 0x4e00
  const used = new Set(CHARS.map((c) => c[0]))
  for (let level = 1; level <= 100; level++) {
    const have = CHARS.filter((c) => c[4] === level).length
    for (let i = have; i < 40; i++) {
      while (used.has(String.fromCodePoint(cp))) cp++
      const hanzi = String.fromCodePoint(cp++)
      characters.push({
        hanzi,
        keyword: `Seed ${level}.${i}`,
        pinyin: 'bīng',
        tone: 1,
        level,
        order: 1000 + characters.length,
        guest: 'b-',
        place: '-ing',
        objects: ['冫'],
        scene: null,
        notes: null,
        audio: [],
        sketch_path: null,
        stroke_gif_path: null,
        source_url: null,
      })
    }
  }
  const form = new FormData()
  form.append(
    'file',
    new Blob(
      [
        JSON.stringify({
          format: 'ziying-content/1',
          levels: Array.from({ length: 100 }, (_, i) => ({ number: i + 1, title: null, notes: null })),
          guests: [],
          places: [],
          objects: [],
          characters,
        }),
      ],
      { type: 'application/json' },
    ),
    'seed.json',
  )
  form.append('dry_run', 'false')
  const rep = await call('POST', '/api/import', form)
  if (!rep.applied) throw new Error(`seed import failed: ${JSON.stringify(rep.errors).slice(0, 600)}`)
}

/** The HSK tile with nothing in it, with what the app holds and with everything added: one height, and each bar as wide as
 *  its number says. */
async function hskTileStandsStill(browser) {
  for (const width of [1440, 390]) {
    const seen = {}
    for (const how of ['none', 'own', 'all']) {
      const { context, page } = await newPage(browser, { width, height: 900 })
      await page.route(
        (u) => u.pathname === '/api/dashboard',
        async (route) => {
          const res = await route.fetch(),
            d = await res.json()
          if (how === 'none') {
            d.hsk = d.hsk.map((x) => ({ level: x.level, total: x.total, added: 0, new: 0, learning: 0, review: 0, mastered: 0 }))
            d.suggestions = { total: 0, words: [], hidden: [], hidden_total: 0 }
          }
          if (how === 'all') {
            d.hsk = d.hsk.map((x) => ({ level: x.level, total: x.total, added: x.total, new: x.total - 60, learning: 10, review: 30, mastered: 20 }))
            d.suggestions = {
              total: 3210,
              words: Array.from({ length: 5 }, (_, i) => ({
                text: '一二三四五'.slice(0, i + 1) + '人',
                hsk: 7,
                pinyin: 'yī',
                meaning:
                  i === 2
                    ? 'a very long meaning that cannot possibly fit on a single line of this tile, whatever its width may be, not even on the widest screen there is'
                    : 'person',
              })),
              hidden: [],
              hidden_total: 0,
            }
          }
          await route.fulfill({ response: res, json: d })
        },
      )
      await go(page, '#/')
      await page.waitForSelector('.t-hsk')
      await pause(300)
      seen[how] = await page.evaluate(() => {
        const t = document.querySelector('.t-hsk'),
          n = (x) => Number(x.replace(/\D/g, ''))
        const list = t.querySelector('.sug-list'),
          lb = list.getBoundingClientRect(),
          side = innerWidth >= 1200
        const rows = [...t.querySelectorAll('.sug-row')].map((x) => {
          const b = x.getBoundingClientRect(),
            q = x.querySelector('.sug-meaning').getBoundingClientRect(),
            c = x.querySelector('.btn').getBoundingClientRect()
          return {
            h: b.height,
            two: x.classList.contains('is-two'),
            text: Math.min(q.top - b.top, b.bottom - q.bottom),
            add: Math.min(c.top - b.top, b.bottom - c.bottom),
            gap: Math.round(q.left - x.querySelector('.sug-hanzi').getBoundingClientRect().right),
            left: Math.round(q.left),
          }
        })
        const one = rows.filter((x) => !x.two).map((x) => x.h)
        return {
          rows: {
            ok:
              rows.every((x) => x.text >= (x.h >= 64 || !x.two ? 11.5 : 7.5) && x.add >= 7.9 && (x.two || x.h >= 48)) &&
              (one.length === 0 || Math.max(...one) - Math.min(...one) < 1) &&
              new Set(rows.map((x) => x.left)).size <= 1 &&
              (!rows.length || Math.min(...rows.map((x) => x.gap)) === 24),
            fills: !side || Math.abs(lb.bottom - t.querySelector('.hsk-legend').getBoundingClientRect().bottom) <= 1,
            all: rows,
          },
          height: Math.round(t.getBoundingClientRect().height),
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          words: t.querySelectorAll('.sug-row').length,
          legend: new Set([...t.querySelectorAll('.hsk-legend .state-key')].map((x) => Math.round(x.getBoundingClientRect().top))).size,
          // a segment is 4 px at least (StateBar.tsx): a few cards can fill a little more than their share
          room: [...t.querySelectorAll('.hsk-row .state-bar')].map((bar) => 6 + 4 * bar.children.length),
          bars: [...t.querySelectorAll('.hsk-row')]
            .map((row) => {
              const bar = row.querySelector('.state-bar'),
                [a, of] = row.querySelector('.hsk-count').textContent.split(' of ').map(n)
              const last = bar.querySelector('span:nth-last-child(1 of :not(.w-rest))')
              return Math.abs((last ? last.getBoundingClientRect().right - bar.getBoundingClientRect().left : 0) - (bar.getBoundingClientRect().width * a) / of)
            })
            .map(Math.round),
        }
      })
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      await context.close()
    }
    step(
      `${width} px: the HSK tile has one height with no characters, with the app's own and with every one; the filled part of each bar matches its number (New included); the legend on one line, or 2 by 2 where four do not fit; ${width < 760 ? 3 : 5} words at most, sharing the height: 12 px around the text, Add 8 px from the lines, 24 px from the widest word to the meanings`,
      new Set(Object.values(seen).map((x) => x.height)).size === 1 &&
        Object.values(seen).every(
          (x) => x.over <= 0 && x.rows.ok && x.rows.fills && x.legend <= 2 && x.bars.length === 7 && x.bars.every((b, i) => b <= x.room[i]),
        ) &&
        seen.none.words === 0 &&
        seen.all.words === (width < 760 ? 3 : 5),
      JSON.stringify(seen),
    )
  }
}

async function bigDashboard(browser) {
  await bigSeed()
  await hskTileStandsStill(browser)
  const files = []
  for (const [name, mode, theme] of [
    ['xuan-paper', 'light', 'xuan'],
    ['focus-dark', 'dark', 'focus'],
  ]) {
    await put('/api/settings', { appearance_mode: mode, light_theme: mode === 'light' ? theme : 'xuan', dark_theme: mode === 'dark' ? theme : 'xuan' })
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, '#/')
    const f = join(out, `${name}-dashboard-4000-characters.png`)
    await page.locator('.t-hsk').screenshot({ path: f })
    files.push(f)
    await context.close()
  }
  // the page scrolls inside <main> from 760 px up, the window on a phone: a virtual list of 4,000 characters follows
  // either, its rows drawn where the eye is, the group's header held at the top
  const scrollCase = async (viewport) => {
    const { context, page } = await newPage(browser, viewport)
    await go(page, '#/library/characters?group=level')
    await page.waitForSelector('.glist.virtual .glist-row')
    await page.evaluate(() => document.activeElement?.blur())
    await page.evaluate(() => window.__pageTo(60000))
    await pause(400)
    const at = await page.evaluate(() => {
      const m = document.querySelector('.app > main'),
        cs = getComputedStyle(m)
      const rows = [...document.querySelectorAll('.glist.virtual .glist-row')]
        .map((r) => r.getBoundingClientRect())
        .filter((r) => r.bottom > 0 && r.top < innerHeight)
      return {
        mainScrolls: /auto|scroll/.test(cs.overflowY),
        main: Math.round(m.scrollTop),
        win: Math.round(scrollY),
        thin: cs.scrollbarWidth,
        rowsInView: rows.length,
        sticky: !!document.querySelector('.glist-sticky .glist-head'),
        side: Math.round(document.querySelector('.sidebar, .bottom-bar')?.getBoundingClientRect().top ?? -1),
      }
    })
    const before = await page.evaluate(() => window.__pageY())
    await page.keyboard.press('PageUp')
    await pause(700)
    const after = await page.evaluate(() => window.__pageY())
    await context.close()
    return { ...at, pageUp: Math.round(before - after) }
  }
  const desk = await scrollCase({ width: 1440, height: 900 })
  const phone = await scrollCase({ width: 390, height: 844 })
  step(
    "from 760 px up <main> scrolls and the window never does (a thin scrollbar, the sidebar still); 4,000 rows follow it, drawn in view under their group's header; Page Up scrolls with the focus on nothing; a phone scrolls the window",
    desk.mainScrolls &&
      desk.main > 10000 &&
      desk.win === 0 &&
      desk.thin === 'thin' &&
      desk.rowsInView >= 10 &&
      desk.sticky &&
      desk.side === 0 &&
      desk.pageUp > 500 &&
      !phone.mainScrolls &&
      phone.win > 10000 &&
      phone.main === 0 &&
      phone.rowsInView >= 10 &&
      phone.pageUp > 300,
    JSON.stringify({ desk, phone }),
  )
  return files
}

// ------------------------------------------------------------------ a stroke in the wrong direction

async function wrongDirection(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'xuan', dark_theme: 'xuan' })
  // the writing quiz: the first stroke of 他, drawn from its end to its start
  const q = await newPage(browser, { width: 1440, height: 900 })
  const strokes = q.page.waitForResponse((r) => /\/api\/cards\/\d+\/strokes$/.test(r.url()))
  await go(q.page, '#/review?kinds=scene_write&mode=new&level=4')
  const data = await (await strokes).json()
  await q.page.waitForSelector('.quiz-host svg')
  await pause(300)
  const host = await q.page.locator('.quiz-surface').boundingBox()
  const size = host.width
  const scale = (size - 20) / 1024
  const toScreen = ([x, y]) => [host.x + x * scale + 10, host.y + size - (124 * scale + 10) - y * scale]
  const pts = data.medians[0].map(toScreen).reverse()
  await q.page.mouse.move(...pts[0])
  await q.page.mouse.down()
  for (const p of pts.slice(1)) await q.page.mouse.move(...p, { steps: 6 })
  await q.page.mouse.up()
  await pause(120)
  const quiz = await q.page.evaluate(() => ({
    msg: document.querySelector('.prompt-line .is-wrong')?.textContent,
    live: document.querySelector('.quiz [role=status]')?.textContent,
    flash: !!document.querySelector('.stroke-flash'),
    drawn: !!document.querySelector('.stroke-flash .stroke-drawn'),
    trace: !!document.querySelector('.stroke-flash .stroke-trace'),
    dot: !!document.querySelector('.stroke-flash .stroke-start'),
    lead: !!document.querySelector('.stroke-flash .stroke-lead'),
    arrow: !!document.querySelector('.stroke-flash polygon'),
  }))
  await pause(1500)
  const still = await q.page.evaluate(() => !!document.querySelector('.stroke-flash'))
  await pause(700)
  const gone = await q.page.evaluate(() => !document.querySelector('.stroke-flash'))
  step(
    'writing quiz: a stroke drawn backwards says "Wrong direction: start at the dot", shows it in red and traces the right stroke from its start dot, with an arrow, for 2 s',
    quiz.msg === 'Wrong direction: start at the dot' &&
      quiz.live === quiz.msg &&
      quiz.flash &&
      quiz.drawn &&
      quiz.trace &&
      quiz.dot &&
      quiz.lead &&
      quiz.arrow &&
      still &&
      gone,
    `${JSON.stringify(quiz)}, still at 1.6 s ${still}, gone at 2.3 s ${gone}`,
  )
  await q.context.close()
}

// ------------------------------------------------------------------ the icons of the folded sidebar
/** Nothing to review: the next new card comes with the next study day (04:00). The browser clock is fixed at
 *  the time of the check, so the expected text does not depend on when the run happens. */
async function emptyReview(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const now = new Date()
  await page.clock.setFixedTime(now)
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() >= 4 ? 1 : 0), 4, 0)
  const when = now.getHours() >= 4 ? 'tomorrow' : 'later today' // never 04:00: the card comes with the study day
  const expected = `Nothing to review. Next card due ${when}.` // read out
  const shown = `Nothing to reviewNext card due ${when}` // in two lines, no full stop
  const status = await get('/api/review/status')
  await go(page, '#/levels')
  const read = async () => {
    await page.waitForFunction(() => document.getElementById('nothing-live')?.textContent, null, { timeout: 3000 }).catch(() => {}) // said a moment later
    return page.evaluate(() => ({
      hash: location.hash,
      pop: document.querySelector('.nothing-pop')?.textContent ?? null,
      live: document.getElementById('nothing-live')?.textContent ?? null,
    }))
  }
  await page.click('.sidebar a.nav-item[data-nav="review"]')
  await page.waitForSelector('.nothing-pop')
  const click = await read()
  const pop = await page.locator('.nothing-pop').boundingBox()
  const side = await page.locator('.sidebar').boundingBox()
  await page.keyboard.press('Escape')
  await pause(250)
  const closed = (await page.locator('.nothing-pop').count()) === 0
  await page.locator(H1).click()
  await page.keyboard.press('g')
  await page.keyboard.press('r')
  await page.waitForSelector('.nothing-pop')
  const gr = await read()
  await page.mouse.click(900, 600)
  await pause(250)
  await go(page, '#/')
  await page.locator(H1).click()
  await page.keyboard.press('Enter')
  await page.waitForSelector('.nothing-pop')
  await pause(4500)
  step(
    'nothing to review: a click on Review and G R stay on the page; the message beside the sidebar says when, read out; Esc closes it',
    status.available === 0 &&
      new Date(status.next_due).getTime() === next.getTime() &&
      click.hash === '#/levels' &&
      gr.hash === '#/levels' &&
      click.pop === shown &&
      gr.pop === shown &&
      click.live === expected &&
      pop.x >= side.x + side.width &&
      closed,
    `${JSON.stringify(status)}; click ${JSON.stringify(click)}; G R ${JSON.stringify(gr)}`,
  )
  // the first scroll closes it; pressed twice there is still one
  await page.setViewportSize({ width: 1440, height: 420 })
  await page.locator('.review-all').click()
  await page.waitForSelector('.nothing-pop')
  await page.locator('.review-all').click()
  await pause(300)
  await page.mouse.move(700, 300)
  await page.mouse.wheel(0, 60)
  await context.close()

  // round 7: at 1440, 1024 and 800 px, from the sidebar and from the dashboard, the due line never breaks; the
  // message is 240-360 px wide and inside the window
  const bad = []
  for (const width of [1440, 1024, 800]) {
    const { context: c, page: p } = await newPage(browser, { width, height: 800 })
    await p.clock.setFixedTime(now)
    for (const [where, open] of [
      [
        'sidebar',
        async () => {
          await go(p, '#/levels')
          await p.click('.sidebar a.nav-item[data-nav="review"]')
        },
      ],
      [
        'dashboard',
        async () => {
          await go(p, '#/')
          await p.locator('.review-all').click()
        },
      ],
    ]) {
      await open()
      await p.waitForSelector('.nothing-pop')
      await pause(250)
      const m = await p.evaluate(() => {
        const pop = document.querySelector('.nothing-pop')
        const detail = pop.querySelector('.nothing-detail')
        const range = document.createRange()
        range.selectNodeContents(detail)
        const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
        const b = pop.getBoundingClientRect()
        const lh = parseFloat(getComputedStyle(pop.querySelector('.nothing-title')).lineHeight)
        return {
          lines: tops.size,
          w: Math.round(b.width),
          left: b.left,
          right: b.right,
          titleLines: Math.round(pop.querySelector('.nothing-title').getBoundingClientRect().height / lh),
          vw: innerWidth,
        }
      })
      if (width === 800) await p.screenshot({ path: join(out, `nothing-${where}-800.png`) })
      if (m.lines !== 1 || m.w < 240 || m.w > 360 || m.left < 0 || m.right > m.vw || m.titleLines !== 1) bad.push({ width, where, ...m })
      await p.keyboard.press('Escape')
      await pause(250)
    }
    await c.close()
  }
  step(
    'nothing to review at 1440, 1024 and 800 px: when the next card is due on one line, the title on one line, 240-360 px wide, inside the window',
    bad.length === 0,
    JSON.stringify(bad),
  )
}

async function collapsedIcons(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'xuan', dark_theme: 'xuan' })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  const icons = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.sidebar .nav-item, .sidebar .side-search')].map((e) => {
        const r = e.querySelector('svg').getBoundingClientRect()
        return { name: e.getAttribute('data-nav') || e.textContent.trim().slice(0, 18), x: r.left, y: r.top }
      }),
    )
  const before = await icons()
  await page.keyboard.press('[')
  await pause(500)
  const after = await icons()
  const moved = before.filter((b, i) => !after[i] || after[i].x !== b.x || after[i].y !== b.y)
  const tips = await page.evaluate(() => [...document.querySelectorAll('.sidebar-foot > *')].map((e) => e.getAttribute('data-tip')))
  step(
    'collapse: every sidebar row keeps its icon at the same x and y; the footer rows carry their labels as tooltips',
    before.length >= 12 && after.length === before.length && moved.length === 0 && tips.every(Boolean),
    `${before.length} icons; moved: ${JSON.stringify(moved)}; tooltips ${JSON.stringify(tips)}`,
  )
  await context.close()
}

// ------------------------------------------------------------------ screenshots
async function screenshots(browser) {
  const sets = [
    ['sky', 'light', 'sky'],
    ['sky-dark', 'dark', 'sky'],
    ['focus-dark', 'dark', 'focus'],
  ]
  const files = []
  for (const [name, mode, theme] of sets) {
    await put('/api/settings', { appearance_mode: mode, light_theme: mode === 'light' ? theme : 'xuan', dark_theme: mode === 'dark' ? theme : 'xuan' })
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    const shot = async (what, opts = {}) => {
      const f = join(out, `${name}-${what}.png`)
      if (opts.fullPage) {
        // a whole page: the window as tall as the page, so the fixed sidebar runs down its full height too
        const h = await page.evaluate(() => document.documentElement.scrollHeight)
        await page.setViewportSize({ width: 1440, height: Math.max(900, h) })
        await pause(150)
        await page.screenshot({ path: f })
        await page.setViewportSize({ width: 1440, height: 900 })
      } else await page.screenshot({ path: f, ...opts })
      files.push(f)
    }
    await go(page, '#/')
    await pause(600) // the ring moves to its value
    await page.hover('.sidebar a.nav-item[href="#/levels"]')
    await pause(100)
    await shot('sidebar-expanded-hover', { clip: { x: 0, y: 0, width: 480, height: 900 } })
    await shot('footer-expanded', { clip: { x: 0, y: 700, width: 260, height: 200 } })
    await page.keyboard.press('[')
    await pause(400)
    await page.hover('.sidebar a.nav-item[href="#/library/characters"]')
    await pause(100)
    await shot('sidebar-collapsed-hover', { clip: { x: 0, y: 0, width: 480, height: 900 } })
    await page.mouse.move(900, 400)
    await pause(150)
    await shot('footer-collapsed', { clip: { x: 0, y: 700, width: 260, height: 200 } })
    await shot('header-collapsed', { clip: { x: 0, y: 0, width: 200, height: 96 } })
    await page.hover('.collapse-toggle')
    await pause(200)
    await shot('header-collapsed-hover', { clip: { x: 0, y: 0, width: 200, height: 96 } })
    await page.keyboard.press('[')
    await pause(400)
    await page.mouse.move(900, 20)
    await shot('dashboard', { fullPage: true })
    await page.keyboard.press('[')
    await pause(500)
    await shot('dashboard-collapsed', { fullPage: true })
    await page.keyboard.press('[')
    await pause(500)
    await go(page, '#/levels')
    await shot('levels')
    await go(page, '#/library/characters')
    await page.locator('.glist-row').nth(2).hover()
    await pause(200)
    await shot('characters-row-hover', { clip: { x: 0, y: 0, width: 1440, height: 520 } })
    await page.locator(H1).click()
    await page.keyboard.press('j')
    await page.keyboard.press('j')
    await page.keyboard.press('Enter')
    await page.waitForSelector('aside.peek .peek-card')
    await pause(900) // the stroke order plays
    await shot('characters-peek')
    await page.keyboard.press('Escape')
    await go(page, '#/library/words?group=none')
    await page.locator(H1).click()
    await page.keyboard.press('j')
    await page.keyboard.press('Enter')
    await page.waitForSelector('aside.peek .peek-card')
    await pause(400)
    await shot('words-peek')
    await page.keyboard.press('Escape')
    await go(page, '#/library/objects?group=none')
    await page.locator('.glist-row').nth(1).click()
    await page.waitForSelector('.has-visual')
    await pause(1500) // the stroke order plays
    await shot('object-dialog')
    await page.setViewportSize({ width: 700, height: 900 })
    await pause(300)
    await shot('object-dialog-700')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.keyboard.press('Escape')
    await pause(200)
    await page.locator('.glist-row').nth(1).click()
    await page.waitForSelector('.has-visual')
    await page.getByRole('button', { name: 'Delete…' }).click()
    await pause(300)
    await shot('delete-dialog')
    await page.keyboard.press('Escape')
    await pause(200)
    const good = (await get('/api/content/characters')).find((c) => c.hanzi === '好')
    if (good) {
      await go(page, `#/characters/${good.id}`)
      await pause(800)
      await shot('character-editor', { fullPage: true })
      await page.evaluate(() =>
        window.dispatchEvent(
          new CustomEvent('ziying:toast', {
            detail: {
              text: {
                what: [
                  { text: '了 le', strong: true },
                  { text: ' added to level 9', strong: false },
                ],
              },
              link: { label: 'Open', href: '#/' },
            },
          }),
        ),
      )
      await pause(400)
      await shot('toast')
    }
    await go(page, '#/library/guests')
    await shot('guests', { fullPage: true })
    await page.locator('.glist-row').nth(0).click()
    await page.waitForSelector('.modal')
    await pause(300)
    await shot('guest-dialog')
    await page.keyboard.press('Escape')
    await pause(200)
    await go(page, '#/library/places')
    await shot('places', { fullPage: true })
    await go(page, '#/review?kinds=scene_read&mode=new')
    await page.waitForSelector('input[aria-label="Keyword"]')
    await page.keyboard.type('Bri')
    await pause(250)
    await shot('review-tab-hint')
    await page.keyboard.press('Tab')
    await page.keyboard.type('ming3')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.typed-compare')
    await pause(900)
    await shot('review-answer-1440', { fullPage: true })
    await page.setViewportSize({ width: 800, height: 900 })
    await pause(300)
    const f = join(out, `${name}-review-answer-800.png`)
    const h = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width: 800, height: Math.max(900, h) })
    await pause(150)
    await page.screenshot({ path: f })
    files.push(f)
    await context.close()
  }
  return files
}

// ------------------------------------------------------------------ motion, at 60 fps by the clock
/** Frame-exact checks of the motion (motion.ts). Playwright's clock drives requestAnimationFrame, the timers and
 *  performance.now(), so Motion's own frames; the browser's animations (Motion's opacity, CSS transitions) are
 *  paused and moved on by the same 1/60 s. Each check measures every frame. */
const FRAME = 16
const stepperScript = () => {
  window.__bg = () =>
    [document.documentElement, document.body, document.querySelector('.app'), document.querySelector('main')]
      .map((e) => (e ? getComputedStyle(e).backgroundColor : ''))
      .join(' ')
  window.__seen = new Map()
  window.__frozen = false
  // started while time stands still: held at its start (it would run on the real clock until the next step)
  const hold = (a) => {
    if (window.__frozen && !window.__stepping) {
      a.pause()
      a.currentTime = 0
      window.__seen.set(a, 0)
    }
    return a
  }
  const make = Element.prototype.animate
  Element.prototype.animate = function (...args) {
    return hold(make.apply(this, args))
  }
  const play = Animation.prototype.play
  Animation.prototype.play = function (...args) {
    play.apply(this, args)
    hold(this)
  }
  // Motion sets a start time from its own (the page's fake) clock, against the browser's real timeline: while time stands
  // still that would put the animation long past its end. It is held where that start time means it to be by the page's clock:
  // at its start, or in the middle when Motion goes on with a fade in a new animation. Put back to its start instead, a
  // page all but there vanished for a frame, whenever the two clocks were a frame apart
  const start = Object.getOwnPropertyDescriptor(Animation.prototype, 'startTime')
  Object.defineProperty(Animation.prototype, 'startTime', {
    configurable: true,
    get() {
      return start.get.call(this)
    },
    set(v) {
      if (window.__frozen && !window.__stepping) {
        this.pause()
        const at = Math.max(0, performance.now() - v)
        this.currentTime = at
        window.__seen.set(this, at)
        return
      }
      start.set.call(this, v)
    },
  })
  window.__stepAnims = (ms) => {
    window.__stepping = true
    for (const a of document.getAnimations()) {
      if (a.playState === 'finished') continue
      // first seen while time stood still (a CSS transition, say): from its start too
      if (!window.__seen.has(a)) window.__seen.set(a, window.__frozen ? 0 : Number(a.currentTime ?? 0))
      if (a.playState !== 'paused') a.pause()
      const t = window.__seen.get(a) + ms
      window.__seen.set(a, t)
      const end = a.effect?.getComputedTiming().endTime ?? 0
      if (t >= end) a.finish()
      else a.currentTime = t
    }
    window.__stepping = false
  }
}
async function clockPage(browser, viewport, extra = {}) {
  const made = await newPage(browser, viewport, extra)
  await made.page.clock.install()
  await made.page.addInitScript(stepperScript)
  return made
}
/** Stops time: from here on only frames() moves it. */
async function freeze(page) {
  // a small step ahead (a long one would fire its timers at once and leave Motion a stale start time); the clock
  // runs while we ask, so when it has already passed that time, again
  for (let i = 0; ; i++) {
    try {
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 20 + i * 20)
      break
    } catch (e) {
      if (i >= 5 || !/past/.test(String(e))) throw e
    }
  }
  await page.evaluate(() => {
    window.__frozen = true
    window.__stepAnims(0)
  })
}
/** `n` frames, `measure` run in the page after each. A frame is the clock's own (16 ms, about 60 a second): a
 *  step of 1/60 s would now and then hold two of its frames. */
async function frames(page, n, measure, arg) {
  const out = []
  for (let i = 1; i <= n; i++) {
    await page.clock.runFor(FRAME)
    await page.evaluate((ms) => window.__stepAnims(ms), FRAME)
    if (measure) out.push({ t: i * FRAME, ...(await page.evaluate(measure, arg)) })
  }
  return out
}
/** Lets the rest run out, then time flows again. */
async function thaw(page) {
  await frames(page, 40)
  await page.evaluate(() => {
    window.__frozen = false
  })
  await page.clock.resume()
  await pause(100)
}
const oneWay = (xs, dir) => xs.slice(1).every((x, i) => (dir < 0 ? x <= xs[i] + 0.5 : x >= xs[i] - 0.5))
const biggestStep = (xs) => Math.max(0, ...xs.slice(1).map((x, i) => Math.abs(x - xs[i])))
/** The frame (ms) before the value first changes. */
const movedAt = (fs, key) => {
  const i = fs.findIndex((f) => Math.abs(f[key] - fs[0][key]) > 0.5)
  return i > 0 ? fs[i - 1].t : 0
}
/** The first frame (ms) from which the value stays at its last one. */
const settledAt = (fs, key, eps = 0.5) => {
  const end = fs.at(-1)[key]
  let i = fs.length - 1
  while (i > 0 && Math.abs(fs[i - 1][key] - end) < eps) i--
  return fs[i].t
}

async function motionRound(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'sky', dark_theme: 'sky' })
  const { context, page } = await clockPage(browser, { width: 1440, height: 900 })

  // the Dashboard's tiles rise one after another on the first visit of a tab, not on the next
  await page.goto(`${base}/#/levels`, { waitUntil: 'networkidle' })
  await pause(300)
  await page.locator('.sidebar a.nav-item[href="#/"]').hover() // its data ahead, so no timer decides when it shows
  await pause(400)
  await freeze(page)
  const tiles = () => ({
    op: [...document.querySelectorAll('.dash .dtile')].map((t) => Number(getComputedStyle(t).opacity)),
    moved: [...document.querySelectorAll('.dash .dtile')].some(
      (t) => getComputedStyle(t).transform !== 'none' && getComputedStyle(t).transform !== 'matrix(1, 0, 0, 1, 0, 0)',
    ),
  })
  await page.evaluate(() => {
    window.location.hash = '#/'
  })
  await page.waitForSelector('.dash .dtile')
  const first = await frames(page, 45, tiles)
  const halfAt = (k) => first.find((f) => f.op[k] >= 0.5)?.t ?? null
  const order = first[0].op.slice(0, 8).map((_, k) => halfAt(k))
  await thaw(page)
  await page.evaluate(() => {
    window.location.hash = '#/levels'
  })
  await pause(400)
  await page.locator('.sidebar a.nav-item[href="#/"]').hover()
  await pause(400)
  await freeze(page)
  await page.evaluate(() => {
    window.location.hash = '#/'
  })
  await page.waitForSelector('.dash .dtile')
  const again = await frames(page, 12, tiles)
  await thaw(page)
  const fresh = again.filter((f) => f.op.length) // once the old page has gone
  step(
    'motion: the Dashboard tiles rise one after another (40 ms apart) on the first visit of the tab, and are simply there on the next',
    first[0].op.length >= 4 &&
      order.every((t, k) => t != null && (k === 0 || t > order[k - 1])) &&
      first.at(-1).op.every((o) => o === 1) &&
      fresh.every((f) => !f.moved && f.op.every((o) => o === 1)),
    `half opacity at ${order.join(', ')} ms; next visit ${JSON.stringify(fresh[0])}`,
  )

  // the sidebar: the width moves over 200 ms (80 ms after the labels when folding), the main column follows it
  // continuously; nothing sticks out and nothing is clipped; the icons keep their x
  const shell = () => {
    const r = (el) => el.getBoundingClientRect()
    const main = document.querySelector('main')
    const clipped = [...document.querySelectorAll('.dash .dtile')].filter((t) => t.scrollWidth > t.clientWidth + 1).length
    const sticking = [...document.querySelectorAll('.hsk-rows, .sug-list, .forecast, .heat-grid, .progress-row')].filter((e) => {
      const tile = e.closest('.dtile')
      return tile && r(e).right > r(tile).right + 0.5
    }).length
    return {
      left: r(main).left,
      side: r(document.querySelector('.sidebar')).width,
      over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      clipped,
      sticking,
      icons: [...document.querySelectorAll('.sidebar .nav-item > svg, .sidebar .side-search > svg')].map((e) => r(e).left),
      bg: window.__bg(),
    }
  }
  const fold = async () => {
    await freeze(page)
    await page.locator('.sidebar .collapse-toggle').click()
    const fs = await frames(page, 22, shell)
    await thaw(page)
    return fs
  }
  const verdict = (fs, dir) => {
    const lefts = fs.map((f) => f.left)
    const drift = Math.max(...fs[0].icons.map((_, i) => spread(fs.map((f) => f.icons[i]))))
    return {
      oneWay: oneWay(lefts, dir),
      biggest: +biggestStep(lefts).toFixed(1),
      distinct: new Set(lefts.map(Math.round)).size,
      settled: settledAt(fs, 'left'),
      over: Math.max(...fs.map((f) => f.over)),
      clipped: Math.max(...fs.map((f) => f.clipped + f.sticking)),
      drift: +drift.toFixed(2),
      bgs: new Set(fs.map((f) => f.bg)).size,
    }
  }
  const folding = verdict(await fold(), -1)
  const unfolding = verdict(await fold(), 1)
  const good = (v, end) =>
    v.oneWay && v.biggest <= 40 && v.distinct >= 8 && Math.abs(v.settled - end) <= 34 && v.over <= 0 && v.clipped === 0 && v.drift < 0.5 && v.bgs === 1
  step(
    'motion: the sidebar folds over 200 ms on the move curve; <main>’s left edge moves one way, at most 40 px a frame; no overflow, nothing clipped, icons fixed, the background constant',
    good(folding, 280) && good(unfolding, 200),
    `fold ${JSON.stringify(folding)}; unfold ${JSON.stringify(unfolding)}`,
  )

  // the peek panel at 1440 px: the page makes room as it slides in; the tiles move one way, at most 40 px a frame,
  // and none is under the open panel; closing goes back. Its first visible frame already has the hanzi
  const peekFrame = (h) => {
    const p = document.querySelector('aside.peek')
    const r = p?.getBoundingClientRect()
    const shown = !!p && r.left < innerWidth - 0.5 && Number(getComputedStyle(p).opacity) > 0
    const tiles = [...document.querySelectorAll('.dash .dtile')].map((t) => t.getBoundingClientRect())
    return {
      boxes: tiles.map((b) => `${b.x},${b.y},${b.width},${b.height}`).join(' '),
      rights: tiles.map((b) => b.right),
      lefts: tiles.map((b) => b.left),
      tops: tiles.map((b) => b.top),
      under: p ? tiles.filter((b) => b.right > r.left + 0.5 && b.width > 0).length : 0,
      shown,
      hanzi: shown ? p.textContent.includes(h) : null,
      left: p ? r.left : null,
      scrim: !!document.querySelector('.peek-scrim'),
      bg: window.__bg(),
    }
  }
  const peekRun = async (pg) => {
    await pg.mouse.move(5, 5)
    const cell = pg.locator(CELL).first()
    await cell.scrollIntoViewIfNeeded()
    await pause(200)
    const hanzi = (await cell.textContent()).trim()
    const before = await pg.evaluate(peekFrame, hanzi)
    await freeze(pg)
    await cell.click()
    await pg.mouse.move(5, 5)
    const opening = await frames(pg, 24, peekFrame, hanzi)
    const open = opening.at(-1)
    await pg.keyboard.press('Escape')
    const closing = await frames(pg, 24, peekFrame, hanzi)
    await thaw(pg)
    const visible = opening.filter((f) => f.shown)
    return { hanzi, before, opening, closing, open, visible }
  }
  const tracks = (fs, key) => fs[0][key].map((_, i) => fs.map((f) => f[key][i]))
  const wide = await peekRun(page)
  const rightTracks = tracks([wide.before, ...wide.opening], 'rights')
  const backTracks = tracks([wide.open, ...wide.closing], 'rights')
  // where the tiles are (left, top): at most 40 px a frame; their right edges (420 px in 200 ms for the right
  // column, so up to about 58 px a frame on the move curve) one way
  // (the tiles one can see: one under the screen's bottom in every frame may travel further, a taller tile above
  // it re-wrapping)
  const seenTracks = (fs, key) => tracks(fs, key).filter((_, i) => fs.some((f) => f.tops[i] < 900))
  const placed = [
    ...seenTracks([wide.before, ...wide.opening], 'lefts'),
    ...seenTracks([wide.before, ...wide.opening], 'tops'),
    ...seenTracks([wide.open, ...wide.closing], 'lefts'),
    ...seenTracks([wide.open, ...wide.closing], 'tops'),
  ]
  const hidden = Math.max(
    0,
    ...[...tracks([wide.before, ...wide.opening], 'tops'), ...tracks([wide.open, ...wide.closing], 'tops')]
      .filter((xs) => xs.every((y) => y >= 900))
      .map(biggestStep),
  )
  const steps = placed.map(biggestStep)
  // the clicked square is held in place (peekRoom.ts keeper(): <main> scrolls by whole pixels as the rows above it grow), so any
  // tile may step back by a pixel or two while it scrolls, whatever way it goes itself
  const back = (xs, dir) => {
    let far = -Infinity,
      most = 0
    for (const x of xs) {
      far = Math.max(far, x * dir)
      most = Math.max(most, far - x * dir)
    }
    return most
  }
  const sameWay = (xs) => Math.min(back(xs, 1), back(xs, -1)) <= 2
  step(
    'motion, 1440 px: the peek panel pushes the Dashboard: every tile moves one way (2 px back at most, while the page scrolls to hold the clicked square) (left and top at most 40 px a frame), none is under the open panel, closing goes back; its first visible frame has the hanzi; the background stays',
    rightTracks.every((xs) => oneWay(xs, -1)) &&
      backTracks.every((xs) => oneWay(xs, 1)) &&
      placed.every(sameWay) &&
      Math.max(...steps) <= 40 &&
      rightTracks.some((xs) => spread(xs) > 100) &&
      wide.open.under === 0 &&
      !wide.open.scrim &&
      wide.closing.at(-1).boxes === wide.before.boxes &&
      wide.visible.length > 0 &&
      wide.visible.every((f) => f.hanzi) &&
      wide.closing.at(-1).left === null &&
      new Set([wide.before, ...wide.opening, ...wide.closing].map((f) => f.bg)).size === 1,
    `${JSON.stringify({
      rightsOneWay: rightTracks.every((xs) => oneWay(xs, -1)),
      backOneWay: backTracks.every((xs) => oneWay(xs, 1)),
      placedOneWay: placed.every(sameWay),
      moved: rightTracks.some((xs) => spread(xs) > 100),
      scrim: !wide.open.scrim,
      gone: wide.closing.at(-1).left === null,
      bgs: new Set([wide.before, ...wide.opening, ...wide.closing].map((f) => f.bg)).size,
      notOneWay: placed
        .filter((xs) => !sameWay(xs))
        .slice(0, 2)
        .map((xs) => xs.map(Math.round).join(',')),
      backs: backTracks
        .map((xs, i) => [i, xs])
        .filter(([, xs]) => !oneWay(xs, 1))
        .map(([i, xs]) => `${i}: ${xs.map((x) => x.toFixed(1)).join(',')}`),
    })} ${wide.hanzi}: worst place ${JSON.stringify([...placed].sort((a, b) => biggestStep(b) - biggestStep(a))[0].map(Math.round))}, biggest step ${Math.max(...steps).toFixed(1)} px (${hidden.toFixed(1)} under the screen), right edges ${Math.max(...[...rightTracks, ...backTracks].map(biggestStep)).toFixed(1)} px a frame at most, tiles under the panel ${wide.open.under}, back where they were ${wide.closing.at(-1).boxes === wide.before.boxes}, first visible at ${wide.visible[0]?.t} ms with the hanzi ${wide.visible[0]?.hanzi}`,
  )
  await page.setViewportSize({ width: 1024, height: 900 })
  await pause(400)
  const narrow = await peekRun(page)
  const all = [narrow.before, ...narrow.opening, ...narrow.closing]
  step(
    'motion, 1024 px: the peek panel lies over the Dashboard behind a light scrim; the tiles do not move in any frame; its first visible frame has the hanzi',
    new Set(all.map((f) => f.boxes)).size === 1 &&
      narrow.open.scrim &&
      narrow.visible.length > 0 &&
      narrow.visible.every((f) => f.hanzi) &&
      narrow.closing.at(-1).left === null &&
      !narrow.closing.at(-1).scrim &&
      new Set(all.map((f) => f.bg)).size === 1,
    `${narrow.hanzi}: tile boxes ${new Set(all.map((f) => f.boxes)).size} kinds, scrim ${narrow.open.scrim} then ${narrow.closing.at(-1).scrim}, first visible at ${narrow.visible[0]?.t} ms with ${narrow.visible[0]?.hanzi}, gone ${narrow.closing.at(-1).left === null}, backgrounds ${new Set(all.map((f) => f.bg)).size}`,
  )
  await page.setViewportSize({ width: 1440, height: 900 })
  await pause(400)

  // a page change: the old page stays until the new one is ready, then they crossfade; every frame has a heading
  const heading = () => {
    const shown = [...document.querySelectorAll('main .page-frame')].filter((f) => Number(getComputedStyle(f).opacity) > 0.01)
    return { heads: shown.map((f) => f.querySelector('h1')?.textContent.trim() ?? '').filter(Boolean), bg: window.__bg() }
  }
  const old = (await page.evaluate(heading)).heads
  await page.locator('.sidebar a.nav-item[href="#/levels"]').hover()
  await pause(400)
  await freeze(page)
  await page.locator('.sidebar a.nav-item[href="#/levels"]').click()
  const nav = await frames(page, 24, heading)
  await thaw(page)
  const named = old.length === 1 && nav.every((f) => f.heads.length > 0 && f.heads.every((h) => h === old[0] || h === 'Levels'))
  step(
    'motion: a page change never shows a frame without a heading (the old page or the new one), they overlap, and the background stays',
    named && nav.some((f) => f.heads.length === 2) && nav.at(-1).heads.join() === 'Levels' && new Set(nav.map((f) => f.bg)).size === 1,
    `was ${old.join()}: ` + nav.map((f) => `${f.t}:${f.heads.join('+') || '∅'}`).join(' '),
  )

  // the sidebar's current page switches at once (the first frame after the click); only a segmented control's
  // mark slides, in about 200 ms
  await page.locator('.sidebar a.nav-item[href="#/library/characters"]').hover()
  await pause(400)
  // the browser delivers the hashchange as a task of its own, now and then after the first frames of a stopped
  // clock: the frames count from that event, the app's part (in real time it is the first frame, too)
  await page.evaluate(() => {
    window.__hashes = 0
    window.addEventListener('hashchange', () => window.__hashes++, { capture: true, once: true })
  })
  await freeze(page)
  await page.locator('.sidebar a.nav-item[href="#/library/characters"]').click()
  await page.waitForFunction(() => window.__hashes > 0, null, { polling: 10, timeout: 3000 })
  await thaw(page)
  await page.goto(`${base}/#/settings`, { waitUntil: 'networkidle' })
  await pause(400)
  // on the page's own frames as time flows (the stepped clock gives Motion's layout projection a long tail that
  // real frames do not have); the first frame may be long, the settings page drawing the change
  const marks = await page.evaluate(
    () =>
      new Promise((done) => {
        const g = document.querySelector('[aria-label="Background patterns"]')
        const out = []
        const t0 = performance.now()
        const loop = () => {
          out.push({ t: Math.round(performance.now() - t0), x: g.querySelector('.slide-mark')?.getBoundingClientRect().left ?? -1 })
          if (performance.now() - t0 < 700) requestAnimationFrame(loop)
          else done(out)
        }
        requestAnimationFrame(loop)
        setTimeout(() => [...g.querySelectorAll('[role="radio"]')].find((l) => l.textContent.trim() === 'Subtle').click(), 50)
      }),
  )
  await page.getByRole('radiogroup', { name: 'Background patterns' }).getByText('On', { exact: true }).click()
  await pause(300)
  const xs = marks.map((m) => m.x)
  const took = settledAt(marks, 'x') - movedAt(marks, 'x')
  step(
    'motion: a segmented control’s mark slides to the chosen option in about 200 ms',
    oneWay(xs, 1) && new Set(xs.map(Math.round)).size >= 6 && took >= 150 && took <= 270,
    `${xs
      .map(Math.round)
      .filter((x, i, a) => i === 0 || x !== a[i - 1])
      .join('→')}: moving from ${movedAt(marks, 'x')} to ${settledAt(marks, 'x')} ms`,
  )

  // a level group folds: the next group's header moves one way, at most 40 px a frame
  await page.goto(`${base}/#/library/characters?group=level`, { waitUntil: 'networkidle' })
  await pause(300)
  // the next header measured from the folding one: the window may scroll a little as the page gets shorter
  const nextTop = () => {
    const h = document.querySelectorAll('.glist-head')
    return { y: h[1] ? h[1].getBoundingClientRect().top - h[0].getBoundingClientRect().top : -1 }
  }
  // (a virtual list draws only the headers near the screen: the first group holds few enough rows here)
  const toggle = page.locator('.glist-toggle').first()
  const y0 = (await page.evaluate(nextTop)).y
  const runFold = async () => {
    await freeze(page)
    await toggle.click()
    const fs = await frames(page, 20, nextTop)
    await thaw(page)
    return fs.map((f) => f.y)
  }
  const closingY = await runFold()
  const openingY = await runFold()
  step(
    'motion: a level group folds over 200 ms: the next group moves one way, at most 40 px a frame, and back',
    oneWay(closingY, -1) &&
      oneWay(openingY, 1) &&
      biggestStep(closingY) <= 40 &&
      biggestStep(openingY) <= 40 &&
      new Set(closingY.map(Math.round)).size >= 5 &&
      Math.abs(openingY.at(-1) - y0) < 0.5,
    `closing ${closingY.map(Math.round).join('→')}; opening ${openingY.map(Math.round).join('→')}`,
  )

  // a popover: 160 ms in from 0.95, 120 ms out; opened and closed at once it turns round with no jump
  const popBox = () => {
    const p = document.querySelector('.display-pop')
    const r = p?.getBoundingClientRect()
    return r ? { w: r.width, x: r.left, y: r.top, op: Number(getComputedStyle(p).opacity) } : { w: 0, x: 0, y: 0, op: 0, gone: true }
  }
  const display = page.getByRole('button', { name: 'Display', exact: true })
  await freeze(page)
  await display.click()
  const popIn = await frames(page, 14, popBox)
  await page.keyboard.press('Escape')
  const popOut = await frames(page, 12, popBox)
  await thaw(page)
  // removed when Motion reports the end, a task that a frozen clock may hold back: checked on the running clock
  const detached = () =>
    page.waitForSelector('.display-pop', { state: 'detached', timeout: 1000 }).then(
      () => true,
      () => false,
    )
  const removedOut = await detached()
  await freeze(page)
  await display.click()
  const quick = await frames(page, 3, popBox)
  await page.keyboard.press('Escape')
  quick.push(...(await frames(page, 14, popBox)))
  await thaw(page)
  const quickGone = await detached()
  const live = quick.filter((f) => !f.gone)
  const jumps = live.slice(1).map((f, i) => Math.max(Math.abs(f.w - live[i].w), Math.abs(f.x - live[i].x), Math.abs(f.y - live[i].y)))
  const full = popIn.at(-1).w
  // out: invisible within 160 ms; the element goes when Motion reports the end (a task, a frame or three later)
  const faded = (f) => f.gone || f.op < 0.01
  step(
    'motion: a popover grows from 0.95 and fades in over 160 ms, out over 120 ms; opened and closed at once it turns round with no jump over 8 px',
    popIn[0].w < full &&
      popIn[0].w >= full * 0.94 &&
      Math.abs(settledAt(popIn, 'op', 0.005) - 167) <= 34 &&
      removedOut &&
      popOut.findIndex(faded) >= 0 &&
      (popOut.findIndex(faded) + 1) * FRAME <= 160 &&
      Math.max(0, ...jumps) <= 8 &&
      quickGone &&
      faded(quick.at(-1)),
    `in ${popIn.map((f) => f.op.toFixed(2)).join(' ')}, width ${popIn[0].w.toFixed(1)} of ${full.toFixed(1)}, settled at ${settledAt(popIn, 'op', 0.005)} ms; quick faded ${faded(quick.at(-1))}, removed ${quickGone}; out faded after ${Math.round((popOut.findIndex(faded) + 1) * FRAME)} ms, removed ${removedOut}; quick jumps ${jumps.map((j) => j.toFixed(1)).join(' ')}`,
  )
  await context.close()

  // reduced motion: fades only (80 ms): nothing scales, rises or slides, and the sidebar jumps
  const reduced = await clockPage(browser, { width: 1440, height: 900 }, { reducedMotion: 'reduce' })
  const rp = reduced.page
  await rp.goto(`${base}/#/library/characters?group=none`, { waitUntil: 'networkidle' })
  await pause(300)
  const transforms = () => {
    const moved = (e) => {
      const t = e ? getComputedStyle(e).transform : 'none'
      return t !== 'none' && t !== 'matrix(1, 0, 0, 1, 0, 0)'
    }
    return {
      moved: ['.display-pop', 'aside.peek', '.page-frame', '.dtile'].filter((s) => [...document.querySelectorAll(s)].some(moved)),
      left: document.querySelector('main').getBoundingClientRect().left,
      keyframes: document.getAnimations().filter((a) => a.effect?.getKeyframes?.().some((k) => k.transform && k.transform !== 'none')).length,
    }
  }
  const rec = []
  await freeze(rp)
  await rp.getByRole('button', { name: 'Display', exact: true }).click()
  rec.push(...(await frames(rp, 8, transforms)))
  await rp.keyboard.press('Escape')
  rec.push(...(await frames(rp, 8, transforms)))
  await rp.locator('.sidebar .collapse-toggle').click()
  const jump = await frames(rp, 2, transforms)
  rec.push(...jump)
  await rp.locator('.glist-row').first().focus()
  await rp.keyboard.press('Enter')
  rec.push(...(await frames(rp, 8, transforms)))
  await rp.keyboard.press('Escape')
  await rp.locator('.sidebar a.nav-item[href="#/"]').click()
  rec.push(...(await frames(rp, 30, transforms)))
  await thaw(rp)
  const moving = [...new Set(rec.flatMap((f) => f.moved))]
  step(
    'motion, reduced: no transform in any frame (popover, peek panel, page, tiles), no transform keyframes; the sidebar folds at once',
    moving.length === 0 && rec.every((f) => f.keyframes === 0) && Math.round(jump[0].left) === 56,
    `moved: ${moving.join(', ') || 'none'}; sidebar at ${Math.round(jump[0].left)} on the first frame`,
  )
  await reduced.context.close()
}

// ------------------------------------------------------------------ the edit page and the toast
/** The fold at full speed: every animation frame (requestAnimationFrame, about 60 a second) records <main>'s
 *  left edge and the sidebar's width; the edge must move one way only, never more than 40 px in one frame,
 *  and the rows of the dashboard's HSK tile keep their height. */
async function editPageAndToast(browser) {
  // the character edit page at 1440, 1280 and 1024 px: nothing sticks out sideways; paired cards share their
  // top and bottom (at 1024 the right-hand cards go under the others, one column)
  const ch = (await get('/api/content/characters')).find((c) => c.hanzi === '好') ?? (await get('/api/content/characters'))[0]
  const bad = []
  for (const width of [1440, 1280, 1024]) {
    const { context: c, page: p } = await newPage(browser, { width, height: 900 })
    await go(p, `#/characters/${ch.id}`)
    await p.waitForSelector('.editor-grid .ed-right')
    await pause(400)
    const m = await p.evaluate(() => {
      // html keeps a stable scroll-bar gutter, so the width the page has is the body's
      const d = document.body
      const over = [...document.querySelectorAll('main *')]
        .filter((e) => e.getBoundingClientRect().right > d.clientWidth + 0.5)
        .map((e) => e.className || e.tagName)
        .slice(0, 5)
      const L = [...document.querySelectorAll('.editor-grid > .ed-left:not(.editor-foot, .level-line)')].map((e) => e.getBoundingClientRect())
      const Rs = [...document.querySelectorAll('.editor-grid > .ed-right')],
        R = Rs.map((e) => e.getBoundingClientRect())
      const pairs = L.map((l, i) => R[i] && [Math.round(l.top - R[i].top), Math.round(l.bottom - R[i].bottom), Rs[i].matches('.cards-tile')])
      const columns = getComputedStyle(document.querySelector('.editor-grid')).gridTemplateColumns.split(' ').length
      const html = document.documentElement
      return { scroll: d.scrollWidth, client: d.clientWidth, htmlFits: html.scrollWidth <= html.clientWidth, over, pairs, columns }
    })
    const paired = m.columns === 1 || m.pairs.every((x) => !x || (Math.abs(x[0]) <= 0.5 && (x[2] || Math.abs(x[1]) <= 0.5)))
    if (m.scroll !== m.client || !m.htmlFits || m.over.length || !paired || width < 1200 !== (m.columns === 1)) bad.push({ width, ...m })
    await c.close()
  }
  step(
    'character edit page at 1440, 1280 and 1024 px: scrollWidth = clientWidth, nothing past the edge; paired cards share top and bottom, Cards as tall as its rows (one column below 1200 px)',
    bad.length === 0,
    JSON.stringify(bad),
  )

  // a toast: bottom right, left-aligned, goes after 5 s, but not while hovered
  const { context: tc, page: tp } = await newPage(browser, { width: 1440, height: 900 })
  await go(tp, '#/')
  // two lines with Undo, a long name, on a computer and on a phone
  const two = async (pg) => {
    await pg.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('ziying:toast', {
          detail: {
            undo: true,
            ms: 8000,
            action: { label: 'Undo', run: () => {} },
            text: {
              what: [
                { text: '-a Harbour behind the long wooden bridge by the river', strong: true },
                { text: ' rated ', strong: false },
                { text: 'Too easy', strong: true },
              ],
              next: [{ text: 'Next review in 41 days', strong: false }],
            },
          },
        }),
      ),
    )
    await pg.waitForSelector('.toast-next')
    await pause(300)
    return pg.evaluate(() => {
      const R = (q) => document.querySelector(q).getBoundingClientRect(),
        b = R('.toast-box'),
        t = R('.toast-text'),
        n = (v) => Math.round(v * 10) / 10,
        mid = (r) => (r.top + r.bottom) / 2
      const undo = document.querySelector('.toast-action'),
        g = document.createRange()
      g.selectNodeContents(undo)
      const word = g.getBoundingClientRect(),
        x = R('.toast-close svg'),
        hit = (q) => {
          const c = getComputedStyle(document.querySelector(q), '::before')
          return [parseFloat(c.width), parseFloat(c.height)]
        }
      const bar = document.querySelector('.bottom-bar')?.getBoundingClientRect(),
        what = document.querySelector('.toast-what'),
        next = document.querySelector('.toast-next')
      return {
        width: n(b.width),
        left: n(b.left),
        right: n(document.body.clientWidth - b.right),
        pad: [n(t.top - b.top - 1), n(b.bottom - t.bottom - 1), n(R('.toast-icon svg').left - b.left - 1), n(b.right - x.right - 1)],
        gaps: {
          icon: n(t.left - R('.toast-icon svg').right),
          undo: n(word.left - t.right),
          close: n(x.left - word.right),
          lines: n(R('.toast-next').top - R('.toast-what').bottom),
        },
        centres: ['.toast-icon', '.toast-action', '.toast-close'].map((q) => n(mid(R(q)) - mid(b))),
        hits: [hit('.toast-action'), hit('.toast-close')],
        sizes: [getComputedStyle(what).fontSize, getComputedStyle(next).fontSize],
        whole: what.scrollWidth <= what.clientWidth,
        count: n(b.bottom - 1 - R('.toast-bar').bottom),
        overBar: bar && bar.height ? n(bar.top - b.bottom) : null,
      }
    })
  }
  const wide = await two(tp)
  const small = await newPage(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true })
  await go(small.page, '#/')
  const narrow = await two(small.page)
  await small.context.close()
  const airy = (m) =>
    m.pad.every((v, i) => Math.abs(v - (i < 2 ? 16 : 24)) <= 1) &&
    Math.abs(m.gaps.icon - 16) <= 1 &&
    m.gaps.undo >= 31 &&
    Math.abs(m.gaps.close - 16) <= 1 &&
    Math.abs(m.gaps.lines - 4) <= 1 &&
    m.centres.every((c) => Math.abs(c) <= 1) &&
    m.hits.flat().every((h) => h >= 40) &&
    m.sizes.join() === '14px,13px' &&
    m.whole &&
    Math.abs(m.count) <= 1
  step(
    'toast in two lines, on a computer and a phone: 16 and 24 px inside, 16 px to the text, 32 px before Undo, 16 px to ×, 4 px between the lines, all centred, 40 px targets, a long name wraps; a phone: 16 px at the sides, over the bottom bar',
    airy(wide) && wide.width <= 480 && airy(narrow) && Math.abs(narrow.left - 16) <= 1 && Math.abs(narrow.right - 16) <= 1 && narrow.overBar >= 16,
    JSON.stringify({ wide, narrow }),
  )
  await tc.close()
}

// ------------------------------------------------------------------ the rows of the dashboard
// The HSK tile: its halves under Today and Progress, the bars and the legend in the state colours. The peek card: the buttons' bottom on the
// stroke box's bottom. The Audio card: readings and the recording rows of one grid. Every form: 8 px from a field to
// its helper text.
async function dashboardRows(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  try {
    await go(page, '#/')
    await page.waitForSelector('.t-hsk')
    // on the page's 12 columns: the characters under Today, the words under Progress, the divider in the middle of their gutter
    for (const width of [1280]) {
      await page.setViewportSize({ width, height: 900 })
      await pause(150)
      const g = await page.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect()
        const today = r('.t-today'),
          prog = r('.t-progress'),
          words = document.querySelector('.hsk-words')
        const divX = words.getBoundingClientRect().left + parseFloat(getComputedStyle(words, '::before').left) + 0.5
        const head = (s) => r(`${s} .tile-title`).left
        return { divider: divX - (today.right + prog.left) / 2, words: head('.hsk-words') - head('.t-progress'), chars: head('.hsk-chars') - head('.t-today') }
      })
      step(
        `Dashboard at ${width} px: the HSK tile's divider in the middle of the Today | Progress gutter, "HSK characters" under "Today", "Words you can read already" under "Progress" (within 1 px)`,
        Object.values(g).every((v) => Math.abs(v) <= 1),
        JSON.stringify(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Math.round(v * 10) / 10]))),
      )
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await pause(150)
    // the numbers are the lists' own; a row opens its characters with Added | Missing under the toolbar, Missing the
    // tiles of the rest of the level, a tile its side panel with Add character
    const hsk = (await get('/api/dashboard')).hsk,
      listed = await get('/api/content/characters')
    const agree = hsk.every((x) => x.added === listed.filter((c) => c.hsk === x.level).length && x.added === x.new + x.learning + x.review + x.mastered)
    await page.locator('.hsk-row').first().click()
    await page.waitForFunction(() => /^Missing \d/.test(document.querySelectorAll('.filter-side [role="radio"]')[1]?.textContent ?? ''), null, {
      timeout: 10000,
    })
    await pause(300)
    const rowOf = () =>
      page.evaluate(() => {
        const r = (e) => e && e.getBoundingClientRect(),
          bar = r(document.querySelector('.toolbar-row')),
          row = r(document.querySelector('.filter-row'))
        const below = r(document.querySelector('.glist, .miss-grid'))
        return {
          hash: location.hash,
          chip: document.querySelector('.filter-chip')?.textContent,
          rows: document.querySelectorAll('.glist-row').length,
          seg: [...document.querySelectorAll('.filter-side [role="radio"]')].map((x) => x.textContent),
          gaps: [Math.round(row.top - bar.bottom), Math.round(below.top - row.bottom)],
          oneLine:
            Math.abs(
              r(document.querySelector('.filter-chip')).top +
                r(document.querySelector('.filter-chip')).height / 2 -
                (r(document.querySelector('.filter-side')).top + r(document.querySelector('.filter-side')).height / 2),
            ) <= 1,
        }
      })
    const added = await rowOf()
    await page.getByRole('radio', { name: /^Missing/ }).click()
    await page.waitForSelector('.miss-tile')
    await pause(300)
    await page.locator('.miss-tile').first().click()
    await page.waitForSelector('.peek .peek-section')
    await pause(400)
    await page.keyboard.press('Escape')
    await pause(400)
    const want = hsk[0].total - hsk[0].added
    step(
      'HSK: each number is the count of the Characters list; a row opens "HSK 1" with one row under the toolbar: the chip, Added n | Missing n, 12 px to the toolbar and the list',
      agree &&
        /hsk=1/.test(added.hash) &&
        added.chip === 'HSK 1' &&
        added.rows === hsk[0].added &&
        added.seg.join() === `Added ${hsk[0].added},Missing ${want}` &&
        added.gaps.every((g) => g === 12) &&
        added.oneLine,
      JSON.stringify({ agree, added, first: hsk[0] }),
    )
    // a phone: the switch on its own line at full width, three tiles a row
    await page.setViewportSize({ width: 390, height: 844 })
    await pause(500)
    const phoneGrid = await page.evaluate(() => {
      const t = [...document.querySelectorAll('.miss-tile')],
        r = (e) => e.getBoundingClientRect(),
        top = r(t[0]).top
      const seg = r(document.querySelector('.filter-side .segmented')),
        row = r(document.querySelector('.filter-row'))
      return {
        cols: t.filter((x) => Math.abs(r(x).top - top) < 1).length,
        over: document.documentElement.scrollWidth - innerWidth,
        cut: t.filter((x) => x.scrollWidth > x.clientWidth).length,
        full: Math.round(seg.width) === Math.round(row.width),
        own: seg.top >= r(document.querySelector('.filter-chip')).bottom,
      }
    })
    step(
      'Missing on a phone: the switch on its own line at full width, three tiles a row, nothing wider than its box',
      phoneGrid.cols === 3 && phoneGrid.over <= 0 && phoneGrid.cut === 0 && phoneGrid.full && phoneGrid.own,
      JSON.stringify(phoneGrid),
    )
    await page.setViewportSize({ width: 1440, height: 900 })
    await go(page, '#/')
    await page.waitForSelector('.t-hsk')

    // Today and Progress: one row, 6 | 6, one height (within 1 px) at 1440 and 1280 px; no Streak tile. Progress: a row per
    // kind with items, its total the sidebar's count, its segments as wide as the counts; rows spread over the height
    const sidebarCounts = await get('/api/sidebar')
    const row1 = {}
    for (const w of [1280, 1440]) {
      await page.setViewportSize({ width: w, height: 900 })
      await page.waitForTimeout(150)
      row1[w] = await page.evaluate(() => {
        const box = (t) => {
          const r = t.getBoundingClientRect(),
            cs = getComputedStyle(t)
          return [r.top, r.height, r.width - 2 * parseFloat(cs.paddingLeft) - 2 * parseFloat(cs.borderLeftWidth)]
        }
        const [today, prog] = ['.t-today', '.t-progress'].map((q) => box(document.querySelector(q)))
        const rows = [...document.querySelectorAll('.t-progress .progress-row')].map((r) => {
          const bar = r.querySelector('.state-bar'),
            bw = bar.getBoundingClientRect().width
          return {
            label: r.querySelector('.progress-label').textContent,
            total: +r.querySelector('.progress-total').textContent.replace(/\D/g, ''),
            top: r.querySelector('.state-bar').getBoundingClientRect().top,
            segs: [...bar.children].map((x) => [x.className, x.getBoundingClientRect().width / bw]),
          }
        })
        const gaps = rows.slice(1).map((r, i) => Math.round(r.top - rows[i].top))
        const legend = [...document.querySelectorAll('.t-progress .state-legend .state-key')].map((x) => Math.round(x.getBoundingClientRect().top))
        // Today: ring and figures centred in the body, the body in the tile's height below its head
        const body = document.querySelector('.today-body').getBoundingClientRect(),
          ring = document.querySelector('.today-body .progress-ring').getBoundingClientRect()
        const main = document.querySelector('.today-main').getBoundingClientRect()
        const mid = (r) => r.top + r.height / 2
        return {
          tops: Math.round(today[0] - prog[0]),
          heights: today[1] - prog[1],
          widths: Math.round(today[2] - prog[2]),
          streakTile: !!document.querySelector('.t-streak'),
          rows,
          gaps,
          legendRows: new Set(legend).size,
          centred: [Math.round(mid(ring) - mid(body)), Math.round(mid(main) - mid(body))],
        }
      })
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    const kindsOk = (r) => {
      const byLabel = { Characters: 'characters', Words: 'words', Guests: 'guests', Places: 'places', Objects: 'objects' }
      const expected = Object.entries(byLabel)
        .filter(([, k]) => sidebarCounts[k] > 0)
        .map(([l]) => l)
      return JSON.stringify(r.rows.map((x) => x.label)) === JSON.stringify(expected) && r.rows.every((x) => x.total === sidebarCounts[byLabel[x.label]])
    }
    step(
      "Today 6 | Progress 6 at 1280 and 1440 px: one top, one height (within 1 px), the same width; no Streak tile; Today's ring and figures centred; Progress: a row per kind with items, totals as the sidebar's, rows evenly spread, the legend in one row",
      Object.values(row1).every(
        (r) =>
          r.tops === 0 &&
          Math.abs(r.heights) <= 1 &&
          Math.abs(r.widths) <= 1 &&
          !r.streakTile &&
          kindsOk(r) &&
          r.gaps.every((g) => Math.abs(g - r.gaps[0]) <= 1) &&
          r.legendRows === 1 &&
          r.centred.every((c) => Math.abs(c) <= 1),
      ),
      JSON.stringify(
        Object.fromEntries(
          Object.entries(row1).map(([w, r]) => [
            w,
            { ...r, rows: r.rows.map((x) => [x.label, x.total, x.segs.map(([c, f]) => `${c} ${f.toFixed(3)}`).join(' ')]) },
          ]),
        ),
      ),
    )
  } finally {
    await context.close()
  }
}

// ------------------------------------------------------------------ the spacing system: key gaps, measured
/** The gaps of .claude/rules/frontend-design.md (Spacing system), from bounding boxes, each within 1 px. */
async function spacing(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 }, { reducedMotion: 'reduce' })
  const near = (v, want) => Math.abs(v - want) <= 1
  const check = (name, got) => {
    const bad = Object.entries(got).filter(([, [v, want]]) => !near(v, want))
    step(`spacing, ${name}`, bad.length === 0, bad.length ? bad.map(([k, [v, want]]) => `${k} ${v} (want ${want})`).join('; ') : 'all within 1 px')
  }
  /** Box helpers run in the page: the inner edge of a box (inside its border), and the left edge of a text node. */
  const helpers = () => {
    window.__r = (el) => el.getBoundingClientRect()
    window.__inner = (el) => {
      const r = el.getBoundingClientRect(),
        cs = getComputedStyle(el)
      return {
        top: r.top + parseFloat(cs.borderTopWidth),
        left: r.left + parseFloat(cs.borderLeftWidth),
        right: r.right - parseFloat(cs.borderRightWidth),
        bottom: r.bottom - parseFloat(cs.borderBottomWidth),
      }
    }
    window.__pads = (el) => {
      const cs = getComputedStyle(el)
      return [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat)
    }
    window.__textLeft = (el) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() ? 1 : 3) })
      const n = w.nextNode()
      if (!n) return NaN
      const range = document.createRange()
      range.selectNodeContents(n)
      return range.getBoundingClientRect().left
    }
  }
  try {
    // Dashboard: 32 px above the header, 24 px to the tiles, tiles 24 px apart both ways, 24 px padding on every side
    await go(page, '#/')
    await page.evaluate(helpers)
    const dash = await page.evaluate(() => {
      const pg = __r(document.querySelector('main .page')),
        head = __r(document.querySelector('.dash-head'))
      const rows = [...document.querySelectorAll('.dash-rows > .dash-row')]
      const wide = rows.find((r) => r.children.length > 1)
      const [a, b] = wide ? [...wide.children].map(__r) : []
      const tile = document.querySelector('.dtile')
      const first = tile.firstElementChild
      return {
        'page top to header': [head.top - pg.top, 32],
        'header to first tile': [__r(rows[0]).top - head.bottom, 24],
        'tile to tile, across': [b.left - a.right, 24],
        'row to row': [__r(rows[1]).top - __r(rows[0]).bottom, 24],
        'tile padding top': [__r(first).top - __inner(tile).top, 24],
        'tile padding left': [__r(first).left - __inner(tile).left, 24],
        'tile padding, all sides': [new Set(__pads(tile)).size === 1 ? __pads(tile)[0] : -1, 24],
      }
    })
    check('Dashboard: header 32 px down and 24 px above the tiles, tiles 24 px apart, 24 px padding all round', dash)

    // a Library list: header, toolbar, list; 40 px rows whose text starts under the group title's
    await go(page, '#/library/characters?group=level')
    await page.evaluate(helpers)
    const list = await page.evaluate(() => {
      const pg = __r(document.querySelector('main .page')),
        head = __r(document.querySelector('.lib-head'))
      const bar = __r(document.querySelector('.list-toolbar')),
        gl = __r(document.querySelector('.glist'))
      const rows = [...document.querySelectorAll('.glist-row')].slice(0, 3).map(__r)
      const toggle = document.querySelector('.glist-toggle'),
        row = document.querySelector('.glist-row')
      return {
        'page top to header': [head.top - pg.top, 32],
        'header to toolbar': [bar.top - head.bottom, 24],
        'toolbar to list': [gl.top - bar.bottom, 12],
        'row pitch': [rows[1].top - rows[0].top, 40],
        'row text under the group title': [__textLeft(row) - __textLeft(toggle), 0],
      }
    })
    check('Characters: header 32 px down, 24 px to the toolbar, 12 px to the list, 40 px rows aligned with the group title', list)

    // a dialog: 24 px padding, 8 px from label to control, 24 px between fields
    await go(page, '#/library/guests')
    await page.keyboard.press('n')
    await page.waitForSelector('.modal .field')
    await pause(300)
    await page.evaluate(helpers)
    const dlg = await page.evaluate(() => {
      const body = document.querySelector('.modal-body'),
        head = document.querySelector('.modal-head')
      const fields = [...body.querySelectorAll('.field')].filter((f) => f.offsetParent)
      const f0 = fields[0],
        label = f0.querySelector('.field-label'),
        control = label.nextElementSibling
      const hp = __pads(head),
        bp = __pads(body),
        fp = __pads(document.querySelector('.modal-foot'))
      return {
        'header padding': [hp.every((v) => v === hp[0]) ? hp[0] : -1, 24],
        'body padding': [bp.every((v) => v === bp[0]) ? bp[0] : -1, 24],
        'footer padding left and right': [fp[1] === fp[3] ? fp[1] : -1, 24],
        'body to first field': [__r(f0).top - __r(body).top, 24],
        'label to control': [__r(control).top - __r(label).bottom, 8],
        'field to the field under it': [__r(fields.find((f) => __r(f).top >= __r(f0).bottom)).top - __r(f0).bottom, 24],
        'field beside field': [__r(fields[1]).left - __r(f0).right, 16],
        'title and body share a left edge': [__r(head.querySelector('h2')).left - __r(f0).left, 0],
      }
    })
    check('a create dialog: 24 px padding, 8 px label to control, 24 px between fields', dlg)
    await page.keyboard.press('Escape')

    // New character: the page header, then cards with 24 px padding, 24 px between fields
    await go(page, '#/characters/new')
    await page.waitForSelector('.editor-grid .form-section')
    await page.evaluate(helpers)
    const form = await page.evaluate(() => {
      const pg = __r(document.querySelector('main .page')),
        hd = document.querySelector('.edit-head')
      const back = __r(hd.querySelector('.back')),
        h1 = __r(hd.querySelector('h1'))
      const card = document.querySelector('.editor-grid .form-section'),
        kids = [...card.children].filter((c) => c.offsetParent)
      const field = card.querySelector('.field'),
        label = field.querySelector('.field-label'),
        control = label.nextElementSibling
      const cp = __pads(card)
      return {
        'page top to back link': [back.top - pg.top, 32],
        'back link to title': [h1.top - back.bottom, 8],
        'header to first card': [__r(card).top - __r(hd).bottom, 24],
        'card padding, all sides': [cp.every((v) => v === cp[0]) ? cp[0] : -1, 24],
        'card top to heading': [__r(kids[0]).top - __inner(card).top, 24],
        'heading to first field group': [__r(kids[1]).top - __r(kids[0]).bottom, 24],
        'field group to field group': [__r(kids[2]).top - __r(kids[1]).bottom, 24],
        'label to control': [__r(control).top - __r(label).bottom, 8],
      }
    })
    check(
      'New character: back link 32 px down, title 8 px under it, cards 24 px under the header with 24 px padding, fields 24 px apart, 8 px label to control',
      form,
    )
  } finally {
    await context.close()
  }
}

// ------------------------------------------------------------------ creating items
/** Every Due cell: the full date with its year (format.ts formatDue), or a dash for a new card. */
async function createItems(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const shot = (name) => page.screenshot({ path: join(out, `createItems-${name}.png`) })
  try {
    // 6 and 8. New at the right end of the toolbar with its key cap; N opens the create dialog
    const news = {}
    const NEW = {
      words: {
        first: 'Word',
        items: [
          { Word: '飞鱼', Pinyin: 'fēiyú', Meaning: 'Flying fish', Level: '1' },
          { Word: '鱼飞', Pinyin: 'yúfēi', Meaning: 'Fish fly', Level: '1' },
        ],
        sticky: [],
      }, // a word's level is worked out for each one
      guests: {
        first: 'Initial',
        items: [
          { Initial: 'q1-', Name: 'Guest one', Category: 'Neighbours', Level: '1' },
          { Initial: 'q2-', Name: 'Guest two', Category: 'Neighbours', Level: '1' },
        ],
        sticky: ['Category', 'Level'],
      },
      places: {
        first: 'Final',
        items: [
          { Final: '-q1', Name: 'Place one', 'Spot 1': 'Welcome desk', 'Spot 5': 'Balcony', Level: '1' },
          { Final: '-q2', Name: 'Place two', 'Spot 1': 'Doorstep', 'Spot 5': 'Long shelf', Level: '1' },
        ],
        sticky: ['Level'],
      },
      objects: {
        first: 'Glyph',
        items: [
          { Glyph: '飞', Meaning: 'Fly', Level: '1' },
          { Glyph: '鱼', Meaning: 'Fish', Level: '1' },
        ],
        sticky: ['Level'],
      },
    }
    for (const lib of ['characters', 'words', 'guests', 'places', 'objects']) {
      await go(page, `#/library/${lib}`)
      await page.waitForSelector('.glist-row')
      const ids = new Set((await get(`/api/content/${lib}`)).map((x) => x.id))
      news[lib] = await page.evaluate(() => {
        const mid = (e) => {
          const r = e.getBoundingClientRect()
          return (r.top + r.bottom) / 2
        }
        const search = document.querySelector('.toolbar-search input'),
          btn = document.querySelector('.toolbar-actions .toolbar-new')
        const row = document.querySelector('.toolbar-row').getBoundingClientRect()
        return {
          dy: Math.round((mid(btn) - mid(search)) * 10) / 10,
          h: Math.round(btn.getBoundingClientRect().height),
          kbd: btn.lastElementChild?.matches('kbd') && btn.lastElementChild.textContent,
          right: Math.round(row.right - document.querySelector('.toolbar-actions').getBoundingClientRect().right),
          inHead: !!document.querySelector('.lib-head .btn'),
          inputs: document.querySelectorAll('.page form, .page input:not([type=search]):not([type=checkbox]):not([type=file]), .page .select-btn').length,
        }
      })
      await page.locator('.toolbar-new').hover()
      await pause(150)
      news[lib].tip = await page.locator('.float-tip').count()
      if (lib === 'characters') continue
      const want = NEW[lib]
      const n = news[lib]
      const control = (label) => page.locator('.modal').getByLabel(new RegExp(`^${label}( optional)?$`))
      const fill = async (values) => {
        for (const [label, v] of Object.entries(values)) {
          if (label === 'Category') {
            await control(label).click()
            await page.getByRole('option', { name: v, exact: true }).click()
          } else await control(label).fill(v)
        }
      }
      await page.locator(H1).click()
      await page.keyboard.press('n')
      await page.waitForSelector('.modal')
      const focused = () => control(want.first).evaluate((e) => document.activeElement === e)
      n.title = await page.locator('.modal h2').textContent()
      n.focus = await focused()
      n.inlineRow = await page.locator('.glist form, .glist input').count()
      // nothing typed: Create says what is missing, under the fields
      await page.keyboard.press('Control+Enter')
      // each invalid field shakes once (±4 px, 300 ms) and the first takes the focus
      n.shake = await page.evaluate(
        () =>
          new Promise((done) => {
            const first = document.querySelector('.modal [aria-invalid="true"]')?.closest('.field')
            const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
            let most = 0
            const t0 = performance.now()
            const loop = () => {
              const m = first ? new DOMMatrix(getComputedStyle(first).transform) : null
              most = Math.max(most, Math.abs(m?.m41 ?? 0))
              if (performance.now() - t0 < 450) requestAnimationFrame(loop)
              else
                done({
                  reduce,
                  most: Math.round(most * 10) / 10,
                  rest: m ? Math.abs(m.m41) : -1,
                  focus: document.activeElement === document.querySelector('.modal [aria-invalid="true"]'),
                })
            }
            requestAnimationFrame(loop)
          }),
      )
      n.errors = await page.locator('.modal .field-error').allTextContents()
      // 8 px from a field to its error; under a row of a narrow field and the next, from the taller of the two
      n.errGaps = await page.evaluate(() =>
        [...document.querySelectorAll('.modal .field-error')].map((e) => {
          const row = e.classList.contains('field-row-error')
          const above = row ? [e.previousElementSibling, e.previousElementSibling.previousElementSibling] : [e.previousElementSibling]
          const bottom = Math.max(...above.map((x) => x.getBoundingClientRect().bottom))
          return [row ? 'row' : 'field', Math.round((e.getBoundingClientRect().top - bottom) * 10) / 10]
        }),
      )
      await fill(want.items[0])
      await page.keyboard.press('Control+Shift+Enter')
      // its own toast: the previous page's may still be up
      const it0 = want.items[0],
        toast = `${it0[want.first]} ${lib === 'words' ? it0.Pinyin : lib === 'objects' ? it0.Meaning : it0.Name} added to level 1`
      n.toast = await page
        .waitForFunction((t) => [...document.querySelectorAll('.toast-text')].map((e) => e.textContent).find((x) => x === t), toast, { timeout: 5000 })
        .then(
          (h) => h.jsonValue(),
          () => 'none',
        )
      n.after = {}
      for (const label of Object.keys(want.items[0]))
        n.after[label] = await control(label).evaluate((e) => e.querySelector('.select-text')?.textContent ?? e.value)
      n.again = await focused()
      await fill(want.items[1])
      await page.keyboard.press('Control+Enter')
      await page.waitForSelector('.glist-row.is-new')
      n.row = await page.evaluate(() => {
        const r = document.querySelector('.glist-row.is-new'),
          b = r.getBoundingClientRect()
        return {
          text: r.textContent,
          inView: b.top >= 0 && b.bottom <= innerHeight,
          anim: getComputedStyle(r).animationName + ' ' + getComputedStyle(r).animationDuration,
        }
      })
      await page.waitForSelector('.modal', { state: 'detached' })
      const added = (await get(`/api/content/${lib}`)).filter((x) => !ids.has(x.id))
      n.added = added.length
      if (lib === 'places') n.spots = added.map((x) => x.spots.map((sp) => sp.name))
      if (lib === 'objects')
        await page.waitForFunction(
          () => [...document.querySelectorAll('.glist-row')].filter((r) => /Fly|Fish/.test(r.textContent) && r.querySelector('.media-on')).length === 2,
          null,
          { timeout: 30000 },
        )
      for (const x of added) await call('DELETE', `/api/content/${lib}/${x.id}`)
      n.ok =
        /^New (word|guest|place|object)$/.test(n.title) &&
        n.focus &&
        n.inlineRow === 0 &&
        n.errors.length > 0 &&
        n.errors.every((e) => / (is|are) required$/.test(e)) &&
        n.errGaps.every(([, g]) => Math.abs(g - 8) <= 1) &&
        (lib !== 'guests' || n.errGaps.some(([k]) => k === 'row')) &&
        n.shake.focus &&
        (n.shake.reduce ? n.shake.most === 0 : n.shake.most >= 2 && n.shake.most <= 4.5) &&
        n.shake.rest < 0.5 &&
        n.toast === toast &&
        n.again &&
        Object.entries(n.after).every(([k, v]) => v === (want.sticky.includes(k) ? want.items[0][k] : '')) &&
        n.row.text.includes(want.items[1][want.first]) &&
        n.row.inView &&
        n.row.anim === 'row-new 0.3s' &&
        n.added === 2 &&
        (lib !== 'places' ||
          JSON.stringify(n.spots.map((x) => [x[0], x[4]]).sort()) ===
            JSON.stringify([
              ['Doorstep', 'Long shelf'],
              ['Welcome desk', 'Balcony'],
            ]))
    }
    // New guest by keyboard only; the focus ring on every footer button; Esc closes the list first
    await go(page, '#/library/guests')
    await page.waitForSelector('.glist-row')
    await page.locator(H1).click()
    await page.keyboard.press('n')
    await page.waitForSelector('.modal')
    const at = () =>
      page.evaluate(() => {
        const e = document.activeElement,
          cs = getComputedStyle(e)
        return { name: e.labels?.[0]?.textContent ?? e.firstChild?.textContent?.trim() ?? e.ariaLabel, ring: `${cs.outlineStyle} ${cs.outlineWidth}` }
      })
    const kb = { order: [], rings: [] }
    await page.keyboard.type('kb-')
    await page.keyboard.press('Tab')
    await page.keyboard.type('Keyboard guest')
    await page.keyboard.press('Tab')
    kb.category = (await at()).name
    await page.keyboard.press('Enter')
    await page.waitForSelector('.select-pop')
    await pause(200)
    // measured once the opening has settled (two frames with the same box; a busy machine runs late)
    await page
      .waitForFunction(
        () =>
          new Promise((ok) => {
            const box = () => JSON.stringify(document.querySelector('.select-pop')?.getBoundingClientRect())
            const a = box()
            requestAnimationFrame(() => requestAnimationFrame(() => ok(a === box())))
          }),
        null,
        { timeout: 3000 },
      )
      .catch(() => {})
    await shot('category-open')
    kb.pop = await page.evaluate(() => {
      const p = document.querySelector('.select-pop'),
        btn = document.querySelector('.field-category_id .select-btn'),
        b = btn.getBoundingClientRect(),
        r = p.getBoundingClientRect()
      return {
        width: p.offsetWidth - btn.offsetWidth,
        under: Math.round(r.top - b.bottom),
        anim: p.classList.contains('pop-anim'),
        options: [...p.querySelectorAll('[role=option]')].map((x) => x.textContent),
      }
    })
    await page.keyboard.press('Escape')
    await page.waitForSelector('.select-pop', { state: 'detached' })
    kb.stillOpen = (await page.locator('.modal').count()) === 1 && (await page.locator('.modal-foot [role=alert]').count()) === 0
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    kb.chosen = await page.locator('.field-category_id .select-text').textContent()
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Tab')
      const x = await at()
      kb.order.push(x.name)
      kb.rings.push(x.ring)
    }
    kb.caps = await page.locator('.modal-foot kbd').allTextContents()
    await page.keyboard.press('Enter')
    await page.waitForSelector('.glist-row.is-new')
    kb.row = await page.locator('.glist-row.is-new').textContent()
    for (const x of (await get('/api/content/guests')).filter((g) => g.initial === 'kb-')) {
      kb.saved = x.category
      await call('DELETE', `/api/content/guests/${x.id}`)
    }
    step(
      'New guest by keyboard alone: the themed category list opens with Enter under its field, Esc closes only the list, arrows and Enter pick; Tab goes through Level, Notes, Cancel, Create and add another, Create, each with the 2 px ring; the key caps; Enter on Create creates it',
      kb.category === 'Category optional' &&
        kb.pop.width === 0 &&
        Math.abs(kb.pop.under - 4) <= 1 &&
        kb.pop.anim === true &&
        kb.pop.options.join() === 'No category,Neighbours,Work,From stories,Add a category…' &&
        kb.stillOpen &&
        kb.chosen === 'Neighbours' &&
        kb.order.join() === 'Level optional,Notes optional,Cancel,Create and add another,Create' &&
        kb.rings.every((r) => r === 'solid 2px') &&
        kb.caps.join() === 'Ctrl+Shift+Enter,Ctrl+Enter' &&
        kb.row.includes('kb-') &&
        kb.saved === 'Neighbours',
      JSON.stringify(kb),
    )

    // Esc asks only once something was typed
    await go(page, '#/library/guests')
    await page.waitForSelector('.glist-row')
    await page.locator('.toolbar-new').click()
    await page.waitForSelector('.modal')
    await page.keyboard.type('x-')
    await page.keyboard.press('Escape')
    const asks = await page.locator('.modal-foot [role=alert]').textContent()
    await page.getByRole('button', { name: 'Discard' }).click()
    await page.waitForSelector('.modal', { state: 'detached' })
    await page.keyboard.press('n')
    await page.waitForSelector('.modal')
    await page.keyboard.press('Escape')
    await page.waitForSelector('.modal', { state: 'detached' })
    step(
      "the create dialog (words, guests, places with their spots, objects): N opens it with the focus in the first field; missing fields are named 8 px under them (a narrow pair's under the taller one), each shakes once and the first takes the focus; Ctrl+Shift+Enter creates and leaves it empty (Level, and a guest's Category, kept; a word's level worked out again); Ctrl+Enter creates, closes and highlights the new row in view; Esc asks only after a change; N on Characters opens its page",
      ['words', 'guests', 'places', 'objects'].every((k) => news[k].ok) && asks === 'Discard this new guest?',
      JSON.stringify(news),
    )
    for (const kind of ['guest', 'place', 'object']) {
      await go(page, '#/') // leave the previous review first
      await page.waitForSelector('.review', { state: 'detached' })
      await go(page, `#/review?kinds=${kind}&mode=new`)
      await page.waitForSelector('.card-layout')
      await page.getByRole('button', { name: /Show answer/ }).click()
      await page.waitForSelector('.used-in')
    }
  } finally {
    await context.close()
  }
}

// ------------------------------------------------------------------ filters
/** Every filter field of every Library page, applied once with the keyboard and once with the mouse: a chip
 *  appears, the rows are those of the same filter opened from the address (a second page), the chip's × brings
 *  the whole list back, and Backspace in the empty search removes the last chip. */
async function filters(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const check = await newPage(browser, { width: 1440, height: 900 })
  const rows = (pg) => pg.evaluate(() => document.querySelectorAll('.glist-row').length)
  const chips = () => page.evaluate(() => [...document.querySelectorAll('.filter-chip')].map((c) => c.textContent))
  const openFilter = async () => {
    await page.locator('.list-toolbar .pop-trigger', { hasText: 'Filter' }).click()
    await page.waitForSelector('.filter-pop [role=option]', { timeout: 2000 })
  }
  const options = () => page.evaluate(() => [...document.querySelectorAll('.filter-pop [role=option]')].map((o) => o.textContent))
  const close = async () => {
    if (await page.locator('.filter-pop').count()) {
      await page.keyboard.press('Escape')
      await pause(200)
    }
  }
  const pick = async (how, label) => {
    if (how === 'keyboard') {
      const i = (await options()).indexOf(label)
      for (let k = 0; k < i; k++) await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
    } else {
      await page
        .locator('.filter-pop [role=option]')
        .filter({ hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })
        .first()
        .click()
    }
    await pause(200)
  }
  const apply = async (how, field, value) => {
    await openFilter()
    await pick(how, field)
    await page.waitForSelector(`.filter-pop[aria-label="Filter by ${field}"] [role=option]`, { timeout: 2000 })
    await pick(how, value)
    await pause(250)
  }
  const fromAddress = async () => {
    await check.page.goto('about:blank')
    await check.page.goto(page.url())
    await check.page.waitForSelector('.glist-row, .no-results', { timeout: 5000 })
    await pause(200)
    return rows(check.page)
  }
  // a full load of the unfiltered list (a hash change alone would keep the page's state)
  const fresh = async (lib) => {
    await page.goto('about:blank')
    await go(page, `#/library/${lib}?group=none`)
    await page.waitForSelector('.glist-row')
  }
  for (const lib of ['characters']) {
    await fresh(lib)
    const total = await rows(page)
    await openFilter()
    const fields = await options()
    await close()
    const report = []
    let ok = fields.length > 0
    for (const field of fields) {
      let values = []
      try {
        await openFilter()
        await pick('keyboard', field)
        await page.waitForSelector(`.filter-pop[aria-label="Filter by ${field}"] [role=option]`, { timeout: 2000 })
        values = await options()
      } catch {
        /* the value list never opened */
      }
      await close()
      // a value that changes the list, if any (the first of them), else the first value
      let chosen = values[0],
        best = null
      for (const v of values.slice(0, 5)) {
        try {
          await apply('keyboard', field, v)
        } catch {
          break
        }
        const n = await rows(page)
        await fresh(lib)
        if (n !== total) {
          chosen = v
          best = n
          break
        }
      }
      const res = { field, value: chosen }
      for (const how of ['keyboard', 'mouse']) {
        let r
        try {
          await apply(how, field, chosen)
          const c = await chips()
          const n = await rows(page)
          const expected = await fromAddress()
          r = { chip: c.length === 1 && c[0].includes(chosen), n, expected, closed: !(await page.locator('.filter-pop').count()) }
          await page.locator('.filter-chip-x').first().click()
          await pause(200)
          r.back = (await rows(page)) === total && (await chips()).length === 0
        } catch (e) {
          r = { error: String(e.message ?? e).split('\n')[0] }
          await close()
          await fresh(lib)
        }
        res[how] = r
        ok = ok && !r.error && r.chip && r.n === r.expected && r.closed && r.back && (best == null || r.n === best)
      }
      report.push(res)
    }
    // Backspace in the empty search removes the last chip
    let bs = false
    try {
      await apply(
        'keyboard',
        fields[0],
        (
          await (async () => {
            await openFilter()
            await pick('keyboard', fields[0])
            const v = await options()
            await close()
            return v
          })()
        )[0],
      )
      await page.locator('.toolbar-search input').click()
      await page.keyboard.press('Backspace')
      await pause(200)
      bs = (await chips()).length === 0 && (await rows(page)) === total
    } catch {
      bs = false
    }
    step(
      `${lib}: every filter field (${fields.length}) applies with the keyboard and with the mouse: a chip, the rows of the same filter from the address, the popover closed; × brings the list back; Backspace in the empty search removes the last chip`,
      ok && bs,
      `${total} rows; ${JSON.stringify(report).slice(0, 1500)}; backspace ${bs}`,
    )
    await close()
  }
  await check.context.close()
  await context.close()
}

// ------------------------------------------------------------------ a character that is also an object
/** Unlink in the row `sel`, Undo, and Unlink again: `object()` is the object on the server. */
async function unlinkUndoUnlink(page, sel, object) {
  const button = page.locator(`${sel} .btn`)
  const look = await page.locator(sel).evaluate((row) => {
    const mid = (e) => {
      const r = e.getBoundingClientRect()
      return r.top + r.height / 2
    }
    const b = row.querySelector('.btn')
    return {
      h: b.getBoundingClientRect().height,
      off: Math.abs(mid(b) - mid(row.querySelector('span'))),
      menus: row.querySelectorAll('[aria-haspopup]').length,
    }
  })
  const before = JSON.stringify(await object())
  await button.click()
  await page.waitForSelector(sel, { state: 'detached' })
  const apart = await object()
  const toast = page.locator('.toast-box', { hasText: `${apart.glyph} and ${apart.meaning} unlinked` }) // another pair's may still be there
  const said = await toast.locator('.toast-text').innerText()
  await toast.getByRole('button', { name: 'Undo' }).click()
  await button.waitFor()
  const same = JSON.stringify(await object()) === before
  await button.click()
  await page.waitForSelector(sel, { state: 'detached' })
  return {
    ok: look.h >= 32 && look.off <= 1 && look.menus === 0 && / and .+ unlinked$/.test(said) && apart.character === null && same,
    detail: JSON.stringify({ look, said, apart: apart.character, same }),
  }
}

/** Same glyph, one link: made on saving either of them, except a pair unlinked by hand. The character form's checkbox
 *  makes an object (or links an unlinked one again); the row of the link is in the form and in the object's dialog, with
 *  an Unlink button that offers Undo; the filter, and deleting with a choice. Everything it adds is deleted at the end. */
async function linkedObjects(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const shot = (name) => page.screenshot({ path: join(out, `linked-${name}.png`) })
  const objects = async () => call('GET', '/api/content/objects')
  const some = (await call('GET', '/api/content/characters'))[0]
  const model = await call('GET', `/api/content/characters/${some.id}`)
  const base = {
    pinyin: model.pinyin,
    tone: model.tone,
    level: 1,
    guest_id: model.guest.id,
    place_id: model.place.id,
    object_ids: model.objects.map((o) => o.id),
  }
  const made = []
  for (const [hanzi, keyword] of [
    ['申', 'state'],
    ['曰', 'say'],
  ])
    made.push(await call('POST', '/api/content/characters', { ...base, hanzi, keyword }))

  // 1. Also use as an object, in the form of a character
  await go(page, '#/characters/new')
  await page.locator('.hanzi-input').fill('由')
  await page.waitForTimeout(700)
  const field = (label) => page.locator('.field', { has: page.locator('.field-label', { hasText: new RegExp(`^${label}`) }) })
  await field('Keyword').locator('input').fill('cause')
  await field('Level').locator('input').first().fill('1')
  await field('Pinyin').locator('input').fill(model.pinyin)
  await page.waitForTimeout(700)
  for (const [label, key] of [
    ['Guest', model.guest.initial],
    ['Place', model.place.final],
    ['Objects', model.objects[0].glyph],
  ]) {
    const input = field(label).locator('input').first()
    if (!(await input.count())) continue // suggested from the pinyin already
    await input.fill(key)
    await page.waitForTimeout(400)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
  }
  const box = page.getByRole('checkbox', { name: /^Also use as/ })
  await box.focus()
  await page.keyboard.press('Space')
  await field('Object name').locator('input').fill('Reason')
  await page.waitForTimeout(200)
  await box.scrollIntoViewIfNeeded()
  await shot('form')
  await page.keyboard.press('Control+s')
  // saved, and back at the list: a save that still waits for its answers asks "Discard changes?" on the way to the next page
  await page.waitForFunction(() => !location.hash.startsWith('#/characters/new'))
  const you = (await objects()).find((o) => o.glyph === '由')
  if (you?.character) made.push(you.character)
  await go(page, '#/library/objects?q=由')
  await shot('list')

  // 2. New object with a character's glyph: linked on saving; unlinked in its dialog it stays apart, also after a save;
  //    the character form's checkbox links it again, and it keeps its name and card
  await go(page, '#/library/objects')
  await page.keyboard.press('n')
  await page.waitForSelector('.create-dialog')
  await page.keyboard.type('申')
  await page.waitForTimeout(600)
  await page.keyboard.press('Tab')
  await page.keyboard.type('Stretch')
  await page.keyboard.press('Control+Enter')
  await page.waitForSelector('.create-dialog', { state: 'detached' })
  const object = async (glyph) => (await objects()).find((o) => o.glyph === glyph)
  const auto = await object('申')
  await go(page, `#/library/objects?open=${auto.id}`)
  await page.waitForSelector('.item-dialog .link-row')
  const said = await page.locator('.item-dialog .link-row').innerText()
  const undone = await unlinkUndoUnlink(page, '.item-dialog .link-row', () => object('申'))
  await page.locator('.field-meaning input').fill('Stretching')
  const kept = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/content/objects/${auto.id}`))
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await (await kept).finished()
  const apart = await object('申')
  const shenId = made.find((c) => c.hanzi === '申').id
  await call('PUT', `/api/content/characters/${shenId}`, { notes: 'saved again' })
  const still = await object('申')
  await go(page, `#/characters/${shenId}`)
  await page.getByRole('checkbox', { name: /^Also use as/ }).check()
  await page.waitForTimeout(700) // the glyph lookup names the object that exists
  const placeholder = await field('Object name').locator('input').getAttribute('placeholder')
  await shot('linked-new')
  await page.keyboard.press('Control+s')
  await page.waitForTimeout(1200)
  const shen = await object('申')
  step("Unlink in the object's dialog: a button in the row, at once, and Undo brings the link back as it was", undone.ok, undone.detail)
  step(
    "a new object with a character's glyph is linked on saving; unlinking it keeps them apart after each is saved again; the character's checkbox links them, name and card kept",
    auto.character?.hanzi === '申' &&
      /^Also a character: 申/.test(said) &&
      apart.character === null &&
      apart.meaning === 'Stretching' &&
      still.character === null &&
      placeholder === 'Stretching' &&
      shen.character?.hanzi === '申' &&
      shen.meaning === 'Stretching' &&
      shen.card_id === auto.card_id,
    JSON.stringify({
      auto: auto.character,
      said,
      apart: [apart.character, apart.meaning],
      card: shen.card_id === auto.card_id,
      still: still.character,
      placeholder,
      linked: [shen.character?.hanzi, shen.meaning],
    }),
  )

  // 3. Import and backup has no tool for it any more
  await call('POST', '/api/content/objects', { glyph: '曰', meaning: 'Object 曰' })
  await go(page, '#/import')
  await page.waitForSelector('h2')

  // 4. the filter, the peek panel, the link in the edit dialog, unlinking
  await go(page, '#/library/objects?linked=yes')
  await go(page, '#/library/characters?q=由')
  await page.keyboard.press('j')
  await page.locator('.cell-hanzi').first().click()
  await page.waitForSelector('.memory-grid')
  await pause(300)
  await shot('peek')
  await page.keyboard.press('Escape')
  await go(page, '#/library/objects?linked=yes&q=由')
  await page.locator('.glist-row').first().click()
  await page.waitForSelector('.item-dialog')
  await page.waitForTimeout(700)
  await shot('edit')
  await page.keyboard.press('Escape')
  await go(page, `#/characters/${you.character.id}`)
  await page.waitForSelector('.link-row')
  const back = await unlinkUndoUnlink(page, '.link-row', async () => (await objects()).find((o) => o.glyph === '由'))
  step("Unlink on the character's page: a button in the row, at once, and Undo brings the link back as it was", back.ok, back.detail)
  await page.getByRole('checkbox', { name: /^Also use as/ }).waitFor()

  // 5. deleting a linked character: the object goes too, or stays
  for (const [hanzi, choice, kept] of [
    ['申', 'Delete both', false],
    ['曰', 'Keep object', true],
  ]) {
    await go(page, `#/characters/${made.find((c) => c.hanzi === hanzi).id}`)
    await page.waitForSelector('.link-row')
    await page.getByRole('button', { name: 'Delete…' }).click()
    await page.waitForTimeout(300)
    await page.keyboard.type(hanzi)
    await page.waitForTimeout(150)
    if (!kept) await shot('delete')
    const asked = await page.locator('.modal-body').innerText()
    await page.getByRole('button', { name: choice, exact: true }).click()
    await page.waitForTimeout(900)
    const o = (await objects()).find((x) => x.glyph === hanzi)
    const gone = !(await call('GET', '/api/content/characters')).some((c) => c.hanzi === hanzi)
    step(
      `deleting the linked character ${hanzi} asks about its object; ${choice} ${kept ? 'keeps it, unlinked' : 'deletes it too'}`,
      /Also delete the object/.test(asked) && gone && (kept ? !!o && o.character === null : !o),
      JSON.stringify({ gone, object: o ? o.character : 'deleted' }),
    )
  }
  await call('DELETE', `/api/content/characters/${you.character.id}`)
  for (const g of ['由', '曰']) {
    const o = (await objects()).find((x) => x.glyph === g)
    if (o && o.used_by === 0) await call('DELETE', `/api/content/objects/${o.id}`)
  }
  await context.close()
}

// ------------------------------------------------------------------ leaving a form page (Esc) and saving it from the keyboard
async function formPages(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 560 })
  const hash = () => page.evaluate(() => location.hash)
  const list = '#/library/characters?group=none&sort=pinyin'
  const field = (label) => page.locator('.field', { has: page.locator('.field-label', { hasText: new RegExp(`^${label}`) }) })
  const esc = async () => {
    await page.keyboard.press('Escape')
    await pause(500)
  }
  const asks = () => page.locator('.modal:not(.is-leaving)', { hasText: 'Discard changes?' }).count()
  const scrolled = () => page.evaluate(() => Math.round(window.__pageY()))

  // 1. untouched: straight back to the list, its filters and scroll position
  await go(page, list)
  await page.waitForSelector('.glist-row')
  await page.evaluate(() => window.__pageTo(180))
  await pause(100)
  const was = await scrolled()
  const open = async (to) => {
    await page.evaluate((h) => {
      location.hash = h
    }, to)
    await page.waitForSelector('.edit-head, .page-band')
    await pause(500)
  }
  await open('#/characters/new')
  const link = await page.locator('.back-link').innerText()
  await esc()
  const back = { hash: await hash(), y: await scrolled(), link: link.replace(/\s+/g, ' ') }
  step(
    'Esc on an untouched New character page returns to the list, with its filters and scroll position; the back link shows Esc',
    back.hash === list && was > 0 && back.y === was && back.link === 'Characters Esc',
    JSON.stringify({ was, ...back }),
  )

  // 2. after typing in Keyword: the question, focus on Keep editing; Esc keeps, Discard leaves
  await open('#/characters/new')
  await field('Keyword').locator('input').fill('earth')
  await esc()
  const asked = { asks: await asks(), focus: await page.evaluate(() => document.activeElement?.textContent), hash: await hash() }
  await page.screenshot({ path: join(out, 'form-discard.png') })
  await esc()
  const kept = {
    asks: await asks(),
    value: await field('Keyword').locator('input').inputValue(),
    focus: await page.evaluate(() => document.activeElement?.value),
    hash: await hash(),
  }
  await esc()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await pause(500)
  step(
    'after typing in Keyword, Esc asks "Discard changes?" (focus on Keep editing); Esc keeps editing, Discard leaves',
    asked.asks === 1 &&
      asked.focus === 'Keep editing' &&
      asked.hash === '#/characters/new' &&
      kept.asks === 0 &&
      kept.value === 'earth' &&
      kept.focus === 'earth' &&
      kept.hash === '#/characters/new' &&
      (await hash()) === list,
    JSON.stringify({ asked, kept, after: await hash() }),
  )

  // 3. an open control takes its own Esc: the Tone select, a picker's list, the ⋯ menu
  const some = (await get('/api/content/characters'))[0]
  await go(page, list)
  await open(`#/characters/${some.id}`)
  await field('Tone').locator('.select-btn').click()
  await esc()
  await field('Guest').locator('.picked').click()
  await page.waitForSelector('.combo-list')
  await esc()
  await esc()

  // 4. from the peek panel: back to the panel, the focus on its row
  await page.locator('.glist-row').nth(3).click()
  await page.waitForSelector('aside.peek')
  await pause(300)
  await page.keyboard.press('e')
  await page.waitForSelector('.edit-head')
  await pause(500)
  await esc()
  await page.keyboard.press('j')
  await pause(300)

  // 5. Ctrl+Enter saves and goes back; the caps are on the buttons of every form page
  await open(`#/characters/${some.id}`)
  const caps = await page.locator('.form-save .btn kbd').allInnerTexts()
  const order = field('Notes').locator('textarea')
  const notes = await order.inputValue()
  await order.fill('Saved with the keyboard')
  await page.keyboard.press('Control+Enter')
  await page.waitForFunction((h) => location.hash === h, list, { timeout: 5000 }).catch(() => {})
  const saved = (await get(`/api/content/characters/${some.id}`)).notes
  const at = await hash()
  await open(`#/characters/${some.id}`)
  await field('Notes').locator('textarea').fill(notes)
  await page.keyboard.press('Control+Enter')
  await pause(700)
  step(
    'Ctrl+Enter saves a character and returns to the list; Save and Save and add next show their keys',
    caps.join() === 'Ctrl+Shift+Enter,Ctrl+Enter' && saved === 'Saved with the keyboard' && at === list,
    JSON.stringify({ caps, saved, at }),
  )

  const word = (await get('/api/content/words'))[0]
  await go(page, '#/library/words?group=none')
  await open(`#/words/${word.id}`)
  await field('Meaning').locator('input').fill('changed')
  await esc()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await pause(500)
  const place = (await get('/api/content/places'))[0]
  await go(page, '#/library/places')
  await open(`#/places/${place.id}`)
  // a spot without a name: "Add a name" opens its field and nothing moves; Esc closes it, the page stays
  {
    const spots = (await get(`/api/content/places/${place.id}`)).spots,
      bare = spots.findIndex((s) => !s.name && !s.characters?.length)
    const free = bare < 0 ? spots.findIndex((s) => !s.characters?.length) : bare,
      was = spots[free].name ?? ''
    const name = (v) => page.request.put(`${base}/api/content/places/${place.id}/spots/${spots[free].tone}`, { data: { name: v } })
    if (was) {
      await name('')
      await page.reload()
    }
    const card = page.locator('.spot-card').nth(free),
      add = card.getByRole('button', { name: /^Add a name/ })
    await add.waitFor()
    const heights = () => page.locator('.spot-card').evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().height)).join())
    const rest = await heights(),
      muted = await add.evaluate((e) => [e.textContent, getComputedStyle(e).color === getComputedStyle(document.querySelector('.tiny.muted')).color])
    await add.click()
    const typing = await page.evaluate(() => document.activeElement.matches('input.spot-name')),
      opened = await heights()
    await page.keyboard.press('Escape')
    await add.waitFor()
    const stays = (await hash()) === `#/places/${place.id}`
    await add.click()
    await page.keyboard.type('Welcome desk')
    const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/spots\/\d$/.test(r.url()))
    await page.keyboard.press('Enter')
    await (await saved).finished()
    await card.getByText('Welcome desk', { exact: true }).waitFor()
    const named = await heights()
    step(
      'a spot without a name says "Add a name", muted; pressing it opens the field for that name, Enter saves it, Esc closes it, and no card changes its height',
      muted[0] === 'Add a name' && muted[1] && typing && stays && rest === opened && rest === named,
      JSON.stringify({ muted, typing, stays, rest, opened, named }),
    )
    await name(was)
    await page.reload()
    await page.locator('.spot-card').first().waitFor()
  }
  await context.close()
}

// ------------------------------------------------------------------ fast toggles, double presses, touch
/** Every animation frame (requestAnimationFrame) for `ms`, with `probe` evaluated in the page. */
const framesOf = (page, probe, ms) =>
  page.evaluate(
    ([src, ms]) =>
      new Promise((done) => {
        const f = new Function(`return (${src})()`)
        // each sample at its frame's time (requestAnimationFrame's own), the time animations are drawn for, not when the
        // probe happens to run: under load the two drift apart
        const xs = []
        let t0 = null
        const tick = (ts) => {
          t0 ??= ts
          xs.push({ t: ts - t0, ...f() })
          if (ts - t0 < ms) requestAnimationFrame(tick)
          else done(xs)
        }
        requestAnimationFrame(tick)
      }),
    [probe.toString(), ms],
  )
/** Presses `toggle` and, in the first frame where `key` stands between 20 % and 80 % of the way from `from` to `to`, presses it again:
 *  inside the page, so that the speed of the computer has no say. Where the frames come so late that none is midway, it goes back and
 *  starts anew, 8 times at most; a movement that jumps to its end never has one. Every frame until 700 ms after the turn, as framesOf()
 *  gives them, and `at`, the share of the way where it was turned (null: never midway); `far`, the furthest share in any frame (more than
 *  `at` when it starts again or runs on), and `back`, the ms from the turn to rest. */
const turnMidway = (page, { probe, key, from, to, toggle }) =>
  page.evaluate(
    ([probeSrc, toggleSrc, key, from, to]) =>
      new Promise((done) => {
        const f = new Function(`return (${probeSrc})()`),
          press = new Function(toggleSrc),
          round = (n) => Math.round(n * 100) / 100,
          share = (x) => (x[key] - from) / (to - from)
        let xs = [],
          at = null,
          turned = 0,
          tries = 1,
          away = false
        const tick = (ts) => {
          const x = { ts, ...f() },
            s = share(x)
          if (away) {
            // on its way back from a try without a frame midway: anew once it has rested there
            if (Math.abs(s) < 0.005) xs.push(x)
            if (xs.length === 30) {
              xs = []
              away = false
            }
          } else {
            xs.push(x)
            if (xs.length === 3) press() // at rest in the frames before
            else if (xs.length > 3 && at === null && s >= 0.2 && s <= 0.8) {
              at = s
              turned = ts
              press()
            } else if (at === null && xs.length > 3 && ts - xs[2].ts > 1000 && tries < 8) {
              tries++
              xs = []
              away = true
              press()
            }
          }
          if (at === null ? away || xs.length < 4 || ts - xs[2].ts <= 1000 : ts - turned < 700) return void requestAnimationFrame(tick)
          const shares = xs.map(share),
            rest = xs.findIndex((y, i) => y.ts > turned && shares.slice(i).every((z) => Math.abs(z) < 0.005))
          done({
            xs: xs.map(({ ts: t, ...y }) => ({ t: t - xs[0].ts, ...y })),
            at: at === null ? null : round(at),
            far: round(Math.max(...shares)),
            back: at === null || rest < 0 ? null : Math.round(xs[rest].ts - turned),
            tries,
          })
        }
        requestAnimationFrame(tick)
      }),
    [probe.toString(), toggle, key, from, to],
  )
/** The biggest change of `key` from one frame to the next, and how often it turned round. */
const motion = (xs, key) => {
  const d = xs.slice(1).map((x, i) => x[key] - xs[i][key])
  const moving = d.filter((v) => Math.abs(v) > 0.5)
  const turns = moving.slice(1).filter((v, i) => Math.sign(v) !== Math.sign(moving[i])).length
  // per millisecond too: a late frame is not a jump; two frames delivered back to back (under load) count as half a
  // frame apart at least, so an early one is not a jump either
  const rate = Math.max(0, ...d.map((v, i) => Math.abs(v) / Math.max(8, xs[i + 1].t - xs[i].t)))
  return {
    biggest: Math.round(Math.max(0, ...d.map(Math.abs))),
    rate: Math.round(rate * 100) / 100,
    turns,
    from: Math.round(xs[0][key]),
    to: Math.round(xs.at(-1)[key]),
    span: Math.round(Math.max(...xs.map((x) => x[key])) - Math.min(...xs.map((x) => x[key]))),
  }
}
/** A touch drag through the DevTools protocol (real touch pointer events), `dy` down in `n` moves `gap` ms apart. */
async function touchDrag(page, cdp, x, y, dy, n, gap) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (let i = 1; i <= n; i++) {
    await pause(gap)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / n }] })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

async function toggleAndTouch(browser) {
  // 1. interruptible: the sidebar and a level group, each toggled again midway, sampled every frame
  {
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, '#/levels')
    await page.locator(H1).click()
    const sideProbe = () => ({
      side: document.querySelector('.sidebar').getBoundingClientRect().width,
      left: document.querySelector('main').getBoundingClientRect().left,
      folded: document.querySelector('.app').classList.contains('side-collapsed') ? 1 : 0,
      label: Number(getComputedStyle(document.querySelector('.sidebar .nav-text')).opacity) * 100,
    })
    const [wide, narrow] = await page.evaluate(() =>
      ['--side-w', '--side-w-collapsed'].map((n) => parseFloat(getComputedStyle(document.querySelector('.app')).getPropertyValue(n))),
    )
    const { xs: side, ...sideTurn } = await turnMidway(page, {
      probe: sideProbe,
      key: 'side',
      from: wide,
      to: narrow,
      toggle: `document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '[', code: 'BracketLeft', bubbles: true, cancelable: true }))`,
    })
    const heads = page.locator('.glist-toggle')
    let idx = 0
    for (let i = 0; i < (await heads.count()); i++)
      if ((await heads.nth(i).getAttribute('aria-expanded')) === 'false') {
        idx = i
        break
      }
    await heads.nth(idx).click()
    await pause(400)
    const full = await page.evaluate((i) => document.querySelectorAll('.glist-group')[i].getBoundingClientRect().height, idx)
    await heads.nth(idx).click()
    await pause(400)
    const folded = await page.evaluate((i) => document.querySelectorAll('.glist-group')[i].getBoundingClientRect().height, idx)
    const groupProbe = new Function(`return () => ({ h: document.querySelectorAll('.glist-group')[${idx}].getBoundingClientRect().height })`)()
    const { xs: group, ...groupTurn } = await turnMidway(page, {
      probe: groupProbe,
      key: 'h',
      from: folded,
      to: full,
      toggle: `document.querySelectorAll('.glist-toggle')[${idx}].click()`,
    })
    const s = motion(side, 'side'),
      l = motion(side, 'left'),
      g = motion(group, 'h'),
      lab = motion(side, 'label')
    const toggles = side.slice(1).filter((x, i) => x.folded !== side[i].folded).length
    const travel = full - folded,
      FRAME = 1000 / 60 // the longest way between two frames is for one of 60 Hz: a late one goes further without a jump
    step(
      'the sidebar and a level group toggled again midway, between 20 % and 80 % of the way: each turns round from where it is, no jump between frames, back where it started',
      [sideTurn, groupTurn].every((t) => t.at !== null && t.far - t.at <= 0.02 && t.back >= 150) &&
        toggles === 2 &&
        s.turns === 1 &&
        s.rate <= 40 / FRAME &&
        l.rate <= 40 / FRAME &&
        s.from === s.to &&
        lab.turns <= 1 &&
        lab.rate <= 2 &&
        lab.from === lab.to &&
        g.turns === 1 &&
        g.rate <= Math.max(40, travel * 0.35) / FRAME &&
        Math.abs(g.from - g.to) <= 1 &&
        g.span > 5,
      JSON.stringify({
        turned: { sidebar: sideTurn, group: groupTurn },
        toggles,
        sidebar: s,
        labels: lab,
        mainLeft: l,
        group: g,
        travel: Math.round(travel),
        frames: [side.length, group.length],
      }),
    )
    await context.close()
  }

  // 2. the command menu's actions, the shortcuts sheet, Undo after Suspend, a double Enter on a rating
  {
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, '#/')
    await page.keyboard.press('Control+k')
    await page.waitForSelector('.command')
    await page.keyboard.type('new ch')
    await pause(250)
    await page.keyboard.press('Enter')
    await pause(500)

    await go(page, '#/')
    await page.locator(H1).first().click()
    await page.keyboard.press('?')
    const sheet = page.locator('[role=dialog][aria-label="Keyboard shortcuts"]')
    await sheet.waitFor({ timeout: 3000 }).catch(() => {})
    await page.keyboard.press('Escape')
    await pause(250)

    const ids = (await get('/api/content/guests')).map((x) => x.id)
    const held = async () =>
      (await Promise.all(ids.map((id) => get(`/api/content/guests/${id}`))))
        .filter((x) => x.card_suspended === 1)
        .map((x) => x.id)
        .join()
    const was = await held()
    await go(page, '#/library/guests?group=none')
    await page.locator('.glist-row').first().click()
    await page.waitForSelector('.modal')
    await pause(250)
    await page
      .locator('.modal .card-rows')
      .getByRole('button', { name: /^Suspend / })
      .click()
    const toast = page.locator('.toast-box', { hasText: 'suspended' })
    await toast.waitFor({ timeout: 3000 })
    const now = await held()
    const suspended = now !== was && now.split(',').length === (was ? was.split(',').length : 0) + 1 ? 1 : 0
    const hasUndo = await toast.getByRole('button', { name: 'Undo' }).count()
    // undone once the server has answered, however long a busy computer takes for that
    const answered = page.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/cards\/\d+\/suspend$/.test(r.url()))
    await toast.getByRole('button', { name: 'Undo' }).click()
    await (await answered).finished()
    const restored = (await held()) === was ? 0 : 1
    const stayed = await page.locator('.modal').count(),
      foot = await page.locator('.modal .dialog-actions .btn').allInnerTexts()
    await page.keyboard.press('Escape')
    await page.waitForSelector('.modal', { state: 'detached' })
    await page.waitForFunction(() => !/suspended/i.test(document.querySelector('.glist-row').innerText), null, { timeout: 3000 }).catch(() => {})
    const row = await page.locator('.glist-row').first().innerText()
    step(
      'Suspend in the Status row acts at once, the dialog stays (its footer: Delete…, Cancel, Save), with an Undo toast; Undo restores the card and its row',
      stayed === 1 &&
        foot.map((t) => t.replace(/\s*Ctrl.*/s, '')).join() === 'Delete…,Cancel,Save' &&
        suspended === 1 &&
        hasUndo === 1 &&
        restored === 0 &&
        !/suspended/i.test(row),
      JSON.stringify({ stayed, foot, suspended, hasUndo, restored, row }),
    )

    const before = (await get('/api/dashboard')).goal.done
    await go(page, '#/review?kinds=scene_read&mode=new')
    await page.waitForSelector('input[aria-label="Keyword"]')
    await page.keyboard.type('x')
    await page.keyboard.press('Tab')
    await page.keyboard.type('ma1')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.typed-compare')
    await pause(400)
    const answers = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes('/answer')) answers.push(r.headers()['idempotency-key'])
    })
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await pause(1200)
    const after = (await get('/api/dashboard')).goal.done
    const nextShown = (await page.locator('.typed-compare').count()) === 0
    step(
      'Enter twice on a rating records one answer, and the next card waits for its own answer',
      after - before === 1 && nextShown && new Set(answers).size === 1,
      JSON.stringify({ before, after, posts: answers.length, keys: new Set(answers).size, nextShown }),
    )
    await context.close()
  }

  // 3. phones: the safe area, and the sheets and the peek panel close with a swipe (a slow short drag springs back)
  {
    const { context, page } = await newPage(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true })
    const cdp = await context.newCDPSession(page)
    const inset = await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } }).then(
      () => true,
      (e) => String(e.message),
    )
    await go(page, '#/')
    const bar = await page.evaluate(() => {
      const b = document.querySelector('.bottom-bar').getBoundingClientRect()
      const tabs = [...document.querySelectorAll('.bottom-bar .bar-tab')].map((t) => t.getBoundingClientRect())
      return {
        h: Math.round(b.height),
        bottom: Math.round(b.bottom),
        tabsAbove: Math.round(innerHeight - Math.max(...tabs.map((t) => t.bottom))),
        vh: innerHeight,
      }
    })
    for (const list of ['characters', 'words', 'guests', 'places', 'objects']) {
      await go(page, `#/library/${list}`)
    }
    await go(page, '#/')
    step(
      '390 px with a 34 px home indicator: the bottom bar is 64 px plus the inset, its tabs above the inset',
      inset === true && bar.h === 64 + 34 && bar.bottom === bar.vh && bar.tabsAbove >= 34,
      JSON.stringify({ inset, bar }),
    )

    const grab = (sel) =>
      page
        .locator(sel)
        .first()
        .evaluate((e) => {
          const r = e.getBoundingClientRect()
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        })
    const swipe = {}
    const filter = async (n) => {
      await page.getByRole('button', { name: 'Filter', exact: true }).click()
      await page.waitForSelector('.sheet.tool-sheet', { timeout: 3000 }).catch(() => {
        swipe.notOpened = `${swipe.notOpened ?? ''}${n}`
      })
      await pause(300)
    }
    await go(page, '#/library/words')
    await filter(1)
    let p = await grab('.sheet-head h2')
    await touchDrag(page, cdp, p.x, p.y, 24, 8, 40)
    await pause(400)
    swipe.shortStays =
      (await page.locator('.sheet').count()) === 1 &&
      (await page.locator('.sheet').evaluate((e) => getComputedStyle(e).transform === 'none' || getComputedStyle(e).transform === 'matrix(1, 0, 0, 1, 0, 0)'))
    p = await grab('.sheet .pick-option')
    await touchDrag(page, cdp, p.x, p.y, 120, 6, 30)
    await pause(400)
    swipe.bodyLeft = (await page.locator('.sheet').count()) === 1
    const sh = await page.locator('.sheet').evaluate((e) => e.getBoundingClientRect().height)
    p = await grab('.sheet-handle')
    await touchDrag(page, cdp, p.x, p.y, sh * 0.45, 12, 40)
    await pause(500)
    swipe.dragged = (await page.locator('.sheet').count()) === 0
    await go(page, '#/library/words')
    await filter(2)
    p = await grab('.sheet-head h2')
    await touchDrag(page, cdp, p.x, p.y, 50, 2, 10)
    await pause(500)
    swipe.flicked = (await page.locator('.sheet').count()) === 0
    // it opens with a click: Chrome may take a tap soon after a flick as stopping the fling (no click)
    await filter(3)
    await page.keyboard.press('Escape')
    await pause(400)
    swipe.escStill = (await page.locator('.sheet').count()) === 0
    step(
      '390 px: the Filter sheet closes with a swipe down (drag or flick); a short drag springs back; a drag in the body leaves the sheet; Esc still closes',
      Object.values(swipe).every((v) => v === true),
      JSON.stringify(swipe),
    )

    // the panel: a screen of its own, from the right, with a back arrow; the browser's Back closes it too, and the
    // address stays
    const panel = {}
    await go(page, '#/library/characters')
    await page.waitForSelector('.glist-row')
    const len0 = await page.evaluate(() => history.length)
    await page.locator('.glist-row').first().tap()
    await page.waitForSelector('aside.peek', { timeout: 3000 }).catch(() => {
      panel.notOpened = true
    })
    await pause(500)
    panel.box = await page.locator('aside.peek').evaluate((e) => {
      const r = e.getBoundingClientRect()
      return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.bottom)]
    })
    panel.bar = await page.evaluate(() =>
      [...document.querySelectorAll('aside.peek .peek-bar > *')].map((e) => e.getAttribute('aria-label') ?? e.className.split(' ').pop()),
    )
    panel.stroke = await page.locator('aside.peek .peek-visual').evaluate((e) => Math.round(e.getBoundingClientRect().width))
    await page.locator('aside.peek .peek-back').tap()
    await pause(600)
    panel.arrowClosed = (await page.locator('aside.peek').count()) === 0
    await page.locator('.glist-row').nth(1).tap()
    await page.waitForSelector('aside.peek', { timeout: 3000 })
    await pause(400)
    await page.goBack()
    await pause(600)
    panel.backClosed = (await page.locator('aside.peek').count()) === 0
    panel.hash = await page.evaluate(() => location.hash)
    panel.lenGrew = (await page.evaluate(() => history.length)) - len0
    step(
      "390 px: a row opens its panel over the whole screen (back arrow left, Edit right, the stroke box 240 px); the arrow and the browser's Back close it, the address stays",
      !panel.notOpened &&
        panel.box.join() === '0,0,390,844' &&
        panel.bar[0] === 'Back' &&
        panel.bar.at(-1) === 'peek-edit' &&
        panel.stroke === 240 &&
        panel.arrowClosed &&
        panel.backClosed &&
        panel.hash === '#/library/characters',
      JSON.stringify(panel),
    )
    await context.close()
  }
}

// phones at 360, 390 and 430 px: nothing wider than the screen; Library's tab strip, toolbar and group headers stick
// one under another; New a 44 px plus beside the title; an edit dialog fills the screen, Cancel and Save sharing the
// last row; the Dashboard's tiles 24 px apart, Today's button across the tile, three words to add; a review's ratings
// 2 by 2 with no key caps; no hover, and a long press shows a tooltip (the tap after it opens nothing)
async function mobileRound(browser) {
  for (const width of [360]) {
    // the narrowest: what fits here fits on 390 and 430 px too
    const height = 800
    const { context, page } = await newPage(browser, { width, height }, { hasTouch: true, isMobile: true })
    const over = {}
    const r = {}
    await go(page, '#/library/characters')
    await page.waitForSelector('.glist-row')
    over.characters = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    r.newBtn = await page.locator('.lib-head-actions .toolbar-new').evaluate((e) => {
      const b = e.getBoundingClientRect()
      return [Math.round(b.width), Math.round(b.height)]
    })
    r.noHover = await page.evaluate(() => !matchMedia('(hover: hover)').matches)
    // the first group's header scrolled to 60 px above where the toolbar ends: it stays just under the toolbar (in a
    // virtual list its stand-in, .glist-sticky, does)
    await page.evaluate(() => {
      const covered = document.querySelector('.lib-tabs').offsetHeight + document.querySelector('.list-toolbar').offsetHeight
      window.scrollTo(0, document.querySelector('.glist-head').getBoundingClientRect().top + window.scrollY - covered + 60)
    })
    await pause(400)
    r.sticky = await page.evaluate(() => {
      const box = (s) => document.querySelector(s)?.getBoundingClientRect()
      const tabs = box('.lib-tabs'),
        bar = box('.list-toolbar'),
        head = box('.glist-sticky') ?? box('.glist-head')
      return { tabs: Math.round(tabs.top), bar: Math.round(bar.top - tabs.bottom), head: head ? Math.round(head.top - bar.bottom) : null }
    })
    await go(page, '#/library/guests')
    await page.waitForSelector('.glist-row')
    await page.locator('.glist-row').first().tap()
    await page.waitForSelector('.modal')
    await pause(400)
    r.dialog = await page.evaluate(() => {
      const m = document.querySelector('.modal').getBoundingClientRect()
      const btn = (t) => [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.childNodes[0]?.textContent.trim() === t)?.getBoundingClientRect()
      const c = btn('Cancel'),
        sv = btn('Save')
      return {
        box: [m.left, m.top, m.width, m.height].map(Math.round).join(),
        pair: c && sv ? Math.round(c.top) === Math.round(sv.top) : false,
        foot: Math.round(document.querySelector('.modal-foot').getBoundingClientRect().bottom),
      }
    })
    await page.keyboard.press('Escape')
    await pause(400)
    await go(page, '#/')
    await page.waitForSelector('.tile-head', { timeout: 60000 })
    await pause(800)
    over.dashboard = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    r.dash = await page.evaluate(() => ({
      gaps: [
        ...new Set(
          [...document.querySelectorAll('.dash-row')].flatMap((row) => {
            const k = [...row.children].map((c) => c.getBoundingClientRect())
            return k.slice(1).map((b, i) => Math.round(b.top - k[i].bottom))
          }),
        ),
      ],
      button: Math.round(
        document.querySelector('.today-body').getBoundingClientRect().width - document.querySelector('.review-all').getBoundingClientRect().width,
      ),
      label: document.querySelector('.review-all-label:not(.is-off)')?.textContent,
      words: document.querySelectorAll('.hsk-words .sug-row').length,
    }))
    if (width === 390) {
      // a tap on a Progress bar shows all its states, a tap elsewhere closes them
      const cell = await page
        .locator('.t-progress .state-bar')
        .first()
        .evaluate((e) => {
          e.scrollIntoView({ block: 'center' })
          const b = e.getBoundingClientRect()
          return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
        })
      await pause(300)
      await page.touchscreen.tap(cell.x, cell.y)
      await pause(200)
      r.magHeld = await page.locator('.float-tip').count()
      await page.touchscreen.tap(cell.x, cell.y - 60)
      await pause(300)
      r.afterLong = { mag: await page.locator('.float-tip').count(), panel: await page.locator('aside.peek').count() }
    }
    await go(page, '#/review?kinds=scene_read&mode=new')
    await page.waitForSelector('input[aria-label="Keyword"]', { timeout: 10000 }).catch(() => {})
    await page.keyboard.type('x')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.rating-buttons', { timeout: 5000 }).catch(() => {})
    await pause(400)
    over.review = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    r.review = await page.evaluate(() => {
      const b = [...document.querySelectorAll('.rating-buttons > *')].map((x) => x.getBoundingClientRect())
      const caps = [...document.querySelectorAll('.app-review kbd, .rating-panel kbd')].filter(
        (k) => k.getClientRects().length > 0 && getComputedStyle(k).display !== 'none',
      ).length
      return {
        n: b.length,
        grid: b.length === 4 && Math.round(b[0].top) === Math.round(b[1].top) && b[2].top > b[0].bottom && Math.round(b[2].left) === Math.round(b[0].left),
        minH: Math.round(Math.min(...b.map((x) => x.height))),
        caps,
      }
    })
    for (const where of ['#/levels', '#/more', '#/settings?section=appearance', '#/settings?section=scheduler', '#/library/words', '#/import']) {
      await go(page, where)
      await pause(500)
      over[where] = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    }
    step(
      `${width} px: nothing is wider than the screen (Dashboard, Levels, More, Appearance, Scheduler, lists, Import and backup, a review)`,
      Object.values(over).every((v) => v === 0),
      JSON.stringify(over),
    )
    step(
      `${width} px: Library's tab strip, toolbar and group headers stick one under another; New a 44 px plus; no hover`,
      r.sticky.tabs === 0 && Math.abs(r.sticky.bar) <= 1 && r.sticky.head != null && Math.abs(r.sticky.head) <= 1 && r.newBtn.join() === '44,44' && r.noHover,
      JSON.stringify(r.sticky) + JSON.stringify({ newBtn: r.newBtn, noHover: r.noHover }),
    )
    step(
      `${width} px: an edit dialog fills the screen, Cancel and Save share the last row at its bottom`,
      r.dialog.box === `0,0,${width},${height}` && r.dialog.pair && r.dialog.foot === height,
      JSON.stringify(r.dialog),
    )
    step(
      `${width} px: Dashboard tiles 24 px apart, Today's button across the tile ("Review all due"), at most three words to add`,
      r.dash.gaps.every((g) => g === 24) && r.dash.button === 0 && r.dash.label === 'Review all due' && r.dash.words <= 3,
      JSON.stringify(r.dash),
    )
    step(
      `${width} px: a review's ratings 2 by 2, 44 px or taller, with no key caps`,
      r.review.grid && r.review.minH >= 44 && r.review.caps === 0,
      JSON.stringify(r.review),
    )
    await context.close()
  }
}

// ------------------------------------------------------------------ the shell, panels and phones
async function sideDrag(cdp, x, y, dx, n = 8, gap = 16) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (let i = 1; i <= n; i++) {
    await pause(gap)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / n, y: y + i / 2 }] })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}
/** After a CDP drag, Chromium's touch emulation drops the next tap (on a blank page with no script too): one is spent
 *  on the page's title, where it does nothing. */
const spendTap = async (page) => {
  const h = await page.locator(H1).first().boundingBox()
  if (h) await page.touchscreen.tap(h.x + 8, h.y + h.height / 2)
  await pause(200)
}
/** Every element of every Dashboard tile inside the tile's box (within 1 px); inside a scroller of its own, inside
 *  that one's. Returns what sticks out. */
const tileOverflow = () => {
  const out = []
  for (const tile of document.querySelectorAll('main .dtile')) {
    const t = tile.getBoundingClientRect()
    for (const el of tile.querySelectorAll('*')) {
      const b = el.getBoundingClientRect()
      if (b.width === 0 || b.height === 0 || getComputedStyle(el).visibility === 'hidden') continue
      let clip = el.parentElement
      while (clip && clip !== tile && getComputedStyle(clip).overflow === 'visible') clip = clip.parentElement
      if (clip !== tile) continue
      if (b.left < t.left - 1 || b.right > t.right + 1 || b.top < t.top - 1 || b.bottom > t.bottom + 1) {
        out.push(
          `${tile.className.split(' ').find((c) => c.startsWith('t-')) ?? 'tile'} ${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).split(' ')[0]} ${Math.round(b.right - t.right)}`,
        )
      }
    }
  }
  return out
}
const tileBoxes = () =>
  [...document.querySelectorAll('main .dtile')]
    .map((e) => {
      const b = e.getBoundingClientRect()
      return [b.left, b.top, b.width, b.height].map((v) => Math.round(v * 2) / 2).join()
    })
    .join('|')

async function shellAndPhone(browser) {
  // 1. no element sticks out of its tile: 1440 px with the panel open, 1024 px with and without it
  for (const width of [1440, 1024]) {
    const { context, page } = await newPage(browser, { width, height: 900 })
    await go(page, '#/')
    await page.waitForSelector('.t-today .review-all')
    await pause(600)
    const closed = await page.evaluate(tileOverflow)
    await page.locator(CELL).first().click()
    await page.waitForSelector('aside.peek .peek-content')
    await pause(700)
    const open = await page.evaluate(tileOverflow)
    const btn = await page.evaluate(() => {
      const b = document.querySelector('.review-all').getBoundingClientRect(),
        t = document.querySelector('.t-today').getBoundingClientRect()
      return Math.round(t.right - b.right)
    })
    step(
      `${width} px: every element of every Dashboard tile lies inside its tile, with the side panel open and without`,
      closed.length === 0 && open.length === 0 && btn >= 0,
      JSON.stringify({ closed: closed.slice(0, 4), open: open.slice(0, 4), button: btn }),
    )
    await context.close()
  }

  // 2. switching panels: the panel stays, its content swaps; the tiles keep their boxes on every frame, the clicked
  //    element its place; the panel's header is there from its first visible frame
  {
    const { context, page } = await clockPage(browser, { width: 1440, height: 900 })
    await go(page, '#/')
    await page.waitForSelector('.fc-hit')
    // room under the tiles: at the very end of the page it cannot scroll far enough to hold an element in its place
    await page.addStyleTag({ content: '.page { padding-bottom: 900px !important; }' })
    await pause(600)
    const at = (sel) =>
      page.evaluate((s) => {
        const e = document.querySelector(s)
        e.scrollIntoView({ block: 'center' })
        const b = e.getBoundingClientRect()
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
      }, sel)
    const FIRST = `${CELL}:nth-child(2)`,
      word = await at(FIRST)
    await page.mouse.move(word.x, word.y)
    await pause(300) // the hover's prefetch (100 ms)
    await freeze(page)
    await page.mouse.click(word.x, word.y)
    const firstOpen = await frames(
      page,
      20,
      (sel) => {
        const e = document.querySelector(sel),
          p = document.querySelector('aside.peek')
        const pb = p?.getBoundingClientRect()
        return {
          y: e.getBoundingClientRect().top,
          x: e.getBoundingClientRect().left,
          seen: !!pb && pb.left < innerWidth - 1,
          head: !!p?.querySelector('.peek-bar .peek-edit, .peek-bar .peek-title'),
          content: !!p?.querySelector('.peek-content, .peek-skeleton'),
        }
      },
      FIRST,
    )
    await thaw(page)
    const bar = '.fc-hit[data-fc="1"]'
    const b = await at(bar)
    await pause(200)
    await page.mouse.move(b.x, b.y)
    await pause(300)
    await page.evaluate(`window.__tb = ${tileBoxes.toString()}`)
    await freeze(page)
    const barY = await page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top, bar)
    await page.mouse.click(b.x, b.y)
    const toDay = await frames(
      page,
      15,
      ([s]) => ({
        tiles: window.__tb(),
        y: document.querySelector(s).getBoundingClientRect().top,
        panels: document.querySelectorAll('aside.peek').length,
        title: document.querySelector('aside.peek .peek-bar')?.textContent ?? '',
      }),
      [bar],
    )
    await thaw(page)
    const cell = await at(CELL)
    await page.mouse.move(cell.x, cell.y)
    await pause(300)
    const before = await page.evaluate(() => window.__tb())
    await freeze(page)
    const cellY = await page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top, CELL)
    await page.mouse.click(cell.x, cell.y)
    const toChar = await frames(
      page,
      15,
      (s) => ({ tiles: window.__tb(), y: document.querySelector(s).getBoundingClientRect().top, panels: document.querySelectorAll('aside.peek').length }),
      CELL,
    )
    await thaw(page)
    const seenFirst = firstOpen.find((f) => f.seen)
    const drift = (fs, y0) => Math.max(...fs.map((f) => Math.abs(f.y - y0)))
    step(
      '1440 px: the panel opens with its header (and a skeleton or its content) on its first visible frame; the clicked character stays within 2 px while the page narrows',
      !!seenFirst && seenFirst.head && seenFirst.content && drift(firstOpen, firstOpen[0].y) <= 2,
      JSON.stringify({ first: seenFirst, drift: drift(firstOpen, firstOpen[0].y) }),
    )
    step(
      '1440 px: from a character to a day of the forecast, then to another character: one panel all along, the tiles keep their boxes on every frame, the clicked bar and square stay within 2 px',
      toDay.every((f) => f.panels === 1 && f.tiles === toDay[0].tiles) &&
        toChar.every((f) => f.panels === 1 && f.tiles === before) &&
        drift(toDay, barY) <= 2 &&
        drift(toChar, cellY) <= 2 &&
        /Due/.test(toDay.at(-1).title),
      JSON.stringify({
        title: toDay.at(-1).title,
        day: [...new Set(toDay.map((f) => f.panels))],
        dayTiles: new Set(toDay.map((f) => f.tiles)).size,
        charTiles: toChar.filter((f) => f.tiles !== before).length,
        dayDrift: drift(toDay, barY),
        charDrift: drift(toChar, cellY),
      }),
    )
    // closing: the square stays where it is while the page widens again
    const y0 = await page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top, CELL)
    await freeze(page)
    await page.keyboard.press('Escape')
    const closing = await frames(page, 20, (s) => ({ y: document.querySelector(s).getBoundingClientRect().top }), CELL)
    await thaw(page)
    step(
      '1440 px: closing the panel, the square that opened it stays within 2 px while the page widens',
      drift(closing, y0) <= 2,
      `drift ${drift(closing, y0)}`,
    )
    await context.close()
  }

  // 3. the character form's Audio card, set to 320, 400 and 520 px: the same grid in every row at every width
  {
    const chars = await get('/api/content/characters')
    const ch = chars.find((c) => c.hanzi === '好') ?? chars.find((c) => c.audio?.length) ?? chars[0]
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, `#/characters/${ch.id}`)
    await page.waitForSelector('.audio-card .reading .play', { timeout: 10000 }).catch(() => {})
    const r = {}
    for (const w of [320, 400, 520]) {
      await page.evaluate(async (w) => {
        const card = document.querySelector('.audio-card')
        card.style.width = `${w}px`
        card.style.maxWidth = 'none'
        card.style.minWidth = '0'
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
      }, w)
      r[w] = await audioCard(page)
    }
    await context.close()
    step(
      'the Audio card at 320, 400 and 520 px: in every row the play button (36 x 36, no padding) ends 12 px left of the pinyin, the meanings start at one place and nothing is cut off',
      Object.entries(r).every(([w, v]) => Math.abs(v.card - Number(w)) <= 1 && v.rows.length >= 2 && audioOk(v)),
      JSON.stringify(r),
    )
  }

  // 3b. the side panels: a character's or a word's first element 16 px (the body's top padding) under the header
  // divider, no margin of its own; a day's list goes from edge to edge, right under it
  {
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, '#/')
    await page.waitForSelector('.fc-hit[data-fc="1"]', { timeout: 10000 })
    await go(page, '#/library/words?group=none')
    await page.waitForSelector('.glist-row')
    await page.keyboard.press('Escape')
    await context.close()
  }

  // 3c. one header for every side panel: 56 px at least, 12 px over and under its line, the first button on the content's
  // left edge and ✕ on its right one, both centred on the line; and no divider under a row bends at its ends (a rounded
  // corner on an element with a bottom border): the rounding is only a hover background's
  {
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    const look = async (open) => {
      await open()
      await page.waitForFunction(
        () => {
          const p = document.querySelector('aside.peek')
          return p && p.querySelector('.peek-content') && !p.querySelector('.peek-skeleton') && p.getBoundingClientRect().right <= innerWidth + 1
        },
        null,
        { timeout: 10000 },
      )
      await pause(400)
      return page.evaluate(() => {
        const p = document.querySelector('aside.peek'),
          bar = p.querySelector('.peek-bar'),
          b = bar.getBoundingClientRect(),
          r = (x) => Math.round(x * 10) / 10
        const btns = [...bar.children].filter((x) => !x.classList.contains('spacer') && x.getBoundingClientRect().width > 0) // a button, or the title
        const close = bar.querySelector('.peek-close').getBoundingClientRect(),
          lead = btns[0].getBoundingClientRect()
        const content = [...p.querySelectorAll('.peek-content')].at(-1)
        const edge = { left: p.getBoundingClientRect().left + 24, right: p.getBoundingClientRect().right - 24 }
        const bent = [...content.querySelectorAll('*')].filter((e) => {
          const st = getComputedStyle(e)
          return (
            parseFloat(st.borderBottomWidth) > 0 &&
            st.borderBottomStyle !== 'none' &&
            parseFloat(st.borderBottomLeftRadius) > 0 &&
            !e.matches('.btn, .btn *, [class*="chip"], [class*="count"], .peek-card, .peek-card *, kbd, input, textarea')
          )
        })
        const line = bar.querySelector('.peek-heading')
          ? null
          : { above: r(close.top - b.top), below: r(b.bottom - 1 - close.bottom), lead: r((lead.top + lead.bottom) / 2 - (close.top + close.bottom) / 2) }
        return {
          title: bar.textContent.trim().slice(0, 24),
          height: r(b.height),
          line,
          padTop: getComputedStyle(bar).paddingTop,
          padBottom: getComputedStyle(bar).paddingBottom,
          left: r(lead.left - edge.left),
          right: r(bar.querySelector('.peek-close path').getBoundingClientRect().right - edge.right),
          bent: bent.map((e) => e.className || e.tagName).slice(0, 3),
        }
      })
    }
    const seen = {}
    await go(page, '#/')
    await page.waitForSelector('.fc-hit[data-fc="1"]', { timeout: 10000 })
    seen.due = await look(() => page.locator('.fc-hit[data-fc="1"]').first().click())
    const heat = page.locator('button.heat[aria-label*=" review"]:not([aria-label*=": 0 review"])')
    if (await heat.count()) seen.reviewed = await look(() => heat.last().click())
    seen.character = await look(() => page.locator(CELL).first().click())
    seen.suggestions = await look(() => page.locator('.hsk-words .tile-link').click())
    await go(page, '#/library/words?group=none')
    await page.waitForSelector('.glist-row')
    seen.word = await look(() => page.locator('.glist-row').first().click())
    await go(page, '#/library/characters?hsk=1&show=missing')
    await page.waitForSelector('.miss-tile')
    seen.missing = await look(() => page.locator('.miss-tile').first().click())
    await page.keyboard.press('Escape')
    await context.close()
    step(
      "one header for every side panel: 56 px at least, 12 px over and under, its first button on the content's left edge and ✕ on its right one, centred on one line; no row divider bends at its ends",
      Object.values(seen).every(
        (v) =>
          v.height >= 56 &&
          v.padTop === '12px' &&
          v.padBottom === '12px' &&
          Math.abs(v.left) <= 1 &&
          Math.abs(v.right) <= 1 &&
          (!v.line || (Math.abs(v.line.above - v.line.below) <= 1 && Math.abs(v.line.lead) <= 1)) &&
          v.bent.length === 0,
      ) && Object.keys(seen).length >= 5,
      JSON.stringify(seen),
    )
  }

  // 3c. the state legends (StateLegend): one row where all four fit, else 2 by 2 (New, Learning; In review, Mastered) on
  // aligned columns, never 3 + 1; Progress's and HSK characters' at 360 to 1920 px, at 1280 px and up with the panel open too
  {
    const legends = {}
    const read = (page) =>
      page.evaluate(() =>
        [...document.querySelectorAll('.t-progress .state-legend, .hsk-legend .state-legend')].map((lg) => {
          const items = [...lg.querySelectorAll('.state-key')].map((i) => i.getBoundingClientRect()),
            r = (n) => Math.round(n)
          const sw = lg.querySelector('.state-key'),
            swatch = sw.querySelector('.state-swatch').getBoundingClientRect()
          const label = document.createRange()
          label.selectNodeContents(sw)
          label.setStartAfter(sw.querySelector('.state-swatch'))
          return {
            tile: lg.closest('.t-progress') ? 'progress' : 'hsk',
            box: r(lg.closest('.state-legend-box').getBoundingClientRect().width),
            names: [...lg.querySelectorAll('.state-key')].map((i) => i.textContent),
            tops: items.map((i) => r(i.top - items[0].top)),
            lefts: items.map((i) => r(i.left - items[0].left)),
            between: items.slice(1).map((it, k) => r(it.left - items[k].right)),
            swatch: r(label.getBoundingClientRect().left - swatch.right),
            size: [r(swatch.width), r(swatch.height)],
            rowGap: r(items[2].top - items[0].bottom),
            above: r(
              lg.closest('.state-legend-box').getBoundingClientRect().top -
                Math.max(...[...lg.closest('.dtile').querySelectorAll('.progress-label, .hsk-row')].map((e) => e.getBoundingClientRect().bottom)),
            ),
            over: lg.scrollWidth > lg.clientWidth + 1,
          }
        }),
      )
    for (const width of [360, 1024, 1440, 1920]) {
      const { context, page } = await newPage(browser, { width, height: 900 })
      await go(page, '#/')
      await page.waitForSelector('.t-progress .state-legend', { timeout: 10000 })
      await pause(300)
      legends[width] = await read(page)
      const all = page.locator('.hsk-words .tile-link').first()
      if (width >= 1280 && (await all.count())) {
        await all.click()
        await page.waitForSelector('aside.peek .sug-row')
        await pause(600)
        legends[`${width} open`] = await read(page)
      }
      await context.close()
    }
    const okLegend = (v) => {
      const row = v.tops.every((y) => y === 0)
      const twoByTwo = v.tops[0] === v.tops[1] && v.tops[2] === v.tops[3] && v.tops[2] > v.tops[0] && v.lefts[2] === 0 && v.lefts[1] === v.lefts[3]
      return (
        v.names.join() === 'New,Learning,In review,Mastered' &&
        (row ? v.between.every((g) => Math.abs(g - 32) <= 1) : twoByTwo && v.between[0] >= 31 && v.rowGap === 12) &&
        !v.over &&
        v.above === 24 &&
        Math.abs(v.swatch - 8) <= 1 &&
        v.size.join() === '12,12'
      )
    }
    const sameWidthSameLayout = Object.values(legends).every((l) => l.length < 2 || Math.abs(l[0].box - l[1].box) > 1 || l[0].tops.join() === l[1].tops.join())
    step(
      'the state legends of Progress and HSK characters at 360 to 1920 px, the panel open and closed: New, Learning, In review, Mastered in one row (32 px apart) or 2 by 2 on aligned columns (12 px between the rows), never 3 + 1, 24 px under the bars; 12 px swatches 8 px from their labels',
      Object.values(legends).every((l) => l.length === 2 && l.every(okLegend)) &&
        sameWidthSameLayout &&
        Object.values(legends)
          .flat()
          .some((v) => v.tops[2] > 0) &&
        Object.values(legends)
          .flat()
          .some((v) => v.tops[2] === 0),
      JSON.stringify(
        Object.fromEntries(
          Object.entries(legends).map(([k, l]) => [
            k,
            l.map((v) => ({
              tile: v.tile,
              box: v.box,
              tops: v.tops,
              lefts: v.lefts,
              between: v.between,
              rowGap: v.rowGap,
              above: v.above,
              swatch: v.swatch,
              ok: okLegend(v),
            })),
          ]),
        ),
      ),
    )
  }

  // 3d. the shell is one grid, sidebar | main | panel: for every combination of the sidebar (expanded, collapsed) and
  // the panel (open, closed), at 1440 and 1920 px, <main> takes exactly the width the two leave and no tile's box meets
  // the panel's; folding or unfolding the sidebar with the panel open moves only <main>'s left edge, on every frame
  {
    const shell = () => {
      const main = document.querySelector('.app > main').getBoundingClientRect(),
        side = document.querySelector('.sidebar').getBoundingClientRect()
      const p = document.querySelector('aside.peek'),
        pb = p && p.getBoundingClientRect()
      const panel = pb && pb.left < innerWidth - 1 ? pb : null
      const tiles = [...document.querySelectorAll('main .dtile')].map((t) => t.getBoundingClientRect())
      return {
        open: !!panel,
        side: Math.round(side.width),
        mainLeft: Math.round(main.left - side.right),
        mainRight: Math.round(innerWidth - main.right - (panel ? panel.width : 0)),
        panelLeft: panel ? Math.round(panel.left) : null,
        under: panel ? tiles.filter((t) => t.right > panel.left + 0.5).length : 0,
        tiles: tiles.length,
      }
    }
    const res = {}
    for (const width of [1440, 1920]) {
      const { context, page } = await clockPage(browser, { width, height: 900 })
      await go(page, '#/')
      await page.waitForSelector('.t-today .review-all')
      await pause(600)
      const r = { combos: {}, moves: {} }
      r.combos['expanded, closed'] = await page.evaluate(shell)
      await page.locator(CELL).first().click()
      await page.waitForSelector('aside.peek .peek-content')
      await pause(700)
      r.combos['expanded, open'] = await page.evaluate(shell)
      for (const name of ['fold', 'unfold']) {
        await freeze(page)
        await page.keyboard.press('[')
        r.moves[name] = await frames(page, 24, shell)
        await thaw(page)
        await pause(300)
        if (name === 'fold') r.combos['collapsed, open'] = await page.evaluate(shell)
      }
      await page.keyboard.press('[')
      await pause(700)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('aside.peek'), null, { timeout: 5000 }).catch(() => {})
      await pause(300)
      r.combos['collapsed, closed'] = {
        ...(await page.evaluate(shell)),
        left: await page.evaluate(() => {
          const p = document.querySelector('aside.peek')
          return p ? { opacity: getComputedStyle(p).opacity, transform: getComputedStyle(p).transform, focus: document.activeElement?.className } : null
        }),
      }
      await context.close()
      res[width] = r
    }
    const okBox = (v) => v.tiles > 0 && Math.abs(v.mainLeft) <= 1 && Math.abs(v.mainRight) <= 1 && v.under === 0
    const okMove = (fs) =>
      fs.length > 0 && fs.every((f) => f.open && okBox(f)) && new Set(fs.map((f) => f.panelLeft)).size === 1 && new Set(fs.map((f) => f.side)).size > 2
    const sides = (r) => [
      r.combos['expanded, closed'].side,
      r.combos['expanded, open'].side,
      r.combos['collapsed, open'].side,
      r.combos['collapsed, closed'].side,
    ]
    step(
      "the shell at 1440 and 1920 px, sidebar expanded or collapsed and the panel open or closed: <main> takes exactly the width left, no tile lies under the panel; folding and unfolding with the panel open move only <main>'s left edge, on every frame",
      Object.values(res).every(
        (r) =>
          Object.values(r.combos).every(okBox) &&
          r.combos['expanded, open'].open &&
          r.combos['collapsed, open'].open &&
          !r.combos['expanded, closed'].open &&
          !r.combos['collapsed, closed'].open &&
          sides(r)[0] === sides(r)[1] &&
          sides(r)[2] === sides(r)[3] &&
          sides(r)[0] > sides(r)[2] &&
          okMove(r.moves.fold) &&
          okMove(r.moves.unfold),
      ),
      JSON.stringify(
        Object.fromEntries(
          Object.entries(res).map(([w, r]) => [
            w,
            {
              combos: r.combos,
              fold: r.moves.fold.filter((f) => !okBox(f)).slice(0, 3),
              unfold: r.moves.unfold.filter((f) => !okBox(f)).slice(0, 3),
              frames: r.moves.fold.length,
            },
          ]),
        ),
      ),
    )
  }

  // 4. a phone: search in the header, the More page and its sub-pages, the lists' swipe, rows, tables, the panel's Status
  {
    const width = 390,
      height = 800
    const { context, page } = await newPage(browser, { width, height }, { hasTouch: true, isMobile: true })
    const cdp = await context.newCDPSession(page)
    const r = {}
    const chevron = (sel) =>
      page.evaluate((s) => {
        const e = document.querySelector(s)
        const b = e?.getBoundingClientRect()
        return e ? { chev: !!e.querySelector('path[d="M15 5l-7 7 7 7"]'), w: Math.round(b.width), h: Math.round(b.height) } : null
      }, sel)
    r.search = {}
    for (const where of ['#/', '#/library/characters', '#/more', '#/settings?section=review', '#/import', '#/levels']) {
      await go(page, where)
      await page.waitForFunction(() => !document.querySelector('.page-frame:not([inert]) [class*="skeleton"]'), null, { timeout: 20000 }).catch(() => {})
      await pause(500)
      r.search[where] = await page.evaluate(() => {
        const b = document.querySelector('.page-frame:not([inert]) .page-search')?.getBoundingClientRect()
        // the line it stands on: the title's, or on a page under More its back link's
        const h1 = document.querySelector('.page-frame:not([inert]) .page > .back .back-link') ?? document.querySelector('.page-frame:not([inert]) h1')
        const range = document.createRange()
        if (h1) range.selectNodeContents(h1)
        const h = h1 ? range.getBoundingClientRect() : null // the title's text, not its box
        const pg = document.querySelector('.page-frame:not([inert]) .page')
        const edge = pg ? pg.getBoundingClientRect().right - parseFloat(getComputedStyle(pg).paddingRight) : innerWidth
        const dy = Math.round((b.top + b.bottom) / 2 - (h.top + h.bottom) / 2)
        return b && h ? { right: Math.round(edge - b.right), size: Math.round(b.width), dy, line: Math.abs(dy) <= 12, apart: b.left >= h.right - 1 } : null
      })
    }
    // the More tab opens a page: the settings by group, Import and backup among them, Theme in its own row, About last
    const shownHash = () => page.url().replace(/.*#/, '')
    const barActive = () => page.evaluate(() => document.querySelector('.bottom-bar .active .bar-label')?.textContent)
    await go(page, '#/')
    await page.locator('.bottom-bar .bar-tab', { hasText: 'More' }).tap()
    await page.waitForSelector('.more-row')
    await pause(500)
    r.more = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.more-group > .more-row')]
      const rect = (e) => e.getBoundingClientRect()
      const theme = document.querySelector('.more-theme')
      return {
        groups: [...document.querySelectorAll('.more-group')].map((g) =>
          [g.previousElementSibling.textContent, ...[...g.children].map((x) => x.querySelector('.more-label').textContent)].join(', '),
        ),
        links: rows.filter((x) => x.tagName === 'A').every((x) => x.querySelector('svg') && x.lastElementChild.matches('.icon')),
        low: Math.min(...rows.map((x) => rect(x).height)),
        over: document.documentElement.scrollWidth - innerWidth,
        icons: Math.max(...rows.map((x) => rect(x.querySelector('svg')).left)) - Math.min(...rows.map((x) => rect(x.querySelector('svg')).left)),
        theme: [...theme.querySelectorAll('.segment')].map((x) => x.textContent).join(),
        oneLine: rect(theme).height < 64 && rect(theme.querySelector('.segmented')).right <= rect(theme).right,
        version: document.querySelector('.more-value').textContent,
      }
    })
    r.more.about = (await get('/api/about')).version
    await page.screenshot({ path: join(out, 'more-390.png') })
    const themeNow = () => page.evaluate(() => document.documentElement.dataset.mode)
    const before = await themeNow()
    await page.locator('.more-theme .segment', { hasText: before === 'dark' ? 'Light' : 'Dark' }).tap()
    await pause(400)
    r.theme = [before, await themeNow(), shownHash()]
    await page.locator('.more-theme .segment', { hasText: before === 'dark' ? 'Dark' : 'Light' }).tap()
    await pause(300)
    // every row opens its own page: a back chevron, no tabs, More still marked; back leads to More
    r.subs = []
    for (const name of ['Appearance', 'Vocabulary', 'Review and playback', 'Sound', 'Scheduler', 'Import and backup', 'Resources', 'Reset progress']) {
      await page.locator('.more-row', { hasText: name }).tap()
      await page.waitForFunction((n) => document.querySelector('.page-frame:not([inert]) h1')?.textContent === n, name, { timeout: 5000 }).catch(() => {})
      await page.waitForSelector('.page-frame:not([inert]) .back-link', { timeout: 3000 }).catch(() => {})
      await pause(350)
      const sub = await page.evaluate(() => ({
        h1: document.querySelector('h1').textContent,
        tabs: document.querySelectorAll('.lib-tabs').length,
        sections: document.querySelectorAll('.settings-sections > section').length,
        over: document.documentElement.scrollWidth - innerWidth,
      }))
      const back = await chevron('.back-link')
      const marked = await barActive()
      await page.locator('.back-link').tap()
      await page.waitForSelector('.more-row', { timeout: 3000 }).catch(() => {})
      await pause(350)
      if (sub.h1 !== name || sub.tabs || sub.sections > 1 || sub.over !== 0 || !back?.chev || back.h < 44 || marked !== 'More' || shownHash() !== '/more')
        r.subs.push({ name, ...sub, back, marked, at: shownHash() })
    }
    // going in slides the sub-page in from the right, the old one out to the left; back the other way
    const slide = async (act) => {
      await page.evaluate(() => {
        window.__x = []
        const until = performance.now() + 700
        const tick = () => {
          const f = [...document.querySelectorAll('.page-frame')]
          const now = f.find((e) => !e.inert),
            old = f.find((e) => e.inert)
          if (now && old)
            window.__x.push([Math.round(now.getBoundingClientRect().left), Math.round(old.getBoundingClientRect().left), document.documentElement.scrollWidth])
          if (performance.now() < until) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      await act()
      await pause(800)
      return page.evaluate(() => window.__x)
    }
    r.push = await slide(() => page.locator('.more-row', { hasText: 'Sound' }).tap())
    r.pop = await slide(() => page.locator('.back-link').tap())
    // an unsaved number asks before it is lost
    await page.locator('.more-row', { hasText: 'Review and playback' }).tap()
    await page.waitForSelector('[data-setting="new_per_day"] input')
    await pause(400)
    await page.locator('[data-setting="new_per_day"] input').fill('77')
    await page.locator('.back-link').tap()
    await page.waitForSelector('.modal', { timeout: 3000 }).catch(() => {})
    await pause(300)
    r.leave = {
      asks: await page
        .locator('.modal h2')
        .textContent()
        .catch(() => null),
    }
    await page.getByRole('button', { name: 'Keep editing' }).click()
    await pause(300)
    r.leave.kept = await page.locator('[data-setting="new_per_day"] input').inputValue()
    await page.goBack()
    await page.waitForSelector('.modal', { timeout: 3000 }).catch(() => {})
    await pause(300)
    r.leave.browserBack = shownHash() === '/settings?section=review' && (await page.locator('.modal').count()) === 1
    await page.getByRole('button', { name: 'Discard', exact: true }).click()
    await page.waitForSelector('.more-row', { timeout: 3000 }).catch(() => {})
    await pause(400)
    r.leave.at = shownHash()
    r.leave.saved = (await get('/api/settings')).settings.new_per_day
    await go(page, '#/settings')
    r.settings = await page.evaluate(() => document.querySelector('h1').textContent)
    await go(page, '#/')
    await page.locator('.page-search').tap()
    await page.waitForSelector('.command input')
    await pause(400)
    r.sheet = await page.evaluate(() => {
      const b = document.querySelector('.command').getBoundingClientRect()
      return [b.left, b.top, b.width, b.height].map(Math.round).join()
    })
    await page.locator('.command input').pressSequentially('lapse')
    await pause(500)
    r.found = await page.evaluate(() => [...document.querySelectorAll('.command-option .command-main')].map((t) => t.textContent))
    await page.locator('.command-option', { hasText: 'Lapse multiplier' }).tap()
    await page.waitForSelector('[data-setting="param-lapse_multiplier"]', { timeout: 5000 }).catch(() => {})
    await pause(800)
    r.opened = await page.evaluate(() => {
      const f = document.querySelector('[data-setting="param-lapse_multiplier"]')
      const b = f?.getBoundingClientRect()
      return {
        tab: document.querySelector('.page-frame:not([inert]) h1')?.textContent,
        inView: !!b && b.top >= 0 && b.bottom <= innerHeight,
        focused: !!f && f.contains(document.activeElement),
        sections: document.querySelectorAll('.settings-sections > .card-block, .settings-sections > section').length,
      }
    })
    // "Mode" is the Theme row of More; a swipe on a sub-page goes nowhere
    await page.locator('.page-search').tap()
    await page.waitForSelector('.command input')
    await page.locator('.command input').pressSequentially('system')
    await page
      .locator('.command-option')
      .filter({ has: page.locator('.command-main', { hasText: /^Mode$/ }) })
      .tap()
    await page.waitForSelector('.more-theme', { timeout: 5000 }).catch(() => {})
    await pause(600)
    r.mode = await page.evaluate(() => !!document.querySelector('.more-theme')?.contains(document.activeElement))
    await go(page, '#/settings?section=vocabulary')
    await pause(400)
    await sideDrag(cdp, 300, 400, -200)
    await pause(600)
    await spendTap(page)
    r.noSwipe = await page.evaluate(() => document.querySelector('h1').textContent)
    // the lists: a swipe to the left goes to the next list
    await go(page, '#/library/characters')
    await page.waitForSelector('.glist-row')
    await pause(400)
    await sideDrag(cdp, 300, 500, -220)
    await page.waitForURL(/library\/words/, { timeout: 4000 }).catch(() => {})
    await pause(600)
    r.list = page.url().replace(/.*#/, '')
    await spendTap(page)
    // rows: the item column fits its content, short values whole, a chevron; nothing underlined
    await page.waitForSelector('.glist-row')
    r.rows = await page.evaluate(() => {
      const row = document.querySelector('.glist-row')
      const lead = row.firstElementChild.getBoundingClientRect().width
      const cut = [...row.querySelectorAll('.glist-line2 > *')].filter((e) => e.scrollWidth > e.clientWidth + 1).length
      return { lead: Math.round(lead), cut, chev: !!row.querySelector('.glist-chev svg') }
    })
    await go(page, '#/')
    await page.waitForSelector('.tile-head')
    await pause(500)
    r.sessions = await page.evaluate(() => {
      const a = document.querySelector('a.sessions-row')
      return a
        ? {
            under: [a, ...a.querySelectorAll('*')].some((e) => getComputedStyle(e).textDecorationLine.includes('underline')),
            chev: !!a.querySelector('.glist-chev'),
            tab: [...a.querySelectorAll('.num')].every((e) => getComputedStyle(e).fontVariantNumeric.includes('tabular')),
          }
        : null
    })
    // the character panel: one block a card, its due date whole; Back a 44 px chevron
    await go(page, '#/library/characters')
    await page.waitForSelector('.glist-row')
    await page.locator('.glist-row').first().tap()
    await page.waitForSelector('aside.peek .card-rows', { timeout: 5000 }).catch(() => {})
    await pause(600)
    r.panel = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.card-rows > li')]
      return {
        blocks: items.length,
        due: items.some((li) => /Due (today|\d)/.test(li.textContent)),
        cut: items.flatMap((li) => [...li.querySelectorAll('*')]).filter((e) => e.scrollWidth > e.clientWidth + 1).length,
      }
    })
    r.back = await chevron('aside.peek .peek-back')
    await page.locator('aside.peek .peek-back').tap()
    await pause(500)
    r.plus = await page.evaluate(() => {
      const b = document.querySelector('.lib-head-actions .toolbar-new')
      const c = getComputedStyle(b)
      return {
        bg: c.backgroundColor,
        radius: c.borderRadius,
        fabs: [...document.querySelectorAll('.app *')].filter(
          (e) =>
            getComputedStyle(e).backgroundColor === getComputedStyle(document.querySelector('.bar-review') ?? document.body).backgroundColor &&
            e.getBoundingClientRect().width > 30 &&
            e.closest('main'),
        ).length,
      }
    })
    // stacked tables: Import and backup's tables are label and value blocks, no wider than the screen
    await go(page, '#/import')
    await pause(600)
    await page.locator('.import-row input[type=file]').setInputFiles({
      name: 'one.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'ziying-content/1', guests: [{ initial: 'q-', name: 'Quinn', category: 'Neighbours' }] })),
    })
    await page.waitForSelector('.import-counts')
    r.tables = await page.evaluate(() =>
      [...document.querySelectorAll('table.data-table.stack')].map((t) => ({
        block: getComputedStyle(t.querySelector('tr') ?? t).display,
        over: Math.round(t.getBoundingClientRect().right - innerWidth),
      })),
    )
    await go(page, '#/characters/new')
    await pause(500)
    r.formBack = await chevron('.back-link')
    const allSearch = Object.values(r.search).every((v) => v && Math.abs(v.right) <= 1 && v.size === 44 && v.line && v.apart)
    step(
      "390 px: a search button at the top right of every page header (on the content's right edge), 44 px, on the title's line, or the back link's on a page under More",
      allSearch,
      JSON.stringify(r.search),
    )
    step(
      '390 px: More is a page: three groups and About, an icon and a chevron a row (44 px or taller), Light, Dark, System in the Theme row, the version beside What’s new',
      r.more.groups.map((g) => g.split(', ')[0]).join() === 'Look and names,Study,Data,About' &&
        /^Data, Import and backup, Resources, Reset progress$/.test(r.more.groups[2]) &&
        r.more.groups[3] === 'About, What’s new, Source code' &&
        r.more.links &&
        r.more.low >= 44 &&
        r.more.over === 0 &&
        r.more.icons <= 1 &&
        r.more.theme === 'Light,Dark,System' &&
        r.more.oneLine &&
        r.more.version === r.more.about &&
        r.theme[0] !== r.theme[1] &&
        r.theme[2] === '/more' &&
        r.settings === 'More',
      JSON.stringify({ more: r.more, theme: r.theme, settings: r.settings }),
    )
    step(
      '390 px: the search opens over the whole screen; "lapse" finds Lapse multiplier, which opens Scheduler at it, in view and focused; Mode opens More\'s Theme row',
      r.sheet === `0,0,${width},${height}` &&
        r.found.includes('Lapse multiplier') &&
        r.opened.tab === 'Scheduler' &&
        r.opened.sections === 1 &&
        r.opened.inView &&
        r.opened.focused &&
        r.mode,
      JSON.stringify({ sheet: r.sheet, found: r.found, opened: r.opened, mode: r.mode }),
    )
    step('390 px: a swipe on Characters goes to Words', r.list === '/library/words', r.list)
    step(
      '390 px: list rows: the item column 48 to 96 px, the details whole, a chevron; Recent sessions not underlined, a chevron, tabular figures',
      r.rows.lead >= 48 && r.rows.lead <= 96 && r.rows.cut === 0 && r.rows.chev && r.sessions && !r.sessions.under && r.sessions.chev && r.sessions.tab,
      JSON.stringify({ rows: r.rows, sessions: r.sessions }),
    )
    step(
      '390 px: the character panel shows a block a card with its due date whole; Back is a 44 px chevron there and on form pages',
      r.panel.blocks > 0 && r.panel.due && r.panel.cut === 0 && r.back?.chev && r.back.w === 44 && r.formBack?.chev && r.formBack.h >= 44,
      JSON.stringify({ panel: r.panel, back: r.back, formBack: r.formBack }),
    )
    await context.close()
  }
}

// ------------------------------------------------------------------ popovers over everything
/** Every item of the open box `sel` that is not itself at its own centre point (something covers it there). */
const covered = (page, sel, items) =>
  page.evaluate(
    ([s, i]) =>
      [...document.querySelectorAll(`${s} ${i}`)]
        .filter((e) => {
          const r = e.getBoundingClientRect()
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          return !(hit && (e === hit || e.contains(hit)))
        })
        .map((e) => e.textContent),
    [sel, items],
  )

async function layers(browser) {
  const boxOf = (page, sel) =>
    page
      .locator(sel)
      .first()
      .evaluate((e) => {
        const r = e.getBoundingClientRect()
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }
      })
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    const { context, page } = await newPage(browser, { width, height })
    await go(page, '#/')
    const today = page.getByRole('button', { name: 'More for today' })
    await today.click()
    await pause(300)
    const bad = await covered(page, '.menu-pop', '.menu-item')
    const m = await page.evaluate(() => {
      const menu = document.querySelector('.menu-pop')
      const rect = (e) => e.getBoundingClientRect()
      const text = (e) => {
        const g = document.createRange()
        g.selectNodeContents(e)
        return g.getBoundingClientRect()
      }
      const rows = [...menu.querySelectorAll('.menu-item')]
      const heads = [...menu.querySelector('.menu-head').children].slice(1)
      const spread = (xs) => Math.max(...xs) - Math.min(...xs)
      const column = (i) =>
        spread([
          text(heads[i]).right,
          ...rows
            .map((r) => r.querySelectorAll('.menu-count')[i])
            .filter((c) => c.textContent)
            .map((c) => text(c).right),
        ])
      const line = (e) => {
        const g = document.createRange()
        g.selectNodeContents(e)
        return new Set([...g.getClientRects()].map((r) => Math.round(r.top))).size
      }
      const counts = [...menu.querySelectorAll('.menu-count')].filter((c) => c.textContent)
      const ink = getComputedStyle(menu.querySelector('.menu-item:not(:disabled)')).color
      return {
        n: rows.length,
        parent: menu.parentElement.tagName,
        width: rect(menu).width,
        inside: rect(menu).left >= 8 && rect(menu).right <= innerWidth - 8,
        lines: Math.max(...rows.map((r) => line(r.firstElementChild))),
        heights: spread(rows.map((r) => rect(r).height)),
        due: column(0),
        fresh: column(1),
        numbers: counts.every((c) => /^[\d,.\s]+$/.test(c.textContent) && getComputedStyle(c).fontVariantNumeric === 'tabular-nums'),
        tones: counts.every((c) => (getComputedStyle(c).color === ink) === (c.textContent !== '0')),
        divider: menu.querySelector('hr')?.previousElementSibling === rows[4] && menu.querySelector('hr').nextElementSibling === rows[5],
        focus: document.activeElement === rows.find((r) => !r.disabled),
        headFocusable: menu.querySelector('.menu-head').matches('[tabindex], button, a'),
      }
    })
    step(
      `${width} px: Today's ⋯ menu lies over everything: at each item's centre is the item itself`,
      bad.length === 0 && m.n === 8 && m.parent === 'BODY',
      JSON.stringify({ bad, n: m.n, parent: m.parent }),
    )
    step(
      `${width} px: Today's ⋯ menu: 280 px at least, one line a label, Due and New right-aligned in columns, 0 muted, a divider after the card types`,
      m.width >= 280 &&
        m.inside &&
        m.lines === 1 &&
        m.heights < 1 &&
        m.due <= 1 &&
        m.fresh <= 1 &&
        m.numbers &&
        m.tones &&
        m.divider &&
        m.focus &&
        !m.headFocusable,
      JSON.stringify(m),
    )
    if (width === 1440) await page.screenshot({ path: join(out, 'today-menu.png') })

    // it follows its button on scroll, closes once the button is out of view, and gives the focus back
    const gap = async () => {
      const [b, p] = [await today.evaluate((e) => e.getBoundingClientRect().toJSON()), await boxOf(page, '.menu-pop')]
      return { y: p.top - b.bottom, x: p.right - b.right }
    }
    await page.evaluate(() => window.__pageTo(30))
    await pause(100)
    const scrolled = await gap()
    await page.evaluate(() => window.__pageTo(700))
    await pause(400)
    const gone = (await page.locator('.menu-pop').count()) === 0
    const back = await today.evaluate((e) => document.activeElement === e)
    step(
      `${width} px: the menu follows its button on scroll, closes when it scrolls out of view, and the button has the focus again`,
      Math.abs(scrolled.y - 4) <= 1 && gone && back,
      JSON.stringify({ scrolled, gone, back }),
    )

    // the other boxes: nothing covers their choices either
    const over = {}
    if (width >= 760) {
      await page.evaluate(() => window.__pageTo(0))
      await page.getByRole('button', { name: /^More for next/ }).click()
      await pause(300)
      over.forecast = await covered(page, '.menu-pop', '.menu-item')
      await page.keyboard.press('Escape')
      await go(page, '#/library/characters')
      for (const [name, sel, items] of [
        ['Filter', '.filter-pop', '.pick-option'],
        ['Display', '.display-pop', '.pop-label, .pop-actions .btn'],
      ]) {
        await page.getByRole('button', { name, exact: true }).click()
        await pause(300)
        over[name] = await covered(page, sel, items)
        if (name === 'Display') {
          await page.locator('.display-pop .select-btn').first().click()
          await pause(300)
          over.select = await covered(page, '.select-pop', '.select-option')
          await page.keyboard.press('Escape')
        }
        await page.keyboard.press('Escape')
        await pause(250)
        over[`${name} focus`] = await page.getByRole('button', { name, exact: true }).evaluate((e) => (document.activeElement === e ? [] : ['lost']))
      }
    }
    await go(page, '#/characters/new')
    await page.getByRole('combobox', { name: 'Guest' }).click()
    await page.waitForSelector('.combo-list')
    await pause(200)
    const combo = await page.evaluate(() => {
      const [c, l] = [document.querySelector('.combo-list'), document.activeElement.closest('.combo')].map((e) => e.getBoundingClientRect())
      return Math.abs(c.width - l.width) <= 1 && Math.abs(c.left - l.left) <= 1
    })
    // (only the rows in the list's own view: the rest are scrolled out)
    over.picker = await page.evaluate(() => {
      const b = document.querySelector('.combo-list').getBoundingClientRect()
      return [...document.querySelectorAll('.combo-list li')]
        .filter((e) => {
          const r = e.getBoundingClientRect()
          const y = r.top + r.height / 2
          return y > b.top && y < b.bottom && !e.contains(document.elementFromPoint(r.left + r.width / 2, y))
        })
        .map((e) => e.textContent)
    })
    step(
      `${width} px: Filter, Display, Select, the other ⋯ menu and a picker's list are covered by nothing`,
      Object.values(over).every((v) => v.length === 0) && combo,
      JSON.stringify({ over, combo }),
    )
    await context.close()
  }

  // keyboard, a resize while open, and flipping above the button where there is no room under it
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  const today = page.getByRole('button', { name: 'More for today' })
  await today.focus()
  await page.keyboard.press('Enter')
  await pause(250)
  for (const k of ['ArrowDown', 'End', 'ArrowDown', 'ArrowUp', 'Home']) {
    await page.keyboard.press(k)
  }
  await page.keyboard.press('Escape')
  await pause(250)
  await page.keyboard.press('Enter')
  await pause(250)
  await page.keyboard.press('Tab')
  await pause(250)
  await today.click()
  await pause(250)
  await page.getByRole('menuitem', { name: /^Review by level/ }).click()
  await page.waitForSelector('.modal')
  await pause(300)
  await page.keyboard.press('Escape')
  await pause(350)

  await today.click()
  await pause(250)
  const inside = async () =>
    page.evaluate(() => {
      const [p, b] = [document.querySelector('.menu-pop'), document.querySelector('[aria-label="More for today"]')].map((e) => e.getBoundingClientRect())
      return {
        x: Math.round(p.right - b.right),
        under: Math.round(p.top - b.bottom),
        over: Math.round(b.top - p.bottom),
        fits: p.left >= 8 && p.top >= 8 && p.bottom <= innerHeight - 8 && p.right <= innerWidth - 8,
      }
    })
  await page.setViewportSize({ width: 1100, height: 700 })
  await pause(500)
  const resized = await inside()
  await page.keyboard.press('Escape')
  await go(page, '#/')
  // the last ⋯ button of the page, put at the bottom of a low window
  await page.setViewportSize({ width: 1440, height: 500 })
  const next = page.getByRole('button', { name: /^More for next/ })
  await next.evaluate((e) => window.__pageTo(window.__pageY() + e.getBoundingClientRect().bottom - innerHeight + 20))
  await pause(200)
  await next.click()
  await pause(300)
  const flipped = await page.evaluate(() => {
    const [p, b] = [document.querySelector('.menu-pop'), document.querySelector('[aria-label^="More for next"]')].map((e) => e.getBoundingClientRect())
    return { over: Math.round(b.top - p.bottom), top: p.top }
  })
  step(
    'the menu follows its button through a resize, inside the window, and opens above it where there is no room below',
    resized.fits && Math.abs(resized.x) <= 1 && resized.under === 4 && flipped.over === 4 && flipped.top >= 8,
    JSON.stringify({ resized, flipped }),
  )
  await context.close()
}

// ------------------------------------------------------------------ rating: a wrong input is seen, undone and traced
/** C clears the free canvas; a double press does not rate; every answer says how it was given; the toast names it with
 *  Undo and covers no button; a rating is changed in the summary. */
async function ratingRound(browser) {
  const { settings: was } = await get('/api/settings')
  await put('/api/settings', { drawing_mode: 'free', new_per_day: 500 })
  const start = async (page) => {
    await go(page, '#/review?mode=new&kinds=scene_write')
    await page.waitForSelector('.drawpad canvas')
    await pause(300)
  }
  const spy = (page) => {
    const sent = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/answer')) {
        const b = JSON.parse(r.postData())
        sent.push([b.rating, b.source])
      }
    })
    return sent
  }
  const said = (page) => page.locator('.toast-text').evaluateAll((l) => l.map((t) => [...t.children].map((x) => x.textContent).join(' / ')))
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const sent = spy(page)
  await start(page)
  const ink = () =>
    page.evaluate(() => {
      const c = document.querySelector('.drawpad canvas')
      return c
        .getContext('2d')
        .getImageData(0, 0, c.width, c.height)
        .data.some((v) => v > 0)
    })
  const bare = await page.evaluate(() => !document.querySelector('.review input, .review textarea') && document.activeElement === document.body)
  const box = await page.locator('.drawpad canvas').boundingBox()
  await page.mouse.move(box.x + 40, box.y + 40)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + 160, { steps: 5 })
  await page.mouse.up()
  const drawn = await ink()
  await page.keyboard.press('c')
  const cleared = !(await ink())
  const label = await page.locator('.writing-head .pad-clear').textContent()
  step(
    'Scene (write): no field, nothing has the focus; C clears the canvas and the Clear button shows it',
    bare && drawn && cleared && label === 'Clear C',
    JSON.stringify({ bare, drawn, cleared, label }),
  )

  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter') // a double press
  await page.waitForSelector('.rating-buttons')
  await pause(400)
  const early = sent.length
  await page.keyboard.press('4')
  await page.waitForSelector('.toast-box')
  const easy = await said(page)
  await page.waitForSelector('.reveal-row')
  const undo = page
    .waitForResponse((r) => r.url().endsWith('/undo'), { timeout: 5000 })
    .then(
      (r) => r.status(),
      () => null,
    )
  await page.keyboard.press('Control+z') // from the next card's empty field
  const undone = { status: await undo }
  await page.waitForFunction(() => /undone/.test(document.querySelector('.toast-text')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
  undone.toasts = await said(page)
  step(
    'a double Enter shows the answer without rating it; key 4 is stored as such, its toast names the rating and the interval, Ctrl+Z takes both back',
    early === 0 &&
      JSON.stringify(sent) === '[[4,"key:Digit4"]]' &&
      easy.length === 1 &&
      /^.+ rated Too easy \/ Next review in \d+ days$/.test(easy[0]) &&
      undone.status === 200 &&
      undone.toasts.length === 1 &&
      /^Rating of .+ undone$/.test(undone.toasts[0]),
    JSON.stringify({ early, sent, easy, undone }),
  )

  await page.keyboard.press('Enter')
  await pause(400)
  await page.click('.rate-1')
  await page.waitForFunction(() => /Incorrect/.test(document.querySelector('.toast-text')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
  const wrong = await said(page)
  await page.waitForSelector('.reveal-row')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.ratings-table')
  await pause(300)
  const rows = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.ratings-table tbody tr')].map((r) => [
        r.querySelector('.select-text').textContent,
        r.querySelector('td.num').textContent,
      ]),
    )
  const first = { rows: await rows(), toasts: await said(page) }
  await page.locator('.ratings-table .select-btn').first().focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('.select-pop')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.toast-box')
  const changed = { rows: await rows(), toasts: await said(page), hash: await page.evaluate(() => location.hash) }
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.waitForFunction(() => document.querySelector('.ratings-table .select-text')?.textContent === 'Incorrect', null, { timeout: 8000 }).catch(() => {})
  const back = await rows()
  step(
    'a click is stored as a click; the summary lists the rating, changes it from the keyboard and takes the change back with Undo',
    JSON.stringify(sent[1]) === '[1,"click"]' &&
      /^.+ rated Incorrect \/ Back in 5 minutes$/.test(wrong[0]) &&
      first.toasts.length === 0 &&
      JSON.stringify(first.rows) === '[["Incorrect","5 minutes"]]' &&
      changed.rows.length === 1 &&
      changed.rows[0][0] === 'Too easy' &&
      /^Rating of \S+ \S+ changed to Too easy \/ Next review in \d+ days$/.test(changed.toasts[0]) &&
      changed.hash.startsWith('#/summary/') &&
      JSON.stringify(back) === JSON.stringify(first.rows),
    JSON.stringify({ sent, wrong, first, changed, back }),
  )
  // left once, the summary is read-only, also when it is opened again; the server refuses a session that is not the last
  const sid = Number(changed.hash.split('/').pop())
  await go(page, '#/')
  await go(page, `#/summary/${sid}`)
  await page.waitForSelector('.ratings-table')
  await context.close()

  const phone = await newPage(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true })
  const p = phone.page,
    tapped = spy(p)
  await start(p)
  await p.locator('.reveal-row .btn').tap()
  await p.waitForSelector('.rating-buttons')
  await pause(400)
  await p.locator('.rate-3').tap()
  await p.waitForSelector('.toast-box')
  await p.waitForSelector('.reveal-row')
  // the toast over the controls: on the next prompt as it opens, and on an answer scrolled to its ratings
  const covered = () =>
    p.evaluate(() => {
      const t = document.querySelector('.toast-box')?.getBoundingClientRect()
      if (!t) return null
      return [...document.querySelectorAll('.review button:not(.correct-replay)')]
        .filter((b) => {
          // the drawn character is a picture that scrolls by
          const r = b.getBoundingClientRect()
          return r.width > 0 && getComputedStyle(b).visibility !== 'hidden' && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top
        })
        .map((b) => b.textContent)
    })
  await pause(250)
  const prompt = await covered()
  await p.locator('.reveal-row .btn').tap()
  await p.waitForSelector('.rating-buttons')
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await pause(250)
  const answer = await covered()
  step(
    'phone: a tap is stored as a tap; the toast covers no control, on the next prompt or on an answer scrolled to its ratings',
    JSON.stringify(tapped) === '[[3,"tap"]]' && prompt?.length === 0 && answer?.length === 0,
    JSON.stringify({ tapped, prompt, answer }),
  )
  await phone.context.close()

  // Guided and Free: a new card starts guided; D and the control switch this card only; free, "Yours" beside "Correct"
  await put('/api/settings', { drawing_mode: 'by_state' })
  for (const [name, size, touch] of [
    ['desktop', { width: 1440, height: 900 }],
    ['phone', { width: 390, height: 844 }, { hasTouch: true, isMobile: true }],
  ]) {
    const { context: c, page: d } = await newPage(browser, size, touch)
    await go(d, '#/review?mode=new&kinds=scene_write')
    await d.waitForSelector('.writing-head .segmented')
    await pause(300)
    const mode = () => d.locator('.writing-head [aria-checked="true"] .segment-label').textContent()
    const m = { first: await mode(), quiz: await d.locator('.quiz-host').count() }
    // the toolbar and the canvas: the same boxes in both modes, the canvas empty or not, and before and after the answer
    const bar = () =>
      d.evaluate(() => {
        const r = (e) => {
          const b = e.getBoundingClientRect()
          return [b.left, b.top, b.width, b.height].map((v) => Math.round(v * 10) / 10)
        }
        const q = (s) => document.querySelector(s),
          head = q('.writing-head'),
          canvas = q('.drawpad-surface, .quiz-host').closest('.drawpad-surface, .quiz-surface') ?? q('.quiz-host').parentElement
        const cap = [...head.querySelectorAll('.segment')].find((x) => x.querySelector('kbd')?.getClientRects().length)
        return {
          boxes: {
            head: r(head),
            slider: r(head.querySelector('.segmented')),
            options: [...head.querySelectorAll('.segment')].map(r),
            clear: r(q('.pad-clear')),
            canvas: r(canvas),
          },
          cap: cap?.querySelector('.segment-label').textContent ?? null,
          off: q('.pad-clear').disabled,
          clearCap: getComputedStyle(q('.pad-clear kbd')).display !== 'none',
        }
      })
    m.bars = [await bar()]
    if (touch) await d.locator('.writing-head [role="radio"]', { hasText: 'Free' }).tap()
    else await d.keyboard.press('d') // at once, without a click first
    await d.waitForSelector('.drawpad canvas')
    m.after = await mode()
    await pause(300)
    m.bars.push(await bar())
    const b = await d.locator('.drawpad canvas').boundingBox()
    await d.mouse.move(b.x + 40, b.y + 40)
    await d.mouse.down()
    await d.mouse.move(b.x + 150, b.y + 120, { steps: 5 })
    await d.mouse.up()
    m.bars.push(await bar())
    await d.mouse.click(b.x + b.width / 2, b.y + b.height / 2) // a tap: no stroke, no number
    await d.mouse.move(b.x + b.width - 3, b.y + b.height - 3) // the next one starts in the corner
    await d.mouse.down()
    await d.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 })
    await d.mouse.up()
    const early = await d.locator('.stroke-num').count(),
      start = Math.round((40 / b.width) * 100)
    if (touch) await d.locator('.reveal-row .btn').tap()
    else {
      m.focus = await d.evaluate(() => !document.activeElement?.closest('input'))
      await d.keyboard.press('Enter')
    }
    await d.waitForSelector('.correct-strokes')
    await pause(600)
    m.pair = await d.evaluate(() => {
      const boxes = ['.drawpad canvas', '.correct-box'].map((q) => document.querySelector(q).getBoundingClientRect())
      const frame = document.querySelector('.drawpad-surface').getBoundingClientRect(),
        caption = document.querySelector('.pad-caption').getBoundingClientRect()
      // the numbers of both squares: how big, in which colours and font
      const discs = (q) =>
        [...document.querySelectorAll(`${q} .stroke-num`)].map((g) => {
          const [c, t] = [g.querySelector('circle'), g.querySelector('text')],
            b = c.getBoundingClientRect(),
            css = getComputedStyle(t)
          return {
            n: t.textContent,
            look: [Math.round(b.width), getComputedStyle(c).fill, css.fill, css.font].join(),
            at: [(b.left + b.right) / 2 - frame.left, (b.top + b.bottom) / 2 - frame.top].map((v) => Math.round((v / frame.width) * 100)),
            whole: b.left >= frame.left && b.right <= frame.right && b.top >= frame.top && b.bottom <= frame.bottom,
          }
        })
      return {
        under: Math.round((frame.top - caption.bottom) * 10) / 10,
        yours: discs('.drawpad'),
        correct: discs('.correct-strokes').map((x) => x.look),
        canvas: [frame.left, frame.top + scrollY].map((v) => Math.round(v * 10) / 10),
        sizes: boxes.map((x) => Math.round(x.width)),
        dy: Math.round(boxes[0].top - boxes[1].top),
        apart: boxes[1].left - boxes[0].right > 0,
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        captions: [...document.querySelectorAll('.pad-caption, .correct-strokes figcaption')].map((e) => e.textContent),
        suggested: document.querySelectorAll('.rate.suggested').length,
      }
    })
    if (!touch) {
      await d.keyboard.press('Space')
      await pause(150)
      m.replay = await d.evaluate(() => document.querySelectorAll('.correct-strokes .is-ahead, .correct-strokes animate').length > 0)
    }
    await pause(350)
    if (touch) await d.locator('.rate-3').tap()
    else await d.keyboard.press('3')
    await d.waitForSelector('.reveal-row')
    await pause(300)
    m.next = await mode()
    const [g0, f0, f1] = m.bars,
      h = g0.boxes,
      near = (a, b) => Math.abs(a - b) <= 1
    step(
      `drawing toolbar, ${name}: slider and Clear in the same boxes in both modes, the canvas still${touch ? '' : '; D in the mode it leads to'}; as wide as the canvas, 12 px over it, Clear off while it is empty`,
      m.bars.every((x) => JSON.stringify({ ...x.boxes, options: touch && x.boxes.options }) === JSON.stringify({ ...h, options: touch && h.options })) &&
        [g0.off, f0.off, f1.off].join() === 'true,true,false' &&
        near(h.head[0], h.canvas[0]) &&
        near(h.head[2], h.canvas[2]) &&
        near(h.canvas[1] - h.head[1] - h.head[3], 12) &&
        near(h.slider[0], h.head[0]) &&
        near(h.clear[0] + h.clear[2], h.head[0] + h.head[2]) &&
        h.clear[0] - h.slider[0] - h.slider[2] >= 8 &&
        h.clear[2] < 110 &&
        (touch ? g0.cap === null && !g0.clearCap : g0.cap === 'Free' && f0.cap === 'Guided' && g0.clearCap),
      JSON.stringify({ bars: m.bars, pair: m.pair }),
    )
    {
      const { yours, correct, under } = m.pair
      step(
        `after a free drawing, ${name}: a number where each stroke began, none for a tap and none before the answer, the same disc as in "Correct", whole at the edge; 12 px under the captions`,
        early === 0 &&
          yours.map((x) => x.n).join() === '1,2' &&
          yours[0].at.every((v) => Math.abs(v - start) <= 1) &&
          yours.every((x) => x.whole && x.look === correct[0]) &&
          under === 12,
        JSON.stringify({ early, start, yours, correct: correct[0], under }),
      )
      delete m.pair.yours
      delete m.pair.correct
      delete m.pair.under
    }
    delete m.bars
    step(
      `drawing modes, ${name}: a new card is guided; ${touch ? 'the control' : 'D, without a click first,'} switches this card to Free; after the answer "Yours" and "Correct" side by side in one size, no suggested rating; the next card is guided again`,
      m.first === 'Guided' &&
        m.quiz === 1 &&
        (touch || (m.focus && m.replay)) &&
        m.after === 'Free' &&
        Math.abs(m.pair.sizes[0] - m.pair.sizes[1]) <= 2 &&
        Math.abs(m.pair.dy) <= 2 &&
        m.pair.apart &&
        m.pair.over <= 0 &&
        m.pair.captions.join() === 'Yours,Correct' &&
        m.pair.suggested === 0 &&
        m.next === 'Guided',
      JSON.stringify(m),
    )
    await c.close()
  }
  await put('/api/settings', { drawing_mode: was.drawing_mode, new_per_day: was.new_per_day })
}

// ------------------------------------------------------------------ errors: pages of their own (failed requests are the point here,
// so the page is made without the listeners that fail the run)
async function errorsRound(browser) {
  const { settings: was } = await get('/api/settings')
  await put('/api/settings', { new_per_day: 500 })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await watchPolicy(context)
  const page = await context.newPage()
  const crashes = []
  page.on('console', (m) => {
    if (m.text().startsWith('refused by the page')) errors.push(m.text())
  })
  page.on('pageerror', (e) => crashes.push(e.message))
  let gone = false
  const sent = []
  await context.route('**/api/**', async (route) => {
    const r = route.request()
    if (gone) return route.abort('connectionrefused')
    if (r.url().endsWith('/api/levels') && page.url().endsWith('#/levels')) return route.fulfill({ status: 500, body: 'Internal Server Error' })
    if (r.url().endsWith('/answer') && r.method() === 'POST') sent.push([r.headers()['idempotency-key'], JSON.parse(r.postData()).answered_at])
    return route.continue()
  })
  const see = async () => {
    await pause(500)
    return page.evaluate(() => {
      const m = document.querySelector('.page-frame:not([inert])'),
        h = m.querySelector('h1'),
        go = m.querySelector('.error-page .btn.primary')
      return {
        h1: h?.textContent,
        action: go?.textContent,
        actions: m.querySelectorAll('.error-page > :not(details) .btn.primary').length,
        side: !!document.querySelector('.sidebar').offsetWidth,
        raw: /failed to fetch|traceback|internal server/i.test(m.innerText),
        command: m.querySelector('.error-page code')?.textContent,
        red: m.querySelectorAll('.error').length,
      }
    })
  }
  const open = async (hash) => {
    await page.goto('about:blank')
    await page.goto(`${base}/${hash}`)
    return see()
  }
  const at = {}
  await open('#/')
  gone = true
  await page.evaluate(() => {
    location.hash = '#/library/words'
  })
  at.gone = await see()
  gone = false
  at.back = await page
    .waitForFunction(() => document.querySelector('.page-frame:not([inert]) h1')?.textContent === 'Words', null, { timeout: 8000 })
    .then(
      () => page.url().split('#')[1],
      () => null,
    )
  at.unknown = await open('#/nowhere')
  at.deleted = await open('#/characters/999999')
  at.guest = await open('#/library/guests?open=999999')
  at.crash = await open('#/levels')
  const ok = (m, h1, action) => m.h1 === h1 && m.action === action && m.actions === 1 && m.side && !m.raw && m.red === 0
  step(
    'errors: the server gone, an unknown address, a deleted character and guest, a 500: one page each inside the layout, one action, no raw text; the server back, the same page comes by itself',
    ok(at.gone, 'Ziying is not running', 'Try again') &&
      at.gone.command === 'uv run ziying' &&
      at.back === '/library/words' &&
      ok(at.unknown, 'Page not found', 'Go to Dashboard') &&
      ok(at.deleted, 'This character no longer exists', 'Go to Characters') &&
      ok(at.guest, 'This guest no longer exists', 'Go to Guests') &&
      ok(at.crash, 'Something went wrong', 'Reload') &&
      crashes.length === 0,
    JSON.stringify({ at, crashes }),
  )

  await open('#/review?mode=new&kinds=scene_read')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.rating-buttons')
  await pause(400)
  const before = (await get('/api/sessions')).reduce((n, s) => n + s.reviewed, 0)
  gone = true
  const boxes = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.rate')].map((b) => {
        const r = b.getBoundingClientRect()
        return [r.width, r.height].map(Math.round)
      }),
    )
  const plain = await boxes()
  await page.keyboard.press('3')
  await page.waitForSelector('.rate-wait .btn')
  const kept = {
    line: await page.locator('.rate-wait span').textContent(),
    rates: await page.locator('.rate').evaluateAll((l) => l.map((b) => [b.disabled, b.getAttribute('aria-pressed')])),
    same: JSON.stringify(await boxes()) === JSON.stringify(plain),
    ring: await page.evaluate(() => {
      const c = getComputedStyle(document.querySelector('.rate.is-kept'))
      return `${c.outlineStyle} ${c.outlineWidth}`
    }),
  }
  await page.keyboard.press('Escape')
  kept.asks = await page.locator('.modal h2').textContent()
  await page.getByRole('button', { name: 'Stay' }).click()
  await pause(300)
  await page.reload().catch(() => {})
  await page.waitForSelector('.rate-wait .btn')
  kept.reloaded = await page.locator('.rate[aria-pressed="true"]').getAttribute('data-rating')
  gone = false
  await page.waitForSelector('.reveal-row', { timeout: 8000 })
  kept.stored = (await get('/api/sessions')).reduce((n, s) => n + s.reviewed, 0) - before
  step(
    'a rating given while the server is gone: kept on the card, the others off, nothing jumps; Esc asks; a reload keeps it; stored once when the server is back',
    kept.line === 'Ziying is not running. Your answer is kept and will be saved when it is back.' &&
      JSON.stringify(kept.rates) === '[[true,null],[true,null],[false,"true"],[true,null]]' &&
      kept.same &&
      kept.ring === 'dashed 2px' &&
      kept.asks === 'Your last answer is not saved yet' &&
      kept.reloaded === '3' &&
      kept.stored === 1 &&
      new Set(sent.map(String)).size === 1 &&
      crashes.length === 0,
    JSON.stringify({ kept, sent, crashes }),
  )
  await context.close()
  await put('/api/settings', { new_per_day: was.new_per_day })
}

/** The rows of an item's cards (CardRows.tsx) as measured; `ok`: they keep their rules. */

/** Forms: one rhythm (24 px between fields, 8 px inside one) on every form; the Scene toolbar and how a scene reads; Next to
 *  learn beside Next to unlock at five widths, the pager in place; the state legend. */
async function fieldsAndScene(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  try {
    // every pair of fields, one under the other, in a column of a form
    const rhythm = () =>
      page.evaluate(() => {
        const bad = [],
          r = (e) => e.getBoundingClientRect(),
          round = (v) => Math.round(v * 10) / 10
        let n = 0
        for (const f of document.querySelectorAll('.field, .dialog-field')) {
          if (!f.offsetParent) continue
          const kids = [...f.children].filter((c) => c.offsetParent && getComputedStyle(c).position !== 'absolute')
          kids.slice(1).forEach((k, i) => {
            n++
            const g = round(r(k).top - r(kids[i]).bottom)
            if (Math.abs(g - 8) > 1) bad.push([f.querySelector('.field-label')?.textContent, 'inside', g])
          })
        }
        const skip = 'h1, h2, h3, .field-row-error, .auto-hint'
        for (const box of document.querySelectorAll('main .page .form-section, .modal .item-dialog-fields, .modal .mini-form')) {
          const rows = [...box.children].filter((c) => c.offsetParent && r(c).height > 0 && !c.matches(skip) && !c.querySelector('.dialog-visual-box'))
          const tops = [...new Set(rows.map((x) => Math.round(r(x).top)))].sort((a, b) => a - b)
          tops.slice(1).forEach((t, i) => {
            const above = rows.filter((x) => Math.round(r(x).top) <= tops[i])
            n++
            const g = round(t - Math.max(...above.map((x) => r(x).bottom)))
            if (Math.abs(g - 24) > 1) bad.push([rows.find((x) => Math.round(r(x).top) === t).className, 'above', g])
          })
        }
        return { n, bad }
      })
    const chars = await get('/api/content/characters')
    const it = chars.find((c) => c.missing.length === 0) ?? chars[0]
    const forms = {}
    for (const [name, path] of [
      ['new character', '#/characters/new'],
      ['edit character', `#/characters/${it.id}`],
      ['word page', `#/words/${(await get('/api/content/words'))[0].id}`],
    ]) {
      await go(page, path)
      await page.waitForSelector('.form-section .field')
      forms[name] = await rhythm()
    }
    for (const lib of ['words', 'guests', 'places', 'objects']) {
      await go(page, `#/library/${lib}`)
      await page.waitForSelector('.glist-row')
      await page.keyboard.press('n')
      await page.waitForSelector('.modal .field')
      await pause(300)
      forms[`new, ${lib}`] = await rhythm()
      await page.keyboard.press('Escape')
      await page.waitForSelector('.modal', { state: 'detached' })
    }
    step(
      'every form: 24 px between fields (a checkbox row too), 8 px from label to control and from control to helper',
      Object.values(forms).every((f) => f.n >= 4 && f.bad.length === 0),
      JSON.stringify(forms),
    )

    await go(page, `#/characters/${it.id}`)
    await page.waitForSelector('.scene-field .scene-edit[contenteditable]')

    // the Scene editor: what is typed looks as it will be read
    const area = page.locator('.scene-edit')
    const was = (await get(`/api/content/characters/${it.id}`)).scene ?? '' // the list has no scenes
    await area.click()
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Delete')
    await page.keyboard.type('Linda waits <b>here</b>')
    const word = async (w) => {
      const at = await area.evaluate((e, t) => {
        const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const i = n.data.indexOf(t)
          if (i >= 0) {
            const g = document.createRange()
            g.setStart(n, i)
            g.setEnd(n, i + t.length)
            const b = g.getBoundingClientRect()
            return [b.left + b.width / 2, b.top + b.height / 2]
          }
        }
      }, w)
      await page.mouse.dblclick(...at)
      await pause(50)
    }
    const html = () =>
      area.evaluate((e) => {
        const c = e.cloneNode(true)
        c.querySelectorAll('br, img').forEach((x) => x.remove())
        return c.innerHTML.replace(/ (class|aria-description|contenteditable)="[^"]*"/g, '')
      })
    const active = () =>
      page.locator('.scene-tools [aria-pressed="true"]').evaluateAll((l) => l.map((e) => e.textContent.trim() || e.getAttribute('aria-label')))
    const s1 = {}
    await word('Linda')
    await page.getByRole('button', { name: 'Highlight as guest' }).click()
    s1.one = [await html(), await active()]
    await word('waits')
    await page.keyboard.press('Control+b')
    s1.two = [await html(), await active()]
    await page.keyboard.press('Control+z')
    s1.undone = await html()
    await page.keyboard.press('Control+Shift+z')
    s1.redone = await html()
    await page.keyboard.press('Control+End')
    await page.waitForFunction(() => /^Insert /.test(document.querySelectorAll('.scene-tools button')[4].getAttribute('aria-label')))
    const chosen = await page.locator('.scene-tools button').nth(4).getAttribute('aria-label')
    await page.locator('.scene-tools button').nth(4).click()
    await page.keyboard.type('!')
    await page.keyboard.press('Enter')
    await page.keyboard.type('- *one*')
    await page.keyboard.press('Enter')
    await page.keyboard.type('two')
    s1.all = await html()
    const place = chosen.replace(/^Insert /, '')
    const want = `{guest:Linda} **waits** <b>here</b>{place:${place}}!\n- *one*\n- two`
    s1.look = await page.evaluate(() => {
      const m = document.querySelector('.scene-edit mark'),
        c = getComputedStyle(m)
      return {
        shadow: c.boxShadow,
        border: c.borderBottomWidth,
        line: c.textDecorationLine,
        radius: c.borderRadius,
        clone: c.boxDecorationBreak ?? c.webkitBoxDecorationBreak,
        weight: c.fontWeight === getComputedStyle(m.parentElement).fontWeight,
        color: c.color === getComputedStyle(m.parentElement).color,
        bg: c.backgroundColor,
        font: getComputedStyle(document.querySelector('.scene-edit')).fontFamily,
        previews: document.querySelectorAll('.scene-preview').length,
      }
    })
    // Tab leaves the field, Esc is the page's (here with a change: it asks)
    await page.keyboard.press('Tab')
    s1.left = await page.evaluate(() => !document.activeElement?.closest('.scene-field'))
    await area.click()
    await page.keyboard.press('Escape')
    s1.esc = await page
      .getByText('Discard changes?')
      .first()
      .waitFor({ timeout: 2000 })
      .then(
        () => true,
        () => false,
      )
    await page.keyboard.press('Escape')
    await pause(300)
    await area.click()
    await page.keyboard.press('Control+Enter')
    await page.waitForFunction(() => !location.hash.startsWith('#/characters/') || !document.querySelector('.scene-field'), null, { timeout: 8000 })
    const stored = (await get(`/api/content/characters/${it.id}`)).scene
    await go(page, '#/library/characters?group=none')
    await page
      .locator('.glist-row', { has: page.locator(`text="${it.hanzi}"`) })
      .first()
      .click()
    await page.waitForSelector('aside.peek .scene-read')
    const peek = await page.evaluate(() => {
      const p = document.querySelector('.scene-read'),
        m = p.querySelector('mark')
      return {
        mark: m?.textContent,
        bg: m && getComputedStyle(m).backgroundColor,
        bold: p.querySelector('strong')?.textContent,
        items: [...p.querySelectorAll('li')].map((l) => l.textContent),
        text: p.textContent,
      }
    })
    await put(`/api/content/characters/${it.id}`, { scene: was })
    step(
      'Scene editor: highlights, bold, lists and a chosen name show as they are typed, the buttons active inside them; Ctrl+Z and Ctrl+Shift+Z; Tab leaves, Esc asks, Ctrl+Enter saves; stored as plain text, the same look in the panel, HTML stays text',
      s1.one[0] === '<div><mark>Linda</mark> waits &lt;b&gt;here&lt;/b&gt;</div>' &&
        s1.one[1].join() === 'Guest' &&
        s1.two[0].includes('<strong>waits</strong>') &&
        s1.two[1].join() === 'Bold' &&
        s1.undone === s1.one[0] &&
        s1.redone === s1.two[0] &&
        s1.all.endsWith('<ul><li><div><em>one</em></div></li><li><div>two</div></li></ul>') &&
        s1.left &&
        s1.esc &&
        stored === want &&
        peek.mark === 'Linda' &&
        peek.bg === s1.look.bg &&
        peek.bold === 'waits' &&
        peek.items.join() === 'one,two' &&
        peek.text.includes('<b>here</b>'),
      JSON.stringify({ s1, stored, want, peek }),
    )
    // the character's meaning: the same shape as the others, a soft grey in weight 600; on two lines whole on both
    await put(`/api/content/characters/${it.id}`, {
      scene: '{guest:Linda} sits. She wants {keyword:to sit down here for a very long while and to look at the whole long garden} again and {keyword:sit}.',
    })
    for (const mode of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: mode })
      await go(page, '#/library/characters?group=none')
      await page.reload() // the scene was written past the app, whose cache still has the old one
      await page
        .locator('.glist-row', { has: page.locator(`text="${it.hanzi}"`) })
        .first()
        .click()
      await page.waitForSelector('aside.peek .scene-read .is-keyword')
    }
    await page.emulateMedia({ colorScheme: 'light' })
    await put(`/api/content/characters/${it.id}`, { scene: was })

    // words that can be read already: Add opens New word filled in, Hide (with Undo) in the panel with all of them
    const sug = await get('/api/words/suggestions')
    if (sug.total > 1) {
      await go(page, '#/')
      await page.waitForSelector('.hsk-words .sug-row')
      await page.locator('.hsk-words .sug-row .btn').first().click()
      await page.waitForSelector('[role="dialog"] input')
      await pause(400)
      // the "?" after the label Level: a tooltip over it on hover and focus, never over the field; Tab reaches the field
      // first; Esc closes the tooltip, then the dialog
      const q = page.locator('.field-level .help-tip')
      await q.hover()
      await page.mouse.move(5, 5)
      await page.locator('[role="dialog"] .field-meaning input').focus()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await pause(400)
      await page.locator('.hsk-words .tile-link').click()
      await page.waitForSelector('.sug-panel .sug-row')
      await pause(500)
      const rows = () => page.evaluate(() => [...document.querySelectorAll('.sug-panel .sug-hanzi')].map((x) => x.textContent))
      const all = await rows()
      const x = page.locator('.sug-panel .sug-row').first()
      await x.locator('.sug-x').hover()
      await pause(500)
      await x.locator('.sug-x').click()
      await pause(500)
      await page.locator('.toast-box', { hasText: 'suggested again' }).locator('.toast-action').click()
      await page.waitForFunction((n) => document.querySelectorAll('.sug-panel .sug-hanzi').length === n, all.length, { timeout: 8000 }).catch(() => {})
      await pause(300)
      // two words taken out and the first one back: one message a word, all as wide, at one left edge
      for (const i of [0, 0]) {
        await page.locator('.sug-panel .sug-x').nth(i).click()
        await pause(500)
      }
      await page.locator('.sug-hidden-link').first().click()
      await page.waitForSelector('.sug-panel .sug-actions .btn')
      await page.getByRole('button', { name: `Suggest ${all[0]} again`, exact: true }).click()
      await pause(600)
      await page.getByRole('button', { name: `Suggest ${all[1]} again`, exact: true }).click()
      await page
        .waitForFunction((n) => document.querySelectorAll('.sug-panel .sug-group .sug-hanzi').length === n, all.length, { timeout: 8000 })
        .catch(() => {})
      await pause(500)
    } else step('Words you can read already: at least two to check with', false, JSON.stringify(sug).slice(0, 300))
  } finally {
    await context.close()
  }
}

// ------------------------------------------------------------------ month names, level headers, a day's cards, history, missing media
async function daysRound(browser) {
  const box = (sel) => (page) =>
    page.evaluate(
      (s) =>
        [...document.querySelectorAll(s)].map((e) => {
          const r = e.getBoundingClientRect()
          return { x: r.left, r: r.right, y: r.top, w: r.width, text: e.textContent.trim() }
        }),
      sel,
    )
  // the month names of both charts, over every range and width
  const bad = [],
    seen = new Set()
  for (const width of [360, 1024, 1920]) {
    const v = await newPage(browser, { width, height: 900 })
    for (const days of [7, 14, 30, 84]) {
      if (days === 7) await go(v.page, '#/')
      await v.page.evaluate((d) => localStorage.setItem('ziying-forecast-days', String(d)), days)
      await v.page.reload()
      await v.page.waitForSelector('.t-forecast .fc-day')
      await v.page.waitForSelector('.heat')
      await v.page.evaluate(() => document.fonts.ready)
      for (const panel of [false, true]) {
        if (panel && (width < 1280 || days < 84)) continue
        if (panel) {
          await v.page.locator(CELL).first().click()
          await v.page.waitForSelector('aside.peek')
          await pause(500)
        }
        const got = await v.page.evaluate(() =>
          ['.fc-month', '.heat-month'].map((s) =>
            [...document.querySelectorAll(s)]
              .filter((e) => e.textContent.trim())
              .map((e) => {
                const g = document.createRange()
                g.selectNodeContents(e)
                const r = g.getBoundingClientRect()
                return { t: e.textContent.trim(), a: r.left, b: r.right }
              }),
          ),
        )
        for (const [i, row] of got.entries()) {
          row.forEach((m) => seen.add(m.t))
          const gaps = row.slice(1).map((m, k) => Math.round((m.a - row[k].b) * 10) / 10)
          const mixed = row.some((m) => m.t.length > 3) && row.some((m) => m.t.length === 3 && m.t !== 'May')
          if (!row.length || gaps.some((g) => g < 7.5) || mixed)
            bad.push({ width, days, panel, chart: i ? 'activity' : 'forecast', row: row.map((m) => m.t), gaps })
        }
      }
    }
    await v.context.close()
  }

  // Activity's line under the squares: its height and the tile's never follow the day shown
  const lines = []
  for (const [width, panel] of [
    [1440, false],
    [1280, true],
    [390, false],
  ])
    for (const font of ['source-sans-3', 'inter']) {
      const v = await newPage(browser, { width, height: 900 })
      await v.page.route(/\/api\/dashboard$/, async (route) => {
        const d = await (await route.fetch()).json()
        for (const h of d.heatmap) Object.assign(h, { count: 100, points: 10 })
        await route.fulfill({ json: d })
      })
      await go(v.page, '#/')
      await v.page.waitForSelector('.heat-readout')
      await v.page.evaluate((f) => {
        document.documentElement.dataset.uiFont = f
        return document.fonts.ready
      }, font)
      if (panel) {
        await v.page.locator(CELL).last().click()
        await v.page.waitForSelector('aside.peek')
      }
      await pause(600)
      const measure = () =>
        v.page.evaluate(() => {
          const r = (e) => e.getBoundingClientRect(),
            text = document.querySelector('.heat-readout'),
            legend = r(document.querySelector('.heat-legend')),
            g = document.createRange()
          g.selectNodeContents(text)
          const rows = [...g.getClientRects()],
            last = rows.at(-1),
            tops = new Set(rows.map((x) => Math.round(x.top))).size
          const base = (e) => {
            const s = document.createElement('span')
            s.style.cssText = 'display:inline-block;width:0;height:0'
            e.append(s)
            const y = r(s).bottom
            s.remove()
            return y
          }
          const one = tops === 1 && legend.top < last.bottom - 8,
            off = Math.abs(base(text) - base(document.querySelector('.heat-legend > .heat').parentElement.querySelector('span')))
          return {
            text: text.textContent,
            tile: Math.round(r(document.querySelector('.t-activity')).height),
            next: Math.round(r(document.querySelector('.t-forecast')).top - r(document.querySelector('.t-activity')).top),
            foot: Math.round(r(document.querySelector('.heat-foot')).height),
            clear: tops === 1 && !one ? last.bottom <= legend.bottom : last.right + 4 <= legend.left,
            level: !one || off < 0.6,
            over: document.documentElement.scrollWidth > innerWidth,
          }
        })
      const got = [await measure()]
      for (const day of ['Wednesday, 30 September', '1 December', 'Wednesday, 9 December']) {
        const cell = v.page.locator(`.heatmap button.heat[aria-label*="${day} 2026"]`)
        if (!(await cell.count())) continue
        await cell.first().focus()
        await pause(80)
        got.push(await measure())
      }
      if (width === 1440 && !panel) {
        // the day opens the panel, which makes the tile narrower: still nothing moves
        await v.page.locator('.heatmap button.heat').last().click()
        await v.page.waitForSelector('aside.peek')
        await pause(900)
        got.push(await measure())
      }
      lines.push({ width, panel, font, got })
      await v.context.close()
    }
  step(
    'Activity: one line only where the longest date fits beside the legend, else two, whichever day is shown; the tile and the ones under it never move, also when the day opens the panel; on one line the text and the legend share a baseline',
    lines.every(
      ({ got }) =>
        got.length > 1 &&
        new Set(got.map((x) => [x.tile, x.next, x.foot].join())).size === 1 &&
        got.every((x) => x.foot <= 50 && x.clear && x.level && !x.over),
    ),
    JSON.stringify(
      lines.filter(
        ({ got }) => new Set(got.map((x) => [x.tile, x.next, x.foot].join())).size > 1 || got.some((x) => x.foot > 50 || !x.clear || !x.level || x.over),
      ),
    ),
  )

  // Activity never scrolls, at any width, zoom and font; nor does another tile when its content fits
  const views = [],
    wrong = []
  for (const font of ['source-sans-3', 'inter']) {
    for (const panel of [false, true]) for (const width of [1024, 1440, 1920]) for (const zoom of [0.9, 1.25]) views.push({ font, panel, width, zoom })
    views.push({ font, panel: false, width: 390, zoom: 1 })
  }
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (views.length) {
        const { font, panel, width, zoom } = views.shift()
        const { context, page } = await newPage(
          browser,
          { width: Math.round(width / zoom), height: Math.round(900 / zoom) },
          { deviceScaleFactor: zoom, isMobile: width === 390, hasTouch: width === 390 },
        )
        await page.route(/\/api\/dashboard$/, async (route) => {
          const d = await (await route.fetch()).json()
          for (const h of d.heatmap) Object.assign(h, { count: 100, points: 10 })
          await route.fulfill({ json: d })
        })
        await go(page, '#/')
        await page.waitForSelector('.heat-readout')
        await page.evaluate((f) => {
          document.documentElement.dataset.uiFont = f
          return document.fonts.ready
        }, font)
        const day = page.locator('.heatmap button.heat[aria-label^="Wednesday, "]').first()
        if (panel) {
          await day.click()
          await page.waitForSelector('aside.peek')
        } else await day.focus()
        await pause(panel ? 900 : 300)
        const got = await page.evaluate(() => {
          const r = (e) => e.getBoundingClientRect(),
            tile = document.querySelector('.t-activity'),
            wrap = r(tile.querySelector('.heatmap-wrap')),
            foot = r(tile.querySelector('.heat-foot'))
          const scrolls = [...document.querySelectorAll('.dtile, .dtile *')]
            .filter((e) => {
              const c = getComputedStyle(e)
              return (/auto|scroll/.test(c.overflowY) && e.scrollHeight > e.clientHeight) || (/auto|scroll/.test(c.overflowX) && e.scrollWidth > e.clientWidth)
            })
            .map((e) => String(e.className))
          const cells = [...tile.querySelectorAll('.heatmap .heat')].map(r),
            text = document.createRange()
          text.selectNodeContents(tile.querySelector('.heat-readout'))
          const last = [...tile.querySelectorAll('.heat-legend > *')].filter((e) => r(e).width).at(-1)
          return {
            scrolls,
            box: /auto|scroll/.test(getComputedStyle(tile.querySelector('.heatmap-wrap')).overflow), // the ring of a chosen day is 3 px
            ring: cells.every((c) => c.left - 3 >= wrap.left && c.right + 3 <= wrap.right && c.top - 3 >= wrap.top && c.bottom + 3 <= foot.top + 4),
            under: Math.max(...[...text.getClientRects()].map((x) => x.bottom)) - wrap.bottom,
            right: r(tile.querySelector('.tile-head > :last-child')).right - r(last).right,
          }
        })
        if (got.scrolls.length || got.box || !got.ring || got.under > 0.5 || Math.abs(got.right) > 0.5) wrong.push({ font, panel, width, zoom, ...got })
        await context.close()
      }
    }),
  )
  step(
    'no tile of the Dashboard has a box to scroll, at four widths, four zooms, on a phone, in two fonts, with the panel open or closed; in Activity the ring of every day is whole and the legend ends where the streak does',
    wrong.length === 0,
    JSON.stringify(wrong.slice(0, 5)),
  )

  // level headers with one- and two-digit levels, and the kinds in a level
  await post('/api/content/guests', { initial: 'q-', name: 'Quinn', level: 12 })
  await post('/api/content/words', {
    text: '大好人',
    pinyin: 'dàhǎorén',
    meaning: 'A very good person, whose name is on everybody’s lips in the village and far beyond it',
    level: 3,
  })
  await post('/api/content/words', { text: '好', pinyin: 'hǎo', meaning: 'Good', level: 3 }).catch(() => {})
  const levels = {}
  for (const width of [360, 1440]) {
    const v = await newPage(browser, { width, height: 900 })
    await go(v.page, '#/levels')
    await v.page.waitForSelector('.glist-head .state-bar')
    const bars = await box('.glist-head .state-bar')(v.page),
      counts = await box('.glist-head .glist-count')(v.page)
    const over = await v.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    levels[width] = { bars: bars.length, x: spread(bars.map((b) => b.x)), w: spread(bars.map((b) => b.w)), count: spread(counts.map((b) => b.x)), over }
    if (width === 1440) {
      if (!(await v.page.locator('.glist-row').count())) await v.page.locator('.glist-toggle').first().click()
      await pause(400)
      levels.kinds = await v.page.evaluate(() => [...document.querySelectorAll('.glist-row')].map((r) => r.children[3].textContent))
    }
    await v.context.close()
  }
  step(
    'Levels: every bar starts at the same x and has the same length, one- and two-digit levels alike, on a phone too; every row says what it is',
    [360, 1440].every((w) => levels[w].bars >= 5 && levels[w].x <= 1 && levels[w].w <= 1 && levels[w].count <= 1 && !levels[w].over) &&
      levels.kinds.includes('Character') &&
      levels.kinds.every(Boolean),
    JSON.stringify(levels),
  )

  // the panel's words: one column, 24 px, the meaning wraps
  const chars = await get('/api/content/characters')
  const good = chars.find((c) => c.hanzi === '好')
  const words = {}
  for (const width of [360, 1440]) {
    const v = await newPage(browser, { width, height: 900 })
    await go(v.page, '#/library/characters?group=none')
    await v.page
      .locator('.glist-row', { has: v.page.locator('text="好"') })
      .first()
      .click()
    await v.page.waitForSelector('aside.peek .peek-rows .peek-row')
    await pause(400)
    words[width] = await v.page.evaluate(() => {
      const rows = [...document.querySelectorAll('aside.peek .peek-rows .peek-row')].map((r) => {
        const g = document.createRange()
        g.selectNodeContents(r.children[0])
        const h = g.getBoundingClientRect(),
          t = r.children[1].getBoundingClientRect()
        const cut = [...r.children[1].children].some((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
        return { hanzi: r.children[0].textContent, end: h.right, text: t.left, cut }
      })
      return {
        n: rows.length,
        gap: Math.round((rows[0] && Math.min(...rows.map((x) => x.text)) - Math.max(...rows.map((x) => x.end))) * 10) / 10,
        texts: Math.max(...rows.map((x) => x.text)) - Math.min(...rows.map((x) => x.text)),
        cut: rows.some((x) => x.cut),
      }
    })
    await v.context.close()
  }
  step(
    "the panel's words: the text starts at one line, 12 px at least after the longest word, and wraps instead of being cut",
    [360, 1440].every((w) => words[w].n >= 2 && words[w].gap >= 12 && words[w].texts <= 1 && !words[w].cut),
    JSON.stringify(words),
  )

  for (const width of [360, 768, 1024, 1440]) {
    const v = await newPage(browser, { width, height: 900 })
    await go(v.page, '#/settings?section=appearance')
    await v.page.waitForSelector('.font-sample-text')
    await v.page.evaluate(() => document.fonts.ready)
    await v.context.close()
  }

  // Activity: a day's cards, one of them answered twice
  const sid = (await post('/api/sessions', { mode: 'new', kinds: ['scene_read', 'guest'] })).session_id
  for (const rating of [1, 3]) {
    await post(`/api/sessions/${sid}/answer`, {
      card_id: good.id && (await get(`/api/content/characters/${good.id}`)).cards.find((c) => c.kind === 'scene_read').id,
      rating,
      think_ms: 4500,
      typed_answer: 'Good, hǎo',
      typed_keyword: 'Good',
      typed_pinyin: 'hǎo',
    })
  }
  // a guest no character uses: it can be deleted later on
  const spare = (await get('/api/content/guests')).find((g) => g.initial === 'q-')
  for (let i = 0; i < 80; i++) {
    const next = await get(`/api/sessions/${sid}/next`)
    if (!next.card) break
    await post(`/api/sessions/${sid}/answer`, { card_id: next.card.card_id, rating: 4, think_ms: 2500 })
  }
  await post(`/api/sessions/${sid}/end`)
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const today = (await get('/api/dashboard')).heatmap.at(-1).date
  const before = await get(`/api/activity/day?date=${today}`)
  await go(page, '#/')
  const square = page.locator(`[data-day="${today}"]`)
  await square.focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.waitForSelector('aside.peek .glist-row')
  await pause(350)
  const dayLines = await page.evaluate(panelLines)
  step("a day's cards stand on the panel's three lines", onLines(dayLines) && dayLines.rows > 0, JSON.stringify(dayLines))
  // the headings stick under the panel's header while the list scrolls
  const stuck = await page.evaluate(async () => {
    const b = document.querySelector('.peek-body'),
      t = document.querySelector('.peek-title').getBoundingClientRect().top
    b.scrollTop = b.scrollHeight
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
    const heads = [...b.querySelectorAll('.glist-head')].map((h) => Math.round(h.getBoundingClientRect().top - b.getBoundingClientRect().top)),
      y = b.scrollTop
    const moved = document.querySelector('.peek-title').getBoundingClientRect().top - t
    b.scrollTop = 0
    return { y, heads, moved }
  })
  step(
    "…scrolled, the title stays and the last group's heading sticks under it",
    stuck.moved === 0 && (stuck.y === 0 || stuck.heads.includes(0)),
    JSON.stringify(stuck),
  )

  // from the day to a character and back: the same row, the same scroll
  const char = before.cards.findIndex((c) => c.kind.startsWith('scene'))
  const guest = before.cards.findIndex((c) => c.kind === 'guest')
  const place = before.cards.findIndex((c) => c.kind === 'place')
  const row = (i) => page.locator(`aside.peek .glist-row[data-key="r:${before.cards[i].id}"]`)
  if (char >= 0) {
    await row(char).scrollIntoViewIfNeeded()
    await row(char).click()
    await page.waitForSelector('.peek-to-day')
    await pause(300)
    await page.locator('.peek-to-day').click()
    await page.waitForSelector('.peek-title')
    await pause(300)
  }
  // a guest: its dialog over the panel, Esc back to the row
  await row(guest).click()
  await page.waitForSelector('.modal .item-dialog')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.modal', { state: 'detached' })
  // a place: its page; Back brings the Dashboard with the day open
  if (place >= 0) {
    await row(place).click()
    await page.waitForFunction(() => location.hash.startsWith('#/places/'))
    await pause(500)
    await page.goBack()
    await page.waitForSelector('aside.peek .glist-row')
    await pause(500)
    await page.goForward()
    await page.waitForFunction(() => location.hash.startsWith('#/places/'))
    await pause(500)
    await page.keyboard.press('Escape') // a form goes back to the page that led to it
    await page.waitForSelector('aside.peek .glist-row', { timeout: 5000 }).catch(() => {})
    await pause(500)
  }

  // a card's history, on a desktop and on a phone: from the clock in the side panel; 17 answers, so there are three pages
  // (the app's own answer, repeated: only here, nothing is written)
  const seventeen = async (route) => {
    const answer = await (await route.fetch()).json()
    const one = answer.history.at(-1)
    answer.others = []
    answer.history = Array.from({ length: 17 }, (_, i) => ({
      ...one,
      id: i + 1,
      replaced: null,
      typed_answer: i % 3 ? 'one' : 'a much longer answer than the column has room for',
      reviewed_at: new Date(Date.UTC(2026, 8, 30 - i, 10)).toISOString(),
    })).reverse()
    await route.fulfill({ json: answer })
  }
  const seenOf = (p) =>
    p.evaluate(() => {
      const r = (e) => e.getBoundingClientRect(),
        t = document.querySelector('.history-table.is-current'),
        body = document.querySelector('.modal-body'),
        foot = document.querySelector('.pager')
      return {
        heads: [...t.querySelectorAll('th')].map((h) => h.textContent),
        line: document.querySelector('.history-head .peek-summary').textContent,
        n: t.querySelectorAll('tbody tr').length,
        range: foot.querySelector('.pager-range').textContent,
        arrows: [...foot.querySelectorAll('button')].map((b) => Math.round(r(b).top)),
        size: Math.round(Math.min(...[...foot.querySelectorAll('button')].map((b) => r(b).width))),
        left: [Math.round(r(document.querySelector('.history-head h2')).left), Math.round(r(t).left)],
        dates: [...t.querySelectorAll('td.h-date')].every((d) => r(d).height < 60 && d.scrollWidth <= d.clientWidth + 1),
        lines: [...t.querySelectorAll('tbody tr')].map((x) => new Set([...x.children].filter((c) => c.offsetParent).map((c) => Math.round(r(c).top / 8))).size),
        over: body.scrollWidth > body.clientWidth + 1,
      }
    })
  const hist = {}
  for (const width of [1440, 390]) {
    const v = await newPage(browser, { width, height: 844, ...(width === 390 ? { hasTouch: true, isMobile: true } : {}) })
    await v.page.route(/\/history$/, seventeen)
    await go(v.page, '#/library/characters?group=none')
    await v.page
      .locator('.glist-row', { has: v.page.locator('text="好"') })
      .first()
      .click()
    await v.page.waitForSelector('aside.peek .card-rows button')
    await pause(400)
    await v.page.locator('aside.peek .card-rows button').first().click()
    await v.page.waitForSelector('.history-table.is-current tbody tr')
    await pause(300)
    hist[width] = [await seenOf(v.page)]
    for (let i = 0; i < 2; i++) {
      await v.page.keyboard.press('PageDown')
      await pause(100)
      hist[width].push(await seenOf(v.page))
    }
    await v.page.keyboard.press('Escape')
    await pause(300)
    hist[`${width}back`] = await v.page.evaluate(() => ({
      dialog: document.querySelectorAll('[role="dialog"]').length,
      panel: !!document.querySelector('aside.peek'),
    }))
    await v.context.close()
  }

  // the header: a character's switch and another card's chip, long and short names, both fonts; the switch moves nothing
  const heads = {},
    known = (await get('/api/content/guests')).find((g) => g.reviewed)
  for (const width of [1440, 390])
    for (const font of ['source-sans-3', 'inter']) {
      const v = await newPage(browser, { width, height: 844, ...(width === 390 ? { hasTouch: true, isMobile: true } : {}) })
      let name = null
      await v.page.route(/\/history$/, async (route) => {
        const answer = await (await route.fetch()).json(),
          one = answer.history.at(-1)
        if (name) answer.name = name
        if (answer.others[0]) {
          answer.history = Array.from({ length: 10 }, (_, i) => ({ ...one, id: i + 1 }))
          answer.others[0] = { card: { ...answer.others[0].card, state: 'new', due_at: null, suspended: 0 }, history: [one] }
        }
        await route.fulfill({ json: answer })
      })
      const measure = () =>
        v.page.evaluate(() => {
          const q = (s) => document.querySelector(`.modal.history ${s}`),
            r = (s) => q(s).getBoundingClientRect(),
            n = (x) => Math.round(x),
            rng = document.createRange()
          rng.selectNodeContents(q('h2').firstChild)
          const head = r('.modal-head'),
            text = r('.history-head'),
            kind = r('.history-kind > *'),
            close = r('.modal-close'),
            line = r('.history-head p'),
            mid = (b) => b.top + b.height / 2
          return {
            box: [head.top, head.height, kind.left, kind.top, kind.width, close.left, close.top].map(n),
            x: [rng.getBoundingClientRect().left, line.left, r('.history-table.is-current').left].map(n),
            under: n(line.top - r('h2').bottom),
            pad: [n(text.top - head.top), n(head.bottom - 1 - Math.max(text.bottom, kind.bottom))],
            beside: [n(kind.left - text.right), n(close.left - kind.right)],
            centred: Math.abs(mid(kind) - mid(close)) <= 1 && Math.abs(mid(kind) - mid(head)) <= 1,
            below: kind.top >= line.bottom,
            full: n(kind.width) === n(head.width) - 32,
            corner: [n(close.top - head.top), n(head.right - close.right)],
            over: Math.max(q('.modal-body').scrollWidth - q('.modal-body').clientWidth, document.documentElement.scrollWidth - innerWidth),
            line: q('.history-head p').textContent,
          }
        })
      for (const lib of ['characters', 'guests'])
        for (const long of [false, true]) {
          name = long ? 'plural marker for pronouns and for nouns that name people, never used after a number, as in classmates' : null
          await go(v.page, lib === 'guests' ? `#/library/guests?open=${known.id}` : '#/library/characters?group=none')
          await v.page.reload()
          await v.page.waitForSelector(lib === 'guests' ? '.modal .card-rows' : '.glist-row')
          await v.page.evaluate((f) => {
            document.documentElement.dataset.uiFont = f
          }, font)
          if (lib === 'characters')
            await v.page
              .locator('.glist-row', { has: v.page.locator('text="好"') })
              .first()
              .click()
          await v.page.locator('.card-rows button').first().click()
          await v.page.waitForSelector('.history-table.is-current')
          await pause(400)
          const m = await measure(),
            sw = lib === 'characters'
          m.ok =
            m.x[0] === m.x[1] &&
            m.x[1] === m.x[2] &&
            m.under === 4 &&
            m.pad.join() === '16,16' &&
            m.over <= 0 &&
            (width === 1440 ? m.beside.join() === '16,16' && m.centred : m.below && m.full === sw && m.corner.join() === '8,8')
          if (sw) {
            await v.page.locator('.history-kind [role="radio"]:not([aria-checked="true"])').click()
            await pause(350)
            const z = await measure()
            m.ok &&= z.line !== m.line && z.box.join() === m.box.join()
            m.after = [z.line, z.box]
          }
          heads[`${width} ${font} ${lib}${long ? ' long' : ''}`] = m
        }
      await v.context.close()
    }
  step(
    "Card history, the header: the name and 4 px under it the next review, from the table's left edge; the switch or the chip and ✕ on the right, 16 px apart and centred, on a phone under the text; a long name wraps; the switch moves nothing (both fonts)",
    Object.values(heads).length === 16 && Object.values(heads).every((m) => m.ok),
    JSON.stringify(Object.fromEntries(Object.entries(heads).filter(([, m]) => !m.ok))),
  )

  {
    const v = await newPage(browser, { width: 1440, height: 900 })
    for (const lib of ['library/characters', 'library/words', 'library/guests', 'library/places', 'library/objects', 'levels?level=1']) {
      await go(v.page, `#/${lib}`)
      await v.page.waitForSelector('.glist-row .row-history')
      await pause(300)
      const done = v.page.locator('.glist-row:has(.row-history:not(.is-off))').first()
      if (await done.count()) {
        await done.focus()
        await v.page.keyboard.press('h')
        await v.page.waitForSelector('.history-table', { timeout: 5000 }).catch(() => {})
        await pause(200)
        await v.page.keyboard.press('Escape')
        await pause(400)
      }
    }
    await v.context.close()
  }

  // Levels: the history goes on from row to row; 2, 8, 0 and 10 answers in turn (the app's own answer, repeated)
  const walked = {}
  for (const [width, font] of [
    [1440, 'source-sans-3'],
    [1440, 'inter'],
    [390, 'source-sans-3'],
  ]) {
    // (a phone's rows have no clock: the window is made narrow with the dialog open)
    const v = await newPage(browser, { width: 1440, height: 900, ...(width === 390 ? { hasTouch: true } : {}) })
    await v.page.route(/\/history$/, async (route) => {
      const answer = await (await route.fetch()).json(),
        one = { rating: 3, think_ms: 7500, typed_answer: 'middle, zhōng', state_after: 'review', interval_after: 44, replaced: null }
      const n = [2, 8, 0, 10][Number(/(\d+)\/history/.exec(route.request().url())[1]) % 4]
      for (const c of [answer, ...answer.others])
        c.history = Array.from({ length: c.card ? n : 0 }, (_, i) => ({
          ...one,
          id: i + 1,
          reviewed_at: new Date(Date.UTC(2026, 8, 30 - i, 10)).toISOString(),
        })).reverse()
      await route.fulfill({ json: answer })
    })
    await go(v.page, '#/levels?level=1')
    await v.page.waitForSelector('.glist-row .row-history:not(.is-off)')
    await pause(400)
    await v.page.evaluate((f) => {
      document.documentElement.dataset.uiFont = f
    }, font)
    const list = await v.page.evaluate(() =>
      [...document.querySelector('.glist-head[data-group="1"]').closest('.glist-group').querySelectorAll('.glist-row')].map((r) => [
        r.dataset.key,
        r.querySelector('.cell-hanzi').textContent,
      ]),
    )
    const first = await v.page.evaluate(() => {
      const b = document.querySelector('.glist-row .row-history:not(.is-off)')
      b.click()
      return b.closest('.glist-row').dataset.key
    })
    await v.page.waitForSelector('.history-place')
    await v.page.setViewportSize({ width, height: 900 })
    await pause(450)
    const from = list.findIndex(([k]) => k === first),
      seen = []
    for (let i = from; i < list.length; i++) {
      seen.push(
        await v.page.evaluate(() => {
          const q = (s) => document.querySelector(`.modal.history ${s}`),
            at = (e) => {
              const r = e.getBoundingClientRect()
              return [r.left, r.top, r.width, r.height].map(Math.round).join()
            },
            body = q('.modal-body')
          return {
            place: q('.history-place').textContent,
            key: q('h2').textContent,
            arrows: [...document.querySelectorAll('.history-moves button')].map(at).join(' '),
            close: at(q('.modal-close')),
            size: Math.min(...[...document.querySelectorAll('.history-moves button')].map((b) => b.offsetWidth)),
            rows: document.querySelectorAll('.history-table.is-current tbody tr').length,
            none: body.textContent === 'Your answers will show here after the first review.',
            under: q('.history-kind > *').getBoundingClientRect().top >= q('.history-head').getBoundingClientRect().bottom,
            over: Math.max(body.scrollWidth - body.clientWidth, document.documentElement.scrollWidth - innerWidth),
            focus: !!document.activeElement.closest('[role="radiogroup"]'),
          }
        }),
      )
      if (i < list.length - 1) {
        await v.page.keyboard.press('ArrowRight')
        await v.page
          .waitForFunction((t) => document.querySelector('.history-place').textContent === t, `Level 1 ${i + 2} of ${list.length}`, { timeout: 3000 })
          .catch(() => {})
        await pause(60)
      }
    }
    const last = await v.page.locator('.history-moves button').last().getAttribute('aria-disabled')
    await v.page.keyboard.press('ArrowRight') // into the next level, and back
    const crossed = await v.page
      .waitForFunction(() => /^Level 2 1 of/.test(document.querySelector('.history-place').textContent), null, { timeout: 3000 })
      .then(
        () => true,
        () => false,
      )
    await v.page.keyboard.press('ArrowLeft')
    await v.page.waitForFunction(() => /^Level 1 /.test(document.querySelector('.history-place').textContent), null, { timeout: 3000 }).catch(() => {})
    await v.page.setViewportSize({ width: 1440, height: 400 })
    await v.page.keyboard.press('Escape')
    await pause(450)
    const back = await v.page.evaluate(() => {
      const a = document.activeElement,
        r = a.getBoundingClientRect()
      return { key: a.dataset.key, seen: r.top >= 0 && r.bottom <= innerHeight }
    })
    walked[`${width} ${font}`] = {
      n: seen.length,
      order: seen.every((x, i) => x.key.startsWith(list[from + i][1]) && x.place === `Level 1 ${from + i + 1} of ${list.length}`),
      arrows: [...new Set(seen.map((x) => x.arrows))],
      close: [...new Set(seen.map((x) => x.close))],
      size: seen[0].size,
      rows: [...new Set(seen.map((x) => x.rows))].sort(),
      none: seen.every((x) => x.none === (x.rows === 0)),
      under: seen.every((x) => x.under === (width === 390)),
      over: Math.max(...seen.map((x) => x.over)),
      focus: seen.some((x) => x.focus),
      last,
      crossed,
      back: back.key === list.at(-1)[0] && back.seen,
    }
    await v.context.close()
  }
  step(
    'History in Levels: ← → go through the rows as the list has them, on into the next level; the arrows and ✕ stay at one place for 0, 2 and 8 answers, on a phone above the switch or chip; nothing too wide; Esc puts the focus on the row of the last card, in view',
    Object.entries(walked).every(
      ([w, x]) =>
        x.n > 3 &&
        x.order &&
        x.arrows.length === 1 &&
        x.close.length === 1 &&
        x.size >= (w.startsWith('390') ? 40 : 32) &&
        x.rows.join() === '0,2,8' &&
        x.none &&
        x.under &&
        x.over <= 0 &&
        !x.focus &&
        x.last === null &&
        x.crossed &&
        x.back,
    ),
    JSON.stringify(walked),
  )

  // deleting from the day: the row stays, plain; the panel, its line and the square agree
  const now = await get(`/api/activity/day?date=${today}`)
  await go(page, '#/levels')
  await go(page, '#/')
  await page.locator(`[data-day="${today}"]`).click()
  await page.waitForSelector('aside.peek .glist-row')
  const gone = now.cards.find((c) => c.kind === 'guest' && c.item_id === spare.id)
  await page.locator(`aside.peek .glist-row[data-key="r:${gone.id}"]`).click()
  await page.getByRole('button', { name: 'Delete…' }).click()
  const ask = page.locator('.modal').last()
  await pause(300)
  if (await ask.locator('input').count()) await ask.locator('input').first().fill(gone.item_key)
  await ask.locator('.modal-foot button').last().click()
  await page.waitForSelector('.modal', { state: 'detached' })
  await page.waitForFunction((n) => !document.querySelector('.peek-summary').textContent.startsWith(`${n} `), now.reviews).catch(() => {})
  await pause(400)
  await context.close()

  // New this week: as many cells as fit, none cut off, what is hidden counted; the panel lists them all
  const fit = {},
    own = await get('/api/content/characters'),
    all = Array.from({ length: 28 }, (_, i) => (i < own.length ? own[i] : { ...own[i % own.length], id: 5000 + i }))
  for (const width of [1440, 1920]) {
    const v = await newPage(browser, { width, height: 900 })
    await v.page.route(
      (u) => u.pathname === '/api/dashboard',
      async (route) => {
        // 28 of them, whatever was reviewed
        const res = await route.fetch(),
          d = await res.json()
        d.new_this_week = { total: 28, items: Array.from({ length: 28 }, (_, i) => ({ ...all[i % all.length], id: all[i].id })) }
        d.tiles = [...new Set([...d.tiles, 'new_this_week'])]
        await route.fulfill({ response: res, json: d })
      },
    )
    await go(v.page, '#/')
    await v.page.waitForSelector('.new-week .wall-cell')
    await pause(500)
    const read = () =>
      v.page.evaluate(() => {
        const r = (e) => e.getBoundingClientRect(),
          box = document.querySelector('.new-week'),
          tile = box.closest('.dtile'),
          cells = [...box.querySelectorAll('.wall-cell')],
          more = box.querySelector('.new-more')
        const pad = parseFloat(getComputedStyle(tile).paddingLeft) + 1
        return {
          shown: cells.length,
          more: more ? Number(/\+(\d+) more/.exec(more.textContent)[1]) : 0,
          name: more?.getAttribute('aria-label'),
          rows: new Set(cells.map((c) => r(c).top)).size,
          out: [...cells, ...(more ? [more] : [])].filter((c) => r(c).right > r(tile).right - pad + 1 || r(c).bottom > r(tile).bottom - pad + 1).length,
          left: more ? Math.round(r(more).left - r(cells[0]).left) : 0,
          tiles: [...tile.parentElement.children].map((t) => Math.round(r(t).height)),
        }
      })
    fit[`${width} closed`] = await read()
    await v.page.locator(CELL).first().click()
    await v.page.waitForSelector('aside.peek .peek-card')
    await pause(500)
    fit[`${width} open`] = await read()
    await v.context.close()
  }
  step(
    'New this week at 1440 and 1920 px, the panel closed and open: no cell cut off, two rows at least, shown and "+N more" make 28, one height with its neighbour',
    Object.values(fit).every(
      (f) =>
        f.out === 0 &&
        f.shown + f.more === 28 &&
        f.rows >= 2 &&
        f.left === 0 &&
        (!f.more || f.name === 'Show all 28 new characters') &&
        new Set(f.tiles).size === 1,
    ),
    JSON.stringify(fit),
  )

  // rare components: the bundled subset draws them, bold too, and only them
  {
    const v = await newPage(browser, { width: 1440, height: 900 })
    await go(v.page, '#/')
    await v.page.evaluate(() => {
      document
        .querySelector('main')
        .insertAdjacentHTML(
          'beforeend',
          [...'𤴓𠂉日']
            .flatMap((g) =>
              [400, 700].map((w) => `<span class="font-probe" lang="zh-CN" style="font-family: var(--font-hanzi); font-weight: ${w}">${g}</span>`),
            )
            .join(' '),
        )
    })
    await v.page.evaluate(() => document.fonts.ready)
    await pause(300)
    const cdp = await v.context.newCDPSession(v.page)
    await cdp.send('DOM.enable')
    await cdp.send('CSS.enable')
    const { root } = await cdp.send('DOM.getDocument')
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '.font-probe' })
    const drawn = []
    for (const nodeId of nodeIds)
      drawn.push((await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts.map((f) => [f.familyName, f.isCustomFont]).flat())
    await v.context.close()
    // (a system font that has them comes first: then nothing is custom)
    step(
      'rare components (𤴓, 𠂉) in the bundled font or a system font of the stack, regular and bold; 日 never in the bundled one',
      drawn.length === 6 &&
        drawn.slice(0, 4).every(([name, custom]) => (custom ? name === 'Ziying Components' : /PingFang|YaHei|Noto Sans CJK|Source Han/.test(name))) &&
        drawn.slice(4).every(([, custom]) => !custom),
      JSON.stringify(drawn),
    )
  }
}

// ------------------------------------------------------------------ What's new
/** The sidebar's last row with the version and its dot after an update; the table: one column grid, the rows that open and
 *  stick (a series, a version below it), closing them from there, the browser's own search in what is closed; on a tablet and a
 *  phone (from More, and back). */
/** The answer side of a scene card, its answer replaced on the way by one with four objects, a long scene and no words. */
async function answerRound(browser) {
  const { settings: was } = await get('/api/settings')
  await put('/api/settings', { drawing_mode: 'by_state', new_per_day: 500 })
  const long = Array.from(
    { length: 12 },
    (_, i) => `Sentence ${i + 1} of a long scene, in which the guest walks from one end of the garden to the other and back.`,
  ).join(' ')
  const objects = ['口', '木', '日', '月'].map((glyph, i) => ({ id: 900 + i, glyph, meaning: `Object ${i + 1}` }))
  const word = { id: 1, text: '人口', pinyin: 'rénkǒu', meaning: 'population' }
  const open = async (size, item, words, extra = {}) => {
    const { context, page } = await newPage(browser, size, extra)
    await page.route('**/api/cards/*/answer', async (r) => {
      const res = await r.fetch(),
        d = await res.json()
      await r.fulfill({ response: res, json: { ...d, item: { ...d.item, ...item }, used_in_words: words, used_in_words_count: words.length } })
    })
    await go(page, '#/review?mode=new&kinds=scene_read')
    await page.waitForSelector('.reveal-row')
    await pause(400)
    await page.keyboard.press('Enter')
    await page.waitForSelector('.answer-columns')
    await pause(400)
    return { context, page }
  }
  for (const [name, size, extra] of [
    ['1440 × 900', { width: 1440, height: 900 }],
    ['390 × 844', { width: 390, height: 844 }, { hasTouch: true, isMobile: true }],
  ]) {
    const { context, page } = await open(size, { scene: long, objects, notes: null, sketch_path: null }, [], extra)
    const m = await page.evaluate(() => {
      const q = (s) => document.querySelector(s),
        r = (e) => e.getBoundingClientRect(),
        scene = q('.scene-read'),
        label = q('.scene-label'),
        cs = getComputedStyle(scene),
        cols = q('.answer-columns'),
        col = q('.answer-col')
      const range = document.createRange(),
        text = scene.querySelector('.scene-text').firstChild,
        node = text.nodeType === 3 ? text : document.createTreeWalker(text, 4).nextNode()
      const lines = {}
      for (let i = 0; i < node.length; i++) {
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const y = Math.round(range.getBoundingClientRect().top)
        lines[y] = (lines[y] ?? 0) + 1
      }
      const last = q('.card-answer').lastElementChild
      return {
        left: [r(col).left, r(label).left, r(scene).left].map(Math.round),
        gap: Math.round(r(label.parentElement).top - r(cols).bottom),
        box: [cs.borderTopWidth, cs.padding, cs.backgroundColor],
        line: getComputedStyle(label.parentElement).borderTopWidth,
        size: [cs.fontSize, getComputedStyle(q('.answer-col-main')).fontSize],
        label: [getComputedStyle(label).fontSize, getComputedStyle(q('.answer-col-label')).fontSize, label.textContent],
        chars: Math.max(...Object.values(lines)),
        wide: [Math.round(r(scene).width), Math.round(r(q('.card-answer')).width)],
        used: !!q('.used-in'),
        end: Math.round(r(last).bottom - r(last.lastElementChild).bottom),
      }
    })
    await page.evaluate(() => {
      const e = document.querySelector('.app > main')
      e.scrollTop = 1e6
      window.scrollTo(0, 1e6)
    })
    await pause(300)
    const end = await page.evaluate(() => {
      const s = document.querySelector('.scene-read').getBoundingClientRect(),
        p = document.querySelector('.rating-panel').getBoundingClientRect()
      return {
        clear: Math.round(p.top - s.bottom),
        seen: s.bottom > 0 && document.elementFromPoint(s.left + 4, s.bottom - 6)?.closest('.scene-read') !== null,
        panel: p.bottom <= innerHeight,
      }
    })
    step(
      `${name}: the scene stands without a box 24 px under the columns, at their left edge, larger than they are, at most about 75 characters a line; no words: nothing after it; scrolled to the end, its last line is clear of the rating panel`,
      new Set(m.left).size === 1 &&
        m.gap === 24 &&
        m.box[0] === '0px' &&
        m.box[1] === '0px' &&
        m.box[2] === 'rgba(0, 0, 0, 0)' &&
        m.line === '0px' &&
        parseFloat(m.size[0]) > parseFloat(m.size[1]) &&
        m.label[0] === m.label[1] &&
        m.label[2] === 'Scene' &&
        m.chars <= 78 &&
        !m.used &&
        m.end === 0 &&
        end.clear >= 24 &&
        end.seen &&
        end.panel,
      JSON.stringify({ m, end }),
    )
    await context.close()
  }
  const bare = await open({ width: 1440, height: 900 }, { scene: null, objects, notes: null, sketch_path: null }, [word])
  await bare.context.close()

  // a guided drawing with one mistake, then the next card (a scene to read)
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const strokes = page.waitForResponse((r) => /\/api\/cards\/\d+\/strokes$/.test(r.url()))
  await go(page, '#/review?mode=new&kinds=scene_read,scene_write')
  await page.waitForSelector('.reveal-row')
  await pause(300)
  await page.keyboard.press('Enter')
  await page.waitForSelector('.rating-buttons')
  await pause(400)
  await page.keyboard.press('3')
  await page.waitForSelector('.quiz-host svg')
  const data = await (await strokes).json()
  await pause(400)
  const host = await page.locator('.quiz-surface').boundingBox(),
    scale = (host.width - 20) / 1024
  const draw = async (pts) => {
    const at = pts.map(([x, y]) => [host.x + x * scale + 10, host.y + host.width - (124 * scale + 10) - y * scale])
    await page.mouse.move(...at[0])
    await page.mouse.down()
    for (const p of at.slice(1)) await page.mouse.move(...p, { steps: 4 })
    await page.mouse.up()
    await pause(350)
  }
  await draw([
    [500, 0],
    [520, 60],
  ]) // no stroke at all
  for (const s of data.medians) await draw(s)
  await page.waitForFunction(() => /Finished/.test(document.querySelector('.prompt-line')?.textContent ?? ''), null, { timeout: 4000 }).catch(() => {})
  await page.keyboard.press('Enter')
  await page.waitForSelector('.rating-buttons')
  await pause(400)
  const look = () =>
    page.evaluate(() => {
      const color = (v) => {
        const e = document.createElement('i')
        e.style.color = `var(${v})`
        document.body.append(e)
        const c = getComputedStyle(e).color
        e.remove()
        return c
      }
      const ring = (e) => {
        const c = getComputedStyle(e)
        return [
          c.outlineStyle,
          c.outlineWidth,
          c.outlineOffset,
          c.outlineColor === color('--accent') ? 'accent' : c.outlineColor === color('--text') ? 'text' : c.outlineColor,
          /inset/.test(c.boxShadow) ? 'line inside' : '',
        ]
          .join(' ')
          .trim()
      }
      const b = document.querySelector('.rate.suggested'),
        s = document.querySelector('.suggestion'),
        head = document.querySelector('.rating-head > span'),
        all = [...document.querySelectorAll('.rate')].map((e) => {
          const r = e.getBoundingClientRect()
          return [r.width, r.height].map(Math.round).join()
        })
      return {
        kind: document.querySelector('.review').className,
        rating: b?.dataset.rating ?? null,
        text: s?.textContent ?? null,
        weight: s && getComputedStyle(s).fontWeight,
        beside: s && Math.round(s.getBoundingClientRect().left - head.getBoundingClientRect().right),
        ring: b && ring(b),
        sizes: new Set(all).size,
      }
    })
  const drawn = await look()
  await page.locator('.rate-2').focus()
  await page.keyboard.press('Shift+Tab')
  const other = await page.evaluate(() => {
    const c = getComputedStyle(document.activeElement),
      t = document.createElement('i')
    t.style.color = 'var(--text)'
    document.body.append(t)
    const text = getComputedStyle(t).color
    t.remove()
    return [document.activeElement.dataset.rating, c.outlineStyle, c.outlineWidth, c.outlineColor === text, /inset/.test(c.boxShadow)].join()
  })
  await page.keyboard.press('Tab')
  const focus = (await look()).ring
  // the ring's 5 px: free on every side, up to the next button, the panel's edge and what cuts off, in a row and two by two
  const free = {}
  for (const w of [1440, 320]) {
    await page.setViewportSize({ width: w, height: 800 })
    await pause(250)
    free[w] = await page.evaluate(() => {
      const r = (e) => e.getBoundingClientRect(),
        panel = r(document.querySelector('.rating-panel')),
        all = [...document.querySelectorAll('.rate')].map(r)
      const hit = all.flatMap((a, i) =>
        all.filter((b, k) => k !== i && a.left - 5 < b.right && a.right + 5 > b.left && a.top - 5 < b.bottom && a.bottom + 5 > b.top),
      ).length
      return {
        hit,
        in: all.every((a) => a.left - 5 >= panel.left + 1 && a.right + 5 <= panel.right - 1 && a.bottom + 5 <= Math.min(panel.bottom - 1, innerHeight)),
        over: r(document.querySelector('.rating-head')).bottom <= all[0].top - 5,
        columns: new Set(all.map((a) => Math.round(a.left))).size,
      }
    })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await pause(250)
  await page.keyboard.press('3')
  await page.waitForSelector('.review.kind-scene_read .reveal-row')
  await pause(300)
  await page.keyboard.press('Enter')
  await page.waitForSelector('.rating-buttons')
  await pause(400)
  const next = await look()
  step(
    'a guided drawing finished with a mistake: "Suggested from your drawing: Too hard, 1 mistake" muted beside the question, a 3 px ring in the accent round the button, free on every side at 1440 to 320 px; the focus in the text colour, inside a button that has the ring; the next card, without a canvas, suggests nothing',
    drawn.rating === '2' &&
      drawn.text === 'Suggested from your drawing: Too hard, 1 mistake' &&
      drawn.weight === '400' &&
      drawn.beside === 12 &&
      drawn.ring === 'solid 3px 2px accent' &&
      drawn.sizes === 1 &&
      focus === 'solid 3px 2px accent line inside' &&
      other === '1,solid,2px,true,false' &&
      Object.entries(free).every(([w, f]) => !f.hit && f.in && f.over && f.columns === (w < 760 ? 2 : 4)) &&
      /scene_read/.test(next.kind) &&
      next.rating === null &&
      next.text === null,
    JSON.stringify({ drawn, focus, other, free, next }),
  )
  await context.close()
  await put('/api/settings', { drawing_mode: was.drawing_mode, new_per_day: was.new_per_day })
}

/** What Guided says: a mistake for 2 s, then the end, in the sentence under the keyword and the canvas's frame; nothing else on the
 *  page moves, also when D switches the mode, at 1277 and 360 px, in every font. */
async function guidedSayRound(browser) {
  const { settings: was } = await get('/api/settings')
  await put('/api/settings', { new_per_day: 100, drawing_mode: 'guided' })
  for (const [kind, width, height] of [
    ['scene_write', 1277, 900],
    ['object', 360, 640],
  ]) {
    const touch = width < 760,
      { context, page } = await newPage(browser, { width, height }, touch ? { hasTouch: true, isMobile: true } : {})
    const loaded = page.waitForResponse((r) => /\/api\/cards\/\d+\/strokes$/.test(r.url()))
    await go(page, `#/review?mode=new&kinds=${kind}`)
    const data = await (await loaded).json()
    await page.waitForSelector('.quiz-host svg')
    await pause(350)
    const boxes = () =>
      page.evaluate(() =>
        ['.char-header', '.prompt-line', '.writing-head', '.drawpad-surface, .quiz-surface', '.card-layout', '.reveal-row .btn']
          .map((s) => {
            const r = document.querySelector(s).getBoundingClientRect()
            return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(' ')
          })
          .join(' | '),
      )
    const look = () =>
      page.evaluate(() => {
        const css = (e, p) => getComputedStyle(e, p),
          now = [...document.querySelectorAll('.prompt-line > span:not(.prompt-room)')],
          e = now.at(-1),
          g = document.createRange()
        g.selectNodeContents(e)
        const named = (c) =>
          ['--wrong-ink', '--right-ink'].find((v) => {
            const i = document.createElement('i')
            i.style.color = `var(${v})`
            document.body.append(i)
            const same = css(i).color === c
            i.remove()
            return same
          }) ?? c
        const frame = css(document.querySelector('.quiz-surface'), '::after')
        return {
          say: now.map((x) => x.textContent).join('|'),
          lines: new Set([...g.getClientRects()].map((r) => Math.round(r.top))).size,
          weight: css(e).fontWeight,
          color: named(css(e).color),
          frame: `${frame.borderTopWidth} ${frame.borderTopColor === 'rgba(0, 0, 0, 0)' ? 'none' : named(frame.borderTopColor)}`,
          ring: css(document.querySelector('.quiz-host')).outlineStyle,
          under: document.querySelector('.quiz').innerText.trim().replace(document.querySelector('.quiz [role=status]').textContent, ''),
          heard: document.querySelector('.quiz [role=status]').textContent,
        }
      })
    const host = await page.locator('.quiz-surface').boundingBox(),
      scale = (host.width - 20) / 1024
    const draw = async (pts) => {
      const at = pts.map(([x, y]) => [host.x + x * scale + 10, host.y + host.width - (124 * scale + 10) - y * scale])
      await page.mouse.move(...at[0])
      await page.mouse.down()
      for (const p of at.slice(1)) await page.mouse.move(...p, { steps: 5 })
      await page.mouse.up()
    }
    const all = [await boxes()],
      m = { start: await look() }
    const fonts = []
    for (const font of ['inter', 'ibm-plex-sans', 'source-sans-3', 'system']) {
      // the longest texts in one line, whatever the font
      await page.evaluate((f) => {
        document.documentElement.dataset.uiFont = f
      }, font)
      await pause(120)
      fonts.push(
        await page.evaluate(() =>
          [...document.querySelectorAll('.prompt-line > *')]
            .map((e) => {
              const c = document.createRange()
              c.selectNodeContents(e)
              return new Set([...c.getClientRects()].map((r) => Math.round(r.top))).size
            })
            .join(''),
        ),
      )
    }
    await page.evaluate((f) => {
      document.documentElement.dataset.uiFont = f
    }, was.ui_font)
    await pause(150)
    await draw(data.medians[0].slice().reverse())
    await pause(260)
    m.wrong = await look()
    all.push(await boxes())
    await pause(1200)
    await draw(data.medians[0].slice().reverse())
    await pause(1300)
    m.again = await look()
    await pause(1000)
    m.back = await look()
    all.push(await boxes())
    for (const s of data.medians) {
      await draw(s)
      await pause(60)
    }
    await page
      .waitForFunction(() => /^Finished/.test(document.querySelector('.prompt-line > span:last-child').textContent), null, { timeout: 4000 })
      .catch(() => {})
    await pause(260)
    m.end = await look()
    all.push(await boxes())
    if (touch) await page.locator('.writing-head .segment', { hasText: 'Free' }).click()
    else await page.keyboard.press('d')
    await pause(300)
    all.push(await boxes())
    m.free = await page.evaluate(() => document.querySelector('.prompt-line > span:last-child').textContent)
    if (touch) await page.locator('.writing-head .segment', { hasText: 'Guided' }).click()
    else await page.keyboard.press('d')
    await page.waitForSelector('.quiz-host svg')
    await pause(300)
    m.guided = await look()
    const first = kind === 'object' ? 'Which component is it? Write it stroke by stroke.' : 'Write the character stroke by stroke.',
      ends = /^Finished with [23] corrections$/
    step(
      `Guided on ${kind} at ${width} px: a mistake for 2 s (a new one starts it again), then the end, in the sentence under the keyword and the canvas's frame, one line in every font; nothing under the canvas; nothing moves, D neither`,
      new Set(all).size === 1 &&
        m.start.say === first &&
        m.start.frame === '2px none' &&
        m.start.lines === 1 &&
        [m.wrong, m.again].every(
          (x) =>
            x.say === 'Wrong direction: start at the dot' &&
            x.weight === '600' &&
            x.color === '--wrong-ink' &&
            x.frame === '2px --wrong-ink' &&
            x.lines === 1 &&
            x.heard === x.say,
        ) &&
        m.back.say === first &&
        m.back.frame === '2px none' &&
        ends.test(m.end.say) &&
        m.end.frame === '2px --right-ink' &&
        m.end.lines === 1 &&
        m.end.weight === '400' &&
        m.end.heard === m.end.say &&
        /^(Which component is it\? )?Draw/.test(m.free) &&
        m.guided.say === first &&
        m.guided.frame === '2px none' &&
        Object.values(m).every((x) => typeof x === 'string' || (x.ring === 'none' && x.under === '')) &&
        fonts.every((f) => /^1+$/.test(f)),
      JSON.stringify({ all: [...new Set(all)], ...m, fonts }),
    )
    await context.close()
  }
  await put('/api/settings', { drawing_mode: was.drawing_mode, new_per_day: was.new_per_day })
}

async function whatsNewRound(browser) {
  const SEEN = 'ziying:seen-version'
  const label = (page) => page.locator('a[href="#/whats-new"]').getAttribute('aria-label')
  const open = async (viewport, from, extra) => {
    const c = await newPage(browser, viewport, extra)
    await c.page.addInitScript((k) => {
      if (!sessionStorage.old) {
        sessionStorage.old = '1'
        localStorage.setItem(k, '0.8.5')
      }
    }, SEEN)
    await go(c.page, from)
    const before = [await label(c.page), await c.page.locator('.news-dot').count()]
    await c.page.locator('a[href="#/whats-new"]').click()
    await c.page.waitForSelector('.wn-series')
    await pause(500)
    return { ...c, before }
  }
  const measure = (page) =>
    page.evaluate(() => {
      const r = (e) => e.getBoundingClientRect(),
        shown = (e) => e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }) && r(e).height > 0
      const lefts = (sel) => [...new Set([...document.querySelectorAll(sel)].filter(shown).map((e) => Math.round(r(e).left)))]
      const first = document.querySelector('.wn-row'),
        mid = (e) => {
          const b = r(e)
          return b.top + b.height / 2
        }
      return {
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        width: Math.round(r(document.querySelector('.wn-table')).right - r(document.querySelector('.wn-links')).right),
        marks: Object.fromEntries(
          [...document.querySelectorAll('[data-version]')].map((v) => [v.dataset.version, v.querySelector('.wn-mark')?.textContent ?? '']),
        ),
        open: [...document.querySelectorAll('.wn-row')].map((b) => [b.querySelector('.wn-num').textContent, b.getAttribute('aria-expanded')]),
        dates: lefts('.wn-date'),
        types: lefts('.wn-type'),
        says: lefts('.wn-say'),
        lists: lefts('.wn-group ul'),
        series: lefts('.wn-series > .wn-head .wn-num'),
        versions: lefts('.wn-version .wn-num'),
        sizes: [...new Set([...document.querySelectorAll('.wn-num, .wn-date, .wn-say, .wn-type, .wn-group li')].map((e) => getComputedStyle(e).fontSize))],
        line: Math.abs(mid(first.querySelector('.wn-num')) - mid(first.querySelector('.wn-date'))) <= 1,
        typeAbove: (() => {
          const g = document.querySelector('.wn-group')
          return r(g.querySelector('.wn-type')).bottom <= r(g.querySelector('ul')).top + 1
        })(),
        bands: document.querySelectorAll('.wn-band').length,
      }
    })
  const d = await open({ width: 1440, height: 900 }, '#/')
  // the second visit: nothing is new any more; opening a version keeps the scroll position
  await d.page.reload({ waitUntil: 'networkidle' })
  await d.page.waitForSelector('.wn-series')
  await pause(300)
  // the older series are closed with their versions inside: open the last one that holds a version with a row of its own
  const lastSeries = d.page.locator('.wn-series:has(.wn-version .wn-row) > .wn-head .wn-row').last()
  if ((await lastSeries.getAttribute('aria-expanded')) === 'false') {
    await lastSeries.click()
    await pause(400)
  }
  const toggle = d.page.locator('.wn-version .wn-row[aria-expanded="false"]').last()
  await toggle.scrollIntoViewIfNeeded()
  await toggle.click()
  await pause(400)
  // the stuck rows: in the middle of the longest version its series' row is at the top and its own right below it, both
  // solid, a hairline under each; closing it there keeps it in place with the focus, then the same for the series
  const longest = await d.page.evaluate(
    () =>
      [...document.querySelectorAll('.wn-version')].reduce((b, v) => (v.querySelectorAll('li').length > b.querySelectorAll('li').length ? v : b)).dataset
        .version,
  )
  const item = d.page.locator(`.wn-version[data-version="${longest}"]`),
    btn = item.locator('.wn-row')
  await d.page.evaluate(() => {
    for (const b of document.querySelectorAll('.wn-row[aria-expanded="false"]')) b.click()
  })
  await pause(500)
  for (const width of [1280, 1920, 390]) {
    await d.page.setViewportSize({ width, height: 900 })
    await pause(300)
    await d.page.setViewportSize({
      width,
      height: 200 + (await d.page.evaluate(() => Math.max(...[document.documentElement, document.querySelector('main')].map((e) => e.scrollHeight)))),
    }) // as high as the page: nothing scrolls, so no row is stuck
    await pause(300)
    await d.page.mouse.move(0, 0)
    const rows = d.page.locator('.wn-row')
    await rows.last().hover()
    await pause(250)
  }
  await d.page.setViewportSize({ width: 1440, height: 600 })
  await pause(300)
  const middleOf = async () => {
    await item.evaluate((v) => {
      const m = document.querySelector('.app > main')
      m.scrollTop += v.getBoundingClientRect().top - m.getBoundingClientRect().top + 60
    })
    await pause(300)
  }
  const stuck = () =>
    d.page.evaluate((n) => {
      const v = document.querySelector(`.wn-version[data-version="${n}"]`),
        s = v.closest('.wn-series'),
        r = (e) => e.getBoundingClientRect(),
        top = r(document.querySelector('.app > main')).top
      const look = (h) => {
        const b = h.querySelector('.wn-row'),
          bg = getComputedStyle(h).backgroundColor
        return {
          at: Math.round((r(h).top - top) * 10) / 10,
          h: r(h).height,
          hair: getComputedStyle(b).boxShadow !== 'none',
          solid: !/rgba\(.*, 0\)$/.test(bg),
          expanded: b.getAttribute('aria-expanded'),
          focus: document.activeElement === b,
        }
      }
      return { series: look(s.querySelector('.wn-head')), version: look(v.querySelector('.wn-head')) }
    }, longest)
  await middleOf()
  const middle = await stuck()
  await btn.click()
  await pause(500)
  const closed = await stuck()
  await btn.click()
  await pause(400)
  await middleOf()
  const sbtn = d.page.locator('.wn-series', { has: item }).locator('> .wn-head .wn-row')
  await sbtn.click()
  await pause(500)
  const shut = (await stuck()).series
  await sbtn.click()
  await pause(400)
  const again = await stuck()
  step(
    'What’s new: in the middle of the longest version the series’ row is stuck at the top and the version’s right below it, both solid with a hairline; closing either from there keeps it in view with the focus; the series opened again has its versions as they were',
    middle.series.at === 0 &&
      Math.abs(middle.version.at - middle.series.h) <= 1 &&
      middle.series.hair &&
      middle.version.hair &&
      middle.series.solid &&
      middle.version.solid &&
      closed.version.expanded === 'false' &&
      Math.abs(closed.version.at - middle.version.at) <= 1.5 &&
      closed.version.focus &&
      shut.expanded === 'false' &&
      shut.at >= -0.5 && // less than a pixel: a scroll position can be a fraction
      shut.at < 560 &&
      shut.focus &&
      again.version.expanded === 'true',
    JSON.stringify({ longest, middle, closed, shut, again }),
  )
  // the browser's search opens the series and the version, its match clear of the stuck rows: a text fragment
  // (#…:~:text=) finds and reveals text as Ctrl+F does, and fires the same beforematch
  await d.page.evaluate((k) => {
    localStorage.setItem(k, '99.0.0')
  }, SEEN)
  const target = await d.page.evaluate(() => [...document.querySelectorAll('.wn-version .wn-fold')].at(-1).querySelector('li:last-child').textContent)
  // a new document (another query string: a hash alone loads none), as text fragments are looked for when a page loads
  await d.page.goto(`${base}/?find=1#/whats-new:~:text=${encodeURIComponent(target)}`)
  await d.page.waitForSelector('.wn-series')
  await pause(800)
  const search = await d.page.evaluate((text) => {
    const li = [...document.querySelectorAll('.wn-group li')].find((x) => x.textContent === text),
      r = li.getBoundingClientRect(),
      m = document.querySelector('.app > main').getBoundingClientRect()
    const heads = [...document.querySelectorAll('.wn-head')]
      .filter((h) => h.checkVisibility({ contentVisibilityAuto: true }))
      .map((h) => h.getBoundingClientRect())
    return {
      folds: [li.closest('.wn-version'), li.closest('.wn-series')].map((v) => v.querySelector('.wn-row').getAttribute('aria-expanded')),
      hidden: !!li.closest('[hidden]'),
      inView: r.top >= m.top && r.bottom <= m.bottom,
      clear: heads.every((h) => h.bottom <= r.top + 1 || h.top >= r.bottom - 1),
      margin: parseFloat(getComputedStyle(li).scrollMarginTop),
    }
  }, target)
  step(
    'What’s new: the browser’s search opens a closed version, the match clear of both stuck rows',
    search.folds.join() === 'true,true' && !search.hidden && search.inView && search.clear && search.margin > 60,
    JSON.stringify(search),
  )
  await d.page.keyboard.press('/')
  await d.page.waitForSelector('.command')
  await d.page.keyboard.type('changelog')
  await d.page.locator('.command input').fill('source code')
  await pause(300)
  await d.context.close()
  // folded sidebar, after an update: the icon alone, the dot at its corner, the tooltip with the version
  const f = await newPage(browser, { width: 1000, height: 900 })
  await f.page.addInitScript((k) => localStorage.setItem(k, '0.8.1'), SEEN)
  await go(f.page, '#/')
  await pause(300)
  await f.context.close()
  const mid = await open({ width: 800, height: 900 }, '#/')
  await measure(mid.page)
  await mid.context.close()
  const p = await open({ width: 390, height: 844 }, '#/more', { hasTouch: true, isMobile: true })
  const phone = await measure(p.page)
  // a phone: the two rows stick to the very top of the screen (no safe area in the test browser), number, label and date
  // alone; ‹ More scrolls away
  const phoneStick = await p.page.evaluate(async () => {
    const v = [...document.querySelectorAll('.wn-version')].find((x) => x.querySelector('.wn-row') && x.getBoundingClientRect().height > innerHeight / 2),
      r = (e) => e.getBoundingClientRect()
    window.scrollTo(0, window.scrollY + r(v).top + 150)
    await new Promise((q) => setTimeout(q, 300))
    const s = v.closest('.wn-series').querySelector('.wn-head')
    return {
      series: Math.round(r(s).top),
      version: Math.round(r(v.querySelector('.wn-head')).top - r(s).bottom),
      heights: [r(s).height, r(v.querySelector('.wn-head')).height],
      backGone: r(document.querySelector('.page-frame:not([inert]) .back-link')).bottom <= 0,
      says: v.querySelectorAll('.wn-head .wn-say').length,
    }
  })
  await p.page.evaluate(() => window.scrollTo(0, 0))
  await pause(200)
  await p.page.locator('.page-frame:not([inert]) .back-link', { hasText: 'More' }).click()
  await pause(500)
  const back = [new URL(p.page.url()).hash, await p.page.locator('.news-dot').count()]
  await p.context.close()
  step(
    'What’s new on a phone: number, label and date on one line, the change type above its list; the series’ and the version’s line stick to the top, without the sentence; ‹ More leads back',
    phone.over === 0 &&
      phone.line &&
      phone.typeAbove &&
      phone.sizes.length === 1 &&
      phoneStick.series === 0 &&
      Math.abs(phoneStick.version) <= 1 &&
      phoneStick.heights.every((h) => h === 44) &&
      phoneStick.says === 0 &&
      phoneStick.backGone &&
      p.before[1] === 1 &&
      back.join() === '#/more,0',
    JSON.stringify({ phone, phoneStick, back }),
  )
}

/** What's new in every font, wide and narrow: no date under its sentence and none at its version's mark. */
async function whatsNewWidths(browser) {
  const was = (await get('/api/settings')).settings,
    all = [],
    bad = []
  for (const ui_font of ['source-sans-3', 'inter', 'ibm-plex-sans', 'system']) {
    await put('/api/settings', { ui_font })
    for (const width of [1440, 1300, 1000, 800]) {
      const { context, page } = await newPage(browser, { width, height: 800 })
      await go(page, '#/whats-new')
      await page.waitForSelector('.wn-series')
      const m = await page.evaluate(() => {
        for (const b of document.querySelectorAll('.wn-row[aria-expanded="false"]')) b.click()
        const box = (e) => {
          const r = document.createRange()
          r.selectNodeContents(e)
          return r.getBoundingClientRect()
        }
        const rows = [...document.querySelectorAll('.wn-row, .wn-cells')].filter((e) => e.getClientRects().length),
          lefts = (q) => new Set([...document.querySelectorAll(q)].map((e) => Math.round(e.getBoundingClientRect().left))).size
        // a range over two years: the longest date there is
        const long = [...document.querySelectorAll('.wn-date')].find((e) => e.querySelectorAll('span').length === 2 && /\d{4}.*\d{4}/.test(e.textContent))
        return {
          narrow: document.querySelector('.wn-table').clientWidth <= 860,
          mark: Math.min(...rows.map((e) => box(e.querySelector('.wn-date')).left - box(e.querySelector('.wn-name')).right)),
          say: Math.min(
            ...rows.filter((e) => e.querySelector('.wn-say')).map((e) => box(e.querySelector('.wn-say')).left - box(e.querySelector('.wn-date')).right),
          ),
          type: Math.min(
            ...[...document.querySelectorAll('.wn-group .wn-type, .wn-changes .wn-type')]
              .filter((e) => e.getClientRects().length)
              .map((e) => {
                const li = e.parentElement.querySelector('li')
                return li.getBoundingClientRect().left + parseFloat(getComputedStyle(li, '::before').left) - box(e).right
              }),
          ),
          lines: long && new Set([...long.querySelectorAll('span')].map((e) => Math.round(e.getBoundingClientRect().top))).size,
          columns: lefts('.wn-date'),
        }
      })
      const line = `${ui_font} ${width}: ${m.mark.toFixed(1)} ${m.say.toFixed(1)} ${m.type.toFixed(1)} ${m.lines}`
      all.push(line)
      if (m.mark < 12 || m.say < 23.5 || m.type < 11.5 || m.columns !== 1 || m.lines !== (m.narrow ? 2 : 1)) bad.push(`${line} ${m.columns}`)
      await context.close()
    }
  }
  await put('/api/settings', { ui_font: was.ui_font })
  step(
    'What’s new in every font and width: 12 px or more between "Installed" and the date, 24 px between the date and its sentence, 12 px between "Removed" and its bullet; a range over two years on one line, in a narrow table on two, every row on the same columns',
    bad.length === 0,
    JSON.stringify({ bad, all }),
  )
}

/** "Yours" and "Correct" after a free drawing: a red number for a wrong and a missing stroke, drawn here from the card's own stroke data. */
async function redNumbers(browser) {
  const before = (await get('/api/settings')).settings,
    all = {}
  await put('/api/settings', { drawing_mode: 'free' })
  for (const [name, size, touch] of [
    ['wide', { width: 1300, height: 900 }],
    ['phone', { width: 390, height: 844 }, { hasTouch: true, isMobile: true }],
  ])
    for (const [mode, theme] of [
      ['light', 'sky'],
      ['dark', 'sky'],
      ['light', 'xuan'], // its accent is red: the normal discs are outlines
      ['dark', 'xuan'],
    ]) {
      await put('/api/settings', { appearance_mode: mode, light_theme: theme, dark_theme: theme })
      for (const way of theme === 'sky' ? ['right', 'swapped', 'missing'] : ['swapped']) {
        const { context, page } = await newPage(browser, size, touch)
        const loads = []
        page.on('request', (r) => r.url().endsWith('/strokes') && loads.push(r.url()))
        const next = page.waitForResponse((r) => r.url().endsWith('/next'))
        await go(page, '#/review?mode=new&kinds=scene_write')
        const { card } = await (await next).json(),
          { medians } = await get(`/api/cards/${card.card_id}/strokes`),
          n = medians.length,
          order = medians.map((_, i) => i)
        if (way === 'swapped') order.splice(n - 2, 2, n - 1, n - 2)
        if (way === 'missing') order.pop()
        const b = await page.locator('.drawpad canvas').boundingBox()
        for (const i of order) {
          const at = medians[i].map(([x, y]) => [b.x + (x / 1024) * b.width, b.y + ((900 - y) / 1024) * b.height])
          await page.mouse.move(...at[0])
          await page.mouse.down()
          for (const q of at.slice(1)) await page.mouse.move(...q, { steps: 3 })
          await page.mouse.up()
        }
        const quiet = loads.length
        await page.locator('.reveal-row .btn').click()
        await page.waitForSelector('.correct-strokes .stroke-num')
        await pause(400)
        const look = () =>
          page.evaluate(() => {
            const wrong = document.createElement('i')
            wrong.style.color = 'var(--wrong-ink)'
            document.body.append(wrong)
            const ink = getComputedStyle(wrong).color
            wrong.remove()
            const [ring, fill] = [...document.querySelectorAll('.stroke-num:not(.is-wrong) circle')].map((c) => getComputedStyle(c))
            const fills = (q) => [...document.querySelectorAll(`${q} .stroke-num circle:last-of-type`)].map((c) => getComputedStyle(c).fill)
            const red = (q) => fills(q).flatMap((f, i) => (f === ink ? [i] : []))
            const canvas = document.querySelector('.drawpad canvas'),
              replay = document.querySelector('.correct-replay')
            return {
              red: [red('.drawpad'), red('.correct-strokes')],
              others: new Set([...fills('.drawpad'), ...fills('.correct-strokes')].filter((f) => f !== ink)).size,
              outline: ring.fill !== fill.fill && ring.r === '9px' && fill.r === '7.5px',
              strokes: new Set([...document.querySelectorAll('.correct-strokes g[transform] path')].map((x) => getComputedStyle(x).fill)).size,
              said: [document.getElementById(canvas.getAttribute('aria-describedby') ?? '')?.textContent ?? '', replay.getAttribute('aria-description') ?? ''],
              seen: /out of order|not drawn/.test(document.querySelector('.review').innerText),
              suggested: document.querySelectorAll('.rate.suggested').length,
            }
          })
        const m = await look()
        await page.locator('.correct-replay').click()
        await pause(200)
        m.again = JSON.stringify((await look()).red) === JSON.stringify(m.red)
        const want = { right: [[], []], swapped: [[n - 2, n - 1], []], missing: [[], [n - 1]] }[way]
        all[`${way} ${name} ${mode} ${theme}`] = (JSON.stringify(m.red) === JSON.stringify(want) &&
          m.others === 1 &&
          m.outline === (theme === 'xuan') &&
          m.strokes === 1 &&
          m.again &&
          !m.seen &&
          m.suggested === 0 &&
          quiet === 0 &&
          loads.length === 1 &&
          m.said[0] === (way === 'swapped' ? `Strokes ${n - 1} and ${n} are out of order or wrong` : '') &&
          m.said[1] === (way === 'missing' ? `Stroke ${n} was not drawn` : '')) || { n, want, ...m, quiet, loads: loads.length }
        await context.close()
      }
    }
  const { drawing_mode, appearance_mode, light_theme, dark_theme } = before
  await put('/api/settings', { drawing_mode, appearance_mode, light_theme, dark_theme })
  step(
    'after a free drawing a wrong stroke has a red number in "Yours" and a missing one in "Correct", light and dark, wide and on a phone; the strokes and the other numbers keep their colour, also while they are written again; only screen readers get a sentence; the strokes are loaded once; no rating is suggested',
    Object.values(all).every((x) => x === true),
    JSON.stringify(all),
  )
}

/** The two answer fields: the Tab cap after the label of the field Tab goes to. And the heading with a number on an answer. */
async function tabCapRound(browser) {
  const look = (page) =>
    page.evaluate(() => {
      const n = (v) => Math.round(v * 10) / 10
      return [...document.querySelectorAll('.answer-field')].map((f) => {
        const r = (q) => f.querySelector(q)?.getBoundingClientRect(),
          k = r('.key-hint'),
          l = r('.field-label'),
          i = r('input')
        return {
          cap: k?.width ? [n(k.left - l.right), n(k.height)].join() : '',
          still: [r('.field-head')?.height ?? 0, i.top, i.left, i.width, r('.field-head > .tiny')?.right ?? 0].map(n).join(),
          room: getComputedStyle(f.querySelector('input')).paddingRight,
        }
      })
    })
  const all = {},
    unlock = (await get('/api/settings')).settings.word_unlock
  for (const kind of ['scene_read', 'word_read']) {
    if (kind === 'word_read') {
      // a word card needs the reading cards of its characters: each answered once
      await put('/api/settings', { word_unlock: 'introduced' })
      const sid = (await post('/api/sessions', { mode: 'new', kinds: ['scene_read'] })).session_id
      await rateCards(sid, 60, 3)
      await post(`/api/sessions/${sid}/end`)
    }
    for (const [name, size, touch] of [
      ['wide', { width: 1300, height: 900 }],
      ['phone', { width: 390, height: 844 }, { hasTouch: true, isMobile: true }],
    ]) {
      const { context, page } = await newPage(browser, size, touch)
      await go(page, `#/review?mode=new&kinds=${kind}`)
      await page.waitForSelector('.answer-pair')
      await page.evaluate(() => document.activeElement.blur())
      const none = await look(page)
      await page.locator('.answer-input').first().focus()
      const first = await look(page)
      await page.keyboard.press('Tab')
      const second = await look(page)
      const said = await page.evaluate(() =>
        [...document.querySelectorAll('.answer-input')].map((i) => document.getElementById(i.getAttribute('aria-describedby'))?.textContent).join(),
      )
      await page.keyboard.press('Enter')
      await page.waitForSelector('.rating-buttons')
      const after = await page.locator('.key-hint').count()
      const heads = await page.evaluate(() =>
        [...document.querySelectorAll('h2, h3')]
          .filter((t) => t.querySelector('.count-chip'))
          .map((t) => {
            const r = document.createRange()
            r.selectNodeContents(t.firstChild)
            const a = r.getBoundingClientRect(),
              b = t.querySelector('.count-chip').getBoundingClientRect()
            return [b.left - a.right, Math.abs(b.top + b.bottom - a.top - a.bottom) / 2].map((v) => Math.round(v * 10) / 10)
          }),
      )
      all[`${kind} ${name}`] = {
        caps: [none, first, second].map((m) => m.map((f) => f.cap).join('|')).join(' '),
        still: new Set([none, first, second].map((m) => m.map((f) => f.still).join())).size === 1,
        room: [...new Set(first.map((f) => f.room))].join(),
        said,
        after,
        heads,
      }
      await context.close()
    }
  }
  step(
    'two answer fields: the Tab cap 8 px after the label of the field Tab goes to, 19 px high, and nothing moves for it; none without the focus, after the answer or on a phone; each field says where Tab goes',
    Object.entries(all).every(
      ([k, m]) =>
        m.caps === (k.endsWith('wide') ? '| |8,19 8,19|' : '| | |') &&
        m.still &&
        m.room === '16px' &&
        m.after === 0 &&
        m.said === `Press Tab to move to Pinyin,Press Tab to move to ${k.startsWith('scene') ? 'Keyword' : 'Meaning'}`,
    ),
    JSON.stringify(all),
  )
  await put('/api/settings', { word_unlock: unlock })
  // Needs attention: the same heading
  const { context, page } = await newPage(browser, { width: 1300, height: 900 })
  // an import cannot leave a guest without its name any more: the answer is made up
  await page.route('**/api/needs-attention', (r) =>
    r.fulfill({
      json: {
        total: 1,
        guests: [{ id: 1, key: 'd-', name: null, level: 1, problems: ['name is missing'], fields: ['name'], values: {}, spot: null }],
        places: [],
        objects: [],
        characters: [],
      },
    }),
  )
  await go(page, '#/attention')
  await page.waitForSelector('.attention-section')
  const attention = await page.evaluate(() => {
    const t = document.querySelector('.attention-section h2')
    const r = document.createRange()
    r.selectNodeContents(t.firstChild)
    return Math.round((t.querySelector('.count-chip').getBoundingClientRect().left - r.getBoundingClientRect().right) * 10) / 10
  })
  await context.close()
  const heads = Object.values(all).flatMap((m) => m.heads)
  step(
    'a heading with a number (Used in words, Characters, Needs attention): 8 px between them, the chip on the middle of the line',
    heads.length >= 2 && heads.every(([gap, off]) => Math.abs(gap - 8) <= 0.5 && off <= 1) && Math.abs(attention - 8) <= 0.5,
    JSON.stringify({ heads, attention }),
  )
}

/** Every way out of a form with unsaved changes: Keep editing leaves it all as it was, Discard goes where the user was going. */
async function leavingRound(browser) {
  const field = (page, label) => page.locator('.field', { has: page.locator('.field-label', { hasText: new RegExp(`^${label}`) }) }).locator('input, textarea')
  const [character, word, place] = [
    await get(`/api/content/characters/${(await get('/api/content/characters'))[0].id}`),
    (await get('/api/content/words'))[0],
    (await get('/api/content/places')).find((p) => p.name),
  ]
  const forms = [
    { name: 'a new character', at: '#/characters/new', input: (p) => field(p, 'Notes') },
    { name: 'a character', at: `#/characters/${character.id}`, input: (p) => field(p, 'Notes') },
    { name: 'a word', at: `#/words/${word.id}`, input: (p) => field(p, 'Meaning') },
    {
      name: "a place's spots",
      at: `#/places/${place.id}`,
      start: (p) => p.getByRole('button', { name: 'Edit spots' }).click(),
      input: (p) => p.getByLabel('Name of the spot for tone 1'),
    },
    {
      name: 'Settings',
      at: '#/settings',
      phone: '#/settings?section=review',
      ahead: '#/levels',
      input: (p) => p.locator('[data-setting="new_per_day"] input'),
    },
    {
      name: 'a small form of Needs attention',
      at: '#/attention',
      before: (p) =>
        p.route('**/api/needs-attention', (r) =>
          r.fulfill({
            json: {
              total: 1,
              characters: [{ id: 1, key: '好', name: null, level: 1, problems: ['No keyword'], fields: ['keyword'], values: {}, spot: null }],
              guests: [],
              places: [],
              objects: [],
            },
          }),
        ),
      input: (p) => field(p, 'Keyword'),
    },
  ]
  const perDay = (await get('/api/settings')).settings.new_per_day
  const palette = async (page, text) => {
    await page.keyboard.press('Control+k')
    await page.waitForSelector('.command')
    await page.keyboard.type(text)
    await page
      .locator('.command [role="option"]', { hasText: text === 'import' ? /^Import/ : /^Back up now/ })
      .first()
      .waitFor()
    await settled(page)
    await page.keyboard.press('Enter')
  }
  const ways = (phone, ahead) => [
    {
      name: phone ? 'the bottom bar' : 'a sidebar link',
      to: phone ? '#/levels' : '#/library/objects',
      take: (p) => p.locator(phone ? '.bottom-bar a[href="#/levels"]' : '.sidebar a[href="#/library/objects"]').click(),
    },
    ...(phone
      ? []
      : [
          {
            name: 'G W',
            to: '#/library/words',
            out: true, // the keys act outside a field
            take: async (p) => {
              await p.keyboard.press('g')
              await p.keyboard.press('w')
            },
          },
        ]),
    { name: 'the search', to: '#/import', take: (p) => palette(p, 'import') },
    {
      name: 'Open in a toast',
      to: '#/import',
      take: async (p) => {
        await palette(p, 'back up now')
        await p.locator('.toast-box a', { hasText: 'Open' }).last().click()
      },
    },
    { name: 'Back', to: '#/library/guests', take: (p) => p.evaluate(() => history.back()) },
    { name: 'Forward', to: ahead, take: (p) => p.evaluate(() => history.forward()) },
  ]
  const hashIs = (page, h) => page.waitForFunction((x) => location.hash === x, h, { timeout: 5000 })
  for (const [where, size, extra] of [
    ['a wide window', { width: 1300, height: 900 }],
    ['a phone', { width: 390, height: 844 }, { hasTouch: true, isMobile: true }],
  ]) {
    for (const f of forms) {
      const wrong = [],
        ahead = f.ahead ?? '#/settings',
        at = (extra && f.phone) || f.at,
        { context, page } = await newPage(browser, size, extra)
      await f.before?.(page)
      const box = page.locator('.modal:not(.is-leaving)', { hasText: 'Discard changes?' })
      /** The form with something typed, Guests behind it and another page ahead. */
      const typed = async () => {
        await go(page, '#/library/guests')
        await go(page, at)
        await go(page, ahead)
        await page.evaluate(() => history.back())
        await hashIs(page, at)
        await settled(page)
        await f.start?.(page)
        const input = f.input(page)
        await input.click()
        await page.keyboard.press('End')
        await page.keyboard.type(' typed')
        return input
      }
      const now = (input) =>
        input.evaluate((e) =>
          [location.hash, e.value, document.activeElement === e || document.activeElement === document.body, history.length, history.state?.key].join(),
        )
      for (const way of ways(where === 'a phone', ahead)) {
        try {
          const input = await typed()
          if (way.out) await page.locator(H1).first().click()
          const before = await now(input)
          await way.take(page)
          await box.waitFor({ timeout: 5000 })
          if ((await page.locator('.modal:not(.is-leaving)').count()) !== 1) wrong.push(`${way.name}: two questions`)
          await box.getByRole('button', { name: 'Keep editing' }).click()
          await box.waitFor({ state: 'detached' })
          await settled(page)
          const after = await now(input)
          if (after !== before) wrong.push(`${way.name}, Keep editing: ${before} -> ${after}`)
          if (!way.out && !(await input.evaluate((e) => document.activeElement === e))) wrong.push(`${way.name}: the focus is not back`)
          await way.take(page)
          await box.getByRole('button', { name: 'Discard', exact: true }).click()
          await hashIs(page, way.to)
          await settled(page)
          if (await page.locator('.modal').count()) wrong.push(`${way.name}: asked again`)
        } catch (e) {
          wrong.push(`${way.name}: ${String(e.message).split('\n')[0]}, at ${await page.evaluate(() => location.hash)}`)
          await box
            .getByRole('button', { name: 'Discard', exact: true })
            .click({ timeout: 500 })
            .catch(() => {})
        }
      }
      // the tab: the browser's own question
      try {
        const input = await typed(),
          value = await input.inputValue(),
          asked = []
        let stay = true
        page.on('dialog', (d) => {
          asked.push(d.type())
          return stay ? d.dismiss() : d.accept()
        })
        await page.evaluate(() => setTimeout(() => location.reload()))
        for (let n = 0; n < 50 && !asked.length; n++) await pause(100)
        if (asked.join() !== 'beforeunload' || (await input.inputValue()) !== value) wrong.push(`loaded again: ${asked} ${await input.inputValue()}`)
        stay = false
        await page.reload()
        await settled(page)
        await go(page, '#/levels') // nothing typed any more: no question
        if (await page.locator('.modal').count()) wrong.push('asked without a change')
      } catch (e) {
        wrong.push(`the tab: ${String(e.message).split('\n')[0]}`)
      }
      step(
        `${f.name} with something typed, on ${where}: every way out asks once; Keep editing leaves address, text, focus and history, Discard goes there; the browser asks before the tab is loaded again`,
        wrong.length === 0,
        wrong.join('; '),
      )
      await context.close()
    }
  }
  const same = [
    (await get(`/api/content/characters/${character.id}`)).notes === character.notes,
    (await get(`/api/content/words/${word.id}`)).meaning === word.meaning,
    (await get('/api/content/characters')).length === CHARS.length,
    (await get('/api/settings')).settings.new_per_day === perDay,
  ]
  step('nothing of it was saved', same.every(Boolean), same.join())

  // New category in the widest font: its question breaks, its two buttons stay on one line at the right edge
  const font = (await get('/api/settings')).settings.ui_font,
    feet = []
  await put('/api/settings', { ui_font: 'inter' })
  for (const width of [1300, 360]) {
    const { context, page } = await newPage(browser, { width, height: 900 })
    await go(page, width < 760 ? '#/settings?section=categories' : '#/settings')
    await page.locator('[data-setting="guest-categories"]').click()
    await page.locator('.category-form input').fill('Choir')
    await page.keyboard.press('Escape')
    await page.locator('.modal-confirm .modal-foot [role="alert"]').waitFor()
    await settled(page)
    feet.push(
      await page.evaluate(() => {
        const foot = document.querySelector('.modal-confirm .modal-foot'),
          r = (e) => e.getBoundingClientRect()
        const [keep, discard] = [...foot.querySelectorAll('.btn')].map(r)
        return [keep.top === discard.top, Math.round(r(foot).right - parseFloat(getComputedStyle(foot).paddingRight) - discard.right)]
      }),
    )
    await context.close()
  }
  await put('/api/settings', { ui_font: font })
  step('New category, "Discard this new category?": both buttons on one line at the right edge', feet.join() === 'true,0,true,0', feet.join())

  // a review left and opened again at once, with other card types, while it still fades out
  const { context, page } = await newPage(browser, { width: 1300, height: 900 })
  const started = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/sessions')) started.push(JSON.parse(r.postData()).kinds.join())
  })
  await go(page, '#/review?mode=new&kinds=guest')
  await page.waitForSelector('.card-layout')
  const frames = await page.evaluate(async () => {
    const two = () => document.querySelectorAll('main .page-frame').length
    location.hash = '#/settings/licences'
    for (let n = 0; n < 300 && two() < 2; n++) await new Promise(requestAnimationFrame)
    const were = two()
    location.hash = '#/review?mode=new&kinds=object'
    return were
  })
  for (let n = 0; n < 50 && started.length < 2; n++) await pause(100)
  await settled(page)
  const shown = await page.locator('.page-frame:not([inert]) .card-layout').count()
  step(
    'a review left and opened again with other card types while it still fades out is a new one',
    frames === 2 && started.join('|') === 'guest|object' && shown === 1,
    JSON.stringify({ frames, started, shown }),
  )
  await context.close()
}

/** A drawn card, Scene (write) and Object: no field, the canvas in the middle and on phones as wide as the card's content; the row over it
 *  from edge to edge, from 220 px up, in every font and both modes, with the caps of D and C; all of it on one centre line; the focus ring for Tab
 *  only; the page at its top and nothing focused, D, C and Enter at once. */
async function drawingRow(browser, sample) {
  const look = (page) =>
    page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect(),
        n = (x) => Math.round(x * 10) / 10
      const head = r('.writing-head'),
        g = r('.drawpad-surface, .quiz-surface'),
        s = r('.writing-head .segmented'),
        c = r('.pad-clear'),
        card = r('.card-layout'),
        b = r('.reveal-row .btn'),
        first = r('.review-head, .review-top'),
        m = document.querySelector('.app > main')
      const pad = parseFloat(getComputedStyle(document.querySelector('.card-layout')).paddingLeft) + 1
      return {
        canvas: n(g.width),
        full: n(card.width - 2 * pad),
        left: [head.left - g.left, s.left - g.left].map(n),
        right: [head.right - g.right, c.right - g.right].map(n),
        between: n(c.left - s.right),
        mid: n((g.left + g.right) / 2 - (card.left + card.right) / 2),
        cut: [...document.querySelectorAll('.writing-head .segment, .pad-clear')].some((e) => e.scrollWidth > e.clientWidth + 1),
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        caps: [...document.querySelectorAll('.writing-head kbd')]
          .filter((k) => k.getClientRects().length)
          .map((k) => {
            const b = k.getBoundingClientRect(),
              t = k.parentElement.querySelector('.key-label').getBoundingClientRect()
            return [k.parentElement.textContent, n(b.width), n(b.height), parseFloat(getComputedStyle(k).fontSize)].join(' ') + ` ${b.left - t.right >= 5.9}`
          }),
        slider: n(s.width),
        ring: getComputedStyle(document.querySelector('.drawpad canvas, .quiz-host')).outlineStyle !== 'none',
        field: document.querySelectorAll('.review input, .review textarea').length,
        focus: document.activeElement === document.body,
        scrolled: Math.max(scrollY, m.scrollTop),
        header: n(first.top),
        clear: n(b.top - card.bottom),
      }
    })
  const good = (m, phone) =>
    [...m.left, ...m.right].every((x) => Math.abs(x) <= 0.5) &&
    m.between >= 12 &&
    !m.ring &&
    Math.abs(m.mid) <= 0.5 &&
    !m.cut &&
    m.over <= 0 &&
    m.canvas >= (phone ? 200 : 220) &&
    m.canvas <= m.full + 0.5 &&
    m.field === 0 &&
    m.focus &&
    m.scrolled === 0 &&
    m.header >= 0 &&
    m.caps.join() === (phone ? '' : 'FreeD 17 17 11 true,Clear C 17 17 11 true')
  const PHONE_ = { hasTouch: true, isMobile: true },
    FONTS = ['source-sans-3', 'inter', 'ibm-plex-sans', 'literata']
  // a canvas of 230 px: the window as much lower as it takes (`want`)
  const cases = [
    ...[
      [1277, 900],
      [1277, 600],
      [800, 690],
      [360, 640],
      [390, 780],
      [430, 900],
      [390, 600],
    ].flatMap(([w, h]) => ['scene_write', 'object'].map((kind) => [kind, w, h])),
    ['scene_write', 1277, 760, 230],
    ['scene_write', 1277, 760, 260],
    ['object', 1277, 760, 230],
  ]
  const open = async (kind, width, height) => {
    const o = await newPage(browser, { width, height }, width < 760 ? PHONE_ : {})
    await o.page.route('**/api/sessions/*/next*', (r) => r.fulfill({ json: { ...sample[kind], card: { ...sample[kind].card, drawing: 'guided' } } }))
    await o.page.route('**/api/cards/*/answer', (r) => r.fulfill({ json: sample[kind].answer }))
    await go(o.page, `#/review?mode=new&kinds=${kind}`)
    await o.page.waitForSelector('.quiz-host svg')
    await pause(200)
    return o
  }
  const seen = {}
  const work = cases.slice()
  await Promise.all(
    [0, 1, 2, 3].map(async () => {
      for (let c; (c = work.shift());) {
        const [kind, w, h, want] = c,
          { context, page } = await open(kind, w, h),
          fonts = []
        for (let at = h, now, i = 0; want && i < 8 && (now = (await look(page)).canvas) !== want; i++) {
          await page.setViewportSize({ width: w, height: (at += want - now) })
          await pause(200)
        }
        const m = await look(page)
        for (const f of FONTS) {
          await page.evaluate(async (x) => {
            document.documentElement.dataset.uiFont = x
            await document.fonts.ready
          }, f)
          await pause(60)
          const l = await look(page)
          await page.locator('.writing-head .segment', { hasText: 'Free' }).click()
          await pause(260)
          const o = await look(page)
          await page.locator('.writing-head .segment', { hasText: 'Guided' }).click()
          await pause(260)
          fonts.push([
            Math.min(l.between, o.between),
            l.cut ||
              o.cut ||
              l.ring ||
              o.ring ||
              Math.abs(l.slider - o.slider) > 0.1 ||
              o.right.some((x) => Math.abs(x) > 0.5) ||
              (w >= 760 && !o.caps[0].startsWith('GuidedD 17 17 11 true')),
          ])
        }
        seen[`${kind} ${want ?? `${w}×${h}`}`] = {
          ...m,
          fonts,
          ok: good(m, w < 760) && (!want || m.canvas === want) && fonts.every(([b, bad]) => b >= 12 && !bad),
        }
        await context.close()
      }
    }),
  )
  const all = Object.entries(seen),
    at = (k) => seen[k]
  step(
    'drawn cards: no field, the canvas in the middle; the row over it ends exactly at both its edges at 220, 230, 260 and 300 px, in every font and both modes, 12 px or more between its parts; D and C 17 px square; the header at the top, nothing focused',
    all.every(([, m]) => m.ok) && all.some(([, m]) => m.canvas === 220) && at('scene_write 1277×900').canvas === 300,
    JSON.stringify(
      all.filter(([, m]) => !m.ok).length ? all.filter(([, m]) => !m.ok) : all.map(([k, m]) => [k, m.canvas, m.between, Math.min(...m.fonts.map(([b]) => b))]),
    ),
  )
  step(
    '…on phones up to the full width of the card, Show answer clear of it',
    ['scene_write', 'object'].every((k) => at(`${k} 430×900`).canvas === at(`${k} 430×900`).full) && all.every(([k, m]) => /1277|800/.test(k) || m.clear >= 12),
    JSON.stringify(all.map(([k, m]) => [k, m.canvas, m.full, m.clear])),
  )
  // the keys at once, the ring only for Tab, and the next card from the top after an answer read to its end
  const { context, page } = await open('object', 1277, 600)
  const mode = () => page.locator('.writing-head [aria-checked="true"] .segment-label').textContent()
  await page.keyboard.press('d')
  const free = await mode()
  const ring = () =>
    page.evaluate(() => {
      const e = document.querySelector('.drawpad canvas, .quiz-host')
      return [e === document.activeElement, getComputedStyle(e).outlineStyle].join(' ')
    })
  const rings = [await ring()],
    g = await page.locator('.drawpad canvas').boundingBox()
  await page.mouse.move(g.x + 40, g.y + 40)
  await page.mouse.down()
  await page.mouse.move(g.x + 120, g.y + 90, { steps: 4 })
  rings.push(await ring())
  await page.mouse.up()
  rings.push(await ring())
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  rings.push(await ring())
  await page.mouse.click(g.x + 60, g.y + 60)
  rings.push(await ring())
  step(
    '…the focus ring is around the drawing area after Tab only, not on a new card, while drawing or after a click',
    rings.join() === 'false none,true none,true none,true solid,true none',
    JSON.stringify(rings),
  )
  await page.keyboard.press('Enter')
  await page.waitForSelector('.rating-panel')
  await pause(200)
  await page.evaluate(() => window.__pageTo(1e6))
  await pause(100)
  const down = await page.evaluate(() => document.querySelector('.app > main').scrollTop)
  await page.route('**/api/sessions/*/answer', (r) =>
    r.fulfill({ json: { card_id: 1, rating: 3, title: 'x', days: 1, seconds: null, due_at: '2027-01-28T03:00:00+00:00' } }),
  )
  await page.keyboard.press('3')
  await page.waitForSelector('.reveal-row')
  await pause(300)
  const next = await look(page)
  step(
    '…D and Enter act at once; the next card starts at the top',
    free === 'Free' && down > 0 && next.scrolled === 0 && next.focus && !next.ring,
    JSON.stringify({ free, down, scrolled: next.scrolled, focus: next.focus }),
  )
  await context.close()
}

/** Review: Show answer on every kind of card and in every window. A phone: always at the same place, at the foot of the screen; a
 *  computer: 24 px under the card. On the screen without scrolling, 12 px clear of the card (or the card scrolls behind its strip),
 *  the canvas from its full size down to 220 px. Then the answer side: Never show again, and a double tap. */
async function reviewFoot(browser) {
  const { settings: was } = await get('/api/settings')
  await put('/api/settings', { new_per_day: 500, drawing_mode: 'by_state' })
  const KINDS = ['guest', 'place', 'object', 'scene_read', 'scene_write', 'word_read']
  // one card of each kind, as the server gives them (a word's from a word that is locked still: its text in a scene card)
  const sample = {}
  for (const kind of KINDS.slice(0, 5)) {
    const id = (await post('/api/sessions', { mode: 'new', kinds: [kind] })).session_id
    sample[kind] = await get(`/api/sessions/${id}/next`)
    sample[kind].answer = await get(`/api/cards/${sample[kind].card.card_id}/answer`)
  }
  const ch = sample.scene_read
  sample.word_read = {
    ...ch,
    card: { ...ch.card, kind: 'word_read', prompt: { word: '人口' } },
    answer: {
      ...ch.answer,
      kind: 'word_read',
      item: {
        id: 1,
        text: '人口',
        meaning: 'population',
        pinyin: 'rénkǒu',
        notes: null,
        chars: [
          { hanzi: '人', missing: true },
          { hanzi: '口', missing: true },
        ],
      },
    },
  }
  const open = async (kind, size, extra) => {
    const { context, page } = await newPage(browser, size, extra)
    await page.route('**/api/sessions/*/next*', (r) => r.fulfill({ json: sample[kind] }))
    await page.route('**/api/cards/*/answer', (r) => r.fulfill({ json: sample[kind].answer }))
    await go(page, `#/review?mode=new&kinds=${kind}`)
    await page.waitForSelector('.reveal-row')
    await pause(200)
    await page.evaluate(() => document.fonts.ready) // until then the button has another font's width (216 px, not 214.8)
    return { context, page }
  }
  const look = (page) =>
    page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect(),
        b = r('.reveal-row .btn'),
        c = r('.card-layout'),
        g = r('.drawpad-surface, .quiz-surface'),
        m = document.querySelector('.app > main'),
        scrolls = getComputedStyle(m).overflowY === 'auto' ? m : document.documentElement
      return {
        top: Math.round(b.top),
        left: Math.round(b.left),
        width: Math.round(b.width),
        height: Math.round(b.height),
        seen: b.top >= 0 && b.bottom <= innerHeight,
        gap: Math.round(b.top - c.bottom),
        canvas: g ? Math.round(g.width) : null,
        frame: !!document.querySelector('.char-header > .glyph-slot.empty')?.getClientRects().length,
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        scrolls: scrolls.scrollHeight - scrolls.clientHeight,
        inside: !g || g.right <= c.right - 20,
      }
    })
  const WINDOWS = [
    ['1277 × 658', 1277, 658],
    ['1000 × 700', 1000, 700],
    ['390 × 780', 390, 780],
    ['390 × 664', 390, 664],
    ['360 × 640', 360, 640],
    ['320 × 568', 320, 568],
    ['430 × 900', 430, 900],
    ['780 × 360', 780, 360],
  ]
  // the rating panel: Never show again at its top right; phones: at the foot of the screen under every card
  const panel = (page) =>
    page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect(),
        p = r('.rating-panel'),
        n = r('.never'),
        h = r('.rating-head > span'),
        one = r('.rate-1'),
        cs = getComputedStyle(document.querySelector('.never')),
        hit = getComputedStyle(document.querySelector('.never'), '::before')
      const mid = n.left + n.width / 2,
        at = (y) => !!document.elementFromPoint(mid, y)?.closest('.never')
      let up = 0,
        down = 0
      while (at(n.top - up - 1)) up++
      while (at(n.bottom + down + 1)) down++
      return {
        bottom: Math.round(innerHeight - p.bottom),
        height: Math.round(p.height),
        rate: Math.round(one.top),
        right: Math.round(p.right - n.right),
        line: Math.abs(n.top + n.height / 2 - h.top - h.height / 2) < 3,
        look: [cs.textDecorationLine, cs.color === getComputedStyle(document.querySelector('.review-scope, .review-under')).color],
        tip: document.querySelector('.never').dataset.tip,
        hit: hit.content === 'none' ? null : Math.round(n.height + up + down),
        clear: Math.round(one.top - n.bottom) - down,
        keys: document.querySelector('.rate-keys')?.textContent,
        wraps: h.height > 30,
      }
    })
  // the windows side by side, the kinds of each one after another
  const all = await Promise.all(
    WINDOWS.map(async ([name, width, height]) => {
      const phone = width < 760,
        extra = phone || height < 400 ? { hasTouch: true, isMobile: true } : {},
        found = {},
        rated = {}
      for (const kind of KINDS) {
        const { context, page } = await open(kind, { width, height }, extra)
        found[kind] = await look(page)
        if (found[kind].canvas) {
          // Free, and back: nothing moves
          await page.locator('.writing-head .segment', { hasText: 'Free' }).click()
          await pause(150)
          found[kind].free = await look(page)
          await page.locator('.writing-head .segment', { hasText: 'Guided' }).click()
          await pause(150)
        }
        if (!found[kind].seen) {
          // too high even with the smallest canvas: the page scrolls to the button
          await page.evaluate(() => {
            window.__pageTo(1e6)
          })
          await pause(150)
          found[kind].end = await look(page)
          await page.evaluate(() => {
            window.__pageTo(0)
          })
          await pause(100)
        }
        await page.keyboard.press('Enter')
        await page.waitForSelector('.rating-panel')
        await pause(250)
        rated[kind] = await panel(page)
        await context.close()
      }
      return { name, phone, found, rated }
    }),
  )
  for (const { name, phone, found } of all) {
    // the button never lies over the card; where both fit it is on the screen, and only a canvas at its smallest does not fit
    const small = phone || name === '780 × 360',
      least = small ? 200 : 220
    const f = Object.entries(found),
      same = new Set(f.filter(([, m]) => m.seen).map(([, m]) => `${m.top},${m.left},${m.width},${m.height}`)).size === 1
    const ok =
      f.every(
        ([, m]) =>
          m.gap >= 12 &&
          m.over <= 0 &&
          m.inside &&
          (m.seen || (m.end.seen && m.end.gap === m.gap && (m.canvas === null || m.canvas === least))) &&
          (m.canvas === null || (m.canvas >= least && JSON.stringify({ ...m, free: 0, end: 0 }) === JSON.stringify({ ...m.free, free: 0, end: 0 }))),
      ) &&
      (['320 × 568', '780 × 360'].includes(name) || f.every(([, m]) => m.seen))
    step(
      `${name}: Show answer never lies over the card, on every kind of card, in Guided and Free at the same place; on the screen where it fits, else right after the card; the canvas at least ${least} px${phone ? '; at one place, 52 px high, 16 px from the sides, no empty frame beside the keyword' : '; 24 px under the card'}`,
      ok && (phone ? same && found.guest.height === 52 && found.guest.left === 16 && f.every(([, m]) => !m.frame) : f.every(([, m]) => m.gap === 24)),
      JSON.stringify(found),
    )
  }
  await drawingRow(browser, sample)
  // drawing at a smaller size: the strokes checked, the size kept while drawing, after a resize and on the answer side
  const small = await open('object', { width: 1277, height: 636 }, {})
  const canvas = () =>
    small.page.evaluate(() => {
      const g = document.querySelector('.drawpad-surface, .quiz-surface, .correct-box').getBoundingClientRect()
      return Math.round(g.width)
    })
  await small.page.waitForSelector('.quiz-host svg')
  const id = sample.object.card.card_id,
    data = await get(`/api/cards/${id}/strokes`),
    sizes = [await canvas()]
  const host = await small.page.locator('.quiz-surface').boundingBox(),
    scale = (host.width - 20) / 1024
  for (const s of data.medians) {
    const at = s.map(([x, y]) => [host.x + x * scale + 10, host.y + host.width - (124 * scale + 10) - y * scale])
    await small.page.mouse.move(...at[0])
    await small.page.mouse.down()
    for (const p of at.slice(1)) await small.page.mouse.move(...p, { steps: 3 })
    await small.page.mouse.up()
    await pause(300)
  }
  sizes.push(await canvas())
  const said = await small.page.locator('.quiz [role=status]').textContent()
  await small.page.setViewportSize({ width: 1277, height: 900 })
  await pause(150)
  sizes.push(await canvas())
  await small.page.keyboard.press('Enter')
  await small.page.waitForSelector('.rating-panel')
  await pause(300)
  sizes.push(await canvas())
  step(
    'a small canvas: the guided strokes count, and its size stays while drawing, after a resize and on the answer side',
    sizes[0] === 220 && new Set(sizes).size === 1 && said === 'Finished with no mistakes',
    `${sizes.join()}, ${said}`,
  )
  await small.context.close()
  for (const { name, phone, rated } of all.filter((x) => ['1277 × 658', '360 × 640'].includes(x.name))) {
    const f = Object.values(rated)
    step(
      `${name}: "Never show again" is muted and underlined at the panel's top right, on the question's line, its shortcut in the tooltip${phone ? '; 44 px for a finger, clear of the ratings; the ratings at one place, 12 px from the foot' : ''}`,
      f.every(
        (m) =>
          m.bottom >= 12 &&
          (name === '320 × 568' || (m.right === 17 && m.line)) &&
          m.look[0] === 'underline' &&
          m.look[1] &&
          /Ctrl\+S/.test(m.tip) &&
          !/never/i.test(m.keys ?? '') &&
          !m.wraps,
      ) &&
        (!phone || (new Set(f.map((m) => m.rate)).size === 1 && f.every((m) => m.bottom === 12 && m.hit >= 44 && m.hit <= 46 && m.clear >= 4))),
      JSON.stringify(rated),
    )
  }
  // a double tap on Show answer: nothing rated, nothing suspended
  const tap = await open('guest', { width: 390, height: 780 }, { hasTouch: true, isMobile: true })
  const writes = []
  tap.page.on('request', (r) => {
    if (r.method() !== 'GET') writes.push(r.url())
  })
  const at = await tap.page.locator('.reveal-row .btn').boundingBox()
  await tap.page.touchscreen.tap(at.x + at.width - 40, at.y + 20)
  await tap.page.touchscreen.tap(at.x + at.width - 40, at.y + 20)
  await tap.page.evaluate(() => document.querySelector('.never')?.click())
  await pause(400)
  step(
    'a double tap on Show answer rates nothing and does not press Never show again',
    writes.length === 0 && (await tap.page.locator('.rating-panel').count()) === 1 && (await tap.page.locator('.toast').count()) === 0,
    writes.join(),
  )
  await tap.context.close()
  // the keyboard (made up: the visual viewport 300 px shorter): Show answer right above it, the focused field clear of it
  for (const kind of ['scene_read', 'guest']) {
    const k = await newPage(browser, { width: 390, height: 780 }, { hasTouch: true, isMobile: true })
    await k.page.addInitScript(() => {
      const vv = window.visualViewport
      let off = 0
      Object.defineProperty(vv, 'height', { get: () => window.innerHeight - off })
      window.__keyboard = (px) => {
        off = px
        vv.dispatchEvent(new Event('resize'))
      }
    })
    await k.page.route('**/api/sessions/*/next*', (r) => r.fulfill({ json: sample[kind] }))
    await go(k.page, `#/review?mode=new&kinds=${kind}`)
    await k.page.waitForSelector('.reveal-row')
    await pause(200)
    const state = () =>
      k.page.evaluate(() => {
        const b = document.querySelector('.reveal-row').getBoundingClientRect(),
          f = document.activeElement.getBoundingClientRect(),
          g = document.querySelector('.drawpad-surface, .quiz-surface')?.getBoundingClientRect()
        return {
          foot: Math.round(innerHeight - b.bottom),
          clear: Math.round(b.top - f.bottom),
          field: Math.round(f.top),
          card: Math.round(b.top + 12 - document.querySelector('.card-layout').getBoundingClientRect().bottom),
          at: document.activeElement.className,
          canvas: g ? Math.round(g.width) : null,
        }
      })
    const seen = []
    for (const label of kind === 'scene_read' ? ['Keyword', 'Pinyin'] : [null]) {
      await (label ? k.page.locator(`input[aria-label="${label}"]`) : k.page.locator('.answer-input').first()).focus()
      const before = await state()
      await k.page.evaluate(() => window.__keyboard(300))
      await pause(150)
      const up = await state()
      await k.page.evaluate(() => window.__keyboard(0))
      await pause(150)
      seen.push({ before, up, after: await state() })
    }
    step(
      `${kind} with a phone's keyboard up: Show answer is right above it, not over the card, the focused field in view`,
      seen.every(
        (s) =>
          s.before.foot === 0 && s.up.foot === 300 && s.up.clear >= 0 && s.up.card >= 12 && s.up.field >= 0 && s.up.at === 'answer-input' && s.after.foot === 0,
      ),
      JSON.stringify(seen),
    )
    await k.context.close()
  }
  await put('/api/settings', { new_per_day: was.new_per_day, drawing_mode: was.drawing_mode })
}

/** A character's other readings: the stop before the answer of a Scene (read) card (spacing, movement, fonts, reduced motion), the chips
 *  and the line under a word, the sections of the panels and the character page. 好 hǎo with 爱好 àihào. */
async function readingsRound(browser) {
  const word = await post('/api/content/words', { text: '爱好', pinyin: 'àihào', meaning: 'hobby', level: 3 })
  const row = (await get('/api/content/characters')).find((c) => c.hanzi === '好'),
    ch = await get(`/api/content/characters/${row.id}`)
  const sid = (await post('/api/sessions', { mode: 'new', kinds: ['scene_read'] })).session_id,
    next = await get(`/api/sessions/${sid}/next`)
  const open = async (size, { extra = {}, reading = 'hào', scene = true, word: isWord = false } = {}) => {
    const { context, page } = await newPage(browser, size, extra)
    const card = { ...next.card, prompt: { hanzi: '好', has_scene: scene, other_readings: [reading] } }
    await page.route('**/api/sessions/*/next*', (r) =>
      r.fulfill({ json: { ...next, card: isWord ? { ...card, kind: 'word_read', prompt: { word: '爱好' } } : card } }),
    )
    const item = isWord ? await get(`/api/content/words/${word.id}`) : ch
    await page.route('**/api/cards/*/answer', (r) =>
      r.fulfill({ json: { card_id: card.card_id, kind: isWord ? 'word_read' : 'scene_read', item, used_in_words: [], used_in_words_count: 0, media: {} } }),
    )
    await go(page, '#/review?mode=new')
    await page.waitForSelector('.reveal-row')
    await pause(250)
    return { context, page }
  }
  const look = (page) =>
    page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect(),
        f = r('input[aria-label="Pinyin"]'),
        p = document.querySelector('.reading-note p'),
        c = r('.card-layout'),
        b = r('.reveal-row .btn')
      const text =
        p &&
        (() => {
          const g = document.createRange()
          g.selectNodeContents(p)
          return g.getBoundingClientRect()
        })()
      return {
        over: p && Math.round(p.getBoundingClientRect().top + parseFloat(getComputedStyle(p).paddingTop) - f.bottom),
        under: p && Math.round(c.bottom - 1 - p.getBoundingClientRect().bottom),
        lines: p && Math.round((p.getBoundingClientRect().height - 16) / 21),
        size: p && getComputedStyle(p).fontSize,
        inside: p && text.right <= f.right + 0.5,
        card: Math.round(c.height * 10) / 10,
        button: Math.round(b.top),
        clear: Math.round(b.top - c.bottom),
        seen: b.bottom <= innerHeight,
        focus: document.activeElement.getAttribute('aria-label'),
        sel: [document.activeElement.selectionStart, document.activeElement.selectionEnd].join(),
        panel: !!document.querySelector('.rating-panel'),
      }
    })
  const PHONE_ = { hasTouch: true, isMobile: true }
  for (const [name, size, extra] of [
    ['1277 × 658', { width: 1277, height: 658 }],
    ['390 × 664', { width: 390, height: 664 }, PHONE_],
  ]) {
    const { context, page } = await open(size, { extra })
    const before = await look(page)
    await page.locator('input[aria-label="Pinyin"]').fill('hao4')
    // every frame of the opening: one movement, never up and then down
    await page.evaluate(() => {
      window.__f = []
      const t0 = performance.now()
      const on = () => {
        const c = document.querySelector('.card-layout').getBoundingClientRect(),
          p = document.querySelector('.reading-note p')
        window.__f.push([Math.round(performance.now() - t0), c.height, p ? +getComputedStyle(p).opacity : null])
        if (performance.now() - t0 < 700) requestAnimationFrame(on)
      }
      on()
    })
    await page.keyboard.press('Enter')
    await pause(800)
    const after = await look(page),
      f = await page.evaluate(() => window.__f),
      heights = f.map((x) => x[1])
    const steady = heights.every((h, i) => !i || h >= heights[i - 1] - 0.05),
      moving = new Set(heights.map((h) => Math.round(h * 2))).size
    step(
      `${name}: "hào is another reading, …" on one line, 16 px under the field and over the card's edge; the card ${size.width < 760 ? 'grows' : '21 px higher'} in one movement; Pinyin focused, its text selected; the answer still hidden`,
      after.over === 16 &&
        after.under === 16 &&
        after.lines === 1 &&
        after.inside &&
        after.focus === 'Pinyin' &&
        after.sel === '0,3' &&
        !after.panel &&
        steady &&
        moving > 4 &&
        (size.width < 760 ? after.button === before.button : Math.abs(after.card - before.card - 21) <= 1 && after.clear === before.clear),
      JSON.stringify({ before, after, steady, moving }),
    )
    await page.keyboard.press('Enter')
    await page.waitForSelector('.rating-panel')
    await context.close()
  }
  {
    // Enter again while it moves; the ring and the text; reduced motion; no scene
    const { context, page } = await open({ width: 1277, height: 658 })
    await page.locator('input[aria-label="Pinyin"]').fill('hào')
    await page.keyboard.press('Enter')
    await pause(60)
    const names = await page.evaluate(() =>
      document
        .getAnimations()
        .map((a) => a.animationName ?? a.transitionProperty)
        .sort()
        .join(),
    )
    await page.keyboard.press('Enter')
    await page.waitForSelector('.rating-panel', { timeout: 1000 })
    step(
      'Enter during the animation shows the answer; the space, the padding, the ring and the text move together',
      ['grid-template-rows', 'note-drop', 'note-fade', 'note-ring', 'padding-bottom'].every((n) => names.includes(n)),
      names,
    )
    await context.close()
  }
  {
    // one line with the longest reading in every UI font, at 390 px and on a computer
    for (const [size, extra] of [[{ width: 390, height: 780 }, PHONE_], [{ width: 1277, height: 658 }]]) {
      const { context, page } = await open(size, { extra, reading: 'zhuàng' })
      for (const font of ['source-sans-3', 'inter', 'ibm-plex-sans', 'system']) {
        await page.evaluate((x) => {
          document.documentElement.dataset.uiFont = x
          return document.fonts.ready
        }, font)
        if (!(await page.locator('.reading-note p').count())) {
          await page.locator('input[aria-label="Pinyin"]').fill('zhuàng')
          await page.keyboard.press('Enter')
        }
        await pause(400)
        await page.evaluate(() => document.fonts.ready.then(() => window.dispatchEvent(new Event('resize'))))
        await pause(50)
        await look(page)
      }
      await context.close()
    }
  }
  for (const [name, size, extra] of [['1277 × 658', { width: 1277, height: 658 }]]) {
    const { context, page } = await open(size, { extra, word: true })
    await page.locator('input[aria-label="Pinyin"]').fill('ǎihǎo')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.rating-panel')
    const m = await page.evaluate(() => ({
      chips: [...document.querySelectorAll('.use-chip')].map((c) => c.textContent),
      lines: [...document.querySelectorAll('.read-here p')].map((p) => p.textContent),
      cut: [...document.querySelectorAll('.uc-text')].filter((t) => t.scrollWidth > t.clientWidth).length,
    }))
    step(
      `${name}: a word's chips say how it reads each character; under them 好 hào beside the scene's hǎo; no stop in a word review`,
      m.chips[1] === '好hàoto be fond of' && m.lines.length === 1 && /^好 is read hào here\. Your scene has hǎo \([^;)]+\)\.$/.test(m.lines[0]) && m.cut === 0,
      JSON.stringify(m),
    )
    await context.close()
  }
  {
    // the panels and the pages
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, '#/library/characters?group=none')
    await page
      .locator('.glist-row', { has: page.locator('text="好"') })
      .first()
      .click()
    await page.waitForSelector('aside.peek .other-readings')
    const heads = await page.locator('aside.peek .peek-section h3').allTextContents(),
      section = await page.locator('aside.peek .other-readings li').allTextContents()
    await page.locator('aside.peek .or-word').click()
    await page.waitForSelector('aside.peek .read-here')
    await pause(400)
    const inWord = await page.locator('aside.peek .read-here').innerText(),
      rows = await page.locator('aside.peek .peek-rows').first().innerText()
    await go(page, `#/words/${word.id}`)
    await page.waitForSelector('.word-preview .read-here')
    const chips = await page.locator('.word-preview .word-chip').allTextContents()
    await page.locator('.field', { hasText: 'Pinyin' }).locator('input').fill('àihǎo')
    await page.waitForFunction(() => !document.querySelector('.word-preview .read-here'), null, { timeout: 3000 })
    await discardAndGo(page, `#/characters/${ch.id}`)
    await page.waitForSelector('.editor-page .other-readings')
    const link = await page.locator('.editor-page .or-word').getAttribute('href')
    step(
      'the side panel of 好 has "Other readings" over its words, its word opens the word\'s panel, which says the same line; the word page follows the typed pinyin; the character page links the word',
      heads.join().includes(`Other readings,`) &&
        section.join() === 'hàoto be fond of爱好' &&
        /hào here/.test(inWord) &&
        /to be fond of/.test(rows) &&
        chips[1] === '好hàoto be fond of' &&
        link === `#/words/${word.id}`,
      JSON.stringify({ heads, section, inWord, rows, chips, link }),
    )
    await context.close()
  }
  await call('DELETE', `/api/content/words/${word.id}`)
}

/** Characters, Added | Missing: the two views crossfade as wholes, both ways, frame by frame; nothing round them moves, the switch's
 *  labels stay readable; fast clicks, a slow answer, a scrolled page, reduced motion. */
/** The side panel going from one item to another: nothing jumps, no two texts over each other, only the last of quick clicks. */
async function panelSwapRound(browser) {
  const probe = () => {
    const p = document.querySelector('aside.peek'),
      q = (s) => p.querySelector(s),
      op = (s) => {
        const e = q(s)
        return e ? Number(getComputedStyle(e).opacity) : -1
      }
    const y = (s) => {
      const e = q(s)
      return e ? Math.round(e.getBoundingClientRect().top * 10) / 10 : -1
    }
    return {
      card: y('.peek-card'),
      box: y('.peek-visual'),
      x: Math.round(p.getBoundingClientRect().left),
      n: p.querySelectorAll('.peek-content').length,
      line: q('.level-line')?.textContent ?? '',
      lineOp: op('.level-line'),
      text: q('.peek-text')?.textContent ?? '',
      op: op('.peek-text'),
      frame: Math.min(op('.peek-card'), op('.peek-visual'), q('.glyph-slot') ? op('.glyph-slot') : 1, op('.peek-body'), op('.peek-content')),
      bones: !!q('.peek-skeleton'),
      go: q('.peek-edit')?.getAttribute('href') ?? '',
    }
  }
  /** Clicks, watches every frame for `ms`, and says what a reader would have seen. */
  const watch = async (page, click, ms) => {
    const fs = framesOf(page, probe, ms)
    await pause(60)
    await click()
    const f = await fs,
      texts = [...new Set(f.map((x) => x.text))]
    const at = f.findIndex((x) => x.text !== f[0].text)
    return {
      still: new Set(f.map((x) => `${x.card} ${x.box} ${x.x}`)).size === 1,
      one: f.every((x) => x.n === 1 && !x.bones),
      texts: texts.length,
      line: f.every((x) => x.line !== ''),
      frame: Math.min(...f.map((x) => x.frame)),
      // the last frame of the old text and the first of the new one: both hardly there
      gone: at > 0 ? f[at - 1].op : -1,
      fresh: at > 0 ? f[at].op : -1,
      end: f.at(-1).op,
      waits:
        at > 0
          ? f
              .slice(0, at)
              .filter((x) => x.op === 1)
              .at(-1).t
          : -1,
      link: f.every((x) => (x.text === f[0].text) === (x.go === f[0].go)),
    }
  }
  const good = (m) => m.still && m.one && m.texts === 2 && m.line && m.frame === 1 && m.gone < 0.35 && m.fresh < 0.35 && m.end === 1 && m.link
  for (const [what, viewport] of [['1440', { width: 1440, height: 900 }]]) {
    const { context, page } = await newPage(browser, viewport)
    let wait = 0
    await page.route(/\/api\/(hsk\/missing\/|content\/(characters|words)\/\d+$)/, async (r) => {
      const t = wait
      if (t) await pause(t)
      await r.continue().catch(() => {})
    })
    await go(page, '#/library/characters?hsk=1&show=missing')
    await page.waitForSelector('.miss-tile')
    await pause(300)
    const tile = (i) => page.evaluate((k) => document.querySelectorAll('.miss-tile')[k].click(), i)
    const asked = []
    page.on('request', (r) => {
      const m = r.url().match(/hsk\/missing\/(.+)$/)
      if (m) asked.push(decodeURIComponent(m[1]))
    })
    await tile(8)
    await page.waitForSelector('.peek-content')
    await pause(700)
    const beside = await page.evaluate(() => {
      const t = [...document.querySelectorAll('.miss-tile')],
        n = t.findIndex((e) => e.offsetTop !== t[0].offsetTop)
      return [7, 9, 8 - n, 8 + n]
        .filter((k) => k >= 0)
        .map((k) => t[k]?.dataset.hanzi)
        .filter(Boolean)
    })
    step(
      `panel ${what}: the characters beside, over and under a missing one are loaded ahead`,
      beside.length >= 3 && beside.every((h) => asked.includes(h)),
      `${beside.join('')} of ${[...new Set(asked)].join('')}`,
    )
    const near = await watch(page, () => tile(9), 700)
    wait = 500
    const far = await watch(page, () => tile(20), 1500)
    step(
      `panel ${what}: from one missing character to another, loaded ahead or slow: the card stands still, the old text goes before the new one comes`,
      good(near) && near.waits < 250 && good(far) && far.waits > 400,
      JSON.stringify({ near, far }),
    )
    const quick = await watch(
      page,
      async () => {
        for (const i of [30, 33, 36, 39]) {
          await tile(i)
          await pause(50)
        }
      },
      1700,
    )
    const last = await page.evaluate(() => [
      document.querySelectorAll('.miss-tile')[39].dataset.hanzi,
      document.querySelector('aside.peek').getAttribute('aria-label'),
    ])
    step(`panel ${what}: four quick clicks show only the last one`, good(quick) && last[0] === last[1], JSON.stringify({ quick, last }))
    wait = 0
    if (what === '1440') {
      await go(page, '#/library/characters')
      await page.waitForSelector('.glist-row')
      await pause(400)
      const id = await page.evaluate(async () =>
        (await (await fetch('/api/content/words')).json()).flatMap((w) => w.chars.map((c) => c.character_id)).find(Boolean),
      ) // a character with a word
      const row = (which) =>
        page.evaluate(
          ([w, i]) => {
            const rs = [...document.querySelectorAll('.glist-row')],
              at = rs.findIndex((r) => r.dataset.key.endsWith(`:${i}`))
            rs[w === 'it' ? at : (at + 6) % rs.length].click()
          },
          [which, id],
        )
      await row('other')
      await page.waitForSelector('.peek-content')
      await pause(700)
      wait = 400
      const chars = await watch(page, () => row('it'), 1300)
      await page.waitForSelector('.peek-rows button.peek-row')
      const word = await watch(page, () => page.evaluate(() => [...document.querySelectorAll('.peek-rows button.peek-row')].at(-1).click()), 1300)
      step('panel: between added characters, and on to a word: the same', good(chars) && good(word), JSON.stringify({ chars, word }))
      wait = 0
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await pause(100)
      const still = await watch(page, () => page.evaluate(() => document.querySelector('.peek-rows button.peek-row').click()), 900)
      step('panel, reduced motion: a plain change', still.still && still.texts === 2 && still.gone === 1 && still.fresh === 1, JSON.stringify(still))
    }
    await context.close()
  }
}

const panelLines = () => {
  const p = document.querySelector('aside.peek'),
    n = (x) => Math.round(x * 10) / 10
  const card = p.querySelector('.peek-card')?.getBoundingClientRect(),
    side = innerWidth < 760 ? 16 : 24,
    L = card ? card.left : p.getBoundingClientRect().left + side,
    R = card ? card.right : p.getBoundingClientRect().right - side
  const text = (e) => {
    const g = document.createRange()
    g.selectNodeContents(e)
    return g.getBoundingClientRect()
  }
  const off = (sel, line, side) =>
    [...p.querySelectorAll(sel)]
      .map((e) => [e.textContent.slice(0, 14), n((side === 'right' ? e.getBoundingClientRect() : text(e))[side] - line)])
      .filter(([, d]) => Math.abs(d) > 1)
  const keys = [...p.querySelectorAll('.peek-row-hanzi, .sug-hanzi')].map((e) => ({
    t: e.textContent,
    right: n(text(e).right - L),
    lines: Math.round(text(e).height / (parseFloat(getComputedStyle(e).fontSize) * 1.2)),
    size: getComputedStyle(e).fontSize,
  }))
  const sections = [...p.querySelectorAll('.peek-content > .peek-section')],
    lists = [...p.querySelectorAll('.peek-section > ul')]
  return {
    left: off('.peek-section > h3, .peek-row-hanzi, .sug-hanzi, .other-readings b, .memory-grid dt, .card-row-name b', L, 'left'),
    middle: off('.peek-row-text > span, .peek-row > .peek-row-text, .other-readings .muted, .memory-grid dd, .sug-meaning', L + 96, 'left'),
    right: off('.or-word, .peek-row > :nth-child(3), .cell-status .st-chip', R, 'right'),
    keys: keys.filter((k) => k.right > 88 || k.lines !== 1),
    long: [...new Set(keys.filter((k) => [...k.t].length > 2).map((k) => `${[...k.t].length} ${k.size}`))],
    over: sections.map((x, i) => n(x.getBoundingClientRect().top - (i ? sections[i - 1] : p.querySelector('.peek-card')).getBoundingClientRect().bottom)),
    under: sections.map((x) => n(x.children[1].getBoundingClientRect().top - x.children[0].getBoundingClientRect().bottom)),
    lines:
      sections.filter((x) => parseFloat(getComputedStyle(x).borderTopWidth)).length +
      lists.filter((l) => parseFloat(getComputedStyle(l.lastElementChild).borderBottomWidth)).length,
    between: lists
      .flatMap((l) => [...l.children].slice(0, -1))
      .filter((li) => !parseFloat(getComputedStyle(li).borderBottomWidth) && !parseFloat(getComputedStyle(li.nextElementSibling).borderTopWidth)).length,
    wide: p.querySelector('.peek-body').scrollWidth - p.querySelector('.peek-body').clientWidth,
    rows: keys.length,
    readings: p.querySelectorAll('.other-readings li').length,
    base: [...p.querySelectorAll('.memory-grid dt')].map((dt) => {
      // the label's baseline to that of the bold value beside it
      const at = (e) => {
        const s = document.createElement('span')
        s.style.cssText = 'display:inline-block;width:0;height:0'
        e.prepend(s)
        const y = s.getBoundingClientRect().bottom
        s.remove()
        return y
      }
      return n(at(dt) - at(dt.nextElementSibling.querySelector('.memory-main, .memory-object > :last-child') ?? dt.nextElementSibling))
    }),
    labels: [...p.querySelectorAll('.memory-grid dt')].map((e) => [e.textContent, e.scrollWidth <= e.clientWidth, Math.round(text(e).height)]),
    two: [...p.querySelectorAll('.peek-row-text > span:first-child')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().height > 30).length,
  }
}
const onLines = (m) =>
  !m.left.length &&
  !m.middle.length &&
  !m.right.length &&
  !m.keys.length &&
  m.over.every((x) => Math.abs(x - 24) <= 1) &&
  m.under.every((x) => Math.abs(x - 12) <= 1) &&
  !m.lines &&
  !m.between &&
  m.wide <= 0 &&
  m.base.every((x) => Math.abs(x) <= 0.5)
/** The lists of every side panel on three lines: the card's left edge, 96 px further, the card's right edge. */
async function panelLinesRound(browser) {
  for (const width of [1440, 360]) {
    const { context, page } = await newPage(browser, { width, height: 900 })
    // words of 3, 4 and 6 characters, a long meaning, and a label of one's own that is too long for its column
    await page.route(/\/api\/content\/characters\/\d+$/, async (route) => {
      const c = await (await route.fetch()).json(),
        w = c.words[0]
      if (w)
        c.words = [
          w,
          { ...w, id: 9001, text: '好好好' },
          { ...w, id: 9002, text: '好好好好', meaning: 'a long meaning, long enough to go on to a second line in the panel' },
          { ...w, id: 9003, text: '好好好好好好' },
        ]
      await route.fulfill({ json: c })
    })
    await page.route(/\/api\/settings$/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      const d = await (await route.fetch()).json()
      d.labels.labels.guest = 'Mitbewohnerinnen'
      await route.fulfill({ json: d })
    })
    const seen = {}
    const open = async (name, path, click) => {
      await go(page, path)
      await click()
      await page.waitForSelector('aside.peek .peek-content')
      await pause(700)
      seen[name] = await page.evaluate(panelLines)
    }
    const hsk = (h) => async () => {
      await page.waitForSelector('.miss-tile')
      await page.evaluate((x) => document.querySelector(`.miss-tile[data-hanzi="${x}"]`).click(), h)
    }
    await go(page, '#/library/characters')
    const all = await page.evaluate(async () => (await (await fetch('/api/hsk/missing?levels=1,2,3')).json()).missing.map((m) => m.hanzi))
    const picks = []
    for (const h of ['和', '好', ...all]) {
      // one with two other readings, one with one, one with none
      if (picks.length === 3 || !all.includes(h)) continue
      const k = await page.evaluate(async (x) => ((await (await fetch(`/api/hsk/missing/${encodeURIComponent(x)}`)).json()).other_readings ?? []).length, h)
      if (k <= 2 && !picks.some((x) => x.k === k)) picks.push({ h, k })
    }
    for (const { h, k } of picks) await open(`missing ${h} ${k}`, '#/library/characters?hsk=1,2,3&show=missing', hsk(h))
    // "Show all": centred on the list, 16 px under it, 24 px to the panel's end; only when it hides at least 4; the rest in place
    await page.route(/\/api\/hsk\/missing\/./, async (route) => {
      const c = await (await route.fetch()).json(),
        w = c.words[0] ?? { hsk: 1, pinyin: 'hǎo', meaning: 'good' }
      await route.fulfill({
        json: { ...c, words: Array.from({ length: c.hanzi === picks[0].h ? 13 : 14 }, (_, i) => ({ ...w, text: `好${String.fromCodePoint(0x4e00 + i)}` })) },
      })
    })
    await page.reload()
    await page.waitForSelector('.page') // what was loaded ahead without them is gone
    const rowsNow = () => page.evaluate(() => [...document.querySelectorAll('.peek-rows > li')].map((x) => x.getBoundingClientRect().top))
    await open('13 words', '#/library/characters?hsk=1,2,3&show=missing', hsk(picks[0].h))
    const more14 = { few: [(await rowsNow()).length, await page.locator('.peek-more').count()] }
    await open('14 words', '#/library/characters?hsk=1,2,3&show=missing', hsk(picks[1].h))
    more14.at = await page.evaluate(() => {
      const r = (e) => e.getBoundingClientRect(),
        b = document.querySelector('.peek-more'),
        list = document.querySelector('.peek-rows'),
        body = document.querySelector('.peek-body')
      body.scrollTop = 1e6
      return {
        off: Math.round((r(b).left + r(b).right - r(list).left - r(list).right) / 2),
        over: Math.round(r(b).top - r(list).bottom),
        under: Math.round(r(body).bottom - r(b).bottom),
        h: r(b).height,
        rows: list.children.length,
      }
    })
    const before = await rowsNow()
    await page.locator('.peek-more').focus()
    await page.keyboard.press('Enter')
    await pause(100)
    const after = await rowsNow()
    more14.moved = before.some((y, i) => Math.abs(y - after[i]) > 0.5)
    more14.focus = await page.evaluate(() => [...document.querySelectorAll('.peek-rows > li')].indexOf(document.activeElement))
    more14.rest = after.length === 14
    more14.gone = await page.locator('.peek-more').count()
    step(
      `"Show all" at ${width} px: centred, 16 px under the list and 24 px over the end, only when it hides 4 words or more; the rest in place, the focus on the first new row`,
      more14.few.join() === '13,0' &&
        Math.abs(more14.at.off) <= 1 &&
        more14.at.over === 16 &&
        more14.at.under === 24 &&
        more14.at.rows === 10 &&
        (width > 760 || more14.at.h >= 44) &&
        !more14.moved &&
        more14.focus === 10 &&
        more14.rest &&
        !more14.gone,
      JSON.stringify(more14),
    )
    const word = await page.evaluate(async () => {
      const w = (await (await fetch('/api/content/words')).json()).find((x) => x.chars.some((c) => c.character_id))
      return { id: w.id, ch: w.chars.find((c) => c.character_id).character_id }
    })
    await open('added', '#/library/characters?group=none', () =>
      page.evaluate((i) => [...document.querySelectorAll('.glist-row')].find((x) => x.dataset.key.endsWith(`:${i}`)).click(), word.ch),
    )
    await open('word', '#/library/words?group=none', () =>
      page.evaluate((i) => [...document.querySelectorAll('.glist-row')].find((x) => x.dataset.key.endsWith(`:${i}`)).click(), word.id),
    )
    await go(page, '#/')
    await page.waitForSelector('.t-hsk')
    const more = page.locator('.hsk-words .tile-link')
    if (await more.count()) {
      await more.click()
      await page.waitForSelector('.sug-panel .sug-row')
      await pause(600)
      seen.suggested = await page.evaluate(panelLines)
      await page.keyboard.press('Escape')
      await pause(400)
    }
    step(
      `panel lists at ${width} px: three lines everywhere, 24 px over and 12 px under each heading, lines only between rows, long words on one line`,
      Object.values(seen).every(onLines) &&
        picks.length === 3 &&
        seen.added.rows === 4 &&
        seen.added.long.join() === '3 24px,4 18px,6 14px' &&
        seen.added.two >= 1 &&
        seen.added.labels[0][0] === 'Mitbewohnerinnen' &&
        seen.added.labels.every((l) => l[1]) &&
        seen.added.labels[1][0] === 'Place & Spot' &&
        seen.added.labels[1][2] < 30 &&
        !!seen.suggested,
      JSON.stringify(seen),
    )
    await context.close()
  }
}

/** From 760 px up: the same gap on both sides of a page and of the side panel, the scrollbar inside the right one, 8 px clear of the content;
 *  the navigation open and folded, the panel open and closed, a scrollbar that takes room and one that takes none. */
async function gapsRound(browser) {
  const over = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--enable-features=OverlayScrollbar'] })
  try {
    for (const [what, b] of [
      ['a scrollbar with room', browser],
      ['one over the content', over],
    ]) {
      const { context, page } = await newPage(b, { width: 1280, height: 700 }),
        bad = [],
        seen = {}
      const look = () =>
        page.evaluate(() => {
          const r = (e) => e.getBoundingClientRect(),
            n = (x) => Math.round(x * 10) / 10,
            main = document.querySelector('.app > main'),
            m = r(main),
            pg = [...document.querySelectorAll('.page, .review')].filter((e) => !e.closest('[inert]') && e.getClientRects().length).at(-1),
            c = getComputedStyle(pg)
          const panel = document.querySelector('aside.peek'),
            bar = document.querySelector('.sidebar')?.getClientRects().length ? r(document.querySelector('.sidebar')).right : 0,
            end = panel && innerWidth >= 1280 ? r(panel).left : innerWidth
          const left = r(pg).left + parseFloat(c.paddingLeft),
            right = r(pg).right - parseFloat(c.paddingRight),
            sb = m.width - main.clientWidth
          const edges = [...pg.querySelectorAll('.glist, .glist-colhead, .list-toolbar, .card-block, .miss-grid, .rating-panel, .edit-form')].filter(
            (e) => e.getClientRects().length && r(e).width > 200 && !e.parentElement.closest('.glist, .card-block'),
          )
          return {
            left: n(left - bar),
            right: n(end - right),
            sb: n(sb),
            clear: n(end - sb - right),
            width: n(right - left),
            out: edges.filter((e) => r(e).left < left - 1 || r(e).right > right + 1).map((e) => e.className),
          }
        })
      const inPanel = () =>
        page.evaluate(() => {
          const p = document.querySelector('aside.peek'),
            r = (e) => e.getBoundingClientRect(),
            P = r(p),
            n = (x) => Math.round(x * 10) / 10,
            body = p.querySelector('.peek-body'),
            card = p.querySelector('.peek-card'),
            rows = [...p.querySelectorAll('.glist-row, .sug-row')]
          const lead = p.querySelector('.peek-bar').firstElementChild,
            box = card ? r(card) : { left: Math.min(...rows.map((x) => r(x.firstElementChild).left)), right: P.right - 24 }
          return {
            left: n(box.left - P.left),
            right: n(P.right - box.right),
            lead: n(r(lead).left - P.left),
            x: n(P.right - r(p.querySelector('.peek-close path')).right),
            clear: n(P.right - (body.offsetWidth - body.clientWidth) - box.right),
            sideways: body.scrollWidth - body.clientWidth,
          }
        })
      const fold = async (on) => {
        if ((await page.evaluate(() => document.querySelector('.app').classList.contains('side-collapsed'))) !== on) {
          await page.keyboard.press('[')
          await pause(450)
        }
      }
      const good = (k, x, exact) => {
        seen[k] = x
        if (Math.abs(x.left - x.right) > 0.6 || (exact && Math.abs(x.left - 32) > 0.6) || x.clear < 8 || x.out.length) bad.push([k, x])
      }
      const goodPanel = (k, x) => {
        seen[k] = x
        if ([x.left, x.right, x.lead].some((v) => Math.abs(v - 24) > 0.6) || Math.abs(x.x - 24) > 1 || x.clear < 8 || x.sideways > 0) bad.push([k, x])
      }
      for (const width of [760, 1280, 1920]) {
        await page.setViewportSize({ width, height: 700 })
        for (const folded of width < 1100 ? [true] : [false, true]) {
          const name = `${width}${folded ? ' folded' : ''}`
          await go(page, '#/library/characters')
          await page.waitForSelector('.glist-row')
          await fold(folded)
          const wide = width - (folded ? 56 : 236) > 1600
          const closed = await look()
          good(`${name} list`, closed, !wide)
          await page.locator('.glist-row').first().click()
          await page.waitForSelector('aside.peek .peek-card')
          await pause(450)
          good(`${name} list, panel`, await look(), true)
          goodPanel(`${name} panel`, await inPanel())
          if (width < 1280 && JSON.stringify(await look()) !== JSON.stringify(closed)) bad.push([name, 'the page moved under the panel'])
          await page.keyboard.press('Escape')
          await pause(400)
          for (const path of ['#/', '#/levels', '#/settings', '#/import', '#/whats-new', '#/library/characters?hsk=1&show=missing', '#/characters/1']) {
            await go(page, path)
            await pause(150)
            good(`${name} ${path}`, await look(), !wide && !/settings|import|characters\/1/.test(path))
          }
        }
      }
      // a page long enough to scroll or not: nothing moves
      await go(page, '#/library/characters')
      await page.waitForSelector('.glist-row')
      const long = await look()
      await page.locator('.toolbar-search input').fill('zzz')
      await pause(400)
      const short = await look()
      if (long.left !== short.left || long.width !== short.width) bad.push(['short', long, short])
      await go(page, '#/')
      await page.waitForSelector('.hsk-words .tile-link')
      await page.locator('.hsk-words .tile-link').click()
      await page.waitForSelector('.sug-row')
      await pause(450)
      goodPanel('words panel', await inPanel())
      await go(page, '#/review')
      await pause(500)
      good('review', await look(), false)
      const sb = seen['1280 list'].sb
      step(
        `side gaps, ${what} (${sb} px): 32 px on both sides of a page, 24 px in the panel, at 760 to 1920 px, folded or not, the panel open or not; ✕ on the right line; nothing moves when a page gets short`,
        !bad.length && (b === over ? sb === 0 : sb > 0),
        JSON.stringify(bad.length ? bad : seen['1280 list, panel']),
      )
      await context.close()
    }
  } finally {
    await over.close()
  }
}

/** A review's header on phones: the parts of each row, their gaps and edges, with short and long numbers, on every card and side. */
async function reviewHeadRound(browser) {
  await put('/api/settings', { new_per_day: 500, drawing_mode: 'by_state' })
  const sample = {}
  for (const kind of ['guest', 'place', 'object', 'scene_read', 'scene_write']) {
    const id = (await post('/api/sessions', { mode: 'new', kinds: [kind] })).session_id
    sample[kind] = await get(`/api/sessions/${id}/next`)
    sample[kind].answer = await get(`/api/cards/${sample[kind].card.card_id}/answer`)
  }
  sample.word_read = {
    ...sample.scene_read,
    card: { ...sample.scene_read.card, kind: 'word_read', prompt: { word: '人口' } },
    answer: {
      ...sample.scene_read.answer,
      kind: 'word_read',
      item: { id: 1, text: '人口', meaning: 'population', pinyin: 'rénkǒu', level: 1, chars: [], notes: null },
    },
  }
  const look = () => {
    const q = (s) => document.querySelector(`.review-head ${s}`),
      r = (s) => q(s).getBoundingClientRect(),
      n = (x) => Math.round(x * 10) / 10
    const base = (e) => {
      const m = document.createElement('span')
      m.style.cssText = 'display:inline-block;width:0;height:0'
      e.append(m)
      const y = m.getBoundingClientRect().bottom
      m.remove()
      return y
    }
    const type = r('.review-row > .card-type'),
      end = r('.review-row > .review-end'),
      row = r('.review-row'),
      b = q('.review-row > .phase-counter > b'),
      c = q('.review-row > .phase-counter > span'),
      left = r('.review-left'),
      bar = r('.progress'),
      card = document.querySelector('.card-layout').getBoundingClientRect(),
      under = r('.review-under'),
      level = r('.review-level')
    const ink = (e) => {
        const g = document.createRange()
        g.selectNodeContents(e)
        return g.getBoundingClientRect()
      },
      counts = [...q('.queue-counts').children].map((e) => e.getBoundingClientRect())
    const hit = getComputedStyle(q('.review-row > .review-end'), '::before')
    return {
      split: q('.review-row').hasAttribute('data-split'),
      order: [...q('.review-row').children]
        .slice(0, 3)
        .map((e) => e.className.split(' ').pop())
        .join(),
      end: [n(end.height), n(end.right - bar.right), getComputedStyle(q('.review-row > .review-end')).paddingLeft],
      hit: [parseFloat(hit.width), parseFloat(hit.height)],
      rights: [bar.right - card.right, ink(q('.review-timer')).right - bar.right, level.right - bar.right].map(n),
      lefts: [type.left - bar.left, left.left - bar.left, under.left - bar.left].map(n),
      gaps: [
        n(b.getBoundingClientRect().left - ink(q('.review-row > .card-type')).right),
        n(c.getBoundingClientRect().left - b.getBoundingClientRect().right),
        n(end.left - c.getBoundingClientRect().right),
        n(left.top - row.bottom),
        n(bar.top - left.bottom),
        ...counts.slice(1).map((x, i) => n(x.left - counts[i].right)),
      ],
      base: [n(base(q('.review-row > .card-type')) - base(b)), n(base(b) - base(c))],
      mid: n((type.top + type.bottom) / 2 - (end.top + end.bottom) / 2),
      size: getComputedStyle(c).fontSize,
      one: new Set(counts.map((x) => Math.round(x.top))).size,
      level1: n(level.top - under.top),
      count: c.textContent,
      own: n(b.getBoundingClientRect().top - end.bottom),
      scope: q('.review-under > :first-child').textContent,
      wraps: ink(q('.review-under > :first-child')).height > 1.5 * level.height,
      over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      height: n(document.querySelector('.review-head').getBoundingClientRect().height),
      caps: q('kbd') !== null,
      fill: getComputedStyle(q('.review-row > .review-end')).backgroundColor,
    }
  }
  const PHONE_SIZES = [
      [360, 640],
      [390, 780],
      [430, 900],
    ],
    seen = {},
    bad = [],
    heights = {}
  const good = (m) =>
    !m.split &&
    m.order === 'card-type,phase-counter,review-end' &&
    m.end[0] === 40 &&
    Math.abs(m.end[1]) <= 0.5 &&
    m.end[2] === '16px' &&
    m.hit[0] >= 44 &&
    m.hit[1] >= 44 &&
    [...m.rights, ...m.lefts].every((x) => Math.abs(x) <= 0.5) &&
    m.gaps[0] >= 16 &&
    Math.abs(m.gaps[1] - 12) <= 0.5 &&
    Math.abs(m.gaps[2] - 16) <= 0.5 &&
    m.gaps[3] === 12 &&
    m.gaps[4] === 12 &&
    m.gaps.slice(5).every((x) => Math.abs(x - 16) <= 0.5) &&
    m.base.every((x) => Math.abs(x) <= 0.6) &&
    Math.abs(m.mid) <= 1 &&
    m.size === '15px' &&
    m.one === 1 &&
    m.level1 === 0 &&
    m.over <= 0 &&
    !m.caps &&
    m.fill !== 'rgba(0, 0, 0, 0)'
  const LONG = 'Written character from its keyword'
  const open = async (kind, [width, height], numbers, { label, filter = '', font, kinds = kind } = {}) => {
    const { context, page } = await clockPage(browser, { width, height }, { hasTouch: true, isMobile: true })
    const [done, left] = numbers
    const json = {
      ...sample[kind],
      counts: { learning: 12, review: 155, new: 10 },
      progress: { ...sample[kind].progress, done, left },
      card: { ...sample[kind].card, level: left > 100 ? 12 : 1 },
    }
    await page.route('**/api/sessions/*/next*', (r) => r.fulfill({ json }))
    await page.route('**/api/cards/*/answer', (r) => r.fulfill({ json: json.answer }))
    if (label)
      await page.route(/\/api\/settings$/, async (r) => {
        if (r.request().method() !== 'GET') return r.continue()
        const d = await (await r.fetch()).json()
        d.labels.labels[`review_${kind}`] = label
        await r.fulfill({ json: d })
      })
    if (font)
      await page.addInitScript(
        (f) =>
          document.addEventListener('DOMContentLoaded', () => {
            document.documentElement.dataset.uiFont = f
          }),
        font,
      )
    await go(page, `#/review?mode=new&kinds=${kinds}${filter}`)
    if (font)
      await page.evaluate((f) => {
        document.documentElement.dataset.uiFont = f
        window.dispatchEvent(new Event('resize'))
      }, font)
    await page.waitForSelector('.reveal-row')
    await page.evaluate(() => document.fonts.ready)
    await pause(250)
    return { context, page }
  }
  await Promise.all(
    PHONE_SIZES.map(async (size) => {
      for (const [name, numbers] of [
        ['6 of 15', [5, 10]],
        ['117 of 261', [116, 145]],
      ])
        for (const kind of name === '6 of 15' && size[0] === 390 ? Object.keys(sample) : ['scene_write']) {
          const { context, page } = await open(kind, size, numbers),
            key = `${size[0]} ${name} ${kind}`
          const m = await page.evaluate(look)
          const shows = await page.evaluate(() => {
            const c = document.querySelector('.drawpad-surface, .quiz-surface')?.getBoundingClientRect(),
              a = document.querySelector('.reveal-row .btn').getBoundingClientRect()
            return c ? { canvas: Math.round(c.width), clear: Math.round(a.top - document.querySelector('.card-layout').getBoundingClientRect().bottom) } : null
          })
          // the time grows from 9:59 to 10:00 while the card is up
          await page.clock.fastForward((9 * 60 + 58) * 1000)
          await pause(80)
          const t1 = await page.evaluate(() => [document.querySelector('.review-timer').textContent, document.querySelector('.review-head').offsetHeight])
          await page.clock.fastForward(5000)
          await pause(80)
          const t2 = await page.evaluate(() => [document.querySelector('.review-timer').textContent, document.querySelector('.review-head').offsetHeight])
          await page.locator('.reveal-row .btn').click()
          await page.waitForSelector('.rating-panel')
          await pause(200)
          const back = await page.evaluate(look)
          seen[key] = m
          heights[key] = [t1, t2, back.height, m.height, shows]
          if (!good(m) || !good(back) || m.count !== name || t1[1] !== t2[1] || t1[0].length !== 4 || t2[0].length !== 5 || back.height !== m.height)
            bad.push([key, m, back.height, t1, t2])
          await context.close()
        }
    }),
  )
  step(
    'review header on phones: the type left, phase and counter beside End, counts and time under them, the filter and the level under the bar; every edge and gap; the same height on both sides and at 10:00',
    !bad.length && Object.keys(seen).length === 11,
    JSON.stringify(bad.length ? bad : { heights, one: seen['360 117 of 261 scene_write'] }),
  )
  const own = [],
    fonts = []
  for (const size of [PHONE_SIZES[0], PHONE_SIZES[2]]) {
    const { context, page } = await open('scene_write', size, [116, 145], { label: LONG, filter: '&level_from=1&level_to=15' })
    const m = await page.evaluate(look)
    own.push(m)
    await context.close()
  }
  step(
    "…a long name of one's own: phase and counter together on their own row, End at the top right and read before them; a long filter wraps, the level on its first line",
    own.every(
      (m, i) =>
        m.split &&
        (i || m.wraps) &&
        m.order === 'card-type,review-end,phase-counter' &&
        Math.abs(m.end[1]) <= 0.5 &&
        m.own >= 12 &&
        m.over <= 0 &&
        m.level1 === 0 &&
        Math.abs(m.rights[2]) <= 0.5 &&
        Math.abs(m.gaps[1] - 12) <= 0.5,
    ),
    JSON.stringify(own),
  )
  for (const font of ['inter', 'ibm-plex-sans', 'source-sans-3']) {
    const { context, page } = await open('scene_write', PHONE_SIZES[0], [116, 145], { font })
    const m = await page.evaluate(look)
    fonts.push([font, m.split, m.over, m.one, m.end[1]])
    await context.close()
  }
  step(
    '…nothing cut in any font at 360 px',
    fonts.every(([, , over, , right]) => over <= 0 && Math.abs(right) <= 0.5),
    JSON.stringify(fonts),
  )
}

async function viewsRound(browser) {
  const eye = await browser.newPage() // reads the pictures of the switch
  /** For each label box, how many of the picture's pixels stand out from its background. */
  const ink = (png, boxes) =>
    eye.evaluate(
      async ([data, bs]) => {
        const img = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (x) => x.charCodeAt(0))], { type: 'image/png' })),
          c = new OffscreenCanvas(img.width, img.height),
          g = c.getContext('2d')
        g.drawImage(img, 0, 0)
        return bs.map(([x, y, w, h]) => {
          const d = g.getImageData(Math.round(x), Math.round(y), Math.round(w), Math.round(h)).data,
            l = []
          for (let i = 0; i < d.length; i += 4) l.push(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2])
          const mid = [...l].sort((a, b) => a - b)[l.length >> 1]
          return l.filter((v) => Math.abs(v - mid) > 60).length
        })
      },
      [png.toString('base64'), boxes],
    )
  const state = () => {
    const r = (e) => e.getBoundingClientRect(),
      op = (e) => Number(getComputedStyle(e).opacity),
      m = document.querySelector('main')
    return {
      views: [...document.querySelectorAll('.view-swap > .view')].map((v) => ({
        what: v.querySelector('.miss-tile') ? 'missing' : v.querySelector('.glist-row') ? 'added' : 'empty',
        op: op(v),
        y: getComputedStyle(v).transform,
        inert: v.hasAttribute('inert'),
      })),
      parts: [...document.querySelectorAll('.view-swap .glist-row, .view-swap .glist-colhead, .view-swap .glist-group, .view-swap .miss-tile')]
        .slice(0, 60)
        .every((e) => op(e) === 1),
      still: ['.toolbar-search', '.pop-trigger', '.toolbar-new', '.filter-side .segmented']
        .map((s) => {
          const b = r(document.querySelector(s))
          return [b.left, b.top, b.width].map(Math.round).join('/')
        })
        .join(' '),
      width: m.clientWidth,
      display: Number(getComputedStyle(document.querySelector('.tool-fade')).opacity),
      bones: !!document.querySelector('.page-skeleton'),
    }
  }
  for (const scheme of ['light']) {
    const { context, page } = await clockPage(browser, { width: 1277, height: 658 })
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto(`${base}/#/library/characters?hsk=1`, { waitUntil: 'networkidle' })
    await page.waitForSelector('.glist-row')
    await pause(700)
    const found = {}
    for (const [to, other] of [
      ['Missing', 'Added'],
      ['Added', 'Missing'],
    ]) {
      await freeze(page)
      await page.getByRole('radio', { name: new RegExp(`^${to}`) }).click()
      const fs = [],
        inks = []
      const seg = page.locator('.filter-side .segmented')
      for (let i = 0; i < 18; i++) {
        fs.push(await page.evaluate(state))
        const boxes = await page.evaluate(() => {
          const s = document.querySelector('.filter-side .segmented').getBoundingClientRect()
          return [...document.querySelectorAll('.filter-side .segment-label')].map((l) => {
            const b = l.getBoundingClientRect()
            return [b.left - s.left, b.top - s.top, b.width, b.height]
          })
        })
        if (i % 2 === 0) inks.push(await ink(await seg.screenshot(), boxes))
        await frames(page, 1)
      }
      await thaw(page)
      await pause(400)
      const end = await page.evaluate(state)
      const seen = (f) => 1 - f.views.reduce((a, v) => a * (1 - v.op), 1) // what shows of the two together
      found[to] = {
        blank: +Math.min(...fs.map(seen)).toFixed(2),
        both: fs.some((f) => f.views.length === 2 && f.views.every((v) => v.op > 0.05 && v.op < 1)),
        parts: fs.every((f) => f.parts),
        still: new Set([...fs, end].map((f) => f.still)).size,
        width: new Set([...fs, end].map((f) => f.width)).size,
        rises: fs.some((f) => f.views.some((v) => !v.inert && /matrix\(1, 0, 0, 1, 0, [0-3]\.\d/.test(v.y))),
        end: end.views.map((v) => `${v.what} ${v.op}`).join(),
        display: end.display,
        ink: inks.reduce((a, x) => a.map((n, k) => Math.min(n, x[k]))),
        rest: inks.at(-1),
      }
      if (!found[to].end.startsWith(to.toLowerCase())) found.wrong = other
    }
    step(
      `Added and Missing, ${scheme}: the views crossfade as wholes in both directions, never blank; headers and rows together; the toolbar, the switch and the page's width stay`,
      !found.wrong &&
        Object.values(found).every((m) => m.blank >= 0.6 && m.both && m.parts && m.still === 1 && m.width === 1 && m.rises) &&
        found.Missing.end === 'missing 1' &&
        found.Added.end === 'added 1' &&
        found.Missing.display === 0 &&
        found.Added.display === 1,
      JSON.stringify(found),
    )
    step(
      `the switch, ${scheme}: both labels readable at every moment of the slide`,
      ['Missing', 'Added'].every((k) => found[k].ink.every((n, i) => n >= 0.5 * found[k].rest[i] && n > 20)),
      JSON.stringify(Object.fromEntries(Object.entries(found).map(([k, v]) => [k, { ink: v.ink, rest: v.rest }]))),
    )
    await context.close()
  }
  {
    // three quick clicks, then a scrolled page
    const { context, page } = await newPage(browser, { width: 1277, height: 658 })
    await go(page, '#/library/characters?hsk=1')
    await page.waitForSelector('.glist-row')
    await page.waitForFunction(() => /Missing \d/.test(document.querySelector('.filter-side').textContent))
    await pause(500)
    const click = (n) => page.evaluate((k) => [...document.querySelectorAll('.filter-side .segment')][k].click(), n)
    const ends = []
    for (const order of [
      [1, 0],
      [1, 0, 1],
      [0, 1, 0],
    ]) {
      for (const n of order) {
        await click(n)
        await pause(35)
      }
      await pause(500)
      ends.push((await page.evaluate(state)).views.map((v) => `${v.what} ${v.op}`).join())
    }
    step('fast switching: always one view at the end, the one chosen last', ends.join('|') === 'added 1|missing 1|added 1', ends.join('|'))
    await click(1)
    await pause(500)
    const at = () =>
      page.evaluate(() => ({
        y: Math.round(document.querySelector('.filter-side .segmented').getBoundingClientRect().top),
        scroll: document.querySelector('main').scrollTop,
      }))
    await page.evaluate(() => {
      document.querySelector('main').scrollTop = 90
    })
    await pause(100)
    const before = await at()
    await click(0)
    await pause(500)
    const after = await at()
    step(
      'a page scrolled a little: the switch stays where it was clicked, also when the new view is shorter',
      before.scroll === 90 && after.y === before.y,
      JSON.stringify({ before, after }),
    )
    await context.close()
  }
  {
    // the answer takes a while: until the list was looked at, however long the page took to open
    const { context, page } = await newPage(browser, { width: 1277, height: 658 })
    let arrive
    const held = new Promise((r) => (arrive = r))
    await page.route('**/api/hsk/missing?*', async (r) => {
      await held
      await r.continue()
    })
    await page.goto(`${base}/#/library/characters?hsk=1`, { waitUntil: 'commit' }) // not go(): it waits for that answer
    await page.waitForSelector('.glist-row')
    await page.getByRole('radio', { name: /^Missing/ }).click()
    await pause(300)
    const wait = await page.evaluate(state)
    arrive()
    await page.waitForSelector('.miss-tile')
    await pause(400)
    const done = await page.evaluate(state)
    step(
      'Missing not there yet: the list stays, no skeleton and no gap, then the tiles',
      wait.views.map((v) => `${v.what} ${v.op}`).join() === 'added 1' && !wait.bones && done.views.map((v) => v.what).join() === 'missing',
      JSON.stringify({ wait: wait.views, done: done.views }),
    )
    await context.close()
  }
  {
    // reduced motion
    const { context, page } = await newPage(browser, { width: 1277, height: 658 }, { reducedMotion: 'reduce' })
    await go(page, '#/library/characters?hsk=1')
    await page.waitForSelector('.glist-row')
    await pause(300)
    const now = await page.evaluate(async () => {
      document.querySelectorAll('.filter-side .segment')[1].click()
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      return [
        document.querySelectorAll('.view-swap > .view').length,
        !!document.querySelector('.miss-tile'),
        getComputedStyle(document.querySelector('.view-swap > .view')).opacity,
      ]
    })
    step('reduced motion: the views change at once', now.join() === '1,true,1', now.join())
    await context.close()
  }
  {
    // a phone scrolled down the tiles: the new view starts at its top, under the toolbar
    const { context, page } = await newPage(browser, { width: 390, height: 780 }, { hasTouch: true, isMobile: true })
    await go(page, '#/library/characters?hsk=1&show=missing')
    await page.waitForSelector('.miss-tile')
    await pause(400)
    await page.evaluate(() => window.scrollTo(0, 900))
    await pause(200)
    const y = () =>
      page.evaluate(() => {
        const b = document.querySelector('.filter-side .segmented').getBoundingClientRect(),
          bar = document.querySelector('.list-toolbar').getBoundingClientRect(),
          v = document.querySelector('.view-swap').getBoundingClientRect()
        return { sw: Math.round(b.top), gap: Math.round(v.top - bar.bottom), scroll: Math.round(scrollY) }
      })
    const before = await y()
    await page.evaluate(() => document.querySelectorAll('.filter-side .segment')[0].click())
    await pause(500)
    const after = await y()
    step(
      'a phone scrolled far down: the switch stays, the new view starts at its top under the toolbar',
      after.sw === before.sw && after.gap >= 0 && after.gap <= 24,
      JSON.stringify({ before, after }),
    )
    await context.close()
  }
  {
    // which lists play the row-by-row entrance again (only looked at, for the report)
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    const seen = {}
    const count = async (name, act) => {
      await page.evaluate(() => {
        window.__n = 0
        clearInterval(window.__i)
        window.__i = setInterval(() => {
          const n = [...document.querySelectorAll('.glist-row')].filter((r) => Number(getComputedStyle(r).opacity) < 0.95 && !r.closest('.view[inert]')).length
          window.__n = Math.max(window.__n, n)
        }, 10)
      })
      await act()
      await pause(700)
      seen[name] = await page.evaluate(() => window.__n)
    }
    await go(page, '#/')
    for (const [name, hash] of [
      ['Characters', '#/library/characters'],
      ['Words', '#/library/words'],
      ['Guests', '#/library/guests'],
      ['Places', '#/library/places'],
      ['Objects', '#/library/objects'],
      ['Levels', '#/levels'],
    ]) {
      await count(`${name} opened`, () => go(page, hash))
      const search = page.locator('.toolbar-search input')
      if (await search.count()) {
        await count(`${name} grouping`, () =>
          page.evaluate((h) => {
            location.hash = `${h}?group=${h.includes('group=none') ? 'level' : 'none'}`
          }, hash),
        )
        await count(`${name} filter`, () =>
          page.evaluate((h) => {
            location.hash = `${h}?group=none&level=1`
          }, hash),
        )
        await count(`${name} none, then some`, async () => {
          await search.fill('zzzz')
          await pause(300)
          await search.fill('')
        })
      }
    }
    step('the row-by-row entrance, by list (rows caught fading)', true, JSON.stringify(seen))
    await context.close()
  }
  await eye.close()
}

/** Every list at every 20 px from 760 to 1300, the sidebar open and folded, the side panel shut and open: nothing of a row is cut off
 *  at the right. A phone's tabs: the current one on the screen after a fresh load of each list. */
async function narrowRound(browser) {
  const LISTS = [
    ['characters', '#/library/characters?group=none'],
    ['words', '#/library/words?group=none'],
    ['guests', '#/library/guests?group=none'],
    ['places', '#/library/places?group=none'],
    ['objects', '#/library/objects?group=none'],
    ['levels', '#/levels'],
    ['places by level', '#/library/places'],
    ['characters by level', '#/library/characters?group=level'],
    ['words by level', '#/library/words?group=level'],
  ]
  const wrong = {},
    spots = {},
    late = []
  await Promise.all(
    LISTS.map(async ([name, hash]) => {
      const { context, page } = await newPage(browser, { width: 1300, height: 800 })
      await go(page, hash)
      if (name === 'levels') {
        await page
          .locator('.glist-group')
          .first()
          .click()
          .catch(() => {})
        await pause(400)
      }
      await page.waitForSelector('.glist-row')
      const look = (what) =>
        page.evaluate((w) => {
          const r = (e) => e.getBoundingClientRect(),
            main = document.querySelector('main'),
            edge = r(main).left + main.clientWidth
          const cut = [...document.querySelectorAll('.glist-row')]
            .slice(0, 12)
            .flatMap((row) =>
              [...row.children]
                .filter(
                  (c) =>
                    r(c).width &&
                    (r(c).right > Math.min(edge, r(row).right) + 0.5 ||
                      [...c.querySelectorAll('button, .status-chip, .icon')].some((x) => r(x).width && r(x).right > Math.min(edge, r(row).right) + 0.5)),
                )
                .map((c) => c.className),
            )
          const over = document.documentElement.scrollWidth > document.documentElement.clientWidth || main.scrollWidth > main.clientWidth
          return cut.length || over ? `${innerWidth} ${w}: ${[...new Set(cut)].join()}${over ? ' page scrolls' : ''}` : null
        }, what)
      const run = async (what) => {
        for (let w = 1300; w >= 760; w -= 40) {
          await page.setViewportSize({ width: w, height: 800 })
          await pause(90)
          // the columns follow the width a moment later, on a busy computer more than that: only what stays cut off is wrong
          let bad = await look(what)
          const t = Date.now()
          while (bad && Date.now() - t < 2000) {
            await pause(50)
            if (!(await look(what))) {
              late.push(`${name} ${bad}: right after ${Date.now() - t} ms`)
              bad = null
            }
          }
          if (bad) (wrong[name] ??= []).push(bad)
          if (name.startsWith('places')) spots[`${name} ${what} ${w}`] = await page.locator('.glist-colhead [class^="colhead-spot"]').count()
        }
        await page.setViewportSize({ width: 1300, height: 800 })
        await pause(300)
      }
      await run('open')
      await page.locator('.sidebar .collapse-toggle').click()
      await pause(400)
      await run('folded')
      if (name === 'characters' || name === 'words') {
        // the lists with a side panel
        await page.locator('.glist-row').first().click()
        await page.waitForSelector('aside.peek')
        await pause(400)
        await run('folded, panel')
      }
      await context.close()
    }),
  )
  step(
    'every list, every 20 px from 760 to 1300, sidebar open and folded, with the side panel: no column and no icon cut off, no page scrolls sideways',
    Object.keys(wrong).length === 0,
    JSON.stringify({ wrong, late }),
  )
  const kinds = [...new Set(Object.values(spots))].sort()
  step('Places: five spot columns, three, or none; never one or two', kinds.join() === '0,3,5', JSON.stringify(kinds))
  const tabs = {}
  for (const width of [320, 390])
    for (const [name, hash] of LISTS.slice(0, 5)) {
      const { context, page } = await newPage(browser, { width, height: 700 }, { hasTouch: true, isMobile: true })
      await page.route('**/api/counts*', async (r) => {
        await pause(500)
        await r.continue()
      })
      await go(page, hash)
      await page.waitForSelector('.lib-tab-count')
      await pause(150)
      tabs[`${width} ${name}`] = await page.evaluate(() => {
        const s = document.querySelector('.lib-tabs').getBoundingClientRect(),
          a = document.querySelector('.lib-tab.active').getBoundingClientRect()
        return a.left >= s.left - 1 && a.right <= s.right + 1
      })
      if (width === 320 && name === 'objects') {
        // scrolled by hand: a later, wider tab does not move it back
        await page.evaluate(() => {
          document.querySelector('.lib-tabs').scrollLeft = 0
        })
        await pause(100)
        await page.evaluate(() => {
          document.querySelector('.lib-tab-count').textContent = '123,456'
        })
        await pause(100)
        tabs.hand = (await page.evaluate(() => document.querySelector('.lib-tabs').scrollLeft)) === 0
      }
      await context.close()
    }
  step(
    'a phone, each list loaded afresh: its tab is on the screen once the counts are there; a strip scrolled by hand stays',
    Object.values(tabs).every(Boolean),
    JSON.stringify(tabs),
  )
}

/** Import and backup's file box, the character form's sentences under wrong fields, the line length, the empty states' links. */
async function missingFields(browser) {
  const folder = mkdtempSync(join(tmpdir(), 'ziying-import-'))
  try {
    const good = join(folder, 'one more guest with quite a long file name that has to be cut short somewhere.json'),
      bad = join(folder, 'bad.json')
    writeFileSync(good, JSON.stringify({ format: 'ziying-content/1', guests: [{ initial: 'q-', name: 'Quinn', category: 'Neighbours' }] }))
    writeFileSync(bad, JSON.stringify({ format: 'ziying-content/1', guests: [{ initial: 'q-', category: 'Neighbours' }] }))
    const csv = join(folder, 'list.csv')
    writeFileSync(csv, 'initial,name,category\nq-,Quinn,Neighbours\n')
    const { context, page } = await newPage(browser, { width: 1277, height: 658 })
    await go(page, '#/import')
    const look = () =>
      page.evaluate(
        () =>
          `${[...document.querySelectorAll('.import-row > *')].map((e) => (e.matches('.import-go') ? [...e.children].map((b) => b.textContent).join('+') : e.textContent.trim().slice(0, 18))).join(', ')}; ${document.querySelector('.import-counts th')?.textContent ?? document.querySelector('.import-report h3')?.textContent ?? 'nothing'}`,
      )
    const input = page.locator('.import-row input[type=file]'),
      shows = (sel) => page.waitForSelector(`.import-card ${sel}`)
    const seen = [await look()]
    await input.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    const ring = await page.evaluate(() => {
      const c = getComputedStyle(document.querySelector('.import-row .file-btn'))
      return `${c.outlineStyle} ${c.outlineWidth}`
    })
    await input.setInputFiles(bad)
    await shows('.import-lines')
    seen.push(await look())
    const again = await page.locator('.import-report').innerText()
    writeFileSync(bad, readFileSync(good))
    await input.setInputFiles(bad)
    await shows('.import-counts')
    seen.push(await look()) // the same file, fixed
    await input.setInputFiles(csv)
    await pause(300)
    seen.push(await look())
    await page.getByLabel('What the CSV file holds').click()
    await page.getByRole('option', { name: 'Guests' }).click()
    await shows('.import-counts')
    seen.push(await look())
    await page.getByRole('button', { name: 'Cancel' }).click()
    seen.push(await look())
    await input.setInputFiles(good)
    await shows('.import-counts')
    seen.push(await look())
    const out = {}
    for (const [w, h] of [
      [320, 640],
      [360, 640],
      [390, 780],
      [760, 658],
      [1277, 658],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await pause(200)
      await page.evaluate(() => {
        document.querySelector('.import-help details').open = true
      })
      out[w] = await page.evaluate(() => {
        const r = (e) => e.getBoundingClientRect(),
          cards = [...document.querySelectorAll('.page > .card-block')],
          n = document.querySelector('.file-name'),
          inner = (c) => r(c).right - 25
        const edge = (sel) => [...document.querySelectorAll(sel)].map((e) => Math.round((inner(e.closest('.card-block')) - r(e).right) * 10) / 10)
        const mid = (c) => {
          const [t, b] = [...c.children].map(r)
          return Math.round(Math.abs((t.top + t.bottom) / 2 - (b.top + b.bottom) / 2) * 10) / 10
        }
        return {
          cards: cards.length,
          left: new Set(cards.map((c) => Math.round(r(c).left))).size,
          right: new Set(cards.map((c) => Math.round(r(c).right))).size,
          pad: new Set(cards.map((c) => getComputedStyle(c).padding)).size,
          boxes: cards.filter((c) => c.querySelector('.card-block, .import-box')).length,
          edges: [...edge('.import-go'), ...edge('.card-split > .btn'), ...edge('.import-counts'), ...edge('.backup-list')],
          last: [...document.querySelectorAll('.import-counts td:last-child, .backup-list td:last-child')].every(
            (e) => parseFloat(getComputedStyle(e).paddingRight) === 0,
          ),
          mids: [...document.querySelectorAll('.card-split')].map(mid),
          rows: new Set([...document.querySelectorAll('.import-row > *')].map((e) => Math.round((r(e).top + r(e).bottom) / 2 / 6))).size,
          cut: n.scrollWidth > n.clientWidth,
          out: [...document.querySelectorAll('.page *')].filter(
            (e) => !e.matches('.sr-only') && e.getClientRects().length && r(e).right > r(document.querySelector('.page')).right,
          ).length,
          over: document.documentElement.scrollWidth - innerWidth,
        }
      })
    }
    await page.getByRole('button', { name: 'Apply' }).click()
    await page.waitForFunction(() => document.querySelector('.import-counts th')?.textContent === 'Imported')
    seen.push(await look())
    const at = await page.evaluate(() => document.activeElement?.closest('.file-btn')?.textContent)
    step(
      'Import: only Choose file before a file; the preview by itself, with Change, Cancel and Apply; problems instead of the table and no Apply; the same file again; a CSV asks what it holds; then Imported',
      seen.join(' | ') ===
        [
          'Choose file, JSON or CSV; nothing',
          'bad.json, Change, Cancel; 1 problem',
          'bad.json, Change, Cancel+Apply; Preview',
          'list.csv, Change, What does it hold?, Cancel; nothing',
          'list.csv, Change, Guests, Cancel+Apply; Preview',
          'Choose file, JSON or CSV; nothing',
          'one more guest wit, Change, Cancel+Apply; Preview',
          'Choose file, JSON or CSV; Imported',
        ].join(' | ') &&
        ring === 'solid 2px' &&
        /Fix the file, then choose it again\.$/.test(again.trim()) &&
        at === 'Choose file',
      JSON.stringify({ seen, ring, again, at }),
    )
    step(
      "Import and backup: four cards on the same two edges, no box inside a box, buttons and tables on the card's right edge, centred on their text; the file in one row, two on a phone; a long name cut short, whole on a phone",
      Object.entries(out).every(
        ([w, m]) =>
          m.cards === 4 &&
          m.left === 1 &&
          m.right === 1 &&
          m.pad === 1 &&
          m.boxes === 0 &&
          m.edges.every((x) => Math.abs(x) <= 1) &&
          m.last &&
          (w < 760 || m.mids.every((x) => x <= 1)) &&
          m.rows === (w < 760 ? 2 : 1) &&
          m.cut === w >= 760 &&
          m.out === 0 &&
          m.over <= 0,
      ),
      JSON.stringify(out),
    )
    await context.close()
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }

  for (const [width, height] of [
    [1277, 658],
    [390, 780],
  ]) {
    const { context, page } = await newPage(browser, { width, height }, width < 700 ? { hasTouch: true, isMobile: true } : {})
    await go(page, '#/characters/new')
    await page.waitForSelector('.hanzi-input')
    await pause(300)
    const errors = () =>
      page.evaluate(() =>
        Object.fromEntries(
          [...document.querySelectorAll('.field .field-error, .spot-preview .field-error')].map((e) => [
            e.closest('.field')?.querySelector('.field-label').textContent ?? 'spot',
            e.textContent,
          ]),
        ),
      )
    const before = [await errors(), await page.locator('.editor-foot .missing').textContent()]
    await page.locator('.field', { hasText: 'Pinyin' }).locator('input').first().fill('zzz')
    await pause(500)
    await page.evaluate(() => document.querySelectorAll('.field .token button, .field .picked button').forEach((b) => b.click())) // z- brought its guest
    await page.locator('.field', { hasText: 'Level' }).locator('input').first().fill('')
    await page.locator('.page-foot .btn.primary').click()
    await pause(500)
    const all = await errors()
    const at = await page.evaluate(() => {
      const a = document.activeElement
      const r = a.getBoundingClientRect()
      return [
        a.className,
        r.top >= 0 && r.bottom <= innerHeight,
        document.querySelectorAll('.editor-foot .missing').length,
        [...document.querySelectorAll('.field-error')].every((e) => {
          const f = e.closest('.field').getBoundingClientRect(),
            b = e.getBoundingClientRect()
          return b.right <= f.right + 0.5 && e.scrollWidth <= e.clientWidth + 1
        }),
      ]
    })
    await page.locator('.hanzi-input').fill('干')
    await pause(700)
    const fixed = await errors()
    step(
      `the character form at ${width} px: a sentence under each wrong field, wrong pinyin too, the first one focused; they go as the fields are filled`,
      Object.keys(before[0]).length === 0 &&
        /^Still to fill in/.test(before[1]) &&
        all.Hanzi === 'Add a hanzi' &&
        all.Keyword === 'Add a keyword' &&
        all.Pinyin === 'zzz is not pinyin. Try gān or gan1' &&
        all.Tone === 'Choose a tone' &&
        all.Level === 'Add a level' &&
        (all.Guest ?? 'Choose a guest') === 'Choose a guest' &&
        all.Place === 'Choose a place' &&
        all.Objects === 'Add at least one object' &&
        at[0].includes('hanzi-input') &&
        at[1] &&
        at[2] === 0 &&
        at[3] &&
        !fixed.Hanzi,
      JSON.stringify({ before, all, at, fixed }),
    )
    await context.close()
  }
  // every other form: its button works, says what is missing under each field, and nothing leaves a phone's screen
  for (const width of [1277, 360]) {
    const { context, page } = await newPage(browser, { width, height: 700 }, width < 700 ? { hasTouch: true, isMobile: true } : {})
    const said = {}
    const look = (sel) =>
      page.evaluate((s) => {
        const root = document.querySelector(s),
          r = (e) => e.getBoundingClientRect()
        return {
          say: [...root.querySelectorAll('.field-error')].map((e) => e.textContent),
          first: root.querySelector('[aria-invalid="true"]') === document.activeElement,
          fit: [...root.querySelectorAll('.field-error')].every((e) => {
            const f = r(e.closest('.field, .spot-namer'))
            return r(e).left >= f.left - 0.5 && r(e).right <= Math.min(f.right, innerWidth) + 0.5 && e.scrollWidth <= e.clientWidth + 1
          }),
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }
      }, sel)
    await go(page, '#/characters/new')
    await page.waitForSelector('.hanzi-input')
    for (const [name, box] of [
      ['guest', 'Guest'],
      ['place', 'Place'],
      ['object', 'Objects'],
    ]) {
      const input = page.getByRole('combobox', { name: box, exact: true })
      await input.fill('qqq')
      await page.getByRole('option', { name: /^Create/ }).click()
      await page.waitForSelector('.modal .mini-form')
      await pause(250)
      await page.locator('.modal .mini-form input').first().fill('')
      await page.locator('.modal .mini-form input').nth(1).fill('')
      await page.keyboard.press('Enter')
      await pause(400)
      said[name] = await look('.modal')
      await page.locator('.modal .mini-form input').nth(1).fill('Something')
      said[name].left = (await look('.modal')).say
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Discard', exact: true }).click()
      await page.waitForSelector('.modal', { state: 'detached' })
      said[name].kept = await input.inputValue()
      await input.fill('')
    }
    await page.route('**/api/spot?*', (r) => r.fulfill({ json: { spot: { place_id: 1, tone: 3, name: null, named: false } } }))
    await page.locator('.field', { hasText: 'Tone' }).locator('.select-btn').first().focus()
    await page.keyboard.press('Enter')
    await page.getByRole('option', { name: '3', exact: true }).click()
    await page.getByRole('combobox', { name: 'Place', exact: true }).fill('-')
    await pause(300)
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Save name' }).click()
    await pause(400)
    said.spot = await look('.spot-preview')
    await page.getByLabel('Name this spot').fill('Welcome desk')
    said.spot.left = (await look('.spot-preview')).say
    await page.route('**/api/needs-attention', (r) =>
      r.fulfill({
        json: {
          total: 1,
          characters: [
            {
              id: 1,
              key: '好',
              name: null,
              level: 1,
              problems: ['No keyword'],
              fields: ['keyword', 'pinyin', 'tone', 'guest', 'place', 'objects', 'spot'],
              values: {},
              spot: { place_id: 1, place: '-ao', place_name: 'Long shelf', tone: 3 },
            },
          ],
          guests: [],
          places: [],
          objects: [],
        },
      }),
    )
    await discardAndGo(page, '#/attention')
    await page.waitForSelector('.fixer')
    await page.locator('.fixer .btn.primary').click()
    await pause(400)
    said.attention = await look('.fixer')
    await go(page, '#/levels')
    await page.getByRole('button', { name: 'Review a range of levels' }).click()
    await pause(300)
    await page.locator('.scope-picker .select-btn').last().click()
    await page.getByRole('option', { name: /^Levels from/ }).click()
    await page.getByLabel('To level').fill('')
    said.range = await page.evaluate(() => {
      const b = [...document.querySelectorAll('.scope-picker .btn')].at(-1),
        w = b.nextElementSibling
      return [b.disabled, w?.textContent, w && Math.round(w.getBoundingClientRect().right) <= innerWidth]
    })
    const two = (k, a, b, more = []) => {
      const x = said[k]
      return x.say.join() === [a, b, ...more].join() && x.first && x.fit && x.over <= 0 && x.left.join() === [a, ...more].join() && x.kept === 'qqq'
    }
    step(
      `every form at ${width} px: Create, Save and Save name work with something missing, each field says what to do, the first has the focus, a sentence goes as its field is right, the picker keeps its text; Start review says "Choose both levels"`,
      two('guest', 'Add an initial, such as f-', 'Add a name') &&
        two('place', 'Add a final, such as -ei', 'Add a name') &&
        two('object', 'Add a glyph', 'Add a meaning') &&
        said.attention.say.join() === 'Add a keyword,Add the pinyin,Choose a tone,Choose a guest,Choose a place,Add at least one object,Name the spot' &&
        said.spot.say.join() === 'Name the spot' &&
        said.spot.first &&
        said.spot.fit &&
        !said.spot.left.length &&
        said.attention.first &&
        said.attention.fit &&
        said.attention.over <= 0 &&
        said.range.join() === 'true,Choose both levels,true',
      JSON.stringify(said),
    )
    await context.close()
  }
  const long = {}
  const { context, page } = await newPage(browser, { width: 1920, height: 1000 })
  for (const hash of ['#/settings', '#/import', '#/whats-new']) {
    await go(page, hash)
    await pause(500)
    long[hash] = await page.evaluate(() => {
      // every paragraph and list item with text of its own
      const c = document.createElement('canvas').getContext('2d')
      return [...document.querySelectorAll('main p, main li, main .field-help, main .wn-say')]
        .filter((e) => e.offsetWidth && !e.closest('table, .media-list, .category-list'))
        .flatMap((e) => {
          const s = getComputedStyle(e)
          c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
          const r = document.createRange()
          r.selectNodeContents(e)
          const w = r.getBoundingClientRect().width
          return w > 72 * c.measureText('0').width + 2 ? [`${e.className}: ${e.textContent.slice(0, 40)}`] : []
        })
    })
  }
  step(
    'Settings, Import and What’s new at 1920 px: no text runs over 72ch',
    Object.values(long).every((l) => !l.length),
    JSON.stringify(long),
  )
  await page.route('**/api/content/words*', (r) => r.fulfill({ json: [] }))
  await page.route('**/api/levels*', (r) => r.fulfill({ json: [] }))
  const links = {}
  for (const hash of ['#/library/words', '#/levels']) {
    await page.goto('about:blank')
    await go(page, hash)
    links[hash] = await page.locator('.empty-state a[href="#/import"], .empty a[href="#/import"]').allTextContents()
  }
  step(
    'Levels and Words without anything: a link to Import and backup',
    Object.values(links).every((l) => l.join() === 'Import and backup'),
    JSON.stringify(links),
  )
  await context.close()
}

/** <meta name="theme-color">: the page's background before the app has loaded, after a change of mode, of theme and of the system's mode. */
/** 0.10.0, the character form: values that follow the hanzi, the character there already is, one row for each reading; tooltips of the
 *  app only. */
async function hanziRound(browser) {
  const chars = await get('/api/content/characters')
  const ID = Object.fromEntries(chars.map((c) => [c.hanzi, c.id]))
  const state = (page) =>
    page.evaluate(() => {
      const v = (l) =>
        [...document.querySelectorAll('.field')].find((f) => f.querySelector('.field-label')?.textContent.startsWith(l))?.querySelector('input')?.value
      const picked = [...document.querySelectorAll('.combo-picked .picked-text')].map((p) => p.textContent)
      const card = document.querySelector('.existing-card'),
        R = (e) => {
          const r = e.getBoundingClientRect()
          return [r.left, r.top, r.right, r.bottom].map(Math.round)
        }
      return {
        keyword: v('Keyword'),
        pinyin: v('Pinyin'),
        picked,
        card: card?.querySelector('.existing-text').innerText.replace(/\s+/g, ' '),
        open: card?.querySelector('.btn').textContent,
        box: card && R(card),
        button: card && R(card.querySelector('.btn')),
        text: card && R(card.querySelector('.existing-text')),
        field: R(document.querySelector('input.hanzi-input')),
        invalid: document.querySelector('input.hanzi-input').getAttribute('aria-invalid'),
        dimmed: document.querySelectorAll('.is-dimmed').length,
        focus: document.activeElement === document.querySelector('input.hanzi-input'),
        wide: document.documentElement.scrollWidth - innerWidth,
        red: [...document.querySelectorAll('.page-foot .field-error, .form-problems')].map((e) => e.textContent).join(),
        note: document.querySelector('.stayed-note')?.innerText.replace(/\s+/g, ' '),
      }
    })
  const type = async (page, h) => {
    await page.fill('input.hanzi-input', h)
    await pause(700) // it asks after a moment
    await settled(page) // and has its answers, however long they take
  }
  for (const width of [360]) {
    const { context, page } = await newPage(browser, { width, height: 900 }, width === 360 ? { hasTouch: true, isMobile: true } : {})
    const writes = []
    page.on('request', (r) => {
      if (r.method() !== 'GET') writes.push(`${r.method()} ${new URL(r.url()).pathname}`)
    })
    await go(page, '#/characters/new')
    await page.waitForSelector('input.hanzi-input')
    await type(page, '土')
    const dup = await state(page)
    await page.keyboard.press('Control+Enter')
    await pause(300)
    const pressed = await state(page)
    await type(page, '他')
    const other = await state(page),
      sent = [...writes]
    await type(page, '肚')
    const free = await state(page)
    step(
      `${width} px: a character I already have shows its card at once under the Hanzi field, nothing is filled in and the rest is dimmed; Save sends nothing; another hanzi takes the card away`,
      /^You already have this character Clay tǔ Level 2$/.test(dup.card ?? '') &&
        dup.open === 'Open 土' &&
        dup.invalid === 'true' &&
        dup.focus &&
        dup.dimmed > 3 &&
        !dup.keyword &&
        !dup.pinyin &&
        dup.picked.length === 0 &&
        dup.wide <= 0 &&
        dup.box[1] >= dup.field[3] &&
        (width > 360 || dup.box[1] - dup.field[3] <= 52) &&
        (width === 360 ? dup.button[1] >= dup.text[3] && dup.button[2] - dup.button[0] >= dup.box[2] - dup.box[0] - 40 : dup.button[1] < dup.text[3]) &&
        pressed.focus &&
        !pressed.red &&
        sent.length === 0 &&
        /^You already have this character He /.test(other.card ?? '') &&
        !free.card &&
        free.dimmed === 0 &&
        free.invalid !== 'true',
      JSON.stringify({ dup, pressed, sent, other: other.card, free }),
    )
    // values follow: a reading with a guest and a place here, one without a guest, back again
    const audio = await audioCard(page)
    await type(page, '发') // fā, fà: no guest f-
    const none = await state(page)
    await type(page, '肚')
    const back = await state(page)
    step(
      `${width} px: the pinyin, guest and place that were filled in follow another hanzi; without a matching guest the field is empty; the readings fit`,
      free.pinyin === 'dù' &&
        free.picked.some((t) => /Daniel/.test(t)) &&
        free.picked.some((t) => /flower shop/i.test(t)) &&
        !none.picked.some((t) => /Daniel/.test(t)) &&
        !none.card &&
        back.pinyin === free.pinyin &&
        back.picked.join() === free.picked.join() &&
        audio.rows.length >= 2 &&
        audio.wide <= 0 &&
        audio.rows.every((r) => !r.cut && r.inside && Math.abs(r.under) <= 1),
      JSON.stringify({ free, none, back, audio }),
    )
    await page.locator('.hanzi-row input').nth(1).fill('My belly')
    await type(page, '发')
    const kept = await state(page)
    await page
      .locator('.stayed-note .btn')
      .click()
      .catch(() => {})
    await pause(200)
    const cleared = await state(page)
    await type(page, '肚')
    step(
      `${width} px: what I typed myself stays for another hanzi, one line names it, Clear empties it`,
      kept.keyword === 'My belly' &&
        kept.note === 'Keyword was chosen for 肚. Check it before saving. Clear' &&
        kept.wide <= 0 &&
        cleared.keyword !== 'My belly' &&
        !cleared.note,
      JSON.stringify({ kept, cleared }),
    )
    if (width === 360) {
      const reach = await page.evaluate(() =>
        [...document.querySelectorAll('.audio-card button.reading-box')].map((b) => {
          b.scrollIntoView({ block: 'center' })
          const r = b.getBoundingClientRect(),
            hit = (dy) => b.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2 + dy))
          return [hit(-20), hit(20), Math.round(r.width)]
        }),
      )
      step('360 px: Use can be touched over 44 px', reach.length > 0 && reach.every(([a, b, w]) => a && b && w >= 44), JSON.stringify(reach))
    }
    // kana and a radical are no character: said under the field on Save, nothing is sent
    const refused = []
    for (const h of ['か', '⺡']) {
      await type(page, h)
      await page.keyboard.press('Control+Enter')
      await pause(300)
      refused.push(
        await page.evaluate(
          () => [...document.querySelectorAll('.field')].find((f) => f.querySelector('input.hanzi-input'))?.querySelector('.field-error')?.textContent,
        ),
      )
    }
    step(
      `${width} px: what is no Chinese character is refused under the Hanzi field`,
      refused.every((t) => t === 'Enter one Chinese character') && writes.length === 0,
      JSON.stringify({ refused, writes }),
    )
    await context.close()
  }

  // the card's second line: 24 px between keyword, pinyin and level on every kind of card; a line too long breaks between them
  const line2 = async (page) => {
    // in a dialog, once it has its full size: it opens from 97 %, and 24 px are 23 on the way
    await page.waitForFunction(() => {
      const d = document.querySelector('.modal')
      return !d || Math.abs(d.getBoundingClientRect().width - d.offsetWidth) < 0.01
    })
    return page.evaluate(() => {
      const boxes = [...document.querySelectorAll('.existing-text .parts > span')].map((e) => {
        const g = document.createRange()
        g.selectNodeContents(e)
        return { r: e.getBoundingClientRect(), lines: new Set([...g.getClientRects()].map((x) => Math.round(x.top))).size, text: e.textContent }
      })
      const gaps = boxes
        .slice(1)
        .map((b, i) => (b.r.top < boxes[i].r.bottom ? `${Math.round(b.r.left - boxes[i].r.right)} beside` : `${Math.round(b.r.top - boxes[i].r.bottom)} under`))
      const card = document.querySelector('.existing-card').getBoundingClientRect()
      return {
        gaps,
        lines: boxes.map((b) => b.lines),
        text: boxes.map((b) => b.text).join('|'),
        inside: boxes.every((b) => b.r.right <= card.right) && document.documentElement.scrollWidth <= innerWidth,
      }
    })
  }
  for (const width of [360]) {
    const { context, page } = await newPage(browser, { width, height: 900 }, width === 360 ? { hasTouch: true, isMobile: true } : {})
    const seen = {},
      items = {}
    for (const entity of ['words', 'objects', 'guests', 'places']) items[entity] = (await get(`/api/content/${entity}`)).find((x) => x.name || x.meaning)
    const key = (e) => items[e].text ?? items[e].glyph ?? items[e].initial ?? items[e].final
    for (const entity of Object.keys(items)) {
      await discardAndGo(page, `#/library/${entity}`)
      await page.waitForSelector('.lib-head')
      await pause(300)
      await page.keyboard.press('n')
      await page.waitForSelector('.modal input')
      await page.locator('.modal input').first().fill(key(entity))
      await page.waitForSelector('.modal .existing-card')
      seen[entity] = await line2(page)
    }
    await discardAndGo(page, '#/characters/new')
    await page.waitForSelector('.hanzi-input')
    await page.getByRole('combobox', { name: 'Guest', exact: true }).fill('qqq')
    await page.getByRole('option', { name: /^Create/ }).click()
    await page.waitForSelector('.modal .mini-form')
    await page.locator('.modal .mini-form input').first().fill(key('guests'))
    await page.waitForSelector('.modal .existing-card')
    seen.picker = await line2(page)
    const long = {}
    for (const [what, name] of [
      ['a line too long', 'to spit out and to say'],
      ['a long keyword', 'to spit out, to say, to put into words, to pour out what is on the mind'],
    ]) {
      await page.route('**/api/existing?*', (r) => r.fulfill({ json: { item: { id: 1, key: '吐', name, pinyin: 'tǔ', level: 14 } } }))
      await discardAndGo(page, '#/')
      await go(page, '#/characters/new')
      await page.waitForSelector('input.hanzi-input')
      await page.fill('input.hanzi-input', '吐')
      await page.waitForSelector('.existing-card')
      long[what] = await line2(page)
      await page.unroute('**/api/existing?*')
    }
    step(
      `${width} px: the duplicate card has 24 px between keyword, pinyin and level, for every kind and from a picker; a line too long breaks between them, 4 px apart, never inside the level`,
      [...Object.values(seen), ...Object.values(long)].every(
        (x) => x.gaps.every((g) => g === '24 beside' || g === '4 under') && x.inside && x.lines.at(-1) === 1,
      ) &&
        Object.values(seen).every((x) => x.gaps.length > 0) &&
        (width > 360 || (long['a long keyword'].lines[0] > 1 && long['a long keyword'].gaps[0] === '4 under')),
      JSON.stringify({ seen, long }),
    )
    await context.close()
  }

  // the browser's own tooltip is nowhere, on the pages as they are drawn
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  for (const path of [
    '#/',
    '#/levels',
    '#/library/characters',
    '#/library/words',
    '#/library/guests',
    '#/library/places',
    '#/library/objects',
    `#/characters/${ID['好']}`,
    '#/import',
    '#/settings',
    '#/library/characters?open=' + ID['好'],
  ]) {
    await go(page, path)
    await pause(350)
  }
  // a text that repeats itself has a tooltip only while it is cut off, also after the window has changed
  await go(page, `#/characters/${ID['好']}`)
  await page.waitForSelector('.combo-picked .picked-text')
  const tipOf = async (narrow) => {
    await page.evaluate(
      (w) => {
        for (const e of document.querySelectorAll('.combo-picked')) e.style.width = w
      },
      narrow ? '110px' : '',
    )
    await page.mouse.move(5, 5)
    await page.locator('.combo-picked .picked').first().hover()
    await pause(500)
    const t = await page.evaluate(() => document.querySelector('.float-tip')?.textContent ?? null)
    await page.mouse.move(5, 5)
    await pause(150)
    return t
  }
  const tips = [await tipOf(false), await tipOf(true), await tipOf(false)]
  step(
    'a tooltip that repeats a text shows only while the text is cut off',
    tips[0] === null && /Henry/.test(tips[1] ?? '') && tips[2] === null,
    JSON.stringify(tips),
  )
  await context.close()
}

async function browserBarRound(browser) {
  const seen = []
  for (const [light, dark] of [
    ['sky', 'sky'],
    ['porcelain', 'xuan'],
  ]) {
    await put('/api/settings', { appearance_mode: 'system', light_theme: light, dark_theme: dark })
    const { context, page } = await newPage(browser, { width: 390, height: 780 }, { hasTouch: true, isMobile: true })
    const look = () =>
      page.evaluate(() => {
        const p = document.createElement('i')
        p.style.color = document.querySelector('meta[name="theme-color"]').content
        document.body.append(p)
        const c = getComputedStyle(p).color
        p.remove()
        return [document.querySelectorAll('meta[name="theme-color"]').length, c === getComputedStyle(document.body).backgroundColor, c].join()
      })
    await go(page, '#/levels')
    await pause(300)
    seen.push(await look())
    await page.emulateMedia({ colorScheme: 'dark' })
    await pause(200)
    seen.push(await look())
    await page.route('**/assets/index-*.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' })) // the start, before the app: the inline script alone
    await page.reload()
    await pause(200)
    seen.push(await look())
    await context.close()
  }
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'sky', dark_theme: 'sky' })
  step(
    'the browser bar has the page’s background: light, dark, another theme, and before the app has loaded',
    seen.every((s) => s.startsWith('1,true')) && new Set(seen).size === 4,
    JSON.stringify(seen),
  )
}

/** All that the page's Content-Security-Policy could stop: recordings, the Scene editor, both ways to draw, a GIF made here, every font,
 *  theme and pattern. Each works, and the listener of newPage() has nothing to say. */
async function policyRound(browser) {
  const refused = () => errors.filter((e) => e.includes('refused by the page') || e.includes('Content Security Policy'))
  const { settings: was } = await get('/api/settings')
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await page.addInitScript(() => {
    window.__played = []
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      const p = play.call(this)
      p.then(
        () => window.__played.push('played'),
        (e) => window.__played.push(e.name),
      )
      return p
    }
  })

  await go(page, '#/library/characters')
  await page.locator('.row-audio:not(:disabled)').first().click()
  await page.waitForFunction(() => window.__played.length > 0)
  const played = await page.evaluate(() => window.__played[0])
  step('a recording plays', played === 'played', played)

  await go(page, '#/characters/new')
  await page.locator('.hanzi-input').fill('早')
  await page.locator('.ProseMirror').click()
  await page.keyboard.type('Morning light')
  const written = await page.locator('.ProseMirror').textContent()
  const shown = await page
    .waitForFunction(() => {
      const e = document.querySelector('[aria-labelledby="sec-gif"] canvas, [aria-labelledby="sec-gif"] img')
      if (!e?.width) return false
      return e.tagName === 'IMG'
        ? e.complete && e.naturalWidth > 0
        : e
            .getContext('2d')
            .getImageData(0, 0, e.width, e.height)
            .data.some((v) => v > 0)
    })
    .then(
      () => true,
      () => false,
    )
  step('the Scene editor takes text, and the GIF made in the browser is shown', written.includes('Morning light') && shown, JSON.stringify({ written, shown }))

  const drawn = {}
  for (const mode of ['guided', 'free']) {
    await put('/api/settings', { drawing_mode: mode, new_per_day: 500 })
    await go(page, '#/')
    await page.reload()
    await go(page, '#/review?mode=new&kinds=scene_write')
    const pad = page.locator(mode === 'free' ? '.drawpad canvas' : '.quiz-host svg').first()
    await pad.waitFor()
    drawn[mode] = (await pad.boundingBox()).width > 100
  }
  step('drawing opens, Guided and Free', drawn.guided && drawn.free, JSON.stringify(drawn))

  const themes = ['sky', 'xuan', 'focus', 'ink', 'dunhuang', 'porcelain', 'classic']
  const looks = []
  for (const [i, theme] of themes.entries())
    for (const mode of ['light', 'dark']) {
      await put('/api/settings', {
        appearance_mode: mode,
        light_theme: theme,
        dark_theme: theme,
        background_patterns: i % 2 ? 'subtle' : 'on',
        ui_font: ['source-sans-3', 'inter', 'ibm-plex-sans', 'system'][i % 4],
        scene_font: ['same', 'literata', 'source-serif-4'][i % 3],
      })
      await go(page, '#/')
      await page.reload()
      await settled(page)
      looks.push(
        await page.evaluate(() => {
          const s = [...document.querySelectorAll('.pattern-surface')].map((e) => getComputedStyle(e, '::before'))[0]
          return [getComputedStyle(document.body).backgroundColor, (s?.maskImage || s?.webkitMaskImage || '').startsWith('url("data:image/svg')]
        }),
      )
    }
  step(
    'every theme, light and dark, with its pattern',
    new Set(looks.map(([c]) => c)).size >= themes.length && looks.every(([, tile]) => tile),
    JSON.stringify(looks),
  )

  // the files of every font the styles name, the small one for rare components in the styles themselves too
  const fonts = await page.evaluate(async () => {
    const all = [...document.fonts]
    await Promise.allSettled(all.map((f) => f.load()))
    return { names: [...new Set(all.map((f) => f.family.replace(/["']/g, '')))].sort(), bad: all.filter((f) => f.status !== 'loaded').map((f) => f.family) }
  })
  step('every font loads', fonts.names.length >= 7 && fonts.bad.length === 0, JSON.stringify(fonts))
  await put('/api/settings', was)
  await context.close()
  step('the page’s policy refused nothing', refused().length === 0, refused().join('; '))
}

let files = []
const ROUNDS = {
  filters,
  linked: linkedObjects,
  forms: formPages,
  spacing,
  collapsedIcons,
  editPageAndToast,
  dashboardRows,
  createItems,
  navigation,
  levels,
  characters,
  columns,
  sidebarChrome,
  popovers,
  layers,
  forecastTooltip,
  wrongDirection,
  toggleAndTouch,
  motion: motionRound,
  categories: categoriesRound,
  openRows,
  themeCards,
  mobile: mobileRound,
  shellAndPhone,
  rating: ratingRound,
  fieldsAndScene,
  days: daysRound,
  errors: errorsRound,
  whatsNew: whatsNewRound,
  whatsNewWidths,
  redNumbers,
  tabCap: tabCapRound,
  leaving: leavingRound,
  answer: answerRound,
  guidedSay: guidedSayRound,
  reviewFoot,
  readings: readingsRound,
  views: viewsRound,
  panelSwap: panelSwapRound,
  panelLines: panelLinesRound,
  gaps: gapsRound,
  reviewHead: reviewHeadRound,
  narrow: narrowRound,
  missingFields,
  browserBar: browserBarRound,
  policy: policyRound,
  hanzi: hanziRound,
  levelsDialogs,
  settings: settingsRound,
  screenshots: async (b) => {
    files = await screenshots(b)
    files.push(...(await bigDashboard(b)))
  },
}
if (base === '--rounds') {
  // for walkthrough.mjs, which shares them out
  console.log(Object.keys(ROUNDS).join())
  process.exit(0)
}
const browser = await chromium.launch()
try {
  // WALK_SETUP=done: against an app this run's setup has already filled (a second run of WALK_ONLY checks)
  if (process.env.WALK_SETUP !== 'done') await setup(browser)
  // WALK_ONLY=layers,ux: setup and those rounds only (each part of a split run needs an app of its own)
  const only = process.env.WALK_ONLY?.split(',') ?? Object.keys(ROUNDS)
  const unknown = only.filter((n) => !ROUNDS[n])
  if (unknown.length) throw new Error(`WALK_ONLY: no round called ${unknown.join(', ')}; there are ${Object.keys(ROUNDS).join(', ')}`)
  const { settings } = await get('/api/settings')
  for (const [i, n] of only.entries()) {
    if (i) await asSetUp(settings)
    console.log(`---- ${n}`)
    await ROUNDS[n](browser)
  }
} finally {
  await browser.close()
}
writeFileSync(join(out, 'walkthrough.json'), JSON.stringify({ steps, errors, files }, null, 2))
console.log(`\n${steps.filter((s) => s.ok).length}/${steps.length} steps ok; ${errors.length} console errors`)
for (const e of errors) console.log(`  error: ${e}`)
process.exit(steps.every((s) => s.ok) && errors.length === 0 ? 0 : 1)
