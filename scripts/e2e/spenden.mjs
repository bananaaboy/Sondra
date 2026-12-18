// „Sondra unterstützen“ (src/lib/donate.ts, src/components/DonatePart.tsx): a donation, voluntary, unlocking nothing.
// The website built without a donation link has no such part. The Store build is a stand-in for the app
// (window.sondraApp.donate, as desktop/preload.cjs hands it out): the amounts, smallest first; a purchase cancelled
// in the Store's dialog says nothing, one that went through says thanks, one that failed says why; the list that
// did not load can be asked again. A Store build without its helper shows no part — and no link either.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const watch = (page) =>
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })

const openSettings = async (page) => {
  await page.goto(BASE)
  const gear = page.locator('header [data-settings-button]')
  await gear.waitFor({ timeout: 15_000 })
  await gear.click()
  const sheet = page.locator('[data-settings]')
  await sheet.waitFor()
  // The route is asked once, asynchronously: give it a moment to arrive.
  await page.waitForTimeout(300)
  return sheet
}

/* -- The website without a link ----------------------------------------------------------------------------------- */
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  watch(page)
  const sheet = await openSettings(page)
  check('Ohne Spendenweg gibt es keinen Teil „Sondra unterstützen“', (await sheet.locator('[data-settings-nav="spenden"]').count()) === 0)
  await sheet.locator('[data-settings-nav="ueber"]').click()
  check('… und in „Über Sondra“ keinen Knopf dafür', (await sheet.locator('[data-donate-open]').count()) === 0)
  await context.close()
}

/* -- The Store build ---------------------------------------------------------------------------------------------- */
const standIn = (mode) => {
  window.__donate = { asked: [], mode }
  let listCalls = 0
  let release = null
  const stub = () => Promise.resolve(false)
  window.sondraApp = {
    updateState: () => Promise.resolve({ status: 'idle' }),
    checkForUpdates: () => Promise.resolve({ status: 'idle' }),
    installUpdate: stub,
    onUpdate: () => () => {},
    onWindowState: () => () => {},
    donate: (action, ...args) => {
      window.__donate.asked.push([action, ...args])
      if (action === 'status') return Promise.resolve(mode === 'no-helper' ? { available: false, store: true } : { available: true, store: true })
      if (action === 'products') {
        listCalls += 1
        if (mode === 'flaky' && listCalls === 1) return Promise.resolve({ ok: false, reason: 'network' })
        return Promise.resolve({
          ok: true,
          products: [
            { id: '9NSPENDE00010', title: 'Grosse Spende', description: 'Für einen langen Abend', price: 'CHF 10.00' },
            { id: '9NSPENDE0001', title: 'Kaffee', description: 'Ein Kaffee für die nächste Nacht', price: 'CHF 3.00' },
            { id: '9NSPENDE0002', title: 'Kleine Spende', description: '', price: 'CHF 1.00' },
            { id: '9NSPENDE0003', title: 'Mittlere Spende', description: '', price: 'CHF 5.00' },
          ],
        })
      }
      if (action === 'buy') {
        const n = window.__donate.asked.filter(([kind]) => kind === 'buy').length
        // The first purchase waits for the test to let it go: the dialog of the Store is „open“ meanwhile.
        if (n === 1) return new Promise((resolve) => (release = () => resolve({ ok: true, status: 'cancelled' })))
        if (n === 2) return Promise.resolve({ ok: true, status: 'done', fulfilled: true })
        return Promise.resolve({ ok: false, reason: 'network', detail: '0x80072EFD' })
      }
      return Promise.resolve({ ok: false, reason: 'unknown-action' })
    },
  }
  window.__releaseBuy = () => release?.()
}

{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await context.addInitScript(standIn, 'ok')
  const page = await context.newPage()
  watch(page)
  const sheet = await openSettings(page)
  check('Im Store: der Teil „Sondra unterstützen“ steht in der Liste', (await sheet.locator('[data-settings-nav="spenden"]').count()) === 1)
  await sheet.locator('[data-settings-nav="ueber"]').click()
  await sheet.locator('[data-donate-open]').click()
  const part = sheet.locator('[data-settings-part="spenden"]')
  await part.waitFor()
  check('… „Über Sondra“ führt dorthin, mit Bild aus Formen', (await part.locator('header .shape-morph').count()) === 3)
  check('Der Satz sagt: frei, ohne Werbung, schaltet nichts frei', /ohne Werbung/.test(await part.innerText()) && /schaltet nichts frei/.test(await part.innerText()))
  await part.locator('[data-donate-list]').waitFor()
  const ids = await part.locator('[data-donate-item]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-donate-item')))
  check('Eine falsche Store-ID fällt weg, die Beträge stehen aufsteigend', ids.join(',') === '9NSPENDE0002,9NSPENDE0001,9NSPENDE0003', ids.join(','))
  check('Der Preis steht in Courier', (await part.locator('[data-donate-item] .font-mono').first().innerText()) === 'CHF 1.00')
  await page.screenshot({ path: `${OUT}spenden.png` })

  await part.locator('[data-donate-item="9NSPENDE0001"]').click()
  await page.waitForTimeout(100)
  const disabled = await part.locator('[data-donate-item]').evaluateAll((nodes) => nodes.every((node) => node.disabled))
  check('Solange das Fenster des Stores offen ist, wartet jede Kachel', disabled && /Fenster des Stores ist offen/.test(await part.innerText()))
  await page.evaluate(() => window.__releaseBuy())
  await page.waitForTimeout(150)
  check('Abgebrochen: kein Wort, die Kacheln gehen wieder', !(await part.locator('[data-donate-item]').first().isDisabled()) && !/Danke!/.test(await part.innerText()))
  await part.locator('[data-donate-item="9NSPENDE0001"]').click()
  await part.getByText('Danke!').waitFor({ timeout: 5_000 })
  check('Gespendet: „Danke!“', true)
  await part.locator('[data-donate-item="9NSPENDE0003"]').click()
  await part.getByText('Keine Verbindung zum Microsoft Store').waitFor({ timeout: 5_000 })
  check('Gescheitert: ein Satz, warum', true)
  const bought = await page.evaluate(() => window.__donate.asked.filter(([kind]) => kind === 'buy').map(([, id]) => id))
  check('Gekauft wird genau die gewählte Store-ID', bought.join(',') === '9NSPENDE0001,9NSPENDE0001,9NSPENDE0003', bought.join(','))
  await context.close()
}

{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
  await context.addInitScript(standIn, 'flaky')
  const page = await context.newPage()
  watch(page)
  const sheet = await openSettings(page)
  await sheet.locator('[data-settings-nav="spenden"]').click()
  const part = sheet.locator('[data-settings-part="spenden"]')
  await part.locator('[data-donate-state="failed"]').waitFor({ timeout: 5_000 })
  check('Antwortet der Store nicht, steht es da, mit „Erneut versuchen“', /antwortet gerade nicht/.test(await part.innerText()))
  await part.getByRole('button', { name: 'Erneut versuchen' }).click()
  await part.locator('[data-donate-list]').waitFor({ timeout: 5_000 })
  check('… und beim zweiten Mal kommen die Beträge', (await part.locator('[data-donate-item]').count()) === 3)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  check('Am Handy läuft nichts über den Rand', !overflow)
  await page.screenshot({ path: `${OUT}spenden-handy.png` })
  await context.close()
}

{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await context.addInitScript(standIn, 'no-helper')
  const page = await context.newPage()
  watch(page)
  const sheet = await openSettings(page)
  check('Store-Paket ohne Helfer: kein Teil, auch kein Link', (await sheet.locator('[data-settings-nav="spenden"]').count()) === 0)
  await context.close()
}

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
