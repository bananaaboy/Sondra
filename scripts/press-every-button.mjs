// Presses every button of every tool, each in a page of its own, and what a press opened once more: which one throws,
// which one does nothing at all, which one lies under something else. Some 1 500 presses, three quarters of an hour — no
// part of `verify:e2e`, but the quickest way to learn what is broken (1.3.15: a click that went through a tile while
// the page rolled, a load without a word, export buttons for no pads).
//
//   npm run build && npm run verify:buttons [werkzeug …]
//
// Nothing leaves the machine: every address but the page's own is refused.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32 } from 'node:zlib'
import { harmless, launch } from './e2e/lib.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4900 + Math.floor(Math.random() * 90)
const BASE = `http://127.0.0.1:${PORT}/`
const PAGES = 3

/** Nothing happens there, and rightly: nothing plays. */
const QUIET = [/Alles stoppen/]
/** Chrome says it of its own accord when a screen is shared; the camera is refused on purpose (vercel.json). */
const CHROME = /camera is not allowed in this document/

/* -- What lies in the browser ------------------------------------------------------------------------------ */
const film = fs.readFileSync(path.join(root, 'scripts/e2e/film.webm'))
const wav = (() => {
  const rate = 22050
  const length = rate * 4
  const bytes = Buffer.alloc(44 + length * 2)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(36 + length * 2, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24)
  bytes.writeUInt32LE(rate * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(length * 2, 40)
  for (let i = 0; i < length; i += 1) {
    const pitch = 220 + 110 * Math.floor(i / rate)
    bytes.writeInt16LE(Math.round(Math.sin((2 * Math.PI * pitch * i) / rate) * (i % 5000 < 3500 ? 12000 : 2400)), 44 + i * 2)
  }
  return bytes
})()
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64')
/** A chapter that opens: three pages, stored — in the reader every button has something to do. */
const cbz = (() => {
  const parts = []
  const list = []
  let at = 0
  for (const name of ['001.png', '002.png', '003.png']) {
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt32LE(crc32(png), 14)
    head.writeUInt32LE(png.length, 18)
    head.writeUInt32LE(png.length, 22)
    head.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    head.copy(entry, 16, 14, 28)
    entry.writeUInt32LE(at, 42)
    parts.push(head, Buffer.from(name), png)
    list.push(entry, Buffer.from(name))
    at += 30 + name.length + png.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(3, 8)
  end.writeUInt16LE(3, 10)
  end.writeUInt32LE(Buffer.concat(list).length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, ...list, end])
})()
const now = Date.now()
const seed = {
  merk: [
    { id: 'a', title: 'Frieren', url: 'https://aniworld.to/anime/stream/frieren', status: 'watching', rating: 4, seasons: [{ number: 1, episodes: 28, watched: [1, 2, 3, 4] }], season: 1, episode: 5, updatedAt: now - 1000 },
    { id: 'b', title: 'Nana', url: '', status: 'later', seasons: [{ number: 1, episodes: 47, watched: [] }], season: 1, episode: 1, updatedAt: now - 2000, tags: ['Drama'] },
    { id: 'c', title: 'Monster', url: '', status: 'done', rating: 5, seasons: [{ number: 1, episodes: 3, watched: [1, 2, 3] }], season: 1, episode: 3, updatedAt: now - 3000 },
  ],
  events: [{ id: 'k1', title: 'Kinoabend', date: new Date().toISOString().slice(0, 10), time: '20:00', repeat: 'none', updatedAt: now }],
  paths: [...[1, 2, 3, 4, 5, 6].map((n) => `downloads/Quelle/Lange Reise/Chapter ${n}.cbz`), 'downloads/Quelle/Kurz/Chapter 1.cbz'],
  cbz: cbz.toString('base64'),
  stands: { 'lange reise|chapter 1': { page: 9, total: 10, at: now - 5e6 } },
  books: ['Vagabond', 'Gantz', 'Gantz (Official)'].map((title, index) => ({ source: 'comick', sourceName: 'Comick', lang: 'all', url: `hid-${index}`, title, thumbnail: null, added: now - index, upTo: 12, state: 'paused', web: 'https://comick.beispiel.test/comic/x' })),
}

/* -- Where the buttons are ------------------------------------------------------------------------------------ */
const withFile = (hash, name, mimeType, buffer) => ({
  hash,
  prepare: async (page) => {
    await page.locator('input[type=file]').first().setInputFiles({ name, mimeType, buffer })
    await page.waitForTimeout(2500)
  },
})
const sound = (hash) => withFile(hash, 'Ton.wav', 'audio/wav', wav)
const video = (hash) => withFile(hash, 'Frieren S01E05.webm', 'video/webm', film)
const fillGallery = async (page) => {
  await page.locator('input[type=file][accept="image/*"][multiple]').setInputFiles(['Eins.png', 'Zwei.png', 'Drei.png'].map((name, index) => ({ name, mimeType: 'image/png', buffer: Buffer.concat([png, Buffer.from([index])]) })))
  await page.locator('[data-pick]').nth(2).waitFor()
  await page.waitForTimeout(400)
}
const chooseTwo = async (page) => {
  for (const at of [0, 1]) await page.locator('main [data-pick]').nth(at).getByRole('button').first().click({ modifiers: ['Control'] })
  await page.locator('[data-bulk-dock]').getByText('2 ausgewählt').waitFor()
  await page.waitForTimeout(400)
}
const openKept = async (page) => {
  await page.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  await page.locator('[data-book]').first().waitFor()
  await page.waitForTimeout(300)
}
const PLACES = {
  start: { hash: '' },
  serien: { hash: '#serien' },
  serie: { hash: '#serien/a' },
  kalender: { hash: '#kalender' },
  lesen: { hash: '#lesen' },
  'lesen-serie': {
    hash: '#lesen',
    prepare: async (page) => {
      await page.locator('main').getByRole('button', { name: /Lange Reise/ }).first().click()
      await page.waitForTimeout(400)
    },
  },
  leser: {
    hash: '#lesen',
    prepare: async (page) => {
      await PLACES['lesen-serie'].prepare(page)
      await page.getByRole('button', { name: /^Lesen: Kapitel/ }).click()
      await page.locator('[data-page-slider]').waitFor()
      await page.waitForTimeout(700)
    },
  },
  galerie: { hash: '#galerie' },
  // 1.3.17: with pictures, one of them open, some chosen; the same for the lists; and what is kept in „Quellen“.
  'galerie-bilder': { hash: '#galerie', prepare: fillGallery },
  'galerie-betrachter': {
    hash: '#galerie',
    prepare: async (page) => {
      await fillGallery(page)
      await page.locator('[data-pick]').nth(1).getByRole('button').first().click()
      await page.locator('[data-gallery-picture="full"]').waitFor()
      await page.waitForTimeout(400)
    },
  },
  'galerie-auswahl': { hash: '#galerie', prepare: async (page) => (await fillGallery(page), await chooseTwo(page)) },
  'serien-auswahl': { hash: '#serien', prepare: chooseTwo },
  'lesen-auswahl': { hash: '#lesen', prepare: chooseTwo },
  quellen: { hash: '#lesen', prepare: openKept },
  'quellen-titel': {
    hash: '#lesen',
    prepare: async (page) => {
      await openKept(page)
      await page.locator('[data-book]').first().click()
      await page.locator('[data-kept-title]').waitFor()
      await page.waitForTimeout(300)
    },
  },
  // 1.3.18: two of one name side by side, and the four plays of the vibration.
  doppelte: {
    hash: '#lesen',
    prepare: async (page) => {
      await page.locator('main').getByRole('button', { name: 'Mehr', exact: true }).click()
      await page.getByText('Doppelte suchen …').click()
      await page.locator('[data-twin-group]').first().waitFor()
      await page.waitForTimeout(400)
    },
  },
  abspielen: { hash: '#abspielen' },
  'abspielen-film': video('#abspielen'),
  ordner: { hash: '#ordner' },
  tresor: { hash: '#tresor' },
  herunterladen: { hash: '#herunterladen' },
  geraete: { hash: '#geraete' },
  spiegeln: { hash: '#spiegeln' },
  umwandeln: video('#umwandeln'),
  video: video('#video'),
  bilder: withFile('#bilder', 'Bild.png', 'image/png', png),
  untertitel: video('#untertitel'),
  ton: sound('#ton'),
  mischen: sound('#mischen'),
  'spuren-trennen': sound('#spuren-trennen'),
  lautstaerke: sound('#lautstaerke'),
  zerschneiden: sound('#zerschneiden'),
  tonart: sound('#tonart'),
  bildschirm: { hash: '#bildschirm' },
  mikrofon: { hash: '#mikrofon' },
  einstellungen: {
    hash: '',
    prepare: async (page) => {
      await page.locator('[data-settings-button]').click()
      await page.locator('dialog[open]').waitFor()
      await page.waitForTimeout(500)
    },
  },
  ...Object.fromEntries(['kiste', 'polster', 'rad', 'rhythmus'].map((play) => [`vibration-${play}`, {
    hash: '',
    // Only a phone can buzz, so only there it is offered.
    phone: true,
    prepare: async (page) => {
      await PLACES.einstellungen.prepare(page)
      await page.locator('[data-settings-nav="darstellung"]').click()
      const button = page.locator(`[data-play="${play}"]`)
      await button.scrollIntoViewIfNeeded()
      await button.click()
      await page.waitForTimeout(900)
    },
  }])),
}

const server = spawn(process.execPath, [path.join(root, 'scripts/dev-service.mjs')], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' })
process.on('exit', () => server.kill())
for (let tries = 0; tries < 60; tries += 1) {
  if (await fetch(BASE).then((answer) => answer.ok, () => false)) break
  await new Promise((done) => setTimeout(done, 250))
}
const browser = await launch(['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'])

async function open(place) {
  const context = await browser.newContext({ ...(place.phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } }), serviceWorkers: 'block', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] })
  await context.route((url) => /^https?:/.test(url.href) && !url.href.startsWith(BASE), (route) => route.abort())
  await context.addInitScript(({ merk, events, paths, stands, cbz, books }) => {
    const chapter = () => Uint8Array.from(atob(cbz), (letter) => letter.charCodeAt(0))
    const folder = (name, prefix) => ({
      name,
      kind: 'directory',
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      isSameEntry: async () => false,
      async *values() {
        const seen = new Set()
        for (const one of paths) {
          if (!one.startsWith(prefix)) continue
          const rest = one.slice(prefix.length).split('/')
          if (seen.has(rest[0])) continue
          seen.add(rest[0])
          yield rest.length === 1 ? { name: rest[0], kind: 'file', getFile: async () => new File([chapter()], rest[0]) } : folder(rest[0], `${prefix}${rest[0]}/`)
        }
      },
      getDirectoryHandle: async (part) => folder(part, `${prefix}${part}/`),
      getFileHandle: async (part) => ({ name: part, kind: 'file', getFile: async () => new File([chapter()], part) }),
    })
    window.__sondraLesenRemembered = folder('Mihon', '')
    window.__asked = 0
    const refuse = async () => {
      window.__asked += 1
      throw new DOMException('', 'AbortError')
    }
    window.showDirectoryPicker = refuse
    window.showSaveFilePicker = refuse
    localStorage.setItem('sondra:saved_links', JSON.stringify(merk))
    localStorage.setItem('sondra:kalender', JSON.stringify(events))
    localStorage.setItem('sondra:lesen:stand', JSON.stringify(stands))
    localStorage.setItem('sondra:lesen:quellen', JSON.stringify(books))
  }, seed)
  const page = await context.newPage()
  const errors = []
  const acts = []
  page.on('pageerror', (error) => harmless(error) || errors.push(String(error.stack ?? error).slice(0, 400)))
  page.on('console', (line) => line.type() === 'error' && !/ERR_FAILED|Failed to load resource|net::/.test(line.text()) && !CHROME.test(line.text()) && errors.push(line.text().slice(0, 300)))
  page.on('dialog', (dialog) => {
    acts.push('dialog')
    void dialog.dismiss()
  })
  page.on('download', () => acts.push('download'))
  page.on('filechooser', () => acts.push('filechooser'))
  page.on('request', (request) => /\.(js|css|wasm|woff2?)(\?|$)/.test(request.url()) || acts.push(request.url()))
  context.on('page', () => acts.push('popup'))
  await page.goto(`${BASE}${place.hash}`)
  await page.waitForTimeout(1100)
  await place.prepare?.(page)
  return { context, page, errors, acts }
}

/** The buttons in sight — of the window on top, where one is open —, each name once („Kapitel 1“ … „Kapitel 90“ are one). */
/** What lies over the whole page: a window, a sheet, a reader. What is behind it is covered, and rightly. */
const ON_TOP = 'dialog[open], [aria-modal="true"], [data-reader], [data-book-reader]'
const SELECTOR = 'button, a[href], [role="switch"], [role="radio"], [role="checkbox"], [role="slider"], summary'
const buttons = (page) =>
  page.evaluate(({ selector, top }) => {
    const within = [...document.querySelectorAll(top)].at(-1) ?? document.body
    const known = new Set()
    return [...within.querySelectorAll(selector)].flatMap((node, index) => {
      const box = node.getBoundingClientRect()
      if (node.disabled || node.getAttribute('aria-disabled') === 'true' || node.closest('[inert]') || !node.checkVisibility() || box.width === 0 || box.height === 0) return []
      if (node.tagName === 'A' && !node.getAttribute('href').startsWith('#')) return []
      const name = (node.getAttribute('aria-label') || node.textContent || node.title || '').replace(/\s+/g, ' ').trim().slice(0, 70)
      const area = node.closest('header') ? 'header' : node.closest('footer') ? 'footer' : 'main'
      const key = `${area}|${node.tagName}|${name.replace(/\d+/g, '#')}`
      if (known.has(key)) return []
      known.add(key)
      const chosen = ['aria-checked', 'aria-pressed', 'aria-selected'].some((state) => node.getAttribute(state) === 'true') || node.hasAttribute('aria-current')
      return [{ index, name, area, key, chosen, slider: node.getAttribute('role') === 'slider' }]
    })
  }, { selector: SELECTOR, top: ON_TOP })

async function press({ page, acts }, button) {
  const node = (await page.evaluateHandle(({ selector, top, index }) => ([...document.querySelectorAll(top)].at(-1) ?? document.body).querySelectorAll(selector)[index], { selector: SELECTOR, top: ON_TOP, index: button.index })).asElement()
  if (!node) return null
  // Into sight first, and the page at rest: while it rolls nothing takes the pointer (`.hover-still`), which would look
  // like something lying on top — how a click in that moment fares is checked by the scenario „bewegung“.
  await node.scrollIntoViewIfNeeded().catch(() => undefined)
  await page.waitForTimeout(250)
  acts.length = 0
  await page.evaluate(() => {
    const state = () => JSON.stringify([location.href, scrollY, window.__asked, Boolean(document.fullscreenElement), ...Object.keys(localStorage).map((key) => localStorage[key]?.length)])
    window.__state = state
    window.__before = state()
    window.__changes = 0
    window.__watch?.disconnect()
    window.__watch = new MutationObserver((all) => {
      for (const one of all) if (one.type !== 'attributes' || !/^(style|class|d|transform|data-scrolling)$/.test(one.attributeName)) window.__changes += 1
    })
    window.__watch.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true })
  })
  const covered = await node.click({ timeout: 2500 }).then(
    () => null,
    async (error) => {
      await node.evaluate((element) => element.click()).catch(() => undefined)
      return /intercepts|outside|not stable/.exec(String(error))?.[0] ?? 'nicht klickbar'
    },
  )
  // A handle at the very end of its way stays put under a click; the arrow keys move it, one way or the other.
  if (button.slider) {
    await node.focus().catch(() => undefined)
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowLeft']) await page.keyboard.press(key).catch(() => undefined)
  }
  await page.waitForTimeout(700)
  // Gone to another page altogether: that is something, too.
  const did = await page
    .evaluate(() => ({ moved: window.__state() !== window.__before, changed: window.__changes > 0 || [...document.querySelectorAll('video, audio')].some((media) => !media.paused), empty: document.getElementById('root')?.childElementCount === 0 }))
    .catch(() => ({ moved: true, changed: true, empty: false }))
  return { ...did, covered, acted: acts.length > 0 }
}

/* -- Round and round ----------------------------------------------------------------------------------------------- */
const wanted = process.argv.slice(2)
const places = wanted.length ? wanted : Object.keys(PLACES)
const strangers = places.filter((name) => !PLACES[name])
if (strangers.length) {
  console.error(`Kenne ich nicht: ${strangers.join(', ')}. Es gibt: ${Object.keys(PLACES).join(', ')}`)
  process.exit(2)
}
const known = new Set()
const jobs = []
let pressed = 0
let failed = 0
const say = (kind, label, detail = '') => {
  // „?“ — it could not be pressed at all — is no clean run either.
  if (kind !== 'NAME') failed += 1
  console.log(`${kind.padEnd(8)}${label}${detail ? `: ${detail}` : ''}`)
}

for (const place of places) {
  const run = await open(PLACES[place])
  if (run.errors.length) say('WIRFT', `${place} beim Öffnen`, run.errors.join(' | '))
  // Header and footer are the same everywhere: once is enough.
  for (const button of await buttons(run.page)) {
    const key = button.area === 'main' ? `${place}|${button.key}` : button.key
    if (!known.has(key)) jobs.push({ place, button })
    known.add(key)
  }
  await run.context.close()
}
console.log(`${jobs.length} Bedienelemente in ${places.length} Ansichten`)

browser.on('disconnected', () => {
  console.log(`Der Browser ist weg — abgebrochen nach ${pressed} von mindestens ${pressed + jobs.length}.`)
  process.exit(2)
})
async function work() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { place, button, via } = job
    const label = [place, via?.name, button.name || '(ohne Namen)'].filter(Boolean).join(' › ')
    let run
    try {
      run = await open(PLACES[place])
      if (via) await press(run, via)
      run.errors.length = 0
      const target = via ? (await buttons(run.page)).find((one) => one.key === button.key) : button
      const did = target && (await press(run, target))
      if (!did) continue
      pressed += 1
      if (!button.name) say('NAME', label, 'ohne Namen')
      if (run.errors.length) say('WIRFT', label, [...new Set(run.errors)].join(' | '))
      if (did.empty) say('LEER', label)
      if (did.covered) say('VERDECKT', label, did.covered)
      if (!did.moved && !did.changed && !did.acted && !button.chosen && !QUIET.some((one) => one.test(label))) say('TOT', label)
      if (via) continue
      for (const next of await buttons(run.page).catch(() => [])) {
        const key = `${place}|${next.key}`
        if (known.has(key) || known.has(next.key)) continue
        known.add(key)
        jobs.push({ place, button: next, via: button })
      }
    } catch (error) {
      say('?', label, String(error).slice(0, 200))
    } finally {
      await run?.context.close().catch(() => undefined)
    }
  }
}
await Promise.all(Array.from({ length: PAGES }, work))
console.log(`${pressed} gedrückt, ${failed ? `${failed} Befunde` : 'kein Befund'}.`)
process.exit(failed ? 1 : 0)
