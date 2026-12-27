// „Lesen“ in 1.3.1: it reads „Sondra/Lesen“ in Drive by itself; „Neue Kapitel suchen“ reads again while the library
// stays, and what came in stands in „Neue Kapitel“; a series recognised as a manhwa opens as a strip; two fingers zoom
// the strip on a phone and the amount is shown; a screenshot in Drive's „Sondra/Dateien/Bilder“ is in the gallery's
// „Screenshots“ on every device.
import { deflateSync } from 'node:zlib'

import { BASE, FOLDER, OUT, check, create as driveCreate, drive as fakeDrive, files as driveFiles, finish, harmless, launch } from './lib.mjs'

/* -- Fixtures ------------------------------------------------------------------------------------------------------ */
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
/** Tall pages, as a manhwa has them. */
const strip = (count) => Array.from({ length: count }, (_, i) => [`${String(i + 1).padStart(3, '0')}.png`, png(300, 1100, colour(i))])

/* -- Drive: Sondra/Lesen/downloads/Toonhaus/Drachenweg, and a screenshot in Sondra/Dateien/Bilder ---------------- */
const folder = (name, parent) => driveCreate({ name, mimeType: FOLDER, parents: [parent] }).id
const sondra = folder('Sondra', 'root')
let at = folder('Lesen', sondra)
for (const name of ['downloads', 'Toonhaus']) at = folder(name, at)
const series = folder('Drachenweg', at)
driveCreate({ name: 'Chapter 1.cbz', mimeType: 'application/octet-stream', parents: [series] }, zip(strip(6)))
const pictures = folder('Bilder', folder('Dateien', sondra))
driveCreate({ name: 'Drachenweg - Kapitel 1 - Seite 2.png', mimeType: 'image/png', parents: [pictures] }, png(320, 200, [30, 120, 80]))
// Copies of the same picture (1.3.3: „von jedem Bild eine Kopie“): the same bytes under another name count once.
const copies = [
  driveCreate({ name: 'Drachenweg - Kapitel 1 - Seite 2 (2).png', mimeType: 'image/png', parents: [pictures] }, png(320, 200, [30, 120, 80])).id,
  driveCreate({ name: 'Kopie vom Drachen.png', mimeType: 'image/png', parents: [pictures] }, png(320, 200, [30, 120, 80])).id,
]

const browser = await launch()
const errors = []

async function open(viewport, extra = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', ...extra })
  await context.route('https://www.googleapis.com/**', fakeDrive)
  await context.addInitScript(() => {
    if (localStorage.getItem('e2e:prepared')) return
    localStorage.setItem('e2e:prepared', '1')
    localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: false, lesen: false }))
    localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  return { context, page }
}

/* -- Reads „Sondra/Lesen“ by itself ------------------------------------------------------------------------------- */
const desk = await open({ width: 1280, height: 900 })
await desk.page.goto(`${BASE}#lesen`)
const panel = desk.page.locator('[role="tabpanel"]')
const tile = panel.getByRole('button', { name: /Drachenweg/ }).first()
await tile.waitFor({ timeout: 20_000 }).catch(() => undefined)
check('„Lesen“ liest „Sondra/Lesen“ in Drive von selbst, ohne Klick', (await tile.count()) === 1)

/* -- „Neue Kapitel suchen“: the library stays, the new chapter is listed ------------------------------------------- */
driveCreate({ name: 'Chapter 2.cbz', mimeType: 'application/octet-stream', parents: [series] }, zip(strip(4)))
await panel.locator('[data-lesen-refresh]').click()
const stayed = await tile.isVisible()
await panel.locator('[data-new-chapters]').getByText('1').waitFor({ timeout: 20_000 }).catch(() => undefined)
check('„Neue Kapitel suchen“: die Bibliothek bleibt stehen, während gelesen wird', stayed)
check('… und das Neue zählt an „Neue Kapitel“', /1/.test(await panel.locator('[data-new-chapters]').innerText()))
await panel.locator('[data-new-chapters]').click()
const list = desk.page.locator('[data-new-chapters-list]')
await list.waitFor({ timeout: 5_000 })
check('„Neue Kapitel“ nennt Serie und Kapitel', /Drachenweg/.test(await list.innerText()) && /Kapitel 2/.test(await list.innerText()), (await list.innerText()).slice(0, 200))
await desk.page.screenshot({ path: `${OUT}neue-kapitel.png` })
await desk.page.keyboard.press('Escape')

/* -- A manhwa opens as a strip ------------------------------------------------------------------------------------ */
await tile.click()
// Each chapter says when it came (1.3.2): from Drive's listing, nothing fetched for it. `textContent`: a row not yet
// drawn (`content-visibility`) has no `innerText` for a frame.
const dated = panel.locator('[data-chapter-date]').first()
await dated.waitFor({ timeout: 10_000 }).catch(() => undefined)
check('Jedes Kapitel sagt, von wann es ist (aus Drive)', (await panel.locator('[data-chapter-date]').count()) === 2 && /hinzugefügt heute/.test((await dated.textContent().catch(() => '')) ?? ''), (await dated.textContent().catch(() => null)) ?? 'kein Datum')
await panel.getByRole('button', { name: /Lesen: Kapitel 1|Weiterlesen/ }).first().click({ timeout: 10_000 })
const reader = desk.page.locator('[data-reader]')
await reader.waitFor({ timeout: 10_000 })
await desk.page.waitForTimeout(1500)
const kinds = await desk.page.evaluate(() => localStorage.getItem('sondra:lesen:arten-erkannt') ?? '')
check('Eine Serie mit hohen Seiten wird als Manhwa erkannt', /manhwa/.test(kinds), kinds)
check('… und liest sich als Streifen, ohne dass etwas eingestellt wurde', (await reader.getAttribute('data-mode')) === 'strip', await reader.getAttribute('data-mode'))
await desk.context.close()

/* -- Two fingers zoom the strip on a phone, and say how much ------------------------------------------------------- */
const phone = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true })
await phone.page.goto(`${BASE}#lesen`)
const phonePanel = phone.page.locator('[role="tabpanel"]')
await phonePanel.getByRole('button', { name: /Drachenweg/ }).first().click({ timeout: 20_000 })
await phonePanel.getByRole('button', { name: /Lesen: Kapitel|Weiterlesen/ }).first().click({ timeout: 10_000 })
await phone.page.locator('[data-reader]').waitFor({ timeout: 10_000 })
await phone.page.waitForTimeout(1200)
const cdp = await phone.context.newCDPSession(phone.page)
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
// Which place of which page is under a point of the screen — to see that it stays under the fingers.
const placeAt = (x, y) =>
  phone.page.evaluate(
    ([px, py]) => {
      const page = [...document.querySelectorAll('[data-reader] [data-page]')].find((node) => {
        const r = node.getBoundingClientRect()
        return r.top <= py && r.bottom >= py
      })
      if (!page) return null
      const r = page.getBoundingClientRect()
      return { page: page.getAttribute('data-page'), fx: (px - r.left) / r.width, fy: (py - r.top) / r.height }
    },
    [x, y],
  )
const whereIs = (place) =>
  phone.page.evaluate((p) => {
    const r = document.querySelector(`[data-reader] [data-page="${p.page}"]`).getBoundingClientRect()
    return { x: r.left + p.fx * r.width, y: r.top + p.fy * r.height }
  }, place)
const barsBefore = await phone.page.locator('[data-reader] [data-page-slider]').count()
const under = await placeAt(195, 420)
await touch('touchStart', [
  [175, 420],
  [215, 420],
])
for (let step = 1; step <= 8; step += 1)
  await touch('touchMove', [
    [175 - step * 12, 420],
    [215 + step * 12, 420],
  ])
// Mid-gesture the picture is already larger — it follows the fingers, nothing waits for the end.
const midScale = await phone.page.locator('[data-reader] .overflow-auto > div').first().evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).a)
check('Während die Finger auseinandergehen, wächst das Bild schon mit (kein Warten auf das Ende)', midScale > 1.5, String(midScale))
await touch('touchEnd', [])
const shown = phone.page.locator('[data-zoom-shown]')
await shown.waitFor({ timeout: 3_000 }).catch(() => undefined)
const said = (await shown.count()) ? await shown.innerText() : ''
check('Zwei Finger zoomen den Streifen, und die Anzeige sagt wie weit', /\d+\s*%/.test(said) && Number(said.match(/(\d+)/)?.[1]) > 120, said)
await phone.page.waitForTimeout(500)
const after = under ? await whereIs(under) : null
check('Was zwischen den Fingern lag, liegt danach noch dort (höchstens 30 px daneben)', after !== null && Math.abs(after.x - 195) < 30 && Math.abs(after.y - 420) < 30, JSON.stringify({ under, after }))
check('Das Zoomen blendet die Leisten nicht aus und ein', (await phone.page.locator('[data-reader] [data-page-slider]').count()) === barsBefore)
const widthAfter = await phone.page.locator('[data-reader] .overflow-auto > div').first().evaluate((node) => ({ w: node.getBoundingClientRect().width, t: getComputedStyle(node).transform }))
check('Danach trägt die Spalte die Grösse selbst (kein Transform bleibt hängen)', widthAfter.w > 390 * 1.5 && (widthAfter.t === 'none' || widthAfter.t === ''), JSON.stringify(widthAfter))
await phone.page.screenshot({ path: `${OUT}pinch.png` })

// Past 400 % the fingers still pull a little, and the picture springs back on letting go.
await touch('touchStart', [
  [185, 420],
  [205, 420],
])
for (let step = 1; step <= 10; step += 1)
  await touch('touchMove', [
    [185 - step * 17, 420],
    [205 + step * 17, 420],
  ])
await touch('touchEnd', [])
await phone.page.waitForTimeout(600)
const capped = Number((await shown.innerText().catch(() => '')).match(/(\d+)/)?.[1] ?? 0)
check('Über 400 % hinaus gezogen, federt es auf 400 % zurück', capped === 400, String(capped))

// Pages: two fingers zoom and move together; the page does not turn, and two taps go back to 100 %.
await phone.page.locator('[data-reader]').getByRole('button', { name: 'Leseeinstellungen' }).first().click()
await phone.page.locator('[data-reader]').getByRole('radio', { name: 'Seite', exact: true }).click()
await phone.page.keyboard.press('Escape')
await phone.page.waitForTimeout(600)
const pageNow = () => phone.page.locator('[data-reader] [data-page-slider]').first().getAttribute('aria-valuenow').catch(() => null)
const pageBefore = await pageNow()
const layer = phone.page.locator('[data-reader] div[style*="touch-action: none"] > div').first()
await touch('touchStart', [
  [170, 420],
  [220, 420],
])
for (let step = 1; step <= 8; step += 1)
  await touch('touchMove', [
    [170 - step * 10, 420 + step * 6],
    [220 + step * 10, 420 + step * 6],
  ])
await touch('touchEnd', [])
await phone.page.waitForTimeout(500)
const m = await layer.evaluate((node) => {
  const d = new DOMMatrix(getComputedStyle(node).transform)
  return { a: d.a, f: d.f }
})
check('Seite: zwei Finger vergrössern und ziehen das Bild mit (es folgt der Mitte der Finger)', m.a > 1.8 && m.f > 10, JSON.stringify(m))
check('Seite: das Zoomen blättert nicht um', (await pageNow()) === pageBefore, `${pageBefore} → ${await pageNow()}`)
await touch('touchStart', [[195, 420]])
await touch('touchEnd', [])
await phone.page.waitForTimeout(80)
await touch('touchStart', [[195, 420]])
await touch('touchEnd', [])
await phone.page.waitForTimeout(500)
const back = await layer.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).a)
check('Seite: zweimal tippen geht auf 100 % zurück', Math.abs(back - 1) < 0.01, String(back))

// 1.3.5 („smoother und flüssiger“): a finger turns the page — the page follows it, goes past a fifth of the width, and
// springs back from a short pull.
await phone.page.waitForTimeout(400)
const turnFrom = Number(await pageNow())
const swipeTo = async (from, to, end = true, pause = 0) => {
  await touch('touchStart', [[from, 430]])
  for (let step = 1; step <= 6; step += 1) {
    await touch('touchMove', [[from + ((to - from) * step) / 6, 430 + step]])
    if (pause) await phone.page.waitForTimeout(pause)
  }
  if (end) await touch('touchEnd', [])
}
// Slowly, as a finger that only looks: not thrown, and less than a fifth of the width.
await swipeTo(300, 240, false, 40)
const following = await layer.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).e)
check('Seite: beim Wischen folgt die Seite dem Finger', following < -40, String(following))
await touch('touchEnd', [])
await phone.page.waitForTimeout(500)
check('… ein kurzer Zug blättert nicht, die Seite federt zurück', Number(await pageNow()) === turnFrom && Math.abs(await layer.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).e)) < 1, `${turnFrom} → ${await pageNow()}`)
await swipeTo(330, 60)
await phone.page.waitForTimeout(230)
const coming = await layer.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).e)
await phone.page.waitForTimeout(600)
check('Seite: nach links gewischt kommt die nächste Seite', Number(await pageNow()) === turnFrom + 1, `${turnFrom} → ${await pageNow()}`)
check('… und gleitet von rechts herein', coming > 1, String(coming))
await swipeTo(60, 330)
await phone.page.waitForTimeout(700)
check('Seite: nach rechts gewischt geht es zurück', Number(await pageNow()) === turnFrom, `${turnFrom} → ${await pageNow()}`)
// Nothing may stay: a slow machine still slides after 700 ms, so it gets two seconds more — a page that hangs does not come back.
const offBy = () => layer.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).e)
for (let i = 0; i < 20 && Math.abs(await offBy()) >= 1; i += 1) await phone.page.waitForTimeout(100)
const off = await offBy()
check('Nach dem Wischen hängt kein Versatz an der Seite', Math.abs(off) < 1, String(off))
await phone.context.close()

/* -- The gallery shows the screenshots in Drive -------------------------------------------------------------------- */
const other = await open({ width: 1280, height: 900 })
await other.page.goto(`${BASE}#galerie`)
const gallery = other.page.locator('[role="tabpanel"]')
await gallery.getByText('Drachenweg - Kapitel 1 - Seite 2', { exact: false }).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
// The picture's bytes come from Drive when its tile is in view — a moment after its name.
await gallery.locator('img').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
check('Ein Bildschirmfoto in „Sondra/Dateien/Bilder“ steht in „Screenshots“ auch auf diesem Gerät', (await gallery.locator('img').count()) > 0 && (await gallery.getByText('Drachenweg - Kapitel 1 - Seite 2', { exact: false }).count()) > 0)
const tiles = await gallery.getByRole('button', { name: /Drachen/ }).count()
check('Kopien desselben Bildes in Drive stehen nur einmal in „Screenshots“', (await gallery.getByText(/Kopie vom Drachen|Seite 2 \(2\)/).count()) === 0, String(tiles))
check('… und die Kopien gehen in Drives Papierkorb, das Original bleibt', copies.every((id) => driveFiles.get(id)?.trashed) && [...driveFiles.values()].some((file) => file.name === 'Drachenweg - Kapitel 1 - Seite 2.png' && !file.trashed))
await other.page.reload()
await gallery.getByText('Drachenweg - Kapitel 1 - Seite 2', { exact: false }).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
await other.page.waitForTimeout(1500)
check('Nach dem Neuladen bleibt es bei einem Bild', (await gallery.getByText(/Kopie vom Drachen|Seite 2 \(2\)/).count()) === 0)
await other.page.screenshot({ path: `${OUT}galerie-drive.png` })
await other.context.close()

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
void driveFiles
