// A cover from another address (1.3.16): fetched past the browser's readable cache where the host allows it, kept
// sealed, there again after a reload without the host — and shown the ordinary way where the host does not allow it.
import { deflateSync } from 'node:zlib'

import { BASE, check, finish, harmless, launch } from './lib.mjs'

const crc = (() => {
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k += 1) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
  return (bytes) => { let c = 0xffffffff; for (const byte of bytes) c = table[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
})()
const chunk = (type, data) => {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'latin1')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, tail])
}
/** A plain picture of one colour, 60 × 90. */
const png = (r, g, b) => {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(60, 0)
  head.writeUInt32BE(90, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: 60 }, () => Buffer.from([r, g, b])))])
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: 90 }, () => row)))), chunk('IEND', Buffer.alloc(0))])
}

const OPEN = 'https://bilder.beispiel.test/frieren-cover.png'
const CLOSED = 'https://zu.beispiel.test/dandadan-cover.png'
const entry = (id, title, cover) => ({ id, title, url: '', cover, status: 'watching', season: 1, episode: 2, seasons: [{ number: 1, episodes: 12 }], watched: { 1: [1] }, addedAt: 1, updatedAt: 1 })

const browser = await launch()
const errors = []
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
await context.addInitScript((list) => {
  if (!localStorage.getItem('sondra:saved_links')) localStorage.setItem('sondra:saved_links', JSON.stringify(list))
}, [entry('a', 'Frieren', OPEN), entry('b', 'Dandadan', CLOSED)])
let away = false
const asked = []
await context.route('https://*.beispiel.test/**', (route) => {
  const url = route.request().url()
  asked.push(`${route.request().resourceType()} ${url}`)
  if (away) return route.abort()
  return route.fulfill({ body: url === OPEN ? png(200, 30, 40) : png(30, 60, 200), contentType: 'image/png', headers: url === OPEN ? { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=86400' } : { 'access-control-allow-origin': 'https://jemand.anders.test', 'cache-control': 'public, max-age=86400' } })
})
const page = await context.newPage()
page.on('pageerror', (error) => {
  if (!harmless(error)) errors.push(String(error))
})

/** The colour in the middle of the cover beside a series' name. */
const colour = (title) =>
  page.evaluate((name) => {
    for (const cover of document.querySelectorAll('[data-cover="there"]')) {
      let near = cover.parentElement
      while (near && !near.textContent.trim()) near = near.parentElement
      if (!near?.textContent.includes(name)) continue
      const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
      const paint = canvas.getContext('2d')
      let pixel
      try {
        paint.drawImage(cover, (cover.naturalWidth ?? cover.width) >> 1, (cover.naturalHeight ?? cover.height) >> 1, 1, 1, 0, 0, 1, 1)
        pixel = paint.getImageData(0, 0, 1, 1).data
      } catch {
        return 'fremd' // drawn from an ordinary <img> of a host that lets nobody read it
      }
      const [r, g, b, a] = pixel
      if (a) return r > 150 && b < 90 ? 'rot' : b > 150 && r < 90 ? 'blau' : `${r},${g},${b}`
    }
    return 'keins'
  }, title)
const until = async (title, wanted) => {
  let is = ''
  for (let tries = 0; tries < 40; tries += 1) {
    is = await colour(title)
    if (is === wanted) break
    await page.waitForTimeout(150)
  }
  return is
}

await page.goto(`${BASE}#serien`)
check('Das Cover eines Rechners, der es erlaubt, steht da', (await until('Frieren', 'rot')) === 'rot', await colour('Frieren'))
check('… geholt am Zwischenspeicher vorbei, nicht als gewöhnliches Bild', asked.includes(`fetch ${OPEN}`) && !asked.includes(`image ${OPEN}`), asked.join(' · '))
check('Eines, das sich nicht lesen lässt, steht trotzdem da', (await until('Dandadan', 'fremd')) === 'fremd', await colour('Dandadan'))
await page.waitForTimeout(600)

const lying = await page.evaluate(async () => {
  const text = []
  for (const { name } of await indexedDB.databases()) {
    const base = await new Promise((resolve, reject) => { const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
    for (const store of base.objectStoreNames) {
      const [keys, values] = await Promise.all(['getAllKeys', 'getAll'].map((ask) => new Promise((resolve) => { const r = base.transaction(store).objectStore(store)[ask](); r.onsuccess = () => resolve(r.result); r.onerror = () => resolve([]) })))
      for (const value of [...keys, ...values]) {
        const seen = JSON.stringify(value, (_, inner) => (inner instanceof ArrayBuffer ? `B:${new TextDecoder('latin1').decode(inner)}` : ArrayBuffer.isView(inner) ? `B:${new TextDecoder('latin1').decode(inner)}` : inner))
        text.push(`${name}/${store} ${seen}`)
        for (const part of Object.values(value ?? {})) if (part instanceof Blob) text.push(`${name}/${store} B:${new TextDecoder('latin1').decode(await part.arrayBuffer())}`)
      }
    }
    base.close()
  }
  return { rows: text.length, readable: text.filter((line) => /beispiel\.test|frieren|PNG\r|IHDR/i.test(line)).map((line) => line.slice(0, 80)) }
})
check('Im Browser liegt weder die Adresse noch das Bild lesbar', lying.rows > 0 && lying.readable.length === 0, JSON.stringify(lying))

away = true
asked.length = 0
await page.reload()
check('Nach dem Neuladen steht das Cover da, auch wenn der Rechner nicht antwortet', (await until('Frieren', 'rot')) === 'rot', await colour('Frieren'))
check('… und wurde nicht noch einmal gefragt', !asked.some((line) => line.endsWith(OPEN)), asked.join(' · '))

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' · '))
await browser.close()
finish()
