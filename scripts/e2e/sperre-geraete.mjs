// One PIN for every device (1.3.1, `src/lib/vaultShare.ts`): „Auf allen Geräten“ puts this device's wrapped key into
// `Sondra/Sperre/Sondra-Sperre.json` in Drive (here the in-process stand-in). A second device of the account is offered
// it in a line under the header, takes it with the PIN typed once, and from then on: a PIN changed on the first opens
// the second after its next look at Drive, and a PIN taken away on the first goes on the second too.
// And „Geräte“ in „Einstellungen“ names this device's PIN state.
import { BASE, OUT, check, drive as fakeDrive, files as driveFiles, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []

async function device(title) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await context.route('https://www.googleapis.com/**', fakeDrive)
  await context.addInitScript((title) => {
    if (localStorage.getItem('e2e:prepared')) return
    localStorage.setItem('e2e:prepared', '1')
    localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: false, lesen: false }))
    localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
    localStorage.setItem('sondra:saved_links', JSON.stringify([{ id: `m-${title}`, title, url: '', updatedAt: Date.now() }]))
  }, title)
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(`${title}: ${String(e)}`)
  })
  await page.goto(`${BASE}#merkliste`)
  return { context, page, sheet: page.locator('[data-settings]') }
}

const pad = async (scope, digits) => {
  for (const digit of digits) await scope.getByRole('button', { name: digit, exact: true }).click()
}
const record = () => {
  const file = [...driveFiles.values()].find((entry) => entry.name === 'Sondra-Sperre.json')
  return file ? JSON.parse(Buffer.from(file.bytes ?? file.data ?? []).toString('utf8') || 'null') : null
}
const openPin = async (who) => {
  await who.page.locator('header [data-settings-button]').click()
  await who.sheet.waitFor()
  await who.sheet.locator('[data-settings-nav="pin"]').click()
}
const unlockWith = async (who, digits) => {
  const lock = who.page.locator('[data-sperre]')
  await lock.waitFor({ timeout: 15_000 })
  await who.page.waitForTimeout(400)
  await who.page.keyboard.type(digits)
}

/* -- Laptop: a PIN, then „Auf allen Geräten“ ------------------------------------------------------------------------ */
const laptop = await device('Titel Laptop')
await laptop.page.locator('[role="tabpanel"]').getByText('Titel Laptop').first().waitFor({ timeout: 15_000 })
await openPin(laptop)
const allLaptop = laptop.sheet.getByRole('radio', { name: 'Auf allen Geräten' })
await laptop.sheet.getByRole('button', { name: 'PIN festlegen' }).click()
await pad(laptop.sheet, '2468')
await laptop.sheet.getByRole('button', { name: 'Weiter' }).click()
await pad(laptop.sheet, '2468')
await laptop.sheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
check('Ohne Wahl gilt der PIN nur auf diesem Gerät', (await laptop.sheet.getByRole('radio', { name: 'Nur auf diesem Gerät' }).getAttribute('aria-checked')) === 'true')
await allLaptop.click()
await laptop.sheet.getByText('gilt jetzt auf allen Ihren Geräten').waitFor({ timeout: 15_000 })
let shared = record()
check('„Auf allen Geräten“: der eingewickelte Schlüssel liegt in Drive, der PIN nicht', shared?.mode === 'pin' && typeof shared.lock?.wrapped === 'string' && !JSON.stringify(shared).includes('2468'), JSON.stringify(shared)?.slice(0, 160))
check('… und der Satz dazu steht auf panel-cool', (await laptop.sheet.locator('[data-pin-scope] .bg-panel-cool').count()) === 1)
await laptop.page.screenshot({ path: `${OUT}pin-ueberall.png` })
await laptop.page.keyboard.press('Escape')

/* -- Phone: offered, taken with the PIN ---------------------------------------------------------------------------- */
const phone = await device('Titel Handy')
await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().waitFor({ timeout: 15_000 })
const line = phone.page.locator('[data-pin-share-line]')
await line.waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Das zweite Gerät bekommt den PIN des Kontos angeboten', (await line.count()) === 1)
await line.getByRole('button', { name: 'Übernehmen …' }).click()
await phone.sheet.locator('[data-pin-offer]').waitFor({ timeout: 10_000 }).catch(() => undefined)
check('„Übernehmen …“ öffnet die Einstellungen bei „Sperre“', (await phone.sheet.locator('[data-settings-part="pin"]').count()) === 1 && (await phone.sheet.locator('[data-pin-offer]').count()) === 1)
await phone.sheet.getByRole('button', { name: 'PIN übernehmen' }).click()
await pad(phone.sheet, '1111')
await phone.sheet.getByText('nicht der PIN des Kontos').waitFor({ timeout: 15_000 })
check('Ein falscher PIN übernimmt nichts', !(await phone.page.evaluate(() => localStorage.getItem('sondra:sperre'))))
await pad(phone.sheet, '2468')
await phone.sheet.getByText('gilt jetzt auch auf diesem Gerät').waitFor({ timeout: 20_000 })
// Read as it lies: property access goes past the shim on `Storage.prototype`.
const raw = await phone.page.evaluate(() => [localStorage['sondra:saved_links'], localStorage.getItem('sondra:sperre')])
check('Übernommen: die Merkliste des Handys liegt jetzt versiegelt, der PIN gilt als „überall“', !String(raw[0]).includes('Titel Handy') && JSON.parse(raw[1]).shared?.at > 0, String(raw[0]).slice(0, 40))
await phone.sheet.locator('[data-settings-nav="geraete"]').click()
await phone.sheet.locator('[data-device-self]').waitFor({ timeout: 10_000 }).catch(() => undefined)
check('„Geräte“ nennt den PIN dieses Geräts', (await phone.sheet.locator('[data-device-self]').getByText('PIN des Kontos').count()) === 1)
await phone.page.keyboard.press('Escape')
await phone.page.reload()
await unlockWith(phone, '2468')
await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Nach dem Neuladen öffnet der PIN des Kontos das Handy — mit seiner eigenen Merkliste', await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().isVisible())

/* -- The PIN changed on the laptop reaches the phone --------------------------------------------------------------- */
await openPin(laptop)
await laptop.sheet.getByRole('button', { name: 'PIN ändern' }).click()
await pad(laptop.sheet, '2468')
await laptop.sheet.getByRole('button', { name: 'Weiter' }).waitFor({ timeout: 15_000 }).catch(() => undefined)
await pad(laptop.sheet, '1357')
await laptop.sheet.getByRole('button', { name: 'Weiter' }).click()
await pad(laptop.sheet, '1357')
await laptop.sheet.getByText('Neuer PIN gilt ab jetzt.').waitFor({ timeout: 20_000 })
await laptop.page.waitForTimeout(1500)
await laptop.page.keyboard.press('Escape')
const changed = record()
check('Ein geänderter PIN geht nach Drive', changed?.mode === 'pin' && changed.at > shared.at && changed.lock.wrapped !== shared.lock.wrapped)
shared = changed
await openPin(phone)
await phone.page.waitForFunction((at) => JSON.parse(localStorage.getItem('sondra:sperre') ?? '{}').shared?.at === at, shared.at, { timeout: 15_000 }).catch(() => undefined)
await phone.page.keyboard.press('Escape')
await phone.page.reload()
await unlockWith(phone, '1357')
await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('… und öffnet das Handy nach seinem nächsten Blick in Drive', await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().isVisible())

/* -- Taken away on the laptop: gone on the phone too ---------------------------------------------------------------- */
await openPin(laptop)
await laptop.sheet.getByRole('button', { name: 'PIN entfernen' }).click()
await pad(laptop.sheet, '1357')
await laptop.sheet.getByText('PIN entfernt').waitFor({ timeout: 20_000 })
await laptop.page.waitForTimeout(1500)
check('PIN entfernt: Drive sagt es allen', record()?.mode === 'removed')
await openPin(phone)
await phone.page.waitForFunction(() => !localStorage.getItem('sondra:sperre'), null, { timeout: 15_000 }).catch(() => undefined)
await phone.page.keyboard.press('Escape')
await phone.page.reload()
await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('… und das Handy öffnet ohne PIN, die Merkliste wieder lesbar', (await phone.page.locator('[data-sperre]').count()) === 0 && (await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().isVisible()))

await laptop.context.close()
await phone.context.close()
check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
