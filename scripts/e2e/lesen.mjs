// „Lesen“: empty until a folder is chosen; then the library of what lies in it (Mihon's layout: image folders
// and .cbz), the series page, the reader in its three views, and the place where one stopped.
import { deflateSync } from 'node:zlib'

import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

/* -- Fixtures: real PNGs and a real CBZ, made here -------------------------------------------------- */
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}
/** A solid-colour PNG of the given size. */
const png = (w, h, [r, g, b]) => {
  const row = Buffer.alloc(1 + w * 3)
  for (let x = 0; x < w; x += 1) row.set([r, g, b], 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: h }, () => row))
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
/** A stored ZIP. */
const zip = (entries) => {
  const parts = []
  const central = []
  let offset = 0
  for (const [name, data] of entries) {
    const n = Buffer.from(name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(n.length, 26)
    parts.push(local, n, data)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(20, 4)
    c.writeUInt16LE(20, 6)
    c.writeUInt32LE(crc32(data), 16)
    c.writeUInt32LE(data.length, 20)
    c.writeUInt32LE(data.length, 24)
    c.writeUInt16LE(n.length, 28)
    c.writeUInt32LE(offset, 42)
    central.push(c, n)
    offset += 30 + n.length + data.length
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, dir, end])
}
const colour = (i) => [40 + i * 30, 80 + ((i * 53) % 120), 160 - i * 20]
const pages = (count, w = 400, h = 600) => Array.from({ length: count }, (_, i) => [`${String(i + 1).padStart(3, '0')}.png`, png(w, h, colour(i))])

/** The tree: a path → bytes. */
const files = {
  'downloads/MangaDex/Berserk/Chapter 1/001.png': png(400, 600, colour(0)),
  'downloads/MangaDex/Berserk/Chapter 1/002.png': png(400, 600, colour(1)),
  'downloads/MangaDex/Berserk/Chapter 1/003.png': png(400, 600, colour(2)),
  'downloads/MangaDex/Berserk/Chapter 2/001.png': png(400, 600, colour(3)),
  'downloads/MangaDex/Berserk/Chapter 2/002.png': png(400, 600, colour(4)),
  'downloads/MangaDex/Berserk/Chapter 10/001.png': png(400, 600, colour(5)),
  'downloads/MangaDex/Berserk/Chapter 3_tmp/001.png': png(400, 600, colour(6)),
  'downloads/Asura/Solo Leveling/Asura Scans_Chapter 1.cbz': zip(pages(4, 300, 900)),
  'downloads/Asura/Solo Leveling/Asura Scans_Chapter 2.cbz': zip(pages(2, 300, 900)),
  'local/Eigener/cover.png': png(200, 280, [200, 60, 60]),
  'local/Eigener/Kapitel 1.cbz': zip(pages(2)),
  'autobackup/mihon_2026-11-29.tachibk.gz': Buffer.from('sicherung'),
  'local/Alt/Buch.pdf': Buffer.from('%PDF'),
}
const encoded = Object.fromEntries(Object.entries(files).map(([path, data]) => [path, data.toString('base64')]))

const browser = await launch()
const errors = []
const open = async (viewport = { width: 1280, height: 900 }) => {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' })
  await context.addInitScript((tree) => {
    // A folder kept in memory, with what the folder API gives for listing and reading.
    const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const make = (name, prefix) => ({
      name,
      kind: 'directory',
      async queryPermission() {
        return 'granted'
      },
      async requestPermission() {
        return 'granted'
      },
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
      async getDirectoryHandle(part) {
        return make(part, `${prefix}${part}/`)
      },
      async getFileHandle(part) {
        return file(part, prefix + part)
      },
    })
    const file = (name, path) => ({
      name,
      kind: 'file',
      async getFile() {
        return new File([bytes(tree[path])], name, { type: /\.png$/.test(name) ? 'image/png' : '' })
      },
    })
    window.showDirectoryPicker = async () => make('Mihon', '')
  }, encoded)
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  return { context, page }
}
const dialog = (page) => page.getByRole('dialog')
const loaded = (page) => dialog(page).locator('img[src^="blob:"]')

/* -- Empty until a folder is chosen ----------------------------------------------------------------------- */
{
  const { context, page } = await open()
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('heading', { name: 'Lesen' }).waitFor({ timeout: 15_000 })
  check('Der Reiter „Lesen“ ist der gewählte, die Seite ist leer: kein Ordner, keine Quelle', ((await page.locator('nav [aria-current="page"]').first().textContent()) ?? '').includes('Lesen') && (await page.getByRole('button', { name: 'Ordner wählen' }).count()) === 1 && (await page.locator('button:has(img)').count()) === 0)
  check('Die Seite sagt, was nicht geht', (await page.getByText('CBR (RAR) und PDF liest Sondra noch nicht.').count()) === 1)
  await page.screenshot({ path: `${OUT}lesen-leer.png` })

  /* -- The library -------------------------------------------------------------------------------------- */
  await page.getByRole('button', { name: 'Ordner wählen' }).click()
  await page.getByText('3 Serien, 6 Kapitel').waitFor({ timeout: 15_000 }).catch(() => undefined)
  const heading = (await page.locator('main header p').first().textContent()) ?? ''
  check('Die Bibliothek: drei Serien, Mihons Sicherungen und _tmp zählen nicht', /Mihon · 3 Serien, 6 Kapitel/.test(heading), heading)
  check('Titel und Quelle stehen an den Kacheln', (await page.getByText('Berserk', { exact: true }).count()) >= 1 && (await page.getByText('MangaDex', { exact: true }).count()) === 1 && (await page.getByText('Asura', { exact: true }).count()) === 1)
  check('Was Sondra nicht liest, wird gezählt (PDF)', (await page.getByText('1 Datei (CBR, PDF …) liest Sondra noch nicht.').count()) === 1)
  await page.waitForTimeout(800)
  check('Titelbilder: cover.png wird genommen, sonst die erste Seite', (await page.locator('main button img[src^="blob:"]').count()) === 3)
  await page.screenshot({ path: `${OUT}lesen-bibliothek.png` })

  /* -- A series ------------------------------------------------------------------------------------------ */
  await page.getByRole('button', { name: /Berserk/ }).first().click()
  const rows = await page.locator('ol li').allTextContents()
  check('Kapitel natürlich sortiert (1, 2, 10) mit Art', rows.map((r) => r.replace(/\s+/g, ' ').trim()).join('|') === 'Chapter 1Ordner|Chapter 2Ordner|Chapter 10Ordner', rows.join('|'))
  check('„Lesen: Chapter 1“ führt', (await page.getByRole('button', { name: 'Lesen: Chapter 1' }).count()) === 1)

  /* -- The reader: strip ------------------------------------------------------------------------------------ */
  await page.getByRole('button', { name: 'Lesen: Chapter 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(600)
  // Pages are fetched when they come near the window, not all at once: the first two are in reach, the third is not.
  check('Streifen: die Seiten in Reichweite kommen, die dritte noch nicht', (await loaded(page).count()) === 2)
  await page.keyboard.press('End')
  await page.waitForTimeout(800)
  check('Streifen: ans Ende gescrollt, kommt auch die dritte', (await loaded(page).count()) === 3)
  await page.keyboard.press('Home')
  await page.waitForTimeout(500)
  const boxes = await loaded(page).evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect()).map((r) => [Math.round(r.x), Math.round(r.y)]))
  check('Streifen: gleiche Spalte, jede Seite tiefer', boxes.length >= 2 && boxes[0][0] === boxes[1][0] && boxes[1][1] > boxes[0][1], JSON.stringify(boxes))
  check('Der Zähler beginnt bei 1/3', (await dialog(page).getByText('1/3').count()) === 1)
  await page.screenshot({ path: `${OUT}lesen-streifen.png` })

  /* -- Single page, keys ----------------------------------------------------------------------------------------- */
  await dialog(page).getByRole('button', { name: 'Seite', exact: true }).click()
  await page.waitForTimeout(400)
  check('Einzelseite: eine Seite, 1/3', (await loaded(page).count()) >= 1 && (await dialog(page).getByText('1/3').count()) === 1)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(300)
  check('Pfeil rechts: nächste Seite', (await dialog(page).getByText('2/3').count()) === 1)
  await dialog(page).getByRole('button', { name: 'Von rechts' }).click()
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(300)
  check('Von rechts: Pfeil links blättert vor', (await dialog(page).getByText('3/3').count()) === 1)
  await dialog(page).getByRole('button', { name: 'Doppelseite' }).click()
  await page.keyboard.press('Home')
  await page.waitForTimeout(500)
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(500)
  check('Doppelseite: Titelseite allein, dann zwei nebeneinander', (await dialog(page).getByText('2–3/3').count()) === 1 && (await loaded(page).count()) === 2, (await dialog(page).textContent())?.slice(0, 120))
  await page.screenshot({ path: `${OUT}lesen-doppel.png` })

  /* -- The place ------------------------------------------------------------------------------------------------------ */
  await dialog(page).getByRole('button', { name: 'Seite', exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(700)
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  check('Escape schliesst den Leser', (await dialog(page).count()) === 0)
  const stand = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}'))
  check('Der Stand liegt je Kapitel im Speicher', Object.keys(stand).some((k) => k === 'berserk|chapter 1') && stand['berserk|chapter 1'].total === 3, JSON.stringify(stand))
  const chapterRow = (await page.locator('ol li').first().textContent()) ?? ''
  check('Die Kapitelzeile nennt die Seite', /Seite \d von 3/.test(chapterRow), chapterRow)
  await page.getByRole('button', { name: /^Weiterlesen: Chapter 1/ }).click()
  await dialog(page).waitFor()
  await page.waitForTimeout(500)
  check('„Weiterlesen“ öffnet an der Stelle, nicht am Anfang', (await dialog(page).getByText('1/3').count()) === 0)
  await page.keyboard.press('Escape')

  /* -- A CBZ ----------------------------------------------------------------------------------------------------------- */
  await page.getByRole('button', { name: /Bibliothek/ }).click()
  await page.getByRole('button', { name: /Solo Leveling/ }).first().click()
  const cbzRows = ((await page.locator('ol li').allTextContents()) ?? []).map((r) => r.replace(/\s+/g, ' ').trim())
  check('CBZ: Kapitel ohne Scanlator-Vorsatz, als CBZ gekennzeichnet', cbzRows.join('|') === 'Chapter 1CBZ|Chapter 2CBZ', cbzRows.join('|'))
  await page.getByRole('button', { name: 'Lesen: Chapter 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(600)
  check('CBZ: die vier Seiten kommen aus dem Archiv', (await dialog(page).getByText(/\d\/4/).count()) === 1)
  await dialog(page).getByRole('button', { name: 'Nächstes Kapitel' }).click()
  await page.waitForTimeout(600)
  check('Nächstes Kapitel: zwei Seiten', (await dialog(page).getByText(/Chapter 2/).count()) >= 1 && (await dialog(page).getByText(/\d\/2/).count()) === 1)
  await page.keyboard.press('Escape')
  await context.close()
}

/* -- The phone ---------------------------------------------------------------------------------------------------------------- */
{
  const { context, page } = await open({ width: 390, height: 844 })
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: 'Ordner wählen' }).click()
  await page.getByText(/3 Serien/).first().waitFor({ timeout: 15_000 })
  check('Handy: nichts läuft über den Rand', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  const tiles = await page.locator('main button:has(div.aspect-\\[5\\/7\\])').evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().x)))
  check('Handy: zwei Kacheln nebeneinander', new Set(tiles).size === 2, JSON.stringify(tiles))
  await page.screenshot({ path: `${OUT}lesen-handy.png` })
  await page.getByRole('button', { name: /Berserk/ }).first().click()
  await page.getByRole('button', { name: 'Lesen: Chapter 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  check('Handy: der Leser passt in den Bildschirm', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await page.screenshot({ path: `${OUT}lesen-handy-leser.png` })
  await context.close()
}

check('Keine Fehler auf der Seite', errors.length === 0, errors.join('; '))
await browser.close()
finish()
