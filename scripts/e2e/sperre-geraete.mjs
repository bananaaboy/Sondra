// One PIN for every device (1.3.1, `src/lib/vaultShare.ts`): „Auf allen Geräten“ puts this device's wrapped key into
// `Sondra/Sperre/Sondra-Sperre.json` in Drive (here the in-process stand-in). A second device of the account is offered
// it in a line under the header, takes it with the PIN typed once, and from then on: a PIN changed on the first opens
// the second after its next look at Drive, and a PIN taken away on the first goes on the second too.
// And „Geräte“ in „Einstellungen“ names this device's PIN state.
// With the lock for all devices the lists in Drive are sealed as well (1.3.13, `src/lib/driveSeal.ts`): readable before,
// noise while it holds, readable again once it is taken away — and a device without the lock never writes over them.
// Such a device is always shown the way (26.12.2026, „wie?“): „Nicht hier“ puts the line away, never the offer in
// „Einstellungen“, and what was turned down before 1.3.13, when it cost nothing, is asked once more.
import { BASE, OUT, check, create as createInDrive, drive as fakeDrive, files as driveFiles, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []

// A cover from another address (1.3.17): kept small in „Sondra/Cover“, readable without the lock and sealed with it.
const COVER = 'https://bilder.beispiel.test/titel-laptop.png'
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAADwAAABaCAIAAABrM6JiAAAAXklEQVR42u3OAQkAAAgDsMcxk0mMbwtBGCzAUtPvRFpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlr62gJeWpqd5mTFhwAAAABJRU5ErkJggg==', 'base64')
const askedHost = []
const covers = () => {
  const folder = [...driveFiles.values()].find((file) => file.name === 'Cover' && file.bytes === null)
  return folder ? [...driveFiles.values()].filter((file) => file.parents?.includes(folder.id) && !file.trashed) : []
}

async function device(title, before = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await context.route('https://www.googleapis.com/**', fakeDrive)
  await context.route('https://bilder.beispiel.test/**', (route) => {
    askedHost.push(title)
    return route.fulfill({ body: PICTURE, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } })
  })
  await context.addInitScript(([title, before, cover]) => {
    if (localStorage.getItem('e2e:prepared')) return
    localStorage.setItem('e2e:prepared', '1')
    for (const [key, value] of Object.entries(before)) localStorage.setItem(key, value)
    localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: true, lesen: true }))
    localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
    localStorage.setItem('sondra:saved_links', JSON.stringify([{ id: `m-${title}`, title, url: '', updatedAt: Date.now(), ...(title === 'Titel Laptop' ? { cover } : {}) }]))
  }, [title, before, COVER])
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
/** What of Sondra's lists lies in Drive, as anybody with the account sees it. */
const lists = () => [...driveFiles.values()].filter((file) => file.bytes && !file.trashed && /^\.?sondra-(merkliste|lesen|kalender|weiter|tagebuch|profile|galerie)/i.test(file.name))
const inDrive = (text) => lists().filter((file) => file.bytes.includes(text)).map((file) => file.name)
const sealed = () => lists().filter((file) => file.bytes.subarray(0, 12).toString('latin1') === 'SondraDrive1').map((file) => file.name)
const until = async (test, ms = 20_000) => {
  const end = Date.now() + ms
  while (!test() && Date.now() < end) await new Promise((go) => setTimeout(go, 200))
  return test()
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
check('Ohne Sperre für alle Geräte liegt die Merkliste in Drive wie bisher', await until(() => inDrive('Titel Laptop').length === 1), String(lists().map((file) => file.name)))
check('… und sein Cover als Bild, unter einem Namen, der nichts verrät', await until(() => covers().length === 1 && /^[0-9a-f]{40}\.(jpg|png|webp)$/.test(covers()[0].name), 30_000), covers().map((file) => file.name).join())
// Beside it, what an old version left there as JSON.
createInDrive({ name: 'Sondra-Merkliste.json', mimeType: 'application/json', parents: lists()[0].parents }, Buffer.from(JSON.stringify([{ id: 'alt', title: 'Titel Laptop', updatedAt: 1 }])))
await openPin(laptop)
const allLaptop = laptop.sheet.getByRole('radio', { name: 'Auf allen Geräten' })
await laptop.sheet.getByRole('button', { name: 'PIN festlegen' }).click()
await pad(laptop.sheet, '246813')
await laptop.sheet.getByRole('button', { name: 'Weiter' }).click()
await pad(laptop.sheet, '246813')
await laptop.sheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
check('Ohne Wahl gilt der PIN nur auf diesem Gerät', (await laptop.sheet.getByRole('radio', { name: 'Nur auf diesem Gerät' }).getAttribute('aria-checked')) === 'true')
await allLaptop.click()
await laptop.sheet.getByText('gilt jetzt auf allen Ihren Geräten').waitFor({ timeout: 15_000 })
let shared = record()
check('„Auf allen Geräten“: der eingewickelte Schlüssel liegt in Drive, der PIN nicht', shared?.mode === 'pin' && typeof shared.lock?.wrapped === 'string' && !JSON.stringify(shared).includes('246813'), JSON.stringify(shared)?.slice(0, 160))
check('… und der Satz dazu steht auf panel-cool', (await laptop.sheet.locator('[data-pin-scope] .bg-panel-cool').count()) === 1)
check('… und die Listen in Drive sind sofort verschlüsselt', await until(() => sealed().includes('Sondra-Merkliste.sqlite') && inDrive('Titel Laptop').length === 0), `verschlüsselt: ${sealed()} · lesbar: ${inDrive('Titel Laptop')}`)
check('… auch was eine alte Fassung lesbar danebenlegte, liegt dort nicht mehr', !lists().some((file) => file.name === 'Sondra-Merkliste.json'))
await laptop.page.screenshot({ path: `${OUT}pin-ueberall.png` })
await laptop.sheet.locator('[data-settings-nav="drive"]').click()
await laptop.sheet.locator('[data-cover-store]').getByRole('button', { name: 'Jetzt ablegen' }).click()
check('… das Cover ebenso: versiegelt, das lesbare im Papierkorb', await until(() => covers().length === 1 && /^[0-9a-f]{16}-[0-9a-f]{40}\.sondra$/.test(covers()[0].name) && covers()[0].bytes.subarray(0, 12).toString('latin1') === 'SondraDrive1'), covers().map((file) => file.name).join())
await laptop.page.keyboard.press('Escape')

/* -- Phone: offered, taken with the PIN ---------------------------------------------------------------------------- */
const phone = await device('Titel Handy')
await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().waitFor({ timeout: 15_000 })
const line = phone.page.locator('[data-pin-share-line]')
await line.waitFor({ timeout: 20_000 }).catch(() => undefined)
const before = lists().find((file) => file.name === 'Sondra-Merkliste.sqlite').bytes
await phone.page.waitForTimeout(1500)
check('Ohne die Sperre des Kontos liest das zweite Gerät die Listen nicht und schreibt nicht darüber', lists().find((file) => file.name === 'Sondra-Merkliste.sqlite').bytes.equals(before) && inDrive('Titel Handy').length === 0)
check('Das zweite Gerät bekommt den PIN des Kontos angeboten', (await line.count()) === 1)
await line.getByRole('button', { name: 'Übernehmen …' }).click()
await phone.sheet.locator('[data-pin-offer]').waitFor({ timeout: 10_000 }).catch(() => undefined)
check('„Übernehmen …“ öffnet die Einstellungen bei „Sperre“', (await phone.sheet.locator('[data-settings-part="pin"]').count()) === 1 && (await phone.sheet.locator('[data-pin-offer]').count()) === 1)
await phone.sheet.getByRole('button', { name: 'PIN übernehmen' }).click()
await pad(phone.sheet, '111111')
await phone.sheet.getByText('nicht der PIN des Kontos').waitFor({ timeout: 15_000 })
check('Ein falscher PIN übernimmt nichts', !(await phone.page.evaluate(() => localStorage.getItem('sondra:sperre'))))
await pad(phone.sheet, '246813')
await phone.sheet.getByText('gilt jetzt auch auf diesem Gerät').waitFor({ timeout: 20_000 })
// Read as it lies: property access goes past the shim on `Storage.prototype`.
const raw = await phone.page.evaluate(() => [localStorage['sondra:saved_links'], localStorage.getItem('sondra:sperre')])
check('Übernommen: die Merkliste des Handys liegt jetzt versiegelt, der PIN gilt als „überall“', !String(raw[0]).includes('Titel Handy') && JSON.parse(raw[1]).shared?.at > 0, String(raw[0]).slice(0, 40))
await phone.page.waitForFunction(() => (localStorage.getItem('sondra:saved_links') ?? '').includes('Titel Laptop'), null, { timeout: 20_000 }).catch(() => undefined)
check('… und seither gleichen sich beide ab, in Drive bleibt alles verschlüsselt', (await phone.page.evaluate(() => localStorage.getItem('sondra:saved_links').includes('Titel Laptop'))) && inDrive('Titel').length === 0 && sealed().includes('Sondra-Merkliste.sqlite'), `lesbar: ${inDrive('Titel')}`)
await phone.page.waitForFunction(() => document.querySelector('[role="tabpanel"] [data-cover="there"]'), null, { timeout: 15_000 }).catch(() => undefined)
check('… das Cover des Laptops kommt aus Drive, sein Anbieter wird vom Handy aus nie gefragt', await phone.page.evaluate(() => [...document.querySelectorAll('[role="tabpanel"] [data-cover="there"]')].some((cover) => cover.clientWidth > 40)) && !askedHost.includes('Titel Handy'), askedHost.join())
await phone.sheet.locator('[data-settings-nav="geraete"]').click()
await phone.sheet.locator('[data-device-self]').waitFor({ timeout: 10_000 }).catch(() => undefined)
check('„Geräte“ nennt den PIN dieses Geräts', (await phone.sheet.locator('[data-device-self]').getByText('PIN des Kontos').count()) === 1)
await phone.page.keyboard.press('Escape')
await phone.page.reload()
await unlockWith(phone, '246813')
await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Nach dem Neuladen öffnet der PIN des Kontos das Handy — mit seiner eigenen Merkliste', await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().isVisible())

/* -- The PIN changed on the laptop reaches the phone --------------------------------------------------------------- */
await openPin(laptop)
await laptop.sheet.getByRole('button', { name: 'PIN ändern' }).click()
await pad(laptop.sheet, '246813')
await laptop.sheet.getByRole('button', { name: 'Weiter' }).waitFor({ timeout: 15_000 }).catch(() => undefined)
await pad(laptop.sheet, '135790')
await laptop.sheet.getByRole('button', { name: 'Weiter' }).click()
await pad(laptop.sheet, '135790')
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
await unlockWith(phone, '135790')
await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('… und öffnet das Handy nach seinem nächsten Blick in Drive', await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().isVisible())

/* -- Turned down, and then? („wie?“, 26.12.2026) -------------------------------------------------------------------- */
// „Nicht hier“ on 1.3.12: it cost nothing then, today it stops the lists. Asked once more.
const tablet = await device('Titel Tablet', { 'sondra:sperre:nicht-uebernehmen': String(shared.at) })
const tabletLine = tablet.page.locator('[data-pin-share-line]')
await tabletLine.waitFor({ timeout: 12_000 }).catch(() => undefined)
check('„Nicht hier“ aus einer alten Fassung: Sondra fragt noch einmal und sagt, was es kostet', (await tabletLine.count()) === 1 && (await tabletLine.innerText()).includes('gleicht dieses Gerät'))
if (await tabletLine.count()) await tabletLine.getByRole('button', { name: 'Nicht hier' }).click()
await tablet.page.reload()
const notice = tablet.page.locator('[role="tabpanel"] [data-drive-sealed]')
await notice.waitFor({ timeout: 15_000 }).catch(() => undefined)
await tablet.page.waitForTimeout(5_000)
check('„Nicht hier“ gilt: die Zeile kommt nicht wieder', (await tabletLine.count()) === 0)
check('… die Merkliste sagt, dass die Listen in Drive verschlüsselt sind, mit dem Knopf dorthin', (await notice.getByRole('button', { name: 'Sperre eingeben …' }).count()) === 1)
await tablet.page.screenshot({ path: `${OUT}pin-abgelehnt-merkliste.png` })
if (await notice.count()) await notice.getByRole('button', { name: 'Sperre eingeben …' }).click()
else await openPin(tablet)
const tabletOffer = tablet.sheet.locator('[data-pin-offer]')
await tabletOffer.waitFor({ timeout: 10_000 }).catch(() => undefined)
await tablet.page.waitForTimeout(500)
check('… und unter „Sperre“ steht das Angebot auch nach dem Ablehnen', (await tabletOffer.getByRole('button', { name: 'PIN übernehmen' }).count()) === 1)
await tablet.page.screenshot({ path: `${OUT}pin-abgelehnt-einstellungen.png` })
if (await tabletOffer.count()) {
  await tabletOffer.getByRole('button', { name: 'PIN übernehmen' }).click()
  await pad(tablet.sheet, '135790')
  await tablet.sheet.getByText('gilt jetzt auch auf diesem Gerät').waitFor({ timeout: 20_000 }).catch(() => undefined)
}
await tablet.page.waitForFunction(() => (localStorage.getItem('sondra:saved_links') ?? '').includes('Titel Laptop'), null, { timeout: 15_000 }).catch(() => undefined)
await tablet.page.keyboard.press('Escape')
check('Übernommen: das Gerät gleicht wieder ab', await tablet.page.evaluate(() => (localStorage.getItem('sondra:saved_links') ?? '').includes('Titel Laptop')))
// The list is here before the round is through with writing: the note goes with the end of the round.
await notice.waitFor({ state: 'detached', timeout: 15_000 }).catch(() => undefined)
check('… und der Hinweis ist weg', (await notice.count()) === 0, (await tablet.page.locator('[role="tabpanel"]').getByText(/Google Drive/).allInnerTexts()).join(' | ').slice(0, 200))
// The window „Google Drive“ says it once, not at every switch.
await tablet.context.close()
const window2 = await device('Titel Fenster')
await window2.page.locator('[role="tabpanel"] [data-drive-sealed]').waitFor({ timeout: 15_000 }).catch(() => undefined)
await window2.page.locator('header').getByRole('button', { name: /Drive/ }).first().click()
const driveWindow = window2.page.locator('dialog[open]')
await driveWindow.locator('[data-drive-sealed]').waitFor({ timeout: 10_000 }).catch(() => undefined)
await window2.page.waitForTimeout(1500)
check('Das Fenster „Google Drive“ sagt es einmal, mit demselben Knopf', (await driveWindow.locator('[data-drive-sealed]').count()) === 1 && (await driveWindow.getByRole('button', { name: 'Sperre eingeben …' }).count()) === 1)
await window2.page.screenshot({ path: `${OUT}pin-drive-fenster.png` })
if (await driveWindow.locator('[data-drive-sealed]').count()) await driveWindow.getByRole('button', { name: 'Sperre eingeben …' }).click()
await window2.sheet.locator('[data-pin-offer]').waitFor({ timeout: 10_000 }).catch(() => undefined)
check('… der auch von dort zur Sperre führt', await window2.sheet.locator('[data-pin-offer]').isVisible().catch(() => false))
await window2.context.close()

/* -- Taken away on the laptop: gone on the phone too ---------------------------------------------------------------- */
await openPin(laptop)
await laptop.sheet.getByRole('button', { name: 'PIN entfernen' }).click()
await pad(laptop.sheet, '135790')
await laptop.sheet.getByText('PIN entfernt').waitFor({ timeout: 20_000 })
await laptop.page.waitForTimeout(1500)
check('PIN entfernt: Drive sagt es allen', record()?.mode === 'removed')
check('… und die Listen liegen wieder wie zuvor in Drive, mit den Serien beider Geräte', await until(() => sealed().length === 0 && inDrive('Titel Laptop').length === 1 && inDrive('Titel Handy').length === 1), `verschlüsselt: ${sealed()}`)
await openPin(phone)
await phone.page.waitForFunction(() => !localStorage.getItem('sondra:sperre'), null, { timeout: 15_000 }).catch(() => undefined)
await phone.page.keyboard.press('Escape')
await phone.page.reload()
await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('… und das Handy öffnet ohne PIN, die Merkliste wieder lesbar', (await phone.page.locator('[data-sperre]').count()) === 0 && (await phone.page.locator('[role="tabpanel"]').getByText('Titel Handy').first().isVisible()))

/* -- The account's PIN is lost ------------------------------------------------------------------------------------- */
await phone.context.close()
await laptop.page.keyboard.press('Escape')
await openPin(laptop)
await laptop.sheet.getByRole('button', { name: 'PIN festlegen' }).click()
await pad(laptop.sheet, '864209')
await laptop.sheet.getByRole('button', { name: 'Weiter' }).click()
await pad(laptop.sheet, '864209')
await laptop.sheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
await allLaptop.click()
await until(() => sealed().includes('Sondra-Merkliste.sqlite'))
await laptop.context.close()
/* -- Sealed, but the lock is not in Drive any more ----------------------------------------------------------------- */
const orphan = lists().find((file) => file.name === 'Sondra-Merkliste.sqlite' && !file.trashed)
const pinFile = [...driveFiles.values()].find((entry) => entry.name === 'Sondra-Sperre.json')
const pinBytes = pinFile.bytes
pinFile.trashed = true
const alone = await device('Titel Allein')
await alone.page.locator('[role="tabpanel"] [data-drive-sealed]').getByRole('button', { name: 'Sperre eingeben …' }).click({ timeout: 15_000 }).catch(() => openPin(alone))
const shut = alone.sheet.locator('[data-pin-shut]')
await shut.getByRole('button').first().waitFor({ timeout: 15_000 }).catch(() => undefined)
await alone.page.waitForTimeout(500)
check('Liegt die Sperre nicht mehr in Drive, sagt „Sperre“, was dann hilft', (await shut.count()) === 1 && (await shut.getByRole('button', { name: 'Dieses Gerät gibt es nicht mehr?' }).count()) === 1 && sealed().includes(orphan.name))
await alone.page.screenshot({ path: `${OUT}pin-ohne-sperre.png` })
await alone.context.close()
pinFile.trashed = false
pinFile.bytes = pinBytes
const fresh = await device('Titel Neu')
await fresh.page.locator('[data-pin-share-line]').getByRole('button', { name: 'Übernehmen …' }).click({ timeout: 20_000 })
const offer = fresh.sheet.locator('[data-pin-offer]')
await offer.getByRole('button', { name: 'PIN vergessen?' }).click()
await fresh.page.screenshot({ path: `${OUT}pin-vergessen-konto.png` })
check('PIN des Kontos vergessen: Sondra sagt zuerst, was das heisst', (await offer.getByText('in den Papierkorb von Drive').count()) === 1 && sealed().includes('Sondra-Merkliste.sqlite'))
await offer.getByRole('button', { name: 'In Drive neu beginnen' }).click()
check('… dann beginnen die Listen in Drive neu, mit dem, was dieses Gerät hat', await until(() => sealed().length === 0 && inDrive('Titel Neu').length === 1), `verschlüsselt: ${sealed()} · da: ${lists().map((file) => file.name)}`)
check('… die alten liegen im Papierkorb, und die Sperre gilt nicht mehr für das Konto', [...driveFiles.values()].some((file) => file.trashed && file.name === 'Sondra-Merkliste.sqlite') && record()?.mode === 'local')
await fresh.context.close()
check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
