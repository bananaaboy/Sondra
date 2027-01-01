// 1.3.19 („scrollen ist nicht mehr smooth beim Lesen“): reading has the page to itself. With a long reading list, a big
// library and a holiday on the page: the long list is not written while one reads, only the one place; the decoration
// rests behind the reader and while something scrolls; the pages further down are there before one is; thin strips stay;
// what was read survives Sondra being ended in the middle of it. And the library stays as it is while a series is open.
import { deflateSync } from 'node:zlib'

import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  let c = 0xffffffff
  for (const b of out.subarray(4, 8 + data.length)) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + data.length)
  return out
}
const png = (w, h, rgb) => {
  const row = Buffer.alloc(1 + w * 3)
  for (let x = 0; x < w; x += 1) row.set(rgb, 1 + x * 3)
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))])
}
const tall = Array.from({ length: 6 }, (_, i) => png(400, 900, [40 + i * 30, 120, 160 - i * 20]).toString('base64'))
const thin = Array.from({ length: 6 }, (_, i) => png(400, 60, [200 - i * 20, 90 + i * 20, 60]).toString('base64'))

const browser = await launch()
const errors = []
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: 'block' })
await context.addInitScript(
  ({ tall, thin }) => {
    if (!localStorage.getItem('e2e:prepared')) {
      localStorage.setItem('e2e:prepared', '1')
      const days = {}
      for (const id of ['neujahr', 'valentin', 'ostern', 'bundesfeier', 'halloween', 'schnee', 'weihnachten']) days[id] = id === 'weihnachten' ? 'always' : 'off'
      localStorage.setItem('sondra:festtage', JSON.stringify(days))
      // A library taken over from Comick or Mihon: nine thousand chapters read.
      const stands = {}
      for (let s = 0; s < 150; s += 1) for (let c = 1; c <= 60; c += 1) stands[`früher ${s}|chapter ${c}`] = { page: 9, total: 10, at: 1_700_000_000_000 + s * 1000 + c }
      localStorage.setItem('sondra:lesen:stand', JSON.stringify(stands))
    }
    const tree = {}
    const add = (name, chapter, count, kind) => {
      for (let i = 0; i < count; i += 1) tree[`downloads/Q/${name}/Chapter ${chapter}/${String(i).padStart(3, '0')}.png`] = kind[i % kind.length]
    }
    // Long enough that no fling, however far it carries, rolls on into the next one.
    add('Serie 00', 1, 90, tall)
    add('Serie 00', 2, 6, tall)
    add('Serie 01', 1, 120, thin)
    for (let s = 2; s < 60; s += 1) add(`Serie ${String(s).padStart(2, '0')}`, 1, 1, tall)
    const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
    const file = (name, path) => ({ name, kind: 'file', getFile: async () => new File([bytes(tree[path])], name, { type: 'image/png', lastModified: 1_700_000_000_000 }) })
    const make = (name, prefix) => ({
      name,
      kind: 'directory',
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      isSameEntry: async () => true,
      async *values() {
        const seen = new Set()
        for (const path of Object.keys(tree)) {
          if (!path.startsWith(prefix)) continue
          const rest = path.slice(prefix.length).split('/')
          if (seen.has(rest[0])) continue
          seen.add(rest[0])
          yield rest.length === 1 ? file(rest[0], prefix + rest[0]) : make(rest[0], `${prefix}${rest[0]}/`)
        }
      },
      async getDirectoryHandle(child) {
        return make(child, `${prefix}${child}/`)
      },
      async getFileHandle(child) {
        return file(child, prefix + child)
      },
    })
    window.__sondraLesenRemembered = make('Mihon', '')
  },
  { tall, thin },
)
const page = await context.newPage()
page.on('pageerror', (error) => !harmless(error) && errors.push(String(error)))
const touch = await context.newCDPSession(page)
/** One fling of the thumb, as a phone sends it. */
const fling = async (dy, rest = 420) => {
  const from = dy < 0 ? 700 : 240
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: from }] })
  for (let i = 1; i <= 8; i += 1) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: from + (dy * i) / 8 }] })
    await page.waitForTimeout(12)
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(rest)
}
const FEST = '[data-festtag], [data-fest-weather], [data-fest-frieze], [data-fest-ground]'
const moving = () => page.evaluate((fest) => document.getAnimations().filter((one) => one.playState === 'running' && one.effect?.target?.closest?.(fest)).length, FEST)
const raw = (key) => page.evaluate((name) => localStorage[name] ?? null, key)
const plain = (key) => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? 'null'), key)
const reader = page.getByRole('dialog', { name: /Lesen:|Serie 0/ }).or(page.locator('[role="dialog"]')).first()

await page.goto(`${BASE}#lesen`)
await page.locator('[data-pick]').nth(50).waitFor({ state: 'attached', timeout: 30_000 })
// The database and the list settle first.
await page.waitForTimeout(6000)

/* -- The decoration rests while something scrolls ------------------------------------------------------------------- */
await page.waitForFunction((fest) => document.getAnimations().some((one) => one.playState === 'running' && one.effect?.target?.closest?.(fest)), FEST, { timeout: 8000 }).catch(() => undefined)
check('Der Festtag bewegt sich, solange nichts geschieht', (await moving()) > 0, String(await moving()))
await fling(-460, 0)
await page.waitForTimeout(80)
check('… und ruht, während gescrollt wird', (await moving()) === 0, String(await moving()))
await page.waitForTimeout(1800)
check('… danach geht er weiter', (await moving()) > 0, String(await moving()))

/* -- The library stays as it is while a series is open ---------------------------------------------------------------- */
await page.evaluate(() => window.scrollTo(0, 0))
await page.waitForTimeout(400)
await page.evaluate(() => document.querySelectorAll('[data-pick]').forEach((node) => (node.__before = true)))
await page.locator('[data-pick]', { hasText: 'Serie 00' }).locator('button').first().tap()
await page.locator('[data-cover-box="head"]').waitFor()
await page.waitForTimeout(700)
check('Eine Serie ist offen: von der Liste steht nichts auf der Seite', (await page.locator('[data-pick]:visible').count()) === 0)

/* -- Reading ---------------------------------------------------------------------------------------------------------- */
await page.getByRole('button', { name: /^Lesen: Kapitel 1/ }).tap()
await page.locator('[data-page="0"] img').waitFor({ timeout: 15_000 })
await page.waitForTimeout(1200)
if (!(await page.evaluate(() => (document.querySelector('[data-page]')?.closest('.overflow-auto')?.scrollHeight ?? 0) > 5000))) await page.getByRole('button', { name: 'Streifen' }).first().tap()
await page.waitForTimeout(600)
const taken = await page.evaluate(() => [...document.querySelectorAll('[data-page] img')].filter((img) => img.naturalWidth).length)
check('Ein Kapitel öffnet mit den Seiten in Reichweite, nicht mit allen neunzig', taken >= 4 && taken <= 12, String(taken))
const list = await raw('sondra:lesen:stand')
const database = () =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const opening = indexedDB.open('sondra-datenbank')
        opening.onsuccess = () => {
          const db = opening.result
          if (!db.objectStoreNames.contains('dateien')) return db.close(), resolve(0)
          const tx = db.transaction('dateien')
          // Just being written anew: Chromium cannot read it for a moment.
          tx.onabort = () => (db.close(), resolve(0))
          const asked = tx.objectStore('dateien').get('Sondra.sqlite')
          asked.onsuccess = () => (db.close(), resolve(asked.result?.at ?? 0))
        }
        opening.onerror = () => resolve(0)
      }),
  )
const written = await database()
/** What stands unpainted within the window, and how far down the pages are there already. */
const view = () =>
  page.evaluate(() => {
    const box = document.querySelector('[data-page]').closest('.overflow-auto').getBoundingClientRect()
    const pages = [...document.querySelectorAll('[data-page]')].map((node) => ({ at: node.getBoundingClientRect(), there: Boolean(node.querySelector('img')?.naturalWidth) }))
    const missing = pages.find((one) => one.at.bottom > box.top && !one.there)
    return { empty: pages.filter((one) => one.at.bottom > box.top + 1 && one.at.top < box.bottom - 1 && !one.there).length, ahead: Math.round((missing?.at.top ?? Infinity) - box.bottom) }
  })
let empty = 0
let least = Infinity
for (let i = 0; i < 9; i += 1) {
  await fling(-460)
  const now = await view()
  empty += now.empty
  least = Math.min(least, now.ahead)
}
check('Neun Schwünge durch den Streifen: nie steht eine leere Seite im Bild', empty === 0, String(empty))
check('… und weit voraus ist schon geladen', least > 1500, `${least} px`)
await page.waitForTimeout(900)
const here = await plain('sondra:lesen:hier')
const place = Object.values(here ?? {})[0]
check('Die Stelle ist sofort gemerkt, in einer eigenen kurzen Zeile', Object.keys(here ?? {}).join() === 'serie 00|chapter 1' && place.page > 3 && place.total === 90, JSON.stringify(here))
check('… versiegelt', /^§[GS]2:/.test((await raw('sondra:lesen:hier')) ?? '') && !((await raw('sondra:lesen:hier')) ?? '').includes('serie'), ((await raw('sondra:lesen:hier')) ?? '').slice(0, 12))
check('… die lange Liste wurde dabei nicht neu geschrieben', (await raw('sondra:lesen:stand')) === list && list.length > 10_000, String(list?.length))
await page.waitForTimeout(2500)
check('… und die Datenbank auch nicht', (await database()) === written)
check('Hinter dem Leser ruht der Festtag', (await moving()) === 0, String(await moving()))
await page.screenshot({ path: `${OUT}lesen-ruhig.png` })

/* -- Ended in the middle of it ------------------------------------------------------------------------------------------ */
// The last fling has run out by now.
const last = Object.values((await plain('sondra:lesen:hier')) ?? {})[0]
const second = await context.newPage()
second.on('pageerror', (error) => !harmless(error) && errors.push(String(error)))
// A crash tells nobody: the same storage, opened anew, with the first page still standing in the reader.
await second.goto(`${BASE}#start`)
await second.waitForFunction(() => localStorage.getItem('sondra:lesen:hier') === null && localStorage.getItem('sondra:lesen:stand')?.includes('serie 00'), null, { timeout: 20_000 }).catch(() => undefined)
const found = await second.evaluate(() => {
  const stands = JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}')
  return { mine: stands.s?.['serie 00']?.['chapter 1'] ?? stands['serie 00|chapter 1'] ?? null, old: Object.keys(stands.s ?? {}).length }
})
check('Mitten im Lesen beendet: beim nächsten Start steht die Stelle in der Liste, neben allem anderen', found.mine !== null && (found.mine[0] ?? found.mine.page) === last.page && found.old >= 150, JSON.stringify({ last, ...found }))
await second.close()

/* -- Closed: into the list, once --------------------------------------------------------------------------------------- */
await page.bringToFront()
await fling(-460)
await fling(-460, 900)
await page.keyboard.press('Escape')
await page.locator('[data-page]').first().waitFor({ state: 'detached' })
await page.waitForFunction(() => localStorage.getItem('sondra:lesen:hier') === null, null, { timeout: 5000 }).catch(() => undefined)
const after = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:stand')).s?.['serie 00']?.['chapter 1'])
check('Geschlossen: die Stelle steht in der Liste, die eigene Zeile ist weg', (await raw('sondra:lesen:hier')) === null && after?.[0] >= place.page, JSON.stringify(after))
check('… und auf der Seite der Serie', /Seite \d+ von 90/.test((await page.locator('ol li').first().textContent()) ?? ''), (await page.locator('ol li').first().textContent())?.slice(0, 80))
for (let i = 0; i < 40 && (await database()) <= written; i += 1) await page.waitForTimeout(500)
check('… danach folgt die Datenbank', (await database()) > written)

await page.locator('[role="tabpanel"]').getByRole('button', { name: /^Lesen$/ }).tap()
await page.locator('[data-pick]:visible').first().waitFor()
await page.waitForTimeout(600)
const stayed = await page.evaluate(() => [document.querySelectorAll('[data-pick]').length, [...document.querySelectorAll('[data-pick]')].filter((node) => node.__before).length])
// The one just read moves over to „Am Lesen“, another group: that one is new there.
check('Zurück: es sind dieselben Kacheln, nicht alle neu gemacht', stayed[0] === 60 && stayed[1] >= 59, stayed.join(' / '))

/* -- Opened anew: first what fits the screen --------------------------------------------------------------------------------- */
const shelves = await page.evaluate(async () => {
  const rest = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  window.scrollTo(0, 0)
  await rest(300)
  location.hash = '#kalender'
  await rest(1200)
  const counts = []
  const watch = new MutationObserver(() => {
    const now = document.querySelectorAll('[data-pick]').length
    if (now && now !== counts.at(-1)) counts.push(now)
  })
  watch.observe(document.body, { childList: true, subtree: true })
  location.hash = '#lesen'
  await rest(2500)
  watch.disconnect()
  return counts
})
check('Der Reiter öffnet mit dem, was auf den Bildschirm passt, der Rest folgt von selbst', shelves[0] >= 16 && shelves[0] < 30 && shelves.at(-1) === 60, shelves.join(' → '))

/* -- A chapter cut into thin strips --------------------------------------------------------------------------------------- */
await page.evaluate(() => [...document.querySelectorAll('[data-pick]')].find((node) => node.textContent.includes('Serie 01')).scrollIntoView({ block: 'center' }))
await page.locator('[data-pick]', { hasText: 'Serie 01' }).locator('button').first().tap()
await page.getByRole('button', { name: /^Lesen: Kapitel 1/ }).tap()
await page.locator('[data-page="0"] img').waitFor({ timeout: 15_000 })
await page.waitForTimeout(1500)
if (!(await page.evaluate(() => (document.querySelector('[data-page]')?.closest('.overflow-auto')?.scrollHeight ?? 0) > 4000))) {
  await page.mouse.click(195, 420)
  await page.getByRole('button', { name: /Streifen/ }).first().click({ timeout: 4000 }).catch(() => undefined)
  await page.waitForTimeout(1200)
}
let gone = 0
for (let i = 0; i < 6; i += 1) {
  await fling(i < 3 ? -420 : 420, 700)
  gone += (await view()).empty
}
check('Ein Kapitel aus 120 schmalen Streifen: vor und zurück bleibt nichts leer', gone === 0, String(gone))

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
