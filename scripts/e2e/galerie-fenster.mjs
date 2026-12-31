// What opens in the gallery (1.3.17: „wenn man in der Galerie Sachen öffnet, sollen die Fenster alle schön aussehen im
// neuen Design und responsive“) and many pictures at once („bessere Mehrfachauswahl-Actions“): the viewer with its
// capsules, the pictures around, the panels over the bar, the windows for a cover and a folder — on a desk, a phone, a
// phone held sideways and a very narrow one. Nothing may leave the screen, cover the picture or cover another part.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { BASE, OUT, check, finish, harmless, launch, restWhileBusy } from './lib.mjs'

const browser = await launch()
const errors = []

/** Pictures the page draws itself: a land, a page of a comic, a wide view, a small sign. */
const FORMS = [
  ['Bergsee.jpg', 1600, 1066, 205],
  ['Kapitel 12 - Seite 3.png', 800, 1200, 160],
  ['Panorama.jpg', 2400, 800, 30],
  ['Hafen.jpg', 1200, 1200, 340],
  ['Turm.jpg', 700, 1500, 95],
  ['Wald.jpg', 1500, 1000, 130],
  ['Zeichen.png', 120, 120, 260],
  ['Strasse.jpg', 1300, 900, 60],
  ['Dorf.jpg', 1100, 800, 15],
]
const drawn = (page) =>
  page.evaluate(async (forms) => {
    const out = []
    for (const [name, w, h, hue] of forms) {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
      const paint = canvas.getContext('2d')
      const sky = paint.createLinearGradient(0, 0, 0, h)
      sky.addColorStop(0, `hsl(${hue} 45% 78%)`)
      sky.addColorStop(1, `hsl(${hue + 25} 50% 42%)`)
      paint.fillStyle = sky
      paint.fillRect(0, 0, w, h)
      for (let layer = 0; layer < 4; layer += 1) {
        paint.fillStyle = `hsl(${hue + layer * 14} 40% ${46 - layer * 9}%)`
        paint.beginPath()
        paint.moveTo(0, h)
        for (let x = 0; x <= w; x += w / 24) paint.lineTo(x, h * (0.45 + layer * 0.13) + Math.sin(x / w * (7 + layer * 3) + layer) * h * 0.08)
        paint.lineTo(w, h)
        paint.fill()
      }
      const blob = await new Promise((done) => canvas.toBlob(done, name.endsWith('png') ? 'image/png' : 'image/jpeg', 0.86))
      let text = ''
      for (const byte of new Uint8Array(await blob.arrayBuffer())) text += String.fromCharCode(byte)
      out.push({ name, mimeType: blob.type, data: btoa(text) })
    }
    return out
  }, FORMS)

async function device(viewport, touch = false) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, acceptDownloads: true, locale: 'de-CH', serviceWorkers: 'block', ...(process.env.E2E_DARK ? { colorScheme: 'dark' } : {}) })
  await context.addInitScript(() => {
    if (localStorage.getItem('e2e:prepared')) return
    localStorage.setItem('e2e:prepared', '1')
    localStorage.setItem('sondra:saved_links', JSON.stringify([
      { id: 'a', title: 'Frieren', status: 'watching', currentSeason: 1, currentEpisode: 3, seasons: [{ number: 1, episodes: 28 }], addedAt: 1, updatedAt: 1 },
      { id: 'b', title: 'Vinland Saga', status: 'watching', currentSeason: 1, currentEpisode: 3, seasons: [{ number: 1, episodes: 24 }], addedAt: 2, updatedAt: 2 },
    ]))
    localStorage.setItem('sondra:lesen:titel', JSON.stringify(['Berserk', 'Solo Leveling', 'The Apothecary Diaries', 'Vagabond', 'One Piece', 'Overgeared', 'Blue Period', 'Kingdom']))
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (error) => !harmless(error) && errors.push(String(error)))
  await page.goto(`${BASE}#galerie`)
  await page.locator('[data-gallery-state]').waitFor()
  const files = (await drawn(page)).map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.data, 'base64') }))
  await page.locator('input[type=file][accept="image/*"][multiple]').setInputFiles(files)
  await page.waitForFunction((count) => document.querySelectorAll('[data-pick]').length === count, files.length, { timeout: 30_000 })
  await page.waitForFunction(() => [...document.querySelectorAll('[data-pick] img')].filter((img) => img.naturalWidth > 0).length >= 4, null, { timeout: 15_000 })
  return { context, page }
}
const viewerOf = (page) => page.locator('[data-gallery-viewer]')
const picture = (page) => viewerOf(page).locator('[data-gallery-picture="full"]')
const act = (page, id) => viewerOf(page).locator(`[data-gallery-act="${id}"]`)
const tile = (page, name) => page.locator('[data-pick]', { has: page.locator(`button[aria-label^="${name}"]`) })
const openPicture = async (page, name) => {
  await page.locator(`[data-pick] button[aria-label="${name} ansehen"]`).click()
  await picture(page).waitFor()
  await page.waitForTimeout(350)
}

/** Every part that floats lies on the screen, none over another, and the picture keeps clear of them. */
const laidOut = (page) =>
  page.evaluate(() => {
    const viewer = document.querySelector('[data-gallery-viewer]')
    const seen = (node) => node && node.getClientRects().length > 0 && getComputedStyle(node).opacity !== '0'
    const box = (node) => {
      const { left, top, right, bottom } = node.getBoundingClientRect()
      return { left, top, right, bottom }
    }
    const parts = [...viewer.querySelectorAll('.pointer-events-auto, [data-gallery-info], button[aria-label="Voriges Bild"], button[aria-label="Nächstes Bild"]')].filter((node) => seen(node) && !node.disabled)
    const boxes = parts.map((node) => ({ name: node.getAttribute('aria-label') ?? node.textContent.slice(0, 20), ...box(node) }))
    const out = boxes.filter((one) => one.left < -0.5 || one.top < -0.5 || one.right > innerWidth + 0.5 || one.bottom > innerHeight + 0.5).map((one) => one.name)
    const meets = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
    const over = []
    boxes.forEach((one, at) => boxes.slice(at + 1).forEach((two) => meets(one, two) && over.push(`${one.name} / ${two.name}`)))
    const image = viewer.querySelector('[data-gallery-picture]')
    const covered = image ? boxes.filter((one) => meets(one, box(image))).map((one) => one.name) : []
    // Words cut short in the bar at the foot.
    const cut = [...viewer.querySelectorAll('[data-gallery-act] span')].filter((node) => seen(node) && node.scrollWidth > node.clientWidth + 1).map((node) => node.textContent)
    const small = [...viewer.querySelectorAll('button')].filter((node) => seen(node) && !node.closest('[data-gallery-strip]')).filter((node) => node.getBoundingClientRect().height < 32).map((node) => node.textContent)
    return { out, over, covered, cut, small, wide: document.documentElement.scrollWidth > innerWidth + 1 }
  })
const clear = (state, allow = []) => state.out.length === 0 && state.over.length === 0 && state.covered.filter((name) => !allow.includes(name)).length === 0 && state.cut.length === 0 && state.small.length === 0
/** A window of the browser's top layer: inside the screen, nothing in it wider than it. */
const windowFits = (page) =>
  page.evaluate(() => {
    const dialog = [...document.querySelectorAll('dialog[open]')].pop()
    const box = dialog.getBoundingClientRect()
    const wide = [...dialog.querySelectorAll('*')].filter((node) => node.getClientRects().length > 0 && !node.closest('svg, [aria-hidden]') && (node.getBoundingClientRect().right > box.right + 1 || node.getBoundingClientRect().left < box.left - 1)).map((node) => node.className || node.tagName)
    return { ok: box.left >= 0 && box.right <= innerWidth + 0.5 && box.top >= 0 && box.bottom <= innerHeight + 0.5 && wide.length === 0, wide: wide.slice(0, 3), box: [box.left, box.top, box.right, box.bottom].map(Math.round).join(' ') }
  })

/* -- On a desk -------------------------------------------------------------------------------------------------- */
{
  const { context, page } = await device({ width: 1280, height: 860 })
  await page.screenshot({ path: `${OUT}galerie-fenster-seite.png` })
  await openPicture(page, 'Bergsee.jpg')
  let state = await laidOut(page)
  check('Schreibtisch: alles steht auf dem Bildschirm, nichts verdeckt das Bild oder ein anderes Teil', clear(state), JSON.stringify(state))
  await page.screenshot({ path: `${OUT}galerie-fenster-betrachter.png` })
  check('Die Bilder daneben stehen als Reihe, das offene ist markiert', (await viewerOf(page).locator('[data-gallery-strip] button[aria-current="true"]').count()) === 1 && (await viewerOf(page).locator('[data-gallery-strip] button').count()) === FORMS.length)
  await viewerOf(page).locator('[data-gallery-strip] button').nth(2).click()
  await viewerOf(page).getByText('3 von 9').waitFor()
  check('Ein Klick in der Reihe öffnet dieses Bild', true)

  await page.keyboard.press('i')
  await viewerOf(page).locator('[data-gallery-info]').waitFor()
  await page.waitForTimeout(400)
  state = await laidOut(page)
  check('Mit „Infos“ daneben macht das Bild Platz', clear(state), JSON.stringify(state))
  await page.screenshot({ path: `${OUT}galerie-fenster-infos.png` })
  await page.keyboard.press('i')

  // The wheel draws it larger where the pointer is.
  const at = await picture(page).boundingBox()
  await page.mouse.move(at.x + at.width * 0.75, at.y + at.height * 0.5)
  await page.mouse.wheel(0, -400)
  await page.waitForTimeout(300)
  check('Das Mausrad vergrössert, die Seite dahinter bleibt stehen', (await viewerOf(page).locator('[data-gallery-zoom-badge]').count()) === 1 && (await page.evaluate(() => scrollY)) === 0)
  await viewerOf(page).getByRole('button', { name: 'Kleiner', exact: true }).click()
  await page.keyboard.press('0')
  await viewerOf(page).locator('[data-gallery-zoom-badge]').waitFor({ state: 'detached' })

  // Into a new folder, from the panel over the bar — and back.
  await act(page, 'move').click()
  const panel = viewerOf(page).locator('[data-gallery-panel]')
  await panel.getByLabel('Name des neuen Ordners').fill('Reisen')
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${OUT}galerie-fenster-verschieben.png` })
  await panel.getByRole('button', { name: 'Anlegen' }).click()
  await viewerOf(page).locator('[data-gallery-said]').getByText('Nach „Reisen“ verschoben.').waitFor()
  await viewerOf(page).getByText('3 von 8').waitFor()
  check('„Verschieben“ legt einen neuen Ordner an und sagt, wohin das Bild ging', (await page.getByRole('tab', { name: /Reisen/ }).count()) === 1)
  await viewerOf(page).locator('[data-gallery-said]').getByRole('button', { name: 'Rückgängig' }).click()
  await viewerOf(page).getByText(/ von 9/).waitFor()
  check('„Rückgängig“ holt es zurück', true)

  await act(page, 'remove').click()
  await panel.getByRole('button', { name: 'Wirklich löschen' }).waitFor()
  check('Löschen fragt; unter den Tasten liegt „Behalten“', await page.evaluate(() => document.activeElement?.textContent === 'Behalten'))
  await page.keyboard.press('Escape')
  check('Escape schliesst zuerst die Frage, das Bild bleibt offen', (await panel.count()) === 0 && (await viewerOf(page).count()) === 1)
  await page.keyboard.press('Tab')
  for (let i = 0; i < 40; i += 1) await page.keyboard.press('Tab')
  check('Die Tabulatortaste bleibt im Betrachter', await page.evaluate(() => Boolean(document.activeElement?.closest('[data-gallery-viewer]'))))

  await act(page, 'cover').click()
  const target = page.locator('dialog[open] [data-cover-target]')
  await target.getByRole('button', { name: /Berserk/ }).waitFor()
  await page.waitForTimeout(350)
  let fits = await windowFits(page)
  check('Fenster „Als Cover verwenden“: passt, mit den Serien als Kacheln', fits.ok && (await target.locator('li').count()) === 8, JSON.stringify(fits))
  await page.screenshot({ path: `${OUT}galerie-fenster-cover.png` })
  await target.getByRole('button', { name: /^Serien/ }).click()
  await target.getByRole('button', { name: /Vinland Saga/ }).click()
  await viewerOf(page).locator('[data-gallery-said]').getByText('Ist jetzt das Cover von „Vinland Saga“ (Serien).').waitFor()
  const coverOf = () => page.evaluate(() => JSON.parse(localStorage.getItem('sondra:saved_links')).find((entry) => entry.id === 'b').cover ?? '')
  check('Das Bild ist das Cover der Serie', (await coverOf()).startsWith('data:image/'))
  await viewerOf(page).locator('[data-gallery-said]').getByRole('button', { name: 'Rückgängig' }).click()
  await page.waitForTimeout(200)
  check('…und „Rückgängig“ nimmt es zurück', (await coverOf()) === '')

  await act(page, 'text').click()
  await page.getByRole('dialog', { name: 'Text aus dem Bild' }).waitFor()
  await page.waitForTimeout(350)
  fits = await windowFits(page)
  check('Fenster „Text aus dem Bild“ passt', fits.ok, JSON.stringify(fits))
  await page.screenshot({ path: `${OUT}galerie-fenster-text.png` })
  await page.keyboard.press('Escape')

  // A running slideshow is only the pictures, until the hand moves.
  await page.mouse.move(640, 400)
  await viewerOf(page).locator('[data-gallery-slideshow]').click()
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${OUT}galerie-fenster-diashow.png` })
  await page.waitForFunction(() => !document.querySelector('[data-gallery-viewer]').hasAttribute('data-bars'), null, { timeout: 6000 })
  await page.mouse.move(600, 420)
  await page.waitForFunction(() => document.querySelector('[data-gallery-viewer]').hasAttribute('data-bars'), null, { timeout: 2000 })
  check('Diashow: ruht die Hand, geht alles ausser dem Bild; bewegt sie sich, ist es wieder da', true)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await viewerOf(page).waitFor({ state: 'detached' })
  check('Nach dem Schliessen steht das zuletzt gezeigte Bild unter den Tasten', await page.waitForFunction(() => Boolean(document.activeElement?.closest('[data-pick]')), null, { timeout: 5_000 }).then(() => true, () => false))

  /* many at once */
  const dock = page.locator('[data-bulk-dock]')
  await tile(page, 'Wald.jpg').click({ modifiers: ['Control'] })
  await tile(page, 'Turm.jpg').click({ modifiers: ['Control'] })
  await dock.getByText('2 ausgewählt').waitFor()
  await page.waitForTimeout(350)
  await page.screenshot({ path: `${OUT}galerie-fenster-auswahl.png` })
  check('Strg + Klick wählt, die Leiste nennt die Zahl; was nur mit einem Bild geht, ist aus', (await dock.locator('[data-bulk="cover"]').isDisabled()) && (await dock.locator('[data-bulk="move"]').isEnabled()))
  await dock.locator('[data-bulk="favorite"]').click()
  await dock.locator('[data-bulk-said]').getByText('2 Bilder bei den Favoriten.').waitFor()
  check('Beide sind Favoriten', (await page.locator('[data-pick] [data-gallery-favorite][aria-pressed="true"]').count()) === 2)
  await dock.locator('[data-bulk-said]').getByRole('button', { name: 'Rückgängig' }).click()
  check('…und nach „Rückgängig“ nicht mehr', (await page.locator('[data-pick] [data-gallery-favorite][aria-pressed="true"]').count()) === 0)
  await dock.locator('[data-bulk="move"]').click()
  await dock.locator('[data-folder-choice]').getByRole('button', { name: 'Reisen' }).click()
  await dock.locator('[data-bulk-said]').getByText('2 Bilder nach „Reisen“ verschoben.').waitFor()
  await page.waitForFunction(() => document.querySelectorAll('[data-pick]').length === 7)
  await dock.locator('[data-bulk-said]').getByRole('button', { name: 'Rückgängig' }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-pick]').length === 9)
  check('Zwei Bilder verschieben und zurückholen', true)

  // The windows for a folder.
  await page.locator('main').getByRole('button', { name: 'Mehr', exact: true }).first().click()
  await page.getByRole('button', { name: 'Neuer leerer Ordner …' }).click()
  await page.getByLabel('Name des Ordners').fill('Skizzen')
  await page.waitForTimeout(350)
  fits = await windowFits(page)
  check('Fenster „Neuer Ordner“ passt', fits.ok, JSON.stringify(fits))
  await page.screenshot({ path: `${OUT}galerie-fenster-ordner.png` })
  await page.getByRole('button', { name: 'Anlegen' }).click()
  await page.getByRole('tab', { name: /Skizzen/ }).waitFor()
  await context.close()
}

/* -- On a phone ---------------------------------------------------------------------------------------------------- */
{
  const { context, page } = await device({ width: 390, height: 844 }, true)
  await page.screenshot({ path: `${OUT}galerie-fenster-handy-seite.png` })
  check('Handy: die Seite ist nicht breiter als der Bildschirm', !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)))
  await page.locator('[data-pick] button[aria-label="Bergsee.jpg ansehen"]').tap()
  await picture(page).waitFor()
  await page.waitForTimeout(400)
  let state = await laidOut(page)
  check('Handy: Leisten und Bild stehen frei, fünf Handlungen in der Leiste', clear(state) && (await viewerOf(page).locator('[role="toolbar"] [data-gallery-act]').count()) === 5, JSON.stringify(state))
  await page.screenshot({ path: `${OUT}galerie-fenster-handy.png` })
  await act(page, 'more').tap()
  await viewerOf(page).locator('[data-gallery-panel="more"]').waitFor()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}galerie-fenster-handy-mehr.png` })
  await act(page, 'move').tap()
  await viewerOf(page).locator('[data-gallery-panel="move"]').getByLabel('Name des neuen Ordners').waitFor()
  await page.keyboard.press('Escape')
  await viewerOf(page).locator('[data-gallery-info-toggle]').tap()
  await viewerOf(page).locator('[data-gallery-info]').waitFor()
  await page.waitForTimeout(500)
  const sheet = await viewerOf(page).locator('[data-gallery-info]').boundingBox()
  check('Handy: „Infos“ ist ein Blatt von unten', Math.round(sheet.y + sheet.height) === 844 && sheet.width === 390 && sheet.y > 200, JSON.stringify(sheet))
  await page.screenshot({ path: `${OUT}galerie-fenster-handy-infos.png` })
  await viewerOf(page).getByRole('button', { name: 'Infos ausblenden' }).tap()
  // One tap: only the picture. Another: all back.
  await page.touchscreen.tap(195, 330)
  await page.waitForFunction(() => !document.querySelector('[data-gallery-viewer]').hasAttribute('data-bars'), null, { timeout: 2000 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}galerie-fenster-handy-ruhig.png` })
  await page.touchscreen.tap(195, 330)
  await page.waitForFunction(() => document.querySelector('[data-gallery-viewer]').hasAttribute('data-bars'), null, { timeout: 2000 })
  check('Handy: ein Tipp nimmt die Leisten weg, der nächste bringt sie wieder', true)
  await act(page, 'cover').tap()
  await page.locator('dialog[open] [data-cover-target]').getByRole('button', { name: /Berserk/ }).waitFor()
  await page.waitForTimeout(350)
  let fits = await windowFits(page)
  check('Handy: „Als Cover verwenden“ passt', fits.ok, JSON.stringify(fits))
  await page.screenshot({ path: `${OUT}galerie-fenster-handy-cover.png` })
  await page.keyboard.press('Escape')
  await act(page, 'more').tap()
  await act(page, 'text').tap()
  await page.getByRole('dialog', { name: 'Text aus dem Bild' }).waitFor()
  await page.waitForTimeout(350)
  fits = await windowFits(page)
  check('Handy: „Text aus dem Bild“ passt', fits.ok, JSON.stringify(fits))
  await page.screenshot({ path: `${OUT}galerie-fenster-handy-text.png` })
  await page.keyboard.press('Escape')
  await viewerOf(page).getByRole('button', { name: 'Schließen' }).tap()
  await viewerOf(page).waitFor({ state: 'detached' })

  // A finger that rests takes the picture; taps go on from there.
  const session = await context.newCDPSession(page)
  // Closing rolls the page to the picture shown last, a frame later: only then is it still.
  await page.waitForFunction(() => Boolean(document.activeElement?.closest('[data-pick]')), null, { timeout: 5_000 }).catch(() => undefined)
  // While the picture still flies back to its place the browser gives every press to the bare page (1.3.18).
  const early = await page.evaluate(() => {
    const box = [...document.querySelectorAll('[data-pick]')].map((node) => node.getBoundingClientRect()).find((one) => one.top > 120 && one.bottom < window.innerHeight - 120)
    return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2, travels: document.documentElement.dataset.travel !== undefined } : null
  })
  if (early) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: early.x, y: early.y }] })
    await page.waitForTimeout(650)
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    const taken = await page.locator('[data-bulk-dock]').getByText('1 ausgewählt').waitFor({ timeout: 3_000 }).then(() => true, () => false)
    check('Handy: auch gleich nach dem Schliessen wählt ein ruhender Finger', taken, early.travels ? 'unterwegs gedrückt' : 'stand schon')
    await page.keyboard.press('Escape')
    await page.locator('[data-bulk-dock]').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
  }
  await page.locator('[data-pick]').first().evaluate((node) => node.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(300)
  const box = await page.locator('[data-pick]').first().boundingBox()
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await page.waitForTimeout(650)
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const dock = page.locator('[data-bulk-dock]')
  const rested = await dock.getByText('1 ausgewählt').waitFor().then(() => true, () => false)
  check('Handy: ein ruhender Finger wählt', rested, rested ? '' : `Betrachter ${await viewerOf(page).count()} · Leiste ${await dock.count()} · gewählt ${await page.locator('[data-chosen]').count()} · Finger bei ${Math.round(point.x)}, ${Math.round(point.y)}`)
  await page.screenshot({ path: `${OUT}galerie-fenster-handy-gedrueckt.png` })
  await dock.getByRole('button', { name: 'Fertig' }).tap()
  await dock.waitFor({ state: 'detached' })
  await restWhileBusy(page.locator('[data-pick]').first())
  await dock.getByText('1 ausgewählt').waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('… auch wenn die Seite gerade beschäftigt ist: es öffnet sich nichts', (await dock.getByText('1 ausgewählt').count()) === 1 && (await viewerOf(page).count()) === 0)
  await page.locator('[data-pick]').nth(1).tap()
  await dock.getByText('2 ausgewählt').waitFor()
  check('Handy: langes Drücken wählt das erste, ein Tipp das nächste — nichts öffnet sich', (await viewerOf(page).count()) === 0)
  await page.waitForTimeout(350)
  await page.screenshot({ path: `${OUT}galerie-fenster-handy-auswahl.png` })
  const places = await dock.locator('[data-bulk]').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()).map((one) => ({ left: one.left, right: one.right, width: one.width, height: one.height })))
  check('Handy: die Handlungen stehen als Kacheln in der Leiste, gross genug für den Finger', places.every((one) => one.left >= 0 && one.right <= 390 && one.height >= 44), JSON.stringify(places.slice(0, 2)))
  await dock.locator('[data-bulk="remove"]').tap()
  await dock.getByRole('button', { name: '2 wirklich löschen' }).tap()
  await page.waitForFunction(() => document.querySelectorAll('[data-pick]').length === 7)
  check('Handy: zwei gelöscht, nach einer Frage', (await dock.locator('[data-bulk-said]').innerText()).includes('2 Bilder gelöscht.'))
  await context.close()
}

/* -- Held sideways, and the narrowest --------------------------------------------------------------------------------- */
for (const [name, viewport] of [['quer', { width: 844, height: 390 }], ['schmal', { width: 320, height: 568 }], ['tablet', { width: 820, height: 1180 }]]) {
  const { context, page } = await device(viewport, true)
  await page.locator('[data-pick] button[aria-label="Turm.jpg ansehen"]').tap()
  await picture(page).waitFor()
  await page.waitForTimeout(400)
  const state = await laidOut(page)
  const shown = await picture(page).boundingBox()
  check(`${name} (${viewport.width} × ${viewport.height}): alles steht frei, das Bild hat Platz`, clear(state) && shown.height > viewport.height * 0.5, JSON.stringify({ ...state, hoch: Math.round(shown.height) }))
  await page.screenshot({ path: `${OUT}galerie-fenster-${name}.png` })
  await act(page, 'cover').tap()
  await page.locator('dialog[open] [data-cover-target]').getByRole('button', { name: /Berserk/ }).waitFor()
  await page.waitForTimeout(350)
  const fits = await windowFits(page)
  check(`${name}: „Als Cover verwenden“ passt`, fits.ok, JSON.stringify(fits))
  await page.screenshot({ path: `${OUT}galerie-fenster-${name}-cover.png` })
  await context.close()
}

/* -- Before the folders are read: a slow device, the pictures dropped in at once (they were gone without a word) ----- */
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'de-CH', serviceWorkers: 'block' })
  const page = await context.newPage()
  page.on('pageerror', (error) => !harmless(error) && errors.push(String(error)))
  const slow = await context.newCDPSession(page)
  await slow.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  await page.goto(`${BASE}#galerie`)
  const input = page.locator('input[type=file][accept="image/*"][multiple]')
  await input.waitFor({ state: 'attached' })
  const small = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64')
  await input.setInputFiles([0, 1, 2].map((n) => ({ name: `Früh ${n}.png`, mimeType: 'image/png', buffer: Buffer.concat([small, Buffer.from([n])]) })))
  await page.waitForFunction(() => document.querySelectorAll('[data-pick]').length === 3, null, { timeout: 30_000 }).catch(() => undefined)
  check('Bilder, die vor den Ordnern da sind, kommen trotzdem an', (await page.locator('[data-pick]').count()) === 3, String(await page.locator('[data-pick]').count()))
  await slow.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  // A whole folder, copied in (Firefox, Safari and the Android app).
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sondra-galerie-'))
  fs.mkdirSync(path.join(dir, 'Reise', 'Tag 1'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'Reise', 'Eins.png'), small)
  fs.writeFileSync(path.join(dir, 'Reise', 'Tag 1', 'Zwei.png'), Buffer.concat([small, Buffer.from([7])]))
  await page.locator('input[type=file][webkitdirectory]').setInputFiles(path.join(dir, 'Reise'))
  await page.getByText('2 Bilder aus „Reise“ übernommen.').waitFor({ timeout: 15_000 }).catch(() => undefined)
  check('Ein ganzer Ordner wird mit seinen Unterordnern übernommen', (await page.locator('[data-pick]').count()) === 2 && (await page.getByText('2 Bilder aus „Reise“ übernommen.').count()) === 1, String(await page.locator('[data-pick]').count()))
  fs.rmSync(dir, { recursive: true, force: true })
  await context.close()
}

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
