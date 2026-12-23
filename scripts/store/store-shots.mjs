/**
 * The screenshots of the Microsoft Store entry, taken from the app itself: 3840 × 2160, invented series and pictures
 * (demo-data.mjs, demo-art.mjs), a data folder of its own that is thrown away afterwards.
 *
 *   node scripts/store/store-shots.mjs <path to Sondra.exe or sondra> [folder] [dark|light] [1,4 — only these]
 *
 * Needs `npm run build`, ffmpeg on the PATH and a Chrome for drawing the pictures (CHROMIUM_PATH, else Chrome).
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { chromium } from 'playwright-core'

import { cover, mangaPage, picture, render } from './demo-art.mjs'
import { BOOKS, COVERS, EVENTS, FONTS, PAGES, PHOTO, SERIES, SHELF, SUBTITLES } from './demo-data.mjs'
import { song, zip } from './demo-media.mjs'

const [executable, out = 'store/screenshots', theme = 'dark'] = process.argv.slice(2)
if (!executable) {
  console.error('Aufruf: node scripts/store/store-shots.mjs <Pfad zur App> [Ordner] [dark|light]')
  process.exit(2)
}
fs.mkdirSync(out, { recursive: true })
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sondra-store-'))
const PORT = 9341

/* -- the pictures, the film, the song ------------------------------------------------------------------------ */

const painter = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' })
const covers = await render(painter, FONTS, COVERS.map(cover))
const books = await render(painter, FONTS, BOOKS.map(cover))
const pages = await render(painter, FONTS, PAGES.map(mangaPage))
const [wide, photo] = await render(painter, FONTS, [picture({ w: 3000, h: 1080, seed: 9, palette: 'dawn', feature: 'boat', trees: 0 }), picture(PHOTO)])
await painter.close()

const file = (name, bytes) => {
  const target = path.join(work, name)
  fs.writeFileSync(target, bytes)
  return target
}
const wideFile = file('wide.jpg', wide)
const songFile = file('Sommerregen.wav', song(42))
const photoFile = file('Waldhaus.jpg', photo)
const film = path.join(work, 'Sternküste - S01E08.mp4')
// A slow pan across the coast, with the song under it.
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', '24', '-i', wideFile, '-i', songFile, '-t', '42', '-vf', "crop=1920:1080:x='(iw-ow)*(0.35+0.3*t/42)':y=0", '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', film])
const episodes = [9, 10, 11, 12].map((n) => {
  const target = path.join(work, `Sternküste - S01E${String(n).padStart(2, '0')}.mp4`)
  fs.copyFileSync(film, target)
  return target
})
const subtitles = SUBTITLES.map(([name, text]) => file(`Sternküste - S01E08.${name}.srt`, text))

/* -- the app, with a data folder of its own ------------------------------------------------------------------- */

const app = spawn(executable, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(work, 'daten')}`, '--no-sandbox', '--force-color-profile=srgb'], {
  stdio: 'ignore',
  env: { ...process.env, SONDRA_SMOKE: '', SONDRA_ASK: 'no', SONDRA_UPDATES: 'off', SONDRA_DOWNLOADER: 'off' },
})
let answered = false
for (let i = 0; i < 80 && !answered; i += 1) {
  answered = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.ok).catch(() => false)
  if (!answered) await new Promise((r) => setTimeout(r, 400))
}
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)
const context = browser.contexts()[0]
const page = context.pages()[0] ?? (await context.waitForEvent('page'))
page.setDefaultTimeout(20_000)
await page.setViewportSize({ width: 1920, height: 1080 })
const cdp = await context.newCDPSession(page)
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 2, mobile: false })

/* -- what lies in it ------------------------------------------------------------------------------------------- */

const data = (bytes) => `data:image/jpeg;base64,${bytes.toString('base64')}`
const day = 86_400_000
const now = Date.now()
const list = SERIES.map((s, i) => ({
  id: `serie-${i}`,
  title: s.title,
  url: '',
  season: 1,
  episode: Math.min(s.seen + 1, s.episodes),
  status: s.status,
  rating: s.rating,
  tags: s.tags,
  episodeDuration: 24,
  cover: data(covers[i]),
  updatedAt: now - i * 3_600_000,
  seasons: [{ number: 1, episodes: s.episodes, watched: Array.from({ length: s.seen }, (_, n) => n + 1) }],
  history: Array.from({ length: Math.min(s.seen, 12) }, (_, n) => ({ id: `h${i}-${n}`, season: 1, episode: s.seen - n, at: now - (n * 2 + i) * day })),
  ...(s.airing ? { airing: s.airing } : {}),
}))
const norm = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const tree = {}
const stands = {}
const prefs = {}
const small = zip([['001.jpg', books[0]]]).toString('base64')
SHELF.forEach((s, i) => {
  tree[`local/${s.title}/cover.jpg`] = books[i].toString('base64')
  for (let n = 1; n <= s.chapters; n += 1) tree[`local/${s.title}/Kapitel ${n}.cbz`] = i === 0 && n === s.read + 1 ? zip(Array.from({ length: 24 }, (_, p) => [`${String(p + 1).padStart(3, '0')}.jpg`, pages[(p + 1) % pages.length]])).toString('base64') : small
  for (let n = 1; n <= s.read; n += 1) stands[`${norm(s.title)}|${norm(`Kapitel ${n}`)}`] = { page: 23, total: 24, at: now - (s.read - n) * day - i * 3_600_000, mt: now }
  prefs[norm(s.title)] = { rating: s.rating, kind: 'manga', updatedAt: now, ...(s.status ? { status: s.status } : {}) }
})
stands[`${norm(SHELF[0].title)}|${norm(`Kapitel ${SHELF[0].read + 1}`)}`] = { page: 6, total: 24, at: now, mt: now }

await page.addInitScript(
  ({ list, events, stands, prefs, tree, theme, version }) => {
    if (!sessionStorage.getItem('store')) {
      sessionStorage.setItem('store', '1')
      localStorage.clear()
      localStorage.setItem('sondra:theme', theme)
      localStorage.setItem('sondra:gesehene-version', version)
      localStorage.setItem('sondra:festtage', JSON.stringify(Object.fromEntries(['neujahr', 'valentin', 'ostern', 'bundesfeier', 'halloween', 'schnee', 'weihnachten'].map((id) => [id, 'off']))))
      localStorage.setItem('sondra:schnee', 'off')
      localStorage.setItem('sondra:saved_links', JSON.stringify(list))
      localStorage.setItem('sondra:kalender', JSON.stringify(events))
      localStorage.setItem('sondra:lesen:stand', JSON.stringify(stands))
      localStorage.setItem('sondra:lesen:serien', JSON.stringify(prefs))
      localStorage.setItem('sondra:wochenziel', '')
    }
    const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const file = (name, at) => ({ name, kind: 'file', getFile: async () => new File([bytes(tree[at])], name, { type: name.endsWith('.jpg') ? 'image/jpeg' : '' }) })
    const make = (name, prefix) => ({
      name,
      kind: 'directory',
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      async *values() {
        const seen = new Set()
        for (const at of Object.keys(tree)) {
          if (!at.startsWith(prefix)) continue
          const rest = at.slice(prefix.length).split('/')
          if (seen.has(rest[0])) continue
          seen.add(rest[0])
          yield rest.length === 1 ? file(rest[0], at) : make(rest[0], `${prefix}${rest[0]}/`)
        }
      },
      getDirectoryHandle: async (part) => make(part, `${prefix}${part}/`),
      getFileHandle: async (part) => file(part, prefix + part),
    })
    window.showDirectoryPicker = async () => make('Manga', '')
  },
  { list, events: EVENTS(now), stands, prefs, tree, theme, version: JSON.parse(fs.readFileSync('package.json', 'utf8')).version },
)
const only = process.argv[5]?.split(',')
await page.goto(page.url().split('#')[0])
await page.locator('[data-settings-button]').waitFor()
// The line that offers a lock stands on the first visit only.
await page.evaluate(() => (location.hash = 'merkliste'))
await page.getByRole('button', { name: 'Nicht nötig' }).click()

/* -- the pictures of the entry --------------------------------------------------------------------------------- */

const failed = []
/** `number` is the place in the store's entry; they are taken in the order that leaves nothing behind for the next. */
async function shot(number, name, go) {
  if (only && !only.includes(String(number))) return
  try {
    await go()
    await page.mouse.move(1915, 1075)
    await page.waitForTimeout(900)
    const { data: png } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(out, `${number}-${name}.png`), Buffer.from(png, 'base64'))
    console.log('ok', `${number}-${name}.png`)
  } catch (error) {
    failed.push(name)
    console.log('FEHLT', name, String(error.message).split('\n').slice(0, 3).join(' '))
    await page.screenshot({ path: path.join(work, `${name}.png`) }).catch(() => {})
    console.log('   ', path.join(work, `${name}.png`))
  }
}
const open = async (slug) => {
  await page.evaluate((slug) => (location.hash = slug), slug)
  await page.waitForTimeout(1200)
  await page.evaluate(() => scrollTo(0, 0))
}
/** A tool in the rail of an editor. */
const tool = (name) => page.locator('main').getByText(name, { exact: true }).first().click()
const session = async (files) => {
  await page.evaluate(() => (location.hash = ''))
  await page.waitForTimeout(500)
  await page.locator('input[type=file]').first().setInputFiles(files)
  await page.waitForTimeout(2500)
}

await shot(1, 'start', () => open('start'))
await shot(2, 'merkliste', () => open('merkliste'))
await shot(6, 'kalender', () => open('kalender'))
await shot(3, 'lesen', async () => {
  await open('lesen')
  await page.getByRole('button', { name: 'Ordner wählen' }).first().click()
  await page.getByText(SHELF[0].title, { exact: true }).first().waitFor()
  await page.waitForTimeout(2500)
})
await shot(4, 'leser', async () => {
  await page.getByRole('button', { name: new RegExp(SHELF[0].title) }).first().click()
  await page.getByRole('button', { name: /^(Weiterlesen|Lesen: )/ }).first().click()
  await page.locator('div[role="dialog"] img[data-shot][src^="blob:"]').first().waitFor()
  await page.getByRole('radio', { name: 'Doppelseite' }).or(page.getByRole('button', { name: 'Doppelseite' })).first().click()
  await page.waitForTimeout(1500)
})
if (await page.locator('div[role="dialog"]').count()) await page.keyboard.press('Escape')
await shot(7, 'ton', async () => {
  await session([songFile])
  await open('ton')
  await page.waitForTimeout(2500)
  await tool('Klang')
})
await shot(8, 'video', async () => {
  await session([film])
  await open('video')
  await page.waitForTimeout(4000)
})
await shot(9, 'bilder', async () => {
  await session([photoFile])
  await open('bilder')
  await page.waitForTimeout(1500)
  await tool('Vergrössern')
  await page.waitForTimeout(800)
})
await shot(5, 'abspielen', async () => {
  await open('abspielen')
  await page.locator('[role="tabpanel"] input[type=file]').first().setInputFiles([film, ...subtitles, ...episodes])
  await page.waitForFunction(() => document.querySelector('.sondra-player video')?.readyState >= 2)
  await page.locator('.sondra-player').hover()
  await page.locator('[data-settings-toggle]').first().click()
  const menu = page.getByRole('menu', { name: 'Einstellungen' })
  await menu.getByText('Untertitel', { exact: true }).click()
  await menu.getByText('Zweite Sprache dazu').waitFor()
  await menu.getByText('Sternküste - S01E08.en', { exact: true }).last().click()
  await page.locator('[data-settings-toggle]').first().click()
  await page.evaluate(() => {
    const video = document.querySelector('.sondra-player video')
    video.pause()
    video.currentTime = 17
    scrollTo(0, 0)
  })
  await page.waitForTimeout(800)
})
await shot(10, 'sperre', async () => {
  await page.evaluate(() => (location.hash = 'start'))
  await page.locator('[data-settings-button]').click()
  await page.getByRole('button', { name: /^Sperre/ }).first().click()
  await page.getByRole('button', { name: 'Alles', exact: true }).or(page.getByRole('radio', { name: 'Alles', exact: true })).first().click()
  await page.getByRole('button', { name: 'PIN festlegen' }).first().click()
  await page.locator('[data-pin-pad]').first().waitFor()
  await page.keyboard.type('482916')
  await page.keyboard.press('Enter')
  await page.getByText('PIN wiederholen').waitFor()
  await page.keyboard.type('482916')
  await page.waitForTimeout(3500)
  await page.reload()
  await page.locator('[data-pin-desk], [data-pin-pad]').first().waitFor()
  await page.waitForTimeout(1200)
  await page.keyboard.type('482')
})

await browser.close().catch(() => {})
const gone = new Promise((resolve) => app.once('exit', resolve))
app.kill()
await Promise.race([gone, new Promise((resolve) => setTimeout(resolve, 5000))])
await new Promise((resolve) => setTimeout(resolve, 1000))
fs.rmSync(failed.length ? path.join(work, 'daten') : work, { recursive: true, force: true, maxRetries: 5 })
if (failed.length) process.exit(1)
