// The Android app's update in the header: the app fetches the APK and says „ready“ with one
// message. Here that message is lost (as when the page reconnected or the app was in the
// background); the header must still get to „installieren“, by asking itself. At 100 % it says
// that the file is checked, not „100 %“ for good; an installer Android does not open is said.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
await context.addInitScript(() => {
  let status = 'available'
  let percent = 0
  const state = () => ({ status, version: '1.2.8', next: '1.2.10', channel: 'apk', ...(status === 'downloading' ? { percent } : {}) })
  window.__update = { asked: 0, installs: 0 }
  const port = {
    onmessage: null,
    postMessage(raw) {
      const m = JSON.parse(raw)
      const send = (data) => setTimeout(() => port.onmessage?.({ data: JSON.stringify(data) }), 5)
      const reply = (answer) => send({ id: m.id, answer })
      if (m.type === 'update-state') {
        window.__update.asked += 1
        reply(state())
      } else if (m.type === 'update-download') {
        status = 'downloading'
        percent = 0
        reply(state())
        setTimeout(() => ((percent = 40), send({ event: 'update', state: state() })), 300)
        setTimeout(() => ((percent = 100), send({ event: 'update', state: state() })), 700)
        // „ready“ comes — but the message saying so never reaches the page.
        setTimeout(() => (status = 'ready'), 1500)
      } else if (m.type === 'update-install') {
        window.__update.installs += 1
        reply({ ok: false })
      } else if (m.type === 'opened') reply([])
      else reply({ ok: false, error: 'rejected' })
    },
  }
  window.SondraNative = port
})
const page = await context.newPage()
page.on('pageerror', (e) => {
  if (!harmless(e)) errors.push(String(e))
})
await page.goto(BASE)
const header = page.locator('header')
await header.getByRole('button', { name: /Auf 1\.2\.10 aktualisieren/ }).click()
await header.getByText('Update 1.2.10 wird geprüft …').waitFor({ timeout: 5_000 })
check('Bei 100 %: „wird geprüft …“ statt einer stehenden Zahl', (await header.getByText('100 %').count()) === 0)
await page.screenshot({ path: `${OUT}app-update-pruefen.png` })
const install = header.getByRole('button', { name: /1\.2\.10 installieren/ })
await install.waitFor({ timeout: 8_000 }).catch(() => undefined)
check('Ohne die Meldung „fertig“ kommt die Kopfzeile von selbst zu „installieren“', await install.isVisible())
const asked = await page.evaluate(() => window.__update.asked)
await page.waitForTimeout(4500)
check('Danach fragt die Seite nicht weiter nach', (await page.evaluate(() => window.__update.asked)) === asked)
await install.click()
await header.getByText('Erst Sondra das Installieren erlauben, dann noch einmal tippen.').waitFor({ timeout: 3_000 }).catch(() => undefined)
check('Öffnet Android den Installer nicht, sagt die Kopfzeile, was zu tun ist', await header.getByText('Erst Sondra das Installieren erlauben').isVisible())
check('Installieren wurde bei der App erbeten', (await page.evaluate(() => window.__update.installs)) === 1)
await page.screenshot({ path: `${OUT}app-update-erlauben.png` })
await page.setViewportSize({ width: 390, height: 844 })
await page.waitForTimeout(300)
const hint = await header.getByText('Erst Sondra das Installieren erlauben').boundingBox()
check('Handy: der Hinweis liegt ganz im Bild', hint !== null && hint.x >= 0 && hint.x + hint.width <= 390, JSON.stringify(hint))
check('Handy: nichts läuft über den Rand', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
await page.screenshot({ path: `${OUT}app-update-erlauben-handy.png` })
check('Keine Fehler auf der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
