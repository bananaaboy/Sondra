// Three things for pictures, all on the device: enlarged with redrawn edges, their text read, and the place taken out of
// a photo before it is passed on — in the picture tool and in the gallery. Nothing asks any address but Sondra's own.
import { readFileSync } from 'node:fs'

import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'
import { exif, join, segment } from '../photo-fixture.mjs'

const browser = await launch()
const errors = []
const foreign = []
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, locale: 'de-CH' })
context.on('request', (request) => {
  if (/^https?:/.test(request.url()) && !request.url().startsWith(new URL(BASE).origin)) foreign.push(request.url())
})
const page = await context.newPage()
page.setDefaultTimeout(15_000)
page.on('pageerror', (error) => !harmless(error) && errors.push(String(error)))
await page.goto(`${BASE}#bilder`)

/** Pictures drawn by the page itself. */
const drawn = async (kind, type) =>
  Buffer.from(
    await page.evaluate(
      async ({ kind, type }) => {
        const canvas = document.createElement('canvas')
        const paint = canvas.getContext('2d')
        if (kind === 'text') {
          ;[canvas.width, canvas.height] = [520, 200]
          paint.fillStyle = '#fff'
          paint.fillRect(0, 0, 520, 200)
          paint.fillStyle = '#111'
          paint.font = '30px Arial, sans-serif'
          paint.fillText('Der Zug nach Zürich', 30, 70)
          paint.fillText('fährt um 17 Uhr ab.', 30, 120)
        } else {
          ;[canvas.width, canvas.height] = [160, 120]
          paint.fillStyle = '#fff'
          paint.fillRect(0, 0, 160, 120)
          paint.strokeStyle = '#101010'
          paint.lineWidth = 2
          paint.beginPath()
          paint.arc(70, 60, 40, 0, 7)
          paint.moveTo(5, 115)
          paint.lineTo(155, 8)
          paint.stroke()
        }
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.9))
        let text = ''
        for (const byte of new Uint8Array(await blob.arrayBuffer())) text += String.fromCharCode(byte)
        return btoa(text)
      },
      { kind, type },
    ),
    'base64',
  )
const tool = (name) => page.locator('main').getByRole('tab', { name, exact: true }).or(page.locator('main').getByRole('button', { name, exact: true })).first()
const open = async (name, mimeType, buffer) => {
  await page.getByRole('tabpanel').locator('input[type=file]').first().setInputFiles({ name, mimeType, buffer })
}
const plain = await drawn('text', 'image/jpeg')
const photo = Buffer.from(join([...plain.subarray(0, 2)], segment(0xe1, 'Exif\0\0', exif(true, 1)), [...plain.subarray(2)]))

/* -- The place -------------------------------------------------------------------------------------------- */
await open('Ferien.jpg', 'image/jpeg', photo)
await tool('Standort').click()
const facts = page.locator('[data-photo-facts]')
await facts.waitFor()
await page.screenshot({ path: `${OUT}bilder-standort.png` })
check('Das Foto sagt, was es verrät: Ort, Zeit, Kamera, Seriennummer', /47,3769° N, 8,5417° W.*2026-08-14 17:03.*Acme Kamera 7.*Seriennummer/s.test(await facts.innerText()), await facts.innerText())
const saved = async (press) => {
  const [download] = await Promise.all([page.waitForEvent('download'), press()])
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) }
}
const clean = await saved(() => page.getByRole('button', { name: 'Ohne Standort speichern' }).click())
check('Ohne Standort gespeichert: gleicher Name, gleiches Bild, kein Ort mehr', clean.name === 'Ferien.jpg' && clean.bytes.length === photo.length && clean.bytes.subarray(-200).equals(photo.subarray(-200)) && clean.bytes.includes('Acme') && !clean.bytes.includes('MAKER Zuerich'))
const bare = await saved(() => page.getByRole('button', { name: 'Ohne alle Angaben speichern' }).click())
check('Ohne alle Angaben: genau das Bild, wie es ohne sie war', bare.bytes.equals(plain))

/* -- The text ---------------------------------------------------------------------------------------------- */
await tool('Text lesen').click()
const read = page.locator('[data-read-text]')
check('Text lesen: Deutsch und Englisch sind vorgewählt', (await read.getByRole('button', { pressed: true }).allInnerTexts()).join() === 'Deutsch,Englisch')
await read.getByRole('button', { name: 'Text lesen' }).click()
const text = read.getByRole('textbox', { name: 'Text aus dem Bild' })
await text.waitFor({ timeout: 40_000 })
await page.screenshot({ path: `${OUT}bilder-text.png` })
check('Der Text steht da, mit Umlauten und Zahl', (await text.inputValue()) === 'Der Zug nach Zürich\nfährt um 17 Uhr ab.', JSON.stringify(await text.inputValue()))
await read.getByRole('button', { name: 'Zeilen verbinden' }).click()
check('…auf Wunsch als eine Zeile', (await text.inputValue()) === 'Der Zug nach Zürich fährt um 17 Uhr ab.')
const file = await saved(() => read.getByRole('button', { name: 'Als Textdatei' }).click())
check('…und als Datei', file.name === 'Ferien.txt' && file.bytes.toString() === 'Der Zug nach Zürich fährt um 17 Uhr ab.')

/* -- Larger -------------------------------------------------------------------------------------------------- */
await page.evaluate(() => document.querySelector('[data-session-files], header')?.scrollIntoView())
const line = await drawn('line', 'image/png')
await page.evaluate((base64) => {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const data = new DataTransfer()
  data.items.add(new File([bytes], 'Linie.png', { type: 'image/png' }))
  window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
}, line.toString('base64'))
await page.getByText('160 × 120 px', { exact: false }).first().waitFor()
await tool('Vergrössern').click()
check('Vergrössern: eine PNG gilt als Zeichnung, die Grösse steht vorher da', (await page.locator('[data-enlarge-size]').innerText()) === '160 × 120 → 320 × 240 px' && (await tool('Zeichnung').getAttribute('aria-pressed')) === 'true')
await page.screenshot({ path: `${OUT}bilder-gross.png` })
await tool('Vierfach').click()
await page.locator('[data-enlarge-size] ~ button', { hasText: 'Vergrössern' }).click()
await page.getByText('Linie (4×).png').first().waitFor({ timeout: 40_000 })
await page.getByText('640 × 480 px', { exact: false }).first().waitFor()
const large = await saved(() => page.getByRole('button', { name: 'Datei speichern' }).click())
/** How quickly paper turns to ink across the line: the share of pixels that are neither. */
const between = (bytes) =>
  page.evaluate(async (base64) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/webp;base64,${base64}`)).blob(), { resizeWidth: 640, resizeHeight: 480, resizeQuality: 'high' })
    const paint = new OffscreenCanvas(640, 480).getContext('2d')
    paint.drawImage(picture, 0, 0)
    const { data } = paint.getImageData(0, 0, 640, 480)
    let grey = 0
    let ink = 0
    for (let at = 0; at < data.length; at += 4) (data[at] > 60 && data[at] < 200 && (grey += 1), data[at] <= 60 && (ink += 1))
    return grey / ink
  }, bytes.toString('base64'))
const [soft, sharp] = [await between(line), await between(large.bytes)]
check('Das Ergebnis ist ein neues Bild, viermal so gross, mit schärferen Kanten als einfach breiter gezogen', sharp < soft * 0.6, `${sharp.toFixed(2)} statt ${soft.toFixed(2)}`)

/* -- In the gallery -------------------------------------------------------------------------------------------- */
await page.goto(`${BASE}#galerie`)
await page.reload()
const chooser = page.waitForEvent('filechooser')
await page.getByRole('button', { name: /Bilder hinzufügen/ }).first().click()
await (await chooser).setFiles([{ name: 'Ferien.jpg', mimeType: 'image/jpeg', buffer: photo }])
await page.getByRole('button', { name: /Ferien\.jpg/ }).first().click()
const chip = page.locator('[data-gallery-has-place]')
await chip.waitFor()
await chip.click()
const place = page.locator('[data-gallery-place]')
await page.screenshot({ path: `${OUT}bilder-galerie.png` })
check('Galerie: beim Foto steht, dass es den Ort verrät, und wo', /47,3769° N/.test(await page.locator('[data-gallery-info]').innerText()))
await place.getByRole('button', { name: 'Standort entfernen' }).click()
await chip.waitFor({ state: 'detached' })
check('…und nach „Standort entfernen“ nicht mehr', (await place.count()) === 0 && /Acme Kamera 7/.test(await page.locator('[data-gallery-info]').innerText()))
await page.locator('[data-gallery-read]').click()
const dialog = page.getByRole('dialog', { name: 'Text aus dem Bild' })
await dialog.getByRole('button', { name: 'Text lesen' }).click()
await dialog.getByRole('textbox', { name: 'Text aus dem Bild' }).waitFor({ timeout: 40_000 })
await page.screenshot({ path: `${OUT}bilder-galerie-text.png` })
check('…auch hier liest Sondra den Text', /Der Zug nach Zürich/.test(await dialog.getByRole('textbox', { name: 'Text aus dem Bild' }).inputValue()))
await dialog.getByRole('textbox', { name: 'Text aus dem Bild' }).press('ArrowRight')
await page.keyboard.press('Escape')
await dialog.waitFor({ state: 'detached' }).catch(() => {})
check('…Escape schliesst nur das Fenster, das Bild bleibt offen', (await page.locator('[data-gallery-read]').count()) === 1 && (await page.getByRole('dialog', { name: 'Text aus dem Bild' }).count()) === 0)

check('Nichts fragte eine fremde Adresse', foreign.length === 0, foreign.join(' '))
check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
