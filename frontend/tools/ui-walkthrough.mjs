// The v0.6 interface, driven like a person would: every sidebar item by click and by G+key, / search to a
// character, Level and Tone filter chips, Group by and Sort, a reload that keeps them, fold/unfold, J/K + Enter,
// the current level on Levels, and one full review answer. Any console error or page error fails the run.
// Then screenshots: Dashboard, Characters with chips, Levels, Review and the collapsed sidebar, in Xuan paper
// and Ink night at 1440×900, and Xuan paper at 1024×768.
//
//   node tools/ui-walkthrough.mjs <base-url> <out-dir>
//
// Run it against a throwaway app with an EMPTY data folder, never your own: it imports made-up demo content,
// answers cards and changes the appearance settings. For example:
//   uv run ziying --data <empty scratch folder> run --no-browser --port 8716
//   node tools/ui-walkthrough.mjs http://127.0.0.1:8716 ../artifacts/ui-overhaul
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const [base, out] = process.argv.slice(2)
if (!base || !out) {
  console.error('usage: node tools/ui-walkthrough.mjs <base-url> <out-dir>')
  process.exit(2)
}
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

// ------------------------------------------------------------------ demo content (made-up mnemonics)
function demoContent() {
  const guests = [
    ['h-', 'Harry Houdini', 'male'], ['l-', 'Lady Gaga', 'female'], ['m-', 'Mickey Mouse', 'fictional'], ['x-', 'Xena', 'fictional'],
    ['b-', 'Bruce Lee', 'male'], ['t-', 'Tintin', 'fictional'], ['k-', 'Frida Kahlo', 'female'], ['r-', 'Robin Hood', 'fictional'],
    ['n-', 'Nefertiti', 'female'], ['z-', 'Zorro', 'fictional'], ['s-', 'Sherlock', 'fictional'], ['d-', 'Dracula', 'fictional'],
  ].map(([initial, name, category]) => ({ initial, name, category, level: null, notes: null }))
  const spotNames = ['Front door', 'Kitchen', 'Bedroom', 'Garden', 'Cellar']
  const places = [
    ['-ao', 'Grandma’s flat'], ['-in', 'School gym'], ['-ing', 'Train station'], ['-iu', 'Old library'], ['-e', 'Beach hut'],
    ['-u', 'Village church'], ['-ou', 'Harbour'], ['-i', 'Museum'], ['-ü', 'Greenhouse'], ['-en', 'Castle'], ['-a', 'Market'],
  ].map(([final, name]) => ({
    final, name, level: null, notes: null,
    spots: spotNames.map((n, i) => ({ tone: i + 1, name: `${n} of the ${name.toLowerCase()}`, notes: null })),
  }))
  const objects = [
    ['口', 'Mouth'], ['木', 'Tree'], ['日', 'Sun'], ['月', 'Moon'], ['女', 'Woman'], ['子', 'Child'], ['亻', 'Person'],
    ['氵', 'Water'], ['水', 'Water (full)'], ['土', 'Earth'], ['冫', 'Ice'], ['宀', 'Roof'], ['大', 'Big'], ['马', 'Horse'],
  ].map(([glyph, meaning]) => ({ glyph, meaning, level: null, notes: null }))
  const chars = [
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
  const characters = chars.map(([hanzi, keyword, pinyin, tone, level, guest, place, objs], i) => ({
    hanzi, keyword, pinyin, tone, level, order: i + 1, guest, place, objects: objs,
    scene: `${guest ? guests.find((g) => g.initial === guest).name : 'Nobody'} meets the ${objs.map((o) => objects.find((x) => x.glyph === o).meaning.toLowerCase()).join(' and the ')} here.`,
    notes: null, audio: [], sketch_path: null, stroke_gif_path: null, source_url: null,
  }))
  return { format: 'ziying-content/1', levels: [1, 2, 3, 4].map((number) => ({ number, title: null, notes: null })), guests, places, objects, characters }
}

async function rateCards(sid, n, rating) {
  for (let i = 0; i < n; i++) {
    const next = await get(`/api/sessions/${sid}/next`)
    if (!next.card) return
    await post(`/api/sessions/${sid}/answer`, { card_id: next.card.card_id, rating })
  }
}

async function setup() {
  const form = new FormData()
  form.append('file', new Blob([JSON.stringify(demoContent())], { type: 'application/json' }), 'demo.json')
  form.append('dry_run', 'false')
  const rep = await call('POST', '/api/import', form)
  if (!rep.applied) {
    const { counts, changes, ...rest } = rep
    throw new Error(`import failed: ${JSON.stringify(rest).slice(0, 800)}`)
  }
  await put('/api/settings', { new_per_day: 100, rating_sounds: false })
  for (const w of [['好人', 'hǎorén', 'Good person', 3], ['明日', 'míngrì', 'Tomorrow', 3], ['大马', 'dàmǎ', 'Big horse', 4]]) {
    await post('/api/content/words', { text: w[0], pinyin: w[1], meaning: w[2], level: w[3] })
  }
  // some answers, so there is something due, in learning and in review
  const sid = (await post('/api/sessions', { mode: 'new', level: 1 })).session_id
  await rateCards(sid, 10, 1)
  await rateCards(sid, 10, 3)
  await post(`/api/sessions/${sid}/end`)
}

// ------------------------------------------------------------------ the walkthrough
const errors = []
const steps = []
function step(name, ok, detail = '') {
  steps.push({ name, ok, detail })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}
const hash = (page) => page.evaluate(() => window.location.hash)

async function newPage(browser, viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 })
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

async function walkthrough(browser) {
  await put('/api/settings', { appearance_mode: 'light', light_theme: 'xuan', dark_theme: 'xuan' })
  const { context, page } = await newPage(browser, { width: 1440, height: 900 })
  await go(page, '#/')
  // every sidebar item by click
  const items = [
    ['#/', 'Dashboard'], ['#/levels', 'Levels'], ['#/library/characters', 'Characters'], ['#/library/words', 'Words'],
    ['#/library/guests', 'Guests'], ['#/library/places', 'Places'], ['#/library/objects', 'Objects'], ['#/import', 'Import and backup'], ['#/settings', 'Settings'],
  ]
  for (const [href, label] of items) {
    await page.click(`.sidebar a.nav-item[href="${href}"]`)
    await pause(200)
    const h = await hash(page)
    const current = await page.locator('.sidebar a[aria-current="page"] .nav-text').textContent()
    step(`click ${label}`, h === href && current === label, `${h}, current: ${current}`)
  }
  await page.click('.sidebar a.nav-item[href="#/review?mode=due"]')
  await pause(400)
  step('click Review', (await hash(page)) === '#/review?mode=due' && (await page.locator('.sidebar').count()) === 0)
  await go(page, '#/')
  // every item by G + key
  const keys = [['c', '#/library/characters'], ['w', '#/library/words'], ['u', '#/library/guests'], ['p', '#/library/places'],
    ['o', '#/library/objects'], ['s', '#/settings'], ['l', '#/levels'], ['d', '#/'], ['r', '#/review?mode=due']]
  for (const [k, href] of keys) {
    await page.locator('main').click({ position: { x: 5, y: 5 } }).catch(() => {})
    await page.keyboard.press('g')
    await page.keyboard.press(k)
    await pause(250)
    const h = await hash(page)
    step(`G then ${k.toUpperCase()}`, h === href, h)
    if (k === 'r') await go(page, '#/')
  }
  // / search to a character
  await go(page, '#/')
  await page.keyboard.press('/')
  await page.keyboard.type('ming')
  await pause(500)
  const first = await page.locator('.command-option[aria-selected="true"] .command-main').textContent()
  await page.keyboard.press('Enter')
  await pause(400)
  step('/ search to a character', first === '明' && /^#\/characters\/\d+$/.test(await hash(page)), `${first} → ${await hash(page)}`)

  // filters: Level, then Tone; Group by and Sort; reload keeps them
  await go(page, '#/library/characters')
  const pick = async (field, value) => {
    await page.click('button.pop-trigger:has-text("Filter")')
    await page.keyboard.type(field)
    await page.keyboard.press('Enter')
    await page.keyboard.type(value)
    await page.keyboard.press('Enter')
    await pause(150)
  }
  await pick('Level', '1')
  await pick('Tone', '2')
  let chips = await page.locator('.filter-chip-main').allTextContents()
  step('filter chips Level and Tone', chips.join('|') === 'Level 1|Tone 2', chips.join(', '))
  await page.click('button.pop-trigger:has-text("Display")')
  await page.selectOption('.display-pop select >> nth=0', 'guest')
  await page.selectOption('#display-sort', 'pinyin')
  await page.keyboard.press('Escape')
  const before = await hash(page)
  await page.reload({ waitUntil: 'networkidle' })
  await pause(300)
  chips = await page.locator('.filter-chip-main').allTextContents()
  const groupsAfter = await page.locator('.glist-label').allTextContents()
  step('reload keeps filters, grouping and sort', (await hash(page)) === before && chips.length === 2 && groupsAfter.length > 0,
    `${before}; groups: ${groupsAfter.join(', ')}`)
  await page.screenshot({ path: join(out, 'walk-characters-filtered.png'), fullPage: true })
  // fold and unfold
  await go(page, '#/library/characters')
  const toggle = page.locator('.glist-toggle').first()
  await toggle.click()
  const folded = await toggle.getAttribute('aria-expanded')
  await toggle.click()
  step('fold and unfold', folded === 'false' && (await toggle.getAttribute('aria-expanded')) === 'true')
  // J/K + Enter
  await page.locator('h1').click()
  await page.keyboard.press('j') // header
  await page.keyboard.press('j') // first row
  await page.keyboard.press('j') // second row
  await page.keyboard.press('k') // back to the first row
  const target = await page.evaluate(() => document.activeElement?.getAttribute('href'))
  await page.keyboard.press('Enter')
  await pause(400)
  step('J/K + Enter opens the row', !!target && (await hash(page)) === target, `${target}`)
  // Levels: the current level open and in view
  await go(page, '#/levels')
  const current = page.locator('.glist-head:has(.current-tag)')
  const open = await current.locator('.glist-toggle').getAttribute('aria-expanded')
  const inView = await current.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight })
  step('Levels: the current level is open and in view', open === 'true' && inView, await current.locator('.glist-label').textContent())
  // one full review answer
  await go(page, '#/review?kinds=scene_read&mode=new')
  const answered = page.waitForResponse((r) => r.url().includes('/answer') && r.request().method() === 'POST')
  await page.keyboard.press('Enter') // reveal
  await pause(300)
  await page.keyboard.press('3') // Good
  const res = await answered
  step('one full review answer', res.ok(), `${res.status()}`)
  await context.close()
}

// ------------------------------------------------------------------ screenshots
async function screenshots(browser) {
  const sets = [['xuan-paper-1440', 'light', { width: 1440, height: 900 }], ['ink-night-1440', 'dark', { width: 1440, height: 900 }], ['xuan-paper-1024', 'light', { width: 1024, height: 768 }]]
  const files = []
  for (const [name, mode, viewport] of sets) {
    await put('/api/settings', { appearance_mode: mode, light_theme: 'xuan', dark_theme: 'xuan' })
    const { context, page } = await newPage(browser, viewport)
    const shot = async (what, full = true) => {
      const f = join(out, `${name}-${what}.png`)
      await page.screenshot({ path: f, fullPage: full })
      files.push(f)
    }
    await go(page, '#/')
    await pause(700) // the ring is drawn in
    await shot('dashboard')
    await go(page, '#/library/characters?level=1&tone=2')
    await shot('characters-chips')
    await go(page, '#/library/characters?group=guest')
    await shot('characters-grouped')
    await go(page, '#/levels')
    await shot('levels', false)
    await go(page, '#/review?kinds=scene_read&mode=new')
    await page.keyboard.press('Enter')
    await pause(500)
    await shot('review', false)
    await go(page, '#/')
    if (viewport.width >= 1100) { await page.keyboard.press('['); await pause(200) }
    await shot('sidebar-collapsed', false)
    await context.close()
  }
  return files
}

const browser = await chromium.launch()
let files = []
try {
  await setup()
  await walkthrough(browser)
  files = await screenshots(browser)
} finally {
  await browser.close()
}
writeFileSync(join(out, 'walkthrough.json'), JSON.stringify({ steps, errors, files }, null, 2))
console.log(`\n${steps.filter((s) => s.ok).length}/${steps.length} steps ok; ${errors.length} console errors`)
for (const e of errors) console.log(`  error: ${e}`)
process.exit(steps.every((s) => s.ok) && errors.length === 0 ? 0 : 1)
