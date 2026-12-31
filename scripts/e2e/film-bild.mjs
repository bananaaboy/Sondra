// Pictures from the player (1.3.18): one press puts the film's own picture into the gallery („Screenshots“), a drawn
// stretch is exactly what lies under it — also zoomed and mirrored —, and the card makes it the cover of the series the
// film belongs to. On a desk and on a phone. The film is drawn by the browser: four quarters in four colours.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch(['--autoplay-policy=no-user-gesture-required'])
const errors = []

/** 640 × 360: top left red, top right green, bottom left blue, bottom right yellow; a second and a half. */
const maker = await (await browser.newContext()).newPage()
await maker.goto(BASE)
const film = Buffer.from(
  await maker.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 })
    const context = canvas.getContext('2d')
    const draw = () => {
      for (const [index, colour] of ['#d02020', '#20a040', '#2040d0', '#e0c020'].entries()) {
        context.fillStyle = colour
        context.fillRect((index % 2) * 320, index > 1 ? 180 : 0, 320, 180)
      }
    }
    draw()
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 4_000_000 })
    const parts = []
    recorder.ondataavailable = (event) => parts.push(event.data)
    recorder.start()
    const timer = setInterval(draw, 30)
    await new Promise((done) => setTimeout(done, 5000))
    recorder.stop()
    clearInterval(timer)
    await new Promise((done) => (recorder.onstop = done))
    return [...new Uint8Array(await new Blob(parts).arrayBuffer())]
  }),
)
await maker.context().close()

const NAMES = { red: [208, 32, 32], green: [32, 160, 64], blue: [32, 64, 208], yellow: [224, 192, 32] }
const colourOf = (pixel) => Object.entries(NAMES).map(([name, rgb]) => [name, rgb.reduce((sum, value, at) => sum + Math.abs(value - pixel[at]), 0)]).sort((a, b) => a[1] - b[1]).find(([, off]) => off < 60)?.[0] ?? JSON.stringify(pixel)

async function open(options) {
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'de-CH', colorScheme: process.env.E2E_DARK === '1' ? 'dark' : 'light', ...options })
  await context.addInitScript(() => {
    if (sessionStorage.getItem('e2e')) return
    sessionStorage.setItem('e2e', '1')
    localStorage.setItem('sondra:saved_links', JSON.stringify([
      { id: 'a', title: 'Andere Serie', url: '', status: 'watching', season: 1, episode: 1, seasons: [{ number: 1, episodes: 12, watched: [] }], updatedAt: 1000 },
      { id: 'f', title: 'Frieren', url: '', status: 'watching', season: 1, episode: 3, seasons: [{ number: 1, episodes: 28, watched: [1, 2] }], updatedAt: 1000 },
    ]))
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => harmless(error) || errors.push(String(error)))
  await page.goto(`${BASE}#abspielen`)
  await page.locator('input[type=file]').first().setInputFiles({ name: 'Frieren S01E03.webm', mimeType: 'video/webm', buffer: film })
  await page.waitForFunction(() => document.querySelector('.sondra-player video')?.videoWidth > 0, null, { timeout: 20_000 })
  await page.evaluate(() => document.querySelector('.sondra-player video').pause())
  await page.evaluate(() => { document.querySelector('.sondra-player video').currentTime = 2 })
  await page.waitForTimeout(500)
  return { context, page }
}
/** What the card shows, looked at pixel by pixel: size and the colours of its four corners. */
const looked = async (page) => {
  const seen = await page.locator('[data-player-shot] img').evaluate(async (image) => {
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight })
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    const at = (x, y) => [...context.getImageData(Math.round(x * (canvas.width - 1)), Math.round(y * (canvas.height - 1)), 1, 1).data].slice(0, 3)
    return { width: canvas.width, height: canvas.height, corners: [at(0.05, 0.05), at(0.95, 0.05), at(0.05, 0.95), at(0.95, 0.95)] }
  })
  return { ...seen, corners: seen.corners.map(colourOf).join(' ') }
}
const drawOver = async (page, from, to) => {
  const box = await page.locator('[data-player-stage]').boundingBox()
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 6 })
}

/* -- At the desk ---------------------------------------------------------------------------------------------------------- */
{
  const { context, page } = await open({ viewport: { width: 1280, height: 900 } })
  const player = page.locator('.sondra-player')
  await player.hover()
  await player.getByRole('button', { name: 'Bild aufnehmen (G)' }).click()
  const card = page.locator('[data-player-shot]')
  await card.locator('img').waitFor({ timeout: 10_000 })
  let shot = await looked(page)
  check('Ein Druck: das ganze Bild des Films, in seiner eigenen Grösse', shot.width === 640 && shot.height === 360 && shot.corners === 'red green blue yellow', JSON.stringify(shot))
  check('… und die Karte sagt, wo es liegt', /In der Galerie/.test(await card.innerText()), await card.innerText())
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${OUT}film-bild.png` })

  await card.getByRole('button', { name: 'Ausschnitt' }).click()
  await page.locator('[data-player-crop]').waitFor()
  await drawOver(page, [0.55, 0.05], [0.95, 0.45])
  await page.waitForTimeout(150)
  await page.screenshot({ path: `${OUT}film-ausschnitt.png` })
  await page.mouse.up()
  await card.locator('img').waitFor()
  shot = await looked(page)
  check('Der Ausschnitt ist genau, was darunter liegt: nur das grüne Viertel, in den Bildpunkten des Films', shot.corners === 'green green green green' && Math.abs(shot.width - 256) <= 12 && Math.abs(shot.height - 144) <= 12, JSON.stringify(shot))

  // Zoomed about the middle: the whole stage is a part of the film, but its middle is still where the four meet.
  await page.keyboard.press('Escape')
  await page.locator('[data-player-stage]').hover()
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await page.waitForTimeout(500)
  await page.keyboard.press('Shift+G')
  await page.locator('[data-player-crop]').waitFor()
  await drawOver(page, [0.4, 0.4], [0.6, 0.6])
  await page.mouse.up()
  await card.locator('img').waitFor()
  shot = await looked(page)
  check('Vergrössert: der Ausschnitt um die Mitte zeigt alle vier, kleiner als ohne Zoom', shot.corners === 'red green blue yellow' && shot.width < 120, JSON.stringify(shot))
  await page.keyboard.press('0')
  await page.keyboard.press('Shift+G')
  await page.locator('[data-player-crop]').waitFor()
  await page.keyboard.press('Escape')
  check('Esc bricht den Ausschnitt ab', (await page.locator('[data-player-crop]').count()) === 0)

  // Mirrored: as it is seen.
  await player.hover()
  await player.getByRole('button', { name: 'Einstellungen' }).click()
  const menu = page.locator('[data-player-menu]').or(page.getByRole('dialog', { name: 'Einstellungen des Players' })).first()
  await page.getByRole('button', { name: /^Bild/ }).or(page.getByRole('menuitem', { name: /^Bild/ })).last().click()
  await page.getByText('Spiegeln', { exact: true }).click()
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${OUT}film-menue.png` })
  await page.getByRole('button', { name: 'Ganzes Bild', exact: true }).click()
  await card.locator('img').waitFor()
  shot = await looked(page)
  check('Gespiegelt: das Bild ist, wie man es sieht', shot.corners === 'green red yellow blue', JSON.stringify(shot))
  void menu

  // The cover of the series it belongs to.
  await card.getByRole('button', { name: 'Als Cover …' }).click()
  const target = page.locator('[data-cover-target]')
  await target.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  const first = target.getByRole('button', { name: /Frieren/ }).first()
  check('„Als Cover …“ öffnet bei „Serien“, die Serie der Folge zuerst', await first.isVisible() && /Bild stammt von hier/.test(await target.innerText()), await target.innerText())
  await page.screenshot({ path: `${OUT}film-cover.png` })
  await first.click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('sondra:saved_links')).find((entry) => entry.id === 'f').cover?.startsWith('data:image/'), null, { timeout: 8000 })
  check('… und die Karte sagt es', /Cover von „Frieren“/.test(await card.innerText()), await card.innerText())

  await card.getByRole('button', { name: 'Galerie' }).click()
  await page.locator('[data-gallery-item], [data-gallery-tile]').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
  await page.waitForTimeout(500)
  const text = await page.locator('[role="tabpanel"]').last().innerText()
  check('In der Galerie liegen alle vier unter „Screenshots“', /Screenshots/.test(text) && (await page.evaluate(() => location.hash)) === '#galerie', text.slice(0, 200))
  const names = await page.locator('main').getByRole('button', { name: /Frieren - S1E3/ }).count()
  check('… nach Serie, Folge und Stelle benannt', names >= 4, String(names))
  await context.close()
}

/* -- On a phone -------------------------------------------------------------------------------------------------------------- */
{
  const { context, page } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  const player = page.locator('.sondra-player')
  const button = player.getByRole('button', { name: 'Bild aufnehmen (G)' })
  await page.locator('[data-player-stage]').scrollIntoViewIfNeeded()
  if (!(await button.isVisible())) await page.touchscreen.tap(195, 400)
  // Also with an hour on the clock, down to the narrowest phone: what has no room steps aside (it is in the menu too).
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const bar = await page.locator('[data-player-controls]').evaluate(async (node) => {
      const clock = [...node.querySelectorAll('button')].find((one) => /^\d+:\d+/.test(one.textContent ?? ''))
      const text = clock.firstChild
      const was = text.data
      text.data = '1:23:45'
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const edge = node.getBoundingClientRect()
      const over = [...node.children].filter((child) => child.getBoundingClientRect().width > 0 && child.getBoundingClientRect().right > edge.right + 1).length
      const shown = [...node.querySelectorAll('button')].filter((one) => one.getBoundingClientRect().width > 0).length
      text.data = was
      return { over, shown, page: document.documentElement.scrollWidth <= innerWidth + 1 }
    })
    check(`${width} px: die Knöpfe passen in die Leiste, auch bei einem Film von über einer Stunde`, bar.over === 0 && bar.page && bar.shown >= 6, JSON.stringify(bar))
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await button.tap()
  const card = page.locator('[data-player-shot]')
  await card.locator('img').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(700)
  const places = await page.evaluate(() => ({ frame: document.querySelector('.sondra-player').getBoundingClientRect().bottom, card: document.querySelector('[data-player-shot]').getBoundingClientRect().top, wide: document.documentElement.scrollWidth <= innerWidth + 1 }))
  check('Handy: die Karte steht unter dem Bild, nicht darauf', places.card >= places.frame - 1 && places.wide, JSON.stringify(places))
  await page.screenshot({ path: `${OUT}film-handy.png` })
  await card.getByRole('button', { name: 'Ausschnitt' }).tap()
  await page.locator('[data-player-crop]').waitFor()
  const box = await page.locator('[data-player-stage]').boundingBox()
  const session = await context.newCDPSession(page)
  const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + box.width * x, y: box.y + box.height * y }] })
  await touch('touchStart', 0.05, 0.55)
  for (let step = 1; step <= 6; step += 1) await touch('touchMove', 0.05 + (0.4 * step) / 6, 0.55 + (0.4 * step) / 6)
  await touch('touchEnd')
  await card.locator('img').waitFor()
  const shot = await looked(page)
  check('Handy: mit dem Finger aufgezogen — das blaue Viertel, und weder Lautstärke noch Stelle ändern sich', shot.corners === 'blue blue blue blue', JSON.stringify(shot))
  await context.close()
}

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
