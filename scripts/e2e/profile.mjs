// Profiles (1.3.2, `src/lib/profiles.ts`, `src/components/Profiles.tsx`): a profile is a view of the Merkliste and of
// „Lesen“ — „Schule“ hides a series, and then it is gone from the Merkliste, the start page and the library, while the
// list itself (and so the Drive file) still holds it. A profile with its own state ticks episodes for itself only.
// Several chosen series go into a profile at once. The main one is never deleted. The profiles travel in
// `Sondra/Profile/Sondra-Profile.json`; which one is in use stays on the device.
import { deflateSync } from 'node:zlib'

import { BASE, FOLDER, OUT, check, create as driveCreate, drive as fakeDrive, files as driveFiles, finish, harmless, launch } from './lib.mjs'

/* -- A small CBZ for „Lesen“ ---------------------------------------------------------------------------------------- */
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}
const png = (w, h, [r, g, b]) => {
  const row = Buffer.alloc(1 + w * 3)
  for (let x = 0; x < w; x += 1) row.set([r, g, b], 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: h }, () => row))
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const zip = (entries) => {
  const parts = []
  const central = []
  let offset = 0
  for (const [name, data] of entries) {
    const n = Buffer.from(name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(n.length, 26)
    parts.push(local, n, data)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(20, 4)
    c.writeUInt16LE(20, 6)
    c.writeUInt32LE(crc32(data), 16)
    c.writeUInt32LE(data.length, 20)
    c.writeUInt32LE(data.length, 24)
    c.writeUInt16LE(n.length, 28)
    c.writeUInt32LE(offset, 42)
    central.push(c, n)
    offset += 30 + n.length + data.length
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, dir, end])
}
const folder = (name, parent) => driveCreate({ name, mimeType: FOLDER, parents: [parent] }).id
const sondra = folder('Sondra', 'root')
let at = folder('Lesen', sondra)
for (const name of ['downloads', 'Haus']) at = folder(name, at)
for (const [title, colour] of [
  ['Sonnenweg', [40, 120, 80]],
  ['Nachtbuch', [120, 40, 80]],
]) {
  const dir = folder(title, at)
  driveCreate({ name: 'Chapter 1.cbz', mimeType: 'application/octet-stream', parents: [dir] }, zip([['001.png', png(200, 300, colour)], ['002.png', png(200, 300, colour)]]))
}

/* -- Devices -------------------------------------------------------------------------------------------------------- */
const now = Date.now()
const items = ['Alpha', 'Beta', 'Geheim'].map((title, i) => ({
  id: `p-${title.toLowerCase()}`,
  title,
  url: '',
  season: 1,
  episode: 1,
  status: 'watching',
  updatedAt: now - i * 60_000,
  seasons: [{ number: 1, episodes: 12, watched: [] }],
  episodeDuration: 24,
}))

const browser = await launch()
const errors = []

async function device(name, list) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await context.route('https://www.googleapis.com/**', fakeDrive)
  await context.addInitScript((list) => {
    if (localStorage.getItem('e2e:prepared')) return
    localStorage.setItem('e2e:prepared', '1')
    localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: false, lesen: false }))
    localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
    if (list) localStorage.setItem('sondra:saved_links', JSON.stringify(list))
  }, list)
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(`${name}: ${String(e)}`)
  })
  return { context, page, panel: page.locator('[role="tabpanel"].panel-root'), sheet: page.locator('[data-settings]') }
}

const titles = async (panel) => (await panel.innerText()).replace(/\s+/g, ' ')
const raw = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sondra:saved_links') ?? '[]'))
const openProfiles = async (who) => {
  await who.page.locator('header [data-settings-button]').click()
  await who.sheet.waitFor()
  await who.sheet.locator('[data-settings-nav="profile"]').click()
  await who.sheet.locator('[data-profile-settings]').waitFor()
}
const closeSettings = async (who) => {
  await who.page.keyboard.press('Escape')
  await who.sheet.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => undefined)
}

/* -- The laptop: only the main profile at first --------------------------------------------------------------------- */
const laptop = await device('Laptop', items)
await laptop.page.goto(`${BASE}#merkliste`)
await laptop.panel.getByText('Geheim').first().waitFor({ timeout: 15_000 })
check('Nur das Hauptprofil: kein Umschalter in der Merkliste', (await laptop.page.locator('[data-profile-switch]').count()) === 0)

/* -- „Schule“: everything except „Geheim“ --------------------------------------------------------------------------- */
await openProfiles(laptop)
check('Das Hauptprofil lässt sich nicht löschen', (await laptop.sheet.locator('[data-profile-delete]').count()) === 0)
await laptop.sheet.locator('[data-profile-new]').click()
const editor = laptop.sheet.locator('[data-profile-edit]')
// 1.3.16: the name can be emptied and typed anew; before, the default jumped back in with the last letter deleted.
const nameField = editor.getByLabel('Name des Profils')
await nameField.click()
for (let i = 0; i < 20; i += 1) await laptop.page.keyboard.press('Backspace')
check('Der Name eines Profils lässt sich ganz löschen', (await nameField.inputValue()) === '', await nameField.inputValue())
await laptop.page.keyboard.type('Meine Schule ')
check('… und neu eintippen, auch mit Leerzeichen', (await nameField.inputValue()) === 'Meine Schule ', await nameField.inputValue())
await nameField.fill('')
await nameField.blur()
check('Leer verlassen: der letzte Name bleibt, kein Vorgabename', (await nameField.inputValue()) === 'Meine Schule', await nameField.inputValue())
await editor.getByLabel('Name des Profils').fill('Schule')
const merkPart = editor.locator('[data-profile-part="merk"]')
await merkPart.getByRole('radio', { name: 'Alles ausser …' }).click()
await merkPart.locator('[data-profile-pick="merk"]').click()
const picker = laptop.page.locator('[data-profile-picker="merk"]')
await picker.waitFor()
check('Die Auswahl zeigt jede Serie der Merkliste, alle angehakt', (await picker.getByRole('checkbox').count()) === 3 && (await picker.locator('[role=checkbox][aria-checked=true]').count()) === 3)
await picker.getByText('Geheim').click()
await picker.locator('[data-profile-apply]').click()
await picker.waitFor({ state: 'hidden' })
await editor.locator('[data-profile-use]').click()
await closeSettings(laptop)

await laptop.page.locator('[data-profile-switch]').waitFor({ timeout: 5_000 })
check('Der Umschalter nennt das Profil, das gilt', /Schule/.test(await laptop.page.locator('[data-profile-switch]').innerText()))
await laptop.page.waitForTimeout(300)
let text = await titles(laptop.panel)
check('In „Schule“ fehlt „Geheim“ in der Merkliste', /Alpha/.test(text) && /Beta/.test(text) && !/Geheim/.test(text))
check('… aber die Liste selbst hält alle drei', (await raw(laptop.page)).length === 3)
await laptop.page.goto(BASE)
await laptop.page.waitForTimeout(800)
check('… und die Startseite nennt „Geheim“ nirgends', !/Geheim/.test(await laptop.page.locator('main').innerText()))
check('Welches Profil gilt, bleibt auf dem Gerät', (await laptop.page.evaluate(() => localStorage.getItem('sondra:profil:aktiv'))) !== null)

/* -- Own state: what „Schule“ ticks stays in „Schule“ -------------------------------------------------------------- */
await laptop.page.goto(`${BASE}#merkliste`)
await openProfiles(laptop)
await laptop.sheet.locator('[data-profile-edit]').locator('[data-profile-part="merk"]').getByRole('radio', { name: 'Eigener Stand' }).click()
await closeSettings(laptop)
await laptop.panel.getByRole('button', { name: /von Alpha als gesehen markieren/ }).first().click()
await laptop.page.waitForTimeout(400)
const alphaRaw = (await raw(laptop.page)).find((item) => item.id === 'p-alpha')
check('Eigener Stand: „+1“ in „Schule“ ändert die Liste des Hauptprofils nicht', (alphaRaw.seasons[0].watched ?? []).length === 0, JSON.stringify(alphaRaw.seasons))
check('… und in „Schule“ ist Folge 1 gesehen', /Folge 2/.test(await titles(laptop.panel)))

/* -- Back to the main; several at once into „Schule“ --------------------------------------------------------------- */
await laptop.page.locator('[data-profile-switch]').getByRole('button').first().click()
await laptop.page.locator('[data-profile-choice="main"]').click()
await laptop.page.waitForTimeout(300)
text = await titles(laptop.panel)
check('Im Hauptprofil ist alles da, „Geheim“ eingeschlossen', /Geheim/.test(text))
check('… und Alpha steht dort weiter bei Folge 1', !/Folge 2/.test((await laptop.panel.getByText('Alpha').first().locator('xpath=ancestor::li[1]').innerText().catch(() => ''))))
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
await laptop.panel.getByText('Geheim').first().click({ modifiers: [modifier] })
await laptop.panel.getByText('Beta').first().click({ modifiers: [modifier] })
const bulk = laptop.page.locator('[data-bulk-dock]')
await bulk.waitFor({ timeout: 5_000 })
await bulk.locator('[data-bulk="profile"]').click()
await bulk.getByRole('group', { name: 'Zu Profil' }).getByRole('button', { name: 'Schule', exact: true }).click()
await bulk.locator('[data-bulk-said]').waitFor({ timeout: 3_000 })
check('Mehrere auf einmal ins Profil „Schule“ — „2 in „Schule““', /2 in „Schule“/.test(await bulk.innerText()))
await laptop.page.keyboard.press('Escape')

/* -- The profiles go to Drive --------------------------------------------------------------------------------------- */
const profileFile = async () => {
  const file = [...driveFiles.values()].find((entry) => entry.name === 'Sondra-Profile.json')
  return file ? JSON.parse(Buffer.from(file.bytes ?? file.data ?? []).toString('utf8') || 'null') : null
}
let saved = null
for (let i = 0; i < 40 && !saved?.profiles?.some?.((p) => p.name === 'Schule' && p.merk.ids.length === 0); i += 1) {
  await laptop.page.waitForTimeout(250)
  saved = await profileFile()
}
const school = saved?.profiles?.find?.((p) => p.name === 'Schule')
check('Die Profile liegen in Drive („Sondra-Profile.json“)', Boolean(school), JSON.stringify(saved)?.slice(0, 300))
check('… mit „Geheim“ wieder in „Schule“ (nichts mehr ausgeblendet)', school?.merk?.mode === 'except' && school.merk.ids.length === 0, JSON.stringify(school?.merk))
check('… und dem eigenen Stand von „Schule“', Boolean(saved && JSON.stringify(saved.overlay ?? {}).includes('p-alpha')))
check('Die Datei kennt die Serien nur mit ihrer Kennung, nicht mit dem Namen', !JSON.stringify(saved).includes('Geheim'))

/* -- „Lesen“ in a profile: only what it is given ------------------------------------------------------------------- */
await openProfiles(laptop)
await laptop.sheet.locator('[data-profile-row]').filter({ hasText: 'Schule' }).click()
await laptop.sheet.locator('[data-profile-edit]').locator('[data-profile-part="lesen"]').getByRole('radio', { name: 'Nur Gewähltes' }).click()
await closeSettings(laptop)
await laptop.page.goto(`${BASE}#lesen`)
await laptop.panel.getByRole('button', { name: /Nachtbuch/ }).first().waitFor({ timeout: 20_000 })
check('Im Hauptprofil zeigt „Lesen“ beide Serien', (await laptop.panel.getByRole('button', { name: /Sonnenweg/ }).count()) > 0)
// 1.3.3: „Lesen“ comes back where it was left — but never to a series the profile in use hides.
await laptop.panel.getByRole('button', { name: /Nachtbuch/ }).first().click()
await laptop.panel.getByRole('heading', { name: /Nachtbuch/ }).first().waitFor({ timeout: 10_000 })
await laptop.page.waitForTimeout(500)
await openProfiles(laptop)
await laptop.sheet.locator('[data-profile-row]').filter({ hasText: 'Schule' }).click()
await laptop.sheet.locator('[data-profile-pick="lesen"]').click()
const lesenPicker = laptop.page.locator('[data-profile-picker="lesen"]')
await lesenPicker.waitFor()
await lesenPicker.getByText('Sonnenweg').click()
await lesenPicker.locator('[data-profile-apply]').click()
await laptop.sheet.locator('[data-profile-use]').click()
await closeSettings(laptop)
await laptop.page.waitForTimeout(400)
text = await titles(laptop.panel)
check('„Schule“ zeigt in „Lesen“ nur „Sonnenweg“', /Sonnenweg/.test(text) && !/Nachtbuch/.test(text), text.slice(0, 200))
await laptop.page.reload()
await laptop.panel.getByRole('button', { name: /Sonnenweg/ }).first().waitFor({ timeout: 20_000 })
await laptop.page.waitForTimeout(600)
text = await titles(laptop.panel)
check('Neu geladen in „Schule“: die zuletzt offene, hier verborgene Serie öffnet sich nicht wieder', !/Nachtbuch/.test(text) && (await laptop.page.locator('[data-reader]').count()) === 0, text.slice(0, 200))
await laptop.page.screenshot({ path: `${OUT}profil-lesen.png` })

/* -- A second device of the account sees the profiles; its own choice stays its own ---------------------------------- */
const phone = await device('Handy', items)
await phone.page.goto(`${BASE}#merkliste`)
await phone.page.locator('[data-profile-switch]').waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Ein zweites Gerät bekommt die Profile über Drive', (await phone.page.locator('[data-profile-switch]').count()) === 1)
check('… und beginnt im Hauptprofil — welches gilt, wählt jedes Gerät', /Hauptprofil/.test(await phone.page.locator('[data-profile-switch]').innerText().catch(() => '')))
await phone.context.close()

/* -- „Nur mit PIN zum Hauptprofil“: shut in „Schule“, nothing about the profiles can be changed --------------------- */
await openProfiles(laptop)
await laptop.sheet.locator('[data-settings-nav="pin"]').click()
await laptop.sheet.getByRole('button', { name: 'PIN festlegen' }).click()
for (const digit of '258013') await laptop.sheet.getByRole('button', { name: digit, exact: true }).click()
await laptop.sheet.getByRole('button', { name: 'Weiter' }).click()
for (const digit of '258013') await laptop.sheet.getByRole('button', { name: digit, exact: true }).click()
await laptop.sheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
await laptop.sheet.locator('[data-settings-nav="profile"]').click()
// Still in „Schule“ and no guard yet: the editor is whole. Guard the main, then go back into „Schule“.
await laptop.sheet.locator('[data-profile-row="main"]').click()
await laptop.sheet.getByRole('switch', { name: /Nur mit Entsperren zum Hauptprofil/ }).click()
await laptop.sheet.locator('[data-profile-locked]').waitFor({ timeout: 5_000 })
check('Mit PIN geschützt: in „Schule“ zeigen die Einstellungen nur noch die Profile zum Wechseln', (await laptop.sheet.locator('[data-profile-locked]').count()) === 1)
check('… kein Löschen, keine Wahl, was es zeigt, keine Auswahl der Serien, kein neues Profil',
  (await laptop.sheet.locator('[data-profile-delete]').count()) === 0 &&
  (await laptop.sheet.getByRole('radio', { name: 'Alles' }).count()) === 0 &&
  (await laptop.sheet.locator('[data-profile-pick]').count()) === 0 &&
  (await laptop.sheet.locator('[data-profile-new]').count()) === 0)
await laptop.sheet.locator('[data-profile-choice="main"]').click()
const pinAsk = laptop.page.locator('[data-profile-pin]')
await pinAsk.waitFor({ timeout: 5_000 })
check('Zum Hauptprofil fragt der PIN', (await pinAsk.count()) === 1)
for (const digit of '111111') await pinAsk.getByRole('button', { name: digit, exact: true }).click()
await pinAsk.getByText('Falscher PIN.').waitFor({ timeout: 10_000 })
await pinAsk.getByRole('button', { name: 'Abbrechen' }).click()
await pinAsk.waitFor({ state: 'hidden', timeout: 5_000 })
check('… ein falscher PIN lässt das Gerät in „Schule“', /Schule/.test(await laptop.page.evaluate(() => JSON.stringify(localStorage.getItem('sondra:profil:aktiv')))) || (await laptop.sheet.locator('[data-profile-locked]').count()) === 1)
await closeSettings(laptop)
// A hash, not a reload: with a PIN set, a reload would stand before the lock screen.
await laptop.page.evaluate(() => (location.hash = '#merkliste'))
await laptop.page.waitForTimeout(600)
await laptop.panel.getByText('Geheim').first().click({ modifiers: [modifier] })
await laptop.panel.getByText('Beta').first().click({ modifiers: [modifier] })
const lockedBulk = laptop.page.locator('[data-bulk-panel="profile"]')
await laptop.page.locator('[data-bulk-dock] [data-bulk="profile"]').click()
await lockedBulk.waitFor({ timeout: 5_000 }).catch(() => undefined)
check('… und in der Auswahl gibt es „Zu Profil“ nicht, nur „Aus „Schule“ nehmen“', (await lockedBulk.getByRole('group', { name: 'Zu Profil' }).count()) === 0 && (await lockedBulk.locator('[data-profile-hide]').count()) === 1, await lockedBulk.innerText().catch(() => '-'))
await laptop.page.keyboard.press('Escape')
await laptop.page.locator('[data-profile-switch]').getByRole('button').first().click()
await laptop.page.locator('[data-closes][data-profile-choice="main"]').click()
await pinAsk.waitFor({ timeout: 5_000 })
for (const digit of '258013') await pinAsk.getByRole('button', { name: digit, exact: true }).click()
await pinAsk.waitFor({ state: 'hidden', timeout: 20_000 })
check('Mit dem richtigen PIN ist das Gerät wieder im Hauptprofil, „Geheim“ inbegriffen', /Geheim/.test(await titles(laptop.panel)))
await laptop.page.evaluate(() => (location.hash = '#lesen'))
await laptop.page.waitForTimeout(600)

/* -- Delete „Schule“: the device goes back to the main, the list stays whole ----------------------------------------- */
await openProfiles(laptop)
await laptop.sheet.locator('[data-profile-row]').filter({ hasText: 'Schule' }).click()
await laptop.sheet.locator('[data-profile-delete]').click()
await laptop.sheet.locator('[data-profile-delete-yes]').click()
await laptop.page.waitForTimeout(300)
check('Gelöscht: nur noch das Hauptprofil', (await laptop.sheet.locator('[data-profile-row]').count()) === 1)
await closeSettings(laptop)
check('… dieses Gerät ist wieder im Hauptprofil, „Lesen“ zeigt beide', /Nachtbuch/.test(await titles(laptop.panel)))
check('… und die Merkliste hält alle drei', (await raw(laptop.page)).length === 3)

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
