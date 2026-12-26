// The lock part by part (1.3.10, `src/lib/vault.ts`, `vaultAreas.ts`): gallery, folder and devices are locked with the
// Merkliste, the player only when chosen; the gallery's pictures and folder names lie sealed in IndexedDB; one series
// and one gallery folder can be locked by themselves and ask once more; „Jetzt sperren“ (header, Strg+Umschalt+L)
// closes everything at once.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const PIN = '482916'
const browser = await launch()
const errors = []
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
const page = await context.newPage()
page.on('pageerror', (e) => harmless(e) || errors.push(String(e)))
const panel = page.locator('[role="tabpanel"]')
const lock = panel.locator('[data-sperre="tabs"]')
const go = (hash) => page.evaluate((h) => (location.hash = h), hash)

await page.goto(BASE)
await page.evaluate(() => {
  localStorage.setItem('sondra:saved_links', JSON.stringify([{ id: 'm-1', title: 'Offene Serie', url: '', updatedAt: Date.now() }, { id: 'm-2', title: 'Heimliche Serie', url: '', updatedAt: Date.now() }]))
  localStorage.setItem('sondra:download_history', JSON.stringify([{ id: 'd1', url: 'https://example.com/a', title: 'Verlaufstitel', author: '', format: 'mp4', timestamp: Date.now() }]))
})
await page.goto(`${BASE}#galerie`)
await page.reload()

/* -- Two folders with a picture each ------------------------------------------------------------------------------ */
const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const makeFolder = async (name) => {
  await panel.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Neuer leerer Ordner …' }).click()
  await page.locator('dialog[open] input').fill(name)
  await page.keyboard.press('Enter')
  await panel.getByRole('tab', { name }).waitFor()
  await panel.locator('input[type="file"][accept="image/*"]').setInputFiles({ name: `${name}-bild.png`, mimeType: 'image/png', buffer: picture })
  await panel.getByText('1 Bild', { exact: false }).first().waitFor()
}
await makeFolder('Quarzordner')
await makeFolder('Mondordner')

const rawGallery = () =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open('sondra-galerie')
        request.onsuccess = async () => {
          const db = request.result
          const out = []
          for (const store of db.objectStoreNames) {
            const rows = await new Promise((done) => (db.transaction(store).objectStore(store).getAll().onsuccess = (e) => done(e.target.result)))
            for (const row of rows) {
              const blobs = await Promise.all(Object.values(row).filter((v) => v instanceof Blob).map(async (b) => new TextDecoder('latin1').decode(await b.arrayBuffer())))
              out.push(JSON.stringify(row) + blobs.join(''))
            }
          }
          db.close()
          resolve(out.join('\n'))
        }
      }),
  )
let raw = await rawGallery()
check('Auch ohne Sperre liegt die Galerie nie lesbar da (Schlüssel dieses Geräts)', raw.length > 100 && !raw.includes('Quarzordner') && !raw.includes('PNG') && !raw.includes('Mondordner-bild'), raw.slice(0, 120))

// From a page that never opened the gallery: what lies in it is sealed all the same.
await go('umwandeln')
await page.reload()
await page.locator('header [data-settings-button]').waitFor()

/* -- Setting the lock ---------------------------------------------------------------------------------------------- */
await page.locator('header [data-settings-button]').click()
const sheet = page.locator('[data-settings]')
await sheet.locator('[data-settings-nav="pin"]').click()
await sheet.getByRole('button', { name: 'PIN festlegen' }).click()
await page.keyboard.type(PIN)
await page.keyboard.press('Enter')
await sheet.getByText('PIN wiederholen').waitFor()
await page.keyboard.type(PIN)
await sheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
const on = (area) => sheet.locator(`[data-vault-area="${area}"] input, [data-vault-area="${area}"] [role="switch"]`).first()
const isOn = async (area) => (await on(area).getAttribute('aria-checked')) === 'true' || (await on(area).isChecked().catch(() => false))
const areas = {}
for (const area of ['lists', 'gallery', 'folder', 'devices', 'player', 'downloads', 'session', 'phone']) areas[area] = await isOn(area)
check('Voreinstellung: Merkliste, Galerie, Ordner, Geräte an; der Rest aus', JSON.stringify(areas) === JSON.stringify({ lists: true, gallery: true, folder: true, devices: true, player: false, downloads: false, session: false, phone: false }), JSON.stringify(areas))
await page.screenshot({ path: `${OUT}sperre-bereiche.png`, fullPage: false })
await page.waitForTimeout(400)
raw = await rawGallery()
check('Mit Sperre: Bilder und Ordnernamen der Galerie verschlüsselt', !raw.includes('Quarzordner') && !raw.includes('PNG') && !raw.includes('Mondordner-bild'), raw.slice(0, 120))

await on('downloads').click()
await page.waitForFunction(() => localStorage['sondra:download_history'].startsWith('§S'), null, { timeout: 5000 }).catch(() => undefined)
check('„Herunterladen: Verlauf“ dazugenommen: gleich versiegelt', (await page.evaluate(() => localStorage['sondra:download_history'])).startsWith('§S'))
await page.keyboard.press('Escape')

await go('galerie')
/* -- Locked at once ------------------------------------------------------------------------------------------------ */
check('Die Kopfzeile hat ein Schloss', (await page.locator('[data-lock-now]').count()) === 1)
check('Noch offen: die Galerie zeigt ihre Ordner', await panel.getByRole('tab', { name: 'Quarzordner' }).waitFor({ timeout: 8000 }).then(() => true, () => false))
await page.keyboard.press('Control+Shift+L')
await lock.waitFor({ timeout: 5000 })
check('Strg+Umschalt+L sperrt sofort', !(await page.content()).includes('Quarzordner'))
check('… und das Schloss oben ist weg, solange zu ist', (await page.locator('[data-lock-now]').count()) === 0)
for (const hash of ['ordner', 'geraete', 'merkliste', 'kalender', 'lesen']) {
  await go(hash)
  await page.waitForTimeout(500)
  check(`#${hash} ist gesperrt`, (await lock.count()) === 1)
}
for (const hash of ['abspielen', 'umwandeln']) {
  await go(hash)
  await page.waitForTimeout(500)
  check(`#${hash} geht ohne Eingabe`, (await page.locator('[data-sperre]').count()) === 0)
}
await go('herunterladen')
await panel.locator('[data-history-locked]').waitFor({ timeout: 8000 })
check('„Zuletzt geladen“ sagt nur „gesperrt“', !(await page.content()).includes('Verlaufstitel'))
await page.keyboard.press('Control+k')
await page.keyboard.type('Quarz')
await page.waitForTimeout(500)
check('Die Suche nennt keinen Ordner der Galerie', !(await page.content()).includes('Quarzordner'))
await page.keyboard.press('Escape')

/* -- Opened again ---------------------------------------------------------------------------------------------------- */
await go('galerie')
await lock.waitFor()
await page.keyboard.type(PIN)
await panel.getByRole('tab', { name: 'Quarzordner' }).waitFor({ timeout: 10_000 })
await panel.getByRole('tab', { name: 'Quarzordner' }).click()
await page.waitForFunction(() => [...document.querySelectorAll('[role="tabpanel"] img, [role="tabpanel"] canvas')].some((n) => n.width > 0), null, { timeout: 8000 }).catch(() => undefined)
check('Nach dem PIN zeigt sie die Bilder wieder', (await panel.getByText('1 Bild', { exact: false }).count()) > 0)

/* -- One folder and one series by themselves ---------------------------------------------------------------------- */
await panel.getByRole('button', { name: 'Mehr', exact: true }).click()
await page.getByRole('button', { name: 'Einzeln sperren', exact: true }).click()
await panel.locator('[data-gallery-closed]').waitFor({ timeout: 8000 })
check('Ein Ordner einzeln gesperrt: Name und Bilder weg', (await panel.getByRole('tab', { name: 'Gesperrt' }).count()) === 1 && (await panel.getByRole('tab', { name: 'Quarzordner' }).count()) === 0)
check('… der andere bleibt', (await panel.getByRole('tab', { name: 'Mondordner' }).count()) === 1)
await page.keyboard.type(PIN)
await panel.getByRole('tab', { name: 'Quarzordner' }).waitFor({ timeout: 10_000 })
check('… der PIN, noch einmal eingegeben, zeigt ihn', true)

await go('merkliste')
await panel.getByText('Heimliche Serie').first().click()
await panel.getByRole('button', { name: 'Mehr', exact: true }).first().click()
await page.getByRole('button', { name: 'Einzeln sperren', exact: true }).click()
await panel.locator('[data-private-line]').waitFor({ timeout: 8000 })
check('Eine Serie einzeln gesperrt: weg aus der Liste, eine Zeile sagt es', !(await page.content()).includes('Heimliche Serie') && (await panel.getByText('Offene Serie').count()) > 0)
await panel.locator('[data-private-line]').getByRole('button').click()
await page.locator('[data-private-entry]').waitFor()
await page.keyboard.type(PIN)
await panel.getByText('Heimliche Serie').first().waitFor({ timeout: 10_000 })
check('… „Zeigen …“ und der PIN bringen sie zurück', true)
await page.reload()
await lock.waitFor({ timeout: 10_000 })
await page.keyboard.type(PIN)
await panel.getByText('Offene Serie').first().waitFor({ timeout: 10_000 })
check('Nach dem Neuladen öffnet der PIN die Liste, die einzelne Serie bleibt zu', !(await page.content()).includes('Heimliche Serie') && (await panel.locator('[data-private-line]').count()) === 1)

/* -- Forgotten: what was sealed is deleted, also what this page never loaded ---------------------------------------- */
await go('umwandeln')
await page.reload()
await go('merkliste')
await lock.waitFor({ timeout: 10_000 })
await lock.getByRole('button', { name: 'PIN vergessen?' }).click()
const text = await lock.innerText()
check('„PIN vergessen?“ sagt, dass Galerie und Tresor dabei sind', /Galerie/.test(text) && /Tresor/.test(text))
await lock.getByRole('button', { name: /löschen/i }).first().click()
const sure = lock.getByRole('button', { name: /löschen/i })
await page.waitForTimeout(600)
if (await sure.count()) await sure.first().click()
await page.waitForFunction(() => !localStorage.getItem('sondra:sperre'), null, { timeout: 10_000 }).catch(() => undefined)
await page.waitForTimeout(1500)
raw = await rawGallery()
check('… danach liegt kein Bild und kein Ordner mehr da', !raw.includes('PNG') && !/Quarz|Mond/.test(raw) && raw.length < 2000, String(raw.length))

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
