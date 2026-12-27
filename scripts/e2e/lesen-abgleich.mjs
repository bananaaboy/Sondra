// The stands of „Lesen“ come from the shared SQLite file in Drive, on every device (1.3.10) — also on one that is
// signed in to Comick: it takes them over without „Lesen“ being open, and sends on to Comick what a device without it
// read. Comick never gets ahead of the file, and a link taken off by hand on one device is off on the other.
import { BASE, check, drive as fakeDrive, files as driveFiles, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const now = Date.now()
const stand = (page, total, at) => ({ page, total, at, mt: at })
const comick = { entries: new Map([['hid-solo', { status: 1, progress: { number: '3' }, rating: null }]]), sent: [] }

async function device(name, store, { withComick = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await context.route('https://www.googleapis.com/**', fakeDrive)
  await context.route(/^https:\/\/comick\.dev\//, (route) => route.abort())
  await context.route('https://api.comick.dev/**', async (route) => {
    const request = route.request()
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Content-Type': 'application/json' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (!withComick) errors.push(`${name} fragte Comick`)
    const hid = /library\/([^/?]+)/.exec(request.url())?.[1]
    if (request.method() === 'GET') return route.fulfill({ status: 200, headers, body: JSON.stringify({ data: comick.entries.get(hid) ?? null }) })
    const body = request.postDataJSON()
    comick.sent.push({ hid, ...body })
    comick.entries.set(hid, { ...comick.entries.get(hid), ...body })
    return route.fulfill({ status: 200, headers, body: '{}' })
  })
  await context.addInitScript(
    ({ store, withComick }) => {
      if (localStorage.getItem('e2e:prepared')) return
      localStorage.setItem('e2e:prepared', '1')
      localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: true, lesen: true }))
      localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
      if (withComick) localStorage.setItem('sondra:comick', JSON.stringify({ clientId: 'c', access: 'a', refresh: 'r', expiresAt: Date.now() + 3600_000, user: 'leser' }))
      for (const [key, value] of Object.entries(store)) localStorage.setItem(key, JSON.stringify(value))
    },
    { store, withComick },
  )
  const page = await context.newPage()
  page.on('pageerror', (e) => harmless(e) || errors.push(`${name}: ${e}`))
  await page.goto(BASE)
  return page
}
const read = (page, key) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), key)
const until = async (test, timeout = 20_000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await test()) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}
/** Put away and taken up again a good while later, as a phone does it. */
const cameBack = (page) =>
  page.evaluate(() => {
    const real = Date.now
    Date.now = () => real() + 30_000
    document.dispatchEvent(new Event('visibilitychange'))
    Date.now = real
  })

/* -- The phone, without Comick, has read further ------------------------------------------------------------------- */
const phone = await device('Handy', {
  'sondra:lesen:stand': { 'solo leveling|chapter 5': stand(19, 20, now - 5000), 'solo leveling|chapter 6': stand(7, 20, now - 4000), 'frieren|chapter 2': stand(9, 10, now - 3000) },
  'sondra:lesen:serien': { 'solo leveling': { rating: 4, status: 'reading', updatedAt: now - 5000 } },
})
const file = () => [...driveFiles.values()].find((entry) => entry.name === 'Sondra-Merkliste.sqlite' && !entry.trashed)
check('Das Handy legt seine Stände in die gemeinsame SQLite, ohne dass „Lesen“ offen ist', await until(() => file()?.bytes.toString('latin1').includes('solo leveling|chapter 6')))

/* -- The laptop, signed in to Comick ---------------------------------------------------------------------------------- */
const laptop = await device(
  'Laptop',
  {
    'sondra:lesen:stand': { 'solo leveling|chapter 1': stand(19, 20, now - 90_000), 'solo leveling|chapter 6': stand(2, 20, now - 80_000) },
    'sondra:comick:links': { 'solo leveling': { hid: 'hid-solo', title: 'Solo Leveling', at: now - 90_000, reported: 1 } },
  },
  { withComick: true },
)
check('Der Laptop mit Comick übernimmt die Stände aus der SQLite, ohne dass „Lesen“ offen ist', await until(async () => (await read(laptop, 'sondra:lesen:stand'))?.['solo leveling|chapter 5']?.page === 19))
const stands = await read(laptop, 'sondra:lesen:stand')
check('… der spätere Stand gewinnt, sein eigener bleibt, auch der einer Serie ohne Comick', stands['solo leveling|chapter 6'].page === 7 && stands['solo leveling|chapter 1'].page === 19 && stands['frieren|chapter 2']?.page === 9, JSON.stringify(stands))
check('… und meldet Comick, was das Handy gelesen hat', await until(() => comick.entries.get('hid-solo').progress?.number === '5'), JSON.stringify(comick.sent))
check('… mit Stand und Sternen', comick.entries.get('hid-solo').status === 1 && comick.entries.get('hid-solo').rating === 8, JSON.stringify(comick.entries.get('hid-solo')))

/* -- The phone knows what was sent, and nobody sends twice ------------------------------------------------------------ */
check('Was gemeldet ist, steht in der SQLite', await until(async () => {
  await cameBack(phone)
  return (await read(phone, 'sondra:comick:links'))?.['solo leveling']?.reported === 5
}))
const count = comick.sent.length
const writes = file().modifiedTime
await cameBack(laptop)
await cameBack(phone)
await laptop.waitForTimeout(2500)
check('Danach ist Ruhe: nichts noch einmal zu Comick, die Datei nicht noch einmal geschrieben', comick.sent.length === count && file().modifiedTime === writes, `${count} → ${comick.sent.length}`)

/* -- Unread on the phone stays unread, whatever Comick says ------------------------------------------------------------- */
await phone.evaluate((at) => {
  const stands = JSON.parse(localStorage.getItem('sondra:lesen:stand'))
  delete stands['solo leveling|chapter 5']
  localStorage.setItem('sondra:lesen:stand', JSON.stringify(stands))
  localStorage.setItem('sondra:lesen:entfernt', JSON.stringify({ 'solo leveling|chapter 5': at }))
}, Date.now())
await phone.reload()
check('Auf dem Handy als ungelesen markiert: auf dem Laptop auch, obwohl Comick Kapitel 5 kennt', await until(async () => {
  await cameBack(laptop)
  return (await read(laptop, 'sondra:lesen:stand'))?.['solo leveling|chapter 5'] === undefined
}))
check('Comick geht dabei nicht rückwärts', comick.entries.get('hid-solo').progress.number === '5')

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
