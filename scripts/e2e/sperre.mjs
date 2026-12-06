// The PIN (1.2.21, `src/lib/vault.ts`): set from „Mehr“ in the Merkliste, it seals what the Merkliste and „Lesen“
// keep — in localStorage (read raw here, past the shim) and in IndexedDB. After a reload only the lock screen
// stands, with no title of the list in the page; a wrong PIN opens nothing, the right one everything. Taking the PIN
// away lays it all plain again; „PIN vergessen?“ deletes what it guarded and goes on without one.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
const page = await context.newPage()
page.on('pageerror', (e) => {
  if (!harmless(e)) errors.push(String(e))
})

const SECRET = 'Geheimtitel Quarzmond'
const PIN = '482916'

await page.goto(BASE)
await page.evaluate((secret) => {
  localStorage.setItem('sondra:saved_links', JSON.stringify([{ id: 'm-geheim', title: secret, url: '', updatedAt: Date.now() }]))
  localStorage.setItem('sondra:lesen:stand', JSON.stringify({ 'quarzmond|chapter 1': { page: 1, total: 3, at: Date.now() } }))
}, SECRET)
await page.goto(`${BASE}#merkliste`)
await page.reload()
const panel = page.locator('[role="tabpanel"]')
await panel.getByText(SECRET).first().waitFor({ timeout: 10_000 })

/** Everything this origin keeps, as it lies there: localStorage read past the shim, both IndexedDB copies as text. */
const rawStorage = () =>
  page.evaluate(async () => {
    const local = {}
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      local[key] = localStorage[key]
    }
    const dump = (name, store) =>
      new Promise((resolve) => {
        const request = indexedDB.open(name)
        request.onerror = () => resolve('')
        request.onsuccess = () => {
          const db = request.result
          if (!db.objectStoreNames.contains(store)) return resolve('')
          const all = db.transaction(store, 'readonly').objectStore(store).getAll()
          all.onsuccess = () =>
            resolve(
              all.result
                .map((entry) => (entry?.bytes instanceof Uint8Array ? new TextDecoder('latin1').decode(entry.bytes) : JSON.stringify(entry)))
                .join('\n'),
            )
          all.onerror = () => resolve('')
        }
      })
    return { local, lesen: await dump('sondra-lesen-daten', 'werte'), db: await dump('sondra-datenbank', 'dateien') }
  })

/* -- Setting the PIN ------------------------------------------------------------------------------------------------ */
await panel.getByRole('button', { name: 'Mehr', exact: true }).first().click()
await page.getByRole('button', { name: 'PIN-Schutz …' }).click()
const dialog = page.locator('[data-pin-dialog]')
await dialog.waitFor()
await dialog.getByLabel('Neuer PIN').fill(PIN)
await dialog.getByLabel('PIN wiederholen').fill('482917')
await dialog.getByRole('button', { name: 'PIN festlegen' }).click()
check('Zwei verschiedene Eingaben: kein PIN', (await dialog.getByText('nicht gleich').count()) === 1 && (await page.evaluate(() => localStorage.getItem('sondra:sperre'))) === null)
await dialog.getByLabel('PIN wiederholen').fill(PIN)
await dialog.getByRole('button', { name: 'PIN festlegen' }).click()
await dialog.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
await page.screenshot({ path: `${OUT}sperre-festgelegt.png` })
// The database is written again after the PIN: wait for its sealed copy.
await page.waitForFunction(
  () =>
    new Promise((resolve) => {
      const request = indexedDB.open('sondra-datenbank')
      request.onerror = () => resolve(false)
      request.onsuccess = () => {
        const db = request.result
        if (!db.objectStoreNames.contains('dateien')) return resolve(false)
        const get = db.transaction('dateien', 'readonly').objectStore('dateien').get('Sondra.sqlite')
        get.onsuccess = () => resolve(get.result?.bytes instanceof Uint8Array && new TextDecoder().decode(get.result.bytes.subarray(0, 13)) === 'SondraSperre1')
        get.onerror = () => resolve(false)
      }
    }),
  null,
  { timeout: 15_000 },
).catch(() => undefined)
let raw = await rawStorage()
const leaks = (where) => Object.entries(where.local).filter(([, value]) => value.includes('Geheimtitel') || value.includes('quarzmond')).map(([key]) => key)
check('Mit PIN: kein gemerkter Titel liegt lesbar in localStorage', leaks(raw).length === 0, leaks(raw).join(', '))
check('… die Merkliste und die Stände sind versiegelt', raw.local['sondra:saved_links']?.startsWith('§S1:') && raw.local['sondra:lesen:stand']?.startsWith('§S1:'))
check('… und PIN und Schlüssel stehen nirgends', !Object.values(raw.local).some((value) => value.includes(PIN)) && !('sondra:sperre:pin' in raw.local))
check('… auch die Datenbank in IndexedDB ist versiegelt', raw.db.startsWith('SondraSperre1') && !raw.db.includes('Geheimtitel'), raw.db.slice(0, 20))
check('… und die Kopien von „Lesen“ in IndexedDB', !raw.lesen.includes('quarzmond') && (raw.lesen === '' || raw.lesen.includes('§S1:')), raw.lesen.slice(0, 80))
check('In der offenen Seite liest Sondra die Merkliste weiter', await panel.getByText(SECRET).first().isVisible())

/* -- Locked after a reload ---------------------------------------------------------------------------------------- */
await page.keyboard.press('Escape')
await page.reload()
const lock = page.locator('[data-sperre]')
await lock.waitFor({ timeout: 10_000 })
check('Nach dem Neuladen steht nur die Sperre da', (await page.locator('header').count()) === 0 && (await page.locator('[role="tabpanel"]').count()) === 0)
check('… ohne einen Titel der Merkliste in der Seite', !(await page.content()).includes('Geheimtitel'))
await page.screenshot({ path: `${OUT}sperre-gesperrt.png` })
await lock.getByLabel('PIN').fill('000000')
await lock.getByRole('button', { name: 'Entsperren' }).click()
await lock.getByText('Falscher PIN.').waitFor({ timeout: 15_000 })
check('Ein falscher PIN öffnet nichts', (await lock.count()) === 1 && !(await page.content()).includes('Geheimtitel'))
await lock.getByLabel('PIN').fill(PIN)
await lock.getByRole('button', { name: 'Entsperren' }).click()
await panel.getByText(SECRET).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Der richtige PIN öffnet Sondra mit der Merkliste', await panel.getByText(SECRET).first().isVisible())
const stand = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}'))
check('… und den Ständen von „Lesen“', stand['quarzmond|chapter 1']?.total === 3, JSON.stringify(stand))

/* -- Taking it away ----------------------------------------------------------------------------------------------- */
await panel.getByRole('button', { name: 'Mehr', exact: true }).first().click()
await page.getByRole('button', { name: 'PIN-Schutz …' }).click()
await dialog.getByRole('button', { name: 'PIN entfernen' }).click()
await dialog.getByLabel('PIN', { exact: true }).fill(PIN)
await dialog.getByRole('button', { name: 'PIN entfernen' }).click()
await dialog.getByText('PIN entfernt').waitFor({ timeout: 20_000 })
raw = await rawStorage()
check('PIN entfernt: die Merkliste liegt wieder lesbar da', raw.local['sondra:saved_links']?.includes('Geheimtitel') && !('sondra:sperre' in raw.local))
await page.keyboard.press('Escape')
await page.reload()
await panel.getByText(SECRET).first().waitFor({ timeout: 10_000 }).catch(() => undefined)
check('… und Sondra startet ohne Sperre', (await lock.count()) === 0 && (await panel.getByText(SECRET).first().isVisible()))

/* -- Forgotten ---------------------------------------------------------------------------------------------------- */
await panel.getByRole('button', { name: 'Mehr', exact: true }).first().click()
await page.getByRole('button', { name: 'PIN-Schutz …' }).click()
await dialog.getByLabel('Neuer PIN').fill('lang-und-geheim')
await dialog.getByLabel('PIN wiederholen').fill('lang-und-geheim')
await dialog.getByRole('button', { name: 'PIN festlegen' }).click()
await dialog.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
await page.keyboard.press('Escape')
await page.waitForTimeout(2500)
await page.reload()
await lock.waitFor({ timeout: 10_000 })
check('Ein Passwort statt Ziffern: das Feld bietet die Tastatur, nicht nur Ziffern', (await lock.getByLabel('PIN').getAttribute('inputmode')) === 'text')
await lock.getByRole('button', { name: 'PIN vergessen?' }).click()
await lock.getByRole('button', { name: 'Löschen und ohne PIN weiter' }).click()
await page.locator('header').first().waitFor({ timeout: 20_000 })
await page.goto(`${BASE}#merkliste`)
await page.waitForTimeout(1500)
raw = await rawStorage()
check('PIN vergessen: was er schützte, ist von diesem Gerät gelöscht, Sondra läuft ohne Sperre', !('sondra:sperre' in raw.local) && !JSON.stringify(raw).includes('Geheimtitel') && (await lock.count()) === 0)

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
