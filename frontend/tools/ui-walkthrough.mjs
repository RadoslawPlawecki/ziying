// The v0.6.1 interface, driven like a person would, with the checks of the v0.6.1 spec:
//   - collapse and expand the sidebar on video; every transition is also stepped frame by frame (the CSS
//     transitions paused and moved 25 ms at a time) and the icons and the page width are measured in every
//     frame: no icon may move sideways and the page may not reflow; the collapse button stays inside the sidebar;
//   - the sidebar header and footer: collapsed, the logo is the expand button (字, » on hover and keyboard focus),
//     one control that keeps the focus; the footer row; no two controls overlap, expanded or collapsed;
//   - popovers, menus and dialogs (Display, Filter, ⋯, search, a guest's dialog) open with a 140 ms transition and
//     stay until their close transition (100 ms) has run; Display and Filter on video and frame by frame;
//   - every sidebar item: no blank frame while the page changes, each page starts at the top, Back restores
//     the scroll position; G + key still goes everywhere;
//   - Levels opens at scrollY 0; opening and closing a level group does not move anything above it;
//   - Characters: P plays the focused row's audio, Enter opens the peek panel, J/K move it, Esc closes it with
//     focus back on the row;
//   - Guests and Places: the status chips start at the same x in every row (and the spot columns line up);
//   - Review: the Tab key cap shows in the Keyword field (top right, inside it) and Tab moves to Pinyin;
//   - round 3: the tab icon in index.html is the v0.5.0 favicon byte for byte; the page grows when the sidebar
//     folds; the forecast's first-bar tooltip stays inside its tile;
//   - round 4: the Characters mosaic (hover tooltip, arrows, click and Enter open the peek panel; with 100 levels
//     of 40 characters the tile stays at most 700 px high); "All n" of Hardest opens Characters with the misses
//     chip; the forecast names the months, no summary line; This week names its Monday to Sunday;
//   - round 5: a card answered wrong and then right (the differences marked, then two checks); Too easy after
//     Incorrect shakes, says why and saves nothing; a stroke drawn backwards says "Wrong direction: start at the dot";
//   - round 6: with nothing due, Review (click, Enter on the dashboard, G R) stays on the page and says when the
//     next card is due (the browser clock fixed); every sidebar icon keeps its x and y when the sidebar folds;
//     with the peek panel open, J five times changes neither the panel's box nor shows a loading state.
//   - round 7: at 1440, 1024 and 800 px, from the sidebar and the dashboard, the "Nothing to review" message
//     keeps "at 04:00" on one line and its title on one line, 240-360 px wide and inside the window.
//   - round 8: the fold at full speed, sampled every animation frame (main's left edge one way, <= 40 px a
//     frame; the mosaic keeps its columns); an object used by 100 seeded characters shows 2 rows ending in
//     "+n" and the heading "Used by 100 characters" (a link) opens the filtered Characters list; the character edit page at 1440, 1280 and
//     1024 px (no horizontal overflow, paired cards aligned); a toast (bottom right, left-aligned, 5 s, held
//     while hovered).
//   - spacing: the key gaps of the spacing system, from bounding boxes within 1 px, on the Dashboard, the Characters
//     list, a create dialog and the New character page.
//   - UX round (v0.7): the sidebar and a level group toggled twice within 100 ms, sampled every frame (no jump,
//     back where they started); Ctrl+K "new ch" lists New character with its keys; ? opens Keyboard shortcuts;
//     Suspend shows an Undo toast and Undo restores the card; Enter twice on a rating records one answer; at
//     390 px on a touch screen with a 34 px home indicator, the bar clears it, and Filter and the peek panel
//     close with a swipe (a short drag springs back, a drag in the body leaves the sheet).
//   - layers: with a ⋯ menu, Filter, Display, a Select or a picker's list open, the element at each choice's centre is the
//     choice itself (1440, 1024, 390 px); Today's menu grid; following on scroll and resize, flipping, the focus.
// Any console error, page error or failed request fails the run. Then screenshots in Xuan paper, Ink night and
// Focus dark at 1440×900: the sidebar expanded and collapsed (one item hovered), Dashboard with the sidebar
// expanded and collapsed, Levels, Characters with one row hovered and with the peek panel, Guests, Places, the
// Review card with the Tab hint and the answer side at 1440 and 800 px; last, the dashboard with 100 levels.
// The screenshots are for checking the work only: they go to a folder outside the repository (the temp folder
// by default) and are never kept in the repo.
//
//   node tools/ui-walkthrough.mjs <base-url> [out-dir]
//
// Run it against a throwaway app with an EMPTY data folder (a copy of ~/Ziying/resources in it is fine), never
// your own: it imports made-up demo content, adds recordings, answers cards and changes the appearance.
//   uv run ziying --data <empty scratch folder> run --no-browser --port 8716
//   node tools/ui-walkthrough.mjs http://127.0.0.1:8716
import { execFileSync } from 'node:child_process'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { outDir } from './outdir.mjs'

const [base, outArg] = process.argv.slice(2)
if (!base) {
  console.error('usage: node tools/ui-walkthrough.mjs <base-url> [out-dir]  (out-dir outside the repository; default: the temp folder)')
  process.exit(2)
}
const out = outDir(outArg, 'walkthrough')
console.log(`screenshots in ${out}`)
mkdirSync(out, { recursive: true })
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(method, path, body) {
  const r = await fetch(`${base}${path}`, {
    method, headers: body instanceof FormData || body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
  })
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
  return r.json()
}
const get = (p) => call('GET', p)
const post = (p, b = {}) => call('POST', p, b)
const put = (p, b) => call('PUT', p, b)
const del = (p) => call('DELETE', p)

// ------------------------------------------------------------------ demo content (made-up mnemonics)
const CHARS = [
  ['好', 'Good', 'hǎo', 3, 1, 'h-', '-ao', ['女', '子']], ['林', 'Grove', 'lín', 2, 1, 'l-', '-in', ['木']],
  ['明', 'Bright', 'míng', 2, 1, 'm-', '-ing', ['日', '月']], ['休', 'Rest', 'xiū', 1, 1, 'x-', '-iu', ['亻', '木']],
  ['河', 'River', 'hé', 2, 1, 'h-', '-e', ['氵', '口']], ['冰', 'Ice', 'bīng', 1, 1, 'b-', '-ing', ['冫', '水']],
  ['土', 'Soil', 'tǔ', 3, 2, 't-', '-u', ['土']], ['口', 'Mouth', 'kǒu', 3, 2, 'k-', '-ou', ['口']],
  ['木', 'Wood', 'mù', 4, 2, 'm-', '-u', ['木']], ['日', 'Day', 'rì', 4, 2, 'r-', '-i', ['日']],
  ['女', 'Woman', 'nǚ', 3, 2, 'n-', '-ü', ['女']], ['子', 'Child', 'zǐ', 3, 2, 'z-', '-i', ['子']],
  ['字', 'Written character', 'zì', 4, 3, 'z-', '-i', ['宀', '子']], ['森', 'Forest', 'sēn', 1, 3, 's-', '-en', ['木']],
  ['大', 'Big', 'dà', 4, 3, 'd-', '-a', ['大']], ['马', 'Horse', 'mǎ', 3, 3, 'm-', '-a', ['马']],
  ['妈', 'Mum', 'mā', 1, 3, 'm-', '-a', ['女', '马']], ['他', 'He', 'tā', 1, 4, 't-', '-a', ['亻']],
]
function demoContent() {
  const USED = new Set(CHARS.map(([, , , tone, , , place]) => `${place}${tone}`))
  const guests = [
    ['h-', 'Harry Houdini', 'male'], ['l-', 'Lady Gaga', 'female'], ['m-', 'Mickey Mouse', 'fictional'], ['x-', 'Xena', 'fictional'],
    ['b-', 'Bruce Lee', 'male'], ['t-', 'Tintin', 'fictional'], ['k-', 'Frida Kahlo', 'female'], ['r-', 'Robin Hood', 'fictional'],
    ['n-', 'Nefertiti', 'female'], ['z-', 'Zorro', 'fictional'], ['s-', 'Sherlock', 'fictional'], ['d-', 'Dracula', 'fictional'],
  ].map(([initial, name, category]) => ({ initial, name, category, level: null, notes: null }))
  const spotNames = ['Front door', 'Kitchen', 'Bedroom', 'Garden', 'Cellar']
  const places = [
    ['-ao', 'Grandma’s flat'], ['-in', 'School gym'], ['-ing', 'Train station'], ['-iu', 'Old library'], ['-e', 'Beach hut'],
    ['-u', 'Village church'], ['-ou', 'Harbour'], ['-i', 'Museum'], ['-ü', 'Greenhouse'], ['-en', 'Castle'], ['-a', 'Market'],
  ].map(([final, name], p) => ({
    final, name, level: null, notes: null,
    // some spots no character uses are left unnamed; names are long: the columns must still line up
    spots: spotNames.map((n, i) => ({ tone: i + 1, name: (p + i) % 4 === 3 && !USED.has(`${final}${i + 1}`) ? null : `${n} of the ${name.toLowerCase()}`, notes: null })),
  }))
  const objects = [
    ['口', 'Mouth'], ['木', 'Tree'], ['日', 'Sun'], ['月', 'Moon'], ['女', 'Woman'], ['子', 'Child'], ['亻', 'Person'],
    ['氵', 'Water'], ['水', 'Water (full)'], ['土', 'Earth'], ['冫', 'Ice'], ['宀', 'Roof'], ['大', 'Big'], ['马', 'Horse'],
  ].map(([glyph, meaning]) => ({ glyph, meaning, level: null, notes: null }))
  const characters = CHARS.map(([hanzi, keyword, pinyin, tone, level, guest, place, objs], i) => ({
    hanzi, keyword, pinyin, tone, level, order: i + 1, guest, place, objects: objs,
    scene: `${guests.find((g) => g.initial === guest).name} meets the ${objs.map((o) => objects.find((x) => x.glyph === o).meaning.toLowerCase()).join(' and the ')} here.`,
    notes: null, audio: [], sketch_path: null, stroke_gif_path: null, source_url: null,
  }))
  return { format: 'ziying-content/1', levels: [1, 2, 3, 4].map((number) => ({ number, title: null, notes: null })), guests, places, objects, characters }
}

async function rateCards(sid, n, rating) {
  for (let i = 0; i < n; i++) {
    const next = await get(`/api/sessions/${sid}/next`)
    if (!next.card) return
    // an answer time, so the dashboard can estimate the minutes left (it needs 20 timed answers)
    await post(`/api/sessions/${sid}/answer`, { card_id: next.card.card_id, rating, think_ms: 2500 + 400 * (i % 7) })
  }
}

/** The titles of the Dashboard's tiles, in order. */
const tileTitles = (page) => page.evaluate(() => [...document.querySelectorAll('.page.dash .tile-title')].map((t) => t.textContent))

async function setup(browser) {
  const first = await newPage(browser, { width: 1440, height: 900 })
  await go(first.page, '#/')
  step('first run: the Dashboard has only the Get started tile', (await tileTitles(first.page)).join() === 'Get started' && await first.page.locator('.t-start a').count() === 2, (await tileTitles(first.page)).join())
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
  step('characters, no reviews: Today, Progress, Characters and Words', (await tileTitles(first.page)).join() === 'Today,Progress,Characters,Words', (await tileTitles(first.page)).join())
  await first.context.close()
  // first, nothing to review: one new card a day, already used by a card answered Too easy (due days ahead)
  await put('/api/settings', { new_per_day: 1, new_words_per_day: 0, rating_sounds: false })
  const s0 = (await post('/api/sessions', { mode: 'due' })).session_id
  const n0 = await get(`/api/sessions/${s0}/next`)
  await post(`/api/sessions/${s0}/answer`, { card_id: n0.card.card_id, rating: 4, think_ms: 2000 })
  await post(`/api/sessions/${s0}/end`)
  await emptyReview(browser)
  await put('/api/settings', { new_per_day: 100, new_words_per_day: 5, rating_sounds: false })
  for (const w of [['好人', 'hǎorén', 'Good person', 3], ['明日', 'míngrì', 'Tomorrow', 3], ['大马', 'dàmǎ', 'Big horse', 4]]) {
    await post('/api/content/words', { text: w[0], pinyin: w[1], meaning: w[2], level: w[3] })
  }
  // recordings (and GIFs) from the installed resources, so rows have something to play
  const media = await post('/api/bulk/missing-media', { apply: true })
  if (!media.audio?.length) throw new Error('no recordings were added: does the data folder have resources/audio?')
  const sid = (await post('/api/sessions', { mode: 'new', level: 1 })).session_id
  await rateCards(sid, 10, 1)
  await rateCards(sid, 12, 3)
  await post(`/api/sessions/${sid}/end`)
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

async function newPage(browser, viewport, extra = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...extra })
  // where the page scrolls: <main> from 760 px up (the window stays still), the window on a phone (src/scroll.ts)
  await context.addInitScript(() => {
    const main = () => { const m = document.querySelector('.app > main'); return m && /auto|scroll/.test(getComputedStyle(m).overflowY) ? m : null }
    window.__pageY = () => main()?.scrollTop ?? window.scrollY
    window.__pageTo = (y) => { const m = main(); if (m) m.scrollTop = y; else window.scrollTo(0, y) }
  })
  const page = await context.newPage()
  // while pages change, the old one fades out under the new one (inert): a locator means the page shown
  const locate = page.locator.bind(page)
  page.locator = (sel, opts) => locate(sel, opts).and(locate(':not(.page-frame[inert] *)'))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${page.url()}: ${m.text()}`) })
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`))
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`) })
  return { context, page }
}
async function go(page, path) {
  await page.goto(`${base}/${path}`, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  await pause(250)
  // the page before fades out under the new one (after the new one's data, up to 300 ms): until then a query of the
  // document would find both
  await page.waitForFunction(() => document.querySelectorAll('main .page-frame').length <= 1, null, { timeout: 5000 }).catch(() => {})
}

/** Positions that must not move sideways while the sidebar folds: every row icon (and the mode icon, first in
 *  the footer row). The collapse button may move, but must stay inside the sidebar. */
const measureShell = () => {
  const r = (el) => el.getBoundingClientRect()
  const icons = [...document.querySelectorAll('.sidebar .nav-item > svg, .sidebar .side-search > svg, .sidebar .mode-toggle > svg')].map((e) => r(e).left)
  const tog = r(document.querySelector('.sidebar .collapse-toggle'))
  const pg = document.querySelector('main .page')
  const side = r(document.querySelector('.sidebar'))
  return { icons, togIn: tog.left >= side.left && tog.right <= side.right && tog.width > 0, pageW: pg ? r(pg).width : null, sideW: side.width }
}

// ------------------------------------------------------------------ 1. the sidebar folding, on video
async function sidebarFold(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'xuan', dark_theme: 'xuan' })
  const videoDir = join(out, 'video')
  mkdirSync(videoDir, { recursive: true })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 }, { recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } })
  await go(page, '#/library/characters')
  // at full speed for the video, with [ as well (frame by frame: motionRound)
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('[')
    await pause(600)
    await page.keyboard.press('[')
    await pause(600)
  }
  const expanded = await page.evaluate(measureShell)
  await page.keyboard.press('[')
  await pause(400)
  const collapsed = await page.evaluate(measureShell)
  await page.keyboard.press('[')
  await pause(400)
  const same = expanded.icons.length > 9 && expanded.icons.every((x, i) => Math.abs(x - collapsed.icons[i]) < 0.5)
  step('icon x positions are identical expanded and collapsed', same,
    `${expanded.icons.length} icons at x ${[...new Set(expanded.icons.map((x) => x.toFixed(1)))].join(', ')} / ${[...new Set(collapsed.icons.map((x) => x.toFixed(1)))].join(', ')}`)
  const video = page.video()
  await context.close()
  const target = join(out, 'sidebar-fold.webm')
  renameSync(await video.path(), target)
}

// ------------------------------------------------------------------ 2. navigation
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
    ['#/levels', 'Levels'], ['#/library/characters', 'Characters'], ['#/library/words', 'Words'], ['#/library/guests', 'Guests'],
    ['#/library/places', 'Places'], ['#/library/objects', 'Objects'], ['#/import', 'Import and backup'], ['#/settings', 'Settings'], ['#/', 'Dashboard'],
  ]
  for (const [href, label] of items) {
    await page.evaluate(() => window.__pageTo(1e9))
    const link = page.locator(`.sidebar a.nav-item[href="${href}"]`)
    await link.hover()
    await pause(150) // hovering loads the data ahead
    await link.click()
    await page.waitForFunction((h) => window.location.hash === h, href)
    await pause(450)
    const current = await page.locator('.sidebar a[aria-current="page"] .nav-text').textContent()
    const y = await page.evaluate(() => window.__pageY())
    step(`click ${label}: current item, starts at the top`, current === label && y === 0, `scrollY ${y}`)
  }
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
  const keys = [['c', '#/library/characters'], ['w', '#/library/words'], ['u', '#/library/guests'], ['p', '#/library/places'],
    ['o', '#/library/objects'], ['s', '#/settings'], ['l', '#/levels'], ['d', '#/']]
  const bad = []
  for (const [k, href] of keys) {
    await page.locator(H1).first().click().catch(() => {})
    await page.keyboard.press('g')
    await page.keyboard.press(k)
    await page.waitForFunction((h) => window.location.hash === h, href, { timeout: 2000 }).catch(() => bad.push(k))
  }
  step('G then a key goes to each page', bad.length === 0, bad.join(', '))
  await context.close()
}

// ------------------------------------------------------------------ 3. Levels
async function levels(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  await page.click('.sidebar a.nav-item[href="#/levels"]')
  await pause(600)
  const y = await page.evaluate(() => window.__pageY())
  const open = await page.evaluate(() => [...document.querySelectorAll('.glist-head')].map((h) => [h.querySelector('.glist-toggle').getAttribute('aria-expanded') === 'true', !h.querySelector('.up-to-date')]))
  step('Levels opens at the top (scrollY 0), open where something is due, folded elsewhere, no level marked as the current one',
    y === 0 && open.every(([o, due]) => o === due) && !(await page.locator('main').innerText()).includes('current'), `scrollY ${y}, ${JSON.stringify(open)}`)
  // open and close a folded level: nothing above it moves, in any frame
  const heads = page.locator('.glist-toggle')
  const n = await heads.count()
  let idx = -1
  for (let i = 0; i < n; i++) if ((await heads.nth(i).getAttribute('aria-expanded')) === 'false') { idx = i; break }
  if (idx < 0) idx = n - 1
  const probe = (i) => {
    const hs = [...document.querySelectorAll('.glist-head')]
    return { h1: document.querySelector('h1').getBoundingClientRect().top, own: hs[i].getBoundingClientRect().top, above: hs.slice(0, i).map((h) => h.getBoundingClientRect().top), y: window.__pageY(), h: document.querySelectorAll('.glist-group')[i].getBoundingClientRect().height }
  }
  const sample = async () => {
    const xs = []
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() })
    for (let t = 0; t <= 200; t += 20) {
      await page.evaluate((ms) => { for (const a of document.getAnimations()) a.currentTime = ms }, t)
      xs.push(await page.evaluate(probe, idx))
    }
    await page.evaluate(() => { for (const a of document.getAnimations()) a.finish() })
    await pause(250)
    xs.push(await page.evaluate(probe, idx))
    return xs
  }
  // levels now list guests, places and objects too, so the folded group may be below the fold: bring it into view
  // first, so the click itself does not scroll
  await heads.nth(idx).evaluate((h) => h.scrollIntoView({ block: 'center' }))
  await pause(100)
  const before = await page.evaluate(probe, idx)
  await heads.nth(idx).click()
  await pause(40) // the slide starts on the next frames
  const opening = await sample()
  await heads.nth(idx).click()
  const closing = await sample()
  const all = [before, ...opening, ...closing]
  const moved = Math.max(spread(all.map((s) => s.h1)), spread(all.map((s) => s.own)), ...before.above.map((_, j) => spread(all.map((s) => s.above[j]))), spread(all.map((s) => s.y)))
  const heights = [...new Set(opening.map((s) => Math.round(s.h)))]
  step('opening and closing a level group moves nothing above it (and it slides)', moved < 0.5 && heights.length > 2,
    `max shift ${moved.toFixed(2)} px; group height while opening ${heights.join('→')}`)
  await context.close()
}

// ------------------------------------------------------------------ 4. Characters: audio and the peek panel
async function characters(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/library/characters?group=none')
  await page.waitForSelector('.glist-row') // on a busy machine the previous page is still shown here
  await page.locator(H1).click()
  await page.keyboard.press('j')
  const first = await page.evaluate(() => document.activeElement?.dataset.key)
  await page.keyboard.press('p')
  await pause(200)
  const playing = await page.locator('.row-audio.playing').count()
  const withAudio = await page.locator('.row-audio:not(:disabled)').count()
  await page.keyboard.press('p')
  await pause(100)
  const stopped = await page.locator('.row-audio.playing').count()
  step('P plays the focused row’s audio, again stops it', playing === 1 && stopped === 0, `${withAudio} rows with audio; row ${first}`)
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
  step('Enter opens the peek panel and the list makes room for it (1440 px); J/K move the selection and the panel follows',
    width === 420 && listRight <= 1440 - 420 && listBefore > 1440 - 420 && t1 !== t2 && t3 === t1, `${t1} → ${t2} → ${t3}; list ends at ${Math.round(listRight)}, was ${Math.round(listBefore)}`)
  await page.keyboard.press('Escape')
  await pause(200)
  const gone = (await page.locator('aside.peek').count()) === 0
  const focusKey = await page.evaluate(() => document.activeElement?.dataset.key)
  step('Esc closes the panel and focus is back on the row', gone && focusKey === first, `focus ${focusKey}, was ${first} (J went to ${key2})`)
  await context.close()
}

// ------------------------------------------------------------------ 5. aligned columns
async function columns(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  for (const [path, name] of [['#/library/guests', 'Guests'], ['#/library/places', 'Places'], ['#/library/objects', 'Objects'], ['#/library/characters', 'Characters']]) {
    await go(page, path)
    const rowsAt = await page.evaluate(() => [...document.querySelectorAll('.glist-row .cell-status .st-chip')].map((e) => [e.getBoundingClientRect().left, e.closest('.glist-row').dataset.key, e.closest('.glist-row').className]))
    const xs = rowsAt.map((r) => r[0])
    const labels = await page.evaluate(() => [...new Set([...document.querySelectorAll('.glist-row .cell-status .st-chip')].map((e) => e.textContent))])
    let spots = 0
    if (name === 'Places') {
      spots = await page.evaluate(() => {
        const cols = [...document.querySelectorAll('.glist-row')].map((r) => [...r.querySelectorAll('.cell-spot')].map((c) => c.getBoundingClientRect().left))
        return Math.max(...cols[0].map((_, i) => { const v = cols.map((c) => c[i]); return Math.max(...v) - Math.min(...v) }))
      })
    }
    step(`${name}: status chips start at the same x in every row`, xs.length > 2 && spread(xs) < 0.5 && spots < 0.5,
      `${xs.length} rows, x spread ${spread(xs).toFixed(2)} px, statuses ${labels.join('/')}${name === 'Places' ? `; spot columns spread ${spots.toFixed(2)} px` : ''}${spread(xs) > 0.5 ? `; ${JSON.stringify(rowsAt.filter((r) => Math.abs(r[0] - xs[0]) > 0.5).slice(0, 3))} vs ${JSON.stringify(rowsAt[0])}` : ''}`)
  }
  await context.close()
}

// ------------------------------------------------------------------ 6. Review: the Tab hint
async function review(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/review?kinds=scene_read&mode=new')
  await page.waitForSelector('input[aria-label="Keyword"]')
  await pause(300)
  const hint = await page.evaluate(() => {
    const k = document.activeElement
    const h = k.parentElement.querySelector('.key-hint')
    const kr = k.getBoundingClientRect()
    const hr = h?.getBoundingClientRect()
    const pin = document.querySelector('input[aria-label="Pinyin"]')
    return { field: k.getAttribute('aria-label'), tag: h?.tagName, text: h?.textContent, opacity: h ? getComputedStyle(h).opacity : null,
      top: hr ? Math.round(hr.top - kr.top) : null, right: hr ? Math.round(kr.right - hr.right) : null,
      pinyinHint: !!pin.parentElement.querySelector('.key-hint'), desc: document.getElementById(k.getAttribute('aria-describedby'))?.textContent }
  })
  await page.keyboard.press('Tab')
  const now = await page.evaluate(() => document.activeElement.getAttribute('aria-label'))
  await pause(300) // the cap fades out over 120 ms
  const hidden = await page.evaluate(() => getComputedStyle(document.querySelector('.key-hint')).opacity)
  step('Review: a Tab key cap at the top right inside the focused Keyword field; nothing in Pinyin; Tab moves to Pinyin',
    hint.field === 'Keyword' && hint.tag === 'KBD' && hint.text === 'Tab' && hint.opacity === '1' && hint.top === 7 && hint.right === 7 &&
    !hint.pinyinHint && now === 'Pinyin' && hidden === '0', `${JSON.stringify(hint)} → ${now}, cap opacity then ${hidden}`)
  await context.close()
}

// ------------------------------------------------------------------ 7. the sidebar header and footer
/** Every visible control of the sidebar (hidden or fully faded ones left out) and the pairs that overlap. */
const overlaps = () => {
  const els = [...document.querySelectorAll('.sidebar .brand, .sidebar .collapse-toggle, .sidebar .side-search, .sidebar .nav-item, .sidebar .side-section-head, .sidebar .side-icon-btn')]
  const seen = [...new Set(els)].filter((e) => {
    const cs = getComputedStyle(e)
    const r = e.getBoundingClientRect()
    return cs.visibility !== 'hidden' && Number(cs.opacity) > 0.01 && r.width > 0 && r.height > 0
  }).map((e) => ({ name: e.getAttribute('aria-label') || e.textContent.trim().slice(0, 16) || e.className, r: e.getBoundingClientRect() }))
  const bad = []
  for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) {
    const a = seen[i].r, b = seen[j].r
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    if (w > 0.5 && h > 0.5) bad.push(`${seen[i].name} × ${seen[j].name}`)
  }
  return { count: seen.length, bad }
}
const box = (sel) => (page) => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } })
const opacityOf = (page, sel) => page.locator(sel).evaluate((e) => Number(getComputedStyle(e).opacity))

async function sidebarChrome(browser) {
  await put('/api/settings', { appearance_mode: 'light' })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  // expanded: logo link and « apart; the footer: Import, Settings, the mode and Source code, rows of one size
  let o = await page.evaluate(overlaps)
  const foot = await page.evaluate(() => [...document.querySelectorAll('.sidebar-foot > *')].map((e) => {
    const r = e.getBoundingClientRect()
    const i = e.querySelector('svg').getBoundingClientRect()
    return { cls: e.className, text: e.textContent, w: r.width, h: r.height, x: r.left, icon: i.left }
  }))
  step('expanded: no two sidebar controls overlap', o.bad.length === 0 && o.count > 12, `${o.count} controls; ${o.bad.join(', ')}`)
  step('the footer: Import and backup, Settings, the mode and Source code, rows of one size with the icons on one line',
    foot.map((f) => f.text).join('|') === 'Import and backup|Settings|Light|Source code' && foot.every((f) => f.cls.startsWith('nav-item') && f.w === foot[0].w && f.h === foot[0].h && f.icon === foot[0].icon),
    JSON.stringify(foot))
  const brandTag = await page.locator('.sidebar-head .brand').evaluate((e) => e.tagName)
  step('expanded: the logo is a link (字影 Zìyǐng), « is the button', brandTag === 'A' && (await page.locator('.sidebar-head .brand').textContent()) === '字影Zìyǐng'
    && (await page.locator('.collapse-toggle').getAttribute('aria-label')) === 'Collapse sidebar')
  // collapsed: only 字 in the header, a 32 × 32 button in the centre of the bar
  await page.keyboard.press('[')
  await pause(400)
  await page.mouse.move(900, 400)
  await pause(200)
  o = await page.evaluate(overlaps)
  const tog = await box('.collapse-toggle')(page)
  step('collapsed: no two sidebar controls overlap', o.bad.length === 0 && o.count > 12, `${o.count} controls; ${o.bad.join(', ')}`)
  step('collapsed: the header shows 字 alone, centred',
    tog.w === 32 && tog.x === 12 && (await opacityOf(page, '.tog-mark')) === 1 && (await opacityOf(page, '.tog-chev')) === 0
      && (await opacityOf(page, '.sidebar-head .brand')) === 0, `button ${JSON.stringify(tog)}`)
  const head = { clip: { x: 0, y: 0, width: 200, height: 96 } }
  await page.screenshot({ path: join(out, 'header-collapsed.png'), ...head })
  // hover: 字 crossfades into » over the hover tint
  await page.hover('.collapse-toggle')
  await pause(200)
  const hov = [await opacityOf(page, '.tog-mark'), await opacityOf(page, '.tog-chev'), await page.locator('.collapse-toggle').evaluate((e) => getComputedStyle(e).backgroundColor)]
  await page.screenshot({ path: join(out, 'header-collapsed-hover.png'), ...head })
  step('collapsed, hover: » replaces 字 over the hover tint; the tooltip names the key', hov[0] === 0 && hov[1] === 1 && hov[2] !== 'rgba(0, 0, 0, 0)'
    && (await page.locator('.collapse-toggle').getAttribute('title')) === 'Expand sidebar  [', `${hov.join(', ')}`)
  // keyboard focus: the same crossfade; Enter expands and the focus stays on the same control. Reached by
  // Shift+Tab from the search field, the next control down (the hidden logo link is out of the tab order).
  await page.mouse.move(900, 400)
  await page.focus('.side-search')
  await page.keyboard.press('Shift+Tab')
  const found = await page.evaluate(() => document.activeElement?.classList.contains('collapse-toggle'))
  await page.evaluate(() => window.__pageTo(0))
  await pause(200)
  const foc = [await opacityOf(page, '.tog-mark'), await opacityOf(page, '.tog-chev')]
  await page.screenshot({ path: join(out, 'header-collapsed-focus.png'), ...head })
  await page.evaluate(() => { window.__tog = document.activeElement })
  await page.keyboard.press('Enter')
  await pause(350)
  const after = await page.evaluate(() => ({ same: document.activeElement === window.__tog, label: document.activeElement?.getAttribute('aria-label'), open: !document.querySelector('.sidebar').classList.contains('collapsed') }))
  await page.keyboard.press('Enter')
  await pause(350)
  const back = await page.evaluate(() => ({ same: document.activeElement === window.__tog, label: document.activeElement?.getAttribute('aria-label') }))
  step('collapsed, keyboard focus: » shows; Enter expands and collapses, the focus stays on the same control',
    found && foc[0] === 0 && foc[1] === 1 && after.same && after.open && after.label === 'Collapse sidebar' && back.same && back.label === 'Expand sidebar',
    `tabbed to it ${found}, opacities ${foc.join('/')}; after Enter ${JSON.stringify(after)}, again ${JSON.stringify(back)}`)
  await page.locator(H1).click()
  await page.keyboard.press('[')
  await pause(400)
  step('[ still folds and unfolds', !(await page.locator('.sidebar').evaluate((e) => e.classList.contains('collapsed'))))
  await context.close()
}

// ------------------------------------------------------------------ 8. popovers, menus and dialogs
/** After `close`, the box is still there, leaving, for the close animation, and gone once it has run. */
async function closesSmoothly(page, sel, close) {
  await close()
  await pause(20)
  const during = await page.evaluate((s) => { const e = document.querySelector(s); return e ? { leaving: e.classList.contains('is-leaving') || !!e.closest('.is-leaving'), op: Number(getComputedStyle(e).opacity) } : null }, sel)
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
  const widths = []
  for (const [name, sel] of [['Display', '.display-pop'], ['Filter', '.filter-pop']]) {
    const trigger = page.getByRole('button', { name, exact: true })
    // the timings frame by frame: motionRound
    await trigger.click()
    await pause(300)
    widths.push(await page.locator(sel).evaluate((e) => e.getBoundingClientRect().width))
    if (name === 'Display') {
      const rows = await page.evaluate(() => {
        const p = document.querySelector('.display-pop')
        const sort = p.querySelector('.pop-sort')
        const [sel, dir] = [sort.querySelector('.select-btn'), sort.querySelector('.pop-dir')].map((e) => e.getBoundingClientRect())
        return { labels: [...p.querySelectorAll('.pop-label')].map((l) => Math.round(l.getBoundingClientRect().height)), sortLine: Math.abs(sel.top + sel.height / 2 - (dir.top + dir.height / 2)) < 0.5, dir: [dir.width, dir.height], pad: getComputedStyle(p).padding }
      })
      step('Display: 32 px rows, the sort select and its 32 × 32 direction button on one line, 12 px padding',
        rows.labels.every((h) => h === 32) && rows.sortLine && rows.dir.join() === '32,32' && rows.pad === '12px', JSON.stringify(rows))
      await page.screenshot({ path: join(out, 'display-popover.png'), ...clip })
    }
    const closing = await closesSmoothly(page, sel, () => page.keyboard.press('Escape'))
    step(`${name}: stays, marked as leaving, until its close has run, then goes`, closing.during?.leaving && closing.gone, JSON.stringify(closing))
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
  widths.push(await page.locator('.display-pop').evaluate((e) => e.getBoundingClientRect().width))
  await page.keyboard.press('Escape')
  step('Display and Filter have the same width every time they open', new Set(widths).size === 1, widths.join(', '))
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
  step('⋯ menu, search and a guest dialog: close with their own motion before they go',
    [menu, search, dialog].every(ok), `menu ${JSON.stringify(menu)}; search ${JSON.stringify(search)}; dialog ${JSON.stringify(dialog)}`)
  const video = page.video()
  await context.close()
  renameSync(await video.path(), join(out, 'popovers.webm'))
}

// ------------------------------------------------------------------ 9. round 3: favicon, dashboard
/** The icon link of an index.html, as written in the file. */
const iconLink = (html) => html.match(/<link rel="icon"[^>]*>/)?.[0]

async function round3(browser) {
  const served = await (await fetch(`${base}/`)).text()
  let old = null
  try { old = execFileSync('git', ['show', 'e00c771:src/ziying/static/index.html'], { encoding: 'utf8' }) } catch { /* no history */ }
  step('index.html: the tab icon is the v0.5.0 favicon byte for byte', !!old && iconLink(served) === iconLink(old),
    old ? `${(iconLink(served) ?? '').length} and ${(iconLink(old) ?? '').length} characters` : 'no v0.5.0 to compare with')

  await put('/api/settings', { appearance_mode: 'light', light_theme: 'xuan', dark_theme: 'xuan' })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  const width = () => page.evaluate(() => document.querySelector('main .page').getBoundingClientRect().width)
  const before = await width()
  await page.keyboard.press('[')
  await pause(500)
  const after = await width()
  await page.keyboard.press('[')
  await pause(500)
  step('the content grows when the sidebar is collapsed', after > before + 150, `${Math.round(before)} → ${Math.round(after)} px`)

  for (const fold of [false, true]) {
    if (fold) { await page.keyboard.press('['); await pause(500) }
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
      return { inside: t.left >= tile.left && t.right <= tile.right && t.top >= 0, above: t.bottom <= bar.top, clearOfSidebar: t.left >= side.right, tip: [Math.round(t.left), Math.round(t.right)], tile: [Math.round(tile.left), Math.round(tile.right)] }
    })
    step(`forecast: the first bar's tooltip stays inside its tile, above the bar (sidebar ${fold ? 'collapsed' : 'expanded'})`,
      r.inside && r.above && r.clearOfSidebar, JSON.stringify(r))
    await page.mouse.move(1300, 20)
    if (fold) { await page.keyboard.press('['); await pause(500) }
  }

  // Next N days by keyboard: one tab stop, the arrows move between the days, Enter opens a day's cards; the panel's
  // Esc cap; J moves through its rows; Esc closes it and the focus goes back to the day's bar
  await page.locator('.t-forecast .fc-hit[data-fc="1"]').focus().catch(() => {})
  const stops = await page.evaluate(() => [...document.querySelectorAll('.t-forecast .fc-hit')].filter((b) => b.tabIndex === 0).length)
  await page.keyboard.press('ArrowLeft')
  const onFirst = await page.evaluate(() => document.activeElement?.dataset.fc)
  await page.keyboard.press('Enter')
  await page.waitForSelector('aside.peek .peek-section', { timeout: 5000 }).catch(() => {})
  await pause(300)
  const dayPanel = await page.evaluate(() => ({ title: document.querySelector('aside.peek')?.getAttribute('aria-label'), caps: [...document.querySelectorAll('aside.peek .peek-bar kbd')].map((k) => k.textContent), closeTitle: document.querySelector('aside.peek .peek-close')?.title,
    rows: document.querySelectorAll('aside.peek button.peek-row').length }))
  await page.keyboard.press('j')
  const jRow = await page.evaluate(() => document.activeElement?.classList.contains('peek-row') ?? false)
  await page.keyboard.press('Escape')
  await pause(400)
  const backTo = await page.evaluate(() => ({ panel: !!document.querySelector('aside.peek'), fc: document.activeElement?.dataset.fc }))
  step('Next N days by keyboard: one tab stop, ← moves to today, Enter opens its cards in the side panel (Close names Esc in its tooltip, no cap); J moves into the rows; Esc closes and gives the focus back to the bar',
    stops === 1 && onFirst === '0' && /^Due today/.test(dayPanel.title ?? '') && !dayPanel.caps.includes('Esc') && dayPanel.closeTitle === 'Close\u2002Esc' && (dayPanel.rows === 0 || jRow) && !backTo.panel && backTo.fc === '0',
    JSON.stringify({ stops, onFirst, dayPanel, jRow, backTo }))

  await mosaicCheck(page, 'the mosaic')
  await context.close()
}

/** The mosaic: hovering a square shows its character; a click and Enter open the peek panel, Esc gives the focus
 *  back to the square, the arrows move it. */
async function mosaicCheck(page, name) {
  const sq = page.locator('.mosaic .mq').nth(1)
  await sq.scrollIntoViewIfNeeded()
  await sq.hover()
  await pause(150)
  const label = await sq.getAttribute('aria-label')
  // round 9: the magnified tile (the hanzi) and its label (keyword, pinyin) replace the tooltip
  const tip = await page.evaluate(() => (document.querySelector('.mq-mag-tile')?.textContent ?? '') + (document.querySelector('.mq-mag-label')?.textContent ?? ''))
  await sq.click()
  await page.waitForSelector('aside.peek .peek-card')
  const byClick = await page.locator('aside.peek').getAttribute('aria-label')
  await page.keyboard.press('Escape')
  await pause(250)
  const back = await page.evaluate(() => document.activeElement?.classList.contains('mq'))
  await page.keyboard.press('ArrowRight')
  const next = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  await page.keyboard.press('Enter')
  await page.waitForSelector('aside.peek .peek-card')
  const byEnter = await page.locator('aside.peek').getAttribute('aria-label')
  await page.keyboard.press('Escape')
  await pause(250)
  const hanzi = (x) => (x ?? '').split(' ')[0]
  step(`${name}: hover magnifies the character; a click and Enter open the peek panel; Esc gives the focus back; arrows move`,
    tip.startsWith(hanzi(label)) && hanzi(byClick) === hanzi(label) && back && hanzi(byEnter) === hanzi(next) && hanzi(next) !== hanzi(label),
    `hover ${label} → "${tip}"; click → ${byClick}; focus back ${back}; → ${next}, Enter → ${byEnter}`)
}

// ------------------------------------------------------------------ round 4: the dashboard
async function round4(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'xuan', dark_theme: 'xuan' })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  const d = await page.evaluate(() => ({
    summary: !!document.querySelector('.fc-summary'),
    months: [...document.querySelectorAll('.t-forecast .fc-month')].map((m) => m.textContent.trim()).filter(Boolean),
    week: [...document.querySelectorAll('.tile-title')].map((t) => t.textContent).find((t) => t.startsWith('This week')),
    deltas: document.querySelectorAll('.delta').length,
    recall: [...document.querySelectorAll('.tile-title')].some((t) => t.textContent.startsWith('Recall')),
  }))
  step('dashboard: no forecast summary, the month under its first tick; This week names its days; no change chips, no Recall tile',
    !d.summary && d.months.length >= 1 && /^This week, \d+( \w+)?(–| – )\d+ \w+$/.test(d.week ?? '') && d.deltas === 0 && !d.recall, JSON.stringify(d))
  const all = page.locator('.t-hardest .tile-head a')
  const allText = (await all.count()) ? await all.textContent() : null
  if (allText) {
    await all.click()
    await page.waitForSelector('.glist-row')
    await pause(300)
  }
  const list = await page.evaluate(() => ({
    hash: location.hash, chip: document.querySelector('.filter-chip')?.textContent ?? null,
    rows: document.querySelectorAll('.glist-row').length,
  }))
  const n = Number((allText ?? '').replace(/\D/g, ''))
  step('Hardest: "All n" opens Characters with the "2+ misses, 30 days" chip and n rows, most misses first',
    !!allText && list.hash.startsWith('#/library/characters?misses=2') && (list.chip ?? '').includes('2+ misses, 30 days') && list.rows === n,
    `${allText} → ${JSON.stringify(list)}`)
  await context.close()
}

/** 100 levels of 40 characters (made up, all with the same guest, place and object), so the Characters tile is at
 *  its largest. */
async function bigSeed() {
  const characters = []
  let cp = 0x4e00
  const used = new Set(CHARS.map((c) => c[0]))
  for (let level = 1; level <= 100; level++) {
    const have = CHARS.filter((c) => c[4] === level).length
    for (let i = have; i < 40; i++) {
      while (used.has(String.fromCodePoint(cp))) cp++
      const hanzi = String.fromCodePoint(cp++)
      characters.push({ hanzi, keyword: `Seed ${level}.${i}`, pinyin: 'bīng', tone: 1, level, order: 1000 + characters.length, guest: 'b-', place: '-ing',
        objects: ['冫'], scene: null, notes: null, audio: [], sketch_path: null, stroke_gif_path: null, source_url: null })
    }
  }
  const form = new FormData()
  form.append('file', new Blob([JSON.stringify({ format: 'ziying-content/1', levels: Array.from({ length: 100 }, (_, i) => ({ number: i + 1, title: null, notes: null })), guests: [], places: [], objects: [], characters })], { type: 'application/json' }), 'seed.json')
  form.append('dry_run', 'false')
  const rep = await call('POST', '/api/import', form)
  if (!rep.applied) throw new Error(`seed import failed: ${JSON.stringify(rep.errors).slice(0, 600)}`)
}

/** The pager of the Characters tile on pages of very different heights: levels of 1 to 40 characters, words on two
 *  levels only (the seed has 40 characters in every level, so the page's own data is thinned out on the way). */
async function pagerStandsStill(browser) {
  for (const width of [1440, 1920, 1000, 390]) {
    const { context, page } = await newPage(browser, { width, height: 900 })
    await page.route((u) => u.pathname === '/api/dashboard', async (route) => {
      const res = await route.fetch()
      const d = await res.json()
      const seen = {}
      d.wall.characters = d.wall.characters.filter((c) => {
        seen[c.level] = (seen[c.level] ?? 0) + 1
        return c.level <= 28 && seen[c.level] <= [40, 3, 12, 1, 25, 2, 1, 1, 4, 1, 40, 40, 38, 40, 40][c.level % 15]
      })
      d.wall.learning_now = 1
      const word = (id, level) => ({ id, text: '你好', meaning: 'hello', pinyin: 'nǐ hǎo', level, status: 'new' })
      d.words = { ...d.words, total: 41, words: [...Array.from({ length: 40 }, (_, i) => word(9000 + i, 7)), word(9100, 23)] }
      await route.fulfill({ response: res, json: d })
    })
    await go(page, '#/')
    await page.waitForSelector('.mosaic-pager')
    await pause(300)
    const look = () => page.evaluate(() => {
      const top = document.querySelector('.t-wall').getBoundingClientRect()
      const own = (s) => Math.round([...document.querySelectorAll(s)].reduce((h, e) => h + e.getBoundingClientRect().height, 0))
      const box = (s) => Math.round(document.querySelector(s).getBoundingClientRect().height)
      return { buttons: [...document.querySelectorAll('.mosaic-pager button')].map((b) => { const r = b.getBoundingClientRect(); return [r.x - top.x, r.y - top.y, r.width, r.height].map((v) => Math.round(v * 100) / 100).join() }).join(' | '),
        range: document.querySelector('.mosaic-range').textContent, rows: [own('.mosaic-level'), own('.word-level')], boxes: [box('.mosaic-scroll'), box('.word-rows')] }
    })
    const seen = [await look()]
    const next = page.locator('.mosaic-pager button[aria-label="Next levels"]')
    while (await next.isEnabled()) { await next.click(); await pause(80); seen.push(await look()) }
    const tallest = [0, 1].map((i) => Math.max(...seen.map((s) => s.rows[i])))
    step(`${width} px: the pager's buttons have the same box on every page of levels; each column is as tall as its tallest page, no taller`,
      seen.length === 6 && new Set(seen.map((s) => s.buttons)).size === 1 && new Set(seen.map((s) => s.rows[0])).size > 2 &&
      seen.every((s) => s.boxes[0] === tallest[0] && s.boxes[1] === tallest[1]), JSON.stringify({ tallest, seen }))
    // narrower: measured again, still the same on every page
    if (width === 1440) {
      await page.setViewportSize({ width: 1240, height: 900 })
      await pause(300)
      const after = [await look()]
      const prev = page.locator('.mosaic-pager button[aria-label="Previous levels"]')
      while (await prev.isEnabled()) { await prev.click(); await pause(80); after.push(await look()) }
      const most = Math.max(...after.map((s) => s.rows[0]))
      step('…and after a resize to 1240 px the height is reserved anew', new Set(after.map((s) => s.buttons)).size === 1 && after.every((s) => s.boxes[0] === most), JSON.stringify({ was: tallest, after }))
    }
    await context.close()
  }
}

async function bigDashboard(browser) {
  await bigSeed()
  await pagerStandsStill(browser)
  const files = []
  for (const [name, mode, theme] of [['xuan-paper', 'light', 'xuan'], ['focus-dark', 'dark', 'focus']]) {
    await put('/api/settings', { appearance_mode: mode, light_theme: mode === 'light' ? theme : 'xuan', dark_theme: mode === 'dark' ? theme : 'xuan' })
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, '#/')
    const measure = () => page.evaluate(() => {
      const tile = document.querySelector('.t-wall')
      const sc = document.querySelector('.mosaic-scroll')
      const now = document.querySelector('.mosaic-level.is-now')
      const sr = sc.getBoundingClientRect(), nr = now?.getBoundingClientRect()
      const words = document.querySelector('.wall-words').getBoundingClientRect(), chars = document.querySelector('.wall-chars').getBoundingClientRect()
      return { tile: Math.round(tile.getBoundingClientRect().height), words: [Math.round(words.height), Math.round(chars.height), document.querySelectorAll('.next-words li').length], squares: document.querySelectorAll('.mosaic .mq').length,
        levels: document.querySelectorAll('.mosaic-level').length, scroll: [sc.clientHeight, sc.scrollHeight, Math.round(sc.scrollTop)],
        scrolls: sc.classList.contains('scrolls'), now: now?.dataset.level, nowInView: !!nr && nr.top >= sr.top - 1 && nr.bottom <= sr.bottom + 1,
        range: document.querySelector('.t-wall .mosaic-range')?.textContent ?? null,
        pager: [...document.querySelectorAll('.t-wall .mosaic-pager button')].map((b) => [b.getAttribute('aria-label'), b.disabled]) }
    })
    if (name === 'xuan-paper') {
      const five = await measure()
      step('100 levels × 40 characters: a page of 5 levels with the level in progress, every cell drawn, no inner scroll, "Levels 1–5 of 100" with ‹ › in the footer, the tile at most 760 px high (the 5 | 7 split: 40 characters take 4 lines of 24 px cells at 1440 px)',
        five.levels === 5 && five.squares === 200 && !five.scrolls && five.nowInView && five.range === `Levels ${Math.floor((five.now - 1) / 5) * 5 + 1}–${Math.floor((five.now - 1) / 5) * 5 + 5} of 100` &&
        JSON.stringify(five.pager) === JSON.stringify([['Previous levels', true], ['Next levels', false]]) && five.tile <= 760 && five.words[0] === five.words[1], JSON.stringify(five))
      await page.click('.t-wall button[aria-label="Next levels"]')
      await pause(200)
      const next = await measure()
      // the last page, by the arrow keys from the page before it (91–95): past its last cell
      for (let i = 0; i < 17; i++) await page.click('.t-wall button[aria-label="Next levels"]')
      await pause(200)
      await page.locator('.mosaic .mq').last().focus()
      await page.keyboard.press('ArrowRight')
      await pause(200)
      const last = await measure()
      const focused = await page.evaluate(() => document.activeElement?.closest('.mosaic-level')?.dataset.level)
      step('…‹ › turn the pages (the same tile height); past the last cell the arrow keys turn to the next page and focus its first cell; the last page has no ›',
        next.range === 'Levels 6–10 of 100' && next.squares === 200 && next.tile === five.tile && last.range === 'Levels 96–100 of 100' && focused === '96' &&
        JSON.stringify(last.pager) === JSON.stringify([['Previous levels', false], ['Next levels', true]]), JSON.stringify({ next, last, focused }))
      for (let i = 0; i < 19; i++) await page.click('.t-wall button[aria-label="Previous levels"]')
      await pause(200)
      await mosaicCheck(page, 'the mosaic with 100 levels')
    }
    const f = join(out, `${name}-dashboard-100-levels.png`)
    await page.locator('.t-wall').screenshot({ path: f })
    files.push(f)
    const sq = page.locator('.mosaic .mq').nth(5)
    await sq.scrollIntoViewIfNeeded()
    await sq.hover()
    await pause(250)
    const fm = join(out, `${name}-dashboard-100-levels-hover.png`)
    await page.locator('.t-wall').screenshot({ path: fm })
    files.push(fm)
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
      const m = document.querySelector('.app > main'), cs = getComputedStyle(m)
      const rows = [...document.querySelectorAll('.glist.virtual .glist-row')].map((r) => r.getBoundingClientRect()).filter((r) => r.bottom > 0 && r.top < innerHeight)
      return { mainScrolls: /auto|scroll/.test(cs.overflowY), main: Math.round(m.scrollTop), win: Math.round(scrollY), thin: cs.scrollbarWidth, rowsInView: rows.length,
        sticky: !!document.querySelector('.glist-sticky .glist-head'), side: Math.round(document.querySelector('.sidebar, .bottom-bar')?.getBoundingClientRect().top ?? -1) }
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
  step('from 760 px up <main> scrolls and the window never does (a thin scrollbar, the sidebar still); 4,000 rows follow it, drawn in view under their group\'s header; Page Up scrolls with the focus on nothing; a phone scrolls the window',
    desk.mainScrolls && desk.main > 10000 && desk.win === 0 && desk.thin === 'thin' && desk.rowsInView >= 10 && desk.sticky && desk.side === 0 && desk.pageUp > 500 &&
    !phone.mainScrolls && phone.win > 10000 && phone.main === 0 && phone.rowsInView >= 10 && phone.pageUp > 300,
    JSON.stringify({ desk, phone }))
  return files
}

// ------------------------------------------------------------------ round 5: the answer side and the quiz
const KEYWORD = Object.fromEntries(CHARS.map((c) => [c[0], c]))

async function round5(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'xuan', dark_theme: 'xuan' })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const answers = []
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/answer')) answers.push(JSON.parse(r.postData() ?? '{}').rating) })
  // level 4 has one character: its read card comes back after Incorrect (nothing else is left in the session)
  await go(page, '#/review?kinds=scene_read&mode=new&level=4')
  await page.waitForSelector('input[aria-label="Keyword"]')
  const hanzi = await page.evaluate(() => document.querySelector('.card-header [lang="zh-CN"], .glyph-slot')?.textContent?.trim())
  const [, keyword, pinyin] = KEYWORD['他']
  await page.fill('input[aria-label="Keyword"]', keyword.slice(0, -1)) // "H": a letter left out
  await page.fill('input[aria-label="Pinyin"]', 'ta3') // tǎ: a wrong tone
  await page.keyboard.press('Enter')
  await page.waitForSelector('.typed-compare')
  // v0.6.2: never judged: the correct answer, then what was typed, plain; nothing in the Incorrect colour
  const incorrectFree = () => page.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--rate-1)'
    document.body.append(probe)
    const red = getComputedStyle(probe).color
    probe.remove()
    const els = [...document.querySelectorAll('.typed-compare, .typed-compare *')]
    return els.filter((e) => { const cs = getComputedStyle(e); return cs.color === red || cs.textDecorationColor === red || cs.backgroundColor === red }).length
  })
  const wrong = await page.evaluate(() => ({
    head: document.querySelector('.typed-compare .tc-head')?.textContent,
    rows: [...document.querySelectorAll('.tc-row:not(.tc-head)')].map((r) => r.textContent),
    marks: document.querySelectorAll('.typed-compare [class^="d-"], .typed-compare svg').length,
  }))
  // 9. the spacing: three equal blocks over the divider's width with shared baselines; "You typed" 48 px after the
  // column of the correct answers, which fits the longest (120 px at least)
  const answer = await page.evaluate(() => {
    const r1 = (n) => Math.round(n * 10) / 10
    const text = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect() }
    const baseline = (el) => {
      const p = document.createElement('span'); p.style.cssText = 'display:inline-block;width:0;height:0'
      el.append(p); const y = p.getBoundingClientRect().bottom; p.remove(); return r1(y)
    }
    const cols = [...document.querySelectorAll('.answer-col')], boxes = cols.map((c) => c.getBoundingClientRect())
    const divider = document.querySelector('.card-answer').getBoundingClientRect()
    const typedGap = () => {
      const typed = text(document.querySelector('.tc-row:not(.tc-head) .tc-typed')).left
      const widest = Math.max(...[...document.querySelectorAll('.tc-correct')].map((e) => text(e).right))
      const column = document.querySelector('.tc-correct').getBoundingClientRect()
      return { column: r1(typed - column.right), text: r1(typed - widest), width: r1(column.width) }
    }
    const rows = [...document.querySelectorAll('.tc-row:not(.tc-head)')].map((r) => r.querySelector('dt').getBoundingClientRect())
    const out = {
      widths: boxes.map((b) => r1(b.width)), gaps: [r1(boxes[1].left - boxes[0].right), r1(boxes[2].left - boxes[1].right)],
      ends: [r1(boxes[0].left - divider.left), r1(divider.right - boxes[2].right)],
      labels: cols.map((c) => baseline(c.querySelector('.answer-col-label'))),
      values: cols.map((c) => baseline(c.querySelector('.answer-col-main .glyph') ?? c.querySelector('.answer-col-main'))),
      objects: cols[2].querySelectorAll('.glyph').length,
      correctLeft: r1(document.querySelector('.tc-correct').getBoundingClientRect().left - document.querySelector('.typed-compare').getBoundingClientRect().left),
      headLeft: r1(text(document.querySelector('.tc-col')).left - text(document.querySelector('.tc-row:not(.tc-head) .tc-typed')).left), gap: typedGap(), rows: rows.length,
    }
    const c = document.querySelector('.tc-correct'), was = c.textContent
    c.textContent = 'A much longer keyword than most'
    out.longGap = typedGap(); c.textContent = was
    return out
  })
  const near = (xs, d = 1) => spread(xs) <= d
  step('Review answer (v0.6.2): guest, place and objects in three equal blocks, 32 px apart, over the divider\'s width; labels on one baseline, first values on one baseline; "You typed" 48 px after the correct answers (a column of 120 px at least, as wide as the longest), its heading on its left edge',
    answer.widths.length === 3 && near(answer.widths) && answer.gaps.every((g) => Math.abs(g - 32) <= 0.5) && answer.ends.every((e) => Math.abs(e) <= 0.5) && answer.objects > 0 &&
    near(answer.labels, 0.5) && near(answer.values, 0.5) && answer.correctLeft === 168 && Math.abs(answer.headLeft) <= 1 &&
    Math.abs(answer.gap.column - 48) <= 1 && answer.gap.width === 120 && Math.abs(answer.longGap.text - 48) <= 1, JSON.stringify(answer))
  const red1 = await incorrectFree()
  step('Review: a wrong answer shows the correct one, then what was typed, plain under one "You typed" heading; nothing in the Incorrect colour',
    wrong.head === 'You typed' && wrong.rows.length === 2 && wrong.rows[0].endsWith('You typed H') && wrong.rows[1].endsWith('You typed tǎ') &&
    wrong.marks === 0 && red1 === 0, `${hanzi}: ${JSON.stringify(wrong)}; Incorrect-coloured ${red1}`)
  await pause(350) // ratings wait 300 ms after the buttons appear
  await page.keyboard.press('1')
  await page.waitForSelector('input[aria-label="Keyword"]')
  await page.fill('input[aria-label="Keyword"]', ` ${keyword.toLowerCase()} `)
  await page.fill('input[aria-label="Pinyin"]', pinyin)
  await page.keyboard.press('Enter')
  await page.waitForSelector('.typed-compare')
  const right = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.tc-row:not(.tc-head) .tc-typed')].map((d) => d.textContent),
    marks: document.querySelectorAll('.typed-compare svg, .typed-compare [class^="d-"]').length }))
  const red2 = await incorrectFree()
  step('Review: the same card answered right shows what was typed all the same, no checks, nothing in the Incorrect colour',
    right.rows.length === 2 && right.rows.every((t) => t.startsWith('You typed ') && t.length > 10) && right.marks === 0 && red2 === 0, JSON.stringify(right))
  // the disabled Too easy: its interval as on the other three (same font, same baseline within 1 px), greyed out; the
  // reason is only in the tooltip (mouse or keyboard focus) until key 4
  const lines = await page.evaluate(() => [...document.querySelectorAll('.rating-buttons .rate .rate-interval')].map((l) => {
    const r = l.getBoundingClientRect(); const cs = getComputedStyle(l)
    return { top: Math.round(r.top * 10) / 10, bottom: Math.round(r.bottom * 10) / 10, font: `${cs.fontSize} ${cs.fontWeight} ${cs.lineHeight}`, text: l.textContent }
  }))
  step('the rating buttons: all four show their interval, also the disabled one, on one baseline (±1 px) in one font',
    lines.length === 4 && lines.every((l) => /^(\d+|an?) \w+$/.test(l.text)) && Math.max(...lines.map((l) => l.bottom)) - Math.min(...lines.map((l) => l.bottom)) <= 1 &&
    Math.max(...lines.map((l) => l.top)) - Math.min(...lines.map((l) => l.top)) <= 1 && new Set(lines.map((l) => l.font)).size === 1, JSON.stringify(lines))
  const offState = () => page.evaluate(() => {
    const b = document.querySelector('.rate-4'); const cs = getComputedStyle(b); const tip = document.querySelector('.float-tip')
    return { tip: tip?.textContent ?? null, tipOver: tip ? tip.getBoundingClientRect().bottom - b.getBoundingClientRect().top : null,
      described: document.getElementById(b.getAttribute('aria-describedby'))?.textContent, opacity: cs.opacity, filter: cs.filter,
      visible: /not (available )?after|isn't available/i.test(document.querySelector('.rating-panel').innerText.replace(tip?.textContent ?? '\0', '')) }
  })
  const why = 'Not available after Incorrect on this card in this session'
  await page.mouse.move(5, 5)
  const idle = await offState()
  await page.hover('.rate-4')
  const hovered = await offState()
  await page.mouse.move(5, 5)
  const left = await offState()
  await page.focus('.rate-3')
  await page.keyboard.press('Tab')
  const focused = await offState()
  step('Too easy after Incorrect: greyed out, no reason in sight; the tooltip says it under the mouse and on keyboard focus, above the button',
    idle.tip === null && !idle.visible && idle.described === why && [idle, hovered].every((s) => s.opacity === '0.45' && s.filter === 'grayscale(1)') &&
    hovered.tip === why && hovered.tipOver <= 0 && !hovered.visible && left.tip === null && focused.tip === why && !focused.visible,
    JSON.stringify({ idle, hovered, left, focused }))
  const before = answers.length
  await pause(350)
  await page.keyboard.press('4')
  await pause(40)
  const refused = await page.evaluate(() => {
    const b = document.querySelector('.rate-4')
    return { cls: b.className, disabled: b.getAttribute('aria-disabled'), text: b.textContent, line: document.querySelector('.rate-refusal')?.textContent, tip: document.querySelectorAll('.float-tip').length,
      live: document.querySelector('.rate-refusal')?.getAttribute('aria-live'), anim: getComputedStyle(b).animationName,
      order: [...document.querySelectorAll('.rating-buttons .rate')].map((x) => x.className.match(/rate-(\d)/)[1]).join('') }
  })
  await pause(300)
  step('Too easy after Incorrect: key 4 shakes it and says why above the buttons, without the tooltip; nothing is saved',
    refused.disabled === 'true' && refused.cls.includes('is-shaking') && refused.anim.startsWith('rate-shake') && /^Too easy\d+ \w+4$/.test(refused.text) && refused.tip === 0 &&
    refused.line === "Too easy isn't available after Incorrect on this card in this session. Choose 1–3." && refused.live === 'polite' &&
    refused.order === '1234' && answers.length === before, `${JSON.stringify(refused)}; answers ${answers.join(',')}`)
  await page.keyboard.press('3')
  await pause(400)
  await context.close()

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
  const quiz = await q.page.evaluate(() => ({ msg: document.querySelector('.quiz-message')?.textContent, live: document.querySelector('.quiz-message')?.getAttribute('aria-live'),
    flash: !!document.querySelector('.stroke-flash'), drawn: !!document.querySelector('.stroke-flash .stroke-drawn'), trace: !!document.querySelector('.stroke-flash .stroke-trace'),
    dot: !!document.querySelector('.stroke-flash .stroke-start'), lead: !!document.querySelector('.stroke-flash .stroke-lead'), arrow: !!document.querySelector('.stroke-flash polygon') }))
  await pause(1500)
  const still = await q.page.evaluate(() => !!document.querySelector('.stroke-flash'))
  await pause(700)
  const gone = await q.page.evaluate(() => !document.querySelector('.stroke-flash'))
  step('writing quiz: a stroke drawn backwards says "Wrong direction: start at the dot", shows it in red and traces the right stroke from its start dot, with an arrow, for 2 s',
    quiz.msg === 'Wrong direction: start at the dot' && quiz.live === 'polite' && quiz.flash && quiz.drawn && quiz.trace && quiz.dot && quiz.lead && quiz.arrow && still && gone,
    `${JSON.stringify(quiz)}, still at 1.6 s ${still}, gone at 2.3 s ${gone}`)
  await q.context.close()
}

// ------------------------------------------------------------------ round 6
/** Nothing to review: the next new card comes with the next study day (04:00). The browser clock is fixed at
 *  the time of the check, so the expected text does not depend on when the run happens. */
async function emptyReview(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const now = new Date()
  await page.clock.setFixedTime(now)
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() >= 4 ? 1 : 0), 4, 0)
  const expected = `Nothing to review. Next card due ${now.getHours() >= 4 ? 'tomorrow ' : ''}at 04:00.` // read out
  // shown in two lines, no full stop, "at 04:00" held together by a no-break space
  const shown = `Nothing to reviewNext card due ${now.getHours() >= 4 ? 'tomorrow ' : ''}at\u00a004:00`
  const status = await get('/api/review/status')
  await go(page, '#/levels')
  const read = () => page.evaluate(() => ({ hash: location.hash, pop: document.querySelector('.nothing-pop')?.textContent ?? null,
    live: document.getElementById('nothing-live')?.textContent ?? null }))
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
  const enter = await read()
  const under = await page.evaluate(() => {
    const p = document.querySelector('.nothing-pop').getBoundingClientRect()
    const b = document.querySelector('.review-all').getBoundingClientRect()
    return p.top >= b.bottom && p.top - b.bottom < 16
  })
  await pause(5300)
  const timedOut = (await page.locator('.nothing-pop').count()) === 0
  const counted = await page.evaluate(() => document.querySelector('.sidebar a[data-nav="review"] .nav-count'))
  step('nothing to review: a click on Review and G R stay on the page; the message beside the sidebar says when, read out; Esc closes it',
    status.available === 0 && new Date(status.next_due).getTime() === next.getTime() && click.hash === '#/levels' && gr.hash === '#/levels' &&
    click.pop === shown && gr.pop === shown && click.live === expected && pop.x >= side.x + side.width && closed,
    `${JSON.stringify(status)}; click ${JSON.stringify(click)}; G R ${JSON.stringify(gr)}`)
  step('nothing to review: Enter on the dashboard stays too, the message under "Review all due"; gone after 5 s; no count at 0',
    enter.hash === '#/' && enter.pop === shown && under && timedOut && counted === null, `${JSON.stringify(enter)}, under ${under}`)
  await context.close()

  // round 7: at 1440, 1024 and 800 px, from the sidebar and from the dashboard, "at 04:00" never breaks; the
  // message is 240-360 px wide and inside the window
  const bad = []
  for (const width of [1440, 1024, 800]) {
    const { context: c, page: p } = await newPage(browser, { width, height: 800 })
    await p.clock.setFixedTime(now)
    for (const [where, open] of [
      ['sidebar', async () => { await go(p, '#/levels'); await p.click('.sidebar a.nav-item[data-nav="review"]') }],
      ['dashboard', async () => { await go(p, '#/'); await p.locator('.review-all').click() }],
    ]) {
      await open()
      await p.waitForSelector('.nothing-pop')
      await pause(250)
      const m = await p.evaluate(() => {
        const pop = document.querySelector('.nothing-pop')
        const detail = pop.querySelector('.nothing-detail')
        const text = detail.firstChild
        const i = text.data.indexOf('at\u00a0')
        const range = document.createRange()
        range.setStart(text, i); range.setEnd(text, i + 'at\u00a004:00'.length)
        const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
        const b = pop.getBoundingClientRect()
        const lh = parseFloat(getComputedStyle(pop.querySelector('.nothing-title')).lineHeight)
        return { lines: tops.size, w: Math.round(b.width), left: b.left, right: b.right, titleLines: Math.round(pop.querySelector('.nothing-title').getBoundingClientRect().height / lh), vw: innerWidth }
      })
      if (width === 800) await p.screenshot({ path: join(out, `nothing-${where}-800.png`) })
      if (m.lines !== 1 || m.w < 240 || m.w > 360 || m.left < 0 || m.right > m.vw || m.titleLines !== 1) bad.push({ width, where, ...m })
      await p.keyboard.press('Escape')
      await pause(250)
    }
    await c.close()
  }
  step('nothing to review at 1440, 1024 and 800 px: "at 04:00" on one line, the title on one line, 240-360 px wide, inside the window',
    bad.length === 0, JSON.stringify(bad))
}

async function round6(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'xuan', dark_theme: 'xuan' })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  const icons = () => page.evaluate(() => [...document.querySelectorAll('.sidebar .nav-item, .sidebar .side-search')].map((e) => {
    const r = e.querySelector('svg').getBoundingClientRect()
    return { name: e.getAttribute('data-nav') || e.textContent.trim().slice(0, 18), x: r.left, y: r.top }
  }))
  const before = await icons()
  await page.keyboard.press('[')
  await pause(500)
  const after = await icons()
  const moved = before.filter((b, i) => !after[i] || after[i].x !== b.x || after[i].y !== b.y)
  const tips = await page.evaluate(() => [...document.querySelectorAll('.sidebar-foot > *')].map((e) => e.getAttribute('title')))
  step('collapse: every sidebar row keeps its icon at the same x and y; the footer rows carry their labels as tooltips',
    before.length >= 12 && after.length === before.length && moved.length === 0 && tips.every(Boolean),
    `${before.length} icons; moved: ${JSON.stringify(moved)}; tooltips ${JSON.stringify(tips)}`)
  await page.keyboard.press('[')
  await pause(500)

  await go(page, '#/library/characters?group=none')
  await page.waitForSelector('.glist-row') // on a busy machine the previous page is still shown here
  await page.locator(H1).click()
  await page.keyboard.press('j')
  await page.keyboard.press('Enter')
  await page.waitForSelector('aside.peek .peek-card')
  await pause(600)
  await page.evaluate(() => {
    window.__loading = 0
    new MutationObserver(() => { if (document.querySelector('aside.peek .peek-skeleton')) window.__loading++ })
      .observe(document.querySelector('aside.peek'), { childList: true, subtree: true })
  })
  const box0 = await page.locator('aside.peek').boundingBox()
  const card0 = await page.locator('aside.peek .peek-card').boundingBox()
  const seen = []
  let same = true
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('j')
    await pause(150)
    const b = await page.locator('aside.peek').boundingBox()
    const c = await page.locator('aside.peek .peek-card').boundingBox()
    same &&= JSON.stringify(b) === JSON.stringify(box0) && c.height === card0.height && c.y === card0.y
    seen.push(await page.locator('aside.peek').getAttribute('aria-label'))
  }
  const loading = await page.evaluate(() => window.__loading)
  step('peek panel: J five times changes the item, never the panel box or the card block, and never shows a loading state',
    same && loading === 0 && new Set(seen).size === 5, `${seen.join(' → ')}; loading shown ${loading}×`)
  await page.keyboard.press('Escape')
  await context.close()
}

// ------------------------------------------------------------------ screenshots
async function screenshots(browser) {
  const sets = [['xuan-paper', 'light', 'xuan'], ['ink-night', 'dark', 'xuan'], ['focus-dark', 'dark', 'focus']]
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
    await page.locator('.mosaic .mq').nth(4).hover()
    await pause(250)
    await shot('dashboard-mosaic-hover', { clip: await page.locator('.t-wall').boundingBox() })
    await page.mouse.move(900, 20)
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
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('ziying:toast', { detail: { text: '了 added to Level 9', detail: '2 cards ready for review', link: { label: 'Open', href: '#/' } } })))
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
  window.__bg = () => [document.documentElement, document.body, document.querySelector('.app'), document.querySelector('main')]
    .map((e) => (e ? getComputedStyle(e).backgroundColor : '')).join(' ')
  window.__seen = new Map()
  window.__frozen = false
  // started while time stands still: held at its start (it would run on the real clock until the next step)
  const hold = (a) => { if (window.__frozen && !window.__stepping) { a.pause(); a.currentTime = 0; window.__seen.set(a, 0) } return a }
  const make = Element.prototype.animate
  Element.prototype.animate = function (...args) { return hold(make.apply(this, args)) }
  const play = Animation.prototype.play
  Animation.prototype.play = function (...args) { play.apply(this, args); hold(this) }
  // Motion may set a start time from its own (the page's fake) clock, against the browser's real timeline: while
  // time stands still that would put the animation long past its end; it stays held, moved on only by the steps
  const start = Object.getOwnPropertyDescriptor(Animation.prototype, 'startTime')
  Object.defineProperty(Animation.prototype, 'startTime', {
    configurable: true, get() { return start.get.call(this) },
    set(v) { if (window.__frozen && !window.__stepping) { hold(this); return } start.set.call(this, v) },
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
    try { await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 20 + i * 20); break } catch (e) { if (i >= 5 || !/past/.test(String(e))) throw e }
  }
  await page.evaluate(() => { window.__frozen = true; window.__stepAnims(0) })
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
  await page.evaluate(() => { window.__frozen = false })
  await page.clock.resume()
  await pause(100)
}
const oneWay = (xs, dir) => xs.slice(1).every((x, i) => (dir < 0 ? x <= xs[i] + 0.5 : x >= xs[i] - 0.5))
const biggestStep = (xs) => Math.max(0, ...xs.slice(1).map((x, i) => Math.abs(x - xs[i])))
/** The frame (ms) before the value first changes. */
const movedAt = (fs, key) => { const i = fs.findIndex((f) => Math.abs(f[key] - fs[0][key]) > 0.5); return i > 0 ? fs[i - 1].t : 0 }
/** The first frame (ms) from which the value stays at its last one. */
const settledAt = (fs, key, eps = 0.5) => { const end = fs.at(-1)[key]; let i = fs.length - 1; while (i > 0 && Math.abs(fs[i - 1][key] - end) < eps) i--; return fs[i].t }

async function motionRound(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'sky', dark_theme: 'sky' })
  const { context, page } = await clockPage(browser, { width: 1440, height: 900 })

  // the Dashboard's tiles rise one after another on the first visit of a tab, not on the next
  await page.goto(`${base}/#/levels`, { waitUntil: 'networkidle' })
  await pause(300)
  await page.locator('.sidebar a.nav-item[href="#/"]').hover() // its data ahead, so no timer decides when it shows
  await pause(400)
  await freeze(page)
  const tiles = () => ({ op: [...document.querySelectorAll('.dash .dtile')].map((t) => Number(getComputedStyle(t).opacity)),
    moved: [...document.querySelectorAll('.dash .dtile')].some((t) => getComputedStyle(t).transform !== 'none' && getComputedStyle(t).transform !== 'matrix(1, 0, 0, 1, 0, 0)') })
  await page.evaluate(() => { window.location.hash = '#/' })
  await page.waitForSelector('.dash .dtile')
  const first = await frames(page, 45, tiles)
  const halfAt = (k) => first.find((f) => f.op[k] >= 0.5)?.t ?? null
  const order = first[0].op.slice(0, 8).map((_, k) => halfAt(k))
  await thaw(page)
  await page.evaluate(() => { window.location.hash = '#/levels' })
  await pause(400)
  await page.locator('.sidebar a.nav-item[href="#/"]').hover()
  await pause(400)
  await freeze(page)
  await page.evaluate(() => { window.location.hash = '#/' })
  await page.waitForSelector('.dash .dtile')
  const again = await frames(page, 12, tiles)
  await thaw(page)
  const fresh = again.filter((f) => f.op.length) // once the old page has gone
  step('motion: the Dashboard tiles rise one after another (40 ms apart) on the first visit of the tab, and are simply there on the next',
    first[0].op.length >= 4 && order.every((t, k) => t != null && (k === 0 || t > order[k - 1])) && first.at(-1).op.every((o) => o === 1) &&
    fresh.every((f) => !f.moved && f.op.every((o) => o === 1)),
    `half opacity at ${order.join(', ')} ms; next visit ${JSON.stringify(fresh[0])}`)

  // the sidebar: the width moves over 200 ms (80 ms after the labels when folding), the main column follows it
  // continuously; nothing sticks out and nothing is clipped; the icons keep their x
  const shell = () => {
    const r = (el) => el.getBoundingClientRect()
    const main = document.querySelector('main')
    const clipped = [...document.querySelectorAll('.dash .dtile')].filter((t) => t.scrollWidth > t.clientWidth + 1).length
    const sticking = [...document.querySelectorAll('.mosaic, .forecast, .heat-grid, .progress-row')].filter((e) => {
      const tile = e.closest('.dtile'); return tile && r(e).right > r(tile).right + 0.5
    }).length
    return { left: r(main).left, side: r(document.querySelector('.sidebar')).width, over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      clipped, sticking, icons: [...document.querySelectorAll('.sidebar .nav-item > svg, .sidebar .side-search > svg')].map((e) => r(e).left), bg: window.__bg() }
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
    return { oneWay: oneWay(lefts, dir), biggest: +biggestStep(lefts).toFixed(1), distinct: new Set(lefts.map(Math.round)).size,
      settled: settledAt(fs, 'left'), over: Math.max(...fs.map((f) => f.over)), clipped: Math.max(...fs.map((f) => f.clipped + f.sticking)),
      drift: +drift.toFixed(2), bgs: new Set(fs.map((f) => f.bg)).size }
  }
  const folding = verdict(await fold(), -1)
  const unfolding = verdict(await fold(), 1)
  const good = (v, end) => v.oneWay && v.biggest <= 40 && v.distinct >= 8 && Math.abs(v.settled - end) <= 34 && v.over <= 0 && v.clipped === 0 && v.drift < 0.5 && v.bgs === 1
  step('motion: the sidebar folds over 200 ms on the move curve; <main>’s left edge moves one way, at most 40 px a frame; no overflow, nothing clipped, icons fixed, the background constant',
    good(folding, 280) && good(unfolding, 200), `fold ${JSON.stringify(folding)}; unfold ${JSON.stringify(unfolding)}`)

  // the peek panel at 1440 px: the page makes room as it slides in; the tiles move one way, at most 40 px a frame,
  // and none is under the open panel; closing goes back. Its first visible frame already has the hanzi
  const peekFrame = (h) => {
    const p = document.querySelector('aside.peek')
    const r = p?.getBoundingClientRect()
    const shown = !!p && r.left < innerWidth - 0.5 && Number(getComputedStyle(p).opacity) > 0
    const tiles = [...document.querySelectorAll('.dash .dtile')].map((t) => t.getBoundingClientRect())
    return { boxes: tiles.map((b) => `${b.x},${b.y},${b.width},${b.height}`).join(' '), rights: tiles.map((b) => b.right), lefts: tiles.map((b) => b.left), tops: tiles.map((b) => b.top),
      under: p ? tiles.filter((b) => b.right > r.left + 0.5 && b.width > 0).length : 0, shown, hanzi: shown ? p.textContent.includes(h) : null,
      left: p ? r.left : null, scrim: !!document.querySelector('.peek-scrim'), bg: window.__bg() }
  }
  const peekRun = async (pg) => {
    await pg.mouse.move(5, 5)
    const cell = pg.locator('.mosaic .mq').first()
    const hanzi = (await cell.textContent()).trim()
    const before = await pg.evaluate(peekFrame, hanzi)
    await freeze(pg)
    await cell.click()
    await pg.mouse.move(5, 5) // off the square: its magnifier would take the first Esc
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
  const placed = [...seenTracks([wide.before, ...wide.opening], 'lefts'), ...seenTracks([wide.before, ...wide.opening], 'tops'),
    ...seenTracks([wide.open, ...wide.closing], 'lefts'), ...seenTracks([wide.open, ...wide.closing], 'tops')]
  const hidden = Math.max(0, ...[...tracks([wide.before, ...wide.opening], 'tops'), ...tracks([wide.open, ...wide.closing], 'tops')].filter((xs) => xs.every((y) => y >= 900)).map(biggestStep))
  const steps = placed.map(biggestStep)
  // the tile of the clicked square is held in place (peekRoom.ts keeper(): <main> scrolls as the rows above it grow),
  // within 2 px; it may wobble by that much
  const sameWay = (xs) => oneWay(xs, -1) || oneWay(xs, 1) || spread(xs) <= 2
  step('motion, 1440 px: the peek panel pushes the Dashboard: every tile moves one way (or is held within 2 px) (left and top at most 40 px a frame), none is under the open panel, closing goes back; its first visible frame has the hanzi; the background stays',
    rightTracks.every((xs) => oneWay(xs, -1)) && backTracks.every((xs) => oneWay(xs, 1)) && placed.every(sameWay) && Math.max(...steps) <= 40 && rightTracks.some((xs) => spread(xs) > 100) &&
    wide.open.under === 0 && !wide.open.scrim && wide.closing.at(-1).boxes === wide.before.boxes && wide.visible.length > 0 && wide.visible.every((f) => f.hanzi) &&
    wide.closing.at(-1).left === null && new Set([wide.before, ...wide.opening, ...wide.closing].map((f) => f.bg)).size === 1,
    `${JSON.stringify({ rightsOneWay: rightTracks.every((xs) => oneWay(xs, -1)), backOneWay: backTracks.every((xs) => oneWay(xs, 1)), placedOneWay: placed.every(sameWay), moved: rightTracks.some((xs) => spread(xs) > 100), scrim: !wide.open.scrim, gone: wide.closing.at(-1).left === null, bgs: new Set([wide.before, ...wide.opening, ...wide.closing].map((f) => f.bg)).size, notOneWay: placed.filter((xs) => !sameWay(xs)).slice(0, 2).map((xs) => xs.map(Math.round).join(',')), backs: backTracks.map((xs, i) => [i, xs]).filter(([, xs]) => !oneWay(xs, 1)).map(([i, xs]) => `${i}: ${xs.map((x) => x.toFixed(1)).join(',')}`) })} ${wide.hanzi}: worst place ${JSON.stringify([...placed].sort((a, b) => biggestStep(b) - biggestStep(a))[0].map(Math.round))}, biggest step ${Math.max(...steps).toFixed(1)} px (${hidden.toFixed(1)} under the screen), right edges ${Math.max(...[...rightTracks, ...backTracks].map(biggestStep)).toFixed(1)} px a frame at most, tiles under the panel ${wide.open.under}, back where they were ${wide.closing.at(-1).boxes === wide.before.boxes}, first visible at ${wide.visible[0]?.t} ms with the hanzi ${wide.visible[0]?.hanzi}`)
  await page.setViewportSize({ width: 1024, height: 900 })
  await pause(400)
  const narrow = await peekRun(page)
  const all = [narrow.before, ...narrow.opening, ...narrow.closing]
  step('motion, 1024 px: the peek panel lies over the Dashboard behind a light scrim; the tiles do not move in any frame; its first visible frame has the hanzi',
    new Set(all.map((f) => f.boxes)).size === 1 && narrow.open.scrim && narrow.visible.length > 0 && narrow.visible.every((f) => f.hanzi) && narrow.closing.at(-1).left === null &&
    !narrow.closing.at(-1).scrim && new Set(all.map((f) => f.bg)).size === 1,
    `${narrow.hanzi}: tile boxes ${new Set(all.map((f) => f.boxes)).size} kinds, scrim ${narrow.open.scrim} then ${narrow.closing.at(-1).scrim}, first visible at ${narrow.visible[0]?.t} ms with ${narrow.visible[0]?.hanzi}, gone ${narrow.closing.at(-1).left === null}, backgrounds ${new Set(all.map((f) => f.bg)).size}`)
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
  step('motion: a page change never shows a frame without a heading (the old page or the new one), they overlap, and the background stays',
    named && nav.some((f) => f.heads.length === 2) && nav.at(-1).heads.join() === 'Levels' && new Set(nav.map((f) => f.bg)).size === 1,
    `was ${old.join()}: ` + nav.map((f) => `${f.t}:${f.heads.join('+') || '∅'}`).join(' '))

  // the sidebar's current page switches at once (the first frame after the click); only a segmented control's
  // mark slides, in about 200 ms
  await page.locator('.sidebar a.nav-item[href="#/library/characters"]').hover()
  await pause(400)
  // the browser delivers the hashchange as a task of its own, now and then after the first frames of a stopped
  // clock: the frames count from that event, the app's part (in real time it is the first frame, too)
  await page.evaluate(() => { window.__hashes = 0; window.addEventListener('hashchange', () => window.__hashes++, { capture: true, once: true }) })
  await freeze(page)
  await page.locator('.sidebar a.nav-item[href="#/library/characters"]').click()
  await page.waitForFunction(() => window.__hashes > 0, null, { polling: 10, timeout: 3000 })
  const current = await frames(page, 2, () => ({ now: document.querySelector('.sidebar .nav-item.active')?.getAttribute('data-nav') ?? '', marks: document.querySelectorAll('.sidebar .slide-mark, .bottom-bar .slide-mark').length }))
  await thaw(page)
  step('motion: the sidebar’s current page switches at once on a click, with no sliding mark',
    current[0].now === 'characters' && current.every((f) => f.marks === 0), JSON.stringify(current))
  await page.goto(`${base}/#/settings`, { waitUntil: 'networkidle' })
  await pause(400)
  // on the page's own frames as time flows (the stepped clock gives Motion's layout projection a long tail that
  // real frames do not have); the first frame may be long, the settings page drawing the change
  const marks = await page.evaluate(() => new Promise((done) => {
    const g = document.querySelector('[aria-label="Background patterns"]')
    const out = []
    const t0 = performance.now()
    const loop = () => {
      out.push({ t: Math.round(performance.now() - t0), x: g.querySelector('.slide-mark')?.getBoundingClientRect().left ?? -1 })
      if (performance.now() - t0 < 700) requestAnimationFrame(loop)
      else done(out)
    }
    requestAnimationFrame(loop)
    setTimeout(() => [...g.querySelectorAll('label')].find((l) => l.textContent.trim() === 'Subtle').click(), 50)
  }))
  await page.getByRole('radiogroup', { name: 'Background patterns' }).getByText('On', { exact: true }).click()
  await pause(300)
  const xs = marks.map((m) => m.x)
  const took = settledAt(marks, 'x') - movedAt(marks, 'x')
  step('motion: a segmented control’s mark slides to the chosen option in about 200 ms',
    oneWay(xs, 1) && new Set(xs.map(Math.round)).size >= 6 && took >= 150 && took <= 270,
    `${xs.map(Math.round).filter((x, i, a) => i === 0 || x !== a[i - 1]).join('→')}: moving from ${movedAt(marks, 'x')} to ${settledAt(marks, 'x')} ms`)

  // a level group folds: the next group's header moves one way, at most 40 px a frame
  await page.goto(`${base}/#/library/characters?group=level`, { waitUntil: 'networkidle' })
  await pause(300)
  // the next header measured from the folding one: the window may scroll a little as the page gets shorter
  const nextTop = () => { const h = document.querySelectorAll('.glist-head'); return { y: h[1] ? h[1].getBoundingClientRect().top - h[0].getBoundingClientRect().top : -1 } }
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
  step('motion: a level group folds over 200 ms: the next group moves one way, at most 40 px a frame, and back',
    oneWay(closingY, -1) && oneWay(openingY, 1) && biggestStep(closingY) <= 40 && biggestStep(openingY) <= 40 && new Set(closingY.map(Math.round)).size >= 5 &&
    Math.abs(openingY.at(-1) - y0) < 0.5,
    `closing ${closingY.map(Math.round).join('→')}; opening ${openingY.map(Math.round).join('→')}`)

  // a popover: 160 ms in from 0.95, 120 ms out; opened and closed at once it turns round with no jump
  const popBox = () => { const p = document.querySelector('.display-pop'); const r = p?.getBoundingClientRect(); return r ? { w: r.width, x: r.left, y: r.top, op: Number(getComputedStyle(p).opacity) } : { w: 0, x: 0, y: 0, op: 0, gone: true } }
  const display = page.getByRole('button', { name: 'Display', exact: true })
  await freeze(page)
  await display.click()
  const popIn = await frames(page, 14, popBox)
  await page.keyboard.press('Escape')
  const popOut = await frames(page, 12, popBox)
  await thaw(page)
  // removed when Motion reports the end, a task that a frozen clock may hold back: checked on the running clock
  const detached = () => page.waitForSelector('.display-pop', { state: 'detached', timeout: 1000 }).then(() => true, () => false)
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
  step('motion: a popover grows from 0.95 and fades in over 160 ms, out over 120 ms; opened and closed at once it turns round with no jump over 8 px',
    popIn[0].w < full && popIn[0].w >= full * 0.94 && Math.abs(settledAt(popIn, 'op', 0.005) - 167) <= 34 && removedOut && popOut.findIndex(faded) >= 0 && (popOut.findIndex(faded) + 1) * FRAME <= 160 &&
    Math.max(0, ...jumps) <= 8 && quickGone && faded(quick.at(-1)),
    `in ${popIn.map((f) => f.op.toFixed(2)).join(' ')}, width ${popIn[0].w.toFixed(1)} of ${full.toFixed(1)}, settled at ${settledAt(popIn, 'op', 0.005)} ms; quick faded ${faded(quick.at(-1))}, removed ${quickGone}; out faded after ${Math.round((popOut.findIndex(faded) + 1) * FRAME)} ms, removed ${removedOut}; quick jumps ${jumps.map((j) => j.toFixed(1)).join(' ')}`)
  await context.close()

  // reduced motion: fades only (80 ms): nothing scales, rises or slides, and the sidebar jumps
  const reduced = await clockPage(browser, { width: 1440, height: 900 }, { reducedMotion: 'reduce' })
  const rp = reduced.page
  await rp.goto(`${base}/#/library/characters?group=none`, { waitUntil: 'networkidle' })
  await pause(300)
  const transforms = () => {
    const moved = (e) => { const t = e ? getComputedStyle(e).transform : 'none'; return t !== 'none' && t !== 'matrix(1, 0, 0, 1, 0, 0)' }
    return { moved: ['.display-pop', 'aside.peek', '.page-frame', '.dtile'].filter((s) => [...document.querySelectorAll(s)].some(moved)),
      left: document.querySelector('main').getBoundingClientRect().left,
      keyframes: document.getAnimations().filter((a) => a.effect?.getKeyframes?.().some((k) => k.transform && k.transform !== 'none')).length }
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
  step('motion, reduced: no transform in any frame (popover, peek panel, page, tiles), no transform keyframes; the sidebar folds at once',
    moving.length === 0 && rec.every((f) => f.keyframes === 0) && Math.round(jump[0].left) === 56, `moved: ${moving.join(', ') || 'none'}; sidebar at ${Math.round(jump[0].left)} on the first frame`)
  await reduced.context.close()
}

// ------------------------------------------------------------------ round 8
/** The fold at full speed: every animation frame (requestAnimationFrame, about 60 a second) records <main>'s
 *  left edge and the sidebar's width; the edge must move one way only, never more than 40 px in one frame,
 *  and the dashboard mosaic keeps its column count. */
async function foldRealtime(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  // v0.6.2: the mosaic's cells have a fixed size (32 px), whatever the width
  const cols = () => page.evaluate(() => Math.round(document.querySelector('.mosaic .mq')?.getBoundingClientRect().width ?? 0))
  const run = async () => {
    await page.evaluate(() => {
      window.__fold = []
      const t0 = performance.now()
      const f = () => {
        window.__fold.push({ t: performance.now() - t0, left: document.querySelector('main').getBoundingClientRect().left,
          side: document.querySelector('.sidebar').getBoundingClientRect().width })
        if (performance.now() - t0 < 700) requestAnimationFrame(f)
      }
      requestAnimationFrame(f)
    })
    await page.click('.sidebar .collapse-toggle')
    await pause(900)
    return page.evaluate(() => window.__fold)
  }
  const verdict = (xs, dir) => {
    const lefts = xs.map((x) => x.left)
    const steps = lefts.slice(1).map((x, i) => x - lefts[i])
    const oneWay = steps.every((d) => (dir < 0 ? d <= 0.5 : d >= -0.5))
    const biggest = Math.max(...steps.map(Math.abs))
    const distinct = new Set(lefts.map((x) => Math.round(x))).size
    return { oneWay, biggest, distinct, frames: xs.length, from: Math.round(lefts[0]), to: Math.round(lefts[lefts.length - 1]) }
  }
  const before = await cols()
  const folding = verdict(await run(), -1)
  const folded = await cols()
  const unfolding = verdict(await run(), 1)
  const after = await cols()
  const moves = (v) => v.oneWay && v.distinct >= 6 && v.from !== v.to
  step('fold at full speed (real frames): <main>’s left edge moves one way; the mosaic keeps its cell size (at 60 fps: motionRound)',
    moves(folding) && moves(unfolding) && before === folded && folded === after && before > 0,
    `real frames: fold ${JSON.stringify(folding)}, unfold ${JSON.stringify(unfolding)}; mosaic cells ${before}/${folded}/${after} px`)
  await context.close()
}

async function round8(browser) {
  // an object used by 100 characters (seeded here, removed again at the end)
  const objects = await get('/api/content/objects')
  const glyph = ['彐', '癶', '疒', '爿', '彳'].find((g) => !objects.some((o) => o.glyph === g))
  const obj = await post('/api/content/objects', { glyph, meaning: 'Seeded for the check', level: 90 })
  const taken = new Set((await get('/api/content/characters')).map((c) => c.hanzi))
  const guest = (await get('/api/content/guests'))[0]
  const place = (await get('/api/content/places'))[0]
  const seeded = []
  for (let cp = 0x4e50; seeded.length < 100; cp++) {
    const h = String.fromCodePoint(cp)
    if (taken.has(h)) continue
    seeded.push((await post('/api/content/characters', { hanzi: h, level: 90, keyword: `seed ${seeded.length + 1}`, pinyin: 'ā', tone: 1,
      guest_id: guest.id, place_id: place.id, object_ids: [obj.id] })).id)
  }
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  try {
    await go(page, `#/library/objects?open=${obj.id}`)
    await page.waitForSelector('.used-grid .used-cell')
    await pause(300)
    const grid = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.used-grid .used-cell')]
      const rows = new Set(cells.map((c) => Math.round(c.getBoundingClientRect().top))).size
      const box = cells[0].getBoundingClientRect()
      return { rows, cells: cells.length, last: cells.at(-1).textContent, head: document.querySelector('.used-head').textContent,
        all: document.querySelector('.used-head a')?.textContent, showAll: /Show all/.test(document.querySelector('.used-section').textContent),
        size: [Math.round(box.width), Math.round(box.height)],
        font: getComputedStyle(cells[0]).fontWeight }
    })
    await page.click('.used-head a')
    await page.waitForFunction(() => location.hash.startsWith('#/library/characters'))
    await pause(400)
    const listed = await page.evaluate(() => ({ hash: location.hash, chips: [...document.querySelectorAll('.filter-chip')].map((c) => c.textContent),
      dialog: !!document.querySelector('[role="dialog"]') }))
    step('Used by 100: exactly 2 rows of 36 px hanzi ending in "+n"; the heading is the link (no separate Show all), it closes the dialog and opens Characters with the object chip',
      grid.rows === 2 && /^\+\d+$/.test(grid.last) && grid.head === 'Used by 100 characters' && grid.all === 'Used by 100 characters' && !grid.showAll &&
      grid.size.join() === '36,36' && listed.hash.includes(`object_id=${obj.id}`) && listed.chips.some((c) => c.includes(glyph)) && !listed.dialog,
      `${JSON.stringify(grid)}; ${JSON.stringify(listed)}`)
  } finally {
    await context.close()
    for (const id of seeded) await del(`/api/content/characters/${id}`)
    await del(`/api/content/objects/${obj.id}`)
  }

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
      const over = [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > d.clientWidth + 0.5).map((e) => e.className || e.tagName).slice(0, 5)
      const L = [...document.querySelectorAll('.editor-grid > .ed-left:not(.editor-foot)')].map((e) => e.getBoundingClientRect())
      const R = [...document.querySelectorAll('.editor-grid > .ed-right')].map((e) => e.getBoundingClientRect())
      const pairs = L.map((l, i) => R[i] && [Math.round(l.top - R[i].top), Math.round(l.bottom - R[i].bottom)])
      const columns = getComputedStyle(document.querySelector('.editor-grid')).gridTemplateColumns.split(' ').length
      const html = document.documentElement
      return { scroll: d.scrollWidth, client: d.clientWidth, htmlFits: html.scrollWidth <= html.clientWidth, over, pairs, columns }
    })
    const paired = m.columns === 1 || m.pairs.every((x) => !x || (Math.abs(x[0]) <= 0.5 && Math.abs(x[1]) <= 0.5))
    if (m.scroll !== m.client || !m.htmlFits || m.over.length || !paired || (width < 1100) !== (m.columns === 1)) bad.push({ width, ...m })
    await c.close()
  }
  step('character edit page at 1440, 1280 and 1024 px: scrollWidth = clientWidth, nothing past the edge; paired cards share top and bottom (one column below 1100 px)',
    bad.length === 0, JSON.stringify(bad))

  // a toast: bottom right, left-aligned, goes after 5 s, but not while hovered
  const { context: tc, page: tp } = await newPage(browser, { width: 1440, height: 900 })
  await go(tp, '#/')
  const fire = () => tp.evaluate(() => window.dispatchEvent(new CustomEvent('ziying:toast', { detail: { text: '了 added to Level 9', detail: '2 cards ready for review', link: { label: 'Open', href: '#/' } } })))
  await fire()
  await tp.waitForSelector('.toast-box')
  await pause(250)
  const box = await tp.evaluate(() => {
    const b = document.querySelector('.toast-box').getBoundingClientRect()
    const t = document.querySelector('.toast-title').getBoundingClientRect()
    const icon = document.querySelector('.toast-icon').getBoundingClientRect()
    // the right edge from the page's own width (html keeps a stable scroll-bar gutter)
    // one alignment rule: icon, the title's first line, the action and × centred on the title line; the muted line
    // starts with the title text; the hanzi at the title's size
    const title = document.querySelector('.toast-title'), line = parseFloat(getComputedStyle(title).lineHeight)
    const mid = t.top + line / 2
    const centre = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return Math.round(((r.top + r.bottom) / 2 - mid) * 10) / 10 }
    const hz = document.querySelector('.toast-title [lang="zh-CN"]')
    return { right: document.body.clientWidth - b.right, bottom: innerHeight - b.bottom, width: b.width, align: getComputedStyle(title).textAlign,
      titleLeft: Math.round(t.left - b.left), iconTop: Math.round(icon.top - t.top), hanzi: hz?.textContent,
      centres: ['.toast-icon', '.toast-action', '.toast-close'].map(centre),
      detailLeft: Math.round(document.querySelector('.toast-detail').getBoundingClientRect().left - t.left),
      sizes: { title: [getComputedStyle(title).fontSize, getComputedStyle(title).fontWeight], detail: getComputedStyle(document.querySelector('.toast-detail')).fontSize,
        icon: Math.round(document.querySelector('.toast-icon svg').getBoundingClientRect().width), pad: getComputedStyle(document.querySelector('.toast-box')).paddingLeft,
        bar: !!document.querySelector('.toast-box .toast-bar'),
        closeInset: Math.round(document.querySelector('.toast-box').getBoundingClientRect().right - document.querySelector('.toast-close').getBoundingClientRect().right) },
      hanziSize: [getComputedStyle(hz).fontSize, getComputedStyle(title).fontSize], hanziFont: getComputedStyle(hz).fontFamily === getComputedStyle(document.documentElement).getPropertyValue('--font-hanzi').trim() || /CJK|Hei|YaHei|Song|PingFang|Noto Sans SC|hanzi/i.test(getComputedStyle(hz).fontFamily) }
  })
  await tp.hover('.toast-box')
  await pause(6000)
  const held = await tp.locator('.toast-box').count()
  await tp.mouse.move(700, 300)
  await pause(5400)
  const gone = await tp.locator('.toast-box').count()
  // a plain confirmation: no countdown bar, gone after 4 s
  await tp.evaluate(() => window.dispatchEvent(new CustomEvent('ziying:toast', { detail: { text: 'Settings saved', detail: 'They apply from the next answer' } })))
  await tp.waitForSelector('.toast-box')
  const plainBar = await tp.locator('.toast-box .toast-bar').count()
  const plainInset = await tp.evaluate(() => Math.round(document.querySelector('.toast-box').getBoundingClientRect().right - document.querySelector('.toast-close').getBoundingClientRect().right))
  await pause(3500)
  const plainAt35 = await tp.locator('.toast-box').count()
  await pause(900)
  const plainAt44 = await tp.locator('.toast-box').count()
  step('toast: compact: title 14 px at 600, muted line 13 px, 16 px icon, 12 px padding; the countdown bar only with an action (Open); a plain confirmation has none and goes after 4 s; × in the same place with or without an action',
    box.sizes.title[0] === '14px' && box.sizes.title[1] === '600' && box.sizes.detail === '13px' && box.sizes.icon === 16 && box.sizes.pad === '12px' && box.sizes.bar &&
    plainBar === 0 && plainAt35 === 1 && plainAt44 === 0 && plainInset === box.sizes.closeInset, JSON.stringify({ sizes: box.sizes, plainBar, plainInset, plainAt35, plainAt44 }))
  step('toast: bottom right (16 px), at most 360 px, left-aligned; the icon, the action and × centred on the title line, the muted line under the title text, the hanzi at the title size; paused while hovered, gone 5 s after',
    Math.abs(box.right - 16) < 1 && Math.abs(box.bottom - 16) < 1 && box.width <= 360 && box.align === 'left' && box.titleLeft < 50 &&
    box.centres.every((c) => Math.abs(c) <= 1) && Math.abs(box.detailLeft) <= 1 && box.hanziSize[0] === box.hanziSize[1] && box.hanziFont &&
    box.hanzi === '了' && held === 1 && gone === 0, `${JSON.stringify(box)}, held ${held}, then ${gone}`)
  await tc.close()
}

// ------------------------------------------------------------------ round 9
// The Characters tile: the mosaic and Words side by side, "n/m" per level, and a hovered square
// magnified to 48 px over the others without moving any of them. The peek card: the buttons' bottom on the
// stroke box's bottom. The Audio card: readings and the recording rows of one grid. Every form: 8 px from a field to
// its helper text.
async function round9(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  try {
    await go(page, '#/')
    await page.waitForSelector('.mosaic .mq')
    const boxes = () => page.evaluate(() => [...document.querySelectorAll('.mosaic .mq')].map((q) => {
      const r = q.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10).join()
    }))
    const before = await boxes()
    const tile = await page.evaluate(() => {
      const body = document.querySelector('.t-wall .mosaic-scroll').getBoundingClientRect()
      const tileBox = document.querySelector('.t-wall').getBoundingClientRect()
      const q = document.querySelector('.mosaic .mq')
      const firstCells = [...document.querySelectorAll('.mosaic-cells')].map((c) => Math.round(c.getBoundingClientRect().left))
      const words = document.querySelector('.wall-words').getBoundingClientRect()
      const foot = document.querySelector('.t-wall > .wall-foot'), footBox = foot.getBoundingClientRect()
      const chars = document.querySelector('.wall-chars').getBoundingClientRect()
      const pagerBox = foot.querySelector('.mosaic-pager')?.getBoundingClientRect()
      return { split: !!document.querySelector('.wall-split, .wall-level-label'), hairline: 0, // the split: wallGrid() below
        foot: [Math.round(footBox.top - Math.max(words.bottom, chars.bottom)), Math.round(footBox.left - chars.left), Math.round(footBox.right - words.right),
          !!foot.querySelector('.wall-legend'), pagerBox ? Math.round(footBox.right - pagerBox.right) : 0, !document.querySelector('.wall-chars .mosaic-pager, .wall-chars .wall-legend')],
        gaps: [Math.round(words.left - body.right), Math.round(document.querySelector('.word-rows').getBoundingClientRect().left - words.left)],
        cell: [Math.round(q.getBoundingClientRect().width), Math.round(q.getBoundingClientRect().height), getComputedStyle(q).fontSize, getComputedStyle(q).fontWeight],
        counts: document.querySelectorAll('.mosaic-progress').length, levels: document.querySelectorAll('.mosaic .mosaic-level').length,
        aligned: new Set(firstCells).size === 1, nowText: document.querySelector('.t-wall').textContent.includes('learning now'),
        current: document.querySelector('.mosaic-level[aria-current="true"]')?.getAttribute('aria-label'),
        numColour: [getComputedStyle(document.querySelector('.mosaic-level.is-now .mosaic-num')).color, getComputedStyle(document.querySelector('.mosaic-level:not(.is-now) .mosaic-num')).color],
        firstFromPadding: Math.round(firstCells[0] - (tileBox.left + parseFloat(getComputedStyle(document.querySelector('.t-wall')).paddingLeft))),
        band: getComputedStyle(document.querySelector('.mosaic-level.is-now')).backgroundColor,
        scrolls: document.querySelector('.mosaic-scroll').classList.contains('scrolls'),
        legendLeft: Math.round(document.querySelector('.wall-legend').getBoundingClientRect().left - body.left) }
    })
    await page.locator('.mosaic .mq').nth(2).hover()
    await pause(250)
    const mag = await page.evaluate(() => {
      const t = document.querySelector('.mq-mag-tile')
      const r = t?.getBoundingClientRect()
      return t ? { w: Math.round(r.width), h: Math.round(r.height), hanzi: t.textContent, font: getComputedStyle(t).fontWeight,
        label: document.querySelector('.mq-mag-label')?.textContent } : null
    })
    const after = await boxes()
    const moved = before.filter((b, i) => b !== after[i]).length
    await page.mouse.move(900, 20)
    await pause(200)
    const gone = await page.evaluate(() => !document.querySelector('.mq-mag'))
    step('the Characters tile: Characters and Words each 25 px (padding and border) inside their columns, 32 px cells with the hanzi (18 px, 700), no "n/m" counts, at most 5 levels, the first cell within 100 px of the padding, no "learning now" text: the level in progress on a band, its number in the accent, aria-current; no scroll box; the legend and the page of levels in one footer under both columns (16 px under the taller one), the legend left, the pager right',
      !tile.split && Math.abs(tile.hairline) <= 1 && tile.foot[0] === 16 && Math.abs(tile.foot[1]) <= 1 && Math.abs(tile.foot[2]) <= 1 && tile.foot[3] && Math.abs(tile.foot[4]) <= 1 && tile.foot[5] && Math.abs(tile.gaps[0] - 49) <= 1 && Math.abs(tile.gaps[1] - 25) <= 1 && tile.cell.join() === '32,32,18px,700' && tile.counts === 0 &&
      tile.levels > 0 && tile.levels <= 5 && tile.aligned && !tile.nowText && /^Level \d+, in progress$/.test(tile.current ?? '') &&
      tile.numColour[0] !== tile.numColour[1] && tile.firstFromPadding <= 100 && tile.band !== 'rgba(0, 0, 0, 0)' &&
      !tile.scrolls && tile.legendLeft <= 1, JSON.stringify(tile))
    // on the page's 12 columns: Characters under Today, Words under Progress, the divider in the middle of their gutter
    for (const width of [1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      await pause(150)
      const g = await page.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect()
        const today = r('.t-today'), prog = r('.t-progress'), words = document.querySelector('.wall-words')
        const divX = words.getBoundingClientRect().left + parseFloat(getComputedStyle(words, '::before').left) + 0.5
        const head = (s) => r(`${s} .tile-title`).left
        return { divider: divX - (today.right + prog.left) / 2, words: head('.wall-words') - head('.t-progress'), chars: head('.wall-chars') - head('.t-today') }
      })
      step(`Dashboard at ${width} px: the Characters | Words divider in the middle of the Today | Progress gutter, "Characters" under "Today", "Words" under "Progress" (within 1 px)`,
        Object.values(g).every((v) => Math.abs(v) <= 1), JSON.stringify(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Math.round(v * 10) / 10]))))
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await pause(150)
    // the state colours: the state tokens (New an outline), the same in the legend, the cells and the status dots;
    // none of them the accent
    const ramp = await page.evaluate(() => {
      const probe = (v) => { const p = document.createElement('span'); p.style.color = `var(${v})`; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c }
      const legend = [...document.querySelectorAll('.wall-foot .wall-swatch')].slice(0, 4).map((s) => getComputedStyle(s).backgroundColor)
      const tokens = ['--state-learning', '--state-in-review', '--state-mastered'].map(probe)
      const cell = (cls) => { const c = document.querySelector(`.mosaic .mq.${cls}`); return c ? getComputedStyle(c).backgroundColor : null }
      return { legend, tokens, accent: probe('--accent'), cells: ['w-learning', 'w-review', 'w-mastered'].map(cell) }
    })
    step('the legend: New, Learning, In review, Mastered in the state colours (New an outline), the cells the same, none the accent',
      ramp.legend.length === 4 && ramp.legend[0] === 'rgba(0, 0, 0, 0)' && ramp.legend.slice(1).every((c, i) => c === ramp.tokens[i]) &&
      ramp.cells.every((c, i) => c === null || c === ramp.tokens[i]) && !ramp.tokens.includes(ramp.accent), JSON.stringify(ramp))
    step('hovering a square magnifies it into a 48 px tile with the hanzi (700) and keyword and pinyin; no other square moves; it goes on leave',
      mag && mag.w === 48 && mag.h === 48 && mag.hanzi && mag.font === '700' && mag.label && moved === 0 && gone,
      `${JSON.stringify(mag)}; moved ${moved} of ${before.length}; gone ${gone}`)

    // Today and Progress: one row, 6 | 6, one height (within 1 px) at 1440 and 1280 px; no Streak tile. Progress: a row per
    // kind with items, its total the sidebar's count, its segments as wide as the counts; rows spread over the height
    const sidebarCounts = await get('/api/sidebar')
    const row1 = {}
    for (const w of [1280, 1440]) {
      await page.setViewportSize({ width: w, height: 900 })
      await page.waitForTimeout(150)
      row1[w] = await page.evaluate(() => {
        const box = (t) => { const r = t.getBoundingClientRect(), cs = getComputedStyle(t); return [r.top, r.height, r.width - 2 * parseFloat(cs.paddingLeft) - 2 * parseFloat(cs.borderLeftWidth)] }
        const [today, prog] = ['.t-today', '.t-progress'].map((q) => box(document.querySelector(q)))
        const rows = [...document.querySelectorAll('.t-progress .progress-row')].map((r) => {
          const bar = r.querySelector('.state-bar'), bw = bar.getBoundingClientRect().width
          return { label: r.querySelector('.progress-label').textContent, total: +r.querySelector('.progress-total').textContent.replace(/\D/g, ''),
            top: r.querySelector('.state-bar').getBoundingClientRect().top,
            segs: [...bar.children].map((x) => [x.className, x.getBoundingClientRect().width / bw]) }
        })
        const gaps = rows.slice(1).map((r, i) => Math.round(r.top - rows[i].top))
        const legend = [...document.querySelectorAll('.t-progress .state-counts > span')].map((x) => Math.round(x.getBoundingClientRect().top))
        // Today: ring and figures centred in the body, the body in the tile's height below its head
        const body = document.querySelector('.today-body').getBoundingClientRect(), ring = document.querySelector('.today-body .progress-ring').getBoundingClientRect()
        const main = document.querySelector('.today-main').getBoundingClientRect()
        const mid = (r) => r.top + r.height / 2
        return { tops: Math.round(today[0] - prog[0]), heights: today[1] - prog[1], widths: Math.round(today[2] - prog[2]), streakTile: !!document.querySelector('.t-streak'),
          rows, gaps, legendRows: new Set(legend).size, centred: [Math.round(mid(ring) - mid(body)), Math.round(mid(main) - mid(body))] }
      })
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    const kindsOk = (r) => {
      const byLabel = { Characters: 'characters', Words: 'words', Guests: 'guests', Places: 'places', Objects: 'objects' }
      const expected = Object.entries(byLabel).filter(([, k]) => sidebarCounts[k] > 0).map(([l]) => l)
      return JSON.stringify(r.rows.map((x) => x.label)) === JSON.stringify(expected) && r.rows.every((x) => x.total === sidebarCounts[byLabel[x.label]])
    }
    step('Today 6 | Progress 6 at 1280 and 1440 px: one top, one height (within 1 px), the same width; no Streak tile; Today\'s ring and figures centred; Progress: a row per kind with items, totals as the sidebar\'s, rows evenly spread, the legend in one row',
      Object.values(row1).every((r) => r.tops === 0 && Math.abs(r.heights) <= 1 && Math.abs(r.widths) <= 1 && !r.streakTile && kindsOk(r) &&
        r.gaps.every((g) => Math.abs(g - r.gaps[0]) <= 1) && r.legendRows === 1 && r.centred.every((c) => Math.abs(c) <= 1)),
      JSON.stringify(Object.fromEntries(Object.entries(row1).map(([w, r]) => [w, { ...r, rows: r.rows.map((x) => [x.label, x.total, x.segs.map(([c, f]) => `${c} ${f.toFixed(3)}`).join(' ')]) }]))))
    // the segments match the counts of the dashboard's progress
    const progress = (await get('/api/dashboard')).progress.filter((p) => p.total > 0)
    const segsOk = row1[1440].rows.every((x, i) => {
      const p = progress[i], want = ['learning', 'review', 'mastered'].filter((st) => p[st] > 0).map((st) => [`w-${st}`, p[st] / p.total])
      return x.segs.length === want.length && x.segs.every(([c, f], j) => c === want[j][0] && Math.abs(f - want[j][1]) < 0.02)
    })
    await page.hover('.t-progress .state-bar > span').catch(() => {})
    const progTip = await page.locator('#progress-tip').textContent({ timeout: 2000 }).catch(() => null)
    step('Progress: every segment as wide as its share of the kind, a tooltip on hover ("Characters: n in review")',
      segsOk && (progress.every((p) => p.learning + p.review + p.mastered === 0) || /^[A-Z][a-z]+: \d+ (learning|in review|mastered)$/.test(progTip ?? '')),
      JSON.stringify({ segsOk, progTip }))
    await page.mouse.move(0, 0)
    // Today: the reviews done in the ring, one due number (no overdue or later today text on the page), "Review all
    // due" on one line; the streak in Activity's header; Progress: no headline
    const r1 = await page.evaluate(() => ({
      inside: document.querySelector('.progress-ring-inside').textContent,
      warn: !!document.querySelector('.t-today .warn-text'), line: document.querySelector('.today-line')?.textContent ?? null,
      words: /overdue|later today/i.test(document.querySelector('.page.dash').innerText),
      headline: !!document.querySelector('.t-progress .big-number'),
      button: [document.querySelector('.review-all').innerText.replace(/\s+/g, ' ').trim(), Math.round(document.querySelector('.review-all').getBoundingClientRect().height - parseFloat(getComputedStyle(document.querySelector('.review-all')).paddingTop) * 2), Math.round(document.querySelector('.review-all-long').getBoundingClientRect().height)],
      streak: document.querySelector('.t-activity .tile-head .streak-line')?.textContent ?? null,
    }))
    step('Today: "n done" in the ring, no warning colour, no "reviews done" line, no "overdue" or "later today" on the page; "Review all due" with its Enter cap on one line; Activity\'s header: "n-day streak"; Progress: no headline',
      /^\d+done$/.test(r1.inside) && !r1.warn && !/done|No reviews/.test(r1.line ?? '') && !r1.words && !r1.headline &&
      r1.button[0] === 'Review all due Enter' && r1.button[1] <= r1.button[2] + 4 && /^\d+-day streak(longest \d+)?$/.test(r1.streak ?? ''), JSON.stringify(r1))

    // Words: by the levels of the mosaic's page, each column with its own even row spacing; cells of one width;
    // a word and a missing character open the panel; no word is cut off
    const allWords = await get('/api/content/words')
    const wc = await page.evaluate(() => {
      const r = (q) => document.querySelector(q).getBoundingClientRect()
      const rows = [...document.querySelectorAll('.next-words li')].filter((li) => li.offsetHeight > 0)
      const spacing = (q) => { const rs = [...document.querySelectorAll(q)].map((x) => x.getBoundingClientRect()); return [...new Set(rs.slice(1).map((b, i) => Math.round(b.top - rs[i].bottom)))] }
      const pairs = [...document.querySelectorAll('.mosaic-level')].map((m) => {
        const w = document.querySelector(`.word-level[data-level="${m.dataset.level}"]`)
        const a = m.getBoundingClientRect(), b = w?.getBoundingClientRect()
        return [m.dataset.level, b ? Math.round(b.top - a.top) : null, b ? Math.round(b.height - a.height) : null,
          w ? (w.querySelector('.word-none')?.textContent ?? [...w.querySelectorAll('.wcell')].map((c) => c.textContent).join(' ')) : null]
      })
      const cells = [...document.querySelectorAll('.wcell')]
      return { counts: !!document.querySelector('.word-counts') || /Learned|Ready \d|All words unlocked/.test(document.querySelector('.wall-words').textContent),
        pairs, even: [spacing('.mosaic-level'), spacing('.word-level')], wordRows: document.querySelectorAll('.word-level').length, widths: [...new Set(cells.map((c) => Math.round(c.getBoundingClientRect().width)))],
        fit: cells.every((c) => c.scrollWidth <= c.clientWidth + 1), cls: cells.map((c) => [c.textContent, c.className.match(/w-(\w+)/)[1]]),
        dashed: [...document.querySelectorAll('.wcell.w-locked')].every((b) => getComputedStyle(b).borderTopStyle === 'dashed'), all: document.querySelectorAll('.next-words li').length, shown: rows.length,
        needs: [...document.querySelectorAll('.next-words li')].map((li) => li.querySelectorAll('.need-chip').length), fits: Math.round(r('.wall-words').height - r('.wall-chars').height),
        inside: rows.every((li) => li.getBoundingClientRect().bottom <= r('.wall-words').bottom + 1) }
    })
    const want = Object.fromEntries(allWords.map((w) => [w.text, w.status === 'suspended' ? 'new' : w.status]))
    const pageLevels = wc.pairs.map((p) => Number(p[0]))
    const onPage = allWords.filter((w) => pageLevels.includes(w.level)).map((w) => w.text).sort()
    step('the Words column: no counts; a row per level of the mosaic\'s page, "–" for a level without words; each column\'s rows evenly spaced, not synced with the other\'s; cells of one width on their status (locked dashed); at most 3 locked words, fewest missing characters first, none cut off',
      !wc.counts && wc.wordRows === wc.pairs.length && wc.pairs.every((p) => p[3]) && wc.even.every((e) => e.length <= 1) && wc.widths.length <= 1 && wc.fit &&
      wc.cls.map((c) => c[0]).sort().join() === onPage.join() && wc.cls.every(([t, c]) => want[t] === c) && wc.dashed &&
      wc.all <= 3 && wc.shown === wc.all && wc.needs.every((n, i) => n > 0 && (i === 0 || n >= wc.needs[i - 1])) && wc.fits === 0 && wc.inside, JSON.stringify(wc))
    if (wc.shown) {
      await page.locator('.next-word').first().click()
      await page.waitForSelector('aside.peek .peek-card')
      await page.keyboard.press('Escape')
    }

    // the peek panel: the level chip, Edit and Close 32 px; the buttons' bottom on the stroke box's bottom
    await go(page, '#/library/characters?group=none')
    await page.locator(H1).click()
    await page.keyboard.press('j')
    await page.keyboard.press('Enter')
    await page.waitForSelector('aside.peek .peek-actions')
    await pause(300)
    const pk = await page.evaluate(() => {
      const v = document.querySelector('.peek-visual').getBoundingClientRect()
      const a = document.querySelector('.peek-actions').getBoundingClientRect()
      const m = document.querySelector('.peek-main').getBoundingClientRect()
      const btns = [...document.querySelectorAll('.peek-actions .btn')].map((b) => Math.round(b.getBoundingClientRect().height))
      return { box: [Math.round(v.width), Math.round(v.height)], bottom: Math.round((a.bottom - v.bottom) * 10) / 10, top: Math.round(m.top - v.top),
        btns, bar: [...document.querySelectorAll('.peek-bar .peek-edit, .peek-bar .peek-close')].map((b) => Math.round(b.getBoundingClientRect().height)) }
    })
    const header = () => page.evaluate(() => {
      const bar = document.querySelector('.peek-bar').getBoundingClientRect()
      const edit = document.querySelector('.peek-bar .peek-edit').getBoundingClientRect()
      const close = document.querySelector('.peek-bar .peek-close').getBoundingClientRect()
      const lab = document.querySelector('.peek-level-label')
      const lr = lab?.getBoundingClientRect(), card = document.querySelector('.peek-card').getBoundingClientRect()
      const cs = lab && getComputedStyle(lab)
      return { editLeft: Math.round(edit.left - bar.left), closeRight: Math.round(bar.right - close.right), editFirst: edit.right < close.left,
        divider: getComputedStyle(document.querySelector('.peek-bar')).borderBottomWidth, chip: !!document.querySelector('.peek-bar .level-chip'),
        label: lab?.textContent, font: cs && `${cs.fontSize} ${cs.fontWeight}`, below: lr && Math.round(lr.top - bar.bottom), above: lr && Math.round(card.top - lr.bottom) }
    })
    const hc = await header()
    const headerOk = (h) => h.editFirst && h.editLeft <= 20 && h.closeRight <= 16 && h.divider === '1px' && !h.chip && /^Level \d+$/.test(h.label ?? '') &&
      h.font === '13px 600' && h.below > 0 && h.above === 12
    step('the peek card: a 160 px stroke box, the keyword level with its top, the button row\'s bottom on its bottom (±1 px); Edit and Close 32 px',
      pk.box.join() === '160,160' && Math.abs(pk.bottom) <= 1 && pk.top <= 1 && pk.btns.every((h) => h === pk.btns[0]) && pk.bar.join() === '32,32', JSON.stringify(pk))
    step('the character panel (v0.6.2): Edit on the left, Close on the right, a hairline; "Level n" (13 px, 600) between it and the card, 12 px above the card',
      headerOk(hc), JSON.stringify(hc))
    await page.keyboard.press('Escape')
    // the word panel: the same header, and a 160 px box like the stroke box with the hanzi centred
    await go(page, '#/library/words?group=none')
    await page.locator(H1).click()
    await page.keyboard.press('j')
    await page.keyboard.press('Enter')
    await page.waitForSelector('aside.peek .peek-word-box')
    await pause(300)
    const hw = await header()
    const wb = await page.evaluate(() => {
      const b = document.querySelector('.peek-word-box'), h = document.querySelector('.peek-word-big'), t = document.querySelector('.peek-text')
      const br = b.getBoundingClientRect(), hr = h.getBoundingClientRect(), cs = getComputedStyle(b)
      const stroke = getComputedStyle(document.documentElement)
      return { box: [Math.round(br.width), Math.round(br.height)], border: cs.borderTopWidth, radius: cs.borderTopLeftRadius,
        centred: Math.abs((hr.left + hr.right) / 2 - (br.left + br.right) / 2) <= 1 && Math.abs((hr.top + hr.bottom) / 2 - (br.top + br.bottom) / 2) <= 2,
        font: `${getComputedStyle(h).fontWeight}`, top: Math.round(document.querySelector('.peek-main').getBoundingClientRect().top - br.top),
        text: t.textContent, audio: !!t.querySelector('.peek-actions'), tile: stroke.getPropertyValue('--r-tile').trim() }
    })
    step('the word panel (v0.6.2): the same header; a 160 px box with the hanzi centred (700); meaning level with its top; no Audio without a recording',
      headerOk(hw) && wb.box.join() === '160,160' && wb.border === '1px' && wb.centred && wb.font === '700' && wb.top <= 1 && !wb.audio,
      `${JSON.stringify(hw)} ${JSON.stringify(wb)}`)
    await page.keyboard.press('Escape')

    // the Audio card of 好 (two readings and the recording): the readings and the recording rows of one grid
    const good = (await get('/api/content/characters')).find((c) => c.hanzi === '好')
    await go(page, `#/characters/${good.id}`)
    await page.waitForSelector('.audio-card .reading')
    await pause(300)
    const au = await page.evaluate(() => {
      const R = (e) => e.getBoundingClientRect()
      const r1 = (n) => Math.round(n * 10) / 10
      const card = document.querySelector('.audio-card'), cs = getComputedStyle(card), cb = R(card)
      const content = { left: cb.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), right: cb.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) }
      const readings = [...document.querySelectorAll('.audio-card .reading-list > .reading:not(.recording)')]
      const rows = readings.map((r) => {
        const box = R(r), rs = getComputedStyle(r), pad = parseFloat(rs.paddingLeft)
        const play = R(r.querySelector('.play')), py = R(r.querySelector('.reading-pinyin')), act = R(r.querySelector('.reading-box'))
        const g = r.querySelector('.reading-gloss'), gb = g && R(g)
        const clamped = g ? g.scrollHeight > g.clientHeight + 1 : false
        return {
          line1: Math.round(Math.max(...[play, py, act].map((b) => (b.top + b.bottom) / 2)) - Math.min(...[play, py, act].map((b) => (b.top + b.bottom) / 2))),
          under: g ? Math.round(gb.top - Math.max(play.bottom, act.bottom)) : null,
          across: g ? [Math.round(gb.left - (box.left + pad)), Math.round(box.right - pad - gb.right)] : null,
          lines: g ? Math.round(gb.height / parseFloat(getComputedStyle(g).lineHeight)) : 0,
          title: g ? (clamped ? g.title === g.textContent : !g.title) : true,
          playLeft: r1(play.left - content.left), pinyinLeft: r1(py.left), actRight: r1(act.right - content.right),
        }
      })
      const boxes = [...document.querySelectorAll('.audio-card .reading-box')].map((b) => { const x = R(b); return [Math.round(x.width), Math.round(x.height), Math.round((x.left + x.right) / 2)] })
      const accent = (() => { const p = document.createElement('span'); p.style.color = 'var(--accent)'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c })()
      const chosen = document.querySelector('.audio-card .reading.chosen')
      const rec = document.querySelector('.audio-card .reading.recording')
      const st = rec?.querySelector('.reading-state')
      const body = [...document.querySelector('.audio-card .audio-body').children]
      return { rows, boxes,
        chosen: chosen?.querySelector('.reading-chosen')?.textContent.trim(), chosenButton: !!chosen?.querySelector('button.reading-box'),
        ring: chosen ? getComputedStyle(chosen).boxShadow.includes(accent) && getComputedStyle(chosen).boxShadow.includes('inset') : false,
        rec: rec && { text: rec.textContent, play: !!rec.querySelector('.play'), playLeft: r1(R(rec.querySelector('.play, .play-room')).left - content.left),
          pinyinLeft: r1(R(rec.querySelector('.reading-pinyin')).left), state: st?.textContent, stateRight: r1(R(st).right - content.right),
          muted: getComputedStyle(st).color !== getComputedStyle(rec.querySelector('.reading-text')).color },
        lefts: body.filter((e) => !e.classList.contains('reading-list')).map((e) => r1(R(e).left - content.left)),
        gaps: body.slice(1).map((e, i) => r1(R(e).top - R(body[i]).bottom)) }
    })
    const centres = [...new Set(au.boxes.map((b) => b[2]))], sizes = [...new Set(au.boxes.map((b) => `${b[0]}x${b[1]}`))]
    const near = (v) => Math.abs(v) <= 1
    step('the Audio card: every block on the card\'s left content line, 12 px apart; the readings and the recording rows of one grid (play | pinyin | text | action), the action column ending on the right content edge; each reading two lines (the meaning under, up to 3 lines, whole in its title only when cut); Use and Chosen boxes of one size, Chosen not a button, its row outlined; the recording a row: play, "hǎo recording", its state muted in the action column, no comma',
      au.rows.length >= 2 && au.rows.every((r) => r.line1 <= 1 && (r.under === null || (r.under >= 0 && r.under <= 8)) && (!r.across || r.across.every(near)) &&
        r.lines <= 3 && r.title && near(r.playLeft) && near(r.actRight) && Math.abs(r.pinyinLeft - au.rows[0].pinyinLeft) <= 0.5) &&
      au.boxes.length >= 2 && centres.length === 1 && sizes.length === 1 && sizes[0].endsWith('x32') && au.chosen?.startsWith('Chosen') && !au.chosenButton && au.ring &&
      au.rec?.play && /recording/.test(au.rec.text) && !au.rec.text.includes(',') && near(au.rec.playLeft) && Math.abs(au.rec.pinyinLeft - au.rows[0].pinyinLeft) <= 0.5 &&
      /^(Attached|Added when you save)$/.test(au.rec.state) && near(au.rec.stateRight) && au.rec.muted &&
      au.lefts.every(near) && au.gaps.every((g) => Math.abs(g - 12) <= 1), JSON.stringify(au))

    // every form: 8 px from a field to its helper text
    const gaps = []
    const measure = async (where) => {
      const g = await page.evaluate(() => [...document.querySelectorAll('.field > .field-help')].map((h) => {
        const prev = h.previousElementSibling.getBoundingClientRect()
        return Math.round((h.getBoundingClientRect().top - prev.bottom) * 10) / 10
      }))
      gaps.push(...g.map((v) => `${where} ${v}`))
      return g
    }
    await measure('character editor')
    await go(page, '#/words/new')
    await measure('new word')
    const place = (await get('/api/content/places'))[0]
    await go(page, `#/places/${place.id}`)
    await measure('place page')
    await go(page, '#/characters/new')
    await page.locator('input[aria-label="Objects"], [role="combobox"][aria-label="Objects"]').first().fill('Zzz new object')
    await pause(200)
    await page.keyboard.press('ArrowDown')
    const create = page.getByRole('option', { name: /Create/ })
    if (await create.count()) { await create.first().click(); await page.waitForSelector('.modal'); await pause(200); await measure('create dialog'); await page.keyboard.press('Escape') }
    const bad = gaps.filter((g) => Math.abs(Number(g.split(' ').at(-1)) - 8) > 1)
    step('every form: 8 px between a field and its helper text, as between a field and its error (character editor, new word, place page, create dialog)',
      gaps.length >= 4 && bad.length === 0 && gaps.some((g) => g.startsWith('create dialog')), `${gaps.length} measured; ${bad.join('; ') || 'all 8'}`)

    // every checkbox: the box 12 px from its label, the label centred on the box
    await go(page, '#/settings')
    const checks = await page.evaluate(() => [...document.querySelectorAll('label.check')].map((l) => {
      const b = l.querySelector('input').getBoundingClientRect(), t = l.querySelector('.check-label').getBoundingClientRect()
      return [Math.round((t.left - b.right) * 10) / 10, Math.round(((t.top + t.bottom) / 2 - (b.top + b.bottom) / 2) * 10) / 10]
    }))
    step('every checkbox: the box 12 px from its label, the label centred on the box (Settings)',
      checks.length >= 2 && checks.every(([gap, mid]) => Math.abs(gap - 12) <= 1 && Math.abs(mid) <= 1), JSON.stringify(checks))

    // Settings: Save confirms in a toast, no green line under the form
    await page.getByRole('button', { name: 'Save settings' }).click()
    const saved = await page.waitForSelector('.toast-box', { timeout: 3000 }).then(() => page.evaluate(() => ({
      title: document.querySelector('.toast-title')?.textContent, detail: document.querySelector('.toast-detail')?.textContent,
      inline: [...document.querySelectorAll('main p.ok')].map((p) => p.textContent) })), () => null)
    step('Settings: Save confirms in a toast ("Settings saved", "They apply from the next answer"); no inline line',
      saved?.title === 'Settings saved' && saved.detail === 'They apply from the next answer' && saved.inline.length === 0, JSON.stringify(saved))

    // the session summary: one stats tile, five numbers in one row (three columns narrower); the ratings as one stacked
    // bar with a legend; the Incorrect section only when a card was rated Incorrect
    const sessions = (await get('/api/sessions')).filter((x) => x.reviewed > 0)
    const missed = sessions.find((x) => x.recalled < x.reviewed), clean = sessions.find((x) => x.recalled === x.reviewed)
    const summary = async (id) => {
      await go(page, `#/summary/${id}`)
      await page.waitForSelector('.summary-stats')
      await pause(200)
      return page.evaluate(() => {
        const stats = [...document.querySelectorAll('.summary-stats .summary-stat')].map((s) => s.getBoundingClientRect())
        const stack = document.querySelector('.rating-stack').getBoundingClientRect()
        const segs = [...document.querySelectorAll('.rating-stack > span')].map((s) => s.getBoundingClientRect().width)
        return { tiles: document.querySelectorAll('dl.summary-stats').length, stats: stats.length, tops: new Set(stats.map((r) => Math.round(r.top))).size,
          labelLines: [...document.querySelectorAll('.summary-stats dt')].map((d) => Math.round(d.getBoundingClientRect().height / parseFloat(getComputedStyle(d).lineHeight))), fill: Math.round(segs.reduce((a, b) => a + b, 0) - stack.width),
          legend: [...document.querySelectorAll('.rating-legend li')].map((l) => l.textContent), solid: document.querySelectorAll('.rb').length,
          incorrect: !!document.querySelector('.incorrect-block'), nice: /Nice/.test(document.body.textContent), back: !!document.querySelector('.button-row .btn.primary') }
      })
    }
    const sMissed = missed ? await summary(missed.id) : null
    await page.setViewportSize({ width: 700, height: 900 })
    await pause(300)
    const narrow = await page.evaluate(() => {
      const r = [...document.querySelectorAll('.summary-stats .summary-stat')].map((s) => s.getBoundingClientRect())
      return { rows: new Set(r.map((x) => Math.round(x.top))).size, widths: new Set(r.map((x) => Math.round(x.width))).size }
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    const sClean = clean ? await summary(clean.id) : null
    step('session summary: one stats tile, five numbers in a row, each label on one line (two rows of equal columns at 700 px); ratings as one stacked bar filling its track, a legend of four counts, no colour tiles; the Incorrect section only with a miss; Back to dashboard',
      !!sMissed && !!sClean && sMissed.tiles === 1 && sMissed.stats === 5 && sMissed.tops === 1 && sMissed.labelLines.every((n) => n === 1) && Math.abs(sMissed.fill) <= 1 &&
      sMissed.legend.length === 4 && sMissed.legend.every((l) => /^(Incorrect|Too hard|Good|Too easy) \d+$/.test(l)) && sMissed.solid === 0 && sMissed.incorrect &&
      !sClean.incorrect && !sClean.nice && sMissed.back && sClean.back && narrow.rows === 2 && narrow.widths === 1,
      JSON.stringify({ sMissed, sClean, narrow }))

    // New word, a word with several dictionary entries: the reading rows of the Audio card, without play
    await go(page, '#/library/words')
    await page.locator(H1).click()
    await page.keyboard.press('n')
    await page.waitForSelector('.modal')
    // 过来: guòlái, and guòlai whose meaning is a cross-reference ("see 過來|过来[guo4 lai2]")
    await page.locator('.modal input.word-input, .modal .word-input input').first().fill('过来')
    const rowsShown = await page.waitForSelector('.modal .dict-box .reading', { timeout: 5000 }).then(() => true, () => false)
    let dictRows = null
    if (rowsShown) {
      const use = page.locator('.modal .dict-box button.reading-box').first()
      if (await use.count()) await use.click()
      await pause(150)
      dictRows = await page.evaluate(() => {
        const R = (e) => e.getBoundingClientRect()
        const rows = [...document.querySelectorAll('.modal .dict-box .reading')]
        return { n: rows.length, primary: document.querySelectorAll('.modal .dict-box .btn.primary').length,
          chosen: rows.filter((r) => r.classList.contains('chosen')).length,
          glossLefts: [...new Set(rows.filter((r) => r.querySelector('.reading-gloss')).map((r) => Math.round(R(r.querySelector('.reading-gloss')).left)))],
          actRights: [...new Set(rows.map((r) => Math.round(R(r.querySelector('.reading-action')).right)))],
          glosses: rows.map((r) => r.querySelector('.reading-gloss')?.textContent ?? null) }
      })
    }
    await page.keyboard.press('Escape')
    await pause(150)
    if (await page.locator('.modal').count()) await page.keyboard.press('Escape') // "Discard?" → back, then close
    step('New word: dictionary entries as reading rows (pinyin, Use or Chosen on the right, the meaning under and aligned across rows), the chosen one outlined, no filled button, a cross-reference read as "See guòlái"',
      rowsShown && dictRows.n >= 2 && dictRows.primary === 0 && dictRows.chosen === 1 && dictRows.glossLefts.length === 1 && dictRows.actRights.length === 1 &&
      dictRows.glosses.every((g) => g && !/[|[\]]/.test(g)) && dictRows.glosses.includes('See guòlái'),
      JSON.stringify(dictRows))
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
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el)
      return { top: r.top + parseFloat(cs.borderTopWidth), left: r.left + parseFloat(cs.borderLeftWidth),
        right: r.right - parseFloat(cs.borderRightWidth), bottom: r.bottom - parseFloat(cs.borderBottomWidth) }
    }
    window.__pads = (el) => { const cs = getComputedStyle(el); return [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat) }
    window.__textLeft = (el) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() ? 1 : 3) })
      const n = w.nextNode(); if (!n) return NaN
      const range = document.createRange(); range.selectNodeContents(n); return range.getBoundingClientRect().left
    }
  }
  try {
    // Dashboard: 32 px above the header, 24 px to the tiles, tiles 24 px apart both ways, 24 px padding on every side
    await go(page, '#/')
    await page.evaluate(helpers)
    const dash = await page.evaluate(() => {
      const pg = __r(document.querySelector('main .page')), head = __r(document.querySelector('.dash-head'))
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
      const pg = __r(document.querySelector('main .page')), head = __r(document.querySelector('.lib-head'))
      const bar = __r(document.querySelector('.list-toolbar')), gl = __r(document.querySelector('.glist'))
      const rows = [...document.querySelectorAll('.glist-row')].slice(0, 3).map(__r)
      const toggle = document.querySelector('.glist-toggle'), row = document.querySelector('.glist-row')
      return {
        'page top to header': [head.top - pg.top, 32],
        'header to toolbar': [bar.top - head.bottom, 24],
        'toolbar to list': [gl.top - bar.bottom, 12],
        'row pitch': [rows[1].top - rows[0].top, 40],
        'row text under the group title': [__textLeft(row) - __textLeft(toggle), 0],
      }
    })
    check('Characters: header 32 px down, 24 px to the toolbar, 12 px to the list, 40 px rows aligned with the group title', list)

    // a dialog: 24 px padding, 4 px from label to control, 12 px between fields
    await go(page, '#/library/guests')
    await page.keyboard.press('n')
    await page.waitForSelector('.modal .field')
    await pause(300)
    await page.evaluate(helpers)
    const dlg = await page.evaluate(() => {
      const body = document.querySelector('.modal-body'), head = document.querySelector('.modal-head')
      const fields = [...body.querySelectorAll('.field')].filter((f) => f.offsetParent)
      const f0 = fields[0], label = f0.querySelector('.field-label'), control = label.nextElementSibling
      const hp = __pads(head), bp = __pads(body), fp = __pads(document.querySelector('.modal-foot'))
      return {
        'header padding': [hp.every((v) => v === hp[0]) ? hp[0] : -1, 24],
        'body padding': [bp.every((v) => v === bp[0]) ? bp[0] : -1, 24],
        'footer padding left and right': [fp[1] === fp[3] ? fp[1] : -1, 24],
        'body to first field': [__r(f0).top - __r(body).top, 24],
        'label to control': [__r(control).top - __r(label).bottom, 4],
        'field to the field under it': [__r(fields.find((f) => __r(f).top >= __r(f0).bottom)).top - __r(f0).bottom, 12],
        'field beside field': [__r(fields[1]).left - __r(f0).right, 16],
        'title and body share a left edge': [__r(head.querySelector('h2')).left - __r(f0).left, 0],
      }
    })
    check('a create dialog: 24 px padding, 4 px label to control, 12 px between fields', dlg)
    await page.keyboard.press('Escape')

    // New character: the page header, then cards with 24 px padding, 16 px between field groups
    await go(page, '#/characters/new')
    await page.waitForSelector('.editor-grid .form-section')
    await page.evaluate(helpers)
    const form = await page.evaluate(() => {
      const pg = __r(document.querySelector('main .page')), hd = document.querySelector('.edit-head')
      const back = __r(hd.querySelector('.back')), h1 = __r(hd.querySelector('h1'))
      const card = document.querySelector('.editor-grid .form-section'), kids = [...card.children].filter((c) => c.offsetParent)
      const field = card.querySelector('.field'), label = field.querySelector('.field-label'), control = label.nextElementSibling
      const cp = __pads(card)
      return {
        'page top to back link': [back.top - pg.top, 32],
        'back link to title': [h1.top - back.bottom, 8],
        'header to first card': [__r(card).top - __r(hd).bottom, 24],
        'card padding, all sides': [cp.every((v) => v === cp[0]) ? cp[0] : -1, 24],
        'card top to heading': [__r(kids[0]).top - __inner(card).top, 24],
        'heading to first field group': [__r(kids[1]).top - __r(kids[0]).bottom, 16],
        'field group to field group': [__r(kids[2]).top - __r(kids[1]).bottom, 16],
        'label to control': [__r(control).top - __r(label).bottom, 4],
      }
    })
    check('New character: back link 32 px down, title 8 px under it, cards 24 px under the header with 24 px padding, groups 16 px apart, 4 px label to control', form)
  } finally {
    await context.close()
  }
}

// ------------------------------------------------------------------ v0.6.2: page headers and the lists
/** Every Due cell: the full date with its year (format.ts formatDue), or a dash for a new card. */
const DUE = /^(—|\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4})$/
async function v062(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const shot = (name) => page.screenshot({ path: join(out, `v062-${name}.png`) })
  try {
    // New character: 32 px to the back link, 8 px to the title, 24 px to the first card
    const head = () => page.evaluate(() => {
      const main = document.querySelector('main .page').getBoundingClientRect()
      const back = document.querySelector('.edit-head .back, .page-band .back').getBoundingClientRect()
      const h1 = document.querySelector('.edit-head h1, .page-band h1').getBoundingClientRect()
      const hd = document.querySelector('.edit-head, .page-band')
      const next = hd.nextElementSibling.getBoundingClientRect()
      return { top: Math.round(back.top - main.top), backToTitle: Math.round(h1.top - back.bottom), toCard: Math.round(next.top - hd.getBoundingClientRect().bottom),
        bottomPad: getComputedStyle(document.querySelector('main .page')).paddingBottom }
    })
    await go(page, '#/characters/new')
    await page.waitForSelector('.editor-grid')
    const nc = await head()
    step('New character: the back link 32 px down, the title 8 px under it, the first card 24 px under the title, at least 48 px under the last section',
      nc.top === 32 && nc.backToTitle === 8 && nc.toCard === 24 && parseFloat(nc.bottomPad) >= 48, JSON.stringify(nc))
    // the auto-filled note in plain words, not italic
    await page.fill('input.hanzi-input', '湖') // not in the demo content: the dictionary fills it in
    await page.waitForSelector('.auto-hint')
    await pause(300)
    const note = await page.evaluate(() => { const n = document.querySelector('.auto-hint'); return { text: n.textContent, style: getComputedStyle(n).fontStyle } })
    const nw = await (async () => { await go(page, '#/words/new'); await page.waitForSelector('.edit-head'); return head() })()
    const wordForm = await page.evaluate(() => ({ order: [...document.querySelectorAll('.field-label')].some((l) => /order/i.test(l.textContent)),
      level: Math.round(document.querySelector('input.level-input').getBoundingClientRect().width) }))
    step('the auto-filled note names the fields in plain words, not italic; New word has the same header, no "Order in level", an 80 px Level',
      /^(\w[\w ,]*) (was|were) filled in automatically\. Check (it|them) before saving\.$/.test(note.text) && note.style === 'normal' &&
      nw.top === 32 && nw.backToTitle === 8 && nw.toCard === 24 && !wordForm.order && wordForm.level === 80, `${JSON.stringify(note)} ${JSON.stringify(nw)} ${JSON.stringify(wordForm)}`)

    // Objects and Guests: a Due column before Status
    const due = {}
    for (const [name, path] of [['objects', '#/library/objects?group=none'], ['guests', '#/library/guests?group=none']]) {
      await go(page, path)
      await page.waitForSelector('.glist-row')
      due[name] = await page.evaluate((re) => {
        const DUE = new RegExp(re)
        const heads = [...document.querySelectorAll('.glist-colhead > span')].map((h) => h.textContent)
        const cells = [...document.querySelectorAll('.glist-row .cell-due')].map((c) => c.textContent)
        return { heads, before: heads.indexOf('Due') === heads.indexOf('Status') - 1, cells: [...new Set(cells)].slice(0, 6),
          ok: cells.length > 0 && cells.every((c) => DUE.test(c)) }
      }, DUE.source)
    }
    step('Objects and Guests: a Due column right before Status',
      due.objects.before && due.guests.before && due.objects.ok && due.guests.ok, JSON.stringify(due))

    // Places (round 2): Status and Due back as columns; every Due cell of every list in one format, with the year
    const lists = {}
    for (const lib of ['words', 'guests', 'places', 'objects']) {
      await go(page, `#/library/${lib}?group=none`)
      await page.waitForSelector('.glist-row')
      lists[lib] = await page.evaluate(() => {
        const heads = [...document.querySelectorAll('.glist-colhead > span')].map((h) => h.textContent)
        const cells = [...document.querySelectorAll('.glist-row .cell-due')]
        return { heads: heads.slice(-3), cells: [...new Set(cells.map((c) => c.textContent))].slice(0, 4), all: cells.map((c) => c.textContent),
          wraps: cells.filter((c) => c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().height > 24).length,
          chips: document.querySelectorAll('.glist-row .cell-status .st-chip').length, pop: !!document.querySelector('.row-anchor, .row-status') }
      })
    }
    // the widest date fits its column on one line
    const fits = await page.evaluate(() => {
      const cell = document.querySelector('.glist-row .cell-due'), was = cell.textContent
      cell.textContent = '30 September 2026'
      const ok = cell.scrollWidth <= cell.clientWidth + 1 && cell.getBoundingClientRect().right <= cell.nextElementSibling.getBoundingClientRect().left
      cell.textContent = was; return ok
    })
    step('Places shows Status and Due columns (no popover); every Due cell in Words, Guests, Places and Objects is "27 December 2026" or "—", on one line; "30 September 2026" fits',
      lists.places.heads.join() === 'Spot 5,Due,Status' && lists.places.chips > 2 && !lists.places.pop &&
      Object.values(lists).every((l) => l.all.length > 0 && l.all.every((c) => DUE.test(c)) && l.wraps === 0) && fits,
      `${JSON.stringify(Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, { heads: v.heads, cells: v.cells, wraps: v.wraps, chips: v.chips }])))}; fits ${fits}`)

    // the toolbar count: none without a search or filter, "n of total" with one
    await go(page, '#/library/characters')
    await page.waitForSelector('.glist-row')
    const noCount = await page.evaluate(() => !document.querySelector('.toolbar-count'))
    await page.locator('.toolbar-search input').fill('好')
    await pause(250)
    const count = await page.evaluate(() => { const c = document.querySelector('.toolbar-count'); return c && { text: c.textContent, live: c.closest('[aria-live]')?.getAttribute('aria-live'), nums: getComputedStyle(c).fontVariantNumeric } })
    step('the toolbar count: absent with no search and no filter; "n of total" (muted, tabular, polite) while searching',
      noCount && /^\d+ of \d+ characters?$/.test(count?.text ?? '') && count.live === 'polite' && count.nums.includes('tabular-nums'), `${noCount} ${JSON.stringify(count)}`)

    // Hardest characters: no item has a bottom border
    await go(page, '#/')
    const hardest = await page.evaluate(() => [...document.querySelectorAll('.t-hardest li')].map((li) => getComputedStyle(li).borderBottomWidth))
    step('Hardest characters: no item has a bottom border (the grid gap only)', hardest.length > 0 && hardest.every((w) => w === '0px'), JSON.stringify(hardest))

    // 7. the panels' Status table: State, Due, Interval; nothing wraps at 420 px
    const table = async () => page.evaluate(() => {
      const t = document.querySelector('aside.peek .peek-table')
      if (!t) return null
      const cells = [...t.querySelectorAll('th, td')]
      return { width: Math.round(document.querySelector('aside.peek').getBoundingClientRect().width),
        heads: [...t.querySelectorAll('thead th')].map((h) => h.textContent),
        cut: cells.filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent),
        lines: [...new Set([...t.querySelectorAll('tbody tr')].map((r) => Math.round(r.getBoundingClientRect().height)))],
        due: [...t.querySelectorAll('tbody td:nth-child(3)')].map((c) => c.textContent).filter(Boolean),
        interval: [...t.querySelectorAll('tbody td:nth-child(4)')].map((c) => getComputedStyle(c).textAlign) }
    })
    const panels = {}
    for (const [lib, sel] of [['characters', 'aside.peek .peek-table'], ['words', 'aside.peek .peek-table']]) {
      await go(page, `#/library/${lib}?group=none&sort=${lib === 'words' ? 'due' : 'status'}&dir=desc`)
      await page.locator(H1).click()
      await page.keyboard.press('j')
      await page.keyboard.press('Enter')
      await page.waitForSelector(sel)
      await pause(300)
      panels[lib] = await table()
      // the widest date still fits
      panels[lib].fits = await page.evaluate(() => {
        const c = document.querySelector('aside.peek .peek-table tbody td:nth-child(3)'); const was = c.textContent
        c.textContent = '30 September 2026'; const ok = c.scrollWidth <= c.clientWidth + 1; c.textContent = was; return ok
      })
      await page.keyboard.press('Escape')
    }
    step('the panels\' Status table (v0.6.2): no Ease; State, Due, Interval (right-aligned) at 420 px with nothing cut or wrapped, "30 September 2026" fits; Due with the year',
      Object.values(panels).every((t) => t && t.width === 420 && t.heads.join() === 'Card,State,Due,Interval' && t.cut.length === 0 && t.lines.every((h) => h <= 42) &&
        t.fits && t.interval.every((a) => a === 'right') && t.due.every((d) => DUE.test(d))), JSON.stringify(panels))

    // 6 and 8. New at the right end of the toolbar with its key cap; N opens the create dialog
    const news = {}
    const NEW = {
      words: { first: 'Word', items: [{ Word: '飞鱼', Pinyin: 'fēiyú', Meaning: 'Flying fish', Level: '1' }, { Word: '鱼飞', Pinyin: 'yúfēi', Meaning: 'Fish fly', Level: '1' }], sticky: ['Level'] },
      guests: { first: 'Initial', items: [{ Initial: 'q1-', Name: 'Guest one', Category: 'male', Level: '1' }, { Initial: 'q2-', Name: 'Guest two', Category: 'male', Level: '1' }], sticky: ['Category', 'Level'] },
      places: { first: 'Final', items: [{ Final: '-q1', Name: 'Place one', 'Spot 1': 'Gate', 'Spot 5': 'Roof', Level: '1' }, { Final: '-q2', Name: 'Place two', 'Spot 1': 'Door', 'Spot 5': 'Attic', Level: '1' }], sticky: ['Level'] },
      objects: { first: 'Glyph', items: [{ Glyph: '飞', Meaning: 'Fly', Level: '1' }, { Glyph: '鱼', Meaning: 'Fish', Level: '1' }], sticky: ['Level'] },
    }
    for (const lib of ['characters', 'words', 'guests', 'places', 'objects']) {
      await go(page, `#/library/${lib}`)
      await page.waitForSelector('.glist-row')
      const ids = new Set((await get(`/api/content/${lib}`)).map((x) => x.id))
      news[lib] = await page.evaluate(() => {
        const mid = (e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2 }
        const search = document.querySelector('.toolbar-search input'), btn = document.querySelector('.toolbar-actions .toolbar-new')
        const row = document.querySelector('.toolbar-row').getBoundingClientRect()
        return { dy: Math.round((mid(btn) - mid(search)) * 10) / 10, h: Math.round(btn.getBoundingClientRect().height), kbd: btn.lastElementChild?.matches('kbd') && btn.lastElementChild.textContent,
          right: Math.round(row.right - document.querySelector('.toolbar-actions').getBoundingClientRect().right), inHead: !!document.querySelector('.lib-head .btn'),
          inputs: document.querySelectorAll('.page form, .page input:not([type=search]):not([type=checkbox]):not([type=file]), .page .select-btn').length }
      })
      await page.locator('.toolbar-new').hover()
      await pause(150)
      news[lib].tip = await page.locator('.float-tip').count()
      if (lib === 'characters') continue
      const want = NEW[lib]
      const n = news[lib]
      const control = (label) => page.locator('.modal').getByLabel(new RegExp(`^${label}( optional)?$`))
      const fill = async (values) => { for (const [label, v] of Object.entries(values)) { if (label === 'Category') { await control(label).click(); await page.locator(`.select-option[data-value="${v}"]`).click() } else await control(label).fill(v) } }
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
      n.shake = await page.evaluate(() => new Promise((done) => {
        const first = document.querySelector('.modal [aria-invalid="true"]')?.closest('.field')
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
        let most = 0
        const t0 = performance.now()
        const loop = () => {
          const m = first ? new DOMMatrix(getComputedStyle(first).transform) : null
          most = Math.max(most, Math.abs(m?.m41 ?? 0))
          if (performance.now() - t0 < 450) requestAnimationFrame(loop)
          else done({ reduce, most: Math.round(most * 10) / 10, rest: m ? Math.abs(m.m41) : -1,
            focus: document.activeElement === document.querySelector('.modal [aria-invalid="true"]') })
        }
        requestAnimationFrame(loop)
      }))
      n.errors = await page.locator('.modal .field-error').allTextContents()
      // 8 px from a field to its error; under a row of a narrow field and the next, from the taller of the two
      n.errGaps = await page.evaluate(() => [...document.querySelectorAll('.modal .field-error')].map((e) => {
        const row = e.classList.contains('field-row-error')
        const above = row ? [e.previousElementSibling, e.previousElementSibling.previousElementSibling] : [e.previousElementSibling]
        const bottom = Math.max(...above.map((x) => x.getBoundingClientRect().bottom))
        return [row ? 'row' : 'field', Math.round((e.getBoundingClientRect().top - bottom) * 10) / 10]
      }))
      await fill(want.items[0])
      await page.keyboard.press('Control+Shift+Enter')
      // its own toast: the previous page's may still be up
      const toast = `${want.items[0][want.first]} added`
      n.toast = await page.waitForFunction((t) => [...document.querySelectorAll('.toast-title')].map((e) => e.textContent).find((x) => x === t), toast, { timeout: 5000 })
        .then((h) => h.jsonValue(), () => 'none')
      n.after = {}
      for (const label of Object.keys(want.items[0])) n.after[label] = await control(label).evaluate((e) => e.value)
      n.again = await focused()
      await fill(want.items[1])
      await page.keyboard.press('Control+Enter')
      await page.waitForSelector('.glist-row.is-new')
      n.row = await page.evaluate(() => {
        const r = document.querySelector('.glist-row.is-new'), b = r.getBoundingClientRect()
        return { text: r.textContent, inView: b.top >= 0 && b.bottom <= innerHeight, anim: getComputedStyle(r).animationName + ' ' + getComputedStyle(r).animationDuration }
      })
      await page.waitForSelector('.modal', { state: 'detached' })
      const added = (await get(`/api/content/${lib}`)).filter((x) => !ids.has(x.id))
      n.added = added.length
      if (lib === 'places') n.spots = added.map((x) => x.spots.map((sp) => sp.name))
      if (lib === 'objects') await page.waitForFunction(() => [...document.querySelectorAll('.glist-row')].filter((r) => /Fly|Fish/.test(r.textContent) && r.querySelector('.media-on')).length === 2, null, { timeout: 30000 })
      for (const x of added) await call('DELETE', `/api/content/${lib}/${x.id}`)
      n.ok = /^New (word|guest|place|object)$/.test(n.title) && n.focus && n.inlineRow === 0 && n.errors.length > 0 && n.errors.every((e) => / (is|are) required$/.test(e)) &&
        n.errGaps.every(([, g]) => Math.abs(g - 8) <= 1) && (lib !== 'guests' || n.errGaps.some(([k]) => k === 'row')) &&
        n.shake.focus && (n.shake.reduce ? n.shake.most === 0 : n.shake.most >= 2 && n.shake.most <= 4.5) && n.shake.rest < 0.5 &&
        n.toast === `${want.items[0][want.first]} added` && n.again && Object.entries(n.after).every(([k, v]) => v === (want.sticky.includes(k) ? want.items[0][k] : '')) &&
        n.row.text.includes(want.items[1][want.first]) && n.row.inView && n.row.anim === 'row-new 0.3s' && n.added === 2 &&
        (lib !== 'places' || JSON.stringify(n.spots.map((x) => [x[0], x[4]]).sort()) === JSON.stringify([['Door', 'Attic'], ['Gate', 'Roof']]))
    }
    // 12 and 13. the dialogs' layout, the themed select and the keyboard
    const layout = () => page.evaluate(() => {
      const r1 = (n) => Math.round(n * 10) / 10
      const baseline = (el) => {
        const p = document.createElement('span'); p.style.cssText = 'display:inline-block;width:0;height:0'
        el.append(p); const y = p.getBoundingClientRect().bottom; p.remove(); return r1(y)
      }
      const box = (sel) => { const e = document.querySelector(`.modal ${sel}`)?.getBoundingClientRect(); return e && { left: r1(e.left), right: r1(e.right), top: r1(e.top), bottom: r1(e.bottom), w: r1(e.width) } }
      const label = (k) => baseline(document.querySelector(`.modal .field-${k} > .field-label`))
      return { level: box('.field-level input'), notes: box('.field-notes textarea'), labels: [label('level'), label('notes')],
        visual: box('.dialog-visual-box'), fields: box('.item-dialog-fields'), first: box('.item-dialog-fields > :first-child input'), second: box('.item-dialog-fields > :nth-child(2) input'),
        category: box('.field-category .select-btn'), levelHints: document.querySelector('.modal .field-level .field-help') !== null, auto: document.querySelector('.modal .field-level input').placeholder }
    })
    const sameRow = (l) => Math.abs(l.level.bottom - l.notes.bottom) <= 1 && Math.abs(l.level.top - l.notes.top) <= 1 && Math.abs(l.labels[0] - l.labels[1]) <= 1 && l.level.w === 80 &&
      l.notes.left === l.level.right + 16 && !l.levelHints && l.auto === 'Auto'
    const rows = {}
    for (const lib of ['guests', 'places', 'objects']) {
      await go(page, `#/library/${lib}`)
      await page.waitForSelector('.glist-row')
      await page.locator(H1).click()
      await page.keyboard.press('n')
      await page.waitForSelector('.modal')
      await pause(250)
      rows[lib] = { create: await layout() }
      await shot(`new-${lib}`)
      const notes = page.locator('.modal .field-notes textarea')
      await notes.fill(Array(4).fill('line').join('\n'))
      const four = await notes.evaluate((e) => e.offsetHeight)
      await notes.fill(Array(20).fill('line').join('\n'))
      rows[lib].grows = await notes.evaluate((e, h) => [h, e.offsetHeight, Math.round((e.clientHeight - 19) / parseFloat(getComputedStyle(e).lineHeight) * 10) / 10], four)
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Discard' }).click()
      await page.waitForSelector('.modal', { state: 'detached' })
      if (lib === 'places') continue // a place is edited on its own page
      // editing: one with no notes (an object that is not also a character: those get a line offering the link)
      const hanzi = lib === 'objects' ? (await get('/api/content/characters')).map((c) => c.hanzi) : []
      const glyphs = lib === 'objects' ? await page.locator('.glist-row .cell-hanzi').allTextContents() : []
      await page.locator('.glist-row').nth(Math.max(0, glyphs.findIndex((g) => !hanzi.includes(g)))).click()
      await page.waitForSelector('.modal .used-section, .modal .item-dialog')
      await pause(300)
      await page.locator('.modal .field-notes textarea').fill('')
      rows[lib].edit = await layout()
      await shot(`edit-${lib}`)
      await page.keyboard.press('Escape')
      await page.waitForSelector('.modal', { state: 'detached' })
    }
    const o = rows.objects.create
    step('the dialogs (v0.6.2): Level (80 px, "Auto" when empty, no helper text) and Notes share a row in guests, places and objects, new and edited: labels on one baseline, bottoms equal with empty notes; Notes grows to 6 lines; an object has its strokes in a 200 px column beside both rows; Category spans the guest\'s columns',
      Object.values(rows).every((r) => sameRow(r.create) && (!r.edit || sameRow(r.edit)) && r.grows[0] > 80 && r.grows[1] > r.grows[0] && Math.abs(r.grows[2] - 6) <= 0.2) &&
      [rows.objects.create, rows.objects.edit].every((l) => l.visual.w === 200 && l.visual.right === l.fields.right && l.visual.top <= l.first.top && Math.abs(l.visual.bottom - l.notes.bottom) <= 4) &&
      o.first.w === 80 && o.second.left === o.notes.left && rows.guests.create.category.w === rows.guests.create.fields.w, JSON.stringify(rows))

    // New guest by keyboard only; the focus ring on every footer button; Esc closes the list first
    await go(page, '#/library/guests')
    await page.waitForSelector('.glist-row')
    await page.locator(H1).click()
    await page.keyboard.press('n')
    await page.waitForSelector('.modal')
    const at = () => page.evaluate(() => {
      const e = document.activeElement, cs = getComputedStyle(e)
      return { name: e.labels?.[0]?.textContent ?? e.firstChild?.textContent?.trim() ?? e.ariaLabel, ring: `${cs.outlineStyle} ${cs.outlineWidth}` }
    })
    const kb = { order: [], rings: [] }
    await page.keyboard.type('kb-'); await page.keyboard.press('Tab'); await page.keyboard.type('Keyboard guest'); await page.keyboard.press('Tab')
    kb.category = (await at()).name
    await page.keyboard.press('Enter')
    await page.waitForSelector('.select-pop')
    await pause(200)
    // measured once the opening has settled (two frames with the same box; a busy machine runs late)
    await page.waitForFunction(() => new Promise((ok) => {
      const box = () => JSON.stringify(document.querySelector('.select-pop')?.getBoundingClientRect())
      const a = box(); requestAnimationFrame(() => requestAnimationFrame(() => ok(a === box())))
    }), null, { timeout: 3000 }).catch(() => {})
    await shot('category-open')
    kb.pop = await page.evaluate(() => {
      const p = document.querySelector('.select-pop'), btn = document.querySelector('.field-category .select-btn'), b = btn.getBoundingClientRect(), r = p.getBoundingClientRect()
      return { width: p.offsetWidth - btn.offsetWidth, under: Math.round(r.top - b.bottom), anim: p.classList.contains('pop-anim'), options: [...p.querySelectorAll('[role=option]')].map((x) => x.textContent) }
    })
    await page.keyboard.press('Escape')
    await page.waitForSelector('.select-pop', { state: 'detached' })
    kb.stillOpen = await page.locator('.modal').count() === 1 && await page.locator('.modal-foot [role=alert]').count() === 0
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter')
    kb.chosen = await page.locator('.field-category .select-text').textContent()
    for (let i = 0; i < 5; i++) { await page.keyboard.press('Tab'); const x = await at(); kb.order.push(x.name); kb.rings.push(x.ring) }
    kb.caps = await page.locator('.modal-foot kbd').allTextContents()
    await page.keyboard.press('Enter')
    await page.waitForSelector('.glist-row.is-new')
    kb.row = await page.locator('.glist-row.is-new').textContent()
    for (const x of (await get('/api/content/guests')).filter((g) => g.initial === 'kb-')) await call('DELETE', `/api/content/guests/${x.id}`)
    step('New guest by keyboard alone (v0.6.2): the themed category list opens with Enter under its field, Esc closes only the list, arrows and Enter pick; Tab goes through Level, Notes, Cancel, Create and add another, Create, each with the 2 px ring; the key caps; Enter on Create creates it',
      kb.category === 'Category' && kb.pop.width === 0 && Math.abs(kb.pop.under - 4) <= 1 && kb.pop.anim === true && kb.pop.options.join() === 'Male,Female,Fictional,Custom' && kb.stillOpen && kb.chosen === 'Female' &&
      kb.order.join() === 'Level optional,Notes optional,Cancel,Create and add another,Create' && kb.rings.every((r) => r === 'solid 2px') &&
      kb.caps.join() === 'Ctrl+Shift+Enter,Ctrl+Enter' && kb.row.includes('kb-') && kb.row.includes('Female'), JSON.stringify(kb))

    // the strokes while a new object is typed
    await go(page, '#/library/objects')
    await page.waitForSelector('.glist-row')
    await page.locator(H1).click()
    await page.keyboard.press('n')
    await page.waitForSelector('.modal')
    const none = await page.locator('.dialog-visual-none').textContent()
    const t0 = Date.now()
    await page.keyboard.type('丨')
    await page.waitForSelector('.dialog-visual-box .slot-writer svg path', { state: 'attached' })
    const took = Date.now() - t0
    const replay = await page.getByRole('button', { name: 'Replay the stroke order' }).count()
    await pause(500)
    await shot('new-object-strokes')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Discard' }).click()
    await page.waitForSelector('.modal', { state: 'detached' })
    step('New object (v0.6.2): "Type a glyph to see its strokes" before there is one; typing 丨 shows its strokes, with Replay, within 500 ms', none === 'Type a glyph to see its strokes' && took <= 500 && replay === 1, `${none}; ${took} ms`)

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
    // N on Characters opens the full page
    await go(page, '#/library/characters')
    await page.waitForSelector('.glist-row')
    await page.locator(H1).click()
    await page.keyboard.press('n')
    await page.waitForFunction(() => location.hash.startsWith('#/characters/new'))
    step('New … (v0.6.2): at the right end of the toolbar on every Library page, its centre on the search field\'s, 32 px, the N key cap inside it, no tooltip, no add row in any list',
      Object.values(news).every((n) => n.dy === 0 && n.h === 32 && n.right <= 1 && !n.inHead && n.inputs === 0 && n.kbd === 'N' && n.tip === 0), JSON.stringify(news))
    step('the create dialog (words, guests, places with their spots, objects): N opens it with the focus in the first field; missing fields are named 8 px under them (a narrow pair\'s under the taller one), each shakes once and the first takes the focus; Ctrl+Shift+Enter creates and leaves it empty (Level, and a guest\'s Category, kept); Ctrl+Enter creates, closes and highlights the new row in view; Esc asks only after a change; N on Characters opens its page',
      ['words', 'guests', 'places', 'objects'].every((k) => news[k].ok) && asks === 'Discard this new guest?', JSON.stringify(news))
    // 10. no usage count on the review cards of guests, places and objects
    const usage = {}
    for (const kind of ['guest', 'place', 'object']) {
      await go(page, '#/') // leave the previous review first
      await page.waitForSelector('.review', { state: 'detached' })
      await go(page, `#/review?kinds=${kind}&mode=new`)
      await page.waitForSelector('.card-layout')
      await page.getByRole('button', { name: /Show answer/ }).click()
      await page.waitForSelector('.used-in')
      usage[kind] = await page.evaluate(() => ({ meta: document.querySelector('.ch-meta')?.textContent, used: document.querySelector('.used-in-title').textContent,
        counts: document.querySelectorAll('.card-layout .count-chip').length, says: /\d+ characters?/.test(document.querySelector('.card-layout').textContent) }))
    }
    step('Review (v0.6.2): guest, place and object cards show no usage count; the object\'s subtitle is just "Object"',
      usage.object.meta === 'Object' && Object.values(usage).every((u) => u.used === 'Used in' && u.counts === 0 && !u.says), JSON.stringify(usage))
  } finally {
    await context.close()
  }
}

// ------------------------------------------------------------------ v0.6.2 round 2: filters on every Library page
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
  const close = async () => { if (await page.locator('.filter-pop').count()) { await page.keyboard.press('Escape'); await pause(200) } }
  const pick = async (how, label) => {
    if (how === 'keyboard') {
      const i = (await options()).indexOf(label)
      for (let k = 0; k < i; k++) await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
    } else {
      await page.locator('.filter-pop [role=option]').filter({ hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }).first().click()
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
  const fresh = async (lib) => { await page.goto('about:blank'); await go(page, `#/library/${lib}?group=none`); await page.waitForSelector('.glist-row') }
  for (const lib of ['characters', 'words', 'guests', 'places', 'objects']) {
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
        await openFilter(); await pick('keyboard', field)
        await page.waitForSelector(`.filter-pop[aria-label="Filter by ${field}"] [role=option]`, { timeout: 2000 })
        values = await options()
      } catch { /* the value list never opened */ }
      await close()
      // a value that changes the list, if any (the first of them), else the first value
      let chosen = values[0], best = null
      for (const v of values.slice(0, 5)) {
        try { await apply('keyboard', field, v) } catch { break }
        const n = await rows(page)
        await fresh(lib)
        if (n !== total) { chosen = v; best = n; break }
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
      await apply('keyboard', fields[0], (await (async () => { await openFilter(); await pick('keyboard', fields[0]); const v = await options(); await close(); return v })())[0])
      await page.locator('.toolbar-search input').click()
      await page.keyboard.press('Backspace')
      await pause(200)
      bs = (await chips()).length === 0 && (await rows(page)) === total
    } catch { bs = false }
    step(`${lib}: every filter field (${fields.length}) applies with the keyboard and with the mouse: a chip, the rows of the same filter from the address, the popover closed; × brings the list back; Backspace in the empty search removes the last chip`,
      ok && bs, `${total} rows; ${JSON.stringify(report).slice(0, 1500)}; backspace ${bs}`)
    await close()
  }
  await check.context.close()
  await context.close()
}

// ------------------------------------------------------------------ a character that is also an object
/** Two ways to link: the character form's checkbox (also for an object that exists) and Import and backup; object
 *  dialogs never link. Then the link's places: the filter, the peek panel, the dialog's line, unlinking in the
 *  character form, and deleting with a choice. Everything it adds is
 *  deleted at the end. */
async function linkedObjects(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const shot = (name) => page.screenshot({ path: join(out, `linked-${name}.png`) })
  const objects = async () => call('GET', '/api/content/objects')
  const some = (await call('GET', '/api/content/characters'))[0]
  const model = await call('GET', `/api/content/characters/${some.id}`)
  const base = { pinyin: model.pinyin, tone: model.tone, level: 1, guest_id: model.guest.id, place_id: model.place.id, object_ids: model.objects.map((o) => o.id) }
  const made = []
  for (const [hanzi, keyword] of [['申', 'state'], ['曰', 'say']]) made.push(await call('POST', '/api/content/characters', { ...base, hanzi, keyword }))

  // 1. Also use as an object, in the form of a character
  await go(page, '/#/characters/new')
  await page.locator('.hanzi-input').fill('由')
  await page.waitForTimeout(700)
  const field = (label) => page.locator('.field', { has: page.locator('.field-label', { hasText: new RegExp(`^${label}`) }) })
  await field('Keyword').locator('input').fill('cause')
  await field('Level').locator('input').first().fill('1')
  await field('Pinyin').locator('input').fill(model.pinyin)
  await page.waitForTimeout(700)
  for (const [label, key] of [['Guest', model.guest.initial], ['Place', model.place.final], ['Objects', model.objects[0].glyph]]) {
    const input = field(label).locator('input').first()
    if (!(await input.count())) continue // suggested from the pinyin already
    await input.fill(key)
    await page.waitForTimeout(400)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
  }
  const box = page.locator('.as-object input')
  await box.focus()
  await page.keyboard.press('Space')
  const prefilled = await field('Object name').locator('input').evaluate((i) => [i.value, i.placeholder])
  const checkGap = await page.locator('.as-object .check').evaluate((l) => {
    const b = l.querySelector('input').getBoundingClientRect(), r = document.createRange()
    r.selectNodeContents(l)
    const text = [...r.getClientRects()].find((x) => x.left > b.right - 1)
    return text ? Math.round(text.left - b.right) : null
  })
  await field('Object name').locator('input').fill('Reason')
  await page.waitForTimeout(200)
  await page.locator('.as-object').scrollIntoViewIfNeeded()
  await shot('form')
  await page.keyboard.press('Control+s')
  await page.waitForTimeout(1200)
  const you = (await objects()).find((o) => o.glyph === '由')
  if (you?.character) made.push(you.character)
  await go(page, '/#/library/objects?q=由')
  const row = await page.evaluate(() => [...document.querySelectorAll('.glist-row .cell-main')].map((c) => c.textContent))
  await shot('list')
  step('a character with "Also use as an object" (its box 12 px from the text): the name starts empty with the keyword as its placeholder; the object is in Objects, with its name alone, and has a new card of its own',
    checkGap === 12 && prefilled.join() === ',cause' && you?.meaning === 'Reason' && you.card_state === 'new' && you.level_effective === 1 && row.join() === 'Reason',
    JSON.stringify({ checkGap, prefilled, you: you && [you.meaning, you.card_state, you.level_effective], row }))

  // 2. New object with a character's glyph offers no link; the character form links it, and the object keeps its name
  await go(page, '/#/library/objects')
  await page.keyboard.press('n')
  await page.waitForSelector('.create-dialog')
  await page.keyboard.type('申')
  await page.waitForTimeout(600)
  const offered = await page.locator('.create-dialog .dialog-link').count()
  await page.keyboard.press('Tab')
  await page.keyboard.type('Stretch')
  await page.keyboard.press('Control+Enter')
  await page.waitForTimeout(900)
  const loose = (await objects()).find((o) => o.glyph === '申')
  await go(page, `/#/characters/${made.find((c) => c.hanzi === '申').id}`)
  await page.waitForSelector('.as-object input')
  await page.locator('.as-object input').check()
  await page.waitForTimeout(700) // the glyph lookup names the object that exists
  const placeholder = await field('Object name').locator('input').getAttribute('placeholder')
  await shot('linked-new')
  await page.keyboard.press('Control+s')
  await page.waitForTimeout(1200)
  const shen = (await objects()).find((o) => o.glyph === '申')
  step('New object: no link is offered for the glyph of a character; ticking "Also use as an object" on the character links the object, which keeps its name and card',
    offered === 0 && loose && !loose.character && placeholder === 'Stretch' && shen?.character?.hanzi === '申' && shen.meaning === 'Stretch' && shen.card_id === loose.card_id,
    JSON.stringify({ offered, loose: loose && [loose.meaning, loose.character], placeholder, linked: shen && [shen.character?.hanzi, shen.meaning] }))

  // 3. Import and backup: nothing chosen at first, only the chosen one gets linked
  for (const c of ['曰', some.hanzi]) if (!(await objects()).some((o) => o.glyph === c)) await call('POST', '/api/content/objects', { glyph: c, meaning: `Object ${c}` })
  await go(page, '/#/import')
  await page.getByRole('button', { name: /^Find characters that are also/ }).click()
  await page.waitForSelector('.link-list')
  const list = await page.evaluate(() => ({ n: document.querySelectorAll('.link-list li').length, on: document.querySelectorAll('.link-list input:checked').length, off: [...document.querySelectorAll('button')].find((b) => b.textContent === 'Link selected')?.disabled }))
  await page.locator('.link-list li', { hasText: 'say' }).locator('input').check()
  await shot('find')
  await page.getByRole('button', { name: 'Link 1 selected' }).click()
  await page.waitForTimeout(700)
  const left = await page.locator('.link-list li').count()
  const now = await objects()
  step('Find characters that are also objects: every box starts empty, and only the chosen object is linked',
    list.n >= 2 && list.on === 0 && list.off === true && left === list.n - 1 && now.find((o) => o.glyph === '曰')?.character && !now.find((o) => o.glyph === some.hanzi)?.character,
    JSON.stringify({ list, left }))

  // 4. the filter, the peek panel, the link in the edit dialog, unlinking
  await go(page, '/#/library/objects?linked=yes')
  const filtered = await page.locator('.glist-row').count()
  await go(page, '/#/library/characters?q=由')
  await page.keyboard.press('j')
  await page.locator('.cell-hanzi').first().click()
  await page.waitForSelector('.memory-grid')
  await pause(300)
  // the panel's Memory section does not name the link (the character form and the object's dialog do)
  const peekRow = await page.evaluate(() => ({ also: [...document.querySelectorAll('.memory-grid dt')].some((d) => /^Also /.test(d.textContent)), links: document.querySelectorAll('.memory-grid a').length }))
  await shot('peek')
  await page.keyboard.press('Escape')
  await go(page, '/#/library/objects?linked=yes&q=由')
  await page.locator('.glist-row').first().click()
  await page.waitForSelector('.item-dialog')
  await page.waitForTimeout(700)
  const dialog = await page.evaluate(() => ({ readOnly: document.querySelector('.item-dialog input.glyph').readOnly, line: document.querySelector('.dialog-link')?.innerText,
    href: document.querySelector('.dialog-link a')?.getAttribute('href'), buttons: document.querySelectorAll('.dialog-link button').length }))
  await shot('edit')
  await page.keyboard.press('Escape')
  await go(page, `/#/characters/${you.character.id}`)
  await page.waitForSelector('.as-object input:checked')
  await page.locator('.as-object input').uncheck()
  const note = await page.locator('.as-object-note').innerText()
  await page.keyboard.press('Control+s')
  await page.waitForTimeout(1200)
  const free = (await objects()).find((o) => o.glyph === '由')
  step('the link shows in the filter and as "Also a character" in the dialog (no Unlink there), not in the peek panel; unticking on the character unlinks on Save and keeps the card',
    filtered === 3 && !peekRow.also && peekRow.links === 0 && dialog.readOnly && dialog.href === `#/characters/${you.character.id}`
    && /^Also a character: 由/.test(dialog.line) && dialog.buttons === 0 && /unlinked on Save/.test(note) && free.character === null && free.card_id === you.card_id,
    JSON.stringify({ filtered, peekRow, dialog, note, freed: free.character === null }))

  // 5. deleting a linked character: the object goes too, or stays
  for (const [hanzi, choice, kept] of [['申', 'Delete both', false], ['曰', 'Keep object', true]]) {
    await go(page, `/#/characters/${made.find((c) => c.hanzi === hanzi).id}`)
    await page.waitForSelector('.as-object input:checked')
    await page.locator('.more-menu button').first().click()
    await page.locator('.menu-item.danger').click()
    await page.waitForTimeout(300)
    await page.keyboard.type(hanzi)
    await page.waitForTimeout(150)
    if (!kept) await shot('delete')
    const asked = await page.locator('.modal-body').innerText()
    await page.getByRole('button', { name: choice, exact: true }).click()
    await page.waitForTimeout(900)
    const o = (await objects()).find((x) => x.glyph === hanzi)
    const gone = !(await call('GET', '/api/content/characters')).some((c) => c.hanzi === hanzi)
    step(`deleting the linked character ${hanzi} asks about its object; ${choice} ${kept ? 'keeps it, unlinked' : 'deletes it too'}`,
      /Also delete the object/.test(asked) && gone && (kept ? !!o && o.character === null : !o), JSON.stringify({ gone, object: o ? o.character : 'deleted' }))
  }
  await call('DELETE', `/api/content/characters/${you.character.id}`)
  for (const g of ['由', '曰', some.hanzi]) {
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
  const esc = async () => { await page.keyboard.press('Escape'); await pause(500) }
  const asks = () => page.locator('.modal:not(.is-leaving)', { hasText: 'Discard changes?' }).count()
  const scrolled = () => page.evaluate(() => Math.round(window.__pageY()))

  // 1. untouched: straight back to the list, its filters and scroll position
  await go(page, list)
  await page.waitForSelector('.glist-row')
  await page.evaluate(() => window.__pageTo(180))
  await pause(100)
  const was = await scrolled()
  const open = async (to) => { await page.evaluate((h) => { location.hash = h }, to); await page.waitForSelector('.edit-head, .page-band'); await pause(500) }
  await open('#/characters/new')
  const link = await page.locator('.back-link').innerText()
  await esc()
  const back = { hash: await hash(), y: await scrolled(), link: link.replace(/\s+/g, ' ') }
  step('Esc on an untouched New character page returns to the list, with its filters and scroll position; the back link shows Esc',
    back.hash === list && was > 0 && back.y === was && back.link === 'Characters Esc', JSON.stringify({ was, ...back }))

  // 2. after typing in Keyword: the question, focus on Keep editing; Esc keeps, Discard leaves
  await open('#/characters/new')
  await field('Keyword').locator('input').fill('earth')
  await esc()
  const asked = { asks: await asks(), focus: await page.evaluate(() => document.activeElement?.textContent), hash: await hash() }
  await page.screenshot({ path: join(out, 'form-discard.png') })
  await esc()
  const kept = { asks: await asks(), value: await field('Keyword').locator('input').inputValue(), focus: await page.evaluate(() => document.activeElement?.value), hash: await hash() }
  await esc()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await pause(500)
  step('after typing in Keyword, Esc asks "Discard changes?" (focus on Keep editing); Esc keeps editing, Discard leaves',
    asked.asks === 1 && asked.focus === 'Keep editing' && asked.hash === '#/characters/new' && kept.asks === 0 && kept.value === 'earth' && kept.focus === 'earth' &&
      kept.hash === '#/characters/new' && await hash() === list, JSON.stringify({ asked, kept, after: await hash() }))

  // 3. an open control takes its own Esc: the Tone select, a picker's list, the ⋯ menu
  const some = (await get('/api/content/characters'))[0]
  await go(page, list)
  await open(`#/characters/${some.id}`)
  const own = {}
  await field('Tone').locator('.select-btn').click()
  const opened = await page.locator('.select-pop').count()
  await esc()
  own.tone = opened === 1 && await page.locator('.select-pop').count() === 0 && await asks() === 0 && await hash() === `#/characters/${some.id}`
  await field('Guest').locator('.picked').click()
  await page.waitForSelector('.combo-list')
  await esc()
  own.guest = await page.locator('.combo-list').count() === 0 && await hash() === `#/characters/${some.id}`
  await page.getByRole('button', { name: /^More actions for/ }).click()
  await page.waitForSelector('.menu-pop')
  await esc()
  own.menu = await page.locator('.menu-pop').count() === 0 && await hash() === `#/characters/${some.id}`
  await esc()
  own.then = await hash() === list
  step('Esc with the Tone select, a picker\'s list or the ⋯ menu open only closes that; the next Esc leaves', Object.values(own).every(Boolean), JSON.stringify(own))

  // 4. from the peek panel: back to the panel, the focus on its row
  await page.locator('.glist-row').nth(3).click()
  await page.waitForSelector('aside.peek')
  await pause(300)
  const panel = () => page.evaluate(() => ({ name: document.querySelector('aside.peek')?.getAttribute('aria-label'), row: document.activeElement?.dataset?.key, y: Math.round(window.__pageY()) }))
  const before = await panel()
  await page.keyboard.press('e')
  await page.waitForSelector('.edit-head')
  await pause(500)
  await esc()
  const after = await panel()
  await page.keyboard.press('j')
  await pause(300)
  const next = await panel()
  step('Edit from the peek panel, then Esc: the panel is open again on the same row, and J goes on from there',
    !!before.name && JSON.stringify(before) === JSON.stringify(after) && next.row !== after.row && next.name !== after.name, JSON.stringify({ before, after, next }))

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
  step('Ctrl+Enter saves a character and returns to the list; Save and Save and add next show their keys',
    caps.join() === 'Ctrl+Enter,Ctrl+Shift+Enter' && saved === 'Saved with the keyboard' && at === list, JSON.stringify({ caps, saved, at }))

  // 6. the other form pages: a word, and the spots of a place
  const others = {}
  const word = (await get('/api/content/words'))[0]
  await go(page, '#/library/words?group=none')
  await open(`#/words/${word.id}`)
  await field('Meaning').locator('input').fill('changed')
  await esc()
  others.wordAsks = await asks() === 1
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await pause(500)
  others.wordBack = await hash() === '#/library/words?group=none'
  const place = (await get('/api/content/places'))[0]
  await go(page, '#/library/places')
  await open(`#/places/${place.id}`)
  await page.getByRole('button', { name: 'Edit spots' }).click()
  await page.locator('input.spot-name').first().fill('Changed')
  others.placeCap = await page.locator('.form-save .btn kbd').allInnerTexts().then((t) => t.join()) === 'Ctrl+Enter'
  await esc()
  others.placeAsks = await asks() === 1
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await pause(300)
  others.placeStays = await hash() === `#/places/${place.id}` && await page.locator('input.spot-name').count() === 0
  await esc()
  others.placeBack = await hash() === '#/library/places'
  step('a word\'s page and a place\'s page work the same; in a place, Esc first ends editing its spots', Object.values(others).every(Boolean), JSON.stringify(others))
  await context.close()
}

// ------------------------------------------------------------------ UX round (v0.7)
/** Every animation frame (requestAnimationFrame) for `ms`, with `probe` evaluated in the page. */
const framesOf = (page, probe, ms) => page.evaluate(([src, ms]) => new Promise((done) => {
  const f = new Function(`return (${src})()`)
  // each sample at its frame's time (requestAnimationFrame's own), the time animations are drawn for, not when the
  // probe happens to run: under load the two drift apart
  const xs = []
  let t0 = null
  const tick = (ts) => { t0 ??= ts; xs.push({ t: ts - t0, ...f() }); if (ts - t0 < ms) requestAnimationFrame(tick); else done(xs) }
  requestAnimationFrame(tick)
}), [probe.toString(), ms])
/** The biggest change of `key` from one frame to the next, and how often it turned round. */
const motion = (xs, key) => {
  const d = xs.slice(1).map((x, i) => x[key] - xs[i][key])
  const moving = d.filter((v) => Math.abs(v) > 0.5)
  const turns = moving.slice(1).filter((v, i) => Math.sign(v) !== Math.sign(moving[i])).length
  // per millisecond too: a late frame is not a jump; two frames delivered back to back (under load) count as half a
  // frame apart at least, so an early one is not a jump either
  const rate = Math.max(0, ...d.map((v, i) => Math.abs(v) / Math.max(8, xs[i + 1].t - xs[i].t)))
  return { biggest: Math.round(Math.max(0, ...d.map(Math.abs))), rate: Math.round(rate * 100) / 100, turns, from: Math.round(xs[0][key]), to: Math.round(xs.at(-1)[key]),
    span: Math.round(Math.max(...xs.map((x) => x[key])) - Math.min(...xs.map((x) => x[key]))) }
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

async function uxRound(browser) {
  // 1. interruptible: the sidebar and a level group, each toggled twice within 100 ms, sampled every frame
  {
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, '#/levels')
    await page.locator(H1).click()
    const twice = (fn) => page.evaluate((src) => { const f = new Function(src); f(); setTimeout(f, 60) }, fn)
    const sideProbe = () => ({ side: document.querySelector('.sidebar').getBoundingClientRect().width, left: document.querySelector('main').getBoundingClientRect().left,
      folded: document.querySelector('.app').classList.contains('side-collapsed') ? 1 : 0, label: Number(getComputedStyle(document.querySelector('.sidebar .nav-text')).opacity) * 100 })
    const sideP = framesOf(page, sideProbe, 700)
    await pause(80) // the sampling runs before the first key
    const t0 = Date.now()
    await page.keyboard.press('[')
    await pause(40)
    const gap = Date.now() - t0
    await page.keyboard.press('[')
    const side = await sideP
    await pause(300)
    const heads = page.locator('.glist-toggle')
    let idx = 0
    for (let i = 0; i < await heads.count(); i++) if ((await heads.nth(i).getAttribute('aria-expanded')) === 'false') { idx = i; break }
    await heads.nth(idx).click()
    await pause(400)
    const full = await page.evaluate((i) => document.querySelectorAll('.glist-group')[i].getBoundingClientRect().height, idx)
    await heads.nth(idx).click()
    await pause(400)
    const folded = await page.evaluate((i) => document.querySelectorAll('.glist-group')[i].getBoundingClientRect().height, idx)
    const groupProbe = new Function(`return () => ({ h: document.querySelectorAll('.glist-group')[${idx}].getBoundingClientRect().height })`)()
    const groupP = framesOf(page, groupProbe, 700)
    await pause(80)
    await twice(`document.querySelectorAll('.glist-toggle')[${idx}].click()`)
    const group = await groupP
    const s = motion(side, 'side'), l = motion(side, 'left'), g = motion(group, 'h'), lab = motion(side, 'label')
    const toggles = side.slice(1).filter((x, i) => x.folded !== side[i].folded).length
    const travel = full - folded
    step('the sidebar and a level group toggled twice within 100 ms: each turns round from where it is (the sidebar width still waiting for its labels), no jump between frames, back where it started',
      gap < 100 && toggles === 2 && s.turns <= 1 && s.biggest <= 40 && l.biggest <= 40 && s.from === s.to && lab.turns <= 1 && lab.rate <= 2 && lab.from === lab.to &&
      g.turns === 1 && g.biggest <= Math.max(40, travel * 0.35) && Math.abs(g.from - g.to) <= 1 && g.span > 5,
      JSON.stringify({ gap, toggles, sidebar: s, labels: lab, mainLeft: l, group: g, travel: Math.round(travel), frames: [side.length, group.length] }))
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
    const first = await page.locator('.command-option').first().evaluate((o) => ({ name: o.querySelector('.command-main')?.textContent, caps: [...o.querySelectorAll('.command-caps kbd')].map((k) => k.textContent) }))
    await page.keyboard.press('Enter')
    await pause(500)
    const at = await page.evaluate(() => location.hash)
    step('Ctrl+K, "new ch": New character first, with its keys; Enter opens the new character page',
      first.name === 'New character' && first.caps.length === 2 && first.caps[0].startsWith('G ') && first.caps[1] === 'N' && at.startsWith('#/characters/new'),
      JSON.stringify({ first, at }))

    await go(page, '#/')
    await page.locator(H1).first().click()
    await page.keyboard.press('?')
    const sheet = page.locator('[role=dialog][aria-label="Keyboard shortcuts"]')
    await sheet.waitFor({ timeout: 3000 }).catch(() => {})
    const keys = await sheet.evaluate((d) => ({ groups: [...d.querySelectorAll('h3')].map((h) => h.textContent), rows: d.querySelectorAll('dt').length,
      good: [...d.querySelectorAll('.shortcut-list > div')].some((r) => r.textContent.includes('Rate Good')), oneLine: [...d.querySelectorAll('.shortcut-list > div')].every((r) => r.getBoundingClientRect().height < 40) })).catch(() => null)
    await page.keyboard.press('Escape')
    await pause(250)
    step('? opens Keyboard shortcuts: groups, a row a shortcut (Rate Good among them), each on one line; Esc closes',
      !!keys && keys.groups.length >= 3 && keys.rows > 15 && keys.good && keys.oneLine && await sheet.count() === 0, JSON.stringify(keys))

    const ids = (await get('/api/content/guests')).map((x) => x.id)
    const held = async () => (await Promise.all(ids.map((id) => get(`/api/content/guests/${id}`)))).filter((x) => x.card_suspended === 1).map((x) => x.id).join()
    const was = await held()
    await go(page, '#/library/guests?group=none')
    await page.locator('.glist-row').first().click()
    await page.waitForSelector('.modal')
    await pause(250)
    await page.locator('.modal').getByRole('button', { name: /^Suspend/ }).click()
    const toast = page.locator('.toast-box', { hasText: 'suspended' })
    await toast.waitFor({ timeout: 3000 })
    const now = await held()
    const suspended = now !== was && now.split(',').length === (was ? was.split(',').length : 0) + 1 ? 1 : 0
    const hasUndo = await toast.getByRole('button', { name: 'Undo' }).count()
    await toast.getByRole('button', { name: 'Undo' }).click()
    await pause(600)
    const restored = (await held()) === was ? 0 : 1
    const row = await page.locator('.glist-row').first().innerText()
    step('Suspend acts at once (the dialog closes) with an Undo toast; Undo restores the card and its row',
      suspended === 1 && hasUndo === 1 && restored === 0 && !/suspended/i.test(row), JSON.stringify({ suspended, hasUndo, restored, row }))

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
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/answer')) answers.push(r.headers()['idempotency-key']) })
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await pause(1200)
    const after = (await get('/api/dashboard')).goal.done
    const nextShown = await page.locator('.typed-compare').count() === 0
    step('Enter twice on a rating records one answer, and the next card waits for its own answer',
      after - before === 1 && nextShown && new Set(answers).size === 1, JSON.stringify({ before, after, posts: answers.length, keys: new Set(answers).size, nextShown }))
    await context.close()
  }

  // 3. phones: the safe area, and the sheets and the peek panel close with a swipe (a slow short drag springs back)
  {
    const { context, page } = await newPage(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true })
    const cdp = await context.newCDPSession(page)
    const inset = await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } }).then(() => true, (e) => String(e.message))
    await go(page, '#/')
    const bar = await page.evaluate(() => {
      const b = document.querySelector('.bottom-bar').getBoundingClientRect()
      const tabs = [...document.querySelectorAll('.bottom-bar .bar-tab')].map((t) => t.getBoundingClientRect())
      return { h: Math.round(b.height), bottom: Math.round(b.bottom), tabsAbove: Math.round(innerHeight - Math.max(...tabs.map((t) => t.bottom))), vh: innerHeight }
    })
    const widths = {}
    for (const list of ['characters', 'words', 'guests', 'places', 'objects']) {
      await go(page, `#/library/${list}`)
      widths[list] = await page.evaluate(() => ({ w: innerWidth, sw: document.documentElement.scrollWidth, phone: !!document.querySelector('.glist.phone'), head: document.querySelectorAll('.glist-colhead').length }))
    }
    await go(page, '#/')
    step('390 px: every Library list fits the screen (the page stays 390 px wide), two-line rows with no column header',
      Object.values(widths).every((x) => x.w === 390 && x.sw === 390 && x.phone && x.head === 0), JSON.stringify(widths))
    step('390 px with a 34 px home indicator: the bottom bar is 64 px plus the inset, its tabs above the inset',
      inset === true && bar.h === 64 + 34 && bar.bottom === bar.vh && bar.tabsAbove >= 34, JSON.stringify({ inset, bar }))

    const grab = (sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
    const swipe = {}
    const filter = async (n) => {
      await page.getByRole('button', { name: 'Filter', exact: true }).click()
      await page.waitForSelector('.sheet.tool-sheet', { timeout: 3000 }).catch(() => { swipe.notOpened = `${swipe.notOpened ?? ''}${n}` })
      await pause(300)
    }
    await go(page, '#/library/words')
    await filter(1)
    let p = await grab('.sheet-head h2')
    await touchDrag(page, cdp, p.x, p.y, 24, 8, 40)
    await pause(400)
    swipe.shortStays = await page.locator('.sheet').count() === 1 && await page.locator('.sheet').evaluate((e) => getComputedStyle(e).transform === 'none' || getComputedStyle(e).transform === 'matrix(1, 0, 0, 1, 0, 0)')
    p = await grab('.sheet .pick-option')
    await touchDrag(page, cdp, p.x, p.y, 120, 6, 30)
    await pause(400)
    swipe.bodyLeft = await page.locator('.sheet').count() === 1
    const sh = await page.locator('.sheet').evaluate((e) => e.getBoundingClientRect().height)
    p = await grab('.sheet-handle')
    await touchDrag(page, cdp, p.x, p.y, sh * 0.45, 12, 40)
    await pause(500)
    swipe.dragged = await page.locator('.sheet').count() === 0
    await go(page, '#/library/words')
    await filter(2)
    p = await grab('.sheet-head h2')
    await touchDrag(page, cdp, p.x, p.y, 50, 2, 10)
    await pause(500)
    swipe.flicked = await page.locator('.sheet').count() === 0
    // it opens with a click: Chrome may take a tap soon after a flick as stopping the fling (no click)
    await filter(3)
    await page.keyboard.press('Escape')
    await pause(400)
    swipe.escStill = await page.locator('.sheet').count() === 0
    step('390 px: the Filter sheet closes with a swipe down (drag or flick); a short drag springs back; a drag in the body leaves the sheet; Esc still closes',
      Object.values(swipe).every((v) => v === true), JSON.stringify(swipe))

    // the panel: a screen of its own, from the right, with a back arrow; the browser's Back closes it too, and the
    // address stays
    const panel = {}
    await go(page, '#/library/characters')
    await page.waitForSelector('.glist-row')
    const len0 = await page.evaluate(() => history.length)
    await page.locator('.glist-row').first().tap()
    await page.waitForSelector('aside.peek', { timeout: 3000 }).catch(() => { panel.notOpened = true })
    await pause(500)
    panel.box = await page.locator('aside.peek').evaluate((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.bottom)] })
    panel.bar = await page.evaluate(() => [...document.querySelectorAll('aside.peek .peek-bar > *')].map((e) => e.getAttribute('aria-label') ?? e.className.split(' ').pop()))
    panel.stroke = await page.locator('aside.peek .peek-visual').evaluate((e) => Math.round(e.getBoundingClientRect().width))
    await page.locator('aside.peek .peek-back').tap()
    await pause(600)
    panel.arrowClosed = await page.locator('aside.peek').count() === 0
    await page.locator('.glist-row').nth(1).tap()
    await page.waitForSelector('aside.peek', { timeout: 3000 })
    await pause(400)
    await page.goBack()
    await pause(600)
    panel.backClosed = await page.locator('aside.peek').count() === 0
    panel.hash = await page.evaluate(() => location.hash)
    panel.lenGrew = (await page.evaluate(() => history.length)) - len0
    step('390 px: a row opens its panel over the whole screen (back arrow left, Edit right, the stroke box 240 px); the arrow and the browser\'s Back close it, the address stays',
      !panel.notOpened && panel.box.join() === '0,0,390,844' && panel.bar[0] === 'Back' && panel.bar.at(-1) === 'peek-edit' && panel.stroke === 240
        && panel.arrowClosed && panel.backClosed && panel.hash === '#/library/characters', JSON.stringify(panel))
    await context.close()
  }
}

// phones at 360, 390 and 430 px: nothing wider than the screen; Library's tab strip, toolbar and group headers stick
// one under another; New a 44 px plus beside the title; an edit dialog fills the screen, Cancel and Save sharing the
// last row; the Dashboard's tiles 24 px apart, Today's button across the tile, 28 px mosaic cells; a review's ratings
// 2 by 2 with no key caps; no hover, and a long press shows the magnifier (the tap after it opens nothing)
async function mobileRound(browser) {
  for (const width of [360, 390, 430]) {
    const height = 800
    const { context, page } = await newPage(browser, { width, height }, { hasTouch: true, isMobile: true })
    const cdp = await context.newCDPSession(page)
    const over = {}
    const r = {}
    await go(page, '#/library/characters')
    await page.waitForSelector('.glist-row')
    over.characters = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    r.newBtn = await page.locator('.lib-head-actions .toolbar-new').evaluate((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)] })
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
      const tabs = box('.lib-tabs'), bar = box('.list-toolbar'), head = box('.glist-sticky') ?? box('.glist-head')
      return { tabs: Math.round(tabs.top), bar: Math.round(bar.top - tabs.bottom), head: head ? Math.round(head.top - bar.bottom) : null }
    })
    await go(page, '#/library/guests')
    await page.waitForSelector('.glist-row')
    await page.locator('.glist-row').first().tap()
    await page.waitForSelector('.modal')
    await pause(400)
    r.dialog = await page.evaluate(() => {
      const m = document.querySelector('.modal').getBoundingClientRect()
      const btn = (t) => [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent.trim() === t)?.getBoundingClientRect()
      const c = btn('Cancel'), sv = btn('Save')
      return { box: [m.left, m.top, m.width, m.height].map(Math.round).join(), pair: c && sv ? Math.round(c.top) === Math.round(sv.top) : false, foot: Math.round(document.querySelector('.modal-foot').getBoundingClientRect().bottom) }
    })
    await page.keyboard.press('Escape')
    await pause(400)
    await go(page, '#/')
    await page.waitForSelector('.tile-head', { timeout: 60000 })
    await pause(800)
    over.dashboard = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    r.dash = await page.evaluate(() => ({
      gaps: [...new Set([...document.querySelectorAll('.dash-row')].flatMap((row) => { const k = [...row.children].map((c) => c.getBoundingClientRect()); return k.slice(1).map((b, i) => Math.round(b.top - k[i].bottom)) }))],
      button: Math.round(document.querySelector('.today-body').getBoundingClientRect().width - document.querySelector('.review-all').getBoundingClientRect().width),
      label: document.querySelector('.review-all-label:not(.is-off)')?.textContent,
      cell: Math.round(document.querySelector('.mq')?.getBoundingClientRect().width ?? 0),
    }))
    if (width === 390) {
      // a long press on a mosaic cell: the magnifier while the finger stays, nothing opened when it lifts
      const cell = await page.locator('.mosaic .mq').first().evaluate((e) => { e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })
      await pause(300)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [cell] })
      await pause(750)
      r.magHeld = await page.locator('.mq-mag:not(.leaving)').count()
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await pause(600)
      r.afterLong = { mag: await page.locator('.mq-mag:not(.leaving)').count(), panel: await page.locator('aside.peek').count() }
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
      const caps = [...document.querySelectorAll('.app-review kbd, .rating-panel kbd')].filter((k) => k.getClientRects().length > 0 && getComputedStyle(k).display !== 'none').length
      return { n: b.length, grid: b.length === 4 && Math.round(b[0].top) === Math.round(b[1].top) && b[2].top > b[0].bottom && Math.round(b[2].left) === Math.round(b[0].left), minH: Math.round(Math.min(...b.map((x) => x.height))), caps }
    })
    for (const where of ['#/levels', '#/more', '#/settings?section=appearance', '#/settings?section=scheduler', '#/library/words', '#/import']) {
      await go(page, where)
      await pause(500)
      over[where] = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    }
    step(`${width} px: nothing is wider than the screen (Dashboard, Levels, More, Appearance, Scheduler, lists, Import and backup, a review)`, Object.values(over).every((v) => v === 0), JSON.stringify(over))
    step(`${width} px: Library's tab strip, toolbar and group headers stick one under another; New a 44 px plus; no hover`,
      r.sticky.tabs === 0 && Math.abs(r.sticky.bar) <= 1 && r.sticky.head != null && Math.abs(r.sticky.head) <= 1 && r.newBtn.join() === '44,44' && r.noHover, JSON.stringify(r.sticky) + JSON.stringify({ newBtn: r.newBtn, noHover: r.noHover }))
    step(`${width} px: an edit dialog fills the screen, Cancel and Save share the last row at its bottom`,
      r.dialog.box === `0,0,${width},${height}` && r.dialog.pair && r.dialog.foot === height, JSON.stringify(r.dialog))
    step(`${width} px: Dashboard tiles 24 px apart, Today's button across the tile ("Review all due"), 28 px mosaic cells`,
      r.dash.gaps.every((g) => g === 24) && r.dash.button === 0 && r.dash.label === 'Review all due' && r.dash.cell === 28, JSON.stringify(r.dash))
    step(`${width} px: a review's ratings 2 by 2, 44 px or taller, with no key caps`, r.review.grid && r.review.minH >= 44 && r.review.caps === 0, JSON.stringify(r.review))
    if (width === 390) step('390 px: a long press on a mosaic cell shows the magnifier while held; lifting the finger opens nothing',
      r.magHeld === 1 && r.afterLong.mag === 0 && r.afterLong.panel === 0, JSON.stringify({ held: r.magHeld, ...r.afterLong }))
    await context.close()
  }
}

// ------------------------------------------------------------------ the batch of 23 December: tiles, panels, phones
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
        out.push(`${tile.className.split(' ').find((c) => c.startsWith('t-')) ?? 'tile'} ${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).split(' ')[0]} ${Math.round(b.right - t.right)}`)
      }
    }
  }
  return out
}
const tileBoxes = () => [...document.querySelectorAll('main .dtile')].map((e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((v) => Math.round(v * 2) / 2).join() }).join('|')

async function batchRound(browser) {
  // 1. no element sticks out of its tile: 1440 px with the panel open, 1024 px with and without it
  for (const width of [1440, 1024]) {
    const { context, page } = await newPage(browser, { width, height: 900 })
    await go(page, '#/')
    await page.waitForSelector('.t-today .review-all')
    await pause(600)
    const closed = await page.evaluate(tileOverflow)
    await page.locator('.mosaic .mq').first().click()
    await page.waitForSelector('aside.peek .peek-content')
    await pause(700)
    const open = await page.evaluate(tileOverflow)
    const btn = await page.evaluate(() => { const b = document.querySelector('.review-all').getBoundingClientRect(), t = document.querySelector('.t-today').getBoundingClientRect(); return Math.round(t.right - b.right) })
    step(`${width} px: every element of every Dashboard tile lies inside its tile, with the side panel open and without`,
      closed.length === 0 && open.length === 0 && btn >= 0, JSON.stringify({ closed: closed.slice(0, 4), open: open.slice(0, 4), button: btn }))
    await context.close()
  }

  // 2. switching panels: the panel stays, its content swaps; the tiles keep their boxes on every frame, the clicked
  //    element its place; the panel's header is there from its first visible frame
  {
    const { context, page } = await clockPage(browser, { width: 1440, height: 900 })
    await go(page, '#/')
    await page.waitForSelector('.fc-hit')
    await pause(600)
    const at = (sel) => page.evaluate((s) => { const e = document.querySelector(s); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } }, sel)
    const word = await at('.word-rows .wcell')
    await page.mouse.move(word.x, word.y)
    await pause(300) // the hover's prefetch (100 ms)
    await freeze(page)
    await page.mouse.click(word.x, word.y)
    const firstOpen = await frames(page, 20, (sel) => {
      const e = document.querySelector(sel), p = document.querySelector('aside.peek')
      const pb = p?.getBoundingClientRect()
      return { y: e.getBoundingClientRect().top, x: e.getBoundingClientRect().left, seen: !!pb && pb.left < innerWidth - 1, head: !!p?.querySelector('.peek-bar .peek-edit, .peek-bar .peek-title'), content: !!p?.querySelector('.peek-content, .peek-skeleton') }
    }, '.word-rows .wcell')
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
    const toDay = await frames(page, 15, ([s]) => ({ tiles: window.__tb(), y: document.querySelector(s).getBoundingClientRect().top, panels: document.querySelectorAll('aside.peek').length, title: document.querySelector('aside.peek .peek-bar')?.textContent ?? '' }), [bar])
    await thaw(page)
    const cell = await at('.mosaic .mq')
    await page.mouse.move(cell.x, cell.y)
    await pause(300)
    const before = await page.evaluate(() => window.__tb())
    await freeze(page)
    const cellY = await page.evaluate(() => document.querySelector('.mosaic .mq').getBoundingClientRect().top)
    await page.mouse.click(cell.x, cell.y)
    const toChar = await frames(page, 15, () => ({ tiles: window.__tb(), y: document.querySelector('.mosaic .mq').getBoundingClientRect().top, panels: document.querySelectorAll('aside.peek').length }))
    await thaw(page)
    const seenFirst = firstOpen.find((f) => f.seen)
    const drift = (fs, y0) => Math.max(...fs.map((f) => Math.abs(f.y - y0)))
    step('1440 px: the panel opens with its header (and a skeleton or its content) on its first visible frame; the clicked word stays within 2 px while the page narrows',
      !!seenFirst && seenFirst.head && seenFirst.content && drift(firstOpen, firstOpen[0].y) <= 2, JSON.stringify({ first: seenFirst, drift: drift(firstOpen, firstOpen[0].y) }))
    step('1440 px: word panel to a day of the forecast, then to a character: one panel all along, the tiles keep their boxes on every frame, the clicked bar and square stay within 2 px',
      toDay.every((f) => f.panels === 1 && f.tiles === toDay[0].tiles) && toChar.every((f) => f.panels === 1 && f.tiles === before)
        && drift(toDay, barY) <= 2 && drift(toChar, cellY) <= 2 && /Due/.test(toDay.at(-1).title),
      JSON.stringify({ title: toDay.at(-1).title, day: [...new Set(toDay.map((f) => f.panels))], dayTiles: new Set(toDay.map((f) => f.tiles)).size, charTiles: toChar.filter((f) => f.tiles !== before).length, dayDrift: drift(toDay, barY), charDrift: drift(toChar, cellY) }))
    // closing: the square stays where it is while the page widens again
    const y0 = await page.evaluate(() => document.querySelector('.mosaic .mq').getBoundingClientRect().top)
    await freeze(page)
    await page.keyboard.press('Escape')
    const closing = await frames(page, 20, () => ({ y: document.querySelector('.mosaic .mq').getBoundingClientRect().top }))
    await thaw(page)
    step('1440 px: closing the panel, the square that opened it stays within 2 px while the page widens', drift(closing, y0) <= 2, `drift ${drift(closing, y0)}`)
    await context.close()
  }

  // 3. the character form's Audio card, set to 320, 400 and 520 px: in every reading and recording row the play button
  // is a 36 x 36 icon button without padding, 12 px (the grid's column gap) left of the pinyin; "recording" at the
  // pinyin's size. A row is a subgrid with padding of its own, which once ate that gap (a 36 px track held the padding)
  {
    const chars = await get('/api/content/characters')
    const ch = chars.find((c) => c.hanzi === '好') ?? chars.find((c) => c.audio?.length) ?? chars[0]
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, `#/characters/${ch.id}`)
    await page.waitForSelector('.audio-card .reading-list .reading.recording .play', { timeout: 10000 }).catch(() => {})
    const r = {}
    for (const w of [320, 400, 520]) {
      r[w] = await page.evaluate(async (w) => {
        const card = document.querySelector('.audio-card')
        card.style.width = `${w}px`; card.style.maxWidth = 'none'; card.style.minWidth = '0'
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
        const rows = [...card.querySelectorAll('.reading-list > .reading')].filter((x) => x.querySelector(':scope > .play'))
        const out = { card: Math.round(card.getBoundingClientRect().width), rows: rows.length, recording: rows.filter((x) => x.classList.contains('recording')).length,
          gaps: rows.map((x) => { const p = x.querySelector(':scope > .play').getBoundingClientRect(); return Math.round((x.querySelector('.reading-pinyin').getBoundingClientRect().left - p.right) * 10) / 10 }),
          plays: [...new Set(rows.map((x) => { const e = x.querySelector(':scope > .play'), b = e.getBoundingClientRect(), c = getComputedStyle(e); return `${Math.round(b.width)}x${Math.round(b.height)} ${c.paddingLeft} ${c.paddingRight} ${c.marginRight}` }))],
          pinyinMargin: [...new Set(rows.map((x) => getComputedStyle(x.querySelector('.reading-pinyin')).marginLeft))],
          columnGap: getComputedStyle(card.querySelector('.reading-list')).columnGap,
          sizes: [...new Set(rows.flatMap((x) => [...x.querySelectorAll('.reading-pinyin, .reading-text')].map((t) => getComputedStyle(t).fontSize)))] }
        card.style.width = card.style.maxWidth = card.style.minWidth = ''
        return out
      }, w)
    }
    await context.close()
    step('the Audio card at 320, 400 and 520 px: in every reading and recording row the play button (36 x 36, no padding) ends 12 px (the column gap) left of the pinyin; "recording" at the pinyin\'s size',
      Object.entries(r).every(([w, v]) => Math.abs(v.card - Number(w)) <= 1 && v.rows >= 2 && v.recording === 1 && v.gaps.every((g) => Math.abs(g - 12) <= 1)
        && v.plays.length === 1 && v.plays[0] === '36x36 0px 0px 0px' && v.pinyinMargin.join() === '0px' && v.columnGap === '12px' && v.sizes.length === 1),
      JSON.stringify(r))
  }

  // 3b. every side panel (a day's cards, a character, a word): its first element 16 px (the body's top padding) under
  // the header divider, no margin of its own
  {
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, '#/')
    await page.waitForSelector('.fc-hit[data-fc="1"]', { timeout: 10000 })
    const firstGap = async (sel) => {
      await page.locator(sel).first().click()
      await page.waitForFunction(() => { const p = document.querySelector('aside.peek'); return p && p.querySelector('.peek-content') && !p.querySelector('.peek-skeleton') && p.getBoundingClientRect().right <= innerWidth + 1 }, null, { timeout: 10000 })
      await pause(400)
      return page.evaluate(() => {
        const p = document.querySelector('aside.peek'), bar = p.querySelector('.peek-bar').getBoundingClientRect()
        // the panel's first element: the topmost box in its body (a level label, a card, the day's heading), the
        // content on its way out of a swap left aside
        const content = [...p.querySelectorAll('.peek-content')].at(-1)
        const els = [...p.querySelectorAll('.peek-body *')].filter((e) => { const c = e.closest('.peek-content'); return (!c || c === content) && e.getBoundingClientRect().height > 0 })
        const first = els.reduce((a, e) => (e.getBoundingClientRect().top < a.getBoundingClientRect().top ? e : a))
        const top = (e) => e.getBoundingClientRect().top
        let lead = first
        while (lead.parentElement && !lead.parentElement.classList.contains('peek-body') && top(lead.parentElement) === top(first)) lead = lead.parentElement
        return { first: first.className || first.tagName, gap: Math.round((top(first) - bar.bottom) * 10) / 10, margin: getComputedStyle(lead).marginTop, title: p.querySelector('.peek-bar').textContent.trim().slice(0, 30) }
      })
    }
    const panels = { day: await firstGap('.fc-hit[data-fc="1"]'), character: await firstGap('.mosaic .mq'), word: await firstGap('.word-rows .wcell') }
    await page.keyboard.press('Escape')
    await context.close()
    step('every side panel (a day\'s cards, a character, a word): the first element sits 16 px under the header divider, no margin of its own',
      Object.values(panels).every((v) => Math.abs(v.gap - 16) <= 1 && v.margin === '0px') && /^Due/.test(panels.day.title), JSON.stringify(panels))
  }

  // 3c. the Progress legend in one row where all four fit, else 2 by 2
  {
    const legends = {}
    for (const width of [360, 768, 1024, 1440]) {
      const { context, page } = await newPage(browser, { width, height: 900 })
      await go(page, '#/')
      await page.waitForSelector('.t-progress .state-counts', { timeout: 10000 })
      await pause(300)
      legends[width] = await page.evaluate(() => {
        const t = document.querySelector('.t-progress'), lg = t.querySelector('.state-counts'), items = [...lg.children].map((i) => i.getBoundingClientRect())
        const rows = t.querySelector('.progress-rows').getBoundingClientRect(), label = t.querySelector('.progress-label').getBoundingClientRect()
        const gap = parseFloat(getComputedStyle(lg).columnGap), need = items.reduce((s, i) => s + i.width, 0) + 3 * gap
        const r = (n) => Math.round(n)
        return { grid: lg.hasAttribute('data-grid'), need: r(need), room: r(rows.width), tops: items.map((i) => r(i.top - items[0].top)), lefts: items.map((i) => r(i.left - label.left)),
          cols: getComputedStyle(lg).gridTemplateColumns, names: [...lg.children].map((i) => i.textContent), over: lg.scrollWidth > lg.clientWidth + 1 }
      })
      await context.close()
    }
    const okLegend = (v) => v.names.join() === 'New,Learning,In review,Mastered' && v.lefts[0] === 0 && (v.grid
      ? v.need > v.room && v.tops[0] === v.tops[1] && v.tops[2] === v.tops[3] && v.tops[2] > v.tops[0] && v.lefts[2] === 0 && v.lefts[1] === v.lefts[3]
        && v.cols.split(' ').length === 2 && v.cols.split(' ')[0] === v.cols.split(' ')[1]
      : v.need <= v.room && v.tops.every((y) => y === 0) && !v.over)
    step('Progress legend at 360, 768, 1024 and 1440 px: one row where all four fit, else 2 by 2 (New, Learning; In review, Mastered) on two equal columns from the labels\' left edge',
      Object.values(legends).every(okLegend) && new Set(Object.values(legends).map((v) => v.grid)).size === 2, JSON.stringify(legends))
  }

  // 3d. the shell is one grid, sidebar | main | panel: for every combination of the sidebar (expanded, collapsed) and
  // the panel (open, closed), at 1440 and 1920 px, <main> takes exactly the width the two leave and no tile's box meets
  // the panel's; folding or unfolding the sidebar with the panel open moves only <main>'s left edge, on every frame
  {
    const shell = () => {
      const main = document.querySelector('.app > main').getBoundingClientRect(), side = document.querySelector('.sidebar').getBoundingClientRect()
      const p = document.querySelector('aside.peek'), pb = p && p.getBoundingClientRect()
      const panel = pb && pb.left < innerWidth - 1 ? pb : null
      const tiles = [...document.querySelectorAll('main .dtile')].map((t) => t.getBoundingClientRect())
      return { open: !!panel, side: Math.round(side.width), mainLeft: Math.round(main.left - side.right), mainRight: Math.round(innerWidth - main.right - (panel ? panel.width : 0)),
        panelLeft: panel ? Math.round(panel.left) : null, under: panel ? tiles.filter((t) => t.right > panel.left + 0.5).length : 0, tiles: tiles.length }
    }
    const res = {}
    for (const width of [1440, 1920]) {
      const { context, page } = await clockPage(browser, { width, height: 900 })
      await go(page, '#/')
      await page.waitForSelector('.t-today .review-all')
      await pause(600)
      const r = { combos: {}, moves: {} }
      r.combos['expanded, closed'] = await page.evaluate(shell)
      await page.locator('.mosaic .mq').first().click()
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
      r.combos['collapsed, closed'] = { ...(await page.evaluate(shell)), left: await page.evaluate(() => { const p = document.querySelector('aside.peek'); return p ? { opacity: getComputedStyle(p).opacity, transform: getComputedStyle(p).transform, focus: document.activeElement?.className } : null }) }
      await context.close()
      res[width] = r
    }
    const okBox = (v) => v.tiles > 0 && Math.abs(v.mainLeft) <= 1 && Math.abs(v.mainRight) <= 1 && v.under === 0
    const okMove = (fs) => fs.length > 0 && fs.every((f) => f.open && okBox(f)) && new Set(fs.map((f) => f.panelLeft)).size === 1 && new Set(fs.map((f) => f.side)).size > 2
    const sides = (r) => [r.combos['expanded, closed'].side, r.combos['expanded, open'].side, r.combos['collapsed, open'].side, r.combos['collapsed, closed'].side]
    step('the shell at 1440 and 1920 px, sidebar expanded or collapsed and the panel open or closed: <main> takes exactly the width left, no tile lies under the panel; folding and unfolding with the panel open move only <main>\'s left edge, on every frame',
      Object.values(res).every((r) => Object.values(r.combos).every(okBox) && r.combos['expanded, open'].open && r.combos['collapsed, open'].open
        && !r.combos['expanded, closed'].open && !r.combos['collapsed, closed'].open && sides(r)[0] === sides(r)[1] && sides(r)[2] === sides(r)[3] && sides(r)[0] > sides(r)[2]
        && okMove(r.moves.fold) && okMove(r.moves.unfold)),
      JSON.stringify(Object.fromEntries(Object.entries(res).map(([w, r]) => [w, { combos: r.combos, fold: r.moves.fold.filter((f) => !okBox(f)).slice(0, 3), unfold: r.moves.unfold.filter((f) => !okBox(f)).slice(0, 3), frames: r.moves.fold.length }]))))
  }

  // 4. a phone: search in the header, the More page and its sub-pages, the lists' swipe, rows, tables, the panel's Status
  {
    const width = 390, height = 800
    const { context, page } = await newPage(browser, { width, height }, { hasTouch: true, isMobile: true })
    const cdp = await context.newCDPSession(page)
    const r = {}
    const chevron = (sel) => page.evaluate((s) => { const e = document.querySelector(s); const b = e?.getBoundingClientRect(); return e ? { chev: !!e.querySelector('path[d="M15 5l-7 7 7 7"]'), w: Math.round(b.width), h: Math.round(b.height) } : null }, sel)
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
        groups: [...document.querySelectorAll('.more-group')].map((g) => [g.previousElementSibling.textContent, ...[...g.children].map((x) => x.querySelector('.more-label').textContent)].join(', ')),
        links: rows.filter((x) => x.tagName === 'A').every((x) => x.querySelector('svg') && x.lastElementChild.matches('.icon')),
        low: Math.min(...rows.map((x) => rect(x).height)), over: document.documentElement.scrollWidth - innerWidth,
        icons: Math.max(...rows.map((x) => rect(x.querySelector('svg')).left)) - Math.min(...rows.map((x) => rect(x.querySelector('svg')).left)),
        theme: [...theme.querySelectorAll('.segment')].map((x) => x.textContent).join(), oneLine: rect(theme).height < 64 && rect(theme.querySelector('.segmented')).right <= rect(theme).right,
        version: document.querySelector('.more-version').textContent,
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
      const sub = await page.evaluate(() => ({ h1: document.querySelector('h1').textContent, tabs: document.querySelectorAll('.lib-tabs').length, sections: document.querySelectorAll('.settings-sections > section').length, over: document.documentElement.scrollWidth - innerWidth }))
      const back = await chevron('.back-link')
      const marked = await barActive()
      await page.locator('.back-link').tap()
      await page.waitForSelector('.more-row', { timeout: 3000 }).catch(() => {})
      await pause(350)
      if (sub.h1 !== name || sub.tabs || sub.sections > 1 || sub.over !== 0 || !back?.chev || back.h < 44 || marked !== 'More' || shownHash() !== '/more') r.subs.push({ name, ...sub, back, marked, at: shownHash() })
    }
    // going in slides the sub-page in from the right, the old one out to the left; back the other way
    const slide = async (act) => {
      await page.evaluate(() => {
        window.__x = []
        const until = performance.now() + 700
        const tick = () => {
          const f = [...document.querySelectorAll('.page-frame')]
          const now = f.find((e) => !e.inert), old = f.find((e) => e.inert)
          if (now && old) window.__x.push([Math.round(now.getBoundingClientRect().left), Math.round(old.getBoundingClientRect().left), document.documentElement.scrollWidth])
          if (performance.now() < until) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      await act()
      await pause(800)
      return page.evaluate(() => window.__x)
    }
    const oneWay = (xs, sign) => xs.length > 2 && xs.some(([x]) => x * sign > 20) && xs.every(([x, o, w], i) => x * sign >= 0 && o * sign <= 0 && w === innerW && (i === 0 || (x - xs[i - 1][0]) * sign <= 0))
    const innerW = width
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
    r.leave = { asks: await page.locator('.modal h2').textContent().catch(() => null) }
    await page.getByRole('button', { name: 'Keep editing' }).click()
    await pause(300)
    r.leave.kept = await page.locator('[data-setting="new_per_day"] input').inputValue()
    await page.goBack()
    await page.waitForSelector('.modal', { timeout: 3000 }).catch(() => {})
    await pause(300)
    r.leave.browserBack = shownHash() === '/settings?section=review' && await page.locator('.modal').count() === 1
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
    r.sheet = await page.evaluate(() => { const b = document.querySelector('.command').getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round).join() })
    await page.locator('.command input').pressSequentially('lapse')
    await pause(500)
    r.found = await page.evaluate(() => [...document.querySelectorAll('.command-option .command-main')].map((t) => t.textContent))
    await page.locator('.command-option', { hasText: 'Lapse multiplier' }).tap()
    await page.waitForSelector('[data-setting="param-lapse_multiplier"]', { timeout: 5000 }).catch(() => {})
    await pause(800)
    r.opened = await page.evaluate(() => {
      const f = document.querySelector('[data-setting="param-lapse_multiplier"]')
      const b = f?.getBoundingClientRect()
      return { tab: document.querySelector('.page-frame:not([inert]) h1')?.textContent, inView: !!b && b.top >= 0 && b.bottom <= innerHeight, focused: !!f && f.contains(document.activeElement), sections: document.querySelectorAll('.settings-sections > .card-block, .settings-sections > section').length }
    })
    // "Mode" is the Theme row of More; a swipe on a sub-page goes nowhere
    await page.locator('.page-search').tap()
    await page.waitForSelector('.command input')
    await page.locator('.command input').pressSequentially('system')
    await page.locator('.command-option').filter({ has: page.locator('.command-main', { hasText: /^Mode$/ }) }).tap()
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
      return a ? { under: [a, ...a.querySelectorAll('*')].some((e) => getComputedStyle(e).textDecorationLine.includes('underline')), chev: !!a.querySelector('.glist-chev'), tab: [...a.querySelectorAll('.num')].every((e) => getComputedStyle(e).fontVariantNumeric.includes('tabular')) } : null
    })
    // the character panel: one block a card, its due date whole; Back a 44 px chevron
    await go(page, '#/library/characters')
    await page.waitForSelector('.glist-row')
    await page.locator('.glist-row').first().tap()
    await page.waitForSelector('aside.peek .peek-cards', { timeout: 5000 }).catch(() => {})
    await pause(600)
    r.panel = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.peek-cards > li')]
      return { blocks: items.length, due: items.some((li) => /Due \d/.test(li.textContent)), cut: items.flatMap((li) => [...li.querySelectorAll('*')]).filter((e) => e.scrollWidth > e.clientWidth + 1).length }
    })
    r.back = await chevron('aside.peek .peek-back')
    await page.locator('aside.peek .peek-back').tap()
    await pause(500)
    r.plus = await page.evaluate(() => { const b = document.querySelector('.lib-head-actions .toolbar-new'); const c = getComputedStyle(b); return { bg: c.backgroundColor, radius: c.borderRadius, fabs: [...document.querySelectorAll('.app *')].filter((e) => getComputedStyle(e).backgroundColor === getComputedStyle(document.querySelector('.bar-review') ?? document.body).backgroundColor && e.getBoundingClientRect().width > 30 && e.closest('main')).length } })
    // stacked tables: Import and backup's tables are label and value blocks, no wider than the screen
    await go(page, '#/import')
    await pause(600)
    r.tables = await page.evaluate(() => [...document.querySelectorAll('table.data-table.stack')].map((t) => ({ block: getComputedStyle(t.querySelector('tr') ?? t).display, over: Math.round(t.getBoundingClientRect().right - innerWidth) })))
    await go(page, '#/characters/new')
    await pause(500)
    r.formBack = await chevron('.back-link')
    const allSearch = Object.values(r.search).every((v) => v && Math.abs(v.right) <= 1 && v.size === 44 && v.line && v.apart)
    step('390 px: a search button at the top right of every page header (on the content\'s right edge), 44 px, on the title\'s line, or the back link\'s on a page under More',
      allSearch, JSON.stringify(r.search))
    step('390 px: More is a page: three groups and About, an icon and a chevron a row (44 px or taller), Light, Dark, System in the Theme row, the version last',
      r.more.groups.map((g) => g.split(', ')[0]).join() === 'Look and names,Study,Data,About' && /^Data, Import and backup, Resources, Reset progress$/.test(r.more.groups[2]) && r.more.groups[3] === 'About, Source code'
        && r.more.links && r.more.low >= 44 && r.more.over === 0 && r.more.icons <= 1 && r.more.theme === 'Light,Dark,System' && r.more.oneLine && r.more.version === `Ziying ${r.more.about}`
        && r.theme[0] !== r.theme[1] && r.theme[2] === '/more' && r.settings === 'More', JSON.stringify({ more: r.more, theme: r.theme, settings: r.settings }))
    step('390 px: each row opens its own page with a back chevron to More, no tab strip, one section, More still marked; a swipe there goes nowhere',
      r.subs.length === 0 && r.noSwipe === 'Vocabulary', JSON.stringify({ wrong: r.subs, noSwipe: r.noSwipe }))
    step('390 px: a sub-page slides in from the right and back out to it, the page never wider than the screen', oneWay(r.push, 1) && oneWay(r.pop, -1), JSON.stringify({ push: r.push, pop: r.pop }))
    step('390 px: unsaved settings ask "Discard changes?" from the back chevron and the browser\'s Back; Keep editing keeps them, Discard saves nothing',
      r.leave.asks === 'Discard changes?' && r.leave.kept === '77' && r.leave.browserBack && r.leave.at === '/more' && r.leave.saved !== 77, JSON.stringify(r.leave))
    step('390 px: the search opens over the whole screen; "lapse" finds Lapse multiplier, which opens Scheduler at it, in view and focused; Mode opens More\'s Theme row',
      r.sheet === `0,0,${width},${height}` && r.found.includes('Lapse multiplier') && r.opened.tab === 'Scheduler' && r.opened.sections === 1 && r.opened.inView && r.opened.focused && r.mode,
      JSON.stringify({ sheet: r.sheet, found: r.found, opened: r.opened, mode: r.mode }))
    step('390 px: a swipe on Characters goes to Words', r.list === '/library/words', r.list)
    step('390 px: list rows: the item column 48 to 96 px, the details whole, a chevron; Recent sessions not underlined, a chevron, tabular figures',
      r.rows.lead >= 48 && r.rows.lead <= 96 && r.rows.cut === 0 && r.rows.chev && r.sessions && !r.sessions.under && r.sessions.chev && r.sessions.tab,
      JSON.stringify({ rows: r.rows, sessions: r.sessions }))
    step('390 px: the character panel shows a block a card with its due date whole; Back is a 44 px chevron there and on form pages',
      r.panel.blocks > 0 && r.panel.due && r.panel.cut === 0 && r.back?.chev && r.back.w === 44 && r.formBack?.chev && r.formBack.h >= 44,
      JSON.stringify({ panel: r.panel, back: r.back, formBack: r.formBack }))
    step('390 px: "+" by the title is a plain icon button (no fill); tables are stacked blocks no wider than the screen',
      /rgba\(0, 0, 0, 0\)|transparent/.test(r.plus.bg) && r.tables.length > 0 && r.tables.every((t) => t.block === 'block' && t.over <= 0), JSON.stringify({ plus: r.plus, tables: r.tables }))
    await context.close()
  }
}

// ------------------------------------------------------------------ popovers over everything
/** Every item of the open box `sel` that is not itself at its own centre point (something covers it there). */
const covered = (page, sel, items) => page.evaluate(([s, i]) => [...document.querySelectorAll(`${s} ${i}`)].filter((e) => {
  const r = e.getBoundingClientRect()
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  return !(hit && (e === hit || e.contains(hit)))
}).map((e) => e.textContent), [sel, items])

async function layers(browser) {
  const boxOf = (page, sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width } })
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
    const { context, page } = await newPage(browser, { width, height })
    await go(page, '#/')
    const today = page.getByRole('button', { name: 'More for today' })
    await today.click()
    await pause(300)
    const bad = await covered(page, '.menu-pop', '.menu-item')
    const m = await page.evaluate(() => {
      const menu = document.querySelector('.menu-pop')
      const rect = (e) => e.getBoundingClientRect()
      const text = (e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect() }
      const rows = [...menu.querySelectorAll('.menu-item')]
      const heads = [...menu.querySelector('.menu-head').children].slice(1)
      const spread = (xs) => Math.max(...xs) - Math.min(...xs)
      const column = (i) => spread([text(heads[i]).right, ...rows.map((r) => r.querySelectorAll('.menu-count')[i]).filter((c) => c.textContent).map((c) => text(c).right)])
      const line = (e) => { const g = document.createRange(); g.selectNodeContents(e); return new Set([...g.getClientRects()].map((r) => Math.round(r.top))).size }
      const counts = [...menu.querySelectorAll('.menu-count')].filter((c) => c.textContent)
      const ink = getComputedStyle(menu.querySelector('.menu-item:not(:disabled)')).color
      return {
        n: rows.length, parent: menu.parentElement.tagName, width: rect(menu).width, inside: rect(menu).left >= 8 && rect(menu).right <= innerWidth - 8,
        lines: Math.max(...rows.map((r) => line(r.firstElementChild))), heights: spread(rows.map((r) => rect(r).height)), due: column(0), fresh: column(1),
        numbers: counts.every((c) => /^[\d,.\s]+$/.test(c.textContent) && getComputedStyle(c).fontVariantNumeric === 'tabular-nums'),
        tones: counts.every((c) => (getComputedStyle(c).color === ink) === (c.textContent !== '0')),
        divider: menu.querySelector('hr')?.previousElementSibling === rows[4] && menu.querySelector('hr').nextElementSibling === rows[5],
        focus: document.activeElement === rows.find((r) => !r.disabled), headFocusable: menu.querySelector('.menu-head').matches('[tabindex], button, a'),
      }
    })
    step(`${width} px: Today's ⋯ menu lies over everything: at each item's centre is the item itself`, bad.length === 0 && m.n === 8 && m.parent === 'BODY', JSON.stringify({ bad, n: m.n, parent: m.parent }))
    step(`${width} px: Today's ⋯ menu: 280 px at least, one line a label, Due and New right-aligned in columns, 0 muted, a divider after the card types`,
      m.width >= 280 && m.inside && m.lines === 1 && m.heights < 1 && m.due <= 1 && m.fresh <= 1 && m.numbers && m.tones && m.divider && m.focus && !m.headFocusable, JSON.stringify(m))
    if (width === 1440) await page.screenshot({ path: join(out, 'today-menu.png') })

    // it follows its button on scroll, closes once the button is out of view, and gives the focus back
    const gap = async () => { const [b, p] = [await today.evaluate((e) => e.getBoundingClientRect().toJSON()), await boxOf(page, '.menu-pop')]; return { y: p.top - b.bottom, x: p.right - b.right } }
    await page.evaluate(() => window.__pageTo(30))
    await pause(100)
    const scrolled = await gap()
    await page.evaluate(() => window.__pageTo(700))
    await pause(400)
    const gone = await page.locator('.menu-pop').count() === 0
    const back = await today.evaluate((e) => document.activeElement === e)
    step(`${width} px: the menu follows its button on scroll, closes when it scrolls out of view, and the button has the focus again`,
      Math.abs(scrolled.y - 4) <= 1 && gone && back, JSON.stringify({ scrolled, gone, back }))

    // the other boxes: nothing covers their choices either
    const over = {}
    if (width >= 760) {
      await page.evaluate(() => window.__pageTo(0))
      await page.getByRole('button', { name: /^More for next/ }).click()
      await pause(300)
      over.forecast = await covered(page, '.menu-pop', '.menu-item')
      await page.keyboard.press('Escape')
      await go(page, '#/library/characters')
      for (const [name, sel, items] of [['Filter', '.filter-pop', '.pick-option'], ['Display', '.display-pop', '.pop-label, .pop-actions .btn']]) {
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
      return [...document.querySelectorAll('.combo-list li')].filter((e) => {
        const r = e.getBoundingClientRect(); const y = r.top + r.height / 2
        return y > b.top && y < b.bottom && !e.contains(document.elementFromPoint(r.left + r.width / 2, y))
      }).map((e) => e.textContent)
    })
    step(`${width} px: Filter, Display, Select, the other ⋯ menu and a picker's list are covered by nothing`, Object.values(over).every((v) => v.length === 0) && combo, JSON.stringify({ over, combo }))
    await context.close()
  }

  // keyboard, a resize while open, and flipping above the button where there is no room under it
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  const today = page.getByRole('button', { name: 'More for today' })
  const at = () => page.evaluate(() => document.activeElement.textContent)
  await today.focus()
  await page.keyboard.press('Enter')
  await pause(250)
  const keys = [await at()]
  for (const k of ['ArrowDown', 'End', 'ArrowDown', 'ArrowUp', 'Home']) { await page.keyboard.press(k); keys.push(await at()) }
  await page.keyboard.press('Escape')
  await pause(250)
  const esc = await today.evaluate((e) => document.activeElement === e)
  await page.keyboard.press('Enter')
  await pause(250)
  await page.keyboard.press('Tab')
  await pause(250)
  const tab = { closed: await page.locator('.menu-pop').count() === 0, inPage: await page.evaluate(() => !!document.activeElement.closest('main')) }
  await today.click()
  await pause(250)
  await page.getByRole('menuitem', { name: /^Review by level/ }).click()
  await page.waitForSelector('.modal')
  await pause(300)
  await page.keyboard.press('Escape')
  await pause(350)
  const dialog = await today.evaluate((e) => document.activeElement === e)
  step('the ⋯ menu from the keyboard: arrows, Home and End move and wrap, Esc gives the focus back, Tab goes on; so does a dialog opened from it',
    keys[0] === keys[3] && keys[0] === keys[5] && keys[2] === keys[4] && keys[1] !== keys[0] && esc && tab.closed && tab.inPage && dialog, JSON.stringify({ keys, esc, tab, dialog }))

  await today.click()
  await pause(250)
  const inside = async () => page.evaluate(() => {
    const [p, b] = [document.querySelector('.menu-pop'), document.querySelector('[aria-label="More for today"]')].map((e) => e.getBoundingClientRect())
    return { x: Math.round(p.right - b.right), under: Math.round(p.top - b.bottom), over: Math.round(b.top - p.bottom), fits: p.left >= 8 && p.top >= 8 && p.bottom <= innerHeight - 8 && p.right <= innerWidth - 8 }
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
  step('the menu follows its button through a resize, inside the window, and opens above it where there is no room below',
    resized.fits && Math.abs(resized.x) <= 1 && resized.under === 4 && flipped.over === 4 && flipped.top >= 8, JSON.stringify({ resized, flipped }))
  await context.close()
}

// ------------------------------------------------------------------ rating: a wrong input is seen, undone and traced
/** C clears the free canvas; a double press does not rate; every answer says how it was given; the toast names it with
 *  Undo and covers no button; a rating is changed in the summary. */
async function ratingRound(browser) {
  const { settings: was } = await get('/api/settings')
  await put('/api/settings', { free_drawing: true, new_per_day: 500 })
  const start = async (page) => {
    await go(page, '#/review?mode=new&kinds=scene_write')
    await page.waitForSelector('.drawpad canvas')
    await pause(300)
  }
  const spy = (page) => {
    const sent = []
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/answer')) { const b = JSON.parse(r.postData()); sent.push([b.rating, b.source]) } })
    return sent
  }
  const title = (page) => page.locator('.toast-title').allTextContents()
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  const sent = spy(page)
  await start(page)
  const ink = () => page.evaluate(() => { const c = document.querySelector('.drawpad canvas'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v) => v > 0) })
  await page.keyboard.type('c') // in the Character field: a letter
  const typed = await page.inputValue('input[aria-label="Character"]')
  const box = await page.locator('.drawpad canvas').boundingBox()
  await page.mouse.move(box.x + 40, box.y + 40)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + 160, { steps: 5 })
  await page.mouse.up()
  const drawn = await ink()
  await page.keyboard.press('c')
  const cleared = !(await ink())
  const label = await page.locator('.drawpad .btn').textContent()
  step('Scene (write): C types a letter in the field and, after drawing, clears the canvas; the Clear button shows C',
    typed === 'c' && drawn && cleared && label === 'Clear C', JSON.stringify({ typed, drawn, cleared, label }))

  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter') // a double press
  await page.waitForSelector('.rating-buttons')
  await pause(400)
  const early = sent.length
  await page.keyboard.press('4')
  await page.waitForSelector('.toast-box')
  const easy = await title(page)
  await page.waitForSelector('.reveal-row')
  const undo = page.waitForResponse((r) => r.url().endsWith('/undo'), { timeout: 5000 }).then((r) => r.status(), () => null)
  await page.keyboard.press('Control+z') // from the next card's empty field
  const undone = { status: await undo }
  await page.waitForSelector('.toast', { timeout: 5000 })
  undone.toasts = await title(page)
  step('a double Enter shows the answer without rating it; key 4 is stored as such, its toast names the rating and the interval, Ctrl+Z takes both back',
    early === 0 && JSON.stringify(sent) === '[[4,"key:Digit4"]]' && easy.length === 1 && /^Too easy, \d+ days$/.test(easy[0]) && undone.status === 200 && undone.toasts.length === 0,
    JSON.stringify({ early, sent, easy, undone }))

  await page.keyboard.press('Enter')
  await pause(400)
  await page.click('.rate-1')
  await page.waitForSelector('.toast-box')
  const wrong = await title(page)
  await page.waitForSelector('.reveal-row')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.ratings-table')
  await pause(300)
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.ratings-table tbody tr')].map((r) => [r.querySelector('.select-text').textContent, r.querySelector('td.num').textContent]))
  const first = { rows: await rows(), toasts: await title(page) }
  await page.locator('.ratings-table .select-btn').first().focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('.select-pop')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.toast-box')
  const changed = { rows: await rows(), toasts: await title(page), hash: await page.evaluate(() => location.hash) }
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.waitForFunction(() => document.querySelector('.ratings-table .select-text')?.textContent === 'Incorrect', null, { timeout: 8000 }).catch(() => {})
  const back = await rows()
  step('a click is stored as a click; the summary lists the rating, changes it from the keyboard and takes the change back with Undo',
    JSON.stringify(sent[1]) === '[1,"click"]' && wrong[0] === 'Incorrect, 5 minutes' && first.toasts.length === 0 && JSON.stringify(first.rows) === '[["Incorrect","5 minutes"]]' &&
    changed.rows.length === 1 && changed.rows[0][0] === 'Too easy' && /: Too easy, \d+ days$/.test(changed.toasts[0]) && changed.hash.startsWith('#/summary/') &&
    JSON.stringify(back) === JSON.stringify(first.rows), JSON.stringify({ sent, wrong, first, changed, back }))
  await context.close()

  const phone = await newPage(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true })
  const p = phone.page, tapped = spy(p)
  await start(p)
  await p.locator('.reveal-row .btn').tap()
  await p.waitForSelector('.rating-buttons')
  await pause(400)
  await p.locator('.rate-3').tap()
  await p.waitForSelector('.toast-box')
  await p.waitForSelector('.reveal-row')
  // the toast over the controls: on the next prompt as it opens, and on an answer scrolled to its ratings
  const covered = () => p.evaluate(() => {
    const t = document.querySelector('.toast-box')?.getBoundingClientRect()
    if (!t) return null
    return [...document.querySelectorAll('.review button')].filter((b) => {
      const r = b.getBoundingClientRect()
      return r.width > 0 && getComputedStyle(b).visibility !== 'hidden' && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top
    }).map((b) => b.textContent)
  })
  await pause(250)
  const prompt = await covered()
  await p.locator('.reveal-row .btn').tap()
  await p.waitForSelector('.rating-buttons')
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await pause(250)
  const answer = await covered()
  step('phone: a tap is stored as a tap; the toast covers no button, on the next prompt or on an answer scrolled to its ratings',
    JSON.stringify(tapped) === '[[3,"tap"]]' && prompt?.length === 0 && answer?.length === 0, JSON.stringify({ tapped, prompt, answer }))
  await phone.context.close()
  await put('/api/settings', { free_drawing: was.free_drawing, new_per_day: was.new_per_day })
}

const browser = await chromium.launch()
let files = []
try {
  // WALK_SETUP=done: against an app this run's setup has already filled (a second run of WALK_ONLY checks)
  if (process.env.WALK_SETUP !== 'done') await setup(browser)
  const ROUNDS = {
    filters, linked: linkedObjects, forms: formPages, spacing, sidebarFold, round6, foldRealtime, round8, round9, v062, navigation,
    levels, characters, columns, review, sidebarChrome, popovers, layers, round3, round4, round5, ux: uxRound, motion: motionRound,
    mobile: mobileRound, batch: batchRound, rating: ratingRound,
    screenshots: async (b) => { files = await screenshots(b); files.push(...(await bigDashboard(b))) },
  }
  // WALK_ONLY=layers,ux: setup and those rounds only (each part of a split run needs an app of its own)
  const only = process.env.WALK_ONLY?.split(',') ?? Object.keys(ROUNDS)
  const unknown = only.filter((n) => !ROUNDS[n])
  if (unknown.length) throw new Error(`WALK_ONLY: no round called ${unknown.join(', ')}; there are ${Object.keys(ROUNDS).join(', ')}`)
  for (const n of only) await ROUNDS[n](browser)
} finally {
  await browser.close()
}
writeFileSync(join(out, 'walkthrough.json'), JSON.stringify({ steps, errors, files }, null, 2))
console.log(`\n${steps.filter((s) => s.ok).length}/${steps.length} steps ok; ${errors.length} console errors`)
for (const e of errors) console.log(`  error: ${e}`)
process.exit(steps.every((s) => s.ok) && errors.length === 0 ? 0 : 1)
