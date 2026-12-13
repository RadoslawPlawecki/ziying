// The v0.6.1 interface, driven like a person would, with the checks of the v0.6.1 spec:
//   - collapse and expand the sidebar on video; every transition is also stepped frame by frame (the CSS
//     transitions paused and moved 25 ms at a time) and the icons and the page width are measured in every
//     frame: no icon may move sideways and the page may not reflow; the collapse button stays inside the sidebar;
//   - the sidebar header and footer: collapsed, the logo is the expand button (字, » on hover and keyboard focus),
//     one control that keeps the focus; the footer row; no two controls overlap, expanded or collapsed;
//   - popovers, menus and dialogs (Display, Filter, ⋯, search, a guest's dialog) open with pop-in (140 ms) and
//     stay until their close animation (100 ms) has run; Display and Filter on video and frame by frame;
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
//     Incorrect shakes, says why and saves nothing; a stroke drawn backwards says "Wrong direction";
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

async function setup(browser) {
  const form = new FormData()
  form.append('file', new Blob([JSON.stringify(demoContent())], { type: 'application/json' }), 'demo.json')
  form.append('dry_run', 'false')
  const rep = await call('POST', '/api/import', form)
  if (!rep.applied) {
    const { counts, changes, ...rest } = rep
    throw new Error(`import failed: ${JSON.stringify(rest).slice(0, 800)}`)
  }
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
const spread = (xs) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0)

async function newPage(browser, viewport, extra = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...extra })
  const page = await context.newPage()
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${page.url()}: ${m.text()}`) })
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`))
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`) })
  return { context, page }
}
async function go(page, path) {
  await page.goto(`${base}/${path}`, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  await pause(250)
}

/** Positions that must not move sideways while the sidebar folds: every row icon (and the mode icon, first in
 *  the footer row). The page keeps its width while the sidebar moves and reflows once at the end (wider when
 *  collapsed). The collapse button may move, but must stay inside the sidebar. */
const measureShell = () => {
  const r = (el) => el.getBoundingClientRect()
  const icons = [...document.querySelectorAll('.sidebar .nav-item > svg, .sidebar .side-search > svg, .sidebar .mode-toggle > svg')].map((e) => r(e).left)
  const tog = r(document.querySelector('.sidebar .collapse-toggle'))
  const pg = document.querySelector('main .page')
  const side = r(document.querySelector('.sidebar'))
  return { icons, togIn: tog.left >= side.left && tog.right <= side.right && tog.width > 0, pageW: pg ? r(pg).width : null, sideW: side.width }
}

/** Starts the CSS transitions with `action`, pauses them, and steps them 25 ms at a time; measures each frame
 *  and saves it as an image. */
async function stepTransition(page, action, framesDir, prefix) {
  await action()
  const frames = []
  await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() })
  for (let t = 0; t <= 300; t += 25) {
    await page.evaluate((ms) => { for (const a of document.getAnimations()) a.currentTime = ms }, t)
    frames.push({ t, ...(await page.evaluate(measureShell)) })
    await page.screenshot({ path: join(framesDir, `${prefix}-${String(t).padStart(3, '0')}ms.png`), clip: { x: 0, y: 0, width: 720, height: 900 } })
  }
  await page.evaluate(() => { for (const a of document.getAnimations()) a.finish() })
  await pause(400) // the page takes its new width under a 120 ms crossfade
  frames.push({ t: 'end', ...(await page.evaluate(measureShell)) })
  return frames
}

function checkFrames(name, frames) {
  const worst = Math.max(...frames[0].icons.map((_, i) => spread(frames.map((f) => f.icons[i]))))
  const togOut = frames.filter((f) => !f.togIn).length
  // the width moves for 200 ms (folding: after the labels' 80 ms); then the page reflows
  const moving = frames.filter((f) => f.t !== 'end' && f.t < (name === 'collapse' ? 280 : 200))
  const pageW = spread(moving.map((f) => f.pageW).filter((x) => x != null))
  const end = frames[frames.length - 1].pageW
  const grew = name === 'collapse' ? end > moving[0].pageW + 100 : end < moving[0].pageW - 100
  const widths = frames.map((f) => Math.round(f.sideW))
  step(`${name}: the icons keep their x in every frame, the button stays inside; the page reflows once, at the end`,
    worst < 0.5 && togOut === 0 && pageW < 0.5 && grew && new Set(widths).size > 2,
    `icon drift ${worst.toFixed(2)} px, button outside in ${togOut} frames, page width ${pageW.toFixed(2)} while moving, ${Math.round(moving[0].pageW)}→${Math.round(end)} at the end; sidebar ${widths.join('→')}`)
}

// ------------------------------------------------------------------ 1. the sidebar folding, on video
async function sidebarFold(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'xuan', dark_theme: 'xuan' })
  const videoDir = join(out, 'video')
  mkdirSync(videoDir, { recursive: true })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 }, { recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } })
  await go(page, '#/library/characters')
  const framesDir = join(out, 'fold-frames')
  mkdirSync(framesDir, { recursive: true })
  checkFrames('collapse', await stepTransition(page, () => page.click('.sidebar .collapse-toggle'), framesDir, 'collapse'))
  await pause(300)
  checkFrames('expand', await stepTransition(page, () => page.click('.sidebar .collapse-toggle'), framesDir, 'expand'))
  // then at full speed for the video, with [ as well
  await pause(400)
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
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const link = page.locator(`.sidebar a.nav-item[href="${href}"]`)
    await link.hover()
    await pause(150) // hovering loads the data ahead
    await link.click()
    await page.waitForFunction((h) => window.location.hash === h, href)
    await pause(450)
    const current = await page.locator('.sidebar a[aria-current="page"] .nav-text').textContent()
    const y = await page.evaluate(() => window.scrollY)
    step(`click ${label}: current item, starts at the top`, current === label && y === 0, `scrollY ${y}`)
  }
  const blank = await page.evaluate(() => window.__blank)
  step('no blank frame and no placeholder while moving between pages', blank.length === 0, blank.slice(0, 5).join('; '))
  // Back restores where the page was left
  await page.click('.sidebar a.nav-item[href="#/library/places"]')
  await pause(500)
  await page.evaluate(() => window.scrollTo(0, 300))
  await pause(100)
  const left = await page.evaluate(() => window.scrollY)
  await page.click('.sidebar a.nav-item[href="#/library/guests"]')
  await pause(500)
  const top = await page.evaluate(() => window.scrollY)
  await page.goBack()
  await pause(600)
  const back = await page.evaluate(() => window.scrollY)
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
    await page.locator('h1').first().click().catch(() => {})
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
  const y = await page.evaluate(() => window.scrollY)
  const open = await page.locator('.glist-head:has(.current-tag) .glist-toggle').getAttribute('aria-expanded')
  step('Levels opens at the top (scrollY 0) with the current level open', y === 0 && open === 'true', `scrollY ${y}`)
  // open and close a folded level: nothing above it moves, in any frame
  const heads = page.locator('.glist-toggle')
  const n = await heads.count()
  let idx = -1
  for (let i = 0; i < n; i++) if ((await heads.nth(i).getAttribute('aria-expanded')) === 'false') { idx = i; break }
  if (idx < 0) idx = n - 1
  const probe = (i) => {
    const hs = [...document.querySelectorAll('.glist-head')]
    return { h1: document.querySelector('h1').getBoundingClientRect().top, own: hs[i].getBoundingClientRect().top, above: hs.slice(0, i).map((h) => h.getBoundingClientRect().top), y: window.scrollY, h: document.querySelectorAll('.glist-group')[i].getBoundingClientRect().height }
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
  await page.locator('h1').click()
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
  step('Enter opens the peek panel; J/K move the selection and the panel follows',
    width === 420 && listRight <= 1440 - 420 && t1 !== t2 && t3 === t1, `${t1} → ${t2} → ${t3}; list ends at ${Math.round(listRight)}`)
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
    const xs = await page.evaluate(() => [...document.querySelectorAll('.glist-row .cell-status .st-chip')].map((e) => e.getBoundingClientRect().left))
    const labels = await page.evaluate(() => [...new Set([...document.querySelectorAll('.glist-row .cell-status .st-chip')].map((e) => e.textContent))])
    let spots = 0
    if (name === 'Places') {
      spots = await page.evaluate(() => {
        const cols = [...document.querySelectorAll('.glist-row')].map((r) => [...r.querySelectorAll('.cell-spot')].map((c) => c.getBoundingClientRect().left))
        return Math.max(...cols[0].map((_, i) => { const v = cols.map((c) => c[i]); return Math.max(...v) - Math.min(...v) }))
      })
    }
    step(`${name}: status chips start at the same x in every row`, xs.length > 2 && spread(xs) < 0.5 && spots < 0.5,
      `${xs.length} rows, x spread ${spread(xs).toFixed(2)} px, statuses ${labels.join('/')}${name === 'Places' ? `; spot columns spread ${spots.toFixed(2)} px` : ''}`)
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
  await page.evaluate(() => window.scrollTo(0, 0))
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
  await page.locator('h1').click()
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
const openAnim = (page, sel) => page.locator(sel).evaluate((e) => e.getAnimations().map((a) => `${a.animationName} ${a.effect.getTiming().duration}ms`).join(', '))

async function popovers(browser) {
  const videoDir = join(out, 'video')
  mkdirSync(videoDir, { recursive: true })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 }, { recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } })
  const frames = join(out, 'popover-frames')
  mkdirSync(frames, { recursive: true })
  await go(page, '#/library/characters')
  const clip = { clip: { x: 236, y: 100, width: 760, height: 520 } }
  const widths = []
  for (const [name, sel] of [['Display', '.display-pop'], ['Filter', '.filter-pop']]) {
    const trigger = page.getByRole('button', { name, exact: true })
    // frame by frame: opening (0–140 ms) and closing (0–100 ms)
    await trigger.click()
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() })
    const seen = []
    for (const t of [0, 35, 70, 105, 140]) {
      await page.evaluate((ms) => { for (const a of document.getAnimations()) a.currentTime = ms }, t)
      seen.push(await page.locator(sel).evaluate((e) => Number(getComputedStyle(e).opacity).toFixed(2)))
      await page.screenshot({ path: join(frames, `${name.toLowerCase()}-open-${String(t).padStart(3, '0')}ms.png`), ...clip })
    }
    await page.evaluate(() => { for (const a of document.getAnimations()) a.finish() })
    await pause(60)
    widths.push(await page.locator(sel).evaluate((e) => e.getBoundingClientRect().width))
    if (name === 'Display') {
      const rows = await page.evaluate(() => {
        const p = document.querySelector('.display-pop')
        const sort = p.querySelector('.pop-sort')
        const [sel, dir] = [sort.querySelector('select'), sort.querySelector('.pop-dir')].map((e) => e.getBoundingClientRect())
        return { labels: [...p.querySelectorAll('.pop-label')].map((l) => Math.round(l.getBoundingClientRect().height)), sortLine: Math.abs(sel.top + sel.height / 2 - (dir.top + dir.height / 2)) < 0.5, dir: [dir.width, dir.height], pad: getComputedStyle(p).padding }
      })
      step('Display: 32 px rows, the sort select and its 32 × 32 direction button on one line, 12 px padding',
        rows.labels.every((h) => h === 32) && rows.sortLine && rows.dir.join() === '32,32' && rows.pad === '12px', JSON.stringify(rows))
      await page.screenshot({ path: join(out, 'display-popover.png'), ...clip })
    }
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() })
    await page.keyboard.press('Escape')
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() })
    const leaving = []
    for (const t of [0, 25, 50, 75, 100]) {
      await page.evaluate((ms) => { for (const a of document.getAnimations()) a.currentTime = ms }, t)
      leaving.push(await page.locator(sel).evaluate((e) => Number(getComputedStyle(e).opacity).toFixed(2)).catch(() => 'gone'))
      await page.screenshot({ path: join(frames, `${name.toLowerCase()}-close-${String(t).padStart(3, '0')}ms.png`), ...clip })
    }
    await page.evaluate(() => { for (const a of document.getAnimations()) a.play() })
    await pause(250)
    const gone = (await page.locator(sel).count()) === 0
    step(`${name}: opens over 140 ms (fade and grow) and stays until its 100 ms close has run`,
      Number(seen[0]) < 0.05 && Number(seen.at(-1)) > 0.99 && Number(leaving[0]) > 0.95 && Number(leaving[3]) < 0.5 && gone,
      `opening ${seen.join(' → ')}; closing ${leaving.join(' → ')}`)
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
  const menuIn = await openAnim(page, '.menu-pop')
  await pause(200)
  const menu = await closesSmoothly(page, '.menu-pop', () => page.keyboard.press('Escape'))
  await page.keyboard.press('/')
  await page.waitForSelector('.command')
  const searchIn = await openAnim(page, '.command')
  await pause(200)
  const search = await closesSmoothly(page, '.command', () => page.keyboard.press('Escape'))
  await go(page, '#/library/guests?group=none')
  await page.locator('h1').click()
  await page.keyboard.press('j')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.modal')
  const dialogIn = await openAnim(page, '.modal')
  await pause(250)
  const dialog = await closesSmoothly(page, '.modal', () => page.keyboard.press('Escape'))
  const ok = (c) => c.during?.leaving && c.gone
  step('⋯ menu, search and a guest dialog: open with pop-in, close with their animation before they go',
    [menu, search, dialog].every(ok) && [menuIn, searchIn, dialogIn].every((a) => a.includes('pop-in 140ms')),
    `menu ${menuIn} ${JSON.stringify(menu)}; search ${searchIn} ${JSON.stringify(search)}; dialog ${dialogIn} ${JSON.stringify(dialog)}`)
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
    await page.locator('.t-forecast .fc-bar').first().hover()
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

async function bigDashboard(browser) {
  await bigSeed()
  const files = []
  for (const [name, mode, theme] of [['xuan-paper', 'light', 'xuan'], ['focus-dark', 'dark', 'focus']]) {
    await put('/api/settings', { appearance_mode: mode, light_theme: mode === 'light' ? theme : 'xuan', dark_theme: mode === 'dark' ? theme : 'xuan' })
    const { context, page } = await newPage(browser, { width: 1440, height: 900 })
    await go(page, '#/')
    const m = await page.evaluate(() => {
      const tile = document.querySelector('.t-wall')
      const sc = document.querySelector('.mosaic-scroll')
      return { tile: Math.round(tile.getBoundingClientRect().height), squares: document.querySelectorAll('.mq').length,
        levels: document.querySelectorAll('.mosaic-level').length, scroll: sc ? [sc.clientHeight, sc.scrollHeight] : null }
    })
    if (name === 'xuan-paper') {
      step('100 levels × 40 characters: every square drawn, the Characters tile at most 700 px high, the mosaic scrolls',
        m.tile <= 700 && m.squares >= 4000 && m.levels === 100 && m.scroll && m.scroll[1] > m.scroll[0], JSON.stringify(m))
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
  const wrong = await page.evaluate(() => [...document.querySelectorAll('.tc-row')].map((r) => ({
    cls: r.className, missing: r.querySelector('.tc-correct .d-missing')?.textContent ?? null,
    tone: r.querySelector('.tc-typed .d-tone')?.textContent ?? null, typed: r.querySelector('.tc-typed')?.textContent ?? null,
  })))
  step('Review: a wrong answer shows the correct one with the gap underlined and the typed one with the wrong tone marked',
    wrong.length === 2 && wrong[0].missing === 'e' && wrong[0].typed === 'You typed H' && wrong[1].tone === 'ǎ', `${hanzi}: ${JSON.stringify(wrong)}`)
  await page.keyboard.press('1')
  await page.waitForSelector('input[aria-label="Keyword"]')
  await page.fill('input[aria-label="Keyword"]', ` ${keyword.toLowerCase()} `)
  await page.fill('input[aria-label="Pinyin"]', pinyin)
  await page.keyboard.press('Enter')
  await page.waitForSelector('.typed-compare')
  const right = await page.evaluate(() => [...document.querySelectorAll('.tc-row')].map((r) => r.className.includes('tc-correct') && !!r.querySelector('.tc-ok svg')))
  step('Review: the same card answered right shows two checks', right.length === 2 && right.every(Boolean), JSON.stringify(right))
  const before = answers.length
  await page.keyboard.press('4')
  await pause(40)
  const refused = await page.evaluate(() => {
    const b = document.querySelector('.rate-4')
    return { cls: b.className, disabled: b.getAttribute('aria-disabled'), text: b.textContent, line: document.querySelector('.rate-refusal')?.textContent,
      live: document.querySelector('.rate-refusal')?.getAttribute('aria-live'), anim: getComputedStyle(b).animationName,
      order: [...document.querySelectorAll('.rating-buttons .rate')].map((x) => x.className.match(/rate-(\d)/)[1]).join('') }
  })
  await pause(300)
  step('Too easy after Incorrect: its reason in place of the interval; key 4 shakes it and says why; nothing is saved',
    refused.disabled === 'true' && refused.cls.includes('is-shaking') && refused.anim.startsWith('rate-shake') && refused.text.includes('Not after Incorrect') &&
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
    flash: !!document.querySelector('.stroke-flash'), dot: !!document.querySelector('.stroke-flash circle'), arrow: !!document.querySelector('.stroke-flash polygon') }))
  await pause(900)
  const gone = await q.page.evaluate(() => !document.querySelector('.stroke-flash'))
  step('writing quiz: a stroke drawn backwards says "Wrong direction" and flashes the stroke with its start and an arrow for 800 ms',
    quiz.msg === 'Wrong direction' && quiz.live === 'polite' && quiz.flash && quiz.dot && quiz.arrow && gone, `${JSON.stringify(quiz)}, flash gone ${gone}`)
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
  await page.locator('h1').click()
  await page.keyboard.press('g')
  await page.keyboard.press('r')
  await page.waitForSelector('.nothing-pop')
  const gr = await read()
  await page.mouse.click(900, 600)
  await pause(250)
  await go(page, '#/')
  await page.locator('h1').click()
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
  await page.locator('h1').click()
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
    await page.locator('h1').click()
    await page.keyboard.press('j')
    await page.keyboard.press('j')
    await page.keyboard.press('Enter')
    await page.waitForSelector('aside.peek .peek-card')
    await pause(900) // the stroke order plays
    await shot('characters-peek')
    await page.keyboard.press('Escape')
    await go(page, '#/library/words?group=none')
    await page.locator('h1').click()
    await page.keyboard.press('j')
    await page.keyboard.press('Enter')
    await page.waitForSelector('aside.peek .peek-card')
    await pause(400)
    await shot('words-peek')
    await page.keyboard.press('Escape')
    await go(page, '#/library/objects?group=none')
    await page.locator('.glist-row').nth(1).click()
    await page.waitForSelector('.dialog-two-col')
    await pause(1500) // the stroke order plays
    await shot('object-dialog')
    await page.setViewportSize({ width: 700, height: 900 })
    await pause(300)
    await shot('object-dialog-700')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.keyboard.press('Escape')
    await pause(200)
    await page.locator('.glist-row').nth(1).click()
    await page.waitForSelector('.dialog-two-col')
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

// ------------------------------------------------------------------ round 8
/** The fold at full speed: every animation frame (requestAnimationFrame, about 60 a second) records <main>'s
 *  left edge and the sidebar's width; the edge must move one way only, never more than 40 px in one frame,
 *  and the dashboard mosaic keeps its column count. */
async function foldRealtime(browser) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  const cols = () => page.evaluate(() => Number(document.querySelector('.mosaic')?.dataset.columns ?? 0))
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
  // and at exactly 60 frames a second: the transitions paused and stepped 16.7 ms at a time
  const stepped = async () => {
    await page.click('.sidebar .collapse-toggle')
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() })
    const xs = []
    for (let i = 0; i <= 18; i++) {
      await page.evaluate((ms) => { for (const a of document.getAnimations()) a.currentTime = ms }, (i * 1000) / 60)
      xs.push(await page.evaluate(() => ({ left: document.querySelector('main').getBoundingClientRect().left })))
    }
    await page.evaluate(() => { for (const a of document.getAnimations()) a.finish() })
    await pause(400)
    return xs
  }
  const before = await cols()
  const folding = verdict(await run(), -1)
  const folded = await cols()
  const unfolding = verdict(await run(), 1)
  const after = await cols()
  const fold60 = verdict(await stepped(), -1)
  const unfold60 = verdict(await stepped(), 1)
  const moves = (v) => v.oneWay && v.distinct >= 6 && v.from !== v.to
  step('fold at full speed (real frames) and stepped at 60 fps: <main>’s left edge moves one way, at most 40 px a 60 fps frame; the mosaic keeps its columns',
    moves(folding) && moves(unfolding) && moves(fold60) && moves(unfold60) && fold60.biggest <= 40 && unfold60.biggest <= 40 &&
    before === folded && folded === after && before > 0,
    `real frames: fold ${JSON.stringify(folding)}, unfold ${JSON.stringify(unfolding)}; 60 fps: fold ${JSON.stringify(fold60)}, unfold ${JSON.stringify(unfold60)}; mosaic columns ${before}/${folded}/${after}`)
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
    return { right: document.body.clientWidth - b.right, bottom: innerHeight - b.bottom, width: b.width, align: getComputedStyle(document.querySelector('.toast-text')).textAlign,
      titleLeft: Math.round(t.left - b.left), iconTop: Math.round(icon.top - t.top), hanzi: document.querySelector('.toast-title [lang="zh-CN"]')?.textContent }
  })
  await tp.hover('.toast-box')
  await pause(6000)
  const held = await tp.locator('.toast-box').count()
  await tp.mouse.move(700, 300)
  await pause(5400)
  const gone = await tp.locator('.toast-box').count()
  step('toast: bottom right (16 px), at most 420 px, left-aligned, the icon on the first line; paused while hovered, gone 5 s after',
    Math.abs(box.right - 16) < 1 && Math.abs(box.bottom - 16) < 1 && box.width <= 420 && box.align === 'left' && box.titleLeft < 50 &&
    Math.abs(box.iconTop) <= 3 && box.hanzi === '了' && held === 1 && gone === 0, `${JSON.stringify(box)}, held ${held}, then ${gone}`)
  await tc.close()
}

// ------------------------------------------------------------------ round 9
// The Characters tile: two columns, squares sized to the column, "n/m" per level, and a hovered square
// magnified to 48 px over the others without moving any of them. The peek card: the buttons' bottom on the
// stroke box's bottom. The Audio card: every reading row equally high. Every form: 6 px from a field to its
// helper text.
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
      const main = document.querySelector('.wall-split-main').getBoundingClientRect()
      const side = document.querySelector('.wall-split-side')
      const mosaic = document.querySelector('.mosaic')
      return { ratio: Math.round((main.width / document.querySelector('.wall-split').getBoundingClientRect().width) * 100),
        divider: getComputedStyle(side).borderLeftWidth, size: Number(mosaic.dataset.size),
        progress: [...document.querySelectorAll('.mosaic-progress')].map((p) => p.textContent),
        legendLeft: Math.round(document.querySelector('.wall-legend').getBoundingClientRect().left - main.left),
        sideHas: !!side.querySelector('.wall-level-label') }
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
    step('the Characters tile: mosaic left (about 60 %), the levels in progress right behind a hairline, squares 10 to 24 px, "n/m" per level, the legend left',
      tile.ratio >= 55 && tile.ratio <= 65 && tile.divider === '1px' && tile.size >= 10 && tile.size <= 24 &&
      tile.progress.length > 0 && tile.progress.every((p) => /^\d+\/\d+$/.test(p)) && tile.legendLeft <= 1 && tile.sideHas, JSON.stringify(tile))
    step('hovering a square magnifies it into a 48 px tile with the hanzi (700) and keyword and pinyin; no other square moves; it goes on leave',
      mag && mag.w === 48 && mag.h === 48 && mag.hanzi && mag.font === '700' && mag.label && moved === 0 && gone,
      `${JSON.stringify(mag)}; moved ${moved} of ${before.length}; gone ${gone}`)

    // the peek panel: the level chip, Edit and Close 32 px; the buttons' bottom on the stroke box's bottom
    await go(page, '#/library/characters?group=none')
    await page.locator('h1').click()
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
        btns, chip: document.querySelector('.peek-bar .level-chip')?.textContent,
        bar: [...document.querySelectorAll('.peek-bar .peek-edit, .peek-bar .peek-close')].map((b) => Math.round(b.getBoundingClientRect().height)),
        level: !!document.querySelector('.peek-level') }
    })
    step('the peek card: a 160 px stroke box, the keyword level with its top, the button row\'s bottom on its bottom (±1 px); Level as a chip in the bar, Edit and Close 32 px',
      pk.box.join() === '160,160' && Math.abs(pk.bottom) <= 1 && pk.top <= 1 && pk.btns.every((h) => h === pk.btns[0]) && /^Level \d+$/.test(pk.chip ?? '') &&
      pk.bar.join() === '32,32' && !pk.level, JSON.stringify(pk))
    await page.keyboard.press('Escape')

    // the Audio card of 好 (two readings and the recording): rows of 44 px, the buttons under the list
    const good = (await get('/api/content/characters')).find((c) => c.hanzi === '好')
    await go(page, `#/characters/${good.id}`)
    await page.waitForSelector('.audio-card .reading')
    await pause(300)
    const au = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.audio-card .reading')].map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10)
      const last = [...document.querySelectorAll('.audio-card .reading')].at(-1).getBoundingClientRect()
      const btn = document.querySelector('.audio-card .file-btn').getBoundingClientRect()
      const use = [...document.querySelectorAll('.audio-card .reading-action .btn')].map((b) => Math.round(b.getBoundingClientRect().height))
      return { rows, gap: Math.round(btn.top - last.bottom), use, chosen: document.querySelector('.reading.chosen .reading-chosen')?.textContent.trim(),
        recording: document.querySelector('.reading.recording .reading-action')?.textContent }
    })
    step('the Audio card: every reading row 44 px, "Use" 32 px, "Chosen" as text, the recording "Attached", the file buttons 16 px under the list',
      au.rows.length >= 2 && au.rows.every((h) => h === 44) && au.use.every((h) => h === 32) && au.chosen === 'Chosen' &&
      au.recording === 'Attached' && au.gap === 16, JSON.stringify(au))

    // every form: 6 px from a field to its helper text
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
    const bad = gaps.filter((g) => Math.abs(Number(g.split(' ').at(-1)) - 6) > 0.5)
    step('every form: 6 px between a field and its helper text (character editor, new word, place page, create dialog)',
      gaps.length >= 4 && bad.length === 0 && gaps.some((g) => g.startsWith('create dialog')), `${gaps.length} measured; ${bad.join('; ') || 'all 6'}`)
  } finally {
    await context.close()
  }
}

const browser = await chromium.launch()
let files = []
try {
  await setup(browser)
  await sidebarFold(browser)
  await round6(browser)
  await foldRealtime(browser)
  await round8(browser)
  await round9(browser)
  await navigation(browser)
  await levels(browser)
  await characters(browser)
  await columns(browser)
  await review(browser)
  await sidebarChrome(browser)
  await popovers(browser)
  await round3(browser)
  await round4(browser)
  await round5(browser)
  files = await screenshots(browser)
  files.push(...(await bigDashboard(browser)))
} finally {
  await browser.close()
}
writeFileSync(join(out, 'walkthrough.json'), JSON.stringify({ steps, errors, files }, null, 2))
console.log(`\n${steps.filter((s) => s.ok).length}/${steps.length} steps ok; ${errors.length} console errors`)
for (const e of errors) console.log(`  error: ${e}`)
process.exit(steps.every((s) => s.ok) && errors.length === 0 ? 0 : 1)
