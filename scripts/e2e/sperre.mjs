// The PIN (1.2.21, `src/lib/vault.ts`): set from „Mehr“ in the Merkliste, it seals what the Merkliste and „Lesen“
// keep — in localStorage (read raw here, past the shim) and in IndexedDB. After a reload only the lock screen
// stands, with no title of the list in the page; a wrong PIN opens nothing, the right one everything. Taking the PIN
// away lays it all plain again; „PIN vergessen?“ deletes what it guarded and goes on without one.
// 1.2.22: the PIN is typed on a round pad (`PinPad`, dots, opens at the last digit), a password keeps a field; and in
// the app the fingerprint opens it — here with a stand-in for the app's Keystore (`SondraNative`, „fingerprint“).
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
await dialog.getByRole('button', { name: 'PIN festlegen' }).click()
const pad = dialog.locator('[data-pin-pad]')
await pad.waitFor()
check('Der PIN wird auf einem Tastenfeld eingegeben', (await pad.getByRole('button', { name: '5', exact: true }).count()) === 1 && (await pad.getByRole('button', { name: 'Letzte Ziffer löschen' }).count()) === 1)
// Typed with the keys of the pad and with the keyboard; „löschen“ takes the last digit back.
for (const digit of '4829') await pad.getByRole('button', { name: digit, exact: true }).click()
await pad.getByRole('button', { name: '7', exact: true }).click()
await pad.getByRole('button', { name: 'Letzte Ziffer löschen' }).click()
await page.keyboard.type('16')
check('… mit Punkten statt Ziffern', (await pad.locator('[role="status"]').getAttribute('aria-label'))?.includes('6 von') && !(await dialog.innerText()).includes(PIN))
await pad.getByRole('button', { name: 'Weiter' }).click()
await dialog.getByText('PIN wiederholen').waitFor()
await page.keyboard.type('482917')
await dialog.getByText('nicht gleich').waitFor({ timeout: 5_000 }).catch(() => undefined)
check('Zwei verschiedene Eingaben: kein PIN, zurück zum Anfang', (await dialog.getByText('nicht gleich').count()) === 1 && (await page.evaluate(() => localStorage.getItem('sondra:sperre'))) === null && (await dialog.getByText('Neuer PIN').count()) === 1)
await page.keyboard.type(PIN)
await page.keyboard.press('Enter')
await dialog.getByText('PIN wiederholen').waitFor()
await page.keyboard.type(PIN)
await dialog.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
check('Ohne Fingerabdruck auf diesem Gerät kein Schalter dafür', (await dialog.getByText('Mit Fingerabdruck entsperren').count()) === 0)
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
check('… mit sechs Punkten und Tastenfeld, ohne Knopf „Entsperren“', (await lock.locator('[data-pin-pad] [role="status"]').getAttribute('aria-label'))?.includes('von 6') && (await lock.getByRole('button', { name: 'Entsperren' }).count()) === 0)
check('Am Schreibtisch: Felder und zwei Reihen Tasten, nicht das Tastenfeld des Handys', (await lock.locator('[data-pin-desk]').count()) === 1 && (await lock.locator('[data-pin-slots] > span').count()) === 6)
// 1.3.0: the shapes are polygons that turn into one another — every key and slot shape has the same number of points.
check('… die Formen sind Polygone mit gleich vielen Punkten', await lock.evaluate((el) => {
  const paths = [...el.querySelectorAll('[style*="clip-path"]')].map((node) => node.style.clipPath).filter(Boolean)
  return paths.length > 6 && paths.every((path) => path.startsWith('polygon(') && path.split(',').length === 60)
}))
await page.screenshot({ path: `${OUT}sperre-gesperrt.png` })
await page.setViewportSize({ width: 390, height: 844 })
await lock.locator('[data-pin-pad]:not([data-pin-desk])').waitFor({ timeout: 5_000 }).catch(() => undefined)
check('Schmal: das Tastenfeld des Handys', (await lock.locator('[data-pin-desk]').count()) === 0 && (await lock.getByRole('button', { name: '5', exact: true }).count()) === 1)
await page.screenshot({ path: `${OUT}sperre-gesperrt-handy.png` })
const padBox = await lock.locator('[data-pin-pad]').boundingBox()
check('Am Handy passt das Tastenfeld ganz ins Bild', padBox && padBox.x >= 0 && padBox.x + padBox.width <= 390 && padBox.y + padBox.height <= 844, JSON.stringify(padBox))
await page.setViewportSize({ width: 1280, height: 900 })
await page.keyboard.type('000000')
await lock.getByText('Falscher PIN.').waitFor({ timeout: 15_000 })
check('Ein falscher PIN öffnet nichts — die sechste Ziffer prüft ohne Knopf', (await lock.count()) === 1 && !(await page.content()).includes('Geheimtitel'))
for (const digit of PIN) await lock.getByRole('button', { name: digit, exact: true }).click()
await panel.getByText(SECRET).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Der richtige PIN öffnet Sondra mit der Merkliste', await panel.getByText(SECRET).first().isVisible())
const stand = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}'))
check('… und den Ständen von „Lesen“', stand['quarzmond|chapter 1']?.total === 3, JSON.stringify(stand))

/* -- Taking it away ----------------------------------------------------------------------------------------------- */
await panel.getByRole('button', { name: 'Mehr', exact: true }).first().click()
await page.getByRole('button', { name: 'PIN-Schutz …' }).click()
await dialog.getByRole('button', { name: 'PIN entfernen' }).click()
await dialog.getByText('Bisheriger PIN').waitFor()
await page.keyboard.type('111111')
await dialog.getByText('Der PIN stimmt nicht.').waitFor({ timeout: 15_000 })
check('Entfernen mit falschem PIN: der PIN bleibt', (await page.evaluate(() => localStorage.getItem('sondra:sperre'))) !== null)
await page.keyboard.type(PIN)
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
await dialog.getByRole('button', { name: 'Stattdessen ein Passwort' }).click()
await dialog.getByLabel('Neues Passwort').fill('lang-und-geheim')
await dialog.getByRole('button', { name: 'Weiter' }).click()
await dialog.getByLabel('Passwort wiederholen').fill('lang-und-geheim')
await dialog.getByRole('button', { name: 'Weiter' }).click()
await dialog.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
await page.keyboard.press('Escape')
await page.waitForTimeout(2500)
await page.reload()
await lock.waitFor({ timeout: 10_000 })
check('Ein Passwort statt Ziffern: ein Feld, kein Tastenfeld', (await lock.getByLabel('PIN').getAttribute('type')) === 'password' && (await lock.locator('[data-pin-pad]').count()) === 0 && (await lock.getByText('Passwort eingeben').count()) === 1)
await lock.getByRole('button', { name: 'PIN vergessen?' }).click()
await lock.getByRole('button', { name: 'Löschen und ohne PIN weiter' }).click()
await page.locator('header').first().waitFor({ timeout: 20_000 })
await page.goto(`${BASE}#merkliste`)
await page.waitForTimeout(1500)
raw = await rawStorage()
check('PIN vergessen: was er schützte, ist von diesem Gerät gelöscht, Sondra läuft ohne Sperre', !('sondra:sperre' in raw.local) && !JSON.stringify(raw).includes('Geheimtitel') && (await lock.count()) === 0)

/* -- The fingerprint, in the app ---------------------------------------------------------------------------------- */
// A stand-in for the app: „fingerprint“ wraps the key it is given (as the Keystore would) and gives it back on „open“
// while the finger says yes. `__finger` steers it: `answer` 'yes' | 'cancelled' | 'invalidated'.
const app = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' })
await app.addInitScript(() => {
  const stored = JSON.parse(sessionStorage.getItem('__finger') ?? 'null') ?? { calls: [], answer: 'yes', key: null }
  window.__finger = stored
  const save = () => sessionStorage.setItem('__finger', JSON.stringify(stored))
  const port = {
    onmessage: null,
    postMessage(raw) {
      const m = JSON.parse(raw)
      const reply = (answer) => setTimeout(() => port.onmessage?.({ data: JSON.stringify({ id: m.id, answer }) }), 5)
      if (m.type !== 'fingerprint') return reply(m.type === 'opened' ? [] : { ok: false, error: 'rejected' })
      stored.calls.push(m.action)
      save()
      if (m.action === 'state') return reply({ ok: true, state: 'ok' })
      if (m.action === 'forget') return (stored.key = null), save(), reply({ ok: true })
      if (stored.answer !== 'yes') return reply({ ok: false, error: stored.answer })
      if (m.action === 'enroll') return (stored.key = m.key), save(), reply({ ok: true, value: `wrapped:${btoa(m.key)}` })
      if (m.action === 'open') return reply(stored.key && m.wrapped === `wrapped:${btoa(stored.key)}` ? { ok: true, value: stored.key } : { ok: false, error: 'error' })
      reply({ ok: false, error: 'rejected' })
    },
  }
  window.SondraNative = port
})
const phone = await app.newPage()
phone.on('pageerror', (e) => {
  if (!harmless(e)) errors.push(String(e))
})
const finger = (patch) => phone.evaluate((p) => (Object.assign(window.__finger, p), sessionStorage.setItem('__finger', JSON.stringify(window.__finger))), patch)
await phone.goto(BASE)
await phone.evaluate((secret) => localStorage.setItem('sondra:saved_links', JSON.stringify([{ id: 'm-geheim', title: secret, url: '', updatedAt: Date.now() }])), SECRET)
await phone.goto(`${BASE}#merkliste`)
await phone.reload()
const phonePanel = phone.locator('[role="tabpanel"]')
await phonePanel.getByText(SECRET).first().waitFor({ timeout: 10_000 })
await phonePanel.getByRole('button', { name: 'Mehr', exact: true }).first().click()
await phone.getByRole('button', { name: 'PIN-Schutz …' }).click()
const phoneDialog = phone.locator('[data-pin-dialog]')
await phoneDialog.getByRole('button', { name: 'PIN festlegen' }).click()
for (const digit of '2580') await phoneDialog.getByRole('button', { name: digit, exact: true }).click()
await phoneDialog.getByRole('button', { name: 'Weiter' }).click()
for (const digit of '2580') await phoneDialog.getByRole('button', { name: digit, exact: true }).click()
await phoneDialog.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
const fingerToggle = phoneDialog.getByRole('switch', { name: 'Mit Fingerabdruck entsperren' }).or(phoneDialog.getByRole('checkbox', { name: 'Mit Fingerabdruck entsperren' }))
await fingerToggle.first().waitFor({ timeout: 5_000 })
check('In der App mit Fingerabdruck: der Schalter steht da, aus', !(await fingerToggle.first().isChecked()))
await finger({ answer: 'cancelled' })
await fingerToggle.first().click()
await phoneDialog.getByText('Abgebrochen').waitFor({ timeout: 5_000 }).catch(() => undefined)
check('… ein abgebrochener Finger richtet nichts ein', !(await fingerToggle.first().isChecked()) && !(await phone.evaluate(() => JSON.parse(localStorage.getItem('sondra:sperre')).bio)))
await finger({ answer: 'yes' })
await fingerToggle.first().click()
await phoneDialog.getByText('Ab jetzt öffnet auch Ihr Fingerabdruck').waitFor({ timeout: 5_000 })
const meta = await phone.evaluate(() => JSON.parse(localStorage.getItem('sondra:sperre')))
check('… eingerichtet: der Schlüssel liegt nur eingewickelt beim PIN', meta.bio?.kind === 'android' && meta.bio.wrapped.startsWith('wrapped:') && (await fingerToggle.first().isChecked()))
await phone.screenshot({ path: `${OUT}sperre-fingerabdruck-schalter.png` })
await phone.keyboard.press('Escape')
await phone.waitForTimeout(2500)
await phone.reload()
await phonePanel.getByText(SECRET).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Mit Fingerabdruck: die App fragt beim Start selbst und öffnet', (await phone.locator('[data-sperre]').count()) === 0 && (await phonePanel.getByText(SECRET).first().isVisible()))
check('… über „open“ beim Schlüsselspeicher', (await phone.evaluate(() => window.__finger.calls)).includes('open'))
// The finger says no: the PIN, and the fingerprint key on the pad to try again.
await finger({ answer: 'cancelled' })
await phone.reload()
const phoneLock = phone.locator('[data-sperre]')
await phoneLock.waitFor({ timeout: 10_000 })
await phone.waitForTimeout(400)
check('Abgebrochen: die Sperre bleibt, ohne Fehlermeldung, mit dem Finger-Knopf', (await phoneLock.getByRole('alert').count()) === 0 && (await phoneLock.getByRole('button', { name: 'Mit Fingerabdruck entsperren' }).count()) === 1)
await phone.screenshot({ path: `${OUT}sperre-handy-fingerabdruck.png` })
await finger({ answer: 'yes' })
await phoneLock.getByRole('button', { name: 'Mit Fingerabdruck entsperren' }).click()
await phonePanel.getByText(SECRET).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('… der Knopf mit dem Finger öffnet', (await phonePanel.getByText(SECRET).first().isVisible()))
// The PIN changed: the same data key under a new PIN, so the finger still opens — and the new PIN, not the old.
await phonePanel.getByRole('button', { name: 'Mehr', exact: true }).first().click()
await phone.getByRole('button', { name: 'PIN-Schutz …' }).click()
await phoneDialog.getByRole('button', { name: 'PIN ändern' }).click()
for (const digit of '2580') await phoneDialog.getByRole('button', { name: digit, exact: true }).click()
await phoneDialog.getByText('Neuer PIN', { exact: true }).waitFor({ timeout: 15_000 })
for (const digit of '1357') await phoneDialog.getByRole('button', { name: digit, exact: true }).click()
await phoneDialog.getByRole('button', { name: 'Weiter' }).click()
for (const digit of '1357') await phoneDialog.getByRole('button', { name: digit, exact: true }).click()
await phoneDialog.getByText('Neuer PIN gilt ab jetzt.').waitFor({ timeout: 20_000 })
check('PIN geändert: der Finger bleibt eingerichtet', (await fingerToggle.first().isChecked()))
await phone.keyboard.press('Escape')
await phone.waitForTimeout(2500)
await phone.reload()
await phonePanel.getByText(SECRET).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('… und öffnet nach dem Neuladen die Merkliste', (await phone.locator('[data-sperre]').count()) === 0 && (await phonePanel.getByText(SECRET).first().isVisible()))
// A new finger on the phone: the Keystore key is gone, only the PIN opens, and the page drops the copy.
await finger({ answer: 'invalidated' })
await phone.reload()
await phoneLock.getByText('ein Fingerabdruck geändert').waitFor({ timeout: 10_000 }).catch(() => undefined)
check('Neuer Fingerabdruck auf dem Handy: die Sperre sagt es, nur der PIN gilt', (await phoneLock.getByText('ein Fingerabdruck geändert').count()) === 1 && (await phoneLock.getByRole('button', { name: 'Mit Fingerabdruck entsperren' }).count()) === 0)
for (const digit of '1357') await phoneLock.getByRole('button', { name: digit, exact: true }).click()
await phonePanel.getByText(SECRET).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('… und der PIN öffnet', (await phonePanel.getByText(SECRET).first().isVisible()) && !(await phone.evaluate(() => JSON.parse(localStorage.getItem('sondra:sperre')).bio)))
// Set up again, then the PIN taken away: the app forgets its key too.
await finger({ answer: 'yes' })
await phonePanel.getByRole('button', { name: 'Mehr', exact: true }).first().click()
await phone.getByRole('button', { name: 'PIN-Schutz …' }).click()
await fingerToggle.first().click()
await phoneDialog.getByText('Ab jetzt öffnet auch Ihr Fingerabdruck').waitFor({ timeout: 5_000 })
await phoneDialog.getByRole('button', { name: 'PIN entfernen' }).click()
for (const digit of '1357') await phoneDialog.getByRole('button', { name: digit, exact: true }).click()
await phoneDialog.getByText('PIN entfernt').waitFor({ timeout: 20_000 })
check('PIN entfernt: auch der Schlüssel im Handy ist vergessen', (await phone.evaluate(() => window.__finger.calls)).at(-1) === 'forget' && (await phone.evaluate(() => window.__finger.key)) === null)
await app.close()

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
