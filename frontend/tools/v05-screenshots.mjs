// Screenshots of the v0.5 changes, in one light and one dark theme, for checking them by eye.
//
//   node tools/v05-screenshots.mjs <base-url> <out-dir>
//
// Run it against a throwaway, EMPTY data folder (with the downloaded resources copied in), never your own:
// it imports demo content, rates cards, renames a place and adds objects. For example:
//   uv run ziying --data <scratch folder> run --no-browser --port 8716
//   node tools/v05-screenshots.mjs http://127.0.0.1:8716 <out-dir>
//
// Saved per theme: a scene · read card with both fields filled (prompt and answer), the transition between the
// Reviews and New cards phases, the New cards counter, session summaries (both phases; 1 and 9 cards rated
// Incorrect; a milestone), the Objects list right after an add, a place in read-only and in edit mode, the
// heatmap, and the character editor with a 60-character place and spot name (closed and with the list open).
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { outDir } from './outdir.mjs'

const [base, outArg] = process.argv.slice(2)
if (!base) {
  console.error('usage: node tools/v05-screenshots.mjs <base-url> [out-dir]  (out-dir outside the repository; default: the temp folder)')
  process.exit(2)
}
const out = outDir(outArg, 'v05')
console.log(`screenshots in ${out}`)
const THEMES = [['light', 'sky'], ['dark', 'dunhuang']]
const VIEW = { width: 1280, height: 860 }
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
const LONG_PLACE = 'The abandoned lighthouse at the far end of the northern pier' // 60 characters
const LONG_SPOT = 'Spiral staircase landing beside the broken brass telescope!!' // 60 characters
function demoContent() {
  const guests = [
    ['h-', 'Harry Houdini', 'male'], ['l-', 'Lady Gaga', 'female'], ['m-', 'Mickey Mouse', 'fictional'], ['x-', 'Xena', 'fictional'],
    ['b-', 'Bruce Lee', 'male'], ['t-', 'Tintin', 'fictional'], ['k-', 'Frida Kahlo', 'female'], ['r-', 'Robin Hood', 'fictional'],
    ['n-', 'Nefertiti', 'female'], ['z-', 'Zorro', 'fictional'], ['s-', 'Sherlock', 'fictional'],
  ].map(([initial, name, category]) => ({ initial, name, category, level: null, notes: null }))
  const spotNames = ['Front door', 'Kitchen', 'Bedroom', 'Garden', 'Cellar']
  const places = [
    ['-ao', 'Grandma’s flat'], ['-in', 'School gym'], ['-ing', 'Train station'], ['-iu', 'Old library'], ['-e', 'Beach hut'],
    ['-u', 'Village church'], ['-ou', 'Harbour'], ['-i', 'Museum'], ['-ü', 'Greenhouse'], ['-en', 'Castle'],
  ].map(([final, name]) => ({
    final, name, level: null, notes: null,
    spots: spotNames.map((n, i) => ({ tone: i + 1, name: `${n} of the ${name.toLowerCase()}`, notes: null })),
  }))
  const objects = [
    ['口', 'Mouth'], ['木', 'Tree'], ['日', 'Sun'], ['月', 'Moon'], ['女', 'Woman'], ['子', 'Child'], ['亻', 'Person'],
    ['氵', 'Water'], ['水', 'Water (full)'], ['土', 'Earth'], ['冫', 'Ice'], ['宀', 'Roof'],
  ].map(([glyph, meaning]) => ({ glyph, meaning, level: null, notes: null }))
  const chars = [
    ['好', 'Good', 'hǎo', 3, 1, 'h-', '-ao', ['女', '子']], ['林', 'Grove', 'lín', 2, 1, 'l-', '-in', ['木']],
    ['明', 'Bright', 'míng', 2, 1, 'm-', '-ing', ['日', '月']], ['休', 'Rest', 'xiū', 1, 1, 'x-', '-iu', ['亻', '木']],
    ['河', 'River', 'hé', 2, 1, 'h-', '-e', ['氵', '口']], ['冰', 'Ice', 'bīng', 1, 1, 'b-', '-ing', ['冫', '水']],
    ['土', 'Soil', 'tǔ', 3, 2, 't-', '-u', ['土']], ['口', 'Mouth', 'kǒu', 3, 2, 'k-', '-ou', ['口']],
    ['木', 'Wood', 'mù', 4, 2, 'm-', '-u', ['木']], ['日', 'Day', 'rì', 4, 2, 'r-', '-i', ['日']],
    ['女', 'Woman', 'nǚ', 3, 2, 'n-', '-ü', ['女']], ['子', 'Child', 'zǐ', 3, 2, 'z-', '-i', ['子']],
    ['字', 'Written character', 'zì', 4, 3, 'z-', '-i', ['宀', '子']], ['森', 'Forest', 'sēn', 1, 3, 's-', '-en', ['木']],
  ]
  const characters = chars.map(([hanzi, keyword, pinyin, tone, level, guest, place, objs], i) => ({
    hanzi, keyword, pinyin, tone, level, order: i + 1, guest, place, objects: objs,
    scene: `${guests.find((g) => g.initial === guest).name} meets the ${objs.map((o) => objects.find((x) => x.glyph === o).meaning.toLowerCase()).join(' and the ')} here.`,
    notes: null, audio: [], sketch_path: null, stroke_gif_path: null, source_url: null,
  }))
  return { format: 'ziying-content/1', levels: [1, 2, 3].map((number) => ({ number, title: null, notes: null })), guests, places, objects, characters }
}

/** Rate the next `n` cards of a session with `rating` (straight through the API). */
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
  if (!rep.applied) throw new Error(`import failed: ${JSON.stringify(rep).slice(0, 400)}`)
  await put('/api/settings', { new_per_day: 100, rating_sounds: false })

  // a session with 9 cards rated Incorrect (one of them twice), and one with a single card rated Incorrect
  let sid = (await post('/api/sessions', { mode: 'new' })).session_id
  await rateCards(sid, 9, 1)
  const s9 = sid
  await post(`/api/sessions/${sid}/end`)
  sid = (await post('/api/sessions', { mode: 'new' })).session_id
  await rateCards(sid, 1, 1)
  await rateCards(sid, 3, 3)
  const s1 = sid
  await post(`/api/sessions/${sid}/end`)

  // the character editor's long names: the place of 明 (-ing) and its tone 2 spot
  const ming = (await get('/api/content/characters')).find((c) => c.hanzi === '明')
  const place = (await get('/api/content/places')).find((p) => p.final === '-ing')
  await put(`/api/content/places/${place.id}`, { name: LONG_PLACE })
  await put(`/api/content/places/${place.id}/spots`, { spots: [{ tone: 2, name: LONG_SPOT }] })
  const gym = (await get('/api/content/places')).find((p) => p.final === '-in')
  return { s9, s1, mingId: ming.id, gymId: gym.id }
}

/** Cards in learning, so the next due session has a Reviews phase. */
async function learningCards(n) {
  const sid = (await post('/api/sessions', { mode: 'new' })).session_id
  await rateCards(sid, n, 1)
  await post(`/api/sessions/${sid}/end`)
}

async function open(browser, path, init) {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 })
  if (init) await context.addInitScript(init)
  const page = await context.newPage()
  await page.goto(`${base}/${path}`, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  await pause(300)
  return { context, page }
}

const browser = await chromium.launch()
try {
  const ids = await setup()
  const extraGlyphs = { sky: ['丶', 'Dot'], dunhuang: ['丿', 'Slash'] }
  for (const [mode, theme] of THEMES) {
    const dir = join(out, `${theme}-${mode}`)
    mkdirSync(dir, { recursive: true })
    await put('/api/settings', { appearance_mode: mode, [`${mode}_theme`]: theme })
    const shot = (page, name, opts = {}) => page.screenshot({ path: join(dir, `${name}.png`), fullPage: true, ...opts })

    // 1. scene · read with both fields filled, then its answer side
    let { context, page } = await open(browser, '#/review?kinds=scene_read&mode=new')
    await page.getByLabel('Keyword').fill('bright')
    await page.getByLabel('Pinyin').pressSequentially('ming2')
    await shot(page, '01-scene-read-prompt')
    await page.keyboard.press('Enter')
    await pause(1200)
    await shot(page, '02-scene-read-answer')
    await context.close()

    // 2. the transition between the phases, then the New cards counter, then that session's summary
    await learningCards(3)
    ;({ context, page } = await open(browser, '#/review?mode=due'))
    for (let i = 0; i < 120; i++) {
      if (await page.locator('.phase-break').count()) break
      if (await page.locator('.rating-panel').count()) await page.keyboard.press('3')
      else await page.keyboard.press('Enter')
      await pause(120)
    }
    await pause(300)
    await shot(page, '03-transition')
    await page.keyboard.press('Enter')
    await pause(500)
    await shot(page, '04-new-cards-phase')
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Enter'); await pause(150)
      await page.keyboard.press('3'); await pause(250)
    }
    await page.keyboard.press('Escape')
    await page.waitForURL(/#\/summary\//)
    await pause(500)
    await shot(page, '05-summary-two-phases')
    await context.close()

    // 3. summaries with 9 and with 1 card rated Incorrect; a milestone on the second
    ;({ context, page } = await open(browser, `#/summary/${ids.s9}`))
    await shot(page, '06-summary-9-incorrect')
    await context.close()
    ;({ context, page } = await open(browser, `#/summary/${ids.s1}`,
      () => sessionStorage.setItem('ziying-new-milestones', JSON.stringify([{ key: 'streak-7', title: '7-day streak', reached_at: '', dismissed: false }]))))
    await shot(page, '07-summary-1-incorrect-milestone')
    await page.locator('.milestone-toast').screenshot({ path: join(dir, '08-milestone.png') })
    await context.close()

    // 4. the Objects list right after adding one
    ;({ context, page } = await open(browser, '#/objects'))
    const [glyph, meaning] = extraGlyphs[theme]
    const form = page.getByRole('form', { name: /Add an object/ })
    await form.getByLabel('Glyph').fill(glyph)
    await form.getByLabel('Meaning').fill(meaning)
    await form.getByLabel('Level').fill('1')
    await page.keyboard.press('Enter')
    await pause(350)
    await shot(page, '09-objects-after-add', { fullPage: false })
    await form.getByLabel('Glyph').fill(glyph) // the same glyph again: the error under the field
    await form.getByLabel('Meaning').fill(meaning)
    await page.keyboard.press('Enter')
    await pause(400)
    await shot(page, '10-objects-duplicate-error', { fullPage: false, clip: { x: 0, y: 0, width: VIEW.width, height: 420 } })
    await context.close()

    // 5. a place: read only, then in edit mode with an unsaved change
    ;({ context, page } = await open(browser, `#/places/${ids.gymId}`))
    await shot(page, '11-place-read-only')
    await page.getByRole('button', { name: 'Edit spots' }).click()
    await page.getByLabel(/Name of the spot for/).nth(1).fill('Changing room behind the climbing wall')
    await pause(200)
    await shot(page, '12-place-edit-mode')
    await context.close()

    // 6. the heatmap
    ;({ context, page } = await open(browser, '#/'))
    await page.locator('.activity-grid').screenshot({ path: join(dir, '13-heatmap.png') })
    await shot(page, '14-dashboard')
    await context.close()

    // 7. the character editor with a 60-character place and spot name, then with the place list open
    ;({ context, page } = await open(browser, `#/characters/${ids.mingId}`))
    await shot(page, '15-editor-long-place')
    await page.getByRole('button', { name: /Place: .* Change/ }).click()
    await page.keyboard.type('-')
    await pause(500)
    await shot(page, '16-editor-place-list-open', { fullPage: false })
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /Guest: .* Change/ }).click()
    await page.keyboard.type('Ada Lovelace')
    await page.getByRole('option', { name: /Create guest/ }).click()
    await page.locator('.chip-opt', { hasText: 'Female' }).click()
    await pause(250)
    await page.locator('.modal').screenshot({ path: join(dir, '18-create-guest-chips.png') })
    await context.close()

    // 8. Settings → Sound
    ;({ context, page } = await open(browser, '#/settings'))
    await page.locator('section[aria-labelledby="sound-title"]').screenshot({ path: join(dir, '17-settings-sound.png') })
    await context.close()
    console.log(`saved ${dir}`)
  }
} finally {
  await browser.close()
}
