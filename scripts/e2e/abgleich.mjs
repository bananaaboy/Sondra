// The same on every device (1.3.8, `src/lib/driveShared.ts`): the Kalender's own entries, „Weiter bei“ of the player
// and Wrapped's journal travel through three small files in Drive (`Sondra/Kalender`, `Sondra/Abspielen`,
// `Sondra/Wrapped`). Two devices with the same account: each brings what it has, both end with all of it; a deletion
// on one stays deleted on the other; a place left on the laptop is offered on the phone; three switches turn it off.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { BASE, OUT, check, drive as fakeDrive, files as driveFiles, finish, harmless, launch } from './lib.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const now = Date.now()
const year = new Date(now).getFullYear()

// A film long enough for „Weiter bei“ (a place counts from 15 s in to 15 s before the end): made with the system's
// FFmpeg where there is one, otherwise the 30-s film of the other scenarios, and the check on the offer is left out.
let film = fs.readFileSync(path.join(here, 'film.webm'))
let filmLong = false
{
  const out = path.join(os.tmpdir(), `sondra-abgleich-${process.pid}.webm`)
  const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10', '-t', '90', '-c:v', 'libvpx', '-b:v', '60k', out], { timeout: 120_000 })
  if (made.status === 0 && fs.existsSync(out)) {
    film = fs.readFileSync(out)
    filmLong = true
    fs.rmSync(out, { force: true })
  }
}
const placeKey = `Film.webm|${film.length}`

const today = (() => {
  const d = new Date(now)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()
const event = (id, title, updatedAt) => ({ id, title, date: today, repeat: 'none', updatedAt })
const act = (id, k, t, s) => ({ id, k, t, s, n: k === 'ep' ? 24 : 30 })

const browser = await launch()
const errors = []

async function device(name, seed) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await context.route('https://www.googleapis.com/**', fakeDrive)
  await context.addInitScript((seed) => {
    if (localStorage.getItem('e2e:prepared')) return
    localStorage.setItem('e2e:prepared', '1')
    localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: false, lesen: false, ...(seed.drive ?? {}) }))
    localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
    for (const [key, value] of Object.entries(seed.store ?? {})) localStorage.setItem(key, JSON.stringify(value))
  }, seed)
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(`${name}: ${String(e)}`)
  })
  return { context, page }
}

const read = (page, key) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), key)
const inDrive = (name) => {
  const file = [...driveFiles.values()].find((entry) => entry.name === name && !entry.trashed)
  return file ? JSON.parse(file.bytes.toString('utf8')) : null
}
const until = async (what, test, timeout = 15_000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await test()) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  console.log(`  (gewartet auf: ${what})`)
  return false
}
/** The window goes to the background, as when the laptop is closed: what waits goes to Drive now. */
const background = (page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })

/* -- The laptop brings its calendar and journal ------------------------------------------------------------------- */
const laptop = await device('Laptop', {
  store: {
    'sondra:kalender': [event('kal-zahnarzt', 'Zahnarzt', now - 60_000), event('kal-kino', 'Kino', now - 50_000)],
    'sondra:lesen:tagebuch': { v: 1, since: now - 86_400_000, years: { [year]: [act('ep:frieren:1:1', 'ep', now - 7200_000, 'Frieren'), act('ep:frieren:1:2', 'ep', now - 3600_000, 'Frieren')] } },
  },
})
await laptop.page.goto(BASE)
await laptop.page.locator('header [data-settings-button]').waitFor({ timeout: 20_000 })
check(
  'Das erste Gerät legt Kalender und Tagebuch in Drive ab',
  await until('Dateien in Drive', () => inDrive('Sondra-Kalender.json')?.events?.length === 2 && inDrive('Sondra-Tagebuch.json')?.years?.[year]?.length === 2),
)
check('… ohne Datei für „Weiter bei“, solange es keine Stelle gibt', inDrive('Sondra-Weiter.json') === null)

/* -- The phone brings its own: both end with all of it ------------------------------------------------------------ */
const phone = await device('Handy', {
  store: {
    'sondra:kalender': [event('kal-training', 'Training', now - 40_000)],
    'sondra:lesen:tagebuch': { v: 1, since: now - 3600_000, years: { [year]: [act('ep:frieren:1:2', 'ep', now - 3000_000, 'Frieren'), act('ch:solo:Kapitel 1', 'ch', now - 1800_000, 'Solo')] } },
  },
})
await phone.page.goto(`${BASE}#kalender`)
await phone.page.getByRole('heading', { name: 'Kalender' }).waitFor({ timeout: 20_000 })
check('Das Handy bekommt die Einträge des Laptops dazu', await until('Kalender auf dem Handy', async () => (await read(phone.page, 'sondra:kalender'))?.length === 3))
check('… und zeigt sie in der Woche, ohne Neuladen', await until('Kino in der Woche', async () => (await phone.page.getByRole('button', { name: /Kino/ }).count()) > 0, 5000))
await until('Tagebuch auf dem Handy', async () => (await read(phone.page, 'sondra:lesen:tagebuch'))?.years?.[year]?.length === 3)
const phoneLog = await read(phone.page, 'sondra:lesen:tagebuch')
check(
  'Tagebuch: Folgen vom Laptop und das Kapitel vom Handy ergeben ein Jahr, dieselbe Folge einmal',
  phoneLog?.years?.[year]?.length === 3 && phoneLog.years[year].filter((entry) => entry.id === 'ep:frieren:1:2').length === 1,
  JSON.stringify(phoneLog?.years?.[year]?.map((entry) => entry.id)),
)
check('Drive hält danach alles von beiden', await until('Vereinigung in Drive', () => inDrive('Sondra-Kalender.json')?.events?.length === 3 && inDrive('Sondra-Tagebuch.json')?.years?.[year]?.length === 3))

/* -- Deleted on the phone, deleted on the laptop ------------------------------------------------------------------ */
await phone.page.getByRole('button', { name: /Kino/ }).first().click()
await phone.page.getByRole('button', { name: 'Löschen', exact: true }).click()
await phone.page.getByRole('button', { name: 'Wirklich löschen?' }).click()
check('Das Handy löscht „Kino“; nach einem Moment steht es auch in Drive nicht mehr', await until('Löschen in Drive', () => inDrive('Sondra-Kalender.json')?.events?.length === 2 && 'kal-kino' in (inDrive('Sondra-Kalender.json')?.removed ?? {})))

await laptop.page.reload()
await laptop.page.locator('header [data-settings-button]').waitFor({ timeout: 20_000 })
check(
  'Der Laptop bekommt Training dazu, und „Kino“ kommt von ihm nicht zurück',
  await until('Laptop nach dem Löschen', async () => {
    const events = (await read(laptop.page, 'sondra:kalender')) ?? []
    return events.length === 2 && events.some((entry) => entry.id === 'kal-training') && !events.some((entry) => entry.id === 'kal-kino')
  }),
)
check('… und schreibt „Kino“ auch nicht wieder nach Drive', !inDrive('Sondra-Kalender.json')?.events?.some((entry) => entry.id === 'kal-kino'))
// The journal comes last of the three files.
check(
  'Der Laptop hat jetzt auch das Kapitel vom Handy im Tagebuch',
  await until('Tagebuch am Laptop', async () => (await read(laptop.page, 'sondra:lesen:tagebuch'))?.years?.[year]?.some((entry) => entry.id === 'ch:solo:Kapitel 1')),
)

/* -- „Weiter bei“: left on the laptop, offered on the phone ------------------------------------------------------- */
await laptop.page.evaluate(() => (location.hash = '#abspielen'))
await laptop.page.locator('[role="tabpanel"] input[type=file]').first().setInputFiles({ name: 'Film.webm', mimeType: 'video/webm', buffer: film })
await laptop.page.waitForFunction(() => document.querySelector('.sondra-player video')?.readyState >= 1, null, { timeout: 20_000 })
const leaveAt = filmLong ? 40 : 20
await laptop.page.evaluate(async (at) => {
  const video = document.querySelector('.sondra-player video')
  video.muted = true
  video.currentTime = at
  await video.play().catch(() => undefined)
  await new Promise((resolve) => setTimeout(resolve, 600))
  video.pause()
}, leaveAt)
const leftAt = (await read(laptop.page, 'sondra:abspielen:stellen'))?.[placeKey]?.s ?? 0
check('Angehalten: der Laptop merkt sich die Stelle', leftAt >= leaveAt, String(leftAt))
check('… geht aber nicht nach jeder Sekunde nach Drive (höchstens alle 30 s)', inDrive('Sondra-Weiter.json') === null)
await background(laptop.page)
check('Das Fenster geht in den Hintergrund: die Stelle ist sofort in Drive', await until('Stelle in Drive', () => (inDrive('Sondra-Weiter.json')?.places?.[placeKey]?.s ?? 0) >= leaveAt))

await phone.page.evaluate(() => (location.hash = '#abspielen'))
await phone.page.locator('[role="tabpanel"] input[type=file]').first().setInputFiles({ name: 'Film.webm', mimeType: 'video/webm', buffer: film })
check('Das Handy kennt die Stelle des Laptops, sobald der Film offen ist', await until('Stelle auf dem Handy', async () => ((await read(phone.page, 'sondra:abspielen:stellen'))?.[placeKey]?.s ?? 0) >= leaveAt))
if (filmLong) {
  check('… und bietet „Weiter bei“ an', await until('Weiter bei', async () => (await phone.page.getByText('Weiter bei', { exact: false }).count()) > 0, 10_000))
} else {
  console.log('  (kein FFmpeg: das Angebot „Weiter bei“ braucht einen Film über 30 s und wird ausgelassen)')
}
await phone.page.screenshot({ path: `${OUT}abgleich-weiter.png` })

/* -- The switches -------------------------------------------------------------------------------------------------- */
await phone.page.locator('header [data-settings-button]').click()
const sheet = phone.page.locator('[data-settings]')
await sheet.waitFor()
await sheet.locator('[data-settings-nav="drive"]').click()
const switches = ['Kalender über Drive abgleichen', '„Weiter bei“ über Drive abgleichen', 'Wrapped-Tagebuch über Drive abgleichen']
const shown = []
for (const label of switches) shown.push(await sheet.getByRole('switch', { name: label }).isChecked().catch(() => null))
check('Einstellungen → Drive: drei Schalter, alle an', shown.every((on) => on === true), JSON.stringify(shown))
await sheet.getByRole('switch', { name: 'Kalender über Drive abgleichen' }).click()
await phone.page.keyboard.press('Escape')
const before = JSON.stringify(inDrive('Sondra-Kalender.json'))
await phone.page.evaluate(() => (location.hash = '#kalender'))
await phone.page.getByRole('button', { name: 'Eintrag', exact: true }).click()
await phone.page.getByLabel(/^Name/).fill('Nur hier')
await phone.page.getByRole('button', { name: 'Eintragen', exact: true }).click()
await phone.page.waitForTimeout(4000)
check('Kalender aus: ein neuer Eintrag bleibt auf diesem Gerät', JSON.stringify(inDrive('Sondra-Kalender.json')) === before && (await read(phone.page, 'sondra:kalender')).some((entry) => entry.title === 'Nur hier'))

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
