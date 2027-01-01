// „Lesen“: empty until a folder is chosen; then the library of what lies in it (Mihon's layout: image folders
// and .cbz), the series page, the reader in its three views, and the place where one stopped.
import fs from 'node:fs'
import { deflateSync, gzipSync } from 'node:zlib'

import { BASE, FOLDER, OUT, check, create as driveCreate, drive as fakeDrive, files as driveFiles, finish, harmless, launch, middleOf } from './lib.mjs'
import { makePdf } from '../pdf-fixture.mjs'

/** The chapter rows' names, without the day the file came (`data-chapter-date`, 1.3.2). */
// The page changes a frame or two after the click: the browser first keeps a picture of the old one (`lib/travel.ts`).
const seriesStands = (page) => page.locator('[data-cover-box="head"]').waitFor({ timeout: 10_000 })
const chapterNames = async (page) => {
  await page.locator('ol li > button:first-child').first().waitFor({ timeout: 10_000 })
  return page.locator('ol li > button:first-child').evaluateAll((buttons) =>
    buttons.map((button) => {
      const copy = button.cloneNode(true)
      copy.querySelectorAll('[data-chapter-date]').forEach((date) => date.remove())
      return copy.textContent ?? ''
    }),
  )
}
import { makeRar5 } from '../rar-fixture.mjs'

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

/** A Mihon backup as its protobuf describes it: Berserk with chapters 1 and 2 read, 10 not, and a series that is not here. */
function mihonBackup() {
  const varint = (n) => (n < 0x80 ? [n] : [(n % 0x80) | 0x80, ...varint(Math.floor(n / 0x80))])
  const str = (f, t) => [...varint(f * 8 + 2), ...varint(Buffer.byteLength(t)), ...Buffer.from(t)]
  const num = (f, n) => [...varint(f * 8), ...varint(n)]
  const msg = (f, inner) => [...varint(f * 8 + 2), ...varint(inner.length), ...inner]
  const float = (f, v) => {
    const b = Buffer.alloc(4)
    b.writeFloatLE(v)
    return [...varint(f * 8 + 5), ...b]
  }
  const chapter = (name, number, read) => msg(16, [...str(2, name), ...num(4, read ? 1 : 0), ...float(9, number)])
  const manga = (title, chapters) => msg(1, [...str(3, title), ...chapters.flat()])
  return Buffer.from([...manga('Berserk', [chapter('Chapter 1', 1, true), chapter('Chapter 2', 2, true), chapter('Chapter 10', 10, false)]), ...manga('Nicht hier', [chapter('Chapter 1', 1, true)])])
}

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
  'autobackup/mihon_2026-11-29.tachibk': gzipSync(mihonBackup()),
  'local/Alt/Buch.cb7': Buffer.from('7z'),
}
const encoded = Object.fromEntries(Object.entries(files).map(([path, data]) => [path, data.toString('base64')]))
/** .cbr (a real RAR), a .cbr that is really a ZIP, and a PDF: one series of three chapters. */
const formatFiles = {
  'downloads/Test/Rarbuch/Chapter 1.cbr': makeRar5(pages(2)),
  'downloads/Test/Rarbuch/Chapter 2.cbr': zip(pages(2)),
  'downloads/Test/Rarbuch/Chapter 3.pdf': makePdf([[0.8, 0.2, 0.2], [0.2, 0.4, 0.8]]),
  'local/Alt/Notizen.cb7': Buffer.from('7z'),
}
const encodedFormats = Object.fromEntries(Object.entries(formatFiles).map(([path, data]) => [path, data.toString('base64')]))

const browser = await launch()
const errors = []
/** Every place: the list, and the line of its own the reader keeps while it is open (1.3.19). */
const places = (page) => page.evaluate(() => ({ ...JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}'), ...JSON.parse(localStorage.getItem('sondra:lesen:hier') ?? '{}') }))
const open = async (viewport = { width: 1280, height: 900 }, { remembered = false, colorScheme = 'light', tree = encoded, touch = false } = {}) => {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', colorScheme, ...(touch ? { hasTouch: true, isMobile: true } : {}) })
  await context.addInitScript(({ tree, remember }) => {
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
    // A folder kept from last time (a real handle is stored in IndexedDB; this one lives in memory).
    if (remember) window.__sondraLesenRemembered = make('Mihon', '')
  }, { tree, remember: remembered })
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  return { context, page }
}
// The reader is a div with role dialog; the Merkliste-style dialogs are <dialog> elements, which close with an exit animation.
const dialog = (page) => page.locator('div[role="dialog"]')
const dialogsClosed = (page) => page.waitForFunction(() => !document.querySelector('dialog[open]'))
const loaded = (page) => dialog(page).locator('img[data-shot][src^="blob:"]')

/* -- Empty until a folder is chosen ----------------------------------------------------------------------- */
{
  const { context, page } = await open()
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('heading', { name: 'Lesen', exact: true }).waitFor({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Ordner wählen' }).waitFor()
  check('Der Reiter „Lesen“ ist der gewählte, die Seite ist leer: kein Ordner, keine Quelle', ((await page.locator('nav [aria-current="page"]').first().textContent()) ?? '').includes('Lesen') && (await page.getByRole('button', { name: 'Ordner wählen' }).count()) === 1 && (await page.locator('button:has(img)').count()) === 0)
  check('Die Seite sagt, was nicht geht', (await page.getByText('Auch Bücher: .epub ohne Kopierschutz. CB7 und 7z liest Sondra noch nicht.').count()) === 1)
  await page.screenshot({ path: `${OUT}lesen-leer.png` })

  /* -- The library -------------------------------------------------------------------------------------- */
  await page.getByRole('button', { name: 'Ordner wählen' }).click()
  await toLibrary(page, 15_000)
  // The head: the figures („0 am Lesen“, „3 später“) and where the library comes from.
  const heading = ((await page.locator('main header').first().innerText()) ?? '').replace(/\s+/g, ' ')
  check('Die Bibliothek: drei Serien (nichts begonnen: alle „Später“), Mihons Sicherungen und _tmp zählen nicht', /0 am Lesen/.test(heading) && /3 später/.test(heading) && /Mihon/.test(heading) && (await page.locator('main section[aria-label="Später"] div.group').count()) === 3, heading)
  check('Titel und Quelle stehen an den Kacheln', (await page.getByText('Berserk', { exact: true }).count()) >= 1 && (await page.getByText('MangaDex', { exact: true }).count()) === 1 && (await page.getByText('Asura', { exact: true }).count()) === 1)
  check('Was Sondra nicht liest, wird gezählt (CB7)', (await page.getByText('1 Datei (CB7, 7z) liest Sondra noch nicht.').count()) === 1)
  await page.waitForTimeout(800)
  check('Titelbilder: cover.png wird genommen, sonst die erste Seite — in Geräte-Pixeln gezeichnet, nie vom Browser verkleinert', (await page.locator('main button [data-cover="there"]').count()) === 3 && (await page.locator('main button img[data-cover]').evaluateAll((all) => all.every((one) => Math.abs(one.naturalWidth - one.getBoundingClientRect().width * devicePixelRatio) <= 1))))
  await page.screenshot({ path: `${OUT}lesen-bibliothek.png` })

  /* -- A series ------------------------------------------------------------------------------------------ */
  await page.getByRole('button', { name: /Berserk/ }).first().click()
  await seriesStands(page)
  const rows = await chapterNames(page)
  check('Jedes Kapitel aus dem Ordner sagt, seit wann es da ist', (await page.locator('ol li [data-chapter-date]').count()) === 3)
  check('Kapitel natürlich sortiert (1, 2, 10), als „Kapitel n“', rows.map((r) => r.replace(/\s+/g, ' ').trim()).join('|') === 'Kapitel 1|Kapitel 2|Kapitel 10', rows.join('|'))
  check('„Lesen: Kapitel 1“ führt', (await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).count()) === 1)

  /* -- Where one left (1.3.3): away to another tab and back, the series is open again -------------------------- */
  await page.evaluate(() => (location.hash = '#merkliste'))
  await page.locator('[role="tabpanel"].panel-root').getByRole('heading', { name: 'Serien', exact: true }).first().waitFor({ timeout: 10_000 }).catch(() => undefined)
  await page.evaluate(() => (location.hash = '#lesen'))
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).waitFor({ timeout: 10_000 }).catch(() => undefined)
  check('Zurück in „Lesen“: die Serie, die offen war, ist wieder offen', (await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).count()) === 1)

  /* -- The reader: strip ------------------------------------------------------------------------------------ */
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(600)
  // Pages are fetched when they come near the window (how far, and that a long chapter is not taken whole: „lesen-ruhig“).
  check('Streifen: die Seiten in Reichweite kommen', (await loaded(page).count()) === 3)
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
  const pageSlider = dialog(page).getByRole('slider', { name: 'Seite wählen' })
  const sliderBox = await pageSlider.boundingBox()
  await page.mouse.click(sliderBox.x + sliderBox.width - 3, sliderBox.y + sliderBox.height / 2)
  await page.waitForTimeout(300)
  check('Der Schieber unten springt zu einer Seite (ein Klick ans Ende)', (await dialog(page).getByText('3/3').count()) === 1 && (await pageSlider.getAttribute('aria-valuenow')) === '3')
  // Held and drawn back: the thumb follows, the page with it (1.2.22: „die Slider-Bar geht nicht“).
  await page.mouse.move(sliderBox.x + sliderBox.width - 3, sliderBox.y + sliderBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(sliderBox.x + sliderBox.width / 2, sliderBox.y + sliderBox.height / 2, { steps: 6 })
  const bubble = await dialog(page).locator('[data-page-slider] .value').textContent().catch(() => '')
  await page.mouse.up()
  await page.waitForTimeout(300)
  check('Gezogen: der Schieber sagt die Seite unter dem Finger und bleibt dort', /2 \/ 3/.test(bubble ?? '') && (await dialog(page).getByText('2/3').count()) === 1, bubble ?? '')
  await pageSlider.focus()
  await page.keyboard.press('End')
  await page.waitForTimeout(200)
  check('Tasten am Schieber: Ende geht zur letzten Seite', (await dialog(page).getByText('3/3').count()) === 1)
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(200)
  await pageSlider.blur()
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
  const stand = await places(page)
  check('Der Stand liegt je Kapitel im Speicher', Object.keys(stand).some((k) => k === 'berserk|chapter 1') && stand['berserk|chapter 1'].total === 3, JSON.stringify(stand))
  let chapterRow = ''
  for (let i = 0; i < 20 && !/Seite \d von 3/.test(chapterRow); i += 1) {
    if (i) await page.waitForTimeout(150)
    chapterRow = (await page.locator('ol li').first().textContent()) ?? ''
  }
  check('Die Kapitelzeile nennt die Seite', /Seite \d von 3/.test(chapterRow), chapterRow)
  await page.getByRole('button', { name: /^Weiterlesen: Kapitel 1/ }).click()
  await dialog(page).waitFor()
  await page.waitForTimeout(500)
  check('„Weiterlesen“ öffnet an der Stelle, nicht am Anfang', (await dialog(page).getByText('1/3').count()) === 0)
  await page.keyboard.press('Escape')

  /* -- A CBZ ----------------------------------------------------------------------------------------------------------- */
  await page.locator('[role="tabpanel"]').getByRole('button', { name: /^Lesen$/ }).click()
  await page.locator('[data-cover-box="head"]').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: /Solo Leveling/ }).first().click()
  await seriesStands(page)
  const cbzRows = (await chapterNames(page)).map((r) => r.replace(/\s+/g, ' ').trim())
  check('CBZ: Kapitel ohne Scanlator-Vorsatz, als „Kapitel n“', cbzRows.join('|') === 'Kapitel 1|Kapitel 2', cbzRows.join('|'))
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(600)
  check('CBZ: die vier Seiten kommen aus dem Archiv', (await dialog(page).getByText(/\d\/4/).count()) === 1)
  // 1.2.21: at the end of the strip, reading simply goes on — the next chapter hangs below, no button to press.
  if ((await dialog(page).getByRole('button', { name: 'Streifen' }).getAttribute('aria-pressed')) !== 'true') await dialog(page).getByRole('button', { name: 'Streifen' }).click()
  await page.waitForTimeout(400)
  await page.keyboard.press('End')
  await page.waitForTimeout(800)
  const strip = () => dialog(page).locator('div.overflow-auto').first()
  check('Streifen: am Ende steht man unten', (await strip().evaluate((node) => node.scrollTop)) > 200)
  await dialog(page).locator('[data-seam="below"]').waitFor({ timeout: 10_000 }).catch(() => undefined)
  check('Streifen: das nächste Kapitel hängt schon darunter', (await dialog(page).locator('[data-seam="below"]').count()) === 1 && (await dialog(page).getByRole('button', { name: /^Nächstes Kapitel:/ }).count()) === 0)
  const chapterShown = () => dialog(page).locator('select[aria-label="Zu Kapitel springen"]').evaluate((select) => select.value)
  for (let tries = 0; tries < 30 && (await chapterShown()) !== '1'; tries++) {
    await strip().hover()
    await page.mouse.wheel(0, 260)
    await page.waitForTimeout(150)
  }
  await page.waitForTimeout(500)
  const road = await strip().evaluate((node) => ({ top: node.scrollTop, above: node.querySelectorAll('[data-seam="here"]').length, pages: node.querySelectorAll('[data-page]').length }))
  check('Weitergescrollt: Kapitel 2 ist das gelesene, ohne Knopf und ohne Sprung nach oben', (await chapterShown()) === '1' && road.top > 200 && road.above === 1 && road.pages === 2 && (await dialog(page).getByText(/\d\/2/).count()) === 1, JSON.stringify(road))
  const soloStand = await places(page)
  const firstDone = Object.entries(soloStand).find(([key]) => key.startsWith('solo leveling|') && /1/.test(key) && !/2/.test(key))
  check('… und Kapitel 1 gilt als gelesen', Boolean(firstDone) && firstDone[1].page === firstDone[1].total - 1, JSON.stringify(soloStand))
  for (let tries = 0; tries < 20; tries++) {
    await page.mouse.wheel(0, 400)
    await page.waitForTimeout(100)
  }
  await page.waitForTimeout(400)
  check('Am Ende des letzten Kapitels sagt der Streifen es', (await dialog(page).getByText('Das war das letzte Kapitel.').count()) === 1)
  await page.keyboard.press('Escape')
  await context.close()
}

/** Pressing „Speichern“ in the header of „Lesen“ leaves its buttons where they were; the answer comes on a line below. */

// 1.3.3: „Lesen“ comes back where it was left — an open series, even the reader. Back to the library from there.
async function toLibrary(page, timeout = 15_000) {
  const all = page.getByRole('radio', { name: /^Alle\s*3/ })
  const back = page.locator('[role="tabpanel"]').getByRole('button', { name: 'Lesen', exact: true })
  const reader = page.locator('[data-reader]')
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await all.isVisible().catch(() => false)) return
    if ((await reader.count()) > 0) {
      await page.keyboard.press('Escape')
      await reader.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
      continue
    }
    if (await back.isVisible().catch(() => false)) await back.click({ timeout: 2_000 }).catch(() => undefined)
    await page.waitForTimeout(150)
  }
  await all.waitFor({ timeout: 1_000 })
}

async function saveKeepsHeader(page, label) {
  const main = page.locator('main')
  // On the page, not in the window: a click that has to try again scrolls the page by itself.
  const spots = async () => {
    const down = await page.evaluate(() => window.scrollY)
    return Promise.all(['Speichern', 'Mehr'].map(async (name) => {
      const box = await main.getByRole('button', { name, exact: true }).first().boundingBox()
      return box ? { ...box, y: box.y + down } : box
    }))
  }
  // A view that is still gliding in moves its buttons by itself: measure once whatever holds the button has arrived.
  await main.getByRole('button', { name: 'Speichern', exact: true }).first().evaluate(async (button) => {
    const arriving = () => document.getAnimations().filter((one) => one.effect?.target?.contains?.(button) && one.effect.getTiming().iterations !== Infinity && one.playState === 'running')
    for (let left = arriving(); left.length > 0; left = arriving()) await Promise.allSettled(left.map((one) => one.finished))
  })
  const before = await spots()
  await main.getByRole('button', { name: 'Speichern', exact: true }).first().click()
  await main.getByText(/Gespeichert um \d\d:\d\d/).first().waitFor({ timeout: 10_000 })
  const after = await spots()
  const still = before.every((box, at) => box && after[at] && Math.abs(box.x - after[at].x) < 2 && Math.abs(box.y - after[at].y) < 2)
  check(`${label}: „Speichern“ verschiebt die Knöpfe der Kopfzeile nicht`, still, JSON.stringify({ before, after }))
  const line = await main.getByText(/Gespeichert um/).first().boundingBox()
  if (line) line.y += await page.evaluate(() => window.scrollY)
  check(`${label}: „Gespeichert um …“ steht unter den Knöpfen`, line !== null && after[0] !== null && line.y >= after[0].y + after[0].height - 1, JSON.stringify({ line, button: after[0] }))
  check(`${label}: nach „Speichern“ läuft nichts über den Rand`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
}

/* -- The phone ---------------------------------------------------------------------------------------------------------------- */
{
  const { context, page } = await open({ width: 390, height: 844 })
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: 'Ordner wählen' }).click()
  await toLibrary(page, 15_000)
  check('Handy: nichts läuft über den Rand', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  const tiles = await page.locator('main div.group > button.rounded-card').evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().x)))
  check('Handy: zwei Kacheln nebeneinander', new Set(tiles).size === 2, JSON.stringify(tiles))
  await page.screenshot({ path: `${OUT}lesen-handy.png` })
  await page.getByRole('button', { name: 'Mehr', exact: true }).click()
  const menu = await page.locator('[data-more-menu]').first().boundingBox()
  check('Handy: das Menü „Mehr“ liegt ganz im Bild, auch wenn sein Knopf links sitzt', menu !== null && menu.x >= 0 && menu.x + menu.width <= 390, JSON.stringify(menu))
  await page.keyboard.press('Escape')
  await saveKeepsHeader(page, 'Handy')
  await page.screenshot({ path: `${OUT}lesen-handy-gespeichert.png` })
  await page.getByRole('button', { name: /Berserk/ }).first().click()
  await seriesStands(page)
  const poster = await page.locator('main span[style*="aspect-ratio"]').first().boundingBox()
  const name = await page.locator('main h2').first().boundingBox()
  check('Handy: auf der Serienseite steht das Titelbild neben dem Namen', poster !== null && name !== null && name.x >= poster.x + poster.width - 2 && name.y + name.height > poster.y, JSON.stringify({ poster, name }))
  // As wide as the plate it stands on: 390 less the page's margin, the head's and the plate's.
  check('Handy: „Lesen: Kapitel 1“ geht über die ganze Breite der Platte', ((await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).boundingBox())?.width ?? 0) > 290)
  await page.screenshot({ path: `${OUT}lesen-handy-serie.png` })
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  // As in Mihon: a bar at the top (back, name, chapter), one at the foot (chapters, page slider), the settings in a sheet.
  const back = await dialog(page).getByRole('button', { name: 'Schliessen' }).boundingBox()
  const slider = await dialog(page).getByRole('slider', { name: 'Seite wählen' }).boundingBox()
  check('Handy: oben „Zurück“ und Name, unten der Schieber für die Seite — gleich zu sehen', back !== null && back.y < 80 && slider !== null && slider.y > 844 - 160, JSON.stringify({ back, slider }))
  check('Handy: die Einstellungen stehen nicht offen in der Leiste', (await dialog(page).getByRole('button', { name: 'Streifen' }).count()) === 0)
  check('Handy: der Leser passt in den Bildschirm', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await page.waitForTimeout(500)
  // 1.3.5: the capsules are paper, not see-through — over a light page they read as milky blobs before.
  const capsuleLook = await dialog(page).getByRole('button', { name: 'Schliessen' }).evaluate((node) => {
    const capsule = node.parentElement
    let opacity = 1
    for (let at = capsule; at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity)
    return { bg: getComputedStyle(capsule).backgroundColor, opacity }
  })
  check('Handy: die Kapseln sind deckend (nach dem Ankommen)', !/rgba\(.*,\s*0?\.\d+\)/.test(capsuleLook.bg) && capsuleLook.opacity > 0.99, JSON.stringify(capsuleLook))
  await page.screenshot({ path: `${OUT}lesen-handy-leser.png` })
  await dialog(page).getByRole('button', { name: 'Leseeinstellungen' }).click()
  await dialog(page).getByRole('radio', { name: 'Streifen' }).waitFor()
  check('Handy: „Leseeinstellungen“ öffnet ein Blatt mit Ansicht (als Bilder) und Zoom', (await dialog(page).getByRole('radio', { name: 'Streifen' }).isVisible()) && (await dialog(page).getByRole('button', { name: 'Verkleinern' }).isVisible()) && (await dialog(page).locator('[data-reader-panel] [data-tile] svg').count()) >= 6)
  await page.waitForTimeout(500)
  check('Handy: das Blatt passt in den Bildschirm', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await page.screenshot({ path: `${OUT}lesen-handy-blatt.png` })
  await page.keyboard.press('Escape')
  await dialog(page).getByRole('radio', { name: 'Streifen' }).waitFor({ state: 'detached' })
  check('Handy: Escape schliesst das Blatt, der Leser bleibt offen', (await dialog(page).count()) === 1)
  // 1.2.22: the slider can stand at a side — on this device, for every series.
  await dialog(page).getByRole('button', { name: 'Leseeinstellungen' }).first().click()
  await dialog(page).getByRole('radio', { name: 'Rechts', exact: true }).click()
  await page.keyboard.press('Escape')
  const side = dialog(page).locator('[data-side-band]')
  await side.waitFor({ timeout: 5_000 })
  // Measured once it stands: it grows while it arrives, and a press three pixels inside the first frame's edge lands
  // above the slider a moment later.
  await side.evaluate((node) => Promise.all(node.parentElement.getAnimations().map((one) => one.finished)))
  const sideBox = await side.boundingBox()
  const standing = dialog(page).getByRole('slider', { name: 'Seite wählen' })
  check('Handy: „Rechts“ stellt die Seitenleiste an den rechten Rand, stehend', sideBox !== null && sideBox.x + sideBox.width > 390 - 40 && sideBox.height > 300 && (await standing.getAttribute('aria-orientation')) === 'vertical', JSON.stringify(sideBox))
  const standBox = await standing.boundingBox()
  await page.mouse.move(standBox.x + standBox.width / 2, standBox.y + 3)
  await page.mouse.down()
  await page.mouse.move(standBox.x + standBox.width / 2, standBox.y + standBox.height - 2, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(500)
  check('Handy: stehend gezogen geht es zur letzten Seite', (await standing.getAttribute('aria-valuenow')) === '3')
  await page.screenshot({ path: `${OUT}lesen-handy-seitlich.png` })
  // „Vollbild beim Öffnen“: closed and opened again, the reader asks for full screen by itself.
  await dialog(page).getByRole('button', { name: 'Leseeinstellungen' }).first().click()
  await dialog(page).getByRole('switch', { name: 'Vollbild beim Öffnen' }).click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached', timeout: 5_000 })
  await page.getByRole('button', { name: /^(Lesen|Weiterlesen): Kapitel/ }).first().click()
  await dialog(page).waitFor()
  await page.waitForFunction(() => Boolean(document.fullscreenElement), null, { timeout: 5_000 }).catch(() => undefined)
  check('Handy: „Vollbild beim Öffnen“ öffnet das Kapitel im Vollbild', await page.evaluate(() => document.fullscreenElement?.getAttribute('role') === 'dialog'))
  check('Handy: und die Seitenleiste steht wieder rechts (gemerkt auf dem Gerät)', (await dialog(page).locator('[data-side-band]').count()) === 1)
  await context.close()
}

/* -- From Google Drive, read only ----------------------------------------------------------------------------------------------- */
{
  // Drive, as far as the reader asks: folders listed by parent, files with Range, every request with a token.
  const folderPaths = new Set([''])
  for (const path of Object.keys(files)) {
    const parts = path.split('/')
    for (let i = 1; i < parts.length; i += 1) folderPaths.add(parts.slice(0, i).join('/'))
  }
  const drive = { requests: [], ranged: [], whole: [] }
  const serve = async (context) => {
    await context.route('https://www.googleapis.com/drive/v3/**', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      const headers = request.headers()
      drive.requests.push({ method: request.method(), auth: headers.authorization ?? '' })
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' }
      const json = (body) => route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) })
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
      const media = /\/files\/([^/?]+)$/.exec(url.pathname)
      if (media) {
        const path = decodeURIComponent(media[1]).replace(/^f:/, '')
        const data = files[path]
        if (!data) return route.fulfill({ status: 404, headers: cors, body: '{}' })
        const range = /^bytes=(\d+)-(\d+)$/.exec(headers.range ?? '')
        if (range) {
          drive.ranged.push(path)
          return route.fulfill({ status: 206, headers: cors, body: data.subarray(Number(range[1]), Number(range[2]) + 1) })
        }
        drive.whole.push(path)
        return route.fulfill({ status: 200, headers: cors, body: data })
      }
      const q = url.searchParams.get('q') ?? ''
      const parent = /^'([^']+)' in parents/.exec(q)?.[1]
      if (parent === 'root') return json({ files: [{ id: 'F:', name: 'Mihon', mimeType: 'application/vnd.google-apps.folder' }] })
      if (parent?.startsWith('F:')) {
        const base = parent.slice(2)
        const prefix = base ? `${base}/` : ''
        const names = new Set()
        const out = []
        for (const path of [...folderPaths, ...Object.keys(files)]) {
          if (!path.startsWith(prefix) || path === base) continue
          const rest = path.slice(prefix.length)
          if (rest.includes('/') || names.has(rest)) continue
          names.add(rest)
          out.push(folderPaths.has(path) ? { id: `F:${path}`, name: rest, mimeType: 'application/vnd.google-apps.folder' } : { id: `f:${path}`, name: rest, mimeType: 'application/octet-stream', size: String(files[path].length) })
        }
        return json({ files: out })
      }
      if (/sharedWithMe/.test(q)) return json({ files: [] })
      if (/name contains/.test(q)) return json({ files: [{ id: 'F:', name: 'Mihon' }] })
      return json({ files: [] })
    })
  }

  // Not set up: the block says what it needs and the guide is open.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, serviceWorkers: 'block' })
    const page = await context.newPage()
    page.on('pageerror', (e) => {
      if (!harmless(e)) errors.push(String(e))
    })
    await page.goto(`${BASE}#lesen`)
    // Not set up: the reading sign-in (a client ID of one's own) is offered nowhere — it only asked for an ID (5.12.2026).
    await page.locator('[role="tabpanel"]').getByRole('heading', { name: 'Lesen' }).waitFor({ timeout: 15_000 })
    check('Drive ohne Einrichtung: kein Knopf für den Lesezugang auf der leeren Seite', (await page.getByRole('button', { name: /Ordner in Google Drive/ }).count()) === 0)
    await page.locator('[role="tabpanel"]').getByRole('button', { name: 'Mehr' }).first().click()
    await page.getByRole('button', { name: 'Comick …' }).waitFor({ timeout: 5_000 })
    check('Drive ohne Einrichtung: auch „Mehr“ bietet nichts an, das nach einer Client-ID fragt', (await page.getByRole('button', { name: /Ordner in Google Drive/ }).count()) === 0)
    check('Drive: ohne Lesezugang ändert sich am Ordner-Weg nichts', (await page.getByRole('button', { name: 'Ordner wählen' }).count()) === 1)
    await page.screenshot({ path: `${OUT}lesen-drive-einrichten.png`, fullPage: true })
    await context.close()
  }

  // Set up (as in the app): connect, find the folder, read it, read a chapter with Range.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, serviceWorkers: 'block' })
    await context.addInitScript(() => {
      window.sondraApp = {
        updateState: async () => ({ status: 'off', version: '0' }),
        checkForUpdates: async () => ({ status: 'off', version: '0' }),
        installUpdate: async () => false,
        onUpdate: () => () => {},
        driveRead: async (action) => {
          const connected = localStorage.getItem('fake-lesen-verbunden') === '1'
          if (action === 'status') return { ok: true, configured: true, connected, lasting: true, waiting: false }
          if (action === 'connect') return (localStorage.setItem('fake-lesen-verbunden', '1'), { ok: true, lasting: true })
          if (action === 'token') return connected ? { ok: true, token: 'tok-lesen', expiresAt: Date.now() + 3_600_000 } : { ok: false, error: 'unauthorized' }
          if (action === 'disconnect') return (localStorage.removeItem('fake-lesen-verbunden'), { ok: true })
          return { ok: true }
        },
      }
    })
    await serve(context)
    const page = await context.newPage()
    page.on('pageerror', (e) => {
      if (!harmless(e)) errors.push(String(e))
    })
    await page.goto(`${BASE}#lesen`)
    await page.getByRole('button', { name: 'Anderer Ordner in Google Drive …' }).click()
    const block = page.getByRole('region', { name: 'Aus Google Drive lesen' })
    await block.getByRole('button', { name: 'Mit Drive verbinden' }).click()
    await block.getByText('Mit Drive verbunden (nur lesen)').waitFor({ timeout: 15_000 })
    await block.getByRole('button', { name: 'Mihon', exact: true }).click()
    await block.getByText(/sieht nach einem Mihon-Ordner aus/).waitFor({ timeout: 15_000 })
    check('Drive: Mihons Ordner stehen zur Wahl', (await block.getByRole('button', { name: /downloads/ }).count()) === 1)
    await page.screenshot({ path: `${OUT}lesen-drive-ordner.png`, fullPage: true })
    await block.getByRole('button', { name: /„Mihon“ lesen/ }).click()
    await toLibrary(page, 20_000)
    check('Drive: die Bibliothek aus den Namen, wie vom Gerät', (await page.getByRole('button', { name: /Berserk/ }).count()) >= 1 && (await page.getByRole('button', { name: /Solo Leveling/ }).count()) >= 1)
    check('Drive: die Kopfzeile nennt die Quelle', /„Mihon“ in Google Drive/.test((await page.locator('main header').first().innerText()) ?? ''))
    await page.getByRole('button', { name: /Solo Leveling/ }).first().click()
    await seriesStands(page)
    await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
    await dialog(page).waitFor()
    await loaded(page).first().waitFor({ timeout: 20_000 })
    // How many ranges is no measure: since 1.3.9 a file this small arrives in one block (verify:drive-fast counts the big ones).
    check('Drive: ein CBZ wird mit Bereichsanfragen gelesen, nicht ganz geladen', drive.ranged.some((path) => /Solo Leveling.*\.cbz$/.test(path)) && !drive.whole.some((path) => /\.cbz$/.test(path)), JSON.stringify({ ranged: drive.ranged, whole: drive.whole }))
    check('Drive: nur GET, jede Anfrage mit Token', drive.requests.filter((r) => r.method !== 'OPTIONS').every((r) => r.method === 'GET' && r.auth === 'Bearer tok-lesen'), JSON.stringify(drive.requests.slice(0, 3)))
    await page.screenshot({ path: `${OUT}lesen-drive-leser.png` })
    await page.keyboard.press('Escape')
    await dialog(page).waitFor({ state: 'detached' })

    // After a reload the library opens by itself: connected, the folder remembered.
    await page.goto(`${BASE}#lesen`)
    await page.reload()
    // The place is kept: the series that was open comes back open, its way back leads to the library.
    await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).waitFor({ timeout: 20_000 })
    check('Drive: nach dem Neuladen steht die zuletzt offene Serie wieder da', (await page.getByRole('heading', { name: /Solo Leveling/ }).count()) >= 1)
    await page.locator('[role="tabpanel"]').getByRole('button', { name: 'Lesen', exact: true }).click()
    await page.getByRole('button', { name: /Berserk/ }).first().waitFor({ timeout: 10_000 })
    check('Drive: nach dem Neuladen öffnet sich der Ordner von selbst', (await page.getByRole('button', { name: /Berserk/ }).count()) >= 1 && (await page.getByText(/„Mihon“ in Google Drive/).count()) >= 1)
    await page.getByRole('button', { name: 'Anderer Ordner', exact: true }).click()
    await page.getByRole('button', { name: 'Anderer Ordner in Google Drive …' }).click()
    const again = page.getByRole('region', { name: 'Aus Google Drive lesen' })
    await again.getByRole('button', { name: '„Mihon“ aus Drive öffnen' }).waitFor({ timeout: 15_000 })
    await again.getByRole('button', { name: 'Trennen' }).click()
    await again.getByRole('button', { name: 'Mit Drive verbinden' }).waitFor()
    check('Drive: Trennen vergisst den Ordner', (await page.evaluate(() => localStorage.getItem('sondra:lesen:drive:ordner'))) === null)
    await context.close()
  }
}

/* -- Comick: connect through the popup, link a series, a finished chapter is reported ---------------------------------------------- */
{
  const { context, page } = await open()
  const comick = { puts: [], patches: [], tokenForm: null, entry: null }
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  // What is not answered below never leaves for the real one.
  await context.route(/^https:\/\/([a-z]+\.)?comick\.dev\//, (route) => route.abort())
  await context.route('https://comick.dev/api/auth/oauth2/authorize*', (route) => {
    const url = new URL(route.request().url())
    comick.authorize = url
    return route.fulfill({ status: 302, headers: { location: `${BASE}comick.html?state=${encodeURIComponent(url.searchParams.get('state') ?? '')}&code=code-1` } })
  })
  await context.route('https://comick.dev/api/auth/oauth2/token', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    comick.tokenForm = Object.fromEntries(new URLSearchParams(route.request().postData() ?? ''))
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ access_token: 'acc-e2e', refresh_token: 'ref-e2e', expires_at: Math.floor(Date.now() / 1000) + 3600, scope: 'library:read library:write offline_access' }) })
  })
  await context.route('https://api.comick.dev/integrations/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const headers = { ...cors, 'content-type': 'application/json' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (url.pathname.endsWith('/me')) return route.fulfill({ status: 200, headers, body: JSON.stringify({ data: { id: 'u', username: 'leserin' } }) })
    if (url.pathname.endsWith('/titles')) return route.fulfill({ status: 200, headers, body: JSON.stringify({ data: [{ hid: 'Hid12345', title: 'Solo Leveling', year: 2018, country: 'kr' }] }) })
    if (request.method() === 'PUT') comick.puts.push(request.postDataJSON())
    if (request.method() === 'PATCH') comick.patches.push(request.postDataJSON())
    if (request.method() === 'GET' && comick.entry) return route.fulfill({ status: 200, headers, body: JSON.stringify(comick.entry) })
    if (request.method() === 'GET') return route.fulfill({ status: 404, headers, body: '{}' })
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ data: { hid: 'Hid12345' } }) })
  })
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: 'Ordner wählen' }).first().click()
  await toLibrary(page, 15_000)

  await page.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Comick …' }).click()
  const account = page.getByRole('dialog')
  check('Comick: sagt, dass das Gemeldete das Gerät verlässt (Titel und Nummer, nie eine Seite)', /verlässt dieses Gerät/.test((await account.textContent()) ?? '') && /nie eine Seite/.test((await account.textContent()) ?? ''))
  check('Comick: ohne eingebaute App steht das Feld für die Client-ID da (Sondra liefert hier keine mit)', (await account.getByLabel('Client-ID der Comick-App').count()) === 1)
  check('Comick: ohne Client-ID kein Knopf zum Verbinden', await account.getByRole('button', { name: 'Mit Comick anmelden' }).isDisabled())
  check('Comick: keine Einrichtungs-Anleitung im Dialog', !/comick\.dev\/developers|Mihon|Weiterleitung/.test((await account.textContent()) ?? ''))
  await account.getByLabel('Client-ID der Comick-App').fill('e2e-client')
  await account.getByRole('button', { name: 'Mit Comick anmelden' }).click()
  await account.getByRole('button', { name: 'Von Comick trennen' }).waitFor({ timeout: 15_000 })
  check('Comick: PKCE-Anfrage mit S256, Client-ID und den drei Bereichen', comick.authorize?.searchParams.get('code_challenge_method') === 'S256' && comick.authorize.searchParams.get('client_id') === 'e2e-client' && /library:write/.test(comick.authorize.searchParams.get('scope') ?? ''))
  check('Comick: der Code wird ohne Secret mit dem Verifier getauscht', comick.tokenForm?.grant_type === 'authorization_code' && Boolean(comick.tokenForm.code_verifier) && !('client_secret' in comick.tokenForm))
  await page.screenshot({ path: `${OUT}lesen-comick-konto.png` })
  await page.keyboard.press('Escape')
  await dialogsClosed(page)

  // Signed in: the library is matched and entered by itself — Solo Leveling has a title of exactly that name, the others do not.
  for (let waited = 0; waited < 30_000 && comick.puts.length === 0; waited += 500) await page.waitForTimeout(500)
  check('Comick: nach der Anmeldung wird Solo Leveling von selbst zugeordnet und eingetragen („Plan to read“, noch nichts gelesen)', JSON.stringify(comick.puts) === JSON.stringify([{ status: 5, progress: null }]), JSON.stringify(comick.puts))
  await page.locator('main').getByText(/Comick gleicht ab/).waitFor({ state: 'detached', timeout: 30_000 })
  comick.puts.length = 0
  comick.patches.length = 0

  await page.getByRole('button', { name: /Solo Leveling/ }).first().click()
  await seriesStands(page)
  check('Tracking: die Serienseite nennt den verknüpften Comick-Titel', /Comick: Solo Leveling/.test((await page.locator('main').textContent()) ?? ''))
  await page.locator('main').getByRole('button', { name: 'Tracking', exact: true }).click()
  await page.getByText(/Verknüpft mit/).waitFor()
  check('Tracking: die Serie steht schon als verknüpft da, ohne dass man etwas gesucht hat', (await page.getByRole('list', { name: 'Treffer bei Comick' }).count()) === 0)
  await page.getByRole('button', { name: 'Anderen Titel wählen' }).click()
  const treffer = page.getByRole('list', { name: 'Treffer bei Comick' })
  await treffer.waitFor()
  check('Tracking: die Suche beginnt mit dem Namen der Serie und zeigt Art und Jahr', /Manhwa · 2018/.test((await treffer.textContent()) ?? '') && (await page.getByLabel('Titel bei Comick suchen').inputValue()) === 'Solo Leveling')
  comick.puts.length = 0
  await treffer.getByRole('button', { name: /Solo Leveling/ }).click()
  await page.getByText(/steht in Ihrer Comick-Bibliothek/).waitFor({ timeout: 15_000 })
  check('Tracking: der gewählte Titel wird gleich in die Comick-Bibliothek eingetragen', JSON.stringify(comick.puts) === JSON.stringify([{ status: 5, progress: null }]), JSON.stringify(comick.puts))
  await page.getByRole('button', { name: 'Lösen' }).click()
  await page.getByRole('list', { name: 'Treffer bei Comick' }).waitFor()
  check('Tracking: nach „Lösen“ wird gleich wieder zur Auswahl gesucht', true)
  await page.getByRole('list', { name: 'Treffer bei Comick' }).getByRole('button', { name: /Solo Leveling/ }).click()
  await page.getByText(/steht in Ihrer Comick-Bibliothek/).waitFor({ timeout: 15_000 })
  comick.puts.length = 0
  comick.patches.length = 0
  await page.screenshot({ path: `${OUT}lesen-comick-serie.png` })
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  check('Comick: ein Kapitel, das nur begonnen ist, wird nicht gemeldet', comick.puts.length === 0)
  await page.keyboard.press('End')
  await page.waitForTimeout(2800)
  check('Comick: das fertig gelesene Kapitel 1 wird gemeldet (neuer Eintrag: Lese ich, Kapitel 1)', JSON.stringify(comick.puts) === JSON.stringify([{ status: 1, progress: { number: '1' } }]), JSON.stringify(comick.puts))
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })

  // Stand and stars go along for a linked series, once they are changed.
  comick.patches.length = 0
  comick.puts.length = 0
  await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  const edit = page.getByRole('dialog')
  await edit.getByRole('radiogroup', { name: 'Bewertung' }).getByRole('radio', { name: '4 von 5' }).click()
  await edit.getByRole('group', { name: 'Stand' }).getByRole('button', { name: 'Pausiert', exact: true }).click()
  await page.waitForTimeout(6500) // 1,5 s Ruhe, dann drei Anfragen im Abstand von 1,2 s
  check('Comick: Stand „Pausiert“ und vier Sterne gehen mit (On hold, Wertung 8), in einer Runde', comick.puts.some((body) => body.status === 3) && comick.patches.some((body) => body.rating === 8), JSON.stringify({ puts: comick.puts, patches: comick.patches }))
  await page.keyboard.press('Escape')
  await dialogsClosed(page)

  // In the Windows app (or the phone's): signed in at another browser, the code carried over by hand — and what Comick holds taken over.
  await page.locator('[role="tabpanel"]').getByRole('button', { name: 'Lesen', exact: true }).click()
  await page.evaluate(() => {
    window.__door = []
    window.__sondraComickTest = async (action, options) => {
      window.__door.push([action, options])
      if (action === 'fetch') {
        const response = await fetch(options.url, { method: options.method, headers: options.headers, body: options.body })
        return { status: response.status, text: await response.text() }
      }
      return { ok: true }
    }
  })
  await page.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Comick …' }).click()
  const appAccount = page.getByRole('dialog')
  await appAccount.getByRole('button', { name: 'Von Comick trennen' }).click()
  check('Comick in der App: neben „Mit Comick anmelden“ steht „Im Browser anmelden“', (await appAccount.getByRole('button', { name: 'Im Browser anmelden' }).count()) === 1 && (await appAccount.getByRole('button', { name: 'Mit Comick anmelden' }).count()) === 1)
  await appAccount.getByRole('button', { name: 'Im Browser anmelden' }).click()
  await appAccount.getByLabel('Code von Comick').waitFor()
  const opened = await page.evaluate(() => window.__door.find(([action]) => action === 'browser')?.[1]?.url ?? '')
  const askedState = new URL(opened || 'about:blank').searchParams.get('state') ?? ''
  check('Comick im Browser: die App öffnet Comick mit PKCE und einem state, der „copy“ sagt', /\/oauth2\/authorize/.test(opened) && askedState.startsWith('comick.copy.') && new URL(opened).searchParams.get('code_challenge_method') === 'S256', opened)
  const second = await context.newPage()
  await second.goto(`${BASE}comick.html?state=${encodeURIComponent(askedState)}&code=code-1`)
  await second.getByLabel('Code für Sondra').waitFor()
  check('Die Seite nach der Anmeldung zeigt den Code zum Kopieren', (await second.getByLabel('Code für Sondra').inputValue()) === 'code-1' && (await second.getByRole('button', { name: 'Kopieren' }).count()) === 1)
  await second.screenshot({ path: `${OUT}lesen-comick-code.png` })
  await second.close()
  await appAccount.getByLabel('Code von Comick').fill('hallo welt')
  await appAccount.getByRole('button', { name: 'Verbinden' }).click()
  await appAccount.getByText(/nicht nach dem Code/).waitFor()
  check('Etwas, das kein Code ist, wird gesagt, und das Feld bleibt', (await appAccount.getByLabel('Code von Comick').count()) === 1)
  await appAccount.getByLabel('Code von Comick').fill('e2e-code-123456')
  comick.tokenForm = null
  await appAccount.getByRole('button', { name: 'Verbinden' }).click()
  await appAccount.getByRole('button', { name: 'Von Comick trennen' }).waitFor({ timeout: 15_000 })
  check('Comick im Browser: der Code wird über die App getauscht, mit der Weiterleitung der Website', comick.tokenForm?.code === 'e2e-code-123456' && comick.tokenForm?.redirect_uri === 'https://sondra.lizge.ch/comick.html' && Boolean(comick.tokenForm?.code_verifier) && !('client_secret' in comick.tokenForm), JSON.stringify(comick.tokenForm))
  check('… die Anfragen gingen durch die Tür der App', (await page.evaluate(() => window.__door.filter(([action]) => action === 'fetch').length)) >= 2)
  check('Comick: „Gelesenes von Comick übernehmen“ steht als Schalter da, an', await appAccount.getByRole('switch', { name: /Gelesenes von Comick übernehmen/ }).isChecked().catch(async () => (await appAccount.getByLabel(/Gelesenes von Comick übernehmen/).isChecked())))
  await page.keyboard.press('Escape')
  await dialogsClosed(page)

  comick.entry = { data: { hid: 'Hid12345', status: 1, progress: { number: '2' }, rating: 8 } }
  await page.getByRole('button', { name: /Solo Leveling/ }).first().click()
  await seriesStands(page)
  await page.locator('main').getByRole('button', { name: 'Tracking', exact: true }).click()
  await page.getByRole('button', { name: 'Von Comick holen' }).click()
  await page.getByText(/Comick steht auf Kapitel 2/).waitFor({ timeout: 15_000 })
  check('Von Comick geholt: Kapitel 2 ist hier als gelesen markiert', /Ein Kapitel ist jetzt als gelesen markiert/.test((await page.getByRole('dialog').textContent()) ?? ''))
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  check('… und die Serienseite zeigt es', (await page.getByRole('button', { name: 'Kapitel 2 als ungelesen markieren' }).count()) === 1)
  comick.entry = null
  await context.close()
}

/* -- Mihon's backup: what was read there is „gelesen“ here ---------------------------------------------------------------------- */
{
  const { context, page } = await open()
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: 'Ordner wählen' }).first().click()
  await toLibrary(page, 15_000)
  await page.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Aus Mihon übernehmen …' }).click()
  const block = page.getByRole('dialog')
  check('Mihon: die Sicherung im Ordner wird gefunden und angeboten', (await block.getByRole('button', { name: 'mihon_2026-11-29.tachibk' }).count()) === 1)
  check('Mihon: sagt, dass das Format noch an keiner echten Sicherung geprüft ist', /noch an keiner echten Sicherung geprüft/.test((await block.textContent()) ?? ''))
  await block.getByRole('button', { name: 'mihon_2026-11-29.tachibk' }).click()
  await block.getByText(/2 Kapitel als gelesen markiert, in 1 von 2 Serien/).waitFor({ timeout: 10_000 })
  await page.screenshot({ path: `${OUT}lesen-mihon.png`, fullPage: true })
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  check('Mihon: Berserk steht jetzt unter „Am Lesen“, bei Kapitel 10', (await page.locator('main section[aria-label="Am Lesen"]').getByRole('button', { name: /^Berserk: Kapitel 10/ }).count()) === 1)
  await page.locator('main div.group', { hasText: 'Berserk' }).locator('button.rounded-card').first().click()
  await seriesStands(page)
  await page.locator('ol li').first().waitFor()
  const gelesen = await page.locator('ol li').evaluateAll((rows) => rows.map((row) => /gelesen/.test(row.textContent ?? '')))
  check('Mihon: Kapitel 1 und 2 stehen als „gelesen“, 10 nicht', JSON.stringify(gelesen) === JSON.stringify([true, true, false]), JSON.stringify(gelesen))
  check('Mihon: „Weiterlesen“ geht auf das erste, das noch fehlt', (await page.getByRole('button', { name: /Lesen: Kapitel 10/ }).count()) === 1)
  await context.close()
}

/* -- The reader in the dark theme, and zoom ---------------------------------------------------------------------------------------- */
{
  const { context, page } = await open({ width: 1280, height: 900 }, { colorScheme: 'dark' })
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: 'Ordner wählen' }).first().click()
  await toLibrary(page, 15_000)
  await page.locator('main div.group', { hasText: 'Berserk' }).locator('button.rounded-card').first().click()
  await seriesStands(page)
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })

  // Every control of the bar must be readable on the dark stage: light ink on dark, in both themes.
  const unreadable = await dialog(page).evaluate((root) => {
    // Any computed colour (rgb, color(srgb …), oklab …) as 0–255 channels plus alpha, through a canvas.
    const pixel = document.createElement('canvas')
    pixel.width = pixel.height = 1
    const paint = pixel.getContext('2d', { willReadFrequently: true })
    const rgba = (css) => {
      paint.clearRect(0, 0, 1, 1)
      paint.fillStyle = '#000'
      paint.fillStyle = css
      paint.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data
      return [r, g, b, a / 255]
    }
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }
    const backdrop = (node) => {
      for (let n = node; n; n = n.parentElement) {
        const [r, g, b, a] = rgba(getComputedStyle(n).backgroundColor)
        if (a > 0.5) return [r, g, b]
      }
      return [13, 16, 17]
    }
    const bad = []
    for (const node of root.querySelectorAll('button, select, span')) {
      if (!node.textContent?.trim() || node.closest('[data-page]')) continue
      if (node.getBoundingClientRect().top > 120) continue
      const [br, bg, bb, ba] = rgba(getComputedStyle(node).backgroundColor)
      const base = backdrop(node.parentElement ?? node)
      // Over a translucent chip the stage shows through; text with its own alpha blends the same way.
      const surface = base.map((c, i) => Math.round(c * (1 - ba) + [br, bg, bb][i] * ba))
      const [fr, fg, fb, fa] = rgba(getComputedStyle(node).color)
      const ink = surface.map((c, i) => Math.round(c * (1 - fa) + [fr, fg, fb][i] * fa))
      const [l1, l2] = [lum(ink), lum(surface)].sort((x, y) => y - x)
      const ratio = (l1 + 0.05) / (l2 + 0.05)
      if (ratio < 3.2) bad.push(`${node.textContent.trim().slice(0, 16)} ${ratio.toFixed(1)}`)
    }
    return bad
  })
  check('Dunkles Thema: jede Beschriftung der Leiste ist lesbar (Kontrast ≥ 3,2)', unreadable.length === 0, unreadable.join(' | '))
  await page.screenshot({ path: `${OUT}lesen-leser-dunkel.png` })
  // The rail holds only this series' quick choices; the whole panel — this series and this device — opens beside it (15.12.2026).
  check('Schreibtisch: die Schiene trägt keine Geräte-Einstellungen', (await dialog(page).getByRole('switch', { name: 'Vollbild beim Öffnen' }).count()) === 0)
  await dialog(page).getByRole('button', { name: 'Leseeinstellungen' }).click()
  await dialog(page).locator('[data-reader-panel]').waitFor({ timeout: 3000 })
  const panel = dialog(page).locator('[data-reader-panel]')
  check(
    '„Mehr“ öffnet daneben das Feld: diese Serie und dieses Gerät, als Bilder',
    (await panel.getByRole('radio', { name: 'Rechts', exact: true }).count()) === 1 && (await panel.getByRole('switch', { name: 'Vollbild beim Öffnen' }).count()) === 1 && (await panel.getByRole('radio', { name: 'Doppelseite' }).count()) === 1 && (await panel.locator('[data-tile] svg').count()) >= 6,
  )
  const panelBox = await panel.boundingBox()
  check('… und es passt in das Fenster', panelBox !== null && panelBox.y >= 0 && panelBox.y + panelBox.height <= 900 && panelBox.x >= 0, JSON.stringify(panelBox))
  await page.waitForTimeout(400)
  const dimInPanel = await panel.evaluate((root) => {
    const rgba = (text) => (text.match(/[\d.]+/g) ?? []).map(Number).concat([1]).slice(0, 4)
    const lum = ([r, g, b]) => [r, g, b].map((c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
    const ground = (node) => {
      for (let at = node; at; at = at.parentElement) {
        const [r, g, b, a] = rgba(getComputedStyle(at).backgroundColor)
        if (a > 0.5) return [r, g, b]
      }
      return [0, 0, 0]
    }
    const bad = []
    for (const node of root.querySelectorAll('p, button, span')) {
      if (!node.textContent?.trim() || node.children.length > 2) continue
      const [l1, l2] = [lum(rgba(getComputedStyle(node).color)), lum(ground(node))].sort((x, y) => y - x)
      const ratio = (l1 + 0.05) / (l2 + 0.05)
      if (ratio < 3.2) bad.push(`${node.textContent.trim().slice(0, 20)} ${ratio.toFixed(1)}`)
    }
    return bad
  })
  check('Dunkles Thema: im Feld ist jede Beschriftung lesbar (Kontrast ≥ 3,2)', dimInPanel.length === 0, dimInPanel.join(' | '))
  await page.screenshot({ path: `${OUT}lesen-leser-geraet.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  check('Escape schliesst nur das Feld, nicht den Leser', (await dialog(page).locator('[data-reader-panel]').count()) === 0 && (await dialog(page).count()) === 1)

  // 1.3.5 („der Reader braucht mehr Funktionen“): the screen stays on, darker and warmer pages, a gap in the strip, and
  // scrolling by itself — all of this device, in the same panel.
  await page.evaluate(() => {
    window.__wake = { asked: 0, freed: 0 }
    const fake = { request: async () => (window.__wake.asked++, { release: async () => void window.__wake.freed++, addEventListener() {} }) }
    Object.defineProperty(Navigator.prototype, 'wakeLock', { get: () => fake, configurable: true })
  })
  await dialog(page).getByRole('button', { name: 'Leseeinstellungen' }).click()
  const comfort = dialog(page).locator('[data-reader-panel] [data-reader-comfort]')
  await comfort.waitFor({ timeout: 3000 })
  check('Im Feld: „Bildschirm bleibt an“, von Anfang an an', (await comfort.getByRole('switch', { name: /Bildschirm bleibt an/ }).getAttribute('aria-checked')) === 'true')
  await comfort.getByRole('switch', { name: /Bildschirm bleibt an/ }).click()
  await comfort.getByRole('switch', { name: /Bildschirm bleibt an/ }).click()
  await page.waitForTimeout(200)
  check('… und der Leser bittet den Browser, den Bildschirm anzulassen', await page.evaluate(() => window.__wake.asked >= 1), JSON.stringify(await page.evaluate(() => window.__wake)))
  await comfort.locator('[data-reader-dim]').fill('40')
  await comfort.getByRole('switch', { name: /Warmes Licht/ }).click()
  const shade = await dialog(page).locator('[data-reader-shade]').evaluate((node) => [...node.children].map((child) => getComputedStyle(child).opacity + ' ' + getComputedStyle(child).mixBlendMode))
  check('Abdunkeln 40 % und warmes Licht liegen als Schicht über den Seiten', shade.some((entry) => entry.startsWith('0.4 ')) && shade.some((entry) => entry.endsWith('multiply')), JSON.stringify(shade))
  check('… und nehmen keinen Tipp', (await dialog(page).locator('[data-reader-shade]').evaluate((node) => getComputedStyle(node).pointerEvents)) === 'none')
  await comfort.getByRole('switch', { name: /Abstand zwischen den Seiten/ }).click()
  const gapNow = await dialog(page).locator('[data-page]').first().evaluate((node) => getComputedStyle(node.parentElement).rowGap)
  check('„Abstand zwischen den Seiten“ setzt eine Fuge in den Streifen', gapNow === '14px', gapNow)
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:leser:geraet') ?? '{}'))
  check('… gemerkt auf diesem Gerät, nicht bei der Serie', kept.dim === 0.4 && kept.warm === true && kept.gap === true, JSON.stringify(kept))
  // Back as it was, for what follows.
  await comfort.locator('[data-reader-dim]').fill('0')
  await comfort.getByRole('switch', { name: /Warmes Licht/ }).click()
  await comfort.getByRole('switch', { name: /Abstand zwischen den Seiten/ }).click()
  check('Abdunkeln aus: keine Schicht mehr', (await dialog(page).locator('[data-reader-shade]').count()) === 0)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  const stripBox = dialog(page).locator('div.overflow-auto').first()
  await stripBox.evaluate((node) => (node.scrollTop = 0))
  await dialog(page).locator('[data-reader-auto]').click()
  await page.waitForTimeout(1500)
  const rolled = await stripBox.evaluate((node) => node.scrollTop)
  check('„Automatisch“ scrollt den Streifen von selbst', rolled > 30 && (await dialog(page).locator('[data-reader-auto]').getAttribute('aria-pressed')) === 'true', String(rolled))
  await page.keyboard.press('a')
  await page.waitForTimeout(100)
  const stoppedAt = await stripBox.evaluate((node) => node.scrollTop)
  await page.waitForTimeout(600)
  check('Taste A hält es an', Math.abs((await stripBox.evaluate((node) => node.scrollTop)) - stoppedAt) < 2 && (await dialog(page).locator('[data-reader-auto]').getAttribute('aria-pressed')) === 'false')
  await stripBox.evaluate((node) => (node.scrollTop = 0))

  // Zoom, in the strip: the wheel scrolls, Ctrl + wheel zooms, the buttons and keys zoom.
  const zoomText = async () => ((await dialog(page).getByRole('button', { name: /^Zoom \d+ Prozent/ }).textContent()) ?? '').trim()
  check('Zoom: beginnt bei 100 %', (await zoomText()) === '100 %')
  // „Schmal“, „Mittel“, „Breit“: three different columns.
  const columnWidth = async () => Math.round(await dialog(page).locator('[data-page]').first().evaluate((node) => node.getBoundingClientRect().width))
  const widths = []
  for (const label of ['Schmal', 'Mittel', 'Breit']) {
    await dialog(page).getByRole('button', { name: label, exact: true }).click()
    await page.waitForTimeout(250)
    widths.push(await columnWidth())
  }
  check('Schmal, Mittel, Breit: drei verschiedene, wachsende Spaltenbreiten (≈ 55 %, 75 %, 100 % des Fensters)', widths[0] < widths[1] - 100 && widths[1] < widths[2] - 100 && Math.abs(widths[0] - 704) < 40 && Math.abs(widths[1] - 960) < 40, JSON.stringify(widths))
  check('Breit füllt die Breite', widths[2] > 1200, JSON.stringify(widths))
  await page.mouse.move(640, 450)
  const before = await dialog(page).locator('div.overflow-auto').evaluate((node) => node.scrollTop)
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(200)
  check('Streifen: das Mausrad scrollt, es zoomt nicht', (await zoomText()) === '100 %' && (await dialog(page).locator('div.overflow-auto').evaluate((node) => node.scrollTop)) > before)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -300)
  await page.keyboard.up('Control')
  await page.waitForTimeout(200)
  check('Streifen: Strg + Mausrad zoomt', parseInt(await zoomText(), 10) > 100, await zoomText())
  await dialog(page).getByRole('button', { name: 'Zoom zurücksetzen' }).or(dialog(page).getByRole('button', { name: /Prozent, zurücksetzen/ })).first().click()
  // It glides there; on a busy machine that takes longer than the glide itself.
  for (let i = 0; i < 20 && (await zoomText()) !== '100 %'; i += 1) await page.waitForTimeout(150)
  await page.waitForTimeout(250)
  check('Zoom zurücksetzen: 100 %', (await zoomText()) === '100 %', await zoomText())
  await dialog(page).getByRole('button', { name: 'Verkleinern' }).click()
  await page.waitForTimeout(400)
  check('Streifen: „−“ verkleinert unter 100 % (80 %)', (await zoomText()) === '80 %', await zoomText())
  await page.mouse.move(640, 450)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, 2000)
  await page.keyboard.up('Control')
  await page.waitForTimeout(200)
  check('Streifen: Strg + Mausrad nach unten verkleinert bis 25 %', (await zoomText()) === '25 %', await zoomText())
  check('Streifen: bei 25 % ist die Spalte schmal', (await columnWidth()) < 400, String(await columnWidth()))
  await page.keyboard.press('0')
  await page.waitForTimeout(400)
  check('Taste „0“ setzt zurück', (await zoomText()) === '100 %')
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await page.waitForTimeout(400)
  check('Taste „+“ vergrössert (100 → 156 %)', (await zoomText()) === '156 %', await zoomText())
  // 1.3.5: the zoom is kept for the series, on this device („pro Gerät merken … auch der Zoom“).
  const keptZooms = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}')).map((series) => series?.reader?.zoom).filter(Boolean))
  await page.waitForTimeout(900)
  check('Zoom: gemerkt für die Serie, am Computer', (await keptZooms()).some((zoom) => Math.abs(zoom - 1.5625) < 0.01), JSON.stringify(await keptZooms()))
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  await page.getByRole('button', { name: /^(Lesen: Kapitel|Weiterlesen)/ }).first().click()
  await dialog(page).waitFor()
  await page.waitForTimeout(300)
  check('Zoom: wieder geöffnet, liest die Serie bei 156 % weiter', (await zoomText()) === '156 %', await zoomText())
  await page.keyboard.press('0')
  await page.waitForTimeout(900)
  check('Taste „0“ setzt zurück — und gemerkt ist dann nichts mehr', (await zoomText()) === '100 %' && (await keptZooms()).length === 0, JSON.stringify(await keptZooms()))

  // Zoom, on a page: the plain wheel zooms around the pointer, a drag moves the picture, a double click toggles.
  await page.keyboard.press('Home')
  await page.waitForTimeout(600)
  await dialog(page).getByRole('button', { name: 'Seite', exact: true }).click()
  await page.waitForTimeout(400)
  const viewport = dialog(page).locator('div.touch-none, div[style*="touch-action: none"]').first()
  const scale = () => viewport.locator('> div').first().evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).a)
  check('Seite: unvergrössert', Math.abs((await scale()) - 1) < 0.01)
  await page.mouse.move(640, 450)
  await page.mouse.wheel(0, -400)
  await page.waitForTimeout(200)
  const zoomed = await scale()
  check('Seite: das Mausrad vergrössert', zoomed > 1.2, String(zoomed))
  const panBefore = await viewport.locator('> div').first().evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).e)
  await page.mouse.down()
  await page.mouse.move(540, 450, { steps: 6 })
  await page.mouse.up()
  const panAfter = await viewport.locator('> div').first().evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).e)
  check('Seite: ziehen verschiebt das vergrösserte Bild', Math.abs(panAfter - panBefore) > 20, `${panBefore} → ${panAfter}`)
  check('Seite: ein Zug blättert nicht um (noch Seite 1)', /1\/3/.test((await dialog(page).textContent()) ?? ''), ((await dialog(page).textContent()) ?? '').slice(0, 120))
  await page.mouse.wheel(0, -4000)
  await page.waitForTimeout(250)
  check('Seite: höchstens vierfach', Math.abs((await scale()) - 4) < 0.01, String(await scale()))
  await page.mouse.wheel(0, 400)
  await page.waitForTimeout(250)
  check('Seite: das Mausrad in die andere Richtung verkleinert wieder', (await scale()) < 3.9 && (await scale()) > 1, String(await scale()))
  await page.mouse.wheel(0, 8000)
  await page.waitForTimeout(250)
  check('Seite: verkleinern geht unter 100 % (bis 25 %)', Math.abs((await scale()) - 0.25) < 0.01, String(await scale()))
  check('Seite: verkleinert steht das ganze Bild im Fenster (kein Verschieben nötig)', (await viewport.locator('> div').first().evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).e)) === 0)
  await dialog(page).getByRole('button', { name: /Prozent, zurücksetzen/ }).click()
  await page.waitForTimeout(400)
  check('Seite: zurücksetzen bringt 100 % zurück', Math.abs((await scale()) - 1) < 0.01, String(await scale()))
  await page.mouse.dblclick(640, 450)
  await page.waitForTimeout(300)
  check('Seite: Doppelklick vergrössert', (await scale()) > 2, String(await scale()))
  await page.mouse.dblclick(640, 450)
  await page.waitForTimeout(300)
  check('Seite: noch ein Doppelklick geht auf 100 % zurück', Math.abs((await scale()) - 1) < 0.01, String(await scale()))
  await page.keyboard.press('Escape')
  await context.close()
}

/* -- The folder opens by itself; a series can be set up and its chapters marked -------------------------------------------------- */
{
  const { context, page } = await open({ width: 1280, height: 900 }, { remembered: true })
  await page.goto(`${BASE}#lesen`)
  await toLibrary(page, 15_000)
  check('Der gemerkte Ordner öffnet sich beim Öffnen des Reiters von selbst', (await page.getByRole('button', { name: 'Ordner wählen' }).count()) === 0 && (await page.getByRole('button', { name: /Berserk/ }).count()) >= 1)

  const tile = (name) => page.locator('main div.group:has(> button.rounded-card)', { hasText: name }).first()
  await tile('Berserk').locator('button.rounded-card').click()
  await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  const editor = page.getByRole('dialog')
  await editor.getByRole('group', { name: 'Name der Serie' }).getByRole('textbox').fill('Berserk (meins)')
  await editor.getByRole('button', { name: 'Manhwa', exact: true }).click()
  await editor.getByRole('radiogroup', { name: 'Bewertung' }).getByRole('radio', { name: '4 von 5' }).click()
  await editor.getByRole('group', { name: 'Stand' }).getByRole('button', { name: 'Pausiert', exact: true }).click()
  await editor.getByRole('group', { name: 'Notiz' }).getByRole('textbox').fill('Ab Band 3 weiter')
  await editor.getByRole('group', { name: /^Schlagwörter/ }).getByRole('textbox').fill('Dunkel, Seinen')
  check('Der Dialog hat auch „Stand“, „Bewertung“, „Notiz“, „Schlagwörter“ und „Gelesen bis“', (await editor.getByRole('group', { name: 'Gelesen bis' }).count()) === 1)
  check('Der Dialog hat die Form der Merkliste: „Cover & Format“ links, „Name der Serie“ rechts, „Fertig“', (await editor.getByText('Cover & Format').count()) === 1 && (await editor.getByRole('button', { name: 'Fertig', exact: true }).count()) >= 1)

  // The cover: a picture from a file, and a frame.
  await page.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png(300, 420, [220, 120, 40]) })
  await page.waitForTimeout(500)
  const zoom = page.getByRole('slider')
  await zoom.fill('2')
  await page.waitForTimeout(600)
  const kept = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}'))[0])
  check('Cover von der Platte: klein gespeichert, mit Ausschnitt', /^data:image\/(webp|jpeg)/.test(kept?.cover ?? '') && kept?.coverFrame?.zoom === 2, JSON.stringify({ cover: (kept?.cover ?? '').slice(0, 22), frame: kept?.coverFrame }))
  check('Name, Art, Bewertung, Stand, Notiz und Schlagwörter sind gemerkt', kept?.name === 'Berserk (meins)' && kept?.kind === 'manhwa' && kept?.rating === 4 && kept?.status === 'paused' && kept?.notes === 'Ab Band 3 weiter' && JSON.stringify(kept?.tags) === JSON.stringify(['Dunkel', 'Seinen']), JSON.stringify({ ...kept, cover: '…' }))
  await page.screenshot({ path: `${OUT}lesen-anpassen.png` })
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  await page.getByRole('heading', { name: /Berserk \(meins\)/ }).waitFor()

  // The kind sets how it is read; a change in the reader is for this series.
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  check('Manhwa: der Leser beginnt als Streifen', (await dialog(page).getByRole('button', { name: 'Streifen' }).getAttribute('aria-pressed')) === 'true')
  check('Im Leser stehen Name und „Kapitel 1“, nicht der Ordnername', /Berserk \(meins\) · Kapitel 1/.test((await dialog(page).textContent()) ?? ''))
  await dialog(page).getByLabel('Zu Kapitel springen').selectOption({ label: 'Kapitel 2' })
  await page.waitForTimeout(400)
  check('Im Leser lässt sich zu einem Kapitel springen', /Berserk \(meins\) · Kapitel 2/.test((await dialog(page).textContent()) ?? ''))
  await dialog(page).getByRole('button', { name: 'Seite', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Von rechts' }).click()
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  const reader = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}'))[0]?.reader)
  check('Was im Leser geändert wird, gilt für diese Serie', reader?.mode === 'single' && reader?.rtl === true, JSON.stringify(reader))
  // … and only for it (6.12.2026: „jedes Manhwa, Manga … soll seine eigenen Einstellungen haben“): another series reads as before.
  const withReader = await page.evaluate(() => Object.entries(JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}')).filter(([, prefs]) => prefs.reader).map(([key]) => key))
  check('Nur diese eine Serie trägt Leser-Einstellungen', JSON.stringify(withReader) === JSON.stringify(['berserk']), JSON.stringify(withReader))
  check('Die allgemeine Einstellung bleibt unberührt', (await page.evaluate(() => localStorage.getItem('sondra:lesen:einstellungen'))) === null)
  await page.getByRole('button', { name: /^(Lesen: Kapitel|Weiterlesen)/ }).first().click()
  await dialog(page).waitFor()
  check('Im Leser steht, dass es nur für diese Serie gilt', /Gilt nur für „Berserk \(meins\)“/.test((await dialog(page).textContent()) ?? ''))
  check('Wieder geöffnet: Seite und von rechts', (await dialog(page).getByRole('button', { name: 'Seite', exact: true }).getAttribute('aria-pressed')) === 'true' && (await dialog(page).getByRole('button', { name: 'Von rechts' }).getAttribute('aria-pressed')) === 'true')
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  await page.getByRole('button', { name: 'Auf die Art zurücksetzen' }).click()
  check('„Auf die Art zurücksetzen“ nimmt es zurück', (await page.getByRole('button', { name: 'Auf die Art zurücksetzen' }).count()) === 0)
  await page.keyboard.press('Escape')
  await dialogsClosed(page)

  // Marking by hand.
  const rowsRead = async () => page.locator('ol li').evaluateAll((rows) => rows.map((row) => /gelesen/.test(row.querySelector('button')?.textContent ?? '')))
  await page.getByRole('button', { name: 'Kapitel 1 als gelesen markieren', exact: true }).click()
  check('Ein Kapitel als gelesen markieren', JSON.stringify(await rowsRead()) === JSON.stringify([true, false, false]))
  await page.getByRole('button', { name: 'Kapitel 1 als ungelesen markieren', exact: true }).click()
  check('… und wieder zurück', JSON.stringify(await rowsRead()) === JSON.stringify([false, false, false]))
  await page.getByRole('button', { name: 'Alles bis Kapitel 2 als gelesen markieren' }).click()
  check('„bis hier“: alles bis zu diesem Kapitel', JSON.stringify(await rowsRead()) === JSON.stringify([true, true, false]))
  check('Wie weit es ist, steht oben („2 von 3 gelesen“)', /2 von 3 gelesen/.test((await page.locator('[data-series-next]').textContent()) ?? ''))
  const fromMore = async (name) => {
    await page.locator('main').getByRole('button', { name: 'Mehr', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  // „Mehr“ on a series page lies above everything: each item is what a click there hits (4.12.2026: it was cut off).
  await page.locator('main').getByRole('button', { name: 'Mehr', exact: true }).click()
  const covered = await page.locator('[data-more-menu]').evaluate((menu) =>
    [...menu.querySelectorAll('button')].filter((item) => {
      const rect = item.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return !(hit && item.contains(hit))
    }).map((item) => item.textContent),
  )
  check('„Mehr“ auf der Serienseite wird von nichts verdeckt', covered.length === 0, covered.join('|'))
  await page.keyboard.press('Escape')
  await fromMore('Alle als ungelesen markieren')
  check('Alle als ungelesen', JSON.stringify(await rowsRead()) === JSON.stringify([false, false, false]))
  await fromMore('Alle als gelesen markieren')
  check('Alle als gelesen', JSON.stringify(await rowsRead()) === JSON.stringify([true, true, true]))

  // Back in the library: the name, the star, the filter.
  await page.locator('[role="tabpanel"]').getByRole('button', { name: /^Lesen$/ }).click()
  await page.locator('[data-cover-box="head"]').waitFor({ state: 'detached' })
  check('Die Kachel zeigt den eigenen Namen und die Bewertung', (await tile('Berserk (meins)').count()) === 1 && /★\s*4/.test((await tile('Berserk (meins)').textContent()) ?? ''))
  await page.waitForTimeout(700)
  const drawn = await tile('Berserk (meins)').locator('[data-cover="there"]').evaluate(middleOf)
  check('Das eigene Cover ist in der Kachel gezeichnet (Orange aus der Datei)', drawn[3] === 255 && drawn[0] > 180 && drawn[2] < 100, JSON.stringify(drawn))
  check('Die Kachel nennt „Alles gelesen“', /Alles gelesen/.test((await tile('Berserk (meins)').textContent()) ?? ''))
  // The person decides where a series stands: all read, yet „Pausiert“ — until they let Sondra guess again.
  check('Der gesetzte Stand gilt, auch gegen das Gelesene: „Pausiert“, nicht „Fertig“', (await page.locator('main section[aria-label="Pausiert"] div.group').count()) === 1 && (await page.locator('main section[aria-label="Fertig"]').count()) === 0)
  await page.locator('main div.group', { hasText: 'Berserk (meins)' }).locator('button.rounded-card').click()
  await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  await page.getByRole('button', { name: 'Sondra raten lassen' }).click()
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  await page.locator('[role="tabpanel"]').getByRole('button', { name: /^Lesen$/ }).click()
  await page.locator('[data-cover-box="head"]').waitFor({ state: 'detached' })
  check('Nach „Sondra raten lassen“ steht sie unter „Fertig“', (await page.locator('main section[aria-label="Fertig"] div.group').count()) === 1)
  await page.getByRole('radio', { name: /^Fertig/ }).click()
  check('Filter „Fertig“ zeigt nur diese Serie', (await page.locator('main div.group > button.rounded-card').count()) === 1)
  await page.getByRole('radio', { name: /^Später/ }).click()
  check('Filter „Später“ zeigt die anderen beiden', (await page.locator('main div.group > button.rounded-card').count()) === 2 && (await tile('Berserk (meins)').count()) === 0)
  await page.getByRole('radio', { name: /^Alle/ }).click()
  // The filters are a menu of the bar (1.3.12); what is on stands under it as a pill that takes itself away.
  const filter = async (name) => {
    await page.locator('main').getByRole('button', { name: 'Filter', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
    await page.keyboard.press('Escape')
  }
  await filter('#Dunkel')
  check('Filter nach Schlagwort', (await page.locator('main div.group > button.rounded-card').count()) === 1)
  await page.getByRole('button', { name: 'Filter „#Dunkel“ entfernen' }).click()
  await filter('Nur Ungelesenes')
  check('„Nur Ungelesenes“ lässt die gelesene Serie weg', (await page.locator('main div.group > button.rounded-card').count()) === 2)
  await page.getByRole('button', { name: 'Filter „Nur Ungelesenes“ entfernen' }).click()

  // Many at once (4.12.2026): Ctrl and Shift take series, the dock changes them together.
  const shelf = page.locator('main [data-pick]')
  await shelf.nth(0).locator('button.rounded-card').click({ modifiers: ['Control'] })
  await shelf.nth(2).locator('button.rounded-card').click({ modifiers: ['Shift'] })
  const dock = page.locator('[data-bulk-dock]')
  await dock.getByText('3 ausgewählt').waitFor({ timeout: 5000 }).catch(() => undefined)
  check('Mehrfach: Strg + Klick, dann Umschalt + Klick nimmt alle drei', (await dock.getByText('3 ausgewählt').count()) === 1 && (await page.locator('main [data-chosen]').count()) === 3)
  await dock.locator('[data-bulk="state"]').click()
  await dock.locator('[data-bulk-choice="paused"]').click()
  check('Mehrfach: alle drei stehen unter „Pausiert“', (await page.locator('main section[aria-label="Pausiert"] [data-pick]').count()) === 3)
  await dock.locator('[data-bulk="tag"]').click()
  await dock.getByLabel('Schlagwort zu den ausgewählten hinzufügen').fill('Stapel')
  await dock.getByLabel('Schlagwort zu den ausgewählten hinzufügen').press('Enter')
  check('Mehrfach: das Schlagwort steht an allen drei', Object.values(await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}'))).filter((prefs) => (prefs.tags ?? []).includes('Stapel')).length === 3)
  await dock.locator('[data-bulk="tag"]').click()
  await dock.getByRole('button', { name: '#Stapel von den ausgewählten entfernen' }).click()
  await dock.locator('[data-bulk="state"]').click()
  await dock.locator('[data-bulk-choice="-"]').click()
  check('Mehrfach: „Sondra raten lassen“ gibt jeder Serie ihren eigenen Stand zurück', (await page.locator('main section[aria-label="Fertig"] [data-pick]').count()) === 1 && (await page.locator('main section[aria-label="Pausiert"]').count()) === 0)
  await page.keyboard.press('Escape')
  await dock.getByText('ausgewählt').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
  check('Mehrfach: Escape beendet das Auswählen', (await dock.locator('[data-bulk]').count()) === 0 && (await page.locator('main [data-chosen]').count()) === 0)

  // The views stand in the bar over the library (1.3.12; behind „Mehr“ before).
  const fromMenu = async (name) => {
    await page.locator('main').getByRole('button', { name: 'Mehr', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  await page.getByRole('radio', { name: 'Als Liste' }).click()
  check('Ansicht „Als Liste“: eine Zeile je Serie, kein Poster-Raster', (await page.locator('main ul li').count()) === 3 && (await page.locator('main div.group > button.rounded-card').count()) === 0)
  await page.screenshot({ path: `${OUT}lesen-liste.png` })
  // 1.3.5: Kacheln.
  await page.getByRole('radio', { name: 'Als Kacheln' }).click()
  await page.locator('main [data-lesen-tiles]').waitFor({ timeout: 5000 }).catch(() => undefined)
  check('Ansicht „Als Kacheln“: alle drei Serien als Kachel', (await page.locator('main [data-lesen-tiles] [data-kachel]').count()) === 3)
  await page.screenshot({ path: `${OUT}lesen-kacheln.png` })
  // 1.3.4: Kompakt and Tabelle.
  await page.getByRole('radio', { name: 'Kompakt' }).click()
  check('Ansicht „Kompakt“: alle drei Serien, je eine Zeile', (await page.locator('main [data-lesen-compact] .group').count()) === 3)
  await page.getByRole('radio', { name: 'Als Tabelle' }).click()
  const ltable = page.locator('main [data-lesen-table]')
  await ltable.waitFor({ timeout: 5000 })
  check('Ansicht „Als Tabelle“: eine Zeile je Serie mit Spalten', (await ltable.locator('tbody tr').count()) === 3 && (await ltable.locator('thead th').count()) === 7)
  await ltable.getByRole('button', { name: /^Titel/ }).click()
  const lnames = await ltable.locator('tbody tr').evaluateAll((rows) => rows.map((row) => row.querySelector('td button')?.textContent?.trim()))
  check('Tabelle: „Titel“ ordnet nach Namen', JSON.stringify(lnames) === JSON.stringify([...lnames].sort((a, b) => a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' }))), lnames.join(', '))
  await page.screenshot({ path: `${OUT}lesen-tabelle.png` })
  await page.getByRole('radio', { name: 'Als Poster' }).click()

  // „+1“ on a tile reads the next chapter, as in the Merkliste.
  await tile('Solo Leveling').getByRole('button', { name: 'Kapitel 1 als gelesen markieren' }).click()
  check('„+1“ auf der Kachel markiert das nächste Kapitel', (await page.locator('main section[aria-label="Am Lesen"] div.group').count()) === 1)

  // The log, the numbers, the dice, the backup.
  await page.locator('main div.group', { hasText: 'Berserk (meins)' }).locator('button.rounded-card').click()
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).or(page.getByRole('button', { name: /^Weiterlesen: Kapitel/ })).first().click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  await page.keyboard.press('End')
  await page.waitForTimeout(900)
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  await page.locator('[role="tabpanel"]').getByRole('button', { name: /^Lesen$/ }).click()
  await page.locator('[data-cover-box="head"]').waitFor({ state: 'detached' })
  await fromMenu('Verlauf')
  check('Verlauf: das eben gelesene Kapitel steht da, mit „heute“', /Berserk \(meins\)\s*·\s*Kapitel/.test((await page.locator('dialog[open]').textContent()) ?? '') && /heute/.test((await page.locator('dialog[open]').textContent()) ?? ''))
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  await fromMenu('Statistiken')
  const numbers = ((await page.locator('dialog[open]').textContent()) ?? '').replace(/\s+/g, ' ')
  check('Statistiken: Serien, Kapitel, In diesem Jahr', /Serien\s*3/.test(numbers) && /In diesem Jahr\s*1/.test(numbers), numbers.slice(0, 200))
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  await fromMenu('Zufällige Serie würfeln')
  check('Würfeln: eine Serie mit ungelesenen Kapiteln wird vorgeschlagen', (await page.locator('dialog[open]').getByRole('button', { name: /^Lesen: Kapitel/ }).count()) === 1)
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  await fromMenu('Sicherung …')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Sicherung speichern' }).click()])
  const backup = fs.readFileSync(await download.path())
  const backupText = backup.toString('latin1')
  check(
    'Sicherung: eine SQLite-Datenbank (wie die der Merkliste) mit den Tabellen von „Lesen“ und der Merkliste',
    /^Sondra-\d{4}-\d{2}-\d{2}\.sqlite$/.test(download.suggestedFilename()) && backup.subarray(0, 16).toString('latin1') === 'SQLite format 3\0' && /CREATE TABLE lesen_serien/.test(backupText) && /CREATE TABLE lesen_staende/.test(backupText) && /CREATE TABLE merkliste_items/.test(backupText),
    download.suggestedFilename(),
  )
  check('Sicherung: Stand und Serie stehen darin', /berserk\|chapter 1/.test(backupText) && /berserk/.test(backupText))
  await page.locator('input[type=file][accept*="sqlite"]').setInputFiles({ name: 'sicherung.sqlite', mimeType: 'application/vnd.sqlite3', buffer: backup })
  await page.getByText('Alles aus dieser Sicherung ist schon da.').waitFor({ timeout: 5000 })
  // A backup of the earlier kind (JSON) still goes in.
  await page.locator('input[type=file][accept*="sqlite"]').setInputFiles({ name: 'alt.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ kind: 'sondra-lesen', version: 1, savedAt: 1, stands: { 'alt|kapitel 1': { page: 0, total: 1, at: 5 } }, series: {} })) })
  await page.getByText(/1 gelesene Stände und 0 Serieneinstellungen kamen dazu/).waitFor({ timeout: 5000 })
  check('Sicherung: eingelesen wird zusammengeführt, der Stand aus der alten Datei ist da', await page.evaluate(() => Boolean(JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}')['alt|kapitel 1'])))
  await page.getByRole('button', { name: 'Rückgängig' }).click()
  await page.getByText('Zurückgenommen — alles wie vor dem Einlesen.').waitFor({ timeout: 5000 })
  check('Sicherung: „Rückgängig“ nimmt das Einlesen zurück, wie in der Merkliste', await page.evaluate(() => !JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}')['alt|kapitel 1'] && Boolean(JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}')['berserk|chapter 1'])))
  await page.locator('input[type=file][accept*="sqlite"]').setInputFiles({ name: 'falsch.json', mimeType: 'application/json', buffer: Buffer.from('{"kind":"anderes"}') })
  await page.getByText('Das ist keine Sicherung von „Lesen“.').waitFor({ timeout: 5000 })
  check('Sicherung: was keine ist, wird abgelehnt, was schon da ist, nicht doppelt eingelesen', true)
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  await page.screenshot({ path: `${OUT}lesen-bibliothek2.png` })
  // Last in this block: reading another series leaves a stand, which the counts above would see.
  // Berserk went back to its kind above („Auf die Art zurücksetzen“); set its own way again, then look at another series.
  await tile('Berserk (meins)').locator('button.rounded-card').click()
  await page.getByRole('button', { name: /^(Lesen: Kapitel|Weiterlesen)/ }).first().click()
  await dialog(page).waitFor()
  await dialog(page).getByRole('button', { name: 'Seite', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Von rechts' }).click()
  check('Eine eigene Einstellung zeigt den Weg zurück zur Art', (await dialog(page).getByRole('button', { name: /Manhwa — auf die Vorgabe zurücksetzen/ }).count()) === 1)
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  await page.locator('main').getByRole('button', { name: 'Lesen', exact: true }).click()
  await tile('Solo Leveling').locator('button.rounded-card').click()
  await page.getByRole('button', { name: /^(Lesen: Kapitel|Weiterlesen)/ }).first().click()
  await dialog(page).waitFor()
  check('Eine andere Serie liest weiter als Streifen', (await dialog(page).getByRole('button', { name: 'Streifen' }).getAttribute('aria-pressed')) === 'true')
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  await page.reload()
  // 1.3.3: the place is kept — Solo Leveling, last open, comes back open; its way back leads to the library.
  await page.getByRole('heading', { name: /Solo Leveling/ }).first().waitFor({ timeout: 15_000 })
  check('Nach dem Neuladen steht die zuletzt offene Serie wieder da', true)
  await page.locator('main').getByRole('button', { name: 'Lesen', exact: true }).click()
  await toLibrary(page, 15_000)
  await tile('Berserk (meins)').locator('button.rounded-card').click()
  await page.getByRole('button', { name: /^(Lesen: Kapitel|Weiterlesen)/ }).first().click()
  await dialog(page).waitFor()
  check('Nach dem Neuladen liest Berserk weiter als Seite von rechts', (await dialog(page).getByRole('button', { name: 'Seite', exact: true }).getAttribute('aria-pressed')) === 'true' && (await dialog(page).getByRole('button', { name: 'Von rechts' }).getAttribute('aria-pressed')) === 'true')
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  await context.close()
}

/* -- .cbr (RAR), a .cbr that is a ZIP, and PDF ------------------------------------------------------------------------------------ */
{
  const { context, page } = await open({ width: 1280, height: 900 }, { tree: encodedFormats })
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: 'Ordner wählen' }).click()
  await page.getByRole('radio', { name: /^Alle\s*1/ }).waitFor({ timeout: 15_000 })
  check('Formate: das Fremde (CB7) wird gezählt, .cbr und .pdf nicht', (await page.getByText('1 Datei (CB7, 7z) liest Sondra noch nicht.').count()) === 1)
  await page.getByRole('button', { name: /Rarbuch/ }).first().click()
  await seriesStands(page)
  const rows = await page.locator('ol li > button:first-child').allTextContents()
  check('Formate: .cbr, .cbr (ein ZIP) und .pdf sind drei Kapitel', rows.length === 3, rows.join('|'))
  for (const [index, label] of [[0, '.cbr (RAR)'], [1, '.cbr, das ein ZIP ist'], [2, '.pdf']]) {
    await page.locator('ol li > button:first-child').nth(index).click()
    await dialog(page).waitFor()
    await loaded(page).first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(500)
    check(`Formate: ${label} wird gelesen, zwei Seiten`, (await dialog(page).getByText('1/2').count()) === 1 && (await loaded(page).count()) >= 1, String(await loaded(page).count()))
    if (index === 0 || index === 2) await page.screenshot({ path: `${OUT}lesen-format-${index === 0 ? 'rar' : 'pdf'}.png` })
    await page.keyboard.press('Escape')
    await dialog(page).waitFor({ state: 'detached' })
  }
  await context.close()
}

/* -- A chapter that does not open: what works on pages is greyed out, and works again with the next one that does ---------------- */
{
  const tree = { 'downloads/Test/Halb/Chapter 1.cbz': Buffer.from('kein ZIP').toString('base64'), 'downloads/Test/Halb/Chapter 2.cbz': zip(pages(2)).toString('base64') }
  const { context, page } = await open({ width: 1280, height: 900 }, { tree })
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: 'Ordner wählen' }).click()
  await page.getByRole('button', { name: /Halb/ }).first().click()
  await seriesStands(page)
  await page.locator('ol li > button:first-child').first().click()
  await dialog(page).getByText('Das ist keine ZIP- oder CBZ-Datei.').waitFor({ timeout: 15_000 }).catch(() => undefined)
  const needPages = ['Vergrössern', 'Verkleinern', 'Bild', 'Seite merken']
  const off = async () => (await Promise.all(needPages.map((name) => dialog(page).getByRole('button', { name, exact: true }).first().isDisabled()))).filter(Boolean).length
  check('Ein Kapitel, das sich nicht öffnen lässt, sagt warum; Zoom, Bild und Merken sind ausgegraut', (await off()) === needPages.length, String(await off()))
  await dialog(page).getByRole('button', { name: 'Nächstes Kapitel' }).first().click()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  const wide = () => loaded(page).first().evaluate((node) => Math.round(node.getBoundingClientRect().width))
  const before = await wide()
  await dialog(page).getByRole('button', { name: 'Verkleinern', exact: true }).first().click()
  await page.waitForTimeout(600)
  check('Im nächsten, lesbaren Kapitel gehen sie wieder: „Verkleinern“ macht die Seite kleiner', (await off()) === 0 && (await wide()) < before * 0.85, `${before} → ${await wide()}`)
  await context.close()
}

/* -- What was done is kept at once, and also where the browser's small storage is full ----------------------------------------- */
{
  const { context, page } = await open({ width: 1280, height: 900 }, { remembered: true })
  // localStorage refuses everything of „Lesen“, as it does when the Merkliste's covers have filled it.
  await context.addInitScript(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (String(key).startsWith('sondra:lesen:')) throw new DOMException('full', 'QuotaExceededError')
      return set.call(this, key, value)
    }
  })
  await page.goto(`${BASE}#lesen`)
  await toLibrary(page, 15_000)
  await page.getByRole('button', { name: /Berserk/ }).first().click()
  await seriesStands(page)
  await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  await page.getByRole('dialog').getByRole('radiogroup', { name: 'Bewertung' }).getByRole('radio', { name: '4 von 5' }).click()
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  await page.keyboard.press('End')
  // The page is reached; the reader is closed straight away. A place saved after a timer (it was 400 ms) would be lost.
  await page.waitForTimeout(150)
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  await page.waitForTimeout(400)
  check('Voller Speicher: der Browser nimmt nichts von „Lesen“ (so ist der Test gemeint)', await page.evaluate(() => { try { localStorage.setItem('sondra:lesen:probe', '1'); return false } catch { return true } }))
  await page.reload()
  // 1.3.3: Berserk, last open, comes back open by itself (the place is not under „sondra:lesen:“).
  await page.getByRole('heading', { name: /Berserk/ }).first().waitFor({ timeout: 15_000 })
  await page.getByRole('button', { name: /^Lesen: Kapitel/ }).first().waitFor({ timeout: 10_000 })
  check('Voller Speicher: der Stand nach dem Neuladen — Kapitel 1 ist gelesen, das nächste kommt', (await page.getByRole('button', { name: 'Lesen: Kapitel 2' }).count()) === 1)
  await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  check('Voller Speicher: die vier Sterne sind nach dem Neuladen noch da', (await page.getByRole('dialog').getByRole('radiogroup', { name: 'Bewertung' }).getByRole('radio', { name: '4 von 5' }).getAttribute('aria-checked')) === 'true')
  await context.close()
}

/* -- Pictures from the pages, and the gallery ------------------------------------------------------------------------------ */
{
  const { context, page } = await open({ width: 1280, height: 900 }, { remembered: true })
  await page.goto(`${BASE}#lesen`)
  await toLibrary(page, 15_000)
  // The gallery is a tab of its own, there before anything was captured: Screenshots is its first folder, empty, and says how to fill it.
  const navTab = (name) => page.locator('[data-tabrow]').getByRole('button', { name, exact: true })
  check('Galerie: ein eigener Reiter in der Leiste, gleich nach „Lesen“', (await navTab('Galerie').count()) === 1 && (await page.locator('[data-family-switch]').count()) === 0)
  await navTab('Galerie').click()
  const tabs = page.getByRole('tablist', { name: 'Ordner der Galerie' })
  await tabs.getByRole('tab', { name: 'Screenshots' }).waitFor()
  await page.getByText('Noch nichts aufgenommen').waitFor()
  check('Galerie: „Screenshots“ ist von Anfang an da, als erster und gewählter Reiter', (await tabs.getByRole('tab').count()) === 1 && (await tabs.getByRole('tab', { name: 'Screenshots' }).getAttribute('aria-selected')) === 'true')
  check('Galerie: leer, mit einem Satz, wie sie sich füllt — die Adresse ist #galerie', /Noch nichts aufgenommen/.test((await page.locator('main').textContent()) ?? '') && page.url().endsWith('#galerie'))
  // Back to Lesen: the library read a moment ago is there at once, not read again (3.12.2026).
  await page.evaluate(() => {
    window.__lesenScans = 0
    const remembered = window.__sondraLesenRemembered
    const values = remembered.values.bind(remembered)
    remembered.values = (...args) => {
      window.__lesenScans += 1
      return values(...args)
    }
  })
  await navTab('Lesen').click()
  await page.getByRole('radio', { name: /^Alle\s*3/ }).waitFor({ timeout: 2_000 })
  await page.waitForTimeout(600)
  check('Lesen bleibt geladen: zurück aus der Galerie steht die Bibliothek sofort da, ohne den Ordner neu zu lesen', (await page.evaluate(() => window.__lesenScans)) === 0 && (await page.getByText('Liest den Ordner').count()) === 0)

  // Opened again later (a reload): the names of last time stand at once, the covers come small from the device,
  // and the folder is read again behind them (4.12.2026: „braucht immer seine Zeit“). The folder answers slowly here.
  const keptCovers = await page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.open('sondra-lesen-cache')
    request.onsuccess = () => {
      const count = request.result.transaction('covers').objectStore('covers').count()
      count.onsuccess = () => resolve(count.result)
      count.onerror = () => resolve(-1)
    }
    request.onerror = () => resolve(-1)
  }))
  check('Lesen: die Titelbilder liegen klein auf dem Gerät', keptCovers === 3, String(keptCovers))
  await context.addInitScript(() => {
    const remembered = window.__sondraLesenRemembered
    if (!remembered) return
    const values = remembered.values.bind(remembered)
    remembered.values = async function* slow() {
      await new Promise((resolve) => setTimeout(resolve, 4000))
      yield* values()
    }
  })
  const reloadedAt = Date.now()
  await page.reload()
  await page.getByRole('radio', { name: /^Alle\s*3/ }).waitFor({ timeout: 3_000 }).catch(() => undefined)
  const shownAfter = Date.now() - reloadedAt
  check('Lesen: nach dem Neuladen steht die Bibliothek sofort, bevor der Ordner fertig gelesen ist', shownAfter < 3000 && (await page.getByText('Sucht nach neuen Kapiteln').count()) === 1, `${shownAfter} ms`)
  await page.waitForFunction(() => document.querySelectorAll('main button [data-cover="there"]').length === 3, null, { timeout: 3000 }).catch(() => undefined)
  check('Lesen: die Titelbilder sind gleich da, ohne die Kapitel zu öffnen', (await page.locator('main button [data-cover="there"]').count()) === 3)
  await page.getByText('Sucht nach neuen Kapiteln').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => undefined)
  check('Lesen: danach ist der Ordner neu gelesen, die Bibliothek unverändert', (await page.getByText('Sucht nach neuen Kapiteln').count()) === 0 && (await page.getByRole('radio', { name: /^Alle\s*3/ }).count()) === 1)

  await page.getByRole('button', { name: /Berserk/ }).first().click()
  await seriesStands(page)
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(500)
  check('Aufnehmen: im Streifen gibt es „Bild“, aber kein „Ganze Seite“ (dort nur ein Ausschnitt)', (await dialog(page).getByRole('button', { name: 'Bild', exact: true }).count()) === 1 && (await dialog(page).getByRole('button', { name: 'Ganze Seite' }).count()) === 0)

  // Region: drag over a part of the first page.
  await dialog(page).getByRole('button', { name: 'Bild', exact: true }).click()
  check('Aufnehmen: „Bild“ sagt, was zu tun ist', (await dialog(page).getByText('Ziehen Sie den Ausschnitt').count()) === 1)
  const first = await loaded(page).first().boundingBox()
  await page.mouse.move(first.x + 40, first.y + 60)
  await page.mouse.down()
  await page.mouse.move(first.x + 160, first.y + 200, { steps: 6 })
  await page.mouse.up()
  await dialog(page).getByText('In der Galerie gespeichert').waitFor({ timeout: 10_000 })
  check('Aufnehmen: nach dem Ziehen ist der Ausschnitt gespeichert, die Aufnahme ist aus', (await dialog(page).getByText('In der Galerie gespeichert').count()) === 1 && (await dialog(page).getByRole('button', { name: 'Bild', exact: true }).getAttribute('aria-pressed')) === 'false')
  // The part cut out can be read as text: a window over the reader, and Escape closes only that.
  await dialog(page).getByRole('button', { name: 'Text lesen' }).click()
  const words = page.getByRole('dialog', { name: 'Text aus dem Bild' })
  await words.waitFor()
  check('Aufnehmen: „Text lesen“ zeigt den Ausschnitt mit den Sprachen', (await words.getByRole('img').count()) === 1 && (await words.getByRole('button', { name: 'Deutsch' }).count()) === 1)
  await page.keyboard.press('Escape')
  await words.waitFor({ state: 'hidden' })
  check('Aufnehmen: Escape schliesst nur dieses Fenster, der Leser bleibt offen', (await dialog(page).getByRole('button', { name: 'Bild', exact: true }).count()) === 1)
  // A tiny drag is not a capture.
  await dialog(page).getByRole('button', { name: 'Bild', exact: true }).click()
  await page.mouse.move(first.x + 20, first.y + 20)
  await page.mouse.down()
  await page.mouse.move(first.x + 24, first.y + 24)
  await page.mouse.up()
  await page.keyboard.press('Escape')
  check('Aufnehmen: Escape bricht die Aufnahme ab, der Leser bleibt offen', (await dialog(page).count()) === 1 && (await dialog(page).getByRole('button', { name: 'Bild', exact: true }).getAttribute('aria-pressed')) === 'false')

  // Whole page: only in the single-page view.
  await dialog(page).getByRole('button', { name: 'Seite', exact: true }).click()
  await page.waitForTimeout(500)
  check('Aufnehmen: in der Einzelseite gibt es „Ganze Seite“', (await dialog(page).getByRole('button', { name: 'Ganze Seite' }).count()) === 1)
  await dialog(page).getByRole('button', { name: 'Ganze Seite' }).click()
  await page.waitForTimeout(700)
  await dialog(page).getByRole('button', { name: 'Galerie ansehen' }).click()
  await dialog(page).waitFor({ state: 'detached' })
  await tabs.waitFor()
  check('„Galerie ansehen“ im Leser öffnet den Reiter „Galerie“', page.url().endsWith('#galerie'))

  // The tiles, without the star on each.
  const TILES = 'main [data-pick] button:not([data-gallery-favorite])'
  const grid = page.locator(TILES)
  await grid.first().waitFor({ timeout: 10_000 })
  check('Galerie: beide Aufnahmen stehen in „Screenshots“, die neueste zuerst', (await grid.count()) === 2 && /Seite 1/.test((await grid.first().textContent()) ?? '') && /Ausschnitt/.test((await grid.nth(1).textContent()) ?? ''), (await grid.allTextContents()).join('|'))
  await page.screenshot({ path: `${OUT}lesen-galerie.png` })

  // The viewer: both pictures are real PNGs of the right size.
  await grid.nth(1).click()
  const viewer = dialog(page)
  const shown = viewer.locator('[data-gallery-picture="full"]')
  await shown.waitFor({ timeout: 10_000 })
  const cut = await shown.evaluate((img) => ({ w: img.naturalWidth, h: img.naturalHeight }))
  // The picture is cut from the page's own pixels (400 × 600 here, shown larger), so it is smaller than the 120 × 140 dragged on screen — in the same proportion.
  check('Betrachter: der Ausschnitt hat die Form des gezogenen Bereichs (120 × 140), aus den Bildpunkten der Seite', cut.w >= 20 && cut.w <= 120 && Math.abs(cut.w / cut.h - 120 / 140) < 0.12, JSON.stringify(cut))
  check('Betrachter: nennt Name und Stelle in der Reihe', /2 von 2/.test((await viewer.textContent()) ?? ''))
  await page.keyboard.press('ArrowLeft')
  await viewer.getByText('1 von 2').waitFor()
  // Until the picture itself is there its small one stands in its place.
  await page.waitForFunction(() => (document.querySelector('[data-gallery-picture="full"]')?.naturalWidth ?? 0) > 100, null, { timeout: 5000 }).catch(() => undefined)
  const whole = await shown.evaluate((img) => ({ w: img.naturalWidth, h: img.naturalHeight }))
  check('Betrachter: die ganze Seite hat ihre eigene Grösse (400 × 600)', whole.w === 400 && whole.h === 600, JSON.stringify(whole))
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), viewer.getByRole('button', { name: 'Auf Gerät speichern' }).click()])
  const saved = fs.readFileSync(await download.path())
  check('Betrachter: „Auf Gerät speichern“ gibt eine PNG mit dem Namen der Aufnahme', /Seite 1\.png$/i.test(download.suggestedFilename()) && saved.subarray(1, 4).toString() === 'PNG', download.suggestedFilename())
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })

  // A folder of its own, a move into it, and deleting.
  await page.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Neuer leerer Ordner …' }).click()
  await page.getByLabel('Name des Ordners').fill('Lieblinge')
  await page.getByRole('button', { name: 'Anlegen' }).click()
  await tabs.getByRole('tab', { name: 'Lieblinge' }).waitFor()
  await page.getByText(/Dieser Ordner ist leer/).first().waitFor({ timeout: 5000 }).catch(() => undefined)
  check('Galerie: der neue Ordner ist ein Reiter und gewählt; der leere Ordner sagt es', (await tabs.getByRole('tab', { name: 'Lieblinge' }).getAttribute('aria-selected')) === 'true' && /Dieser Ordner ist leer/.test((await page.locator('main').textContent()) ?? ''))
  await tabs.getByRole('tab', { name: 'Screenshots' }).click()
  await grid.first().click()
  await dialog(page).getByRole('button', { name: 'Verschieben …' }).click()
  await dialog(page).locator('[data-gallery-panel="move"]').getByRole('button', { name: 'Lieblinge', exact: true }).click()
  // The viewer goes on to the next picture and says what it did.
  await dialog(page).locator('[data-gallery-said]').getByRole('button', { name: 'Rückgängig' }).waitFor()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  await page.keyboard.press('Escape')
  check('Galerie: das Bild wanderte nach „Lieblinge“, in „Screenshots“ bleibt eines', (await grid.count()) === 1)
  await tabs.getByRole('tab', { name: 'Lieblinge' }).click()
  await page.waitForTimeout(300)
  check('Galerie: „Lieblinge“ hält das verschobene', (await grid.count()) === 1)
  await grid.first().click()
  await dialog(page).getByRole('button', { name: 'Löschen', exact: true }).click()
  check('Galerie: Löschen fragt noch einmal', (await dialog(page).getByRole('button', { name: 'Wirklich löschen' }).count()) === 1)
  await dialog(page).getByRole('button', { name: 'Wirklich löschen' }).click()
  await dialog(page).waitFor({ state: 'detached' })
  check('Galerie: danach ist der Ordner leer', (await grid.count()) === 0)

  // Folders survive a reload; Screenshots cannot be removed, others can.
  await page.reload()
  await navTab('Galerie').click()
  await tabs.getByRole('tab', { name: 'Lieblinge' }).waitFor()
  check('Galerie: Ordner und Bilder bleiben nach dem Neuladen', (await tabs.getByRole('tab').count()) === 2)
  await tabs.getByRole('tab', { name: 'Screenshots' }).click()
  await page.getByRole('button', { name: 'Mehr', exact: true }).click()
  check('Galerie: „Screenshots“ lässt sich weder löschen noch umbenennen', (await page.getByRole('button', { name: /Ordner löschen|Ordner umbenennen/ }).count()) === 0)
  await page.keyboard.press('Escape')
  await tabs.getByRole('tab', { name: 'Lieblinge' }).click()
  await page.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Ordner löschen …' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Endgültig löschen' }).click()
  await dialogsClosed(page)
  // The pictures of the folder that is shown now are read after the window has closed.
  await grid.first().waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('Galerie: ein eigener Ordner lässt sich löschen, danach ist „Screenshots“ gewählt', (await tabs.getByRole('tab').count()) === 1 && (await grid.count()) === 1)

  // Pictures added by hand go into the folder shown.
  await page.locator('input[type=file][accept="image/*"][multiple]').setInputFiles([{ name: 'eigenes.png', mimeType: 'image/png', buffer: png(300, 450, [40, 160, 90]) }])
  await page.getByText('1 Bild in „Screenshots“.').waitFor({ timeout: 10_000 })
  check('Galerie: „Bilder hinzufügen“ legt das Bild in den gezeigten Ordner', (await grid.count()) === 2)

  // A folder of this device to read from: a tab of its own, its subfolders included.
  await page.getByRole('button', { name: 'Ordner hinzufügen' }).click()
  await tabs.getByRole('tab', { name: /Mihon/ }).waitFor({ timeout: 10_000 })
  await grid.first().waitFor({ timeout: 10_000 })
  const deviceNames = await grid.allTextContents()
  check('Galerie: „Ordner hinzufügen“ — ein Reiter „Mihon · nur hier“, mit den Bildern aller Unterordner', (await tabs.getByRole('tab', { name: 'Mihon · nur hier' }).getAttribute('aria-selected')) === 'true' && deviceNames.length >= 8 && deviceNames.some((name) => /cover\.png/.test(name)), deviceNames.slice(0, 6).join('|'))
  await page.getByRole('button', { name: 'Ordner hinzufügen' }).click()
  await page.waitForFunction(() => document.querySelectorAll('[aria-label="Ordner der Galerie"] [role="tab"]').length === 3, null, { timeout: 5000 }).catch(() => undefined)
  check('Galerie: mehrere Ordner vom Gerät, jeder ein Reiter', (await tabs.getByRole('tab').count()) === 3)
  await page.waitForTimeout(800)
  check('Galerie: Vorschaubilder der Gerätedateien entstehen, wenn die Kachel ins Bild kommt', (await page.locator('main ul li img[src^="blob:"]').count()) >= 4)
  await page.screenshot({ path: `${OUT}lesen-galerie-ordner.png` })

  // A picture as a cover: from the viewer, for a series of „Lesen“.
  await tabs.getByRole('tab', { name: 'Screenshots' }).click()
  await grid.filter({ hasText: 'eigenes' }).first().waitFor({ timeout: 10_000 })
  await page.waitForFunction(() => !/Chapter|cover\.png/.test([...document.querySelectorAll('main [data-pick] button:not([data-gallery-favorite])')].map((node) => node.textContent).join('|')), null, { timeout: 10_000 }).catch(() => undefined)

  // Dropped on the page, a picture lands in the folder shown; „Auswählen“ takes several (3.12.2026).
  const before = await grid.count()
  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 120 })
    canvas.getContext('2d').fillRect(0, 0, 300, 120)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], 'Gezogen.png', { type: 'image/png' }))
    const target = document.querySelector('[role="tabpanel"] [role="tablist"]')
    for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }))
  })
  await page.waitForFunction(({ count, tiles }) => document.querySelectorAll(tiles).length === count + 1, { count: before, tiles: TILES }, { timeout: 10_000 }).catch(() => undefined)
  check('Galerie: ein auf die Seite gezogenes Bild steht im gezeigten Ordner, als neuestes zuerst', (await grid.count()) === before + 1 && /Gezogen/.test((await grid.first().textContent()) ?? ''), String(await grid.count()))
  const flat = await grid.first().boundingBox()
  check('Galerie: das Bild behält seine Form (breit bleibt breit)', flat && flat.width > flat.height * 1.6, JSON.stringify(flat))
  await page.getByRole('button', { name: 'Auswählen' }).click()
  await grid.first().click()
  await grid.nth(1).click()
  check('Auswählen: ein Klick wählt statt zu öffnen, die Leiste nennt die Zahl', (await dialog(page).count()) === 0 && (await page.getByText('2 ausgewählt').count()) === 1)
  const [zipped] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), page.getByRole('button', { name: 'Als ZIP speichern' }).click()])
  const zipBytes = fs.readFileSync(await zipped.path())
  check('Auswählen: „Als ZIP speichern“ gibt ein ZIP mit beiden Bildern', /\.zip$/.test(zipped.suggestedFilename()) && zipBytes.subarray(0, 2).toString() === 'PK' && zipBytes.toString('latin1').includes('Gezogen.png'), zipped.suggestedFilename())
  await grid.nth(1).click()
  await page.getByRole('button', { name: 'Löschen …' }).click()
  await page.getByRole('button', { name: '1 wirklich löschen' }).click()
  await page.waitForFunction(({ count, tiles }) => document.querySelectorAll(tiles).length === count, { count: before, tiles: TILES }, { timeout: 10_000 }).catch(() => undefined)
  check('Auswählen: Löschen fragt einmal und nimmt nur das gewählte weg, danach ist die Auswahl vorbei', (await grid.count()) === before && !/Gezogen/.test((await grid.allTextContents()).join('|')) && (await page.locator('[data-bulk-dock]').getByText('Ein Bild gelöscht.').count()) === 1)
  await grid.nth(1).click()
  await dialog(page).getByRole('button', { name: 'Als Cover verwenden …' }).click()
  const target = page.locator('dialog[open]')
  await target.getByRole('button', { name: /Berserk/ }).waitFor()
  check('Als Cover: die Serie, aus der das Bild stammt, steht oben', /Bild stammt von hier/.test((await target.getByRole('button', { name: /Berserk/ }).textContent()) ?? '') && (await target.getByRole('group', { name: 'Wo die Serie steht' }).getByRole('button').count()) === 2)
  await target.getByRole('button', { name: /Berserk/ }).click()
  await dialog(page).getByText(/Ist jetzt das Cover von „Berserk“/).waitFor({ timeout: 10_000 })
  check('Als Cover: der Betrachter sagt, wofür das Bild jetzt Cover ist', true)
  const coverNow = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}').berserk?.cover ?? '')
  check('Als Cover: das Bild ist jetzt das Cover von Berserk, klein gemacht wie ein Cover aus einer Datei', /^data:image\/(webp|jpeg);base64,/.test(coverNow), coverNow.slice(0, 30))
  await dialog(page).getByRole('button', { name: 'Schließen' }).click()
  await dialog(page).waitFor({ state: 'detached' })

  // The other way: „Aus der Galerie“ in the cover field of a series.
  await navTab('Lesen').click()
  // 1.3.3: back in „Lesen“, the series that was open stands again — straight away, without the library flashing first.
  await page.locator('[role="tabpanel"]').getByRole('heading', { name: /Berserk/ }).first().waitFor({ timeout: 10_000 })
  // Left from inside the reader (the picture was taken there): the reader comes back too.
  await page.locator('[data-reader]').waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('Zurück in „Lesen“: die zuletzt offene Serie steht wieder da, und der Leser, aus dem man ging', (await page.locator('[data-reader]').count()) === 1)
  await page.keyboard.press('Escape')
  await page.locator('[data-reader]').waitFor({ state: 'detached', timeout: 5_000 })
  // Closed, it stays closed: away and back, the series' page — not the reader again.
  await navTab('Galerie').click()
  await page.waitForTimeout(400)
  await navTab('Lesen').click()
  await page.locator('[role="tabpanel"]').getByRole('heading', { name: /Berserk/ }).first().waitFor({ timeout: 10_000 })
  await page.waitForTimeout(600)
  check('Der geschlossene Leser bleibt zu: zurück in „Lesen“ steht die Serie, nicht der Leser', (await page.locator('[data-reader]').count()) === 0)
  await page.locator('[role="tabpanel"]').getByRole('button', { name: 'Lesen', exact: true }).click()
  await page.getByRole('button', { name: /Solo Leveling/ }).first().click()
  await seriesStands(page)
  await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Aus der Galerie' }).click()
  const picker = page.locator('dialog[open]').filter({ hasText: 'Cover aus der Galerie' })
  await picker.getByRole('button', { name: /als Cover nehmen/ }).first().click()
  await picker.waitFor({ state: 'hidden' })
  await page.waitForTimeout(400)
  const soloCover = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}')['solo leveling']?.cover ?? '')
  check('Cover-Feld: „Aus der Galerie“ setzt das gewählte Bild als Cover', /^data:image\//.test(soloCover), soloCover.slice(0, 30))
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  await context.close()
}

/* -- Everything of a series is kept, as in the Merkliste — and it comes back from the SQLite database -------------- */
{
  const { context, page } = await open({ width: 1280, height: 900 }, { remembered: true })
  await page.goto(`${BASE}#lesen`)
  await toLibrary(page, 15_000)
  await saveKeepsHeader(page, 'Schreibtisch')
  await page.getByRole('button', { name: /Berserk/ }).first().click()
  await seriesStands(page)
  await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  const editor = page.getByRole('dialog')
  // A cover from a file (a large picture: it is made small, and still well over the tables' page size).
  await editor.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'gross.png', mimeType: 'image/png', buffer: png(1400, 2000, [120, 40, 160]) })
  await page.waitForTimeout(800)
  await editor.getByRole('radiogroup', { name: 'Bewertung' }).getByRole('radio', { name: '3 von 5' }).click()
  await editor.getByRole('button', { name: 'Pausiert', exact: true }).click()
  await editor.getByPlaceholder('Wo es spannend wurde, wo Sie weiterlesen wollen …').fill('Kapitel 30 war stark')
  await editor.getByPlaceholder('Action, Isekai, Favoriten …').fill('Dark Fantasy, Klassiker')
  await editor.getByRole('button', { name: 'Manhwa', exact: true }).click()
  check('Bearbeiten: keine Zeile von „Speichern“ in der Kopfzeile, bevor hier gedrückt wurde', (await editor.getByText(/Gespeichert um/).count()) === 0)
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click()
  await editor.getByText(/Gespeichert um \d\d:\d\d · auf diesem Gerät/).waitFor({ timeout: 10_000 })
  check('Speichern: der Knopf sagt, wann und wohin gespeichert wurde', true)
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}').berserk ?? {})
  const want = (prefs) => [/^data:image\//.test(prefs.cover ?? ''), prefs.rating, prefs.status, prefs.notes, (prefs.tags ?? []).join(','), prefs.kind]
  const expected = [true, 3, 'paused', 'Kapitel 30 war stark', 'Dark Fantasy,Klassiker', 'manhwa']
  check('Alles einer Serie steht gespeichert: Cover aus einer Datei, Sterne, Stand, Notiz, Schlagwörter, Art', JSON.stringify(want(before)) === JSON.stringify(expected), JSON.stringify(want(before)))
  await page.keyboard.press('Escape')
  await dialogsClosed(page)

  // The database on the device holds it — the same SQLite file as the Merkliste.
  const db = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open('sondra-datenbank')
        request.onsuccess = () => {
          const get = request.result.transaction('dateien', 'readonly').objectStore('dateien').get('Sondra.sqlite')
          get.onsuccess = () => {
            const bytes = get.result?.bytes
            resolve(bytes ? { size: bytes.length, head: String.fromCharCode(...bytes.slice(0, 15)), text: new TextDecoder('latin1').decode(bytes) } : null)
          }
          get.onerror = () => resolve(null)
        }
        request.onerror = () => resolve(null)
      }),
  )
  // Sealed with this device's key since 1.3.13: neither SQLite's own head nor a word of it is to be seen. That it
  // holds everything shows further down, where it is the only copy left.
  check(
    'Die Datenbank „Sondra.sqlite“ liegt auf diesem Gerät, und roh ist darin nichts zu lesen',
    db?.head.startsWith('SondraGeraet1') && db.size > 1000 && !/CREATE TABLE|SQLite format|Kapitel 30 war stark|Berserk/i.test(db.text),
    db ? `${db.size} Bytes, ${db.head.replace(/[^ -~]/g, '.')}` : 'keine',
  )

  // Reloaded: all there.
  await page.reload()
  await toLibrary(page, 15_000)
  await page.waitForTimeout(600)
  const afterReload = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}').berserk ?? {})
  check('Nach dem Neuladen: alles noch da', JSON.stringify(want(afterReload)) === JSON.stringify(expected), JSON.stringify(want(afterReload)))

  // The browser's small storage and the per-key copies gone: everything comes back from the SQLite database.
  await page.goto(`${BASE}lizenz.html`)
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        for (const key of Object.keys(localStorage)) if (key.startsWith('sondra:lesen:') || key.startsWith('sondra:comick:')) localStorage.removeItem(key)
        const request = indexedDB.deleteDatabase('sondra-lesen-daten')
        request.onsuccess = request.onerror = request.onblocked = () => resolve(null)
      }),
  )
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: /Ordner wählen|wieder öffnen|Berserk/ }).first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(1500)
  const restored = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}').berserk ?? {})
  check('Speicher des Browsers geleert: Cover, Sterne, Stand, Notiz, Schlagwörter und Art kommen aus „Sondra.sqlite“ zurück', JSON.stringify(want(restored)) === JSON.stringify(expected), JSON.stringify(want(restored)))
  await context.close()
}

/* -- One file in Drive for the Merkliste and „Lesen“ — a half that is switched off goes back as it was ---------------------- */
{
  const signedIn = async (context, settings, extra = {}) => {
    await context.route('https://www.googleapis.com/**', fakeDrive)
    await context.addInitScript(
      ([settings, extra]) => {
        if (sessionStorage.getItem('e2e:prepared')) return
        sessionStorage.setItem('e2e:prepared', '1')
        localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', ...settings }))
        localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
        for (const [key, value] of Object.entries(extra)) localStorage.setItem(key, value)
      },
      [settings, extra],
    )
  }
  const sharedFile = () => [...driveFiles.values()].find((file) => file.name === 'Sondra-Merkliste.sqlite' && !file.trashed)
  const textOf = (file) => (file?.bytes ? Buffer.from(file.bytes).toString('utf8') : '')

  // A phone with the Merkliste switched on (and „Lesen“ off) writes its list.
  {
    const { context, page } = await open({ width: 1280, height: 900 })
    await signedIn(context, { merkliste: true, lesen: false }, { 'sondra:saved_links': JSON.stringify([{ id: 'm-frieren', title: 'Frieren', url: '', updatedAt: Date.now() }]) })
    await page.goto(`${BASE}#merkliste`)
    await page.waitForFunction(() => true)
    for (let i = 0; i < 40 && !/Frieren/.test(textOf(sharedFile())); i += 1) await page.waitForTimeout(250)
    check('Drive: die Merkliste steht in „Sondra-Merkliste.sqlite“', /Frieren/.test(textOf(sharedFile())) && !/CREATE TABLE lesen_serien/.test(textOf(sharedFile())))
    await context.close()
  }

  // A device still on 1.2.7 keeps „Lesen“ in its own file, with a place in a chapter.
  const sondraDir = [...driveFiles.values()].find((file) => file.name === 'Sondra' && file.mimeType === FOLDER)
  const lesenDir = driveCreate({ name: 'Lesen', mimeType: FOLDER, parents: [sondraDir.id] })
  const legacyFile = driveCreate(
    { name: 'Sondra-Lesen.json', mimeType: 'application/json', parents: [lesenDir.id] },
    Buffer.from(JSON.stringify({ kind: 'sondra-lesen', version: 1, savedAt: 5, stands: { 'solo leveling|chapter 1': { page: 3, total: 4, at: 5, mt: 5 } }, removed: {}, series: {}, settings: null, comickLinks: {} })),
  )

  // A laptop with „Lesen“ on and the Merkliste off saves its series: the list in the file stays.
  {
    const { context, page } = await open({ width: 1280, height: 900 }, { remembered: true })
    await signedIn(context, { merkliste: false, lesen: true })
    await page.goto(`${BASE}#lesen`)
    await toLibrary(page, 15_000)
    await page.getByRole('button', { name: /Berserk/ }).first().click()
    await seriesStands(page)
    await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
    const editor = page.getByRole('dialog')
    await editor.getByRole('radiogroup', { name: 'Bewertung' }).getByRole('radio', { name: '5 von 5' }).click()
    await editor.getByPlaceholder('Wo es spannend wurde, wo Sie weiterlesen wollen …').fill('über Drive')
    await editor.getByRole('button', { name: 'Speichern', exact: true }).click()
    await editor.getByText(/Gespeichert um \d\d:\d\d · auf diesem Gerät · in Drive/).waitFor({ timeout: 15_000 })
    check('Speichern mit Drive: „… · in Drive“', true)
    const text = textOf(sharedFile())
    check('Drive: „Lesen“ steht in derselben Datei wie die Merkliste (Tabellen lesen_*)', /CREATE TABLE lesen_serien/.test(text) && /über Drive/.test(text))
    check('Drive: die Merkliste darin blieb, obwohl sie hier nicht abgeglichen wird', /Frieren/.test(text))
    check('Drive: der Stand, den ein Gerät mit 1.2.7 in seiner Datei hatte, ist hier angekommen', await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}')['solo leveling|chapter 1']?.page === 3))
    const legacyNow = Buffer.from(legacyFile.bytes).toString('utf8')
    check('Drive: die Datei der 1.2.7-Geräte wird mitgeführt — dort steht jetzt auch, was hier gespeichert wurde', /über Drive/.test(legacyNow) && /solo leveling\|chapter 1/.test(legacyNow))
    check('Drive: eine neue „Sondra-Lesen.json“ entsteht nie, nur die vorhandene wird mitgeführt', [...driveFiles.values()].filter((file) => file.name === 'Sondra-Lesen.json').length === 1)
    await page.keyboard.press('Escape')
    await context.close()
  }

  // Another computer, nothing on it yet: „Lesen“ comes from the file.
  {
    const { context, page } = await open({ width: 1280, height: 900 }, { remembered: true })
    await signedIn(context, { merkliste: false, lesen: true })
    await page.goto(`${BASE}#lesen`)
    await toLibrary(page, 15_000)
    let prefs = {}
    for (let i = 0; i < 40 && prefs.rating !== 5; i += 1) {
      await page.waitForTimeout(250)
      prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}').berserk ?? {})
    }
    check('Drive: ein anderes Gerät bekommt Sterne und Notiz aus der gemeinsamen Datei', prefs.rating === 5 && prefs.notes === 'über Drive', JSON.stringify(prefs))
    await context.close()
  }

  // The phone again (Merkliste on, „Lesen“ off) changes its list: „Lesen“ in the file stays.
  {
    const { context, page } = await open({ width: 1280, height: 900 })
    await signedIn(context, { merkliste: true, lesen: false }, { 'sondra:saved_links': JSON.stringify([{ id: 'm-frieren', title: 'Frieren', url: '', updatedAt: Date.now() + 10 }, { id: 'm-dandadan', title: 'Dandadan', url: '', updatedAt: Date.now() + 10 }]) })
    await page.goto(`${BASE}#merkliste`)
    for (let i = 0; i < 40 && !/Dandadan/.test(textOf(sharedFile())); i += 1) await page.waitForTimeout(250)
    const text = textOf(sharedFile())
    check('Drive: die Merkliste ändert sich — „Lesen“ in derselben Datei bleibt, wie es war', /Dandadan/.test(text) && /CREATE TABLE lesen_serien/.test(text) && /über Drive/.test(text))
    await context.close()
  }
}

/* -- 1.3.0: the hour of Drive's sign-in runs out while reading: Google's window never opens by itself ----------------------- */
// „während dem Lesen taucht öfters das Anmelde-Teil von Google auf für ein paar Sekunden und schliesst sich wieder“: a
// chapter from „Sondra/Lesen“ in Drive reads its pages one by one, and up to 1.2.23 a page wanted after the hour asked
// Google again — in a popup (on Android a browser tab) that Google, still signed in, closed by itself at once.
{
  const sondraDir = [...driveFiles.values()].find((file) => file.name === 'Sondra' && file.mimeType === FOLDER)
  let at = [...driveFiles.values()].find((file) => file.name === 'Lesen' && file.mimeType === FOLDER && file.parents?.includes(sondraDir.id))?.id
  for (const name of ['downloads', 'Asura', 'Drachenweg']) at = driveCreate({ name, mimeType: FOLDER, parents: [at] }).id
  driveCreate({ name: 'Chapter 1.cbz', mimeType: 'application/octet-stream', parents: [at] }, zip(pages(8, 300, 900)))

  const { context, page } = await open({ width: 1280, height: 900 })
  await context.route('https://www.googleapis.com/**', fakeDrive)
  await context.addInitScript(() => {
    if (!sessionStorage.getItem('e2e:prepared')) {
      sessionStorage.setItem('e2e:prepared', '1')
      localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: false, lesen: false }))
      // Twelve seconds left of the hour (Sondra counts it a minute early): enough to open the library, not to read.
      localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 72_000 }))
      localStorage.setItem('sondra:lesen:quelle', 'mihon')
    }
    window.__opened = []
    const real = window.open.bind(window)
    window.open = (...args) => {
      window.__opened.push(String(args[0] ?? ''))
      return real(...args)
    }
  })
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: /Drachenweg/ }).first().click({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).waitFor({ timeout: 10_000 })
  // The hour runs out.
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('sondra:drive:token') ?? 'null')?.expiresAt - 60_000 < Date.now(), null, { timeout: 20_000, polling: 500 })
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  for (let turn = 0; turn < 6; turn += 1) {
    await page.keyboard.press('PageDown')
    await page.waitForTimeout(300)
  }
  await page.waitForTimeout(2000)
  const opened = await page.evaluate(() => window.__opened)
  check('Die Stunde der Drive-Anmeldung läuft beim Lesen aus „Sondra/Lesen“ ab: kein Google-Fenster öffnet sich von selbst', opened.filter((url) => /google|accounts/.test(url)).length === 0, opened.join(' | ') || 'keins')
  await page.keyboard.press('Escape')
  await context.close()
}

/* -- A full browser storage, Drive and the Merkliste: what was set is still there after a restart -------------------------- */
// The way it failed in 1.2.8: at the start, before „Lesen“ had read its own copies back, the round with Drive and the
// database of the device ran on the browser's (full, so empty) storage — older values came back with a fresh stamp.
{
  const { context, page } = await open({ width: 1280, height: 900 }, { remembered: true })
  // Drive cannot be reached while the series is changed (offline, or the website's hour is up): the change stays here.
  let driveUp = false
  await context.route('https://www.googleapis.com/**', (route) => (driveUp ? fakeDrive(route) : route.abort()))
  await context.addInitScript(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (String(key).startsWith('sondra:lesen:')) throw new DOMException('full', 'QuotaExceededError')
      return set.call(this, key, value)
    }
    if (!sessionStorage.getItem('e2e:full')) {
      sessionStorage.setItem('e2e:full', '1')
      localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: true, lesen: true }))
      localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
      localStorage.setItem('sondra:saved_links', JSON.stringify([{ id: 'm-voll', title: 'Spy x Family', url: '', updatedAt: Date.now() }]))
    }
  })
  await page.goto(`${BASE}#lesen`)
  await toLibrary(page, 15_000)
  await page.waitForTimeout(2500)
  await page.getByRole('button', { name: /Berserk/ }).first().click()
  await seriesStands(page)
  await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  const editor = page.getByRole('dialog')
  await editor.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'eigen.png', mimeType: 'image/png', buffer: png(600, 900, [30, 90, 200]) })
  await page.waitForTimeout(600)
  await editor.getByRole('radiogroup', { name: 'Bewertung' }).getByRole('radio', { name: '2 von 5' }).click()
  await editor.getByPlaceholder('Wo es spannend wurde, wo Sie weiterlesen wollen …').fill('nach dem Neustart noch da')
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click()
  await editor.getByText(/Gespeichert um/).waitFor({ timeout: 15_000 })
  await page.keyboard.press('Escape')
  await dialogsClosed(page)
  await page.waitForTimeout(3500)
  // Restart on another tab, Drive reachable again: the rounds at the start run before „Lesen“ is opened,
  // and Drive still holds the older Berserk (5 stars, „über Drive“).
  driveUp = true
  await page.goto(`${BASE}#merkliste`)
  await page.reload()
  await page.waitForTimeout(5000)
  await page.locator('[data-tabrow]').getByRole('button', { name: 'Lesen', exact: true }).click()
  await toLibrary(page, 15_000)
  await page.waitForTimeout(2000)
  await page.getByRole('button', { name: /Berserk/ }).first().click()
  await seriesStands(page)
  await page.locator('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  const stars = await page.getByRole('dialog').getByRole('radiogroup', { name: 'Bewertung' }).getByRole('radio', { name: '2 von 5' }).getAttribute('aria-checked')
  const notes = await page.getByRole('dialog').getByPlaceholder('Wo es spannend wurde, wo Sie weiterlesen wollen …').inputValue()
  check('Voller Speicher, Drive und Merkliste: nach einem Neustart sind Sterne und Notiz noch die eigenen', stars === 'true' && notes === 'nach dem Neustart noch da', JSON.stringify({ stars, notes }))
  const cover = await page.getByRole('dialog').locator('[data-cover="there"]').first().count()
  check('… und das eigene Cover ist noch da', cover > 0)
  await page.keyboard.press('Escape')
  await context.close()
}

/* -- 1.3.3: a series archived by hand leaves the library, stands under „Archiv“, stays so after a reload, comes back -------- */
{
  const { context, page } = await open()
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: 'Ordner wählen' }).first().click()
  await toLibrary(page, 15_000)
  check('Archiv: ohne Archiviertes keine Pille „Archiv“', (await page.locator('[data-pill="archive"]').count()) === 0)
  await page.locator('main div.group', { hasText: 'Berserk' }).locator('button.rounded-card').first().click()
  await seriesStands(page)
  await page.locator('main').getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Archivieren', exact: true }).click()
  await page.locator('[data-archived]').waitFor({ timeout: 5_000 })
  check('Archiv: die Serienseite sagt „von Hand archiviert“', /von Hand archiviert/.test((await page.locator('[data-archived]').textContent()) ?? ''))
  await page.locator('[role="tabpanel"]').getByRole('button', { name: 'Lesen', exact: true }).click()
  await page.getByRole('radio', { name: /^Alle\s*2/ }).waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('Archiv: Berserk ist aus „Alle“ verschwunden', (await page.getByRole('radio', { name: /^Alle\s*2/ }).count()) === 1 && (await page.locator('main div.group', { hasText: 'Berserk' }).count()) === 0)
  await page.locator('[data-pill="archive"]').click()
  check('Archiv: unter „Archiv“ steht nur Berserk', (await page.locator('main div.group', { hasText: 'Berserk' }).count()) === 1 && (await page.locator('main div.group', { hasText: 'Solo Leveling' }).count()) === 0)
  await page.locator('[data-pill="all"]').click()
  await page.reload()
  await page.getByRole('button', { name: /wieder öffnen|Ordner wählen/ }).first().click()
  await page.getByRole('radio', { name: /^Alle\s*2/ }).waitFor({ timeout: 15_000 }).catch(() => undefined)
  check('Archiv: nach dem Neuladen bleibt Berserk im Archiv', (await page.getByRole('radio', { name: /^Alle\s*2/ }).count()) === 1)
  await page.locator('[data-pill="archive"]').click()
  await page.locator('main div.group', { hasText: 'Berserk' }).locator('button.rounded-card').first().click()
  await seriesStands(page)
  await page.locator('[data-archived]').getByRole('button', { name: 'Zurückholen' }).click()
  await page.locator('[data-archived]').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
  await page.locator('[role="tabpanel"]').getByRole('button', { name: 'Lesen', exact: true }).click()
  await page.getByRole('radio', { name: /^Alle\s*3/ }).waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('Archiv: „Zurückholen“ bringt Berserk wieder in die Bibliothek', (await page.getByRole('radio', { name: /^Alle\s*3/ }).count()) === 1)
  await context.close()
}

// 1.3.5: the presets per hand reach a series whose kind Sondra does not recognise (Berserk: plain name, pages 2:3),
// and what the phone changes stays the phone's — the bug „Desktop und Handy getrennt … funktioniert nicht“.
{
  const presetHere = async (page, hand, mode) => {
    await page.locator('header [data-settings-button]').click()
    const sheet = page.locator('[data-settings]')
    await sheet.waitFor()
    await sheet.locator('[data-settings-nav="lesen"]').click()
    await sheet.getByRole('radio', { name: hand === 'desk' ? /^Computer/ : /^Handy/ }).first().click()
    const row = sheet.locator(`[data-kind-presets="${hand}"] [data-kind-preset="other"]`)
    await row.locator('[data-kind-toggle]').click()
    await row.getByRole('radio', { name: mode, exact: true }).click()
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' }).catch(() => undefined)
  }
  const openBerserk = async (page) => {
    await page.goto(`${BASE}#lesen`)
    await toLibrary(page, 15_000)
    await page.locator('main div.group', { hasText: 'Berserk' }).locator('button.rounded-card').first().click()
    await seriesStands(page)
    await page.getByRole('button', { name: /^(Lesen: Kapitel|Weiterlesen)/ }).first().click()
    await dialog(page).waitFor()
  }
  const desk = await open({ width: 1280, height: 900 }, { remembered: true })
  await desk.page.goto(`${BASE}#lesen`)
  await toLibrary(desk.page, 15_000)
  await presetHere(desk.page, 'desk', 'Doppelseite')
  await presetHere(desk.page, 'phone', 'Seite')
  await openBerserk(desk.page)
  check('Computer: eine nicht erkannte Serie liest sich nach der Vorgabe „Nicht erkannt“ (Doppelseite)', (await dialog(desk.page).getByRole('button', { name: 'Doppelseite' }).getAttribute('aria-pressed')) === 'true')
  await desk.context.close()

  const phone = await open({ width: 390, height: 844 }, { remembered: true, touch: true })
  await phone.page.goto(`${BASE}#lesen`)
  await toLibrary(phone.page, 15_000)
  await presetHere(phone.page, 'desk', 'Doppelseite')
  await presetHere(phone.page, 'phone', 'Seite')
  await openBerserk(phone.page)
  await dialog(phone.page).getByRole('button', { name: 'Leseeinstellungen' }).first().click()
  check('Handy: dieselbe Serie liest sich nach der Vorgabe des Handys (Seite), nicht nach der des Computers', (await dialog(phone.page).getByRole('radio', { name: 'Seite', exact: true }).getAttribute('aria-checked')) === 'true' && (await dialog(phone.page).getByRole('radio', { name: 'Doppelseite' }).getAttribute('aria-checked')) === 'false')
  await dialog(phone.page).getByRole('radio', { name: 'Streifen' }).click()
  const reader = await phone.page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}').berserk?.reader ?? null)
  check('Handy: was im Leser umgestellt wird, gilt nur für das Handy', reader?.phone?.mode === 'strip' && reader?.mode === undefined, JSON.stringify(reader))
  await phone.page.screenshot({ path: `${OUT}lesen-handy-blatt.png` })
  await phone.context.close()
}

// 1.3.6: page bookmarks („Stellen merken“), auto margin trim („Ränder abschneiden“) and global search to a series.
{
  /** A PNG with a uniform border around coloured content so auto-trim detects all four edges cleanly. */
  const borderedPng = (w, h, border, bg, fg) => {
    const outer = Buffer.alloc(1 + w * 3)
    const inner = Buffer.alloc(1 + w * 3)
    for (let x = 0; x < w; x += 1) {
      outer.set(bg, 1 + x * 3)
      inner.set(x >= border && x < w - border ? fg : bg, 1 + x * 3)
    }
    const raw = Buffer.concat(Array.from({ length: h }, (_, y) => (y >= border && y < h - border ? inner : outer)))
    const head = Buffer.alloc(13)
    head.writeUInt32BE(w, 0)
    head.writeUInt32BE(h, 4)
    head.set([8, 2, 0, 0, 0], 8)
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
  }
  const trimTree = {
    ...encoded,
    'downloads/MangaDex/Berserk/Chapter 1/001.png': borderedPng(400, 600, 60, [255, 255, 255], [40, 90, 180]).toString('base64'),
    'downloads/MangaDex/Berserk/Chapter 1/002.png': borderedPng(400, 600, 60, [255, 255, 255], [180, 60, 50]).toString('base64'),
    'downloads/MangaDex/Berserk/Chapter 1/003.png': borderedPng(400, 600, 60, [255, 255, 255], [40, 150, 80]).toString('base64'),
  }
  const { context, page } = await open({ width: 1280, height: 900 }, { remembered: true, tree: trimTree })
  await page.goto(`${BASE}#lesen`)
  await toLibrary(page, 15_000)

  // Page bookmarks: set bookmark with note on page 2, move on, verify series section, jump back, remove cleanly.
  await page.locator('main div.group', { hasText: 'Berserk' }).locator('button.rounded-card').first().click()
  await seriesStands(page)
  check('Lesezeichen: ohne gemerkte Stellen kein Bereich „Lesezeichen“ auf der Serienseite', (await page.locator('[data-series-bookmarks]').count()) === 0)
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  await dialog(page).getByRole('button', { name: 'Seite', exact: true }).click()
  await page.waitForTimeout(300)
  await page.keyboard.press('ArrowRight')
  await dialog(page).getByText('2/3').waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('Lesezeichen: Ausgangslage auf Seite 2/3', (await dialog(page).getByText('2/3').count()) === 1)

  const bmBtn = dialog(page).locator('[data-reader-bookmark]')
  await bmBtn.click()
  const bmPop = dialog(page).locator('[data-reader-bookmark-popover]')
  await bmPop.waitFor({ timeout: 5_000 })
  check(
    'Lesezeichen: Knopf markiert Seite 2 und öffnet das Notiz-Popover',
    (await bmBtn.getAttribute('aria-pressed')) === 'true' &&
      (await bmBtn.getAttribute('data-bookmarked')) === 'true' &&
      /Seite 2/.test((await bmPop.textContent()) ?? ''),
  )
  await bmPop.getByLabel('Notiz zum Lesezeichen').fill('Starke Szene im Kampf')
  await bmPop.getByRole('button', { name: 'Fertig' }).click()
  await bmPop.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)

  // Move to page 3 so the saved chapter stand differs from the bookmarked page 2, then close the reader.
  await page.keyboard.press('ArrowRight')
  await dialog(page).getByText('3/3').waitFor({ timeout: 5_000 }).catch(() => undefined)
  await page.waitForTimeout(400)
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })

  const bmSection = page.locator('[data-series-bookmarks]')
  await bmSection.waitFor({ timeout: 5_000 })
  const bmSectionText = (await bmSection.textContent()) ?? ''
  check(
    'Lesezeichen: auf der Serienseite erscheint „Lesezeichen“ mit Kapitel, Seite und Notiz',
    /Kapitel 1/.test(bmSectionText) && /Seite 2/.test(bmSectionText) && /Starke Szene im Kampf/.test(bmSectionText),
    bmSectionText,
  )

  await bmSection.locator('[data-series-bookmark] > button').first().click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  await dialog(page).getByText('2/3').waitFor({ timeout: 5_000 }).catch(() => undefined)
  check(
    'Lesezeichen: Klick auf den Eintrag springt direkt zurück ins Kapitel auf die gemerkte Seite',
    (await dialog(page).getByText('2/3').count()) === 1 && (await bmBtn.getAttribute('data-bookmarked')) === 'true',
  )

  await page.keyboard.press('b')
  await bmPop.waitFor({ timeout: 5_000 })
  check('Lesezeichen: Taste B öffnet das bestehende Lesezeichen samt gespeicherter Notiz', (await bmPop.getByLabel('Notiz zum Lesezeichen').inputValue()) === 'Starke Szene im Kampf')
  await bmPop.getByRole('button', { name: 'Entfernen' }).click()
  await bmPop.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
  check('Lesezeichen: Entfernen löscht die Markierung im Leser', (await bmBtn.getAttribute('aria-pressed')) === 'false' && (await bmBtn.getAttribute('data-bookmarked')) === 'false')
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  check('Lesezeichen: nach dem Entfernen verschwindet der Bereich auf der Serienseite', (await page.locator('[data-series-bookmarks]').count()) === 0)

  // Auto-trim: enable „Ränder abschneiden“ in reader settings and verify [data-reader-trim] + trimmed rendering.
  await page.locator('ol li > button:first-child').first().click()
  await dialog(page).waitFor()
  await loaded(page).first().waitFor({ timeout: 15_000 })
  check('Auto-Randbeschnitt: standardmässig aus', (await dialog(page).getAttribute('data-reader-trim')) === 'off' && (await dialog(page).locator('[data-trimmed="true"]').count()) === 0)
  await dialog(page).locator('[data-reader-settings]').first().click()
  const readerPanel = dialog(page).locator('[data-reader-panel]')
  await readerPanel.waitFor({ timeout: 5_000 })
  const trimSwitch = readerPanel.locator('[data-reader-trim-toggle]').getByRole('switch', { name: 'Ränder abschneiden' })
  await trimSwitch.click()
  await page
    .waitForFunction(
      () =>
        document.querySelector('[data-reader]')?.getAttribute('data-reader-trim') === 'on' &&
        document.querySelectorAll('[data-reader] [data-trimmed="true"]').length >= 1,
      null,
      { timeout: 10_000 },
    )
    .catch(() => undefined)
  const trimDevice = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:leser:geraet') ?? '{}'))
  const trimAttr = await dialog(page).getAttribute('data-reader-trim')
  const trimmedCount = await dialog(page).locator('[data-trimmed="true"]').count()
  check(
    'Auto-Randbeschnitt: Schalter aktiviert [data-reader-trim="on"], speichert auf dem Gerät und beschneidet weisse Scan-Ränder',
    trimAttr === 'on' && (await trimSwitch.getAttribute('aria-checked')) === 'true' && trimDevice.trimMargins === true && trimmedCount >= 1,
    JSON.stringify({ attr: trimAttr, trimmed: trimmedCount, trimMargins: trimDevice.trimMargins }),
  )
  await trimSwitch.click()
  await page.waitForFunction(() => document.querySelector('[data-reader]')?.getAttribute('data-reader-trim') === 'off', null, { timeout: 5_000 }).catch(() => undefined)
  check('Auto-Randbeschnitt: Ausschalten stellt die unbeschnittene Ansicht wieder her', (await dialog(page).getAttribute('data-reader-trim')) === 'off' && (await dialog(page).locator('[data-trimmed="true"]').count()) === 0)
  await page.keyboard.press('Escape')
  await readerPanel.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })

  // Global search: leave Lesen, search for „Solo Leveling“ via [data-open-search] and jump straight to its series page.
  await page.locator('[data-tabrow]').getByRole('button', { name: 'Serien', exact: true }).click()
  await page.waitForFunction(() => location.hash === '#serien', null, { timeout: 10_000 }).catch(() => undefined)
  await page.locator('[data-open-search]').click()
  const palette = page.locator('[data-command-palette][data-open="true"]')
  await palette.waitFor({ timeout: 5_000 })
  await palette.locator('[data-search-input]').fill('Solo Leveling')
  const lesenHit = palette.locator('[data-search-category="lesen"]', { hasText: 'Solo Leveling' }).first()
  await lesenHit.waitFor({ timeout: 10_000 })
  await lesenHit.click()
  await page.waitForFunction(() => location.hash === '#lesen', null, { timeout: 10_000 }).catch(() => undefined)
  await page.locator('main').getByRole('heading', { name: 'Solo Leveling' }).waitFor({ timeout: 10_000 }).catch(() => undefined)
  check(
    'Globale Suche: findet Serie „Solo Leveling“ aus Lesen und öffnet ihre Serienseite direkt',
    page.url().endsWith('#lesen') &&
      (await page.locator('main').getByRole('heading', { name: 'Solo Leveling' }).count()) === 1 &&
      (await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).count()) === 1,
    page.url(),
  )
  await context.close()
}

check('Keine Fehler auf der Seite', errors.length === 0, errors.join('; '))
await browser.close()
finish()
