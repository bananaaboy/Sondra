// „Einstellungen“ (1.2.23, `src/components/Settings.tsx`): a window from the gear in the header and from the footer,
// not a tab — appearance, vibration, Google Drive, the PIN, the reader on this device, playing and downloading, the
// session, „Über Sondra“. What it changes is what the places of old change (the same keys).
// Vibration (`src/lib/haptics.ts`): in the app every buzz goes to the app as `{type: 'haptic', kind}` — here a
// stand-in for the app counts them: keys of the PIN pad, a wrong PIN, a switch, a pill; with „Vibration“ off, none.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const watch = (page) =>
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })

/* -- On a computer ---------------------------------------------------------------------------------------------- */
const desk = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
const page = await desk.newPage()
watch(page)
await page.goto(BASE)
const gear = page.locator('header [data-settings-button]')
await gear.waitFor({ timeout: 15_000 })
check('Das Zahnrad steht in der Kopfzeile, kein Reiter heisst „Einstellungen“', (await gear.getAttribute('aria-label')) === 'Einstellungen' && (await page.locator('header nav').getByText('Einstellungen').count()) === 0)
await gear.click()
const sheet = page.locator('[data-settings]')
await sheet.waitFor()
const parts = await sheet.locator('h3').allTextContents()
check('Das Fenster hat Darstellung, Drive, PIN, Lesen, Abspielen und „Über Sondra“', ['Darstellung und Gefühl', 'Google Drive', 'PIN-Schutz', 'Lesen auf diesem Gerät', 'Abspielen und Herunterladen', 'Über Sondra'].every((title) => parts.includes(title)), parts.join(', '))
check('Ohne Handy: Vibration ist ein Satz, kein Schalter', (await sheet.getByRole('switch', { name: 'Vibration' }).count()) === 0 && (await sheet.getByText('kann nicht vibrieren').count()) === 1)
await page.screenshot({ path: `${OUT}einstellungen-computer.png` })

await sheet.getByRole('radio', { name: 'Dunkel' }).click()
// Light and dark cross-fade: the attribute is written once the fade has begun.
await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark', null, { timeout: 3_000 }).catch(() => undefined)
check('Erscheinungsbild „Dunkel“ gilt sofort und bleibt', (await page.evaluate(() => [document.documentElement.getAttribute('data-theme'), localStorage.getItem('sondra:theme')])).every((value) => value === 'dark'))
await sheet.getByRole('radio', { name: 'Rechts' }).click()
await sheet.getByRole('switch', { name: 'Vollbild beim Öffnen eines Kapitels' }).click()
const device = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:leser:geraet') ?? '{}'))
check('Der Leser auf diesem Gerät: Seitenleiste rechts, Vollbild beim Öffnen — dieselbe Einstellung wie im Leser', device.band === 'right' && device.fullscreen === true)
await sheet.getByRole('switch', { name: 'Beim Minimieren pausieren' }).click()
check('Beim Minimieren pausieren: derselbe Schalter wie im Player', (await page.evaluate(() => localStorage.getItem('sondra:pausieren-beim-minimieren'))) !== null)

// The PIN, set in the window itself — and a half-typed entry gone when the window is put away.
await sheet.getByRole('button', { name: 'PIN festlegen' }).click()
for (const digit of '2580') await sheet.getByRole('button', { name: digit, exact: true }).click()
await page.keyboard.press('Escape')
await page.waitForTimeout(400)
await page.locator('footer').getByRole('button', { name: 'Einstellungen' }).click()
await sheet.waitFor()
check('Über die Fusszeile geht dasselbe Fenster auf, und eine halbe PIN-Eingabe ist weg', (await sheet.getByRole('button', { name: 'PIN festlegen' }).count()) === 1 && (await sheet.locator('[data-pin-pad]').count()) === 0)
await sheet.getByRole('button', { name: 'PIN festlegen' }).click()
for (const digit of '2580') await sheet.getByRole('button', { name: digit, exact: true }).click()
await sheet.getByRole('button', { name: 'Weiter' }).click()
for (const digit of '2580') await sheet.getByRole('button', { name: digit, exact: true }).click()
await sheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
check('Der PIN lässt sich in den Einstellungen festlegen', (await page.evaluate(() => localStorage.getItem('sondra:sperre'))) !== null && (await sheet.getByRole('button', { name: 'PIN entfernen' }).count()) === 1)
await sheet.getByRole('button', { name: 'PIN entfernen' }).click()
for (const digit of '2580') await sheet.getByRole('button', { name: digit, exact: true }).click()
await sheet.getByText('PIN entfernt').waitFor({ timeout: 20_000 })
check('… und wieder entfernen', (await page.evaluate(() => localStorage.getItem('sondra:sperre'))) === null)
await desk.close()

/* -- In the app: vibration ---------------------------------------------------------------------------------------- */
const app = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
await app.addInitScript(() => {
  window.__haptics = []
  const port = {
    onmessage: null,
    postMessage(raw) {
      const m = JSON.parse(raw)
      if (m.type === 'haptic') return void window.__haptics.push(m.kind)
      setTimeout(() => port.onmessage?.({ data: JSON.stringify({ id: m.id, answer: m.type === 'opened' ? [] : { ok: false, error: 'rejected' } }) }), 5)
    },
  }
  window.SondraNative = port
})
const phone = await app.newPage()
watch(phone)
await phone.goto(BASE)
const buzzes = () => phone.evaluate(() => window.__haptics.slice())
await phone.locator('header [data-settings-button]').click()
const phoneSheet = phone.locator('[data-settings]')
await phoneSheet.waitFor()
const vibration = phoneSheet.getByRole('switch', { name: 'Vibration' })
check('In der App: „Vibration“ ist ein Schalter, an', (await vibration.count()) === 1 && (await vibration.getAttribute('aria-checked')) === 'true')
await phone.screenshot({ path: `${OUT}einstellungen-handy.png` })

await phoneSheet.getByRole('switch', { name: 'Beim Minimieren pausieren' }).click()
await phoneSheet.getByRole('radio', { name: 'Links' }).click()
let got = await buzzes()
check('Ein Schalter und eine Pille geben je ein kurzes Antippen ans Handy', got.includes('toggle-on') && got.includes('tick'), got.join(','))

await phoneSheet.getByRole('button', { name: 'PIN festlegen' }).click()
await phone.evaluate(() => (window.__haptics.length = 0))
for (const digit of '1470') {
  await phoneSheet.getByRole('button', { name: digit, exact: true }).click()
  await phone.waitForTimeout(40)
}
got = await buzzes()
check('Jede Taste des PIN-Felds gibt ein Antippen', got.filter((kind) => kind === 'tap').length === 4, got.join(','))
await phoneSheet.getByRole('button', { name: 'Weiter' }).click()
for (const digit of '1471') await phoneSheet.getByRole('button', { name: digit, exact: true }).click()
await phoneSheet.getByText('nicht gleich').waitFor({ timeout: 5_000 })
check('Zwei verschiedene Eingaben: das Handy sagt „falsch“', (await buzzes()).includes('error'))
for (const digit of '1470') await phoneSheet.getByRole('button', { name: digit, exact: true }).click()
await phoneSheet.getByRole('button', { name: 'Weiter' }).click()
for (const digit of '1470') await phoneSheet.getByRole('button', { name: digit, exact: true }).click()
await phoneSheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
check('… und beim Festlegen „geschafft“', (await buzzes()).includes('success'))

await vibration.click()
check('Vibration aus: gemerkt', (await phone.evaluate(() => localStorage.getItem('sondra:vibration'))) === 'off' && (await vibration.getAttribute('aria-checked')) === 'false')
await phone.evaluate(() => (window.__haptics.length = 0))
await phoneSheet.getByRole('switch', { name: 'Beim Minimieren pausieren' }).click()
await phoneSheet.getByRole('radio', { name: 'Unten' }).click()
check('… dann bleibt das Handy still', (await buzzes()).length === 0, (await buzzes()).join(','))
await vibration.click()
check('Wieder an: ein Antippen zur Bestätigung', (await buzzes()).includes('toggle-on'))
await app.close()

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
