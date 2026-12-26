// Sondra Wrapped (1.3.4, `src/lib/wrapped.ts`, `src/components/wrapped/`): the year in scenes on a canvas, open
// from 1 January to 7 February for the year before; outside that „Über Sondra“ says when. Pictures and a video of
// the same drawing. The clock of the page is set per context.
import { readFileSync } from 'node:fs'
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const at = (y, m, d, h = 21) => new Date(y, m - 1, d, h).getTime()
const items = [
  {
    id: 'a', title: 'Frieren', url: '', season: 1, episode: 4, status: 'watching', updatedAt: at(2026, 3, 3), episodeDuration: 24,
    history: [1, 2, 3].map((episode) => ({ id: String(episode), season: 1, episode, at: at(2026, 3, episode) })),
  },
  {
    id: 'b', title: 'Nana', url: '', season: 1, episode: 3, status: 'watching', updatedAt: at(2026, 5, 2),
    history: [1, 2].map((episode) => ({ id: `n${episode}`, season: 1, episode, at: at(2026, 5, episode, 23) })),
  },
]
const stands = {
  'solo leveling|kapitel 1': { page: 19, total: 20, at: at(2026, 3, 4, 23) },
  'solo leveling|kapitel 2': { page: 19, total: 20, at: at(2026, 3, 5, 23) },
}

async function open(time, { seed = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', acceptDownloads: true })
  await context.addInitScript(
    ({ items, stands, seed }) => {
      globalThis.__sondraWrappedSpeed = 10
      if (!seed || sessionStorage.getItem('seeded')) return
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('sondra:saved_links', JSON.stringify(items))
      localStorage.setItem('sondra:lesen:stand', JSON.stringify(stands))
      localStorage.setItem('sondra:lesen:titel', JSON.stringify(['Solo Leveling']))
      localStorage.setItem('sondra:wrapped:zahlen', JSON.stringify({ 2026: { downloads: 4, bytes: 2.5e9, since: new Date(2026, 11, 1).getTime() } }))
    },
    { items, stands, seed },
  )
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  await page.clock.setFixedTime(new Date(time))
  await page.goto(BASE)
  await page.locator('header [data-settings-button]').waitFor({ timeout: 15_000 })
  return { context, page }
}

const about = async (page) => {
  await page.locator('header [data-settings-button]').click()
  const sheet = page.locator('[data-settings]')
  await sheet.waitFor()
  await sheet.locator('[data-settings-nav="ueber"]').click()
  // The part's own code comes when it is opened: its button stands when it is there.
  await sheet.locator('[data-settings-part="ueber"]').getByRole('button', { name: 'Was ist neu' }).waitFor()
  return sheet
}
const tapArt = async (sheet, times) => {
  const art = sheet.locator('[data-settings-part="ueber"] [data-part-art]')
  for (let index = 0; index < times; index += 1) await art.click()
}
const sceneText = (page) => page.locator('[data-wrapped-text]').textContent()

/* -- December: closed, says when; the early look -------------------------------------------------------------- */
{
  const { context, page } = await open(at(2026, 12, 14, 12))
  check('Dezember: keine Wrapped-Zeile auf der Startseite', (await page.locator('[data-wrapped-banner]').count()) === 0)
  const sheet = await about(page)
  check('„Über Sondra“ sagt, ab wann es Wrapped gibt', /ab dem 1\. Januar verfügbar/.test(await sheet.locator('[data-wrapped-later]').innerText()))
  check('… und nichts weiter darüber', (await sheet.locator('[data-wrapped-open]').count()) === 0 && !/tipp|drück|mal /i.test(await sheet.locator('[data-settings-part="ueber"]').innerText()))
  await tapArt(sheet, 3)
  check('Dezember: Wrapped bleibt zu', (await page.locator('[data-wrapped]').count()) === 0)
  await page.waitForTimeout(1700)
  await tapArt(sheet, 9)
  const wrapped = page.locator('[data-wrapped]')
  await wrapped.waitFor({ timeout: 10_000 })
  await page.locator('[data-wrapped-canvas]').waitFor({ timeout: 10_000 })
  check('Die Szenen zeigen das laufende Jahr', (await wrapped.getAttribute('data-wrapped')) === '2026' && /Sondra Wrapped 2026/.test(await sceneText(page)))
  await page.waitForTimeout(1200)
  const ink = await page.locator('[data-wrapped-canvas]').evaluate((canvas) => {
    const c = canvas.getContext('2d')
    const { data } = c.getImageData(0, 0, canvas.width, canvas.height)
    const seen = new Set()
    for (let index = 0; index < data.length; index += 4 * 97) seen.add(`${data[index] >> 4},${data[index + 1] >> 4},${data[index + 2] >> 4}`)
    return seen.size
  })
  check('Die Szene ist gezeichnet (Formen und Schrift, nicht leer)', ink > 4, `${ink} Farben`)
  await page.screenshot({ path: `${OUT}wrapped-start.png` })
  await page.keyboard.press('ArrowRight')
  check('→: geschaut, fünf Folgen und die Sehzeit', /Geschaut: 5 Folgen/.test(await sceneText(page)), await sceneText(page))
  await page.waitForTimeout(1800)
  await page.screenshot({ path: `${OUT}wrapped-geschaut.png` })
  await page.keyboard.press('ArrowRight')
  check('→: die Serien, Frieren vorn', /Ihre Serien: 1\. Frieren, 3 Folgen; 2\. Nana, 2 Folgen/.test(await sceneText(page)), await sceneText(page))
  await page.keyboard.press('ArrowRight')
  check('→: gelesen, zwei Kapitel, 40 Seiten', /Gelesen: 2 Kapitel\. 40 Seiten/.test(await sceneText(page)), await sceneText(page))
  await page.keyboard.press('ArrowRight')
  check('→: die Manga mit ihrem Namen', /Ihre Manga: 1\. Solo Leveling, 2 Kapitel/.test(await sceneText(page)), await sceneText(page))
  await page.waitForTimeout(1500)
  await page.keyboard.press('ArrowLeft')
  check('←: zurück', /^Gelesen/.test(await sceneText(page)))
  // 1.3.5: „die Progressbar ist verbuggt“ — the segment left by going back stayed half full.
  await page.waitForTimeout(150)
  const bars = await page.locator('[data-wrapped-segment] > span').evaluateAll((nodes) => nodes.map((node) => new DOMMatrix(getComputedStyle(node).transform).a))
  check('Fortschritt nach ←: davor voll, das verlassene leer, das laufende läuft', bars.slice(0, 3).every((v) => v === 1) && bars.slice(4).every((v) => v === 0) && bars[3] > 0 && bars[3] < 0.5, bars.map((v) => v.toFixed(2)).join(' '))
  // Holding pauses; letting go goes on with the same scene, not to the next.
  const canvasBox = await page.locator('[data-wrapped-canvas]').boundingBox()
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.8, canvasBox.y + canvasBox.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(700)
  await page.mouse.up()
  check('Halten und loslassen blättert nicht', /^Gelesen/.test(await sceneText(page)), await sceneText(page))
  await page.mouse.click(canvasBox.x + canvasBox.width * 0.8, canvasBox.y + canvasBox.height / 2)
  check('Ein Tipp rechts geht weiter', /^Ihre Manga/.test(await sceneText(page)), await sceneText(page))
  // 1.3.5: „die Übergänge sind nicht smooth“ — the old scene cut to a sheet of the accent colour. Now the old one
  // stays behind the new one while it arrives: early in the crossing, little of the picture is the accent.
  const accentShare = () =>
    page.locator('[data-wrapped-canvas]').evaluate((canvas) => {
      const probe = document.createElement('canvas').getContext('2d')
      probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-stage-accent').trim()
      probe.fillRect(0, 0, 1, 1)
      const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
      let hit = 0
      let all = 0
      for (let index = 0; index < data.length; index += 4 * 53) {
        all += 1
        if (Math.abs(data[index] - r) + Math.abs(data[index + 1] - g) + Math.abs(data[index + 2] - b) < 30) hit += 1
      }
      return hit / all
    })
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(1200)
  const shares = []
  await page.keyboard.press('ArrowRight')
  for (let index = 0; index < 6; index += 1) {
    shares.push(await accentShare())
    await page.waitForTimeout(90)
  }
  check('Übergang ohne Farbblitz: höchstens ein Achtel des Bildes in der Akzentfarbe', Math.max(...shares) < 0.125, shares.map((v) => v.toFixed(3)).join(' '))
  await page.screenshot({ path: `${OUT}wrapped-uebergang.png` })
  await page.keyboard.press('ArrowLeft')
  const texts = []
  for (let index = 0; index < 6; index += 1) {
    texts.push(await sceneText(page))
    await page.keyboard.press('ArrowRight')
  }
  const all = texts.join(' | ')
  check('Der stärkste Monat: März', /stärkster Monat war der März/.test(all), all)
  check('Am Stück: fünf Tage (1.–5. März)', /5 Tage am Stück/.test(all))
  check('Ein Typ nach der Uhrzeit: Nachteule', /Nachteule/.test(all))
  check('Dazu: die Downloads mit ihrer Grösse', /4 Downloads seit 1\. Dez\. · 2[.,]5 GB/.test(all))
  check('Am Ende: die Zusammenfassung mit der liebsten Serie', /Am liebsten: Frieren/.test(await sceneText(page)))
  await page.waitForTimeout(2200)
  await page.screenshot({ path: `${OUT}wrapped-ende.png` })
  // Held still, so the last scene does not give way to the summary while its pictures are made.
  await page.keyboard.press(' ')

  const one = page.waitForEvent('download')
  await page.locator('[data-wrapped-save="bild"]').click()
  const png = await one
  const pngBytes = readFileSync(await png.path())
  check('„Dieses Bild“: ein PNG in 1080 × 1920', png.suggestedFilename() === 'Sondra-Wrapped-2026-Ende.png' && pngBytes.readUInt32BE(16) === 1080 && pngBytes.readUInt32BE(20) === 1920, `${png.suggestedFilename()} ${pngBytes.length} Bytes`)
  const many = page.waitForEvent('download')
  await page.locator('[data-wrapped-save="bilder"]').click()
  const zip = await many
  await zip.saveAs(`${OUT}wrapped-bilder.zip`)
  const zipBytes = readFileSync(await zip.path())
  const pngsInZip = zipBytes.toString('latin1').match(/\d\d-[A-Za-z ]+\.png/g) ?? []
  check('„Als Bilder speichern“: ein ZIP mit einem Bild je Szene', zip.suggestedFilename() === 'Sondra-Wrapped-2026-Bilder.zip' && new Set(pngsInZip).size === 10, `${new Set(pngsInZip).size} Bilder: ${[...new Set(pngsInZip)].join(', ')}`)
  const film = page.waitForEvent('download', { timeout: 60_000 })
  await page.locator('[data-wrapped-save="video"]').click()
  await page.locator('[data-wrapped-busy]').waitFor({ timeout: 5000 })
  const video = await film
  const videoBytes = readFileSync(await video.path())
  check('„Als Video speichern“: ein Video, nicht leer', /^Sondra-Wrapped-2026\.(webm|mp4)$/.test(video.suggestedFilename()) && videoBytes.length > 20_000, `${video.suggestedFilename()} ${videoBytes.length} Bytes`)
  await page.locator('[data-wrapped-note]').waitFor({ timeout: 5000 })

  // After the last scene: the whole year on one page.
  await page.keyboard.press('ArrowRight')
  const summary = page.locator('[data-wrapped-summary]')
  await summary.waitFor({ timeout: 5000 })
  const facts = await summary.locator('[data-wrapped-fact]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-wrapped-fact') + ':' + node.textContent))
  check('Zusammenfassung: alle Zahlen auf einer Seite', ['folgen', 'kapitel', 'seiten', 'am-stueck', 'downloads'].every((key) => facts.some((fact) => fact.startsWith(key + ':'))) && facts.some((fact) => /^folgen:5/.test(fact)), facts.join(' | '))
  const summaryText = await summary.innerText()
  check('… mit Serien, Manga, Monat und Typ', /Frieren/.test(summaryText) && /Solo Leveling/.test(summaryText) && /März/.test(summaryText) && /Nachteule/.test(summaryText), summaryText.slice(0, 200))
  check('… „Dieses Bild“ gibt es dort nicht', (await page.locator('[data-wrapped-save="bild"]').count()) === 0)
  const fits = await summary.evaluate((node) => [...node.querySelectorAll('[data-wrapped-fact]')].every((fact) => fact.scrollWidth <= fact.clientWidth + 1))
  check('… keine Zahl läuft aus ihrer Kachel', fits)
  await page.screenshot({ path: `${OUT}wrapped-zusammenfassung.png` })
  await page.keyboard.press('ArrowLeft')
  await summary.waitFor({ state: 'detached', timeout: 5000 })
  check('←: zurück zur letzten Szene', /Am liebsten: Frieren/.test(await sceneText(page)))
  await page.keyboard.press('ArrowRight')
  await page.locator('[data-wrapped-again]').click()
  check('„Noch einmal ansehen“ beginnt von vorn', /^Sondra Wrapped 2026/.test(await sceneText(page)), await sceneText(page))
  await page.keyboard.press('Escape')
  await page.locator('[data-wrapped]').waitFor({ state: 'detached', timeout: 5000 })
  check('Escape schliesst', (await page.locator('[data-wrapped]').count()) === 0)
  await context.close()
}

/* -- December with a PIN: the PIN first ------------------------------------------------------------------------ */
{
  const { context, page } = await open(at(2026, 12, 14, 12))
  const sheet = await about(page)
  await sheet.locator('[data-settings-nav="pin"]').click()
  await sheet.getByRole('button', { name: 'PIN festlegen' }).click()
  for (const digit of '258013') await sheet.getByRole('button', { name: digit, exact: true }).click()
  await sheet.getByRole('button', { name: 'Weiter' }).click()
  for (const digit of '258013') await sheet.getByRole('button', { name: digit, exact: true }).click()
  await sheet.getByText('PIN festgelegt').waitFor({ timeout: 20_000 })
  await sheet.locator('[data-settings-nav="ueber"]').click()
  await tapArt(sheet, 9)
  const ask = sheet.locator('[data-peek-pin]')
  await ask.waitFor({ timeout: 5000 })
  check('Mit Sperre: geschützt', (await page.locator('[data-wrapped]').count()) === 0)
  for (const digit of '111111') await ask.getByRole('button', { name: digit, exact: true }).click()
  await ask.getByText('Falscher PIN.').waitFor({ timeout: 20_000 })
  check('Falsche Eingabe: bleibt zu', (await page.locator('[data-wrapped]').count()) === 0)
  for (const digit of '258013') await ask.getByRole('button', { name: digit, exact: true }).click()
  await page.locator('[data-wrapped]').waitFor({ timeout: 20_000 })
  check('Richtige Eingabe: offen', (await page.locator('[data-wrapped]').getAttribute('data-wrapped')) === '2026')
  await context.close()
}

/* -- January: open for the year before ------------------------------------------------------------------------- */
{
  const { context, page } = await open(at(2027, 1, 5, 12))
  const banner = page.locator('[data-wrapped-banner]')
  await banner.waitFor({ timeout: 10_000 })
  check('Januar: auf der Startseite steht Sondra Wrapped 2026', /Sondra Wrapped 2026/.test(await banner.innerText()))
  await page.screenshot({ path: `${OUT}wrapped-start-banner.png` })
  await banner.click()
  await page.locator('[data-wrapped="2026"]').waitFor({ timeout: 10_000 })
  check('… ein Klick öffnet es', true)
  await page.keyboard.press('Escape')
  await page.locator('[data-wrapped]').waitFor({ state: 'detached', timeout: 5000 })
  const sheet = await about(page)
  check('„Über Sondra“ hat im Januar den Knopf, nicht den Satz', (await sheet.locator('[data-wrapped-open]').count()) === 1 && (await sheet.locator('[data-wrapped-later]').count()) === 0)
  await context.close()
}

/* -- February: gone again -------------------------------------------------------------------------------------- */
{
  const { context, page } = await open(at(2027, 2, 10, 12))
  await page.waitForTimeout(500)
  check('10. Februar: keine Zeile mehr auf der Startseite', (await page.locator('[data-wrapped-banner]').count()) === 0)
  const sheet = await about(page)
  check('… und „Über Sondra“ sagt wieder, ab wann', (await sheet.locator('[data-wrapped-later]').count()) === 1)
  await context.close()
}

check('Keine Fehler auf der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
