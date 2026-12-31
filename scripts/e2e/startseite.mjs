// The start page and the shapes behind every page (1.3.16): nothing runs out of the screen on any width, the tile
// „Serien“ wears the cover of the series one is watching — not behind a lock —, a group's rest is its last tile, an
// empty page has a picture and a way on, and every shape stands still until somebody touches it.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const COVER = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#c81e28"/></svg>')}`
const LIST = [{ id: 'a', title: 'Quarzserie', url: '', cover: COVER, status: 'watching', season: 1, episode: 4, seasons: [{ number: 1, episodes: 12 }], watched: { 1: [1, 2, 3] }, updatedAt: Date.now() }]
const PAGES = ['serien', 'kalender', 'lesen', 'galerie', 'abspielen', 'ordner', 'tresor', 'herunterladen', 'geraete', 'spiegeln', 'umwandeln', 'video', 'bilder', 'untertitel', 'ton', 'mischen', 'spuren-trennen', 'lautstaerke', 'zerschneiden', 'tonart', 'bildschirm', 'mikrofon']

const browser = await launch()
const errors = []
const open = async ({ list = null, ...options } = {}) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', ...options })
  await context.addInitScript((seed) => {
    if (seed && !localStorage.getItem('sondra:saved_links')) localStorage.setItem('sondra:saved_links', JSON.stringify(seed))
  }, list)
  const page = await context.newPage()
  page.on('pageerror', (error) => {
    if (!harmless(error)) errors.push(String(error))
  })
  return { context, page }
}
/** How far the page can be pushed sideways, which is never. */
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
/** Texts cut off or laid over one another inside the tiles and heads. */
const clipped = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('main button, main h1, main h2, main p')]
      .filter((node) => node.offsetParent && node.textContent.trim() && !node.closest('[data-scroll-x]'))
      .filter((node) => {
        const box = node.getBoundingClientRect()
        return box.width > 0 && (box.left < -1 || box.right > document.documentElement.clientWidth + 1)
      })
      .map((node) => node.textContent.trim().slice(0, 40)),
  )

/* -- every width ------------------------------------------------------------------------------------------------- */
{
  const { context, page } = await open({ list: LIST })
  await page.goto(BASE)
  await page.locator('[data-tool]').first().waitFor()
  const wrong = []
  for (const width of [320, 360, 390, 430, 600, 768, 1024, 1280, 1536, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(120)
    const push = await sideways(page)
    const cut = await clipped(page)
    if (push > 0 || cut.length) wrong.push(`${width}: ${push}px ${cut.join(' / ')}`)
  }
  check('Die Startseite läuft auf keiner Breite aus dem Bild (320 bis 2560)', wrong.length === 0, wrong.join(' | '))
  await page.setViewportSize({ width: 1280, height: 900 })

  const tile = page.locator('main button', { has: page.locator('[data-cover-tile]') })
  check('Die Kachel „Serien“ trägt das Cover der nächsten Serie', (await tile.count()) === 1 && /Serien/.test(await tile.innerText()) && /Quarzserie/.test(await tile.innerText()), await tile.innerText().catch(() => 'keine'))
  const drawn = () => tile.locator('canvas').evaluate((node) => [...node.getContext('2d').getImageData(node.width >> 1, node.height >> 1, 1, 1).data])
  for (let tries = 0; tries < 30 && (await drawn().catch(() => [0]))[0] < 150; tries += 1) await page.waitForTimeout(100)
  check('… wirklich gezeichnet', (await drawn().catch(() => [0]))[0] > 150, String(await drawn().catch((e) => e)))
  await page.screenshot({ path: `${OUT}startseite.png` })

  const more = page.locator('[data-more-tools]').first()
  const group = await more.getAttribute('data-more-tools')
  const count = Number(/\d+/.exec(await more.innerText())[0])
  const before = await page.locator('[data-tool]').count()
  await more.click()
  await page.waitForTimeout(300)
  check('„Noch n Werkzeuge“ ist die letzte Kachel und zeigt genau so viele', (await page.locator('[data-tool]').count()) === before + count, `${group}: ${before} + ${count} → ${await page.locator('[data-tool]').count()}`)

  // Still until touched: a shape that glides costs every scrolled frame.
  await page.mouse.move(2, 2)
  await page.waitForTimeout(900)
  const running = await page.evaluate(() => document.getAnimations().filter((one) => one.playState === 'running' && !one.effect?.target?.closest?.('[data-festtag], [data-fest-weather], [data-fest-ground]')).map((one) => `${one.animationName ?? one.transitionProperty ?? 'WAAPI'}`))
  check('Unberührt bewegt sich nichts', running.length === 0, running.join(', '))
  await context.close()
}

/* -- every page wears its shapes, and none is wider than the screen ------------------------------------------------ */
for (const [name, options] of [['am Schreibtisch', {}], ['auf dem Handy', { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }]]) {
  const { context, page } = await open({ ...options, reducedMotion: 'reduce' })
  await page.goto(BASE)
  const bare = []
  const wide = []
  for (const slug of PAGES) {
    await page.evaluate((hash) => (location.hash = hash), slug)
    await page.locator('main [data-shape-field]:visible, main [data-shape-field]').first().waitFor({ state: 'attached', timeout: 15_000 }).catch(() => undefined)
    await page.waitForTimeout(250)
    if (!(await page.locator('main [data-shape-field]').evaluateAll((nodes) => nodes.some((node) => node.getClientRects().length > 0)))) bare.push(slug)
    const push = await sideways(page)
    if (push > 0) wide.push(`${slug}: ${push}px`)
  }
  check(`Jede Seite trägt ihre Formen, ${name}`, bare.length === 0, bare.join(', '))
  check(`… und keine läuft aus dem Bild, ${name}`, wide.length === 0, wide.join(', '))
  const empty = []
  for (const slug of ['kalender', 'galerie', 'lesen']) {
    await page.evaluate((hash) => (location.hash = hash), slug)
    const state = page.locator('main [data-empty-state]:visible').first()
    await state.waitFor({ timeout: 8000 }).catch(() => undefined)
    if (!(await state.count()) || !(await state.innerText()).trim()) empty.push(slug)
  }
  check(`Eine leere Seite hat ein Bild und sagt, wie es weitergeht, ${name}`, empty.length === 0, empty.join(', '))
  await context.close()
}

/* -- behind a lock: no cover, no title ----------------------------------------------------------------------------- */
{
  const { context, page } = await open({ list: LIST })
  await page.goto(BASE)
  await page.locator('header [data-settings-button]').click()
  await page.locator('[data-settings] [data-settings-nav="pin"]').click()
  const dialog = page.locator('[data-settings] [data-pin-dialog]')
  await dialog.getByRole('button', { name: 'PIN festlegen' }).click()
  await page.keyboard.type('482916')
  if (!(await dialog.getByText(/wiederholen/).count())) await page.keyboard.press('Enter')
  await dialog.getByText(/wiederholen/).waitFor({ timeout: 5000 })
  await page.keyboard.type('482916')
  await dialog.getByText(/festgelegt\./).first().waitFor({ timeout: 20_000 })
  await page.reload()
  await page.locator('[data-tool]').first().waitFor()
  await page.waitForTimeout(600)
  check('Gesperrt: weder Cover noch Titel auf der Startseite', (await page.locator('[data-cover-tile]').count()) === 0 && !(await page.locator('body').innerText()).includes('Quarzserie'))
  await context.close()
}

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
