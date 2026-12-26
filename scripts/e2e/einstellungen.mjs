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

// Festtage (erweitert Schnee aus 1.3.1): Standardzustand nach Datum, Verriegelung bei „Immer“, Zurückstufen und WAAPI-Keyframes.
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
  'Halloween „Immer“: Spooky-Overlay ohne Schnee und alle anderen 6 Festtage auf „Nie“',
  (await page.locator('[data-festtag="halloween"]').count()) === 1 &&
    (await page.locator('[data-festtag="halloween"] [data-fest-decor]').count()) >= 1 &&
    (await page.locator('[data-fest-behind="halloween"] [data-fest-actor="ghost"]').count()) >= 1 &&
    (await page.locator('[data-snow]').count()) === 0 &&
    (await page.locator('[data-festtag="halloween"]').evaluate((node) => getComputedStyle(node).pointerEvents)) === 'none' &&
    FESTTAG_TITLES.every(([id]) => halloweenModes[id] === (id === 'halloween' ? 'Immer' : 'Nie')),
  JSON.stringify(halloweenModes),
)

const halloweenAnims = await page.evaluate(() => {
  const root = document.querySelector('[data-festtag="halloween"]')
  const behind = document.querySelector('[data-fest-behind="halloween"]')
  if (!root || !behind) return { ok: false, count: 0, bad: ['kein [data-festtag="halloween"] / [data-fest-behind]'] }
  const anims = document.getAnimations().filter((anim) => {
    const target = anim.effect && 'target' in anim.effect ? anim.effect.target : null
    return target instanceof Element && (root.contains(target) || behind.contains(target))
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
  return { ok: anims.length > 0 && bad.length === 0, count: anims.length, bad }
})
check(
  'Halloween-Animationen laufen via WAAPI nur auf transform/opacity ohne var()',
  halloweenAnims.ok,
  `${halloweenAnims.count} Animationen${halloweenAnims.bad.length ? ` (${halloweenAnims.bad.join(', ')})` : ''}`,
)

// 1.3.7: the figures pass behind the page — never over a heading, a word or a button.
const behindPage = await page.evaluate(() => {
  const behind = document.querySelector('[data-fest-behind="halloween"]')
  const shell = document.querySelector('#root > div')
  if (!behind || !shell) return { ok: false, reason: 'fehlt' }
  const covered = []
  for (const actor of behind.querySelectorAll('[data-fest-actor]')) {
    const animation = document.getAnimations().find((item) => item.effect && 'target' in item.effect && item.effect.target === actor)
    if (!animation) continue
    const timing = animation.effect.getComputedTiming()
    const saved = animation.currentTime
    animation.currentTime = Number(timing.duration) * 0.84 - Number(timing.delay || 0)
    const box = actor.getBoundingClientRect()
    const stack = document.elementsFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    const at = stack.findIndex((node) => actor.contains(node) || node === actor)
    const textAbove = stack.slice(0, Math.max(0, at)).some((node) => node.closest('main') || node.closest('header'))
    const firstMain = stack.findIndex((node) => node.closest('main'))
    if (at !== -1 && firstMain !== -1 && at < firstMain) covered.push(actor.dataset.festActor)
    animation.currentTime = saved
    void textAbove
  }
  return {
    ok: getComputedStyle(behind).zIndex === '-1' && getComputedStyle(shell).isolation === 'isolate' && covered.length === 0,
    z: getComputedStyle(behind).zIndex,
    isolation: getComputedStyle(shell).isolation,
    covered,
  }
})
check('Figuren laufen hinter der Seite, nie über Inhalt', behindPage.ok, JSON.stringify(behindPage))

const spiderThread = await page.evaluate(() => {
  const root = document.querySelector('[data-festtag="halloween"]')
  const spider = root?.querySelector('[data-fest-decor="spider"]')
  const line = spider?.querySelector('svg line')
  const body = spider?.querySelector('svg circle')
  if (!root || !spider || !line || !body) return { ok: false, reason: 'Element fehlt' }
  const anim = document.getAnimations().find((item) => item.effect && 'target' in item.effect && item.effect.target === spider)
  if (!anim) return { ok: false, reason: 'keine Spinnen-Animation' }
  const rootTop = root.getBoundingClientRect().top
  const timing = anim.effect.getComputedTiming()
  const duration = Number(timing.duration) || 14500
  const savedTime = anim.currentTime
  const bad = []
  let maxTop = -Infinity
  let minBottom = Infinity
  let maxGapToBody = -Infinity
  const steps = 24
  for (let i = 0; i <= steps; i += 1) {
    anim.currentTime = (duration * i) / steps
    const lineRect = line.getBoundingClientRect()
    const bodyRect = body.getBoundingClientRect()
    maxTop = Math.max(maxTop, lineRect.top)
    minBottom = Math.min(minBottom, lineRect.bottom)
    maxGapToBody = Math.max(maxGapToBody, bodyRect.top - lineRect.bottom)
    if (lineRect.top > rootTop || lineRect.bottom <= rootTop + 10 || bodyRect.top > lineRect.bottom + 2) {
      bad.push({ step: i, lineTop: Number(lineRect.top.toFixed(1)), lineBottom: Number(lineRect.bottom.toFixed(1)), bodyTop: Number(bodyRect.top.toFixed(1)) })
    }
  }
  anim.currentTime = savedTime
  return {
    ok: bad.length === 0 && maxTop <= rootTop && minBottom > rootTop + 10 && maxGapToBody <= 2,
    rootTop: Number(rootTop.toFixed(1)),
    maxTop: Number(maxTop.toFixed(1)),
    minBottom: Number(minBottom.toFixed(1)),
    maxGapToBody: Number(maxGapToBody.toFixed(1)),
    bad,
  }
})
check(
  'Halloween-Spinnenfaden reicht über den ganzen Ablauf bis zur Oberkante ohne Lücke',
  spiderThread.ok,
  JSON.stringify(spiderThread),
)

// 1.3.6: Overlay sitzt bündig unter <header>, oben wie auch nach dem Scrollen.
const measureFesttagAnchor = () =>
  page.evaluate(() => {
    const header = document.querySelector('#root > div > header') ?? document.querySelector('header.sticky')
    const root = document.querySelector('[data-festtag="halloween"]')
    if (!header || !root) return null
    const headerBottom = header.getBoundingClientRect().bottom
    const rootTop = root.getBoundingClientRect().top
    return {
      scrollY: Math.round(window.scrollY),
      headerBottom: Number(headerBottom.toFixed(2)),
      rootTop: Number(rootTop.toFixed(2)),
      diff: Number(Math.abs(rootTop - headerBottom).toFixed(2)),
    }
  })
const anchorTop = await measureFesttagAnchor()
await page.keyboard.press('Escape')
await sheet.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => undefined)
await page.evaluate(() => {
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
  if (maxScroll < 160) {
    document.body.dataset.e2eScrollPad = '1'
    document.body.style.minHeight = `${window.innerHeight + 500}px`
  }
  window.scrollTo({ top: 260, behavior: 'instant' })
})
await page.waitForTimeout(100)
const anchorScrolled = await measureFesttagAnchor()
await page.evaluate(() => {
  window.scrollTo({ top: 0, behavior: 'instant' })
  if (document.body.dataset.e2eScrollPad) {
    document.body.style.minHeight = ''
    delete document.body.dataset.e2eScrollPad
  }
})
await gear.click()
await sheet.waitFor()
check(
  'Halloween-Overlay sitzt exakt unter der Kopfzeile — oben und nach dem Scrollen',
  Boolean(
    anchorTop &&
      anchorScrolled &&
      anchorTop.headerBottom > 0 &&
      anchorTop.diff <= 1.5 &&
      anchorScrolled.scrollY > 0 &&
      anchorScrolled.diff <= 1.5,
  ),
  JSON.stringify({ top: anchorTop, scrolled: anchorScrolled }),
)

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
  sbPage.url().includes('#merkliste') &&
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
  /verschlüsselt/i.test(previewText) && /Merkliste\s+1\b/.test(previewText) && /Einstellungen\s+enthalten/.test(previewText),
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
    /Merkliste \(1 neu\)/.test(resultText) &&
    restoredRaw.includes('Frieren: Nach dem Ende der Reise'),
  resultText,
)
await searchBackup.close()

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

// The demo (1.3.1): a bounce taps at each landing, the dial ticks at each notch and switches on.
await phone.evaluate(() => (window.__haptics.length = 0))
await phoneSheet.locator('[data-demo="huepfen"]').click()
await phone.waitForTimeout(1800)
let demo = await buzzes()
check('„Hüpfen“: zweimal Antippen, dann ein Klicken — im Takt der Landungen', demo.filter((kind) => kind === 'tap').length === 2 && demo.includes('tick'), demo.join(','))
await phone.evaluate(() => (window.__haptics.length = 0))
await phoneSheet.locator('[data-demo="drehen"]').click()
await phone.waitForTimeout(1600)
demo = await buzzes()
check('„Drehen“: sechs Klicken und am Ende „ein“', demo.filter((kind) => kind === 'tick').length === 6 && demo.at(-1) === 'toggle-on', demo.join(','))
await phone.evaluate(() => (window.__haptics.length = 0))
await phoneSheet.locator('[data-demo="einrasten"]').click()
await phone.waitForTimeout(1700)
demo = await buzzes()
check('„Einrasten“: langes Drücken, dann „geschafft“', demo.join(',') === 'long,success', demo.join(','))
// 1.3.3: a fourth scene, and two things to try by hand.
await phone.evaluate(() => (window.__haptics.length = 0))
await phoneSheet.locator('[data-demo="daneben"]').click()
await phone.waitForTimeout(1700)
demo = await buzzes()
check('„Daneben“: Anstossen, dann „falsch“', demo.join(',') === 'tap,error', demo.join(','))
check('… jeder Stoss hat seinen Punkt auf der Zeitleiste', (await phoneSheet.locator('[data-demo-timeline] > span[title]').count()) === 2)
await phone.evaluate(() => (window.__haptics.length = 0))
const knob = phoneSheet.locator('[data-demo-knob]')
await knob.focus()
for (let n = 0; n < 3; n += 1) {
  await phone.keyboard.press('ArrowRight')
  await phone.waitForTimeout(60)
}
demo = await buzzes()
check('Drehknopf: drei Rasten, drei Klicken', demo.filter((kind) => kind === 'tick').length === 3 && (await knob.getAttribute('aria-valuenow')) === '3', demo.join(','))
await phone.evaluate(() => (window.__haptics.length = 0))
const hold = phoneSheet.locator('[data-demo-hold]')
await hold.focus()
await phone.keyboard.down('Space')
await phone.waitForTimeout(250)
await phone.keyboard.up('Space')
check('Zu früh losgelassen: Antippen, dann „aus“', (await buzzes()).join(',') === 'tap,toggle-off' && (await hold.getAttribute('data-demo-hold')) === 'early', (await buzzes()).join(','))
await phone.waitForTimeout(120)
await phone.evaluate(() => (window.__haptics.length = 0))
await phone.keyboard.down('Space')
await phone.waitForTimeout(1100)
await phone.keyboard.up('Space')
check('Gehalten, bis der Ring voll ist: „geschafft“', (await buzzes()).join(',') === 'tap,success' && (await hold.getAttribute('data-demo-hold')) === 'done', (await buzzes()).join(','))
await phoneSheet.locator('[data-vibration-demo]').scrollIntoViewIfNeeded()
await phoneSheet.locator('[data-demo="einrasten"]').click()
await phone.waitForTimeout(1050)
await phone.screenshot({ path: `${OUT}vibration-demo.png` })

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
await phoneSheet.locator('[data-demo="huepfen"]').click()
await phone.waitForTimeout(1600)
check('… dann bleibt das Handy still, auch bei der Demo', (await buzzes()).length === 0, (await buzzes()).join(','))
await vibration.click()
check('Wieder an: ein Antippen zur Bestätigung', (await buzzes()).includes('toggle-on'))
await app.close()

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
