/**
 * An installed Sondra that is updated: is everything still there, and does nothing readable stay behind?
 *
 *   node scripts/desktop-update-test.mjs vorher  <Sondra.exe of the version before> <data folder>
 *   node scripts/desktop-update-test.mjs nachher <Sondra.exe of this version>       <data folder>
 *
 * Between the two the workflow runs the new setup over the old installation, which is what the app's own updater does.
 * „vorher“ uses the published version the way a person would — a series, a file in the session, a picture, a sign-in —
 * and lays down the settings files as that version wrote them. „nachher“ opens the new one on the same data, asks for
 * all of it, and then reads the files of the data folder themselves (`e2e/disk.mjs`).
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { chromium } from 'playwright-core'

import { wordsOnDisk } from './e2e/disk.mjs'

const [part, executable, data] = process.argv.slice(2)
if (!['vorher', 'nachher'].includes(part) || !executable || !data) {
  console.error('Aufruf: node scripts/desktop-update-test.mjs vorher|nachher <Pfad zur App> <Datenordner>')
  process.exit(2)
}
const PORT = 9334
/** What a person would not want lying about readable, each word in one place only. */
const WORDS = { 'Lange Reise': 'Lesestände', Frieren: 'Merkliste', Urlaubsfilm: 'Sitzung', 'Mein Bild': 'Galerie', 'geheimes-token-comick': 'Anmeldung', 'handy-kanal-geheim': 'Meldungen aufs Handy', 'nas.example.test': 'WebDAV' }
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let failed = 0
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed += 1
}

/** Opens the app, hands over its window, and closes it the way the X does — so that the browser writes what it holds. */
async function using(work) {
  const app = spawn(executable, [`--remote-debugging-port=${PORT}`, '--no-sandbox'], { stdio: 'ignore', env: { ...process.env, SONDRA_SMOKE: '', SONDRA_ASK: 'no', SONDRA_UPDATES: 'off' } })
  const gone = new Promise((resolve) => app.once('exit', resolve))
  let browser
  try {
    for (let i = 0; ; i += 1) {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null)
      if (browser) break
      if (i === 120) throw new Error('Die App hat keinen DevTools-Port geöffnet.')
      await wait(500)
    }
    let page
    for (let i = 0; !page && i < 160; i += 1) {
      const pages = browser.contexts().flatMap((context) => context.pages())
      page = pages.find((one) => one.url().startsWith('http://127.0.0.1'))
      if (page) break
      await wait(250)
      // Connected in the very moment the window came to be, a connection can miss it for good (seen on Windows on Arm,
      // while the app's own log said „Geladen“): every five seconds a new one looks again.
      if (i % 20 === 19) {
        console.log(`Noch kein Fenster, neu verbunden: ${pages.map((one) => one.url() || '(leer)').join(', ') || 'keine Seiten'}`)
        await browser.close().catch(() => undefined)
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)
      }
    }
    if (!page) throw new Error('Kein Fenster mit Sondra.')
    await page.locator('[role="tabpanel"]:visible').first().waitFor({ timeout: 60_000 })
    await work(page)
    await wait(1500)
    await page.evaluate(() => void setTimeout(() => window.close(), 100)).catch(() => undefined)
  } finally {
    const closed = await Promise.race([gone.then(() => true), wait(20_000).then(() => false)])
    if (!closed) app.kill()
    await browser?.close().catch(() => undefined)
    await gone
    await wait(1000)
  }
}
const panel = (page) => page.locator('[role="tabpanel"]:visible')
const go = async (page, part) => {
  await page.evaluate((hash) => void (location.hash = hash), part)
  await wait(1500)
}
const version = (page) => page.evaluate(() => document.body.innerText.match(/\b1\.\d+\.\d+\b/)?.[0] ?? '?')

if (part === 'vorher') {
  await using(async (page) => {
    console.log(`Davor: Sondra ${await version(page)}`)
    // A shelf of more than 64 KB at one go, first of all: the browser lays that down where it never tidies by itself
    // (`desktop/storage.mjs`). Written a few seconds later, and out of its memory with the next value.
    await page.evaluate(() => localStorage.setItem('sondra:lesen:stand', JSON.stringify(Object.fromEntries(Array.from({ length: 1400 }, (_, i) => [`Lange Reise|kapitel ${i + 1}`, { page: 9, total: 10, at: 1, mt: 1_790_000_000_000 + i }])))))
    await wait(8000)
    await go(page, 'merkliste')
    await panel(page).getByRole('button', { name: 'Eine Serie eintippen' }).or(panel(page).getByRole('button', { name: 'Serie hinzufügen' })).first().click()
    await page.locator('dialog[open] input').first().fill('Frieren')
    await page.keyboard.press('Enter')
    await panel(page).getByText('Frieren').first().waitFor({ timeout: 20_000 })
    await go(page, '')
    await page.locator('input[type=file]').first().setInputFiles({ name: 'Urlaubsfilm.txt', mimeType: 'text/plain', buffer: Buffer.from('Urlaubsfilm, Zeile 1') })
    await wait(3000)
    await go(page, 'galerie')
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64')
    await panel(page).locator('input[type=file][accept*="image"]').first().setInputFiles({ name: 'Mein Bild.png', mimeType: 'image/png', buffer: Buffer.concat([png, Buffer.from('Mein Bild')]) })
    await wait(4000)
    await page.evaluate(() => localStorage.setItem('sondra:comick', JSON.stringify({ access: 'geheimes-token-comick', refresh: 'geheimes-token-comick', expiresAt: Date.now() + 3600_000 })))
    // Chromium writes `localStorage` down every few seconds.
    await wait(8000)
  })
  // As 1.3.12 wrote them (`push.mjs`, `webdav.mjs`).
  fs.writeFileSync(path.join(data, 'push.json'), JSON.stringify({ service: 'ntfy', ntfyServer: 'https://ntfy.example.test', ntfyTopic: 'handy-kanal-geheim' }))
  fs.writeFileSync(path.join(data, 'webdav.json'), JSON.stringify({ url: 'https://nas.example.test/dav', username: 'ich', basePath: 'Filme' }))
  const lying = wordsOnDisk(data, Object.keys(WORDS))
  for (const [word, what] of Object.entries(WORDS)) check(`${what}: liegt da, lesbar`, lying.some((entry) => entry.endsWith(`: ${word}`)))
} else {
  await using(async (page) => {
    console.log(`Danach: Sondra ${await version(page)}`)
    const own = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
    check('Es läuft diese Fassung', (await version(page)) === own)
    await go(page, 'merkliste')
    check('Die Merkliste ist da', await panel(page).getByText('Frieren').first().waitFor({ timeout: 20_000 }).then(() => true, () => false))
    await go(page, 'galerie')
    check('Die Galerie zeigt ihr Bild', await panel(page).locator('img').first().waitFor({ timeout: 20_000 }).then(() => true, () => false))
    await go(page, '')
    const again = page.getByRole('button', { name: 'Wiederherstellen' }).first()
    await again.click({ timeout: 20_000 }).catch(() => undefined)
    await wait(2000)
    check('Die letzte Sitzung lässt sich wiederherstellen', (await page.getByText('Urlaubsfilm').count()) > 0)
    check('Angemeldet bleibt, wer es war', await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:comick') ?? 'null')?.access === 'geheimes-token-comick'))
    const push = await page.evaluate(() => window.sondraApp.push('status'))
    check('Meldungen aufs Handy sind eingerichtet wie zuvor', JSON.stringify(push).includes('handy-kanal-geheim'))
    const webdav = await page.evaluate(() => window.sondraApp.webdav('status'))
    check('Der WebDAV-Ordner auch', JSON.stringify(webdav).includes('nas.example.test'))
    // Six seconds after the start the rest is sealed, then the old bytes go (`src/lib/sweep.ts`); the browser takes up to
    // ten more before it deletes a picture's old file.
    await wait(22_000)
  })
  // Without a store of the system's own (a Linux without a keyring, where this can be tried out) the app keeps its
  // small files readable; on Windows there is always one.
  const inFiles = () => wordsOnDisk(data, Object.keys(WORDS)).filter((entry) => process.platform === 'win32' || !/^(push|webdav)\.json/.test(entry))
  const rest = inFiles().filter((entry) => !entry.startsWith('Local Storage'))
  check('In den Dateien der App steht nichts mehr lesbar', rest.length === 0, rest.join(' · ').slice(0, 600))
  // The app has the small storage written anew at the first start (`desktop/storage.mjs`).
  check('Auch im kleinen Speicher nicht', inFiles().length === 0, inFiles().join(' · ').slice(0, 600))
  await using(async (page) => {
    check('Beim nächsten Start ist alles noch da', await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:comick') ?? 'null')?.access === 'geheimes-token-comick' && Object.keys(JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}').s?.['Lange Reise'] ?? JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}')).length >= 1400))
    // The values the app held meanwhile go once the browser has written them down.
    await wait(22_000)
    check('… und was die App dafür aufhob, ist weg', !fs.existsSync(path.join(data, 'speicher-umzug.json')) && fs.existsSync(path.join(data, 'speicher-neu-geschrieben')))
  })
  check('… und weiter nichts Lesbares', inFiles().length === 0, inFiles().join(' · ').slice(0, 600))
}
console.log(failed ? `${failed} gescheitert` : 'Alles grün.')
process.exit(failed ? 1 : 0)
