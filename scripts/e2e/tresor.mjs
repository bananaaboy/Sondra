// The Tresor (1.3.10, `src/lib/tresor.ts`): files put in lie encrypted in IndexedDB — name and bytes —, a film plays
// out of it by ranges through the service worker, a picture opens, a file comes out byte for byte, locking closes it
// at once (also in the player), and forgetting the secret deletes it.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { BASE, OUT, check, finish, harmless, launch, sha } from './lib.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const film = fs.readFileSync(path.join(here, 'film.webm'))
const PIN = '482916'
const browser = await launch()
const errors = []
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
// The dialog „save as“ belongs to the system; without it Sondra saves as a download, as Firefox and Safari do.
await context.addInitScript(() => delete window.showSaveFilePicker)
const page = await context.newPage()
page.on('pageerror', (e) => harmless(e) || errors.push(String(e)))
const panel = page.locator('[role="tabpanel"]')
const go = (hash) => page.evaluate((h) => (location.hash = h), hash)

/* -- Without a lock there is nothing to encrypt for ---------------------------------------------------------------- */
await page.goto(`${BASE}#tresor`)
await panel.getByRole('button', { name: 'Sperre einrichten …' }).click()
const sheet = page.locator('[data-settings]')
await sheet.getByRole('button', { name: 'PIN festlegen' }).click()
check('Ohne Sperre führt der Tresor zur Einstellung', true)
await page.keyboard.type(PIN)
await page.keyboard.press('Enter')
await sheet.getByText('PIN wiederholen').waitFor()
await page.keyboard.type(PIN)
await sheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
await page.keyboard.press('Escape')

/* -- Put in ---------------------------------------------------------------------------------------------------------- */
if (await panel.locator('[data-private-entry], [data-sperre]').count()) await page.keyboard.type(PIN)
await panel.locator('[data-safe]').waitFor({ timeout: 10_000 })
check('Der Tresor ist offen und leer', (await panel.locator('[data-safe-files]').count()) === 0)
// A picture with recognisable bytes, a film over several pieces (1 MB each) of real content, and a plain file.
const picture = await page.evaluate(async () => {
  const canvas = new OffscreenCanvas(320, 200)
  const g = canvas.getContext('2d')
  g.fillStyle = '#3a6'
  g.fillRect(0, 0, 320, 200)
  return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())]
})
const notes = Buffer.concat([Buffer.from('GEHEIMERTEXT'), Buffer.alloc(2_500_000, 'x'), Buffer.from('ENDE')])
await panel.locator('input[type="file"]').setInputFiles([
  { name: 'Geheimer Film.webm', mimeType: 'video/webm', buffer: film },
  { name: 'Geheimes Bild.png', mimeType: 'image/png', buffer: Buffer.from(picture) },
  { name: 'Steuern.txt', mimeType: 'text/plain', buffer: notes },
])
await page.waitForFunction(() => document.querySelectorAll('[data-safe-files] > li').length === 3, null, { timeout: 20_000 })
check('Drei Dateien liegen darin', true)
await page.screenshot({ path: `${OUT}tresor.png` })

const rawSafe = () =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open('sondra-tresor')
        request.onsuccess = async () => {
          const db = request.result
          const decoder = new TextDecoder('latin1')
          const out = []
          let pieces = 0
          for (const store of db.objectStoreNames) {
            const rows = await new Promise((done) => (db.transaction(store).objectStore(store).getAll().onsuccess = (e) => done(e.target.result)))
            if (store === 'pieces') pieces = rows.length
            const walk = (value) => {
              if (value instanceof ArrayBuffer) out.push(decoder.decode(value))
              else if (ArrayBuffer.isView(value)) out.push(decoder.decode(value))
              else if (value && typeof value === 'object') Object.values(value).forEach(walk)
              else out.push(String(value))
            }
            rows.forEach(walk)
          }
          db.close()
          resolve({ text: out.join('|'), pieces })
        }
      }),
  )
const raw = await rawSafe()
// Long enough that chance does not write it: three letters turn up by themselves in millions of random bytes.
const found = /Geheim|Steuern|GEHEIMERTEXT|xxxxxxxx|\x89PNG\r\n|image\/png|video\/webm/.exec(raw.text)
check('Roh gelesen: kein Name, kein Inhalt', !found, found ? `„${found[0]}“ in ${raw.text.slice(Math.max(0, found.index - 60), found.index + 60)}` : '')
check('… in Stücken zu 1 MB', raw.pieces >= 5, String(raw.pieces))

/* -- Look at it without taking it out --------------------------------------------------------------------------------- */
await panel.getByTitle('„Geheimes Bild.png“ öffnen').click()
const shown = await page.waitForFunction(() => [...document.querySelectorAll('dialog[open] img')].some((img) => img.naturalWidth === 320), null, { timeout: 8000 }).then(() => true, () => false)
check('Das Bild öffnet im Tresor', shown)
await page.keyboard.press('Escape')

await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15_000 }).catch(() => undefined)
await panel.getByTitle('„Geheimer Film.webm“ öffnen').click()
await page.waitForFunction(() => document.querySelector('.sondra-player video')?.readyState >= 2, null, { timeout: 20_000 }).catch(() => undefined)
const src = await page.evaluate(() => document.querySelector('.sondra-player video')?.currentSrc ?? '')
check('Der Film spielt aus dem Tresor, in Stücken über den Service Worker', src.includes('safe-media/') && (await page.evaluate(() => document.querySelector('.sondra-player video').readyState)) >= 2, src.slice(0, 80))
await page.evaluate(async () => {
  const video = document.querySelector('.sondra-player video')
  video.muted = true
  video.currentTime = 20
  await video.play().catch(() => undefined)
  await new Promise((done) => setTimeout(done, 900))
})
check('… auch von der Mitte an', (await page.evaluate(() => document.querySelector('.sondra-player video').currentTime)) >= 20)
await page.evaluate(() => document.querySelector('.sondra-player video').pause())
check('… ohne dass eine Stelle oder ein Name im Speicher des Browsers bliebe', !(await page.evaluate(() => Object.entries({ ...localStorage }).some(([, value]) => value.includes('Geheimer Film')))))

/* -- Out again, byte for byte ------------------------------------------------------------------------------------------ */
await go('tresor')
await panel.locator('[data-safe-files]').waitFor()
await panel.getByRole('checkbox', { name: '„Steuern.txt“ auswählen' }).check()
const download = page.waitForEvent('download')
await panel.getByRole('region', { name: 'Auswahl' }).getByRole('button', { name: /Herausnehmen/ }).click()
const file = await download
check('Herausgenommen: Byte für Byte dieselbe Datei', file.suggestedFilename() === 'Steuern.txt' && sha(fs.readFileSync(await file.path())) === sha(notes))

/* -- Locked --------------------------------------------------------------------------------------------------------------- */
await page.keyboard.press('Control+Shift+L')
await panel.locator('[data-private-entry], [data-sperre]').first().waitFor({ timeout: 5000 })
check('Gesperrt: die Seite nennt nichts mehr', !/Geheimer Film|Steuern\.txt/.test(await page.content()))
const refused = await page.evaluate(async (src) => {
  const response = await fetch(src, { headers: { Range: 'bytes=0-99' } }).catch(() => null)
  return response ? response.status : 0
}, src)
check('… und der alte Weg zum Film liefert nichts', refused === 0 || refused >= 400, String(refused))
await go('abspielen')
await page.waitForTimeout(600)
check('… auch der Player hat ihn nicht mehr', !(await page.content()).includes('Geheimer Film'))
await go('tresor')
await page.keyboard.type('111111')
await page.waitForTimeout(1500)
check('Ein falscher PIN öffnet ihn nicht', (await panel.locator('[data-safe-files]').count()) === 0)
await page.keyboard.type(PIN)
await panel.locator('[data-safe-files]').waitFor({ timeout: 15_000 })
check('Der richtige zeigt alles wieder', (await panel.locator('[data-safe-files] > li').count()) === 3)

/* -- Reloaded, renamed, deleted ------------------------------------------------------------------------------------------ */
await page.reload()
await panel.locator('[data-private-entry], [data-sperre]').first().waitFor({ timeout: 15_000 })
await page.keyboard.type(PIN)
await panel.locator('[data-safe-files]').waitFor({ timeout: 15_000 })
await panel.getByRole('checkbox', { name: '„Steuern.txt“ auswählen' }).check()
await panel.getByRole('region', { name: 'Auswahl' }).getByRole('button', { name: /Löschen/ }).click()
await page.locator('dialog[open]').getByRole('button', { name: /löschen/i }).first().click()
await page.waitForFunction(() => document.querySelectorAll('[data-safe-files] > li').length === 2, null, { timeout: 8000 })
const after = await rawSafe()
check('Gelöscht: die Stücke sind auch weg', after.pieces === raw.pieces - 3, `${raw.pieces} → ${after.pieces}`)

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
