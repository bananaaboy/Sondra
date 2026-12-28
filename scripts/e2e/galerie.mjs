// The gallery in 1.3.4 („Galerie funktioniert gar nicht … alle Geräte das selbe sehen … reloaden … keine doppelt …
// verschiedene Ansichten … zeigt nicht immer alle an“): every own folder is a folder in Drive's „Sondra/Dateien/Bilder“,
// two devices of one account show the same folders with the same pictures, and what one does (a folder made, a picture
// added, renamed, moved, removed) the other sees after „Neu laden“. Copies count once. Three views. And a device whose
// hour ran out still shows everything: the round renews quietly.
import { deflateSync } from 'node:zlib'

import { BASE, FOLDER, OUT, check, create as driveCreate, drive as fakeDrive, files as driveFiles, finish, harmless, launch } from './lib.mjs'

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

/* -- Drive: one screenshot, an own folder „Urlaub“ (from another device) with a picture and a copy of it ---------- */
const folder = (name, parent) => driveCreate({ name, mimeType: FOLDER, parents: [parent] }).id
const sondra = folder('Sondra', 'root')
const pictures = folder('Bilder', folder('Dateien', sondra))
driveCreate({ name: 'Bildschirm.png', mimeType: 'image/png', parents: [pictures] }, png(320, 200, [30, 120, 80]))
const urlaub = folder('Urlaub', pictures)
driveCreate({ name: 'Strand.png', mimeType: 'image/png', parents: [urlaub] }, png(400, 300, [200, 160, 60]))
const copy = driveCreate({ name: 'Strand (2).png', mimeType: 'image/png', parents: [urlaub] }, png(400, 300, [200, 160, 60])).id
for (let i = 0; i < 4; i += 1) driveCreate({ name: `Berg ${i + 1}.png`, mimeType: 'image/png', parents: [urlaub] }, png(200 + i * 40, 300, [40 + i * 40, 90, 150]))

const live = (id) => {
  const file = driveFiles.get(id)
  return Boolean(file) && !file.trashed
}
const inFolder = (parent) => [...driveFiles.values()].filter((file) => !file.trashed && (file.parents ?? []).includes(parent))
const folderNamed = (name, parent = pictures) => [...driveFiles.values()].find((file) => file.mimeType === FOLDER && !file.trashed && file.name === name && (file.parents ?? []).includes(parent))

const browser = await launch()
const errors = []
async function device(viewport, token = { token: 'tok', expiresAt: Date.now() + 3600_000 }) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' })
  await context.route('https://www.googleapis.com/**', fakeDrive)
  // The website's lasting sign-in: a fresh hour without a click.
  await context.route('**/api/google-token', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(route.request().method() === 'GET' ? { lasting: true, clientId: 'e2e' } : { access_token: 'tok-neu', expires_in: 3600 }),
    }),
  )
  await context.addInitScript((initial) => {
    if (localStorage.getItem('e2e:prepared')) return
    localStorage.setItem('e2e:prepared', '1')
    localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: false, lesen: false, clientId: 'e2e' }))
    localStorage.setItem('sondra:drive:token', JSON.stringify(initial))
  }, token)
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  await page.goto(`${BASE}#galerie`)
  return { context, page }
}
const panelOf = (page) => page.locator('[role="tabpanel"][aria-label="Galerie"]')
const tabsOf = (page) => page.getByRole('tablist', { name: 'Ordner der Galerie' })
const tilesOf = (page) => panelOf(page).getByRole('button', { name: / ansehen$/ })
const settled = async (page) => {
  await page.waitForFunction(() => !/Gleicht|Schickt/.test(document.querySelector('[data-gallery-state]')?.textContent ?? ''), null, { timeout: 20_000 }).catch(() => undefined)
}
const reload = async (page) => {
  await panelOf(page).locator('[data-gallery-reload]').click()
  await page.waitForTimeout(300)
  await settled(page)
  await page.waitForTimeout(400)
}
const openTab = async (page, name) => {
  await tabsOf(page).getByRole('tab', { name: new RegExp(`^${name}`) }).click()
  await page.waitForTimeout(400)
}

/* -- Device A: the folders of Drive are its folders, copies count once ------------------------------------------- */
const a = await device({ width: 1280, height: 900 })
await tabsOf(a.page).getByRole('tab', { name: /^Urlaub/ }).waitFor({ timeout: 20_000 }).catch(() => undefined)
await settled(a.page)
check('Eine Galerie-Ordner in Drive („Sondra/Dateien/Bilder/Urlaub“) ist ein Reiter auf diesem Gerät', (await tabsOf(a.page).getByRole('tab', { name: /^Urlaub/ }).count()) === 1)
check('Der Stand sagt, dass die Galerie über Drive auf allen Geräten gleich ist', /Auf allen Geräten gleich/.test(await panelOf(a.page).locator('[data-gallery-state]').innerText()))
await openTab(a.page, 'Urlaub')
await a.page.waitForFunction(() => document.querySelectorAll('[role="tabpanel"] [aria-label$=" ansehen"]').length >= 5, null, { timeout: 15_000 }).catch(() => undefined)
const names = await tilesOf(a.page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))
check('„Urlaub“ zeigt alle Bilder darin, die Kopie nur einmal', names.length === 5 && !names.some((name) => /\(2\)/.test(name)), names.join(' | '))
check('… und die Kopie geht in Drives Papierkorb', !live(copy))
await a.page.waitForFunction(() => document.querySelectorAll('[role="tabpanel"] img').length >= 5, null, { timeout: 15_000 }).catch(() => undefined)
check('Die Bilder aus Drive kommen ins Bild, sobald ihre Kacheln zu sehen sind', (await panelOf(a.page).locator('img').count()) >= 5)

/* -- Three views ------------------------------------------------------------------------------------------------------ */
const mode = panelOf(a.page).locator('[data-gallery-mode]')
await mode.getByRole('radio', { name: 'Raster' }).click()
await a.page.waitForFunction(() => document.querySelectorAll('[role="tabpanel"] [data-gallery-grid] li').length >= 5, null, { timeout: 15_000 }).catch(() => undefined)
check('Ansicht „Raster“: gleich grosse Quadrate', (await panelOf(a.page).locator('[data-gallery-grid] li').count()) === 5)
await a.page.screenshot({ path: `${OUT}galerie-raster.png` })
await mode.getByRole('radio', { name: 'Liste' }).click()
await a.page.waitForFunction(() => document.querySelectorAll('[role="tabpanel"] [data-gallery-list] li').length >= 5, null, { timeout: 15_000 }).catch(() => undefined)
// textContent, not innerText: rows are content-visibility:auto, and there is one list per day.
const listText = (await panelOf(a.page).locator('[data-gallery-list]').allTextContents()).join(' ')
check('Ansicht „Liste“: je Bild eine Zeile mit Name, ohne Datum', (await panelOf(a.page).locator('[data-gallery-list] li').count()) === 5 && /Strand\.png/.test(listText) && !/\b20\d\d\b/.test(listText), listText.slice(0, 160))
await a.page.screenshot({ path: `${OUT}galerie-liste.png` })
await a.page.reload()
await settled(a.page)
check('Die Ansicht bleibt nach dem Neuladen', (await panelOf(a.page).locator('[data-gallery-mode]').getByRole('radio', { name: 'Liste' }).getAttribute('aria-checked')) === 'true')
await panelOf(a.page).locator('[data-gallery-mode]').getByRole('radio', { name: 'Reihen' }).click()
// All pictures together (1.3.5): no headings by day; when it was made stands under „Infos“ in the viewer.
check('Keine Überschriften nach Tag: alle Bilder stehen zusammen', (await panelOf(a.page).locator('h3').filter({ hasText: /^(Heute|Gestern)/ }).count()) === 0)
await tilesOf(a.page).first().click()
const viewer = a.page.getByRole('dialog', { name: 'Bild ansehen' })
await viewer.waitFor()
await viewer.locator('[data-gallery-info-toggle]').click()
const infoText = await viewer.locator('[data-gallery-info]').innerText().catch(() => '')
check('„Infos“ beim Bild: Datum mit Uhrzeit, Abmessungen, Grösse, wo es liegt', /Hinzugefügt/.test(infoText) && /\d{2}:\d{2}/.test(infoText) && /Pixel/.test(infoText) && /Google Drive/.test(infoText), infoText.replace(/\n/g, ' · ').slice(0, 240))
await a.page.screenshot({ path: `${OUT}galerie-infos.png` })
await a.page.keyboard.press('Escape')
await a.page.waitForTimeout(300)

/* -- Device A makes a folder and puts a picture in --------------------------------------------------------------------- */
await panelOf(a.page).getByRole('button', { name: 'Mehr', exact: true }).first().click()
await a.page.getByRole('button', { name: 'Neuer leerer Ordner …' }).click()
await a.page.getByLabel('Name des Ordners').fill('Lieblinge')
await a.page.getByRole('button', { name: 'Anlegen' }).click()
await a.page.waitForTimeout(400)
await a.page.locator('input[type="file"][accept="image/*"]').setInputFiles({ name: 'Herz.png', mimeType: 'image/png', buffer: png(240, 240, [220, 40, 90]) })
await tilesOf(a.page).first().waitFor({ timeout: 10_000 }).catch(() => undefined)
await reload(a.page)
const lieblinge = folderNamed('Lieblinge')
check('Ein neuer Ordner hier ist ein Ordner in Drive, das Bild darin liegt dort', Boolean(lieblinge) && inFolder(lieblinge?.id).some((file) => file.name === 'Herz.png'))

/* -- Device B (a phone whose hour ran out) sees the same --------------------------------------------------------------- */
const b = await device({ width: 390, height: 844 }, { token: 'alt', expiresAt: Date.now() - 60_000 })
await tabsOf(b.page).getByRole('tab', { name: /^Lieblinge/ }).waitFor({ timeout: 20_000 }).catch(() => undefined)
await settled(b.page)
const bTabs = await tabsOf(b.page).getByRole('tab').allInnerTexts()
check('Ein zweites Gerät (die Stunde abgelaufen) zeigt dieselben Ordner — der Abgleich erneuert still', ['Screenshots', 'Urlaub', 'Lieblinge'].every((name) => bTabs.some((tab) => tab.includes(name))), bTabs.join(' | '))
await openTab(b.page, 'Lieblinge')
await tilesOf(b.page).first().waitFor({ timeout: 15_000 }).catch(() => undefined)
check('… und in „Lieblinge“ das Bild, das das erste Gerät hineinlegte', (await tilesOf(b.page).count()) === 1 && /Herz/.test((await tilesOf(b.page).first().getAttribute('aria-label')) ?? ''))
await b.page.screenshot({ path: `${OUT}galerie-handy.png` })

/* -- B renames, moves and removes; A sees it after „Neu laden“ --------------------------------------------------------- */
await openTab(b.page, 'Urlaub')
await panelOf(b.page).getByRole('button', { name: 'Mehr', exact: true }).first().click()
await b.page.getByRole('button', { name: 'Ordner umbenennen …' }).click()
await b.page.getByLabel('Name des Ordners').fill('Ferien')
await b.page.getByRole('button', { name: 'Umbenennen' }).click()
await b.page.waitForTimeout(300)
await reload(b.page)
check('Umbenannt auf einem Gerät: der Ordner in Drive heisst so', Boolean(folderNamed('Ferien')) && !folderNamed('Urlaub'))

await openTab(b.page, 'Screenshots')
await tilesOf(b.page).first().click()
// On a phone moving is behind „Mehr“; it opens the folders over the bar.
const move = async (page, name) => {
  const viewer = page.locator('[data-gallery-viewer]')
  await viewer.locator('[data-gallery-picture="full"]').waitFor()
  if (await viewer.locator('[data-gallery-act="more"]').count()) await viewer.locator('[data-gallery-act="more"]').click()
  await viewer.locator('[data-gallery-act="move"]').click()
  await viewer.locator('[data-gallery-panel="move"]').getByRole('button', { name, exact: true }).click()
}
await move(b.page, 'Ferien')
await b.page.waitForTimeout(300)
await b.page.keyboard.press('Escape').catch(() => undefined)
await reload(b.page)
check('Verschoben auf einem Gerät: in Drive liegt das Bild jetzt in „Ferien“', inFolder(folderNamed('Ferien')?.id).some((file) => file.name === 'Bildschirm.png') && !inFolder(pictures).some((file) => file.name === 'Bildschirm.png'))

await openTab(b.page, 'Lieblinge')
await tilesOf(b.page).first().click()
await b.page.getByRole('dialog', { name: 'Bild ansehen' }).getByRole('button', { name: 'Löschen' }).click()
await b.page.getByRole('button', { name: 'Löschen, auch aus Drive' }).click()
await b.page.waitForTimeout(800)
check('Gelöscht auf einem Gerät: in Drives Papierkorb', !inFolder(lieblinge?.id).some((file) => file.name === 'Herz.png'))

await reload(a.page)
const aTabs = await tabsOf(a.page).getByRole('tab').allInnerTexts()
check('Das erste Gerät nach „Neu laden“: „Urlaub“ heisst jetzt „Ferien“', aTabs.some((tab) => tab.includes('Ferien')) && !aTabs.some((tab) => tab.includes('Urlaub')), aTabs.join(' | '))
await openTab(a.page, 'Ferien')
await a.page.waitForFunction(() => document.querySelectorAll('[role="tabpanel"] [aria-label$=" ansehen"]').length >= 6, null, { timeout: 10_000 }).catch(() => undefined)
check('… in „Ferien“ liegt das verschobene Bild', (await tilesOf(a.page).count()) === 6 && (await panelOf(a.page).getByRole('button', { name: /Bildschirm/ }).count()) === 1)
await openTab(a.page, 'Screenshots')
check('… und „Screenshots“ ist leer', (await tilesOf(a.page).count()) === 0)
await openTab(a.page, 'Lieblinge')
check('… und das gelöschte Bild ist auch dort weg', (await tilesOf(a.page).count()) === 0)

/* -- A removes a folder: gone in Drive and on B ------------------------------------------------------------------------- */
await panelOf(a.page).getByRole('button', { name: 'Mehr', exact: true }).first().click()
await a.page.getByRole('button', { name: 'Ordner löschen …' }).click()
await a.page.getByRole('button', { name: 'Endgültig löschen' }).click()
await a.page.waitForTimeout(800)
check('Ein gelöschter Ordner geht in Drives Papierkorb', !folderNamed('Lieblinge'))
await reload(b.page)
check('… und verschwindet auf dem anderen Gerät', (await tabsOf(b.page).getByRole('tab', { name: /^Lieblinge/ }).count()) === 0)

/* -- Nothing twice after a reload --------------------------------------------------------------------------------------- */
await b.page.reload()
await settled(b.page)
await openTab(b.page, 'Ferien')
await b.page.waitForTimeout(800)
check('Nach dem Neuladen der Seite: nichts doppelt', (await tilesOf(b.page).count()) === 6)

/* -- Twins (1.3.5): a second „Sondra/Dateien/Bilder“, made by another device at the same moment, is read too ----- */
const twinSondra = folder('Sondra', 'root')
const twinPictures = folder('Bilder', folder('Dateien', twinSondra))
driveCreate({ name: 'Zwilling.png', mimeType: 'image/png', parents: [twinPictures] }, png(240, 240, [90, 30, 140]))
// No ending, but Drive says it is a picture.
driveCreate({ name: 'IMG_0042', mimeType: 'image/png', parents: [twinPictures] }, png(260, 180, [10, 200, 200]))
const twinFerien = folder('Ferien', twinPictures)
driveCreate({ name: 'Hütte.png', mimeType: 'image/png', parents: [twinFerien] }, png(300, 220, [140, 90, 30]))
await reload(b.page)
await openTab(b.page, 'Screenshots')
await b.page.waitForTimeout(600)
const twinShots = await tilesOf(b.page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))
check('Ein zweiter Ordner „Sondra/Dateien/Bilder“ (zwei Geräte legten ihn zugleich an) wird mitgelesen', twinShots.some((name) => /Zwilling/.test(name)), twinShots.join(' | '))
check('… auch ein Bild ohne Endung, das Drive als Bild kennt', twinShots.some((name) => /IMG_0042/.test(name)), twinShots.join(' | '))
await openTab(b.page, 'Ferien')
await b.page.waitForTimeout(600)
check('… und sein „Ferien“ ist derselbe Reiter wie das eigene', (await tabsOf(b.page).getByRole('tab', { name: /^Ferien/ }).count()) === 1 && (await tilesOf(b.page).count()) === 7)

/* -- 1.3.6: favorites, slideshow, zoom, image-tool roundtrip and global search to a folder ------------------------------ */
await reload(a.page)
await openTab(a.page, 'Ferien')
await a.page.waitForFunction(() => document.querySelectorAll('[role="tabpanel"] [aria-label$=" ansehen"]').length >= 7, null, { timeout: 15_000 }).catch(() => undefined)
await a.page.waitForTimeout(300)

// Favorites: star in viewer and on a tile, filter pill shows only favorites, removing empties the filtered list.
{
  const favPill = panelOf(a.page).locator('[data-gallery-filter="favorites"]')
  const tilesWithFav = panelOf(a.page).locator('ul li:has([data-gallery-favorite])')
  await tilesOf(a.page).first().click()
  const viewer = a.page.getByRole('dialog', { name: 'Bild ansehen' })
  await viewer.waitFor()
  await viewer.locator('[data-gallery-picture="full"]').waitFor({ timeout: 10_000 })
  const viewerStar = viewer.locator('[data-gallery-favorite]')
  await viewerStar.click()
  check('Favoriten: Stern im Betrachter markiert das Bild als Favorit', (await viewerStar.getAttribute('aria-pressed')) === 'true')
  await a.page.keyboard.press('Escape')
  await viewer.waitFor({ state: 'detached' })

  const secondTile = tilesWithFav.nth(1)
  await secondTile.hover()
  await secondTile.locator('[data-gallery-favorite]').click()
  await a.page.waitForTimeout(200)
  const pillText = (await favPill.textContent()) ?? ''
  check('Favoriten: Zähler auf der Filter-Pille wächst mit Viewer- und Kachel-Stern', /2/.test(pillText), pillText)

  await favPill.click()
  await a.page.waitForTimeout(200)
  check('Favoriten: Filter-Pille zeigt nur die favorisierten Bilder', (await favPill.getAttribute('aria-pressed')) === 'true' && (await tilesOf(a.page).count()) === 2, String(await tilesOf(a.page).count()))

  await tilesWithFav.first().locator('[data-gallery-favorite]').click()
  await a.page.waitForTimeout(200)
  check('Favoriten: Entfernen eines Favoriten aktualisiert die gefilterte Liste sofort', (await tilesOf(a.page).count()) === 1, String(await tilesOf(a.page).count()))
  await tilesWithFav.first().locator('[data-gallery-favorite]').click()
  await a.page.waitForTimeout(200)
  const emptyFavText = (await panelOf(a.page).textContent()) ?? ''
  check('Favoriten: ohne Favoriten ist die gefilterte Liste leer und bietet alle Bilder an', (await tilesOf(a.page).count()) === 0 && /noch keine Favoriten/.test(emptyFavText))
  await panelOf(a.page).getByRole('button', { name: 'Alle Bilder zeigen' }).click()
  await a.page.waitForTimeout(200)
  check('Favoriten: „Alle Bilder zeigen“ hebt den Filter wieder auf', (await favPill.getAttribute('aria-pressed')) === 'false' && (await tilesOf(a.page).count()) === 7, String(await tilesOf(a.page).count()))
}

// Slideshow, zoom and editing in the image tool from the fullscreen viewer.
{
  const beforeCount = await tilesOf(a.page).count()
  await tilesOf(a.page).first().click()
  const viewer = a.page.getByRole('dialog', { name: 'Bild ansehen' })
  await viewer.waitFor()
  await viewer.locator('[data-gallery-picture="full"]').waitFor({ timeout: 10_000 })

  const slideshowBtn = viewer.locator('[data-gallery-slideshow]')
  const speedSelect = viewer.locator('[data-gallery-slideshow-speed]')
  // A running slideshow puts its bars away once the hand rests: moving it brings them back.
  const stir = async () => {
    await a.page.mouse.move(500 + Math.random() * 80, 420)
    await a.page.waitForFunction(() => document.querySelector('[data-gallery-viewer]')?.hasAttribute('data-bars'))
  }
  await slideshowBtn.click()
  await speedSelect.waitFor({ timeout: 5_000 })
  check(
    'Diashow: im Vollbild gestartet, Tempo-Auswahl und Fortschrittsbalken sichtbar',
    (await slideshowBtn.getAttribute('aria-pressed')) === 'true' &&
      (await speedSelect.count()) === 1 &&
      (await viewer.locator('[data-gallery-slideshow-progress]').count()) === 1,
  )
  await speedSelect.getByRole('radio', { name: '3 s' }).click()
  check('Diashow: Tempo lässt sich umstellen (3 s)', (await speedSelect.getAttribute('data-gallery-slideshow-speed')) === '3')
  await viewer.getByText(/2 von 7/).waitFor({ timeout: 6_000 }).catch(() => undefined)
  check('Diashow: blättert nach dem Tempo selbständig weiter', /2 von 7/.test((await viewer.textContent()) ?? ''))
  await stir()
  await slideshowBtn.click()
  check(
    'Diashow: Pause hält an, Tempo-Auswahl bleibt für „Weiter“',
    (await slideshowBtn.getAttribute('aria-pressed')) === 'false' &&
      /Weiter/.test((await slideshowBtn.textContent()) ?? '') &&
      (await speedSelect.count()) === 1,
  )
  await a.page.keyboard.press('Escape')
  await speedSelect.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
  check('Diashow: Escape stoppt sauber, der Betrachter bleibt offen', (await speedSelect.count()) === 0 && (await viewer.count()) === 1)

  const zoomBadge = viewer.locator('[data-gallery-zoom-badge]')
  await viewer.locator('[data-gallery-picture="full"]').waitFor({ timeout: 10_000 })
  await a.page
    .waitForFunction(() => (document.querySelector('[data-gallery-picture="full"]')?.naturalWidth ?? 0) > 0, null, { timeout: 10_000 })
    .catch(() => undefined)
  check('Zoom: im Ruhezustand kein Zoom-Badge sichtbar', (await zoomBadge.count()) === 0)
  await viewer.locator('[data-gallery-picture="full"]').dblclick()
  await zoomBadge.waitFor({ timeout: 5_000 })
  const zoomText = ((await zoomBadge.textContent()) ?? '').trim()
  check('Zoom: Doppelklick im Vollbild aktiviert 250 %', /250\s*%/.test(zoomText), zoomText)
  await viewer.focus()
  await a.page.keyboard.press('0')
  await zoomBadge.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
  check('Zoom: Taste 0 setzt auf 100 % zurück', (await zoomBadge.count()) === 0)
  await viewer.locator('[data-gallery-picture="full"]').dblclick()
  await zoomBadge.waitFor({ timeout: 5_000 })
  await zoomBadge.click()
  await zoomBadge.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
  check('Zoom: Klick auf das Zoom-Badge setzt ebenfalls auf 100 % zurück', (await zoomBadge.count()) === 0)

  const editBtn = viewer.locator('[data-gallery-edit]')
  await a.page
    .waitForFunction(() => !document.querySelector('[role="dialog"][aria-label="Bild ansehen"] [data-gallery-edit]')?.hasAttribute('disabled'), null, { timeout: 10_000 })
    .catch(() => undefined)
  await editBtn.click()
  const editBar = a.page.locator('[data-gallery-edit-bar]')
  await editBar.waitFor({ timeout: 15_000 })
  check('Bild-Werkzeug: „Im Bild-Werkzeug öffnen“ wechselt zu #bilder mit Rückspeicher-Leiste', a.page.url().endsWith('#bilder') && /Ferien/.test((await editBar.textContent()) ?? ''), a.page.url())
  await a.page.waitForFunction(() => !document.querySelector('[data-gallery-save-copy]')?.hasAttribute('disabled'), null, { timeout: 15_000 }).catch(() => undefined)
  await editBar.locator('[data-gallery-save-copy]').click()
  await editBar.getByText(/Als Kopie .* in „Ferien“ gespeichert/).waitFor({ timeout: 15_000 })
  check('Bild-Werkzeug: „Als Kopie in Galerie“ meldet das Speichern in „Ferien“', true)
  await editBar.locator('[data-gallery-back]').click()
  await tabsOf(a.page).waitFor({ timeout: 15_000 })
  await settled(a.page)
  await a.page
    .waitForFunction((want) => document.querySelectorAll('[role="tabpanel"][aria-label="Galerie"] [aria-label$=" ansehen"]').length >= want, beforeCount + 1, { timeout: 15_000 })
    .catch(() => undefined)
  const afterLabels = await tilesOf(a.page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label') ?? ''))
  const ferienSelected = await tabsOf(a.page).getByRole('tab', { name: /^Ferien/ }).getAttribute('aria-selected')
  check(
    'Bild-Werkzeug: zurück in der Galerie liegt die neue Kopie im Ordner „Ferien“',
    ferienSelected === 'true' && afterLabels.length === beforeCount + 1 && afterLabels.some((label) => /\.webp ansehen$|bearbeitet/i.test(label)),
    `${afterLabels.length} Bilder: ${afterLabels.join(' | ')}`,
  )
}

// Global search: open via [data-open-search], search for folder „Ferien“ and jump directly into it.
{
  await openTab(a.page, 'Screenshots')
  await a.page.locator('[data-tabrow]').getByRole('button', { name: 'Serien', exact: true }).click()
  await a.page.waitForFunction(() => location.hash === '#serien', null, { timeout: 10_000 }).catch(() => undefined)
  await a.page.locator('[data-open-search]').click()
  const palette = a.page.locator('[data-command-palette][data-open="true"]')
  await palette.waitFor({ timeout: 5_000 })
  await palette.locator('[data-search-input]').fill('Ferien')
  const folderHit = palette.locator('[data-search-category="galerie"]', { hasText: 'Ferien' }).first()
  await folderHit.waitFor({ timeout: 10_000 })
  await folderHit.click()
  await a.page
    .waitForFunction(
      () =>
        location.hash === '#galerie' &&
        [...document.querySelectorAll('[aria-label="Ordner der Galerie"] [role="tab"]')].some(
          (tab) => /^Ferien/.test(tab.textContent ?? '') && tab.getAttribute('aria-selected') === 'true',
        ),
      null,
      { timeout: 10_000 },
    )
    .catch(() => undefined)
  await settled(a.page)
  const selected = await tabsOf(a.page).getByRole('tab', { name: /^Ferien/ }).getAttribute('aria-selected')
  const countNow = await tilesOf(a.page).count()
  check('Globale Suche: findet den Galerie-Ordner „Ferien“ und öffnet ihn direkt', a.page.url().endsWith('#galerie') && selected === 'true' && countNow >= 8, `${a.page.url()} · selected=${selected} · count=${countNow}`)
}

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
