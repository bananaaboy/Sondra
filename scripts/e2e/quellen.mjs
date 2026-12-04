// „Quellen“ in „Lesen“, as the Android app shows it — with a stand-in for the app (`SondraNative`):
// nothing built in, a store added by its address with its key shown first, an extension installed,
// a source's titles, a title's chapters downloaded with progress, and the library reading what lies
// on the phone (`/__app/mihon/…` with Range, served here). An app before 1.2.12 answers `rejected`:
// the page says to update. On the website without the app there is no „Quellen“ at all.
// The real extension on a real Android is android/launch-check.sh (QuellenProbe).
import { deflateSync } from 'node:zlib'

import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

/* -- A real PNG and a real CBZ ---------------------------------------------------------------------- */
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
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const raw = Buffer.concat(Array.from({ length: h }, () => row))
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
const CBZ = zip(Array.from({ length: 4 }, (_, i) => [`${String(i + 1).padStart(3, '0')}.png`, png(300, 450, [60 + i * 40, 90, 140])]))
const COVER = png(200, 300, [30, 110, 90])
const KEY = '9add655a78e96c4ec7a53ef89dccb557cb5d767489fac5e785d671a5a75d4da2'

/* -- The stand-in for the app ----------------------------------------------------------------------- */
function bridge({ key, cbzSize, old }) {
  const send = (data) => setTimeout(() => window.SondraNative.onmessage?.({ data: JSON.stringify(data) }), 5)
  const state = { stores: [], installed: [], kept: [], jobs: [], asked: [] }
  window.__quellen = state
  const offers = [
    { name: 'Beispielquelle', pkg: 'ext.de.beispiel', lang: 'de', nsfw: false },
    { name: 'Example Source', pkg: 'ext.en.example', lang: 'en', nsfw: false },
    { name: 'Erwachsene Quelle', pkg: 'ext.de.adult', lang: 'de', nsfw: true },
  ].map((o) => ({ ...o, icon: '', version: '1.4.2', versionCode: 2, supported: true, installed: null, sources: [{ name: o.name, lang: o.lang }] }))
  const store = { indexUrl: 'https://store.example/index.min.json', name: 'Beispiel-Store', badge: '', signingKey: key, website: 'https://store.example' }
  const chapters = [1, 2, 3].map((n) => ({ url: `/c/${n}`, name: `Kapitel ${n}`, scanlator: 'Gruppe', number: n, date: Date.UTC(2026, 10, n), kept: false }))
  const manga = (n) => ({ url: `/m/${n}`, title: n === 1 ? 'Sternenpfad' : `Titel ${n}`, thumbnail: `https://img.example/${n}.png` })
  const handle = (m) => {
    state.asked.push(m.action)
    switch (m.action) {
      case 'status':
        return { ok: true, stores: state.stores, installed: state.installed, broken: {}, jobs: state.jobs }
      case 'inspect':
        return m.url.startsWith('https://') ? { ok: true, store, count: offers.length, nsfw: 1 } : { ok: false, error: 'not-https' }
      case 'add-store':
        if (m.key !== store.signingKey) return { ok: false, error: 'key-changed' }
        state.stores = [store]
        return { ok: true, store }
      case 'catalogue':
        return { ok: true, extensions: offers.map((o) => ({ ...o, installed: state.installed.find((i) => i.pkg === o.pkg)?.versionCode ?? null })) }
      case 'install': {
        const o = offers.find((x) => x.pkg === m.pkg)
        const ext = { pkg: o.pkg, name: o.name, version: o.version, versionCode: o.versionCode, lang: o.lang, nsfw: o.nsfw, sources: [{ id: '1234567890123456789', name: o.name, lang: o.lang, latest: true, browsable: true }] }
        state.installed.push(ext)
        return { ok: true, extension: ext }
      }
      case 'browse':
        return { ok: true, mangas: (m.query ? [1] : [1, 2, 3]).map(manga), hasNext: false }
      case 'manga':
        return { ok: true, manga: { ...manga(1), author: 'A. Autorin', description: 'Eine Geschichte.', genre: 'Abenteuer' }, chapters: chapters.map((c) => ({ ...c, kept: state.kept.some((k) => k.path.endsWith(`${c.name}.cbz`)) })) }
      case 'download': {
        const list = m.chapters
        list.forEach((c, i) => {
          const job = { id: `j${state.jobs.length + 1}`, source: m.source, title: m.title, chapter: c.name, url: c.url, state: 'queued', page: 0, pages: 0, error: null, where: null }
          state.jobs.push(job)
          // As the app: each chapter is announced when it joins the queue.
          send({ event: 'quellen-job', job: { ...job } })
          const base = 400 + i * 700
          setTimeout(() => send({ event: 'quellen-job', job: { ...job, state: 'running', page: 2, pages: 4 } }), base)
          setTimeout(() => {
            const dir = `Beispielquelle (DE)/${m.title}`
            state.kept.push({ path: `${dir}/${c.name}.cbz`, size: cbzSize, at: Date.now() })
            if (!state.kept.some((k) => k.path === `${dir}/cover.jpg`)) state.kept.push({ path: `${dir}/cover.jpg`, size: 10, at: Date.now() })
            Object.assign(job, { state: 'done', page: 4, pages: 4, where: `Sondra/Mihon/downloads/${dir}/${c.name}.cbz` })
            send({ event: 'quellen-job', job: { ...job } })
          }, base + 500)
        })
        return { ok: true, added: list.length }
      }
      case 'download-cancel':
        return { ok: true }
      case 'kept':
        return { ok: true, files: state.kept }
      default:
        return { ok: false, error: 'source' }
    }
  }
  window.SondraNative = {
    onmessage: null,
    postMessage(raw) {
      const m = JSON.parse(raw)
      const reply = (answer) => send({ id: m.id, answer })
      if (m.type === 'quellen') reply(old ? { ok: false, error: 'rejected' } : handle(m))
      else if (m.type === 'opened') reply([])
      else reply({ ok: false, error: 'rejected' })
    },
  }
}

const browser = await launch()
const errors = []
const setUp = async (options) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await context.addInitScript(bridge, { key: KEY, cbzSize: CBZ.length, ...options })
  const ranges = []
  await context.route('**/__app/quellen/bild**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: COVER }))
  await context.route('**/__app/mihon/**', (route) => {
    const url = decodeURIComponent(new URL(route.request().url()).pathname)
    if (url.endsWith('cover.jpg')) return route.fulfill({ status: 200, contentType: 'image/png', body: COVER })
    const range = route.request().headers().range
    const match = range && /bytes=(\d+)-(\d+)/.exec(range)
    if (!match) return route.fulfill({ status: 200, contentType: 'application/zip', body: CBZ })
    ranges.push(range)
    const [start, end] = [Number(match[1]), Math.min(Number(match[2]), CBZ.length - 1)]
    return route.fulfill({
      status: 206,
      contentType: 'application/zip',
      headers: { 'Content-Range': `bytes ${start}-${end}/${CBZ.length}` },
      body: CBZ.subarray(start, end + 1),
    })
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  return { context, page, ranges }
}

/* -- The app, from nothing to a chapter read ------------------------------------------------------- */
{
  const { context, page, ranges } = await setUp({ old: false })
  await page.goto(`${BASE}#lesen`)
  const panel = page.locator('[role="tabpanel"]')
  const switcher = panel.locator('[data-lesen-switch]')
  await switcher.waitFor({ timeout: 15_000 })
  check('In der App: „Bibliothek“ und „Quellen“ über „Lesen“', (await switcher.getByRole('button').allInnerTexts()).join('|') === 'Bibliothek|Quellen')
  await switcher.getByRole('button', { name: 'Quellen' }).click()
  await panel.getByText('Noch kein Store').waitFor({ timeout: 10_000 })
  check('Nichts eingebaut: ohne Store steht nur das Feld für eine Adresse', (await panel.locator('[data-offer]').count()) === 0)
  await page.screenshot({ path: `${OUT}quellen-leer.png` })

  const field = panel.getByRole('textbox', { name: 'Adresse des Stores' })
  await field.fill('https://store.example')
  await panel.getByRole('button', { name: 'Prüfen' }).click()
  const trust = panel.locator('[data-store-trust]')
  await trust.waitFor({ timeout: 5_000 })
  const shownKey = (await trust.locator('[data-store-key]').innerText()).replace(/\s/g, '')
  check('Vor dem Vertrauen steht der Schlüssel des Stores, ganz', shownKey === KEY, shownKey)
  check('… in Courier (was die Maschine eingetragen hat)', (await trust.locator('[data-store-key]').evaluate((el) => getComputedStyle(el).fontFamily)).includes('Courier'))
  check('Gesagt wird, dass Erweiterungen mit Sondras Rechten laufen', await trust.getByText(/mit denselben Rechten wie Sondra/).isVisible())
  check('Noch nichts hinzugefügt, solange nicht bestätigt', !(await page.evaluate(() => window.__quellen.asked.includes('add-store'))))
  await page.screenshot({ path: `${OUT}quellen-vertrauen.png` })
  await trust.getByRole('button', { name: 'Vertrauen und hinzufügen' }).click()

  const offer = (pkg) => panel.locator(`[data-offer="${pkg}"]`)
  await offer('ext.de.beispiel').waitFor({ timeout: 5_000 })
  check('Der Katalog beginnt auf Deutsch', (await offer('ext.en.example').count()) === 0)
  check('Erweiterungen für Erwachsene sind zuerst verborgen', (await offer('ext.de.adult').count()) === 0)
  check('Der Satz „nicht lokal“ steht auf panel-cool', await panel.getByText(/Quellen holen Titel und Seiten direkt/).evaluate((el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'))
  await offer('ext.de.beispiel').getByRole('button', { name: 'Installieren' }).click()
  await panel.getByRole('heading', { name: 'Ihre Quellen' }).waitFor({ timeout: 5_000 })
  check('Installiert: die Quelle steht unter „Ihre Quellen“', await panel.getByRole('button', { name: /Beispielquelle/ }).first().isVisible())
  check('… und im Katalog steht „Entfernen“', await offer('ext.de.beispiel').getByRole('button', { name: 'Entfernen' }).isVisible())
  await page.screenshot({ path: `${OUT}quellen-katalog.png` })

  await panel.getByRole('button', { name: /^Beispielquelle/ }).first().click()
  await panel.locator('[data-manga="Sternenpfad"]').waitFor({ timeout: 5_000 })
  check('Die Quelle zeigt ihre Titel mit Bild', (await panel.locator('[data-manga] img').count()) === 3)
  await page.waitForFunction(() => [...document.querySelectorAll('[data-manga] img')].every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 5_000 }).catch(() => undefined)
  check('Die Bilder kommen über die App (/__app/quellen/bild)', await page.evaluate(() => [...document.querySelectorAll('[data-manga] img')].every((img) => img.naturalWidth > 0 && img.src.includes('/__app/quellen/bild'))))
  await page.screenshot({ path: `${OUT}quellen-titel.png` })
  await panel.locator('[data-manga="Sternenpfad"]').click()
  await panel.locator('[data-chapter="Kapitel 1"]').waitFor({ timeout: 5_000 })
  check('Der Titel nennt seine Kapitel', (await panel.locator('[data-chapter]').count()) === 3)
  await panel.getByRole('button', { name: 'Alle laden (3)' }).click()
  const jobs = page.locator('[data-quellen-jobs]')
  await jobs.getByText(/Lädt \d Kapitel/).waitFor({ timeout: 3_000 })
  check('Unten steht, was lädt', await jobs.isVisible())
  await page.screenshot({ path: `${OUT}quellen-laden.png` })
  await jobs.getByRole('button', { name: 'In „Lesen“ öffnen' }).waitFor({ timeout: 8_000 })
  check('Fertig: alle drei Kapitel stehen als „Auf dem Handy“', (await panel.getByText('✓ Auf dem Handy').count()) === 3)
  check('Die Kapitel gingen der Reihe nach an die App', (await page.evaluate(() => window.__quellen.jobs.map((j) => j.chapter).join(','))) === 'Kapitel 1,Kapitel 2,Kapitel 3')

  await jobs.getByRole('button', { name: 'In „Lesen“ öffnen' }).click()
  await panel.getByText('Auf diesem Handy, aus „Quellen“').waitFor({ timeout: 8_000 })
  check('Die Bibliothek liest, was auf dem Handy liegt', await panel.getByText('Sternenpfad').first().isVisible())
  await page.screenshot({ path: `${OUT}quellen-bibliothek.png` })
  await page.locator('main div.group:has(> button.rounded-card)', { hasText: 'Sternenpfad' }).first().locator('button.rounded-card').click()
  await page.getByRole('button', { name: 'Lesen: Kapitel 1' }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.complete && img.naturalWidth === 300), null, { timeout: 10_000 }).catch(() => undefined)
  check('Ein Kapitel vom Handy öffnet im Leser', await page.evaluate(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.naturalWidth === 300)))
  check('Das CBZ wurde mit Range gelesen, nicht ganz geholt', ranges.length > 0, ranges.slice(0, 3).join(' '))
  await page.screenshot({ path: `${OUT}quellen-leser.png` })
  await page.keyboard.press('Escape')

  // On a phone: nothing runs over the edge.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${BASE}#lesen`)
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  await panel.getByRole('heading', { name: 'Ihre Quellen' }).waitFor({ timeout: 8_000 })
  await page.waitForTimeout(400)
  check('Handy: nichts läuft über den Rand', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await page.screenshot({ path: `${OUT}quellen-handy.png` })
  await context.close()
}

/* -- An app before 1.2.12: says to update ------------------------------------------------------------ */
{
  const { context, page } = await setUp({ old: true })
  await page.goto(`${BASE}#lesen`)
  const panel = page.locator('[role="tabpanel"]')
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  await panel.getByText(/kennt Quellen noch nicht/).waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Eine ältere App: die Seite sagt, dass Sondra aktualisiert werden muss', await panel.getByText(/kennt Quellen noch nicht/).isVisible())
  await context.close()
}

/* -- The website without the app: no „Quellen“ ---------------------------------------------------- */
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  await page.goto(`${BASE}#lesen`)
  await page.locator('[role="tabpanel"]').getByRole('heading', { name: 'Lesen' }).waitFor({ timeout: 15_000 })
  check('Auf der Website: kein Umschalter, keine Quellen', (await page.locator('[data-lesen-switch]').count()) === 0)
  await context.close()
}

check('Keine Fehler auf der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
