// 1.3.18 („lass alles fluid sein von Animationen her“): what changes on the page moves there instead of jumping.
// A cover grows into the head of its page and goes back into its tile; a filtered list glides together; a menu leaves as
// it came and is nobody's any more while it goes; a fold unfolds to its height. With less motion asked for, none of it.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const cover = (hue) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="hsl(${hue} 45% 45%)"/><circle cx="100" cy="120" r="60" fill="hsl(${hue} 60% 75%)"/></svg>`)}`
const now = Date.now()
const LIST = Array.from({ length: 24 }, (_, n) => ({
  id: `s${n}`,
  title: `${['Nordlicht', 'Hafen', 'Laterne', 'Mondfahrt'][n % 4]} ${n + 1}`,
  url: '',
  status: n % 3 === 0 ? 'watching' : n % 3 === 1 ? 'later' : 'done',
  season: 1,
  episode: 3,
  seasons: [{ number: 1, episodes: 12, watched: n % 3 === 2 ? Array.from({ length: 12 }, (_, i) => i + 1) : [1, 2] }],
  cover: cover(n * 31),
  updatedAt: now - n * 1000,
  createdAt: now - n * 1000,
}))

const browser = await launch()
for (const [label, viewport, calm] of [
  ['Schreibtisch', { width: 1280, height: 900 }, false],
  ['Handy', { width: 390, height: 844 }, false],
  ['Ruhig', { width: 1280, height: 900 }, true],
]) {
  const context = await browser.newContext({ viewport, reducedMotion: calm ? 'reduce' : 'no-preference', serviceWorkers: 'block' })
  await context.addInitScript((list) => localStorage.getItem('sondra:saved_links') ?? localStorage.setItem('sondra:saved_links', JSON.stringify(list)), LIST)
  // Everything that leaves or travels, written down as it happens: a moment is too short to look for from outside.
  await context.addInitScript(() => {
    window.__left = []
    window.__travels = 0
    // Where the picture on its way stands in every frame.
    window.__way = []
    const follow = () => {
      const flying = document.querySelector('[data-flying]')?.getBoundingClientRect()
      if (flying) window.__way.push([Math.round(flying.x), Math.round(flying.y), Math.round(flying.width), Math.round(flying.height)])
      requestAnimationFrame(follow)
    }
    requestAnimationFrame(follow)
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes' && document.documentElement.hasAttribute('data-travel') && record.oldValue === null) window.__travels += 1
        for (const node of record.addedNodes) if (node instanceof HTMLElement && node.hasAttribute('data-leaving')) window.__left.push({ inert: node.inert, hidden: node.getAttribute('aria-hidden'), roles: node.querySelectorAll('[role], [data-play], [id]').length })
      }
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-travel', 'data-leaving'], attributeOldValue: true })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => !harmless(error) && errors.push(String(error)))
  await page.goto(`${BASE}#serien`)
  await page.locator('[data-pick="s1"]').waitFor()
  await page.waitForTimeout(700)

  /* -- the cover grows, and goes back ------------------------------------------------------------------------------- */
  await page.locator('[data-pick="s4"]').evaluate((node) => node.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(400)
  const scrolled = await page.evaluate(() => Math.round(window.scrollY))
  await page.locator('[data-pick="s4"] button').first().click()
  const head = page.locator('[data-cover-box="head"]')
  await head.waitFor()
  if (!calm) await page.screenshot({ path: `${OUT}fluid-${label}-wachsen.png` })
  await page.waitForFunction(() => document.documentElement.dataset.travel === undefined, null, { timeout: 5_000 })
  const travels = () => page.evaluate(() => window.__travels)
  check(`${label}: ${calm ? 'ohne Bewegung öffnet die Serie sofort' : 'das Cover wächst aus der Kachel in die Seite'}`, (await travels()) === (calm ? 0 : 1), String(await travels()))
  if (!calm) {
    const way = await page.evaluate(() => window.__way.splice(0))
    const box = await head.boundingBox()
    const widths = way.map(([, , width]) => width)
    const grows = widths.at(-1) >= widths[0]
    check('… Bild für Bild, ohne Rucken zurück', new Set(way.map(String)).size >= 5 && widths.every((width, n) => n === 0 || (grows ? width >= widths[n - 1] - 1 : width <= widths[n - 1] + 1)), widths.join(' '))
    check('… und landet genau dort, wo es danach steht', Math.abs(way.at(-1)[0] - box.x) <= 2 && Math.abs(way.at(-1)[1] - box.y) <= 2 && Math.abs(way.at(-1)[2] - box.width) <= 2 && Math.abs(way.at(-1)[3] - box.height) <= 2, `${way.at(-1)} / ${[box.x, box.y, box.width, box.height].map(Math.round)}`)
  }
  await page.waitForFunction(() => !document.querySelector('[data-flying]'), null, { timeout: 2_000 })
  check('… die Seite steht oben, das Bild ist ihr eigenes', (await page.evaluate(() => window.scrollY)) === 0 && (await head.evaluate((node) => getComputedStyle(node).opacity)) === '1' && (await head.evaluate((node) => node.getAnimations().length)) === 0)
  await page.goBack()
  await page.locator('[data-pick="s4"]').waitFor()
  await page.waitForFunction(() => document.documentElement.dataset.travel === undefined, null, { timeout: 5_000 })
  await page.waitForTimeout(150)
  check('… zurück steht die Liste, wo sie war', Math.abs((await page.evaluate(() => window.scrollY)) - scrolled) < 3 && (await travels()) === (calm ? 0 : 2), `${scrolled} → ${await page.evaluate(() => window.scrollY)}, ${await travels()}`)
  check('… und jede Kachel ist ganz da', (await page.locator('[data-pick="s4"]').evaluate((node) => getComputedStyle(node).opacity)) === '1')

  /* -- pressed on the way: the journey ends and the press lands where it points ----------------------------------------- */
  await page.locator('[data-pick="s4"] button').first().click()
  await head.waitFor()
  await page.waitForFunction(() => document.documentElement.dataset.travel === undefined, null, { timeout: 5_000 })
  await page.goBack()
  await page.locator('[data-pick="s4"]').waitFor()
  const spot = await page.locator('[data-pick="s4"] button').first().evaluate((node) => {
    const box = node.getBoundingClientRect()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, travels: document.documentElement.dataset.travel !== undefined }
  })
  await page.mouse.click(spot.x, spot.y)
  check(`${label}: ein Druck unterwegs kommt an`, await head.waitFor({ timeout: 3_000 }).then(() => true, () => false), spot.travels ? 'unterwegs gedrückt' : 'stand schon')
  await page.waitForFunction(() => document.documentElement.dataset.travel === undefined, null, { timeout: 5_000 })
  await page.goBack()
  await page.locator('[data-pick="s4"]').waitFor()
  await page.waitForFunction(() => document.documentElement.dataset.travel === undefined, null, { timeout: 5_000 })

  /* -- a filtered list glides ----------------------------------------------------------------------------------------- */
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(300)
  await page.locator('input[type="search"]').fill('Hafen')
  const gliding = await page.evaluate(() => document.getAnimations().filter((one) => one.effect?.getKeyframes?.().some((frame) => 'translate' in frame) && one.effect.target?.closest?.('[data-glide]')).length)
  check(`${label}: ${calm ? 'die Suche springt, wie gewünscht' : 'was bei der Suche bleibt, gleitet an seinen Platz'}`, calm ? gliding === 0 : gliding > 0, String(gliding))
  if (!calm) await page.screenshot({ path: `${OUT}fluid-${label}-gleiten.png` })
  await page.waitForTimeout(500)
  check('… danach steht alles still, sechs Serien', (await page.locator('[data-pick]').count()) === 6 && (await page.evaluate(() => document.getAnimations().filter((one) => one.effect?.target?.closest?.('[data-glide]') && one.playState === 'running').length)) === 0)
  await page.locator('input[type="search"]').fill('')
  await page.waitForTimeout(500)

  /* -- a menu leaves -------------------------------------------------------------------------------------------------- */
  const more = page.getByRole('button', { name: 'Mehr', exact: true }).first()
  await more.click()
  await page.getByText('Zufällige Serie würfeln').waitFor()
  await page.waitForTimeout(300)
  await page.evaluate(() => (window.__left.length = 0))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(40)
  const left = await page.evaluate(() => window.__left)
  check(`${label}: ${calm ? 'das Menü ist einfach weg' : 'das Menü geht, und ist für niemanden mehr da'}`, calm ? left.length === 0 : left.length === 1 && left[0].inert && left[0].hidden === 'true' && left[0].roles === 0, JSON.stringify(left))
  await page.waitForTimeout(350)
  check('… und lässt nichts zurück', (await page.locator('[data-leaving]').count()) === 0 && (await page.getByText('Zufällige Serie würfeln').count()) === 0)
  await more.click()
  await page.getByText('Zufällige Serie würfeln').waitFor()
  check('… es geht gleich wieder auf', true)
  await page.keyboard.press('Escape')

  /* -- a fold --------------------------------------------------------------------------------------------------------- */
  await page.getByRole('button', { name: /Was ist neu/ }).last().click()
  const release = page.locator('[data-release]').nth(3)
  await release.waitFor()
  await page.waitForTimeout(400)
  const tall = () => release.evaluate((node) => Math.round(node.getBoundingClientRect().height))
  const shut = await tall()
  await release.locator('button').first().click()
  await page.waitForTimeout(70)
  const way = await tall()
  await page.waitForTimeout(500)
  const open = await tall()
  check(`${label}: ${calm ? 'aufgeklappt ist sofort offen' : 'aufklappen entfaltet sich'}`, open > shut + 20 && (calm ? way === open : way > shut && way < open), `${shut} → ${way} → ${open}`)
  await release.locator('button').first().click()
  await page.waitForTimeout(400)
  check('… und wieder zu', (await release.locator('li').count()) === 0 && (await tall()) < open / 2, `${shut} → ${await tall()}`)
  await page.keyboard.press('Escape')

  /* -- what stands in the flow just goes: it was put back and taken out for ever, and the whole page stood still ------- */
  await page.evaluate(() => {
    const row = document.createElement('div')
    row.innerHTML = '<span class="pop">Nur Andere</span>'
    document.querySelector('main').append(row)
    setTimeout(() => row.remove(), 50)
  })
  await page.waitForTimeout(400)
  const alive = await Promise.race([page.evaluate(() => document.querySelectorAll('main > div > .pop').length === 0), new Promise((resolve) => setTimeout(() => resolve(false), 5_000))])
  check(`${label}: was in der Zeile stand, verschwindet, und die Seite lebt`, alive)
  if (!alive) process.exit(1)
  check(`${label}: keine Fehler`, errors.length === 0, errors.join(' | '))
  await context.close()
}
await browser.close()
finish()
