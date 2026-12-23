// The line between two devices (1.3.10, `src/lib/deviceLink.ts`): the phone steers the laptop's player — asked for
// there, by itself once trusted —, and both watch one film held to one timeline, fetched from the other device when it
// is not here. Locked, „Geräte“ answers nothing by itself. Drive is only the post; the line is WebRTC, for real.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { BASE, OUT, check, drive, finish, harmless, launch } from './lib.mjs'

const film = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'film.webm'))
const browser = await launch(['--disable-features=WebRtcHideLocalIpsWithMdns'])
const errors = []
async function device(name, phone) {
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 }, hasTouch: phone, serviceWorkers: 'block' })
  await context.route('https://www.googleapis.com/**', drive)
  await context.addInitScript(() => {
    if (localStorage.getItem('e2e:prepared')) return
    localStorage.setItem('e2e:prepared', '1')
    localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: false, lesen: false, kalender: false, weiter: false, tagebuch: false }))
    localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
    localStorage.setItem('sondra:geraete:an', '1')
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => harmless(e) || errors.push(`${name}: ${e}`))
  await page.goto(`${BASE}#geraete`)
  const rename = page.getByRole('button', { name: 'Umbenennen' })
  await rename.waitFor({ timeout: 25_000 })
  await rename.click()
  await page.locator('[role="tabpanel"] input[type="text"], [role="tabpanel"] input:not([type])').first().fill(name)
  await page.keyboard.press('Enter')
  return page
}
const row = (page, name) => page.locator('[role="tabpanel"] li').filter({ hasText: name })
const until = async (test, timeout = 15_000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await test()) return true
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  return false
}
const player = (page) =>
  page.evaluate(() => {
    const v = document.querySelector('.sondra-player video')
    return v ? { on: !v.paused, t: v.currentTime, volume: v.volume, muted: v.muted, ready: v.readyState } : null
  })
const act = (page, what) =>
  page.evaluate((what) => {
    const v = document.querySelector('.sondra-player video')
    if (what === 'play') return void v.play()
    if (what === 'pause') return v.pause()
    v.currentTime = what
  }, what)

const laptop = await device('Laptop', false)
const phone = await device('Handy', true)
await laptop.reload()
await phone.reload()
await row(phone, 'Laptop').waitFor({ timeout: 25_000 })
await row(laptop, 'Handy').waitFor({ timeout: 25_000 })

/* -- Nothing in the player yet: asked for, allowed, said ------------------------------------------------------------ */
await row(phone, 'Laptop').getByRole('button', { name: 'Fernbedienung' }).click()
check('Das Handy sagt, was auf dem Laptop zu tun ist', await phone.getByText('Bestätigen Sie auf „Laptop“', { exact: false }).waitFor({ timeout: 8000 }).then(() => true, () => false))
const ask = laptop.locator('[data-link-ask="remote"]')
await ask.waitFor({ timeout: 25_000 })
check('Der Laptop fragt, bevor er sich bedienen lässt', /Handy/.test(await ask.innerText()))
await ask.getByRole('switch', { name: 'Dieses Gerät künftig ohne Nachfrage' }).click()
await ask.getByRole('button', { name: 'Zulassen' }).click()
await phone.locator('[data-remote-empty]').waitFor({ timeout: 30_000 })
check('Verbunden; ohne Film sagt die Fernbedienung genau das', true)

/* -- Steering --------------------------------------------------------------------------------------------------------- */
await laptop.evaluate(() => (location.hash = '#abspielen'))
await laptop.locator('[role="tabpanel"] input[type=file]').first().setInputFiles([
  { name: 'Folge 1.webm', mimeType: 'video/webm', buffer: film },
  { name: 'Folge 2.webm', mimeType: 'video/webm', buffer: Buffer.concat([film, Buffer.alloc(8)]) },
])
const title = phone.locator('[data-remote-title]')
await title.waitFor({ timeout: 10_000 })
check('Der Film auf dem Laptop erscheint auf dem Handy', (await title.innerText()) === 'Folge 1')
await until(async () => (await player(laptop))?.ready >= 3)
await act(laptop, 'pause')
await laptop.waitForTimeout(300)
const pad = phone.locator('dialog[open]')
await pad.getByRole('button', { name: 'Abspielen', exact: true }).click()
check('Abspielen am Handy spielt auf dem Laptop', await until(async () => (await player(laptop)).on))
await pad.getByRole('button', { name: 'Zehn Sekunden vor' }).click()
check('+10 springt', await until(async () => (await player(laptop)).t >= 10))
await pad.getByRole('button', { name: 'Anhalten' }).click()
check('Anhalten hält an', await until(async () => !(await player(laptop)).on))
await pad.getByLabel('Lautstärke').fill('0.3')
check('Die Lautstärke geht mit', await until(async () => Math.abs((await player(laptop)).volume - 0.3) < 0.01))
await phone.screenshot({ path: `${OUT}fernbedienung.png` })
await pad.getByRole('button', { name: 'Nächster Titel' }).click()
check('Nächste Folge: auf dem Laptop offen, am Handy genannt', await until(async () => (await title.innerText()) === 'Folge 2'))
await laptop.locator('[data-steered]').waitFor({ timeout: 4000 })
check('Der Laptop sagt, dass er bedient wird, und kann es beenden', true)
await laptop.locator('[data-steered]').getByRole('button', { name: 'Beenden' }).click()
check('Dort beendet: das Handy sagt es', await phone.getByText('Auf „Laptop“ beendet.').first().waitFor({ timeout: 8000 }).then(() => true, () => false))

/* -- Again, by itself ---------------------------------------------------------------------------------------------------- */
await phone.locator('dialog[open]').getByRole('button', { name: 'Erneut verbinden' }).click()
await title.waitFor({ timeout: 40_000 })
check('„Künftig ohne Nachfrage“: diesmal fragt der Laptop nicht', (await laptop.locator('[data-link-ask]').count()) === 0)
await phone.locator('dialog[open]').getByRole('button', { name: 'Fernbedienung beenden' }).click()
await until(async () => (await laptop.locator('[data-steered]').count()) === 0)

/* -- Watching together: the phone has no copy and fetches it ---------------------------------------------------------- */
await laptop.getByRole('button', { name: 'Gemeinsam schauen …' }).click()
await laptop.getByRole('menuitem', { name: /Handy/ }).click()
const invite = phone.locator('[data-link-ask="together"]')
await invite.waitFor({ timeout: 25_000 })
check('Das Handy wird gefragt und sieht, welcher Film', /Folge 2\.webm/.test(await invite.innerText()))
await invite.getByRole('button', { name: 'Mitschauen' }).click()
const fetchIt = phone.getByRole('button', { name: 'Von „Laptop“ holen' })
await fetchIt.waitFor({ timeout: 30_000 })
check('Der Film ist auf dem Handy nicht da: es bietet an, ihn zu holen', true)
await fetchIt.click()
check('Geholt ohne zweite Frage, beide im Takt', await until(async () => (await phone.locator('[data-together="even"]').count()) === 1 && (await laptop.locator('[data-together="even"]').count()) === 1, 45_000))
await act(laptop, 5)
await act(laptop, 'play')
const apart = async () => {
  const [a, b] = await Promise.all([player(laptop), player(phone)])
  return { both: a.on && b.on, gap: Math.abs(a.t - b.t), a: a.t, b: b.t }
}
check('Der Laptop spielt: das Handy auch', await until(async () => (await apart()).both))
await laptop.waitForTimeout(3500)
let gap = await apart()
check('… an derselben Stelle (unter 0,3 s, hier samt der Zeit des Messens)', gap.both && gap.gap < 0.3 && gap.a > 7, JSON.stringify(gap))
await act(phone, 'pause')
check('Das Handy hält an: der Laptop auch', await until(async () => !(await player(laptop)).on))
gap = await apart()
check('… an derselben Stelle', gap.gap < 0.15, JSON.stringify(gap))
await act(phone, 15)
check('Das Handy springt: der Laptop auch', await until(async () => Math.abs((await player(laptop)).t - 15) < 0.2))
await laptop.screenshot({ path: `${OUT}gemeinsam.png` })
await phone.locator('[data-together]').getByRole('button', { name: 'Beenden' }).click()
check('Beendet: der Laptop sagt es', await laptop.getByText('Auf „Handy“ beendet.').first().waitFor({ timeout: 8000 }).then(() => true, () => false))

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
