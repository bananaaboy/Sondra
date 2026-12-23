// Two subtitles at once and lyrics that run along (1.3.10): files beside the film and the song, drawn by Sondra; the
// listening itself needs a speech model from the network, so here only that its failure is said.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const film = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'film.webm'))
const srt = (name, first, second) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(`1\n00:00:01,000 --> 00:00:05,000\n${first}\n\n2\n00:00:05,000 --> 00:00:15,000\n<i>${second}</i>\n`) })
/** Twenty seconds of a quiet tone. */
const wav = (() => {
  const rate = 8000
  const samples = rate * 20
  const out = Buffer.alloc(44 + samples * 2)
  out.write('RIFF', 0); out.writeUInt32LE(36 + samples * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28)
  out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i += 1) out.writeInt16LE(Math.round(Math.sin(i / 6) * 2000), 44 + i * 2)
  return out
})()

const browser = await launch()
const errors = []
const open = async (options = {}) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', acceptDownloads: true, ...options })
  await context.route(/huggingface\.co|hf\.co/, (route) => route.abort())
  const page = await context.newPage()
  page.on('pageerror', (e) => harmless(e) || errors.push(String(e)))
  await page.goto(`${BASE}#abspielen`)
  await page.locator('[role="tabpanel"] input[type=file]').first().waitFor({ state: 'attached', timeout: 15_000 })
  return page
}
const at = (page, seconds) =>
  page.evaluate((seconds) => {
    const v = document.querySelector('.sondra-player video')
    v.pause()
    v.currentTime = seconds
  }, seconds)

/* -- Two at once ------------------------------------------------------------------------------------------------- */
const page = await open()
await page.locator('[role="tabpanel"] input[type=file]').first().setInputFiles([
  { name: 'Film.webm', mimeType: 'video/webm', buffer: film },
  srt('Film.ja.srt', 'おはよう', 'またね'),
  srt('Film.de.srt', 'Guten Morgen', 'Bis bald'),
])
await page.waitForFunction(() => document.querySelector('.sondra-player video')?.readyState >= 2)
await at(page, 2)
check('Mit einem Untertitel zeichnet der Browser, wie bisher', (await page.evaluate(() => [...document.querySelector('.sondra-player video').textTracks].map((track) => track.mode).join())) === 'showing,disabled' && (await page.locator('[data-dual-captions]').count()) === 0)
await page.locator('.sondra-player').hover()
await page.locator('[data-settings-toggle]').first().click()
const menu = page.getByRole('menu', { name: 'Einstellungen' })
await menu.getByText('Untertitel', { exact: true }).click()
await menu.getByText('Zweite Sprache dazu').waitFor()
await menu.getByText('Film.de', { exact: true }).nth(1).click()
const first = page.locator('[data-caption="first"]')
const second = page.locator('[data-caption="second"]')
await second.waitFor({ timeout: 5000 })
check('Zwei Sprachen stehen zugleich im Bild', (await first.innerText()) === 'おはよう' && (await second.innerText()) === 'Guten Morgen')
check('… und der Browser zeichnet keine dritte', (await page.evaluate(() => [...document.querySelector('.sondra-player video').textTracks].every((track) => track.mode === 'disabled'))) === true)
const boxes = async () => [await first.boundingBox(), await second.boundingBox()]
let [a, b] = await boxes()
check('Die zweite steht unter der ersten, ohne sie zu berühren', b.y >= a.y + a.height - 1, JSON.stringify([a, b]))
await menu.getByRole('menuitemcheckbox', { name: /Zweite Sprache oben/ }).or(menu.getByRole('switch', { name: /Zweite Sprache oben/ })).or(menu.getByText('Zweite Sprache oben im Bild')).first().click()
;[a, b] = await boxes()
check('Auf Wunsch oben im Bild', b.y < a.y - 200, JSON.stringify([a, b]))
await page.screenshot({ path: `${OUT}zwei-untertitel.png` })
await page.keyboard.press('Escape')
await page.keyboard.press('Escape')
await at(page, 7)
check('Beide gehen mit der Zeit, Auszeichnung ist keine Schrift', await page.waitForFunction(() => document.querySelector('[data-caption="first"]')?.textContent === 'またね' && document.querySelector('[data-caption="second"]')?.textContent === 'Bis bald', null, { timeout: 4000 }).then(() => true, () => false))
await page.keyboard.press('c')
check('C blendet beide aus', (await page.locator('[data-dual-captions]').count()) === 0)
await page.keyboard.press('c')
check('… und beide wieder ein', (await page.locator('[data-dual-captions]').count()) === 1)
await page.context().close()

/* -- Lyrics ------------------------------------------------------------------------------------------------------- */
const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true })
const lrc = '[00:01.00]Erste Zeile\n[00:04.00]Zweite Zeile\n[00:08.00]Dritte Zeile\n[00:12.00]Vierte Zeile\n[00:16.00]Letzte Zeile\n'
await phone.locator('[role="tabpanel"] input[type=file]').first().setInputFiles([
  { name: 'Lied.wav', mimeType: 'audio/wav', buffer: wav },
  { name: 'Lied.lrc', mimeType: '', buffer: Buffer.from(lrc) },
  { name: 'Ohne Text.wav', mimeType: 'audio/wav', buffer: wav },
])
const lyrics = phone.locator('[data-lyrics]')
await lyrics.waitFor({ timeout: 10_000 })
const sung = () => phone.locator('[data-lyrics] [aria-current="true"]').innerText({ timeout: 2000 }).catch(() => '')
await phone.waitForFunction(() => document.querySelector('.sondra-player video')?.readyState >= 1)
await at(phone, 9)
await phone.waitForTimeout(900)
check('Die Textdatei neben dem Lied läuft mit: die gesungene Zeile ist hervorgehoben', (await sung()) === 'Dritte Zeile', await sung())
const line = await phone.locator('[data-lyrics] [aria-current="true"]').boundingBox()
const box = await lyrics.boundingBox()
check('… und steht in der Mitte', Math.abs(line.y + line.height / 2 - (box.y + box.height / 2)) < 24, JSON.stringify([line, box]))
await phone.screenshot({ path: `${OUT}liedtext.png` })
await lyrics.getByRole('button', { name: 'Zweite Zeile' }).tap()
await phone.waitForTimeout(400)
check('Eine Zeile antippen springt dorthin', Math.abs((await phone.evaluate(() => document.querySelector('.sondra-player video').currentTime)) - 4) < 0.6 && (await sung()) === 'Zweite Zeile')

/* -- A song without words: listened for --------------------------------------------------------------------------------- */
await phone.getByText('Ohne Text', { exact: false }).last().click()
await phone.locator('.sondra-player').getByRole('button', { name: 'Liedtext laden oder erkennen' }).click()
const sheet = phone.getByRole('menu', { name: 'Einstellungen' })
await sheet.locator('[data-listen]').waitFor({ timeout: 5000 })
check('Ohne Text öffnet der Knopf „Liedtext“, und es steht da, woher das Modell kommt', /Hugging Face/.test(await sheet.innerText()) && /verlässt dieses Gerät nicht/.test(await sheet.innerText()))
await sheet.locator('[data-listen]').click()
check('Ohne Internet beim ersten Mal: ein Satz, kein Absturz', await sheet.getByRole('alert').waitFor({ timeout: 40_000 }).then(() => true, () => false), await sheet.innerText())
await phone.context().close()

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
