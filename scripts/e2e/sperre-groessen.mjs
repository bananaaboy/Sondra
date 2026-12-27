// The lock on every size (1.3.16): before the page, in the place of a tab and where it is set, with a PIN of six and of
// twelve digits, a pattern and a password — on small and tall phones, held sideways, on tablets, in a flat window and
// on large desks. Measured, not looked at: nothing past an edge, nothing over something else, keys large enough to hit,
// and the lock before the page needs no scrolling on any of them.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const PHONES = [[320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [430, 932], [568, 320], [667, 375], [844, 390], [932, 430]]
const TABLETS = [[600, 960], [768, 1024], [820, 1180], [1024, 768], [1180, 820], [1366, 1024]]
const DESKS = [[640, 700], [700, 800], [780, 900], [860, 700], [960, 600], [1024, 480], [1280, 720], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160]]
const SECRETS = [
  { name: 'PIN mit sechs Ziffern', button: 'PIN festlegen', value: '482916' },
  { name: 'PIN mit zwölf Ziffern', button: 'PIN festlegen', value: '482916037255' },
  { name: 'Muster', button: 'Muster festlegen', value: '1235789' },
  { name: 'Passwort', button: 'Passwort festlegen', value: 'quarz und mond' },
]

/** What sticks out of its place, overlaps or is too small — as words, empty when all is well. */
const measure = (page, selector, { fits }) =>
  page.evaluate(
    async ({ selector, fits }) => {
      // Two frames: the page is laid out for its new size, a pressed key is at rest again.
      await new Promise((done) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 60))
      const root = document.querySelector(selector)
      if (!root) return ['nicht da']
      const wide = window.innerWidth
      const out = []
      const frame = root.closest('dialog')?.getBoundingClientRect() ?? { left: 0, right: wide }
      const shown = [...root.querySelectorAll('button, input, h1, h2, p, [data-pin-slots], [data-pin-slots] > span, .lock-art')].filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
      for (const el of shown) {
        const box = el.getBoundingClientRect()
        const name = (el.getAttribute('aria-label') || el.textContent || el.className || '').trim().slice(0, 24)
        if (box.left < frame.left - 0.5 || box.right > frame.right + 0.5) out.push(`über den Rand: ${name} ${Math.round(box.left)}–${Math.round(box.right)}`)
        if (el.scrollWidth > el.clientWidth + 1 && /^(P|H1|H2|BUTTON)$/.test(el.tagName) && el.clientWidth && !el.closest('[role="group"]')) out.push(`abgeschnitten: ${name}`)
      }
      const keys = [...root.querySelectorAll('[role="group"] button')]
      for (const key of keys) {
        const box = key.getBoundingClientRect()
        if (box.width < 39.5 || Math.abs(box.width - box.height) > 1.5) out.push(`Taste ${key.getAttribute('aria-label')}: ${Math.round(box.width)} × ${Math.round(box.height)}`)
      }
      const blocks = [...root.querySelectorAll('.lock-side, .lock-head, .lock-entry, .lock-said, .lock-forgot')].filter((el) => el.getBoundingClientRect().height > 0)
      blocks.forEach((a, i) => {
        const one = a.getBoundingClientRect()
        for (const b of blocks.slice(i + 1)) {
          const two = b.getBoundingClientRect()
          if (one.left < two.right - 1 && two.left < one.right - 1 && one.top < two.bottom - 1 && two.top < one.bottom - 1) out.push(`übereinander: ${a.className.split(' ')[0]} und ${b.className.split(' ')[0]}`)
        }
      })
      if (document.documentElement.scrollWidth > wide + 1) out.push(`die Seite ist ${document.documentElement.scrollWidth} statt ${wide} breit`)
      if (fits && document.documentElement.scrollHeight > window.innerHeight + 1) out.push(`muss gerollt werden: ${document.documentElement.scrollHeight} in ${window.innerHeight}`)
      return [...new Set(out)].slice(0, 6)
    },
    { selector, fits },
  )

const shots = new Set(['320x568', '568x320', '844x390', '768x1024', '1024x768', '700x800', '1280x720', '2560x1440'])

for (const hand of ['Handy', 'Tablet', 'Schreibtisch']) {
  const touch = hand !== 'Schreibtisch'
  const sizes = hand === 'Handy' ? PHONES : hand === 'Tablet' ? TABLETS : DESKS
  const middle = hand === 'Handy' ? { width: 390, height: 844 } : { width: 1024, height: 900 }
  for (const secret of SECRETS) {
    const context = await browser.newContext({ viewport: middle, serviceWorkers: 'block', hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.on('pageerror', (e) => harmless(e) || errors.push(String(e)))
    await page.goto(BASE)
    await page.locator('header [data-settings-button]').click()
    const nav = page.locator('[data-settings] [data-settings-nav="pin"]')
    await nav.click()
    const dialog = page.locator('[data-settings] [data-pin-dialog]')
    await dialog.getByRole('button', { name: secret.button }).click()
    const enter = async (from = 0) => {
      if (secret.name === 'Passwort') await dialog.locator('input[type="password"]').fill(secret.value)
      else await page.keyboard.type(secret.value.slice(from))
      if (secret.name === 'Passwort' || !(await dialog.getByText(/wiederholen/).count()) || secret.name === 'Muster') await page.keyboard.press('Enter')
    }
    // Setting it, in the settings: measured on every size with something typed, which a turned phone must not lose.
    const typed = secret.name === 'Passwort' ? '' : secret.value.slice(0, 3)
    if (typed) await page.keyboard.type(typed)
    const setting = []
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      const found = await measure(page, '[data-settings] [data-pin-dialog]', { fits: false })
      if (!(await dialog.getByRole('button', { name: 'Abbrechen' }).count())) found.push('die Eingabe ist weg')
      if (found.length) setting.push(`${width}×${height}: ${found.join(', ')}`)
      if (shots.has(`${width}x${height}`) && secret.value === '482916') await page.screenshot({ path: `${OUT}sperre-groesse-festlegen-${width}x${height}.png` })
    }
    check(`${hand}, ${secret.name}: festlegen passt auf ${sizes.length} Grössen`, setting.length === 0, setting.join(' | '))
    await page.setViewportSize(middle)
    await enter(typed.length)
    await dialog.getByText(/wiederholen/).waitFor({ timeout: 5000 }).catch(async (e) => { await page.screenshot({ path: OUT + 'haengt.png' }); console.log(await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200))); throw e })
    await enter()
    await dialog.getByText(/festgelegt\./).first().waitFor({ timeout: 20_000 })

    // In the place of a tab.
    await page.goto(`${BASE}#merkliste`)
    await page.reload()
    await page.locator('[data-sperre="tabs"]').waitFor({ timeout: 15_000 })
    const inline = []
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      const found = await measure(page, '[data-sperre="tabs"]', { fits: false })
      if (found.length) inline.push(`${width}×${height}: ${found.join(', ')}`)
      if (shots.has(`${width}x${height}`) && secret.value === '482916') await page.screenshot({ path: `${OUT}sperre-groesse-reiter-${width}x${height}.png` })
    }
    check(`${hand}, ${secret.name}: die Sperre im Reiter passt auf ${sizes.length} Grössen`, inline.length === 0, inline.join(' | '))

    // Before the page: all of Sondra locked.
    await page.setViewportSize(middle)
    if (secret.name === 'Passwort') {
      await page.locator('[data-sperre] input[type="password"]').fill(secret.value)
      await page.keyboard.press('Enter')
    } else await page.keyboard.type(secret.value)
    if (secret.name === 'Muster') await page.keyboard.press('Enter')
    await page.locator('[data-sperre]').waitFor({ state: 'detached', timeout: 15_000 })
    await page.locator('header [data-settings-button]').click()
    await nav.click()
    await dialog.getByRole('radio', { name: 'Alles', exact: true }).click()
    await page.waitForTimeout(500)
    await page.reload()
    await page.locator('[data-sperre="all"]').waitFor({ timeout: 15_000 })
    const before = []
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      const found = await measure(page, '[data-sperre="all"]', { fits: true })
      if (found.length) before.push(`${width}×${height}: ${found.join(', ')}`)
      if (shots.has(`${width}x${height}`)) await page.screenshot({ path: `${OUT}sperre-groesse-${hand}-${SECRETS.indexOf(secret)}-${width}x${height}.png` })
    }
    check(`${hand}, ${secret.name}: die Sperre vor der Seite passt ohne Rollen auf ${sizes.length} Grössen`, before.length === 0, before.join(' | '))
    if (hand === 'Handy' && secret.value === '482916') {
      // A phone with a cutout and round corners: the app says how much stays clear.
      await page.setViewportSize({ width: 844, height: 390 })
      await page.evaluate(() => {
        for (const [side, value] of [['left', 47], ['right', 34], ['bottom', 21], ['top', 0]]) document.documentElement.style.setProperty(`--app-edge-${side}`, `${value}px`)
      })
      await page.waitForTimeout(250)
      const outside = await page.evaluate(() =>
        [...document.querySelectorAll('[data-sperre] button')]
          .map((b) => ({ name: b.getAttribute('aria-label') ?? b.textContent?.trim(), r: b.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && (r.left < 47 || r.right > innerWidth - 34 || r.bottom > innerHeight - 21 + 0.5))
          .map(({ name, r }) => `${name}: ${Math.round(r.left)}–${Math.round(r.right)}, bis ${Math.round(r.bottom)} in ${innerWidth}×${innerHeight}`),
      )
      check('Handy mit Aussparung, quer: jede Taste liegt im freien Bereich', outside.length === 0, outside.join(' | '))
    }
    await context.close()
  }
}
check('Keine Fehler auf der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
