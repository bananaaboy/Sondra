// „Einstellungen“ (1.2.23, `src/components/Settings.tsx`): a window from the gear in the header and from the footer,
// not a tab — appearance, vibration, Google Drive, the PIN, the reader on this device, playing and downloading, the
// session, „Über Sondra“. What it changes is what the places of old change (the same keys).
// Vibration (`src/lib/haptics.ts`): in the app every buzz goes to the app as `{type: 'haptic', kind}` — here a
// stand-in for the app counts them: keys of the PIN pad, a wrong PIN, a switch, a pill; with „Vibration“ off, none.
import fs from 'node:fs'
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
// The window opens on the click itself, also when nothing of it is here yet: held back, its code comes later.
{
  const slow = await desk.newPage()
  let letGo = () => undefined
  const held = new Promise((resolve) => (letGo = resolve))
  await slow.route(/assets\/SettingsDialog-/, async (route) => (await held, route.continue()))
  await slow.goto(BASE)
  await slow.locator('header [data-settings-button]').click()
  const frame = slow.locator('dialog[open]').filter({ hasText: 'Einstellungen' })
  check('Das Fenster geht sofort auf und sagt „Lädt …“, solange sein Inhalt noch kommt', await frame.getByText('Lädt …').waitFor({ timeout: 5000 }).then(() => true, () => false))
  letGo()
  check('… und füllt sich, ohne sich neu zu öffnen', await frame.locator('[data-settings-nav]').first().waitFor({ timeout: 8000 }).then(() => true, () => false))
  await slow.close()
}
check('Das Zahnrad steht in der Kopfzeile, kein Reiter heisst „Einstellungen“', (await gear.getAttribute('aria-label')) === 'Einstellungen' && (await page.locator('header nav').getByText('Einstellungen').count()) === 0)
await gear.click()
const sheet = page.locator('[data-settings]')
await sheet.waitFor()
const parts = await sheet.locator('[data-settings-nav]').allTextContents()
check('Das Fenster hat Darstellung, Drive, PIN, Geräte, Lesen, Abspielen und „Über Sondra“ — links als Leiste', ['Darstellung', 'Google Drive', 'Sperre', 'Geräte', 'Lesen', 'Abspielen und Herunterladen', 'Über Sondra'].every((title) => parts.some((part) => part.startsWith(title))), parts.join(', '))
check('Am Computer steht gleich „Darstellung“ daneben, mit dem Bild aus Formen', (await sheet.locator('[data-settings-part="darstellung"]').count()) === 1 && (await sheet.locator('[data-settings-part] header .shape-morph').count()) === 3)
// Each part is fetched when it is opened (1.3.10): the window stands before its content does.
await sheet.getByText('kann nicht vibrieren').waitFor()
check('Ohne Handy: Vibration ist ein Satz, kein Schalter', (await sheet.getByRole('switch', { name: 'Vibration' }).count()) === 0 && (await sheet.getByText('kann nicht vibrieren').count()) === 1)
const nav = (id) => sheet.locator(`[data-settings-nav="${id}"]`).click()
// The picture plays along (1.3.1: „die Animation soll besser und interaktiv sein“) — and never turns.
const art = sheet.locator('[data-part-art]')
const artBox = await art.boundingBox()
await page.mouse.move(artBox.x + artBox.width / 2 + 240, artBox.y + artBox.height / 2 + 120)
await page.waitForTimeout(100)
const lean = await art.evaluate((node) => Number(node.style.getPropertyValue('--lean-x')))
check('Das Bild neigt sich zum Zeiger', lean > 0.5, String(lean))
const stepBefore = Number(await art.getAttribute('data-part-art'))
await art.scrollIntoViewIfNeeded()
const pressAt = await art.boundingBox()
await page.mouse.move(pressAt.x + pressAt.width / 2, pressAt.y + pressAt.height / 2)
await page.mouse.down()
await page.mouse.up()
await page.waitForTimeout(100)
check('Gedrückt, nimmt es die nächste Form an', Number(await art.getAttribute('data-part-art')) === stepBefore + 1)
const turned = await sheet.locator('[data-part-art] .shape-morph').evaluateAll((nodes) => nodes.some((node) => /rotate/.test(node.style.transform)))
check('Die Formen drehen sich nicht', !turned)
// Switching parts (1.3.2: „mit einer Drehung reingeflogen … mega unprofessionell“): a quiet fade, no turn.
await nav('drive')
const entry = await sheet.locator('[data-settings-part="drive"]').evaluate((node) => {
  const name = getComputedStyle(node).animationName
  const frames = [...document.styleSheets].flatMap((sheet) => { try { return [...sheet.cssRules] } catch { return [] } }).filter((rule) => rule.name === name).map((rule) => rule.cssText).join(' ')
  return { name, frames }
})
check('Ein Teil kommt ruhig herein, ohne Drehung', entry.name === 'part-in' && !/rotate/.test(entry.frames), JSON.stringify(entry))
await nav('darstellung')

// Festtage (erweitert Schnee aus 1.3.1): Standardzustand nach Datum, Verriegelung bei „Immer“, Zurückstufen, und wie sie auf jeder Grösse stehen.
const FESTTAG_TITLES = [
  ['neujahr', 'Silvester & Neujahr'],
  ['valentin', 'Valentinstag'],
  ['ostern', 'Ostern'],
  ['bundesfeier', '1. August'],
  ['halloween', 'Halloween'],
  ['schnee', 'Schnee'],
  ['weihnachten', 'Weihnachten'],
]
const festtagGroup = (title) => sheet.getByRole('radiogroup', { name: title })
const allFesttagModes = async () => {
  const modes = {}
  for (const [id, title] of FESTTAG_TITLES) {
    const group = festtagGroup(title)
    for (const label of ['Zur Zeit', 'Immer', 'Nie']) {
      if ((await group.getByRole('radio', { name: label }).getAttribute('aria-checked')) === 'true') {
        modes[id] = label
      }
    }
  }
  return modes
}

const season = await page.evaluate(() => {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth() + 1
  const d = now.getDate()
  const a = y % 19
  const b = Math.floor(y / 100)
  const c = y % 100
  const q = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - q - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const r = Math.floor((a + 11 * h + 22 * l) / 451)
  const em = Math.floor((h + l - 7 * r + 114) / 31)
  const ed = ((h + l - 7 * r + 114) % 31) + 1
  const diff = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, em - 1, ed)) / 86_400_000)
  let active = null
  if ((m === 12 && d === 31) || (m === 1 && d >= 1 && d <= 2)) active = 'neujahr'
  else if (m === 2 && d === 14) active = 'valentin'
  else if (diff >= -2 && diff <= 1) active = 'ostern'
  else if (m === 8 && d === 1) active = 'bundesfeier'
  else if (m === 10 && d >= 29 && d <= 31) active = 'halloween'
  else if (m === 12 && d >= 24 && d <= 26) active = 'weihnachten'
  else if (m === 12) active = 'schnee'
  return { month: m, day: d, active, snow: active === 'schnee' || active === 'weihnachten' }
})

const defaultModes = await allFesttagModes()
check(
  'Standardzustand: alle 7 Festtage auf „Zur Zeit“ und passendes Overlay sichtbar',
  (await sheet.locator('[data-festtag-row]').count()) === 7 &&
    FESTTAG_TITLES.every(([id]) => defaultModes[id] === 'Zur Zeit') &&
    (season.active === null
      ? (await page.locator('[data-festtag]').count()) === 0
      : (await page.locator(`[data-festtag="${season.active}"]`).count()) === 1 &&
        (await page.locator(`[data-festtag="${season.active}"]`).evaluate((node) => getComputedStyle(node).pointerEvents)) === 'none') &&
    (await page.locator('[data-snow]').count()) === (season.snow ? 1 : 0) &&
    (!season.snow || (await page.locator('[data-snow]').evaluate((node) => getComputedStyle(node).pointerEvents)) === 'none'),
  JSON.stringify({ season, defaultModes }),
)

await festtagGroup('Halloween').getByRole('radio', { name: 'Immer' }).click()
const halloweenModes = await allFesttagModes()
check(
  'Halloween „Immer“: Girlande, Szene und Blätter ohne Schnee, alle anderen 6 Festtage auf „Nie“',
  (await page.locator('[data-festtag="halloween"]').count()) === 1 &&
    (await page.locator('[data-festtag="halloween"] [data-fest-ornament]').count()) >= 5 &&
    (await page.locator('[data-fest-ground="halloween"] [data-fest-figure]').count()) >= 3 &&
    (await page.locator('[data-fest-weather="halloween"]').count()) === 1 &&
    (await page.locator('[data-snow]').count()) === 0 &&
    (await page.locator('[data-festtag="halloween"]').evaluate((node) => getComputedStyle(node).pointerEvents)) === 'none' &&
    (await page.locator('[data-fest-weather]').evaluate((node) => getComputedStyle(node).pointerEvents)) === 'none' &&
    FESTTAG_TITLES.every(([id]) => halloweenModes[id] === (id === 'halloween' ? 'Immer' : 'Nie')),
  JSON.stringify(halloweenModes),
)
check('Jeder Festtag zeigt in den Einstellungen, wie er aussieht', (await sheet.locator('[data-festtag-row] [data-fest-preview]').count()) === 7 && (await sheet.locator('[data-festtag-row="ostern"] [data-fest-ornament]').count()) >= 3)

// It rests while something scrolls, and the settings just did.
await page.waitForFunction(() => document.getAnimations().some((one) => one.playState === 'running' && one.effect?.target?.closest?.('[data-festtag]')), null, { timeout: 5_000 }).catch(() => undefined)
const festAnims = await page.evaluate(() => {
  const roots = [...document.querySelectorAll('[data-festtag], [data-fest-weather], [data-fest-ground]')]
  const anims = document.getAnimations().filter((anim) => {
    const target = anim.effect && 'target' in anim.effect ? anim.effect.target : null
    return target instanceof Element && roots.some((root) => root.contains(target))
  })
  const meta = new Set(['offset', 'computedOffset', 'easing', 'composite'])
  const bad = []
  for (const anim of anims) {
    for (const frame of anim.effect.getKeyframes()) {
      for (const [prop, value] of Object.entries(frame)) {
        if (meta.has(prop)) continue
        if (prop !== 'transform' && prop !== 'opacity') bad.push(`${prop}:${value}`)
        if (typeof value === 'string' && /var\(/i.test(value)) bad.push(`var:${prop}:${value}`)
      }
    }
  }
  return { ok: anims.length > 5 && bad.length === 0, count: anims.length, bad }
})
check('Der Festtag bewegt sich nur mit transform/opacity', festAnims.ok, `${festAnims.count} Animationen${festAnims.bad.length ? ` (${festAnims.bad.join(', ')})` : ''}`)

// 1.3.18: the garland and the scene have room of their own, at every width: nothing lies over the page, nothing is cut
// off at a side, the page never scrolls sideways, and the garland hangs from the rule of the header without a gap.
await page.keyboard.press('Escape')
await sheet.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => undefined)
const deskSize = page.viewportSize()
for (const [width, height] of [[320, 640], [390, 844], [844, 390], [1440, 900], [2200, 1200]]) {
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(450)
  const wide = []
  for (const id of FESTTAG_TITLES.map(([entry]) => entry)) {
    await page.evaluate((active) => {
      const map = Object.fromEntries(['neujahr', 'valentin', 'ostern', 'bundesfeier', 'halloween', 'schnee', 'weihnachten'].map((one) => [one, one === active ? 'always' : 'off']))
      window.__sondraFesttag?.(map)
    }, id)
    await page.waitForTimeout(80)
    const seen = await page.evaluate((active) => {
      const band = document.querySelector(`[data-festtag="${active}"]`)
      const ground = document.querySelector(`[data-fest-ground="${active}"]`)
      const header = document.querySelector('#root > div > header')
      const main = document.querySelector('main')
      const footer = document.querySelector('footer')
      if (!band || !ground || !header || !main || !footer) return ['fehlt']
      for (const anim of document.getAnimations()) if (band.contains(anim.effect?.target) || ground.contains(anim.effect?.target)) anim.pause()
      const bad = []
      if (Math.abs(band.getBoundingClientRect().top - header.getBoundingClientRect().bottom) > 1.5) bad.push('Lücke unter der Kopfzeile')
      const first = [...main.querySelectorAll('h1, h2, p, button, a, input')].map((node) => node.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0).reduce((low, box) => Math.min(low, box.top), Infinity)
      const ornaments = [...band.querySelectorAll('[data-fest-ornament]')].map((node) => node.getBoundingClientRect())
      if (ornaments.length < 2) bad.push(`nur ${ornaments.length} Anhänger`)
      for (const box of ornaments) {
        if (box.left < -4 || box.right > innerWidth + 4) bad.push('am Rand abgeschnitten')
        if (box.bottom > first + 1) bad.push(`hängt über den Inhalt (${Math.round(box.bottom)} > ${Math.round(first)})`)
      }
      const sorted = ornaments.sort((a, b) => a.left - b.left)
      for (let i = 1; i < sorted.length; i += 1) if (sorted[i].left < sorted[i - 1].right - 6) bad.push('Anhänger liegen übereinander')
      for (const figure of ground.querySelectorAll('[data-fest-figure]')) {
        const box = figure.getBoundingClientRect()
        if (box.left < -1 || box.right > innerWidth + 1) bad.push('Figur abgeschnitten')
        if (Math.abs(box.bottom - footer.getBoundingClientRect().top) > 2) bad.push(`Figur steht nicht auf der Linie (${Math.round(box.bottom - footer.getBoundingClientRect().top)})`)
      }
      if (document.documentElement.scrollWidth > innerWidth) bad.push('Seite läuft seitlich')
      return [...new Set(bad)]
    }, id)
    if (seen.length) wide.push(`${id}: ${seen.join(', ')}`)
  }
  check(`Alle sieben Festtage passen auf ${width} × ${height}`, wide.length === 0, wide.join(' | '))
}
await page.setViewportSize(deskSize)
await gear.click()
await sheet.waitFor()

await festtagGroup('Schnee').getByRole('radio', { name: 'Immer' }).click()
const schneeModes = await allFesttagModes()
check(
  'Schnee „Immer“: Schnee sichtbar, fängt keinen Klick, Halloween und alle anderen auf „Nie“',
  (await page.locator('[data-festtag="schnee"]').count()) === 1 &&
    (await page.locator('[data-snow]').count()) === 1 &&
    (await page.locator('[data-snow]').evaluate((node) => getComputedStyle(node).pointerEvents)) === 'none' &&
    FESTTAG_TITLES.every(([id]) => schneeModes[id] === (id === 'schnee' ? 'Immer' : 'Nie')),
  JSON.stringify(schneeModes),
)

await festtagGroup('Ostern').getByRole('radio', { name: 'Zur Zeit' }).click()
const osternModes = await allFesttagModes()
check(
  'Ostern „Zur Zeit“ während Schnee „Immer“: Schnee stuft automatisch auf „Zur Zeit“ zurück',
  osternModes.schnee === 'Zur Zeit' && osternModes.ostern === 'Zur Zeit',
  JSON.stringify(osternModes),
)

await sheet.locator('[data-festtage-all="off"]').click()
const offModes = await allFesttagModes()
check(
  '„Alle aus“: kein [data-festtag] im DOM und alle 7 stehen auf „Nie“',
  (await page.locator('[data-festtag]').count()) === 0 &&
    (await page.locator('[data-snow]').count()) === 0 &&
    FESTTAG_TITLES.every(([id]) => offModes[id] === 'Nie'),
  JSON.stringify(offModes),
)

await sheet.locator('[data-festtage-all="season"]').click()
const seasonResetModes = await allFesttagModes()
const storedKeys = await page.evaluate(() => [localStorage.getItem('sondra:festtage'), localStorage.getItem('sondra:schnee')])
check(
  '„Alle zur Zeit“: alle 7 zurück auf „Zur Zeit“ und Speicher sauber gelöscht',
  FESTTAG_TITLES.every(([id]) => seasonResetModes[id] === 'Zur Zeit') &&
    storedKeys[0] === null &&
    storedKeys[1] === null &&
    (await page.locator('[data-snow]').count()) === (season.snow ? 1 : 0),
  JSON.stringify({ seasonResetModes, storedKeys }),
)
await page.waitForTimeout(200)
await page.screenshot({ path: `${OUT}einstellungen-computer.png` })

await sheet.getByRole('radio', { name: 'Dunkel' }).click()
// Light and dark cross-fade: the attribute is written once the fade has begun.
await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark', null, { timeout: 3_000 }).catch(() => undefined)
check('Erscheinungsbild „Dunkel“ gilt sofort und bleibt', (await page.evaluate(() => [document.documentElement.getAttribute('data-theme'), localStorage.getItem('sondra:theme')])).every((value) => value === 'dark'))
await nav('lesen')
await sheet.getByRole('radio', { name: 'Rechts', exact: true }).click()
await sheet.getByRole('switch', { name: 'Vollbild beim Öffnen eines Kapitels' }).click()
const device = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:leser:geraet') ?? '{}'))
check('Der Leser auf diesem Gerät: Seitenleiste rechts, Vollbild beim Öffnen — dieselbe Einstellung wie im Leser', device.band === 'right' && device.fullscreen === true)
// The presets of each kind, per hand (1.3.1): a manga on the phone as a strip, then back to Sondra's.
await sheet.getByRole('radio', { name: 'Handy', exact: true }).click()
const manga = sheet.locator('[data-kind-presets="phone"] [data-kind-preset="manga"]')
check('Vorgaben je Art: eine Zeile mit Bild und Worten, zugeklappt', (await manga.locator('[data-kind-toggle] svg').count()) >= 1 && /Seite · von rechts/.test(await manga.innerText()) && (await manga.getByRole('radio').count()) === 0)
await manga.locator('[data-kind-toggle]').click()
check('… ein Klick zeigt die Kacheln mit Bildern', (await manga.getByRole('radio', { name: 'Streifen' }).count()) === 1 && (await manga.locator('[data-tile] svg').count()) >= 5)
await page.screenshot({ path: `${OUT}einstellungen-lesen.png` })
await manga.getByRole('radio', { name: 'Streifen' }).click()
let presets = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:arten') ?? '{}'))
check('Vorgaben je Art und Gerät: Manga am Handy als Streifen, der Computer unberührt', presets.phone?.manga?.mode === 'strip' && !presets.desk?.manga, JSON.stringify(presets))
await manga.getByRole('button', { name: 'Wie Sondra es vorgibt' }).click()
presets = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:arten') ?? '{}'))
check('… und „Wie Sondra es vorgibt“ nimmt es zurück', !presets.phone?.manga, JSON.stringify(presets))
await nav('abspielen')
await sheet.getByRole('switch', { name: 'Beim Minimieren pausieren' }).click()
check('Beim Minimieren pausieren: derselbe Schalter wie im Player', (await page.evaluate(() => localStorage.getItem('sondra:pausieren-beim-minimieren'))) !== null)

// Devices without Drive: the way to Drive is said, and this device's PIN state.
await nav('geraete')
await sheet.locator('[data-device-self]').waitFor()
check('„Geräte“ ohne Drive: zuerst anmelden; dieses Gerät ohne PIN', (await sheet.getByText('Melden Sie sich zuerst').count()) === 1 && (await sheet.locator('[data-device-self]').getByText('ohne PIN').count()) === 1)

// The PIN, set in the window itself — and a half-typed entry gone when the window is put away.
await nav('pin')
await sheet.getByRole('button', { name: 'PIN festlegen' }).click()
for (const digit of '258013') await sheet.getByRole('button', { name: digit, exact: true }).click()
await page.keyboard.press('Escape')
await page.waitForTimeout(400)
await page.locator('footer').getByRole('button', { name: 'Einstellungen' }).click()
await sheet.waitFor()
await nav('pin')
check('Über die Fusszeile geht dasselbe Fenster auf, und eine halbe PIN-Eingabe ist weg', (await sheet.getByRole('button', { name: 'PIN festlegen' }).count()) === 1 && (await sheet.locator('[data-pin-pad]').count()) === 0)
await sheet.getByRole('button', { name: 'PIN festlegen' }).click()
for (const digit of '258013') await sheet.getByRole('button', { name: digit, exact: true }).click()
await sheet.getByRole('button', { name: 'Weiter' }).click()
for (const digit of '258013') await sheet.getByRole('button', { name: digit, exact: true }).click()
await sheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
check('Der PIN lässt sich in den Einstellungen festlegen', (await page.evaluate(() => localStorage.getItem('sondra:sperre'))) !== null && (await sheet.getByRole('button', { name: 'PIN entfernen' }).count()) === 1)
check('Ohne Drive: „Auf allen Geräten“ geht nicht und sagt warum', (await sheet.getByRole('radio', { name: 'Auf allen Geräten' }).isDisabled()) && (await sheet.getByText('Für alle Geräte muss Google Drive verbunden sein.').count()) === 1)
await sheet.getByRole('button', { name: 'PIN entfernen' }).click()
for (const digit of '258013') await sheet.getByRole('button', { name: digit, exact: true }).click()
await sheet.getByText('PIN entfernt').waitFor({ timeout: 20_000 })
check('… und wieder entfernen', (await page.evaluate(() => localStorage.getItem('sondra:sperre'))) === null)

// „Was ist neu“ (1.3.1): the version in hand on top, the two newest open, the rest folded; a search finds items.
await nav('ueber')
await sheet.getByRole('button', { name: 'Was ist neu' }).click()
const news = page.locator('[data-whats-new]')
await news.waitFor()
const unfolded = await news.locator('[data-release] > div > button[aria-expanded="true"]').count()
const folded = await news.locator('[data-release] > div > button[aria-expanded="false"]').count()
check('„Was ist neu“: zwei Fassungen offen, die übrigen gefaltet', unfolded === 2 && folded > 10, `${unfolded} offen, ${folded} gefaltet`)
await news.getByRole('searchbox').fill('Zoom')
const hits = await news.locator('[data-release] li').allTextContents()
check('… die Suche zeigt nur, was passt', hits.length > 0 && hits.every((text) => /zoom/i.test(text)), hits.length + ' Treffer')
await news.getByRole('radio', { name: '1.1' }).click()
check('… und eine Pille je Reihe von Fassungen', (await news.locator('[data-release]').evaluateAll((rows) => rows.every((row) => row.getAttribute('data-release').startsWith('1.1.')))) === true)
await page.screenshot({ path: `${OUT}was-ist-neu.png` })
await desk.close()

/* -- 1.3.6: Globale Schnellsuche & Komplett-Sicherung ------------------------------------------------------------- */
const searchBackup = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  acceptDownloads: true,
  serviceWorkers: 'block',
})
await searchBackup.addInitScript(() => {
  if (sessionStorage.getItem('e2e:search-backup-seeded')) return
  sessionStorage.setItem('e2e:search-backup-seeded', '1')
  localStorage.setItem(
    'sondra:saved_links',
    JSON.stringify([
      {
        id: 'e2e-frieren',
        title: 'Frieren: Nach dem Ende der Reise',
        url: '',
        season: 1,
        episode: 4,
        status: 'watching',
        updatedAt: Date.now(),
      },
    ]),
  )
})
const sbPage = await searchBackup.newPage()
watch(sbPage)
await sbPage.goto(BASE)
const searchBtn = sbPage.locator('header [data-open-search]')
await searchBtn.waitFor({ timeout: 15_000 })

const palette = sbPage.locator('[data-command-palette]')
const searchInput = palette.locator('[data-search-input]')
const sbSheet = sbPage.locator('[data-settings]')

await searchBtn.click()
await searchInput.waitFor({ state: 'visible', timeout: 5_000 })
check(
  'Kopfzeilen-Suchknopf öffnet die globale Schnellsuche',
  (await palette.getAttribute('data-open')) === 'true' && (await palette.isVisible()),
)

await searchInput.fill('Festtage')
const festtageHit = palette.locator('[data-search-result]', { hasText: 'Darstellung & Festtage' }).first()
await festtageHit.waitFor({ state: 'visible', timeout: 5_000 })
check(
  'Suche nach „Festtage“ zeigt den passenden Einstellungs-Treffer',
  (await festtageHit.count()) === 1 && (await festtageHit.getAttribute('data-search-category')) === 'einstellungen',
)
await searchInput.press('Enter')
await sbSheet.locator('[data-settings-part="darstellung"]').waitFor({ state: 'visible', timeout: 10_000 })
check(
  'Enter auf „Festtage“ schliesst die Suche und springt in die Darstellung-Einstellungen',
  (await palette.getAttribute('data-open')) === 'false' && (await sbSheet.locator('[data-settings-part="darstellung"]').isVisible()),
)
await sbPage.keyboard.press('Escape')
await sbSheet.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => undefined)
await sbPage.waitForTimeout(200)

await sbPage.keyboard.press('Control+k')
await searchInput.waitFor({ state: 'visible', timeout: 5_000 })
check(
  'Strg+K öffnet die Schnellsuche',
  (await palette.getAttribute('data-open')) === 'true' && (await palette.isVisible()),
)
await sbPage.keyboard.press('Escape')
await palette.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => undefined)
check(
  'Escape schliesst die Schnellsuche',
  (await palette.getAttribute('data-open')) === 'false' && !(await palette.isVisible()),
)

await sbPage.keyboard.press('Control+k')
await searchInput.waitFor({ state: 'visible', timeout: 5_000 })
await searchInput.fill('Frieren')
const merkHit = palette.locator('[data-search-result][data-search-category="merkliste"]', { hasText: 'Frieren' }).first()
await merkHit.waitFor({ state: 'visible', timeout: 5_000 })
const merkHitText = await merkHit.innerText()
check('Schnellsuche findet die Merkliste-Serie samt Stand', /Frieren/.test(merkHitText) && /S1 · F4/.test(merkHitText), merkHitText)
await merkHit.click()
const seriesHeading = sbPage.getByRole('heading', { name: 'Frieren: Nach dem Ende der Reise' })
await seriesHeading.waitFor({ state: 'visible', timeout: 10_000 })
check(
  'Klick auf den Merkliste-Treffer öffnet die Serie direkt',
  sbPage.url().includes('#serien') &&
    (await seriesHeading.isVisible()) &&
    (await sbPage.getByText(/Staffel 1, Folge 4/).isVisible()),
  sbPage.url(),
)

await searchBtn.click()
await searchInput.waitFor({ state: 'visible', timeout: 5_000 })
await searchInput.fill('Sicherung')
const sicherungHit = palette.locator('[data-search-result]', { hasText: 'Über Sondra & Sicherung' }).first()
await sicherungHit.waitFor({ state: 'visible', timeout: 5_000 })
await sicherungHit.click()
const backup = sbSheet.locator('[data-full-backup]')
await backup.waitFor({ state: 'visible', timeout: 10_000 })
check(
  'Suche nach „Sicherung“ öffnet „Über Sondra“ mit der Komplett-Sicherung',
  (await sbSheet.locator('[data-settings-part="ueber"]').isVisible()) &&
    (await backup.locator('[data-backup-export]').isVisible()) &&
    (await backup.locator('[data-backup-import]').isVisible()),
)

check('Die Sicherung wird von Anfang an mit einem Passwort verschlüsselt', (await backup.getByRole('switch', { name: 'Mit Passwort verschlüsseln' }).getAttribute('aria-checked')) === 'true' && (await backup.locator('[data-backup-export]').isDisabled()))
await backup.getByRole('switch', { name: 'Mit Passwort verschlüsseln' }).click()
const [plainDl] = await Promise.all([
  sbPage.waitForEvent('download'),
  backup.locator('[data-backup-export]').click(),
])
const plainPath = await plainDl.path()
const plainName = plainDl.suggestedFilename()
const plainText = plainPath ? fs.readFileSync(plainPath, 'utf8') : ''
const plainJson = plainText ? JSON.parse(plainText) : null
await backup.locator('[data-backup-export-status]').waitFor({ state: 'visible', timeout: 5_000 })
check(
  'Komplett-Sicherung unverschlüsselt: Download im .sondra-Format mit Merkliste-Bestand',
  /^Sondra-Sicherung-\d{4}-\d{2}-\d{2}\.sondra$/.test(plainName) &&
    plainJson?.kind === 'sondra-komplett' &&
    plainJson?.encrypted === false &&
    Boolean(plainJson?.payload?.merkliste?.items?.some((item) => item.id === 'e2e-frieren')),
  plainName,
)

await backup.getByRole('switch', { name: 'Mit Passwort verschlüsseln' }).click()
await backup.locator('[data-backup-export-password]').fill('geheim-12345')
const [encDl] = await Promise.all([
  sbPage.waitForEvent('download'),
  backup.locator('[data-backup-export]').click(),
])
const encPath = await encDl.path()
const encName = encDl.suggestedFilename()
const encBytes = encPath ? fs.readFileSync(encPath) : Buffer.alloc(0)
const encText = encBytes.toString('utf8')
const encJson = encText ? JSON.parse(encText) : null
await backup.locator('[data-backup-export-status]', { hasText: 'verschlüsselt' }).waitFor({ state: 'visible', timeout: 5_000 })
check(
  'Komplett-Sicherung verschlüsselt: Download verschlüsselt ohne Klartext-Titel',
  /^Sondra-Sicherung-\d{4}-\d{2}-\d{2}\.sondra$/.test(encName) &&
    encJson?.kind === 'sondra-komplett' &&
    encJson?.encrypted === true &&
    typeof encJson?.ciphertext === 'string' &&
    encJson.ciphertext.length > 20 &&
    !encText.includes('Frieren'),
  encName,
)

// Clear local storage and reload so the encrypted import restores into an empty local state.
await sbPage.evaluate(() => localStorage.clear())
await sbPage.goto(BASE)
await sbPage.locator('header [data-settings-button]').waitFor({ timeout: 15_000 })
await sbPage.locator('header [data-settings-button]').click()
await sbSheet.waitFor({ state: 'visible', timeout: 10_000 })
await sbSheet.locator('[data-settings-nav="ueber"]').click()
await backup.waitFor({ state: 'visible', timeout: 10_000 })

const [chooser] = await Promise.all([
  sbPage.waitForEvent('filechooser'),
  backup.locator('[data-backup-import]').click(),
])
await chooser.setFiles({ name: encName, mimeType: 'application/json', buffer: encBytes })
await backup.locator('[data-backup-locked]').waitFor({ state: 'visible', timeout: 10_000 })

await backup.locator('[data-backup-unlock-password]').fill('falsch999')
await backup.locator('[data-backup-unlock]').click()
const backupError = backup.locator('[data-backup-error]')
await backupError.waitFor({ state: 'visible', timeout: 15_000 })
const errorText = await backupError.innerText()
check(
  'Verschlüsselte Sicherung mit falschem Passwort zeigt eine Fehlermeldung',
  errorText.trim().length > 0 && (await backup.locator('[data-backup-preview]').count()) === 0,
  errorText,
)

await backup.locator('[data-backup-unlock-password]').fill('geheim-12345')
await backup.locator('[data-backup-unlock]').click()
const preview = backup.locator('[data-backup-preview]')
await preview.waitFor({ state: 'visible', timeout: 15_000 })
const previewText = (await preview.innerText()).replace(/\s+/g, ' ')
check(
  'Richtiges Passwort öffnet die Vorschau mit Zählern',
  /verschlüsselt/i.test(previewText) && /Serien\s+1\b/.test(previewText) && /Einstellungen\s+enthalten/.test(previewText),
  previewText,
)

await backup.locator('[data-backup-apply]').click()
const backupResult = backup.locator('[data-backup-result]')
await backupResult.waitFor({ state: 'visible', timeout: 10_000 })
const resultText = await backupResult.innerText()
const restoredRaw = await sbPage.evaluate(() => localStorage.getItem('sondra:saved_links') ?? '')
check(
  'Zusammenführen stellt die Sicherung wieder her und zeigt die Erfolgszeile',
  /Zusammengeführt:/.test(resultText) &&
    /Serien \(1 neu\)/.test(resultText) &&
    restoredRaw.includes('Frieren: Nach dem Ende der Reise'),
  resultText,
)
await searchBackup.close()

/* -- In the app: vibration ---------------------------------------------------------------------------------------- */
const app = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
await app.addInitScript(() => {
  window.__haptics = []
  window.__powers = []
  const port = {
    onmessage: null,
    postMessage(raw) {
      const m = JSON.parse(raw)
      if (m.type === 'haptic') return void (window.__haptics.push(m.kind), window.__powers.push(m.power))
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
check('Am Handy steht zuerst die Liste der Teile, kein Teil offen', (await phoneSheet.locator('[data-settings-nav]').count()) === 9 && (await phoneSheet.locator('[data-settings-part]').count()) === 0)
await phone.screenshot({ path: `${OUT}einstellungen-handy.png` })
const phoneNav = async (id) => {
  if (await phoneSheet.locator('[data-settings-back]').count()) await phoneSheet.locator('[data-settings-back]').click()
  await phoneSheet.locator(`[data-settings-nav="${id}"]`).click()
}
await phoneNav('darstellung')
const vibration = phoneSheet.getByRole('switch', { name: 'Vibration' })
await vibration.waitFor()
check('In der App: „Vibration“ ist ein Schalter, an', (await vibration.count()) === 1 && (await vibration.getAttribute('aria-checked')) === 'true')

// „Vibration ausprobieren“ (1.3.18): four things to play with, and every knock as hard as it was.
const powers = () => phone.evaluate(() => window.__powers.filter((power) => typeof power === 'number'))
const quiet = () => phone.evaluate(() => ((window.__haptics.length = 0), (window.__powers.length = 0)))
const said = phoneSheet.locator('[data-play-said]')
const open = async (id) => {
  await phoneSheet.locator(`[data-play="${id}"]`).click()
  await phoneSheet.locator('[data-play-stage]').evaluate((node) => node.scrollIntoView({ block: 'center' }))
  await phone.waitForTimeout(400)
  await quiet()
}
/** Where each shape of the box lies. */
const lying = () => phoneSheet.locator('[data-pit-body]').evaluateAll((all) => all.map((node) => { const box = node.getBoundingClientRect(); const stage = node.parentElement.getBoundingClientRect(); return { x: box.x + box.width / 2 - stage.x, y: box.y + box.height / 2 - stage.y, r: node.offsetWidth / 2, w: stage.width, h: stage.height } }))
const settled = async () => {
  for (let n = 0; n < 40; n += 1) {
    const before = JSON.stringify(await lying())
    await phone.waitForTimeout(500)
    if (JSON.stringify(await lying()) === before) return true
  }
  return false
}
await phoneSheet.locator('[data-play-stage]').evaluate((node) => node.scrollIntoView({ block: 'center' }))
check('Kiste: die Formen fallen hinein und kommen zur Ruhe', (await settled()) && (await lying()).length >= 7)
let pit = await lying()
check('… alle liegen darin, keine über dem Rand', pit.every((one) => one.x >= one.r - 2 && one.x <= one.w - one.r + 2 && one.y >= one.r - 2 && one.y <= one.h - one.r + 2), JSON.stringify(pit.slice(0, 2)))
await quiet()
await phoneSheet.locator('[data-pit-shake]').click()
await phone.waitForTimeout(1600)
let felt = await powers()
check('Schütteln: es prasselt, jeder Stoss so stark wie er war', felt.length >= 6 && new Set(felt).size >= 4 && felt.every((power) => power > 0 && power <= 1), felt.join(' '))
check('… für eine ältere App steht die nächste bekannte Art daneben', (await buzzes()).every((kind) => ['tick', 'tap', 'long'].includes(kind)), (await buzzes()).join(' '))
await settled()
await phone.screenshot({ path: `${OUT}vibration-kiste.png` })
// Thrown: the shape follows the finger, and where the finger was it is no more.
{
  pit = await lying()
  const top = pit.map((one, index) => ({ ...one, index })).sort((a, b) => a.y - b.y)[0]
  const stage = await phoneSheet.locator('[data-pit]').boundingBox()
  await phone.mouse.move(stage.x + top.x, stage.y + top.y)
  await phone.mouse.down()
  await phone.mouse.move(stage.x + 60, stage.y + 60, { steps: 12 })
  await phone.waitForTimeout(250)
  const held = (await lying())[top.index]
  check('Eine Form folgt dem Finger', Math.hypot(held.x - 60, held.y - 60) < 30, `${Math.round(held.x)}, ${Math.round(held.y)}`)
  await phone.mouse.up()
  await settled()
  check('… losgelassen fällt sie wieder', (await lying())[top.index].y > 90)
}
// The phone leaned to the right: everything slides there. Its sensor says so.
const tilt = (x, y, ms) =>
  phone.evaluate(
    async ([ax, ay, time]) => {
      const until = performance.now() + time
      while (performance.now() < until) {
        window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: ax, y: ay, z: 0 } }))
        await new Promise((done) => setTimeout(done, 30))
      }
    },
    [x, y, ms],
  )
await tilt(-9.8, 0, 2500)
pit = await lying()
check('Das Handy gekippt: alles rutscht dorthin', pit.reduce((sum, one) => sum + one.x / one.w, 0) / pit.length > 0.55, String(pit.reduce((sum, one) => sum + one.x / one.w, 0) / pit.length))
check('… und die Zeile sagt es', /Kippen und schütteln/.test(await said.textContent()))
await tilt(0, 9.8, 1500)

await open('polster')
const sheet2 = phoneSheet.locator('[data-bubbles]')
const bubbles = Number(await sheet2.getAttribute('data-bubbles'))
const popped = () => phoneSheet.locator('[data-bubble][data-popped]').count()
{
  const first = await phoneSheet.locator('[data-bubble="0"]').boundingBox()
  const second = await phoneSheet.locator('[data-bubble="3"]').boundingBox()
  await phone.mouse.move(first.x + first.width / 2, first.y + first.height / 2)
  await phone.mouse.down()
  await phone.mouse.move(second.x + second.width / 2, second.y + second.height / 2, { steps: 24 })
  await phone.mouse.up()
}
check('Polster: ein Strich über vier Blasen, vier geplatzt', (await popped()) === 4, String(await popped()))
check('… vier Stösse', (await powers()).length === 4, (await powers()).join(' '))
await phoneSheet.locator('[data-bubble="4"]').focus()
await phone.keyboard.press('Enter')
await phone.keyboard.press('ArrowRight')
await phone.keyboard.press('Space')
check('… auch mit den Tasten', (await popped()) === 6, String(await popped()))
for (let index = 6; index < bubbles; index += 1) await phoneSheet.locator(`[data-bubble="${index}"]`).tap()
await phone.waitForFunction(() => window.__haptics.includes('success'), null, { timeout: 5_000 })
check('Alle geplatzt: die Zeit steht da, „geschafft“', new RegExp(`Alle ${bubbles} in [\\d.’]+ s`).test(await said.textContent()), await said.textContent())
await phone.waitForFunction(() => !document.querySelector('[data-bubble][data-popped]'), null, { timeout: 5_000 })
check('… und ein neues Polster liegt da', (await popped()) === 0)

await open('rad')
await phoneSheet.locator('[data-wheel-spin]').click()
await phone.waitForFunction(() => /spielt es vor/.test(document.querySelector('[data-play-said]')?.textContent ?? ''), null, { timeout: 25_000 })
felt = await powers()
check('Rad: es klickt an jedem Stift vorbei und bleibt auf einem Rhythmus stehen', felt.length > 8 && (await buzzes()).includes('success'), `${felt.length} · ${await said.textContent()}`)
const atLanding = (await buzzes()).length
await phone.waitForTimeout(1800)
check('… und spielt ihn vor', (await buzzes()).length > atLanding, `${atLanding} → ${(await buzzes()).length}`)

await open('rhythmus')
await phoneSheet.locator('[data-rhythm="herz"]').click()
await phone.waitForTimeout(2100)
felt = await powers()
check('Herzschlag: zwei Stösse, der erste fester, im Kreis', felt.length >= 5 && felt[0] === 0.95 && felt[1] === 0.5 && felt[2] === 0.95, felt.join(' '))
await phoneSheet.locator('[data-rhythm="herz"]').click()
await quiet()
await phone.waitForTimeout(1100)
check('… noch einmal gedrückt: still', (await buzzes()).length === 0, (await buzzes()).join(' '))
await phoneSheet.locator('[data-record]').click()
await phoneSheet.locator('[data-pad="5"]').tap()
await phone.waitForTimeout(220)
await phoneSheet.locator('[data-pad="0"]').tap()
await phone.waitForTimeout(220)
await phoneSheet.locator('[data-pad="7"]').tap()
await phone.waitForTimeout(220)
await quiet()
await phoneSheet.locator('[data-record]').click()
await phone.waitForTimeout(1900)
const own = await buzzes()
check('Aufgenommen: der eigene Rhythmus läuft im Kreis', /3 Stösse/.test(await said.textContent()) && own.slice(0, 3).join(',') === 'long,tick,error' && own.length > 4, own.join(','))
await phone.screenshot({ path: `${OUT}vibration-rhythmus.png` })
check('Der Streifen zählt mit', Number(await phoneSheet.locator('[data-play-count]').innerText()) > bubbles)
await phoneSheet.locator('[data-rhythm="eigener"]').click()

// It ends with leaving (1.3.19: „soll stoppen, wenn man aus den Einstellungen geht“): another part, scrolled away, put in
// the pocket, the window closed — a rhythm, a wheel still turning, a box still falling.
const silent = async (label) => {
  await phone.waitForTimeout(60)
  await quiet()
  await phone.waitForTimeout(1700)
  const after = await buzzes()
  check(label, after.length === 0, after.join(','))
}
const play = async (id) => {
  await open('rhythmus')
  await phoneSheet.locator(`[data-rhythm="${id}"]`).click()
  await phone.waitForTimeout(700)
  return (await buzzes()).length
}
check('Ein Rhythmus läuft …', (await play('galopp')) >= 2)
await phoneSheet.locator('[data-settings-back]').click()
await silent('… zurück zur Liste der Einstellungen: still')
await phoneNav('darstellung')
await play('galopp')
await phoneSheet.locator('[data-play-stage]').evaluate((node) => {
  let box = node.parentElement
  while (box && !(box.scrollHeight > box.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
  box.scrollTop = 0
})
await silent('… weggescrollt: still')
await play('galopp')
await phone.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
  document.dispatchEvent(new Event('visibilitychange'))
})
await silent('… Sondra in den Hintergrund gelegt: still')
await phone.evaluate(() => {
  delete document.visibilityState
  document.dispatchEvent(new Event('visibilitychange'))
})
const reopen = async () => {
  await phoneSheet.waitFor({ state: 'hidden' })
  await phone.locator('header [data-settings-button]').click()
  await phoneSheet.waitFor()
  if (!(await phoneSheet.locator('[data-play]').count())) await phoneNav('darstellung')
}
await play('galopp')
await phone.keyboard.press('Escape')
await silent('… die Einstellungen geschlossen: still')
await reopen()
await open('rad')
await phoneSheet.locator('[data-wheel-spin]').click()
await phone.waitForTimeout(500)
check('Das Rad dreht sich …', (await buzzes()).length >= 2)
await phone.keyboard.press('Escape')
await silent('… geschlossen: still, auch sein Gewinn meldet sich nicht')
await reopen()
await open('kiste')
await phoneSheet.locator('[data-pit-shake]').click()
await phone.keyboard.press('Escape')
await silent('Die Kiste geschüttelt und geschlossen: still')
await reopen()

await phoneNav('abspielen')
await phone.evaluate(() => (window.__haptics.length = 0))
await phoneSheet.getByRole('switch', { name: 'Beim Minimieren pausieren' }).click()
await phoneNav('lesen')
await phoneSheet.getByRole('radio', { name: 'Links', exact: true }).click()
let got = await buzzes()
check('Ein Schalter und eine Pille geben je ein kurzes Antippen ans Handy', got.includes('toggle-on') && got.includes('tick'), got.join(','))

await phoneNav('pin')
await phoneSheet.getByRole('button', { name: 'PIN festlegen' }).click()
await phone.evaluate(() => (window.__haptics.length = 0))
for (const digit of '147025') {
  await phoneSheet.getByRole('button', { name: digit, exact: true }).click()
  await phone.waitForTimeout(40)
}
got = await buzzes()
check('Jede Taste des PIN-Felds gibt ein Antippen', got.filter((kind) => kind === 'tap').length === 6, got.join(','))
await phoneSheet.getByRole('button', { name: 'Weiter' }).click()
for (const digit of '147026') await phoneSheet.getByRole('button', { name: digit, exact: true }).click()
await phoneSheet.getByText('nicht gleich').waitFor({ timeout: 5_000 })
check('Zwei verschiedene Eingaben: das Handy sagt „falsch“', (await buzzes()).includes('error'))
for (const digit of '147025') await phoneSheet.getByRole('button', { name: digit, exact: true }).click()
await phoneSheet.getByRole('button', { name: 'Weiter' }).click()
for (const digit of '147025') await phoneSheet.getByRole('button', { name: digit, exact: true }).click()
await phoneSheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
check('… und beim Festlegen „geschafft“', (await buzzes()).includes('success'))

await phoneNav('darstellung')
await vibration.click()
check('Vibration aus: gemerkt', (await phone.evaluate(() => localStorage.getItem('sondra:vibration'))) === 'off' && (await vibration.getAttribute('aria-checked')) === 'false')
await phone.evaluate(() => (window.__haptics.length = 0))
await phoneSheet.getByRole('radio', { name: 'Dunkel' }).click()
await phoneSheet.locator('[data-pit-shake]').click()
await phone.waitForTimeout(1200)
check('… dann bleibt das Handy still, auch beim Ausprobieren', (await buzzes()).length === 0, (await buzzes()).join(','))
await vibration.click()
check('Wieder an: ein Antippen zur Bestätigung', (await buzzes()).includes('toggle-on'))
await app.close()

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
