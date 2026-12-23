// „Sondra unterstützen“ (src/lib/donate.ts, src/components/DonatePart.tsx): a donation, voluntary, unlocking nothing.
// Every way opens a donation page in the browser (Stripe, PayPal …); Sondra sees no payment data. The setting
// (SPENDEN_URL) comes in through the seam `__sondraSpendenTest` instead of a build of its own:
// - none: no part, no button in „Über Sondra“;
// - a list of Stripe Payment Links: named tiles, smallest first, each opening its own page, „Eigener Betrag“ the
//   `frei` page — also in the Windows app (a stand-in `sondraApp`, as in the Store build);
// - one page: one button;
// - a page that takes the amount (`{betrag}`): the amount typed here goes into the address.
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
  return sheet
}

/** A page whose window.open is counted instead of opening anything. */
const setup = async (setting, { app = false, viewport = { width: 1280, height: 900 } } = {}) => {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' })
  await context.addInitScript(
    ({ setting, app }) => {
      if (setting !== null) window.__sondraSpendenTest = setting
      window.__opened = []
      window.open = (url) => {
        window.__opened.push(String(url))
        return null
      }
      if (app) {
        const stub = () => Promise.resolve(false)
        window.sondraApp = {
          updateState: () => Promise.resolve({ status: 'idle' }),
          checkForUpdates: () => Promise.resolve({ status: 'idle' }),
          installUpdate: stub,
          onUpdate: () => () => {},
          onWindowState: () => () => {},
        }
      }
    },
    { setting, app },
  )
  const page = await context.newPage()
  watch(page)
  return { context, page }
}
const opened = (page) => page.evaluate(() => window.__opened)

/* -- Without a setting -------------------------------------------------------------------------------------------- */
{
  const { context, page } = await setup(null)
  const sheet = await openSettings(page)
  check('Ohne Spendenweg gibt es keinen Teil „Sondra unterstützen“', (await sheet.locator('[data-settings-nav="spenden"]').count()) === 0)
  await sheet.locator('[data-settings-nav="ueber"]').click()
  await sheet.getByRole('button', { name: 'Was ist neu' }).waitFor()
  check('… und in „Über Sondra“ keinen Knopf dafür', (await sheet.locator('[data-donate-open]').count()) === 0)
  await context.close()
}

/* -- Stripe Payment Links, in the Windows app ------------------------------------------------------------------- */
const LIST = '10=https://buy.stripe.com/test_zehn, 3=https://buy.stripe.com/test_drei, 5=https://buy.stripe.com/test_fuenf, frei=https://buy.stripe.com/test_frei'
{
  const { context, page } = await setup(LIST, { app: true })
  const sheet = await openSettings(page)
  check('In der App (auch im Store): der Teil steht in der Liste', (await sheet.locator('[data-settings-nav="spenden"]').count()) === 1)
  await sheet.locator('[data-settings-nav="ueber"]').click()
  await sheet.locator('[data-donate-open]').click()
  const part = sheet.locator('[data-settings-part="spenden"]')
  await part.locator('p, button').first().waitFor()
  await part.waitFor()
  check('„Über Sondra“ führt dorthin, mit Bild aus Formen', (await part.locator('header .shape-morph').count()) === 3)
  const text = await part.innerText()
  check('Der Satz sagt: frei, ohne Werbung, schaltet nichts frei', /ohne Werbung/.test(text) && /schaltet nichts frei/.test(text))
  check('Kein Wort vom Microsoft Store', !/Microsoft Store/.test(text))
  const amounts = await part.locator('[data-donate-amount]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-donate-amount')))
  check('Die Beträge, kleinster zuerst', amounts.join(',') === '3,5,10', amounts.join(','))
  const names = await part.locator('[data-donate-amount] [data-donate-name]').allInnerTexts()
  check('Mit Sondras Namen', names.join('|') === 'Eine Folge|Ein Filmabend|Eine Staffel', names.join('|'))
  check('Der Preis steht in Courier', (await part.locator('[data-donate-amount] .font-mono').first().innerText()) === 'CHF 3')
  await part.locator('[data-donate-amount="5"]').click()
  await part.locator('[data-donate-free]').click()
  const went = await opened(page)
  check('Ein Betrag öffnet seine Seite, „Eigener Betrag“ die freie', went.join(' ') === 'https://buy.stripe.com/test_fuenf https://buy.stripe.com/test_frei', went.join(' '))
  check('Kein Feld für einen Betrag: der wird bei Stripe gewählt', (await part.locator('[data-donate-own-input]').count()) === 0)
  await page.screenshot({ path: `${OUT}spenden-stripe.png` })
  await context.close()
}

/* -- One page --------------------------------------------------------------------------------------------------- */
{
  const { context, page } = await setup('https://buy.stripe.com/test_eine')
  const sheet = await openSettings(page)
  await sheet.locator('[data-settings-nav="spenden"]').click()
  const part = sheet.locator('[data-settings-part="spenden"]')
  await part.locator('p, button').first().waitFor()
  await part.locator('[data-donate-link]').click()
  check('Eine Seite: ein Knopf, der sie öffnet', (await opened(page)).join(' ') === 'https://buy.stripe.com/test_eine')
  check('… ohne Kacheln', (await part.locator('[data-donate-list]').count()) === 0)
  await context.close()
}

/* -- A page that takes the amount, on a phone -------------------------------------------------------------------- */
{
  const { context, page } = await setup('https://paypal.me/sondra/{betrag}', { viewport: { width: 390, height: 844 } })
  const sheet = await openSettings(page)
  await sheet.locator('[data-settings-nav="spenden"]').click()
  const part = sheet.locator('[data-settings-part="spenden"]')
  await part.locator('p, button').first().waitFor()
  await part.locator('[data-donate-list]').waitFor()
  check('Mit {betrag}: fünf Beträge und ein eigener', (await part.locator('[data-donate-amount]').count()) === 5 && (await part.locator('[data-donate-own]').count()) === 1)
  const own = part.locator('[data-donate-own]')
  const field = own.locator('[data-donate-own-input]')
  const give = own.locator('[data-donate-own-give]')
  check('Leer: der Knopf geht nicht', await give.isDisabled())
  await field.fill('abc')
  check('Unsinn: ein Satz, der Knopf geht nicht', /Bitte einen Betrag/.test(await own.innerText()) && (await give.isDisabled()))
  await field.fill('7,50')
  check('7,50: der Knopf nennt den Betrag', (await give.innerText()).includes('CHF 7.50 spenden'), await give.innerText())
  await give.click()
  check('… und die Adresse trägt ihn', (await opened(page)).at(-1) === 'https://paypal.me/sondra/7.50', (await opened(page)).join(' '))
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  check('Am Handy läuft nichts über den Rand', !overflow)
  await page.screenshot({ path: `${OUT}spenden-handy.png` })
  await context.close()
}

/* -- A list with a bad entry ------------------------------------------------------------------------------------- */
{
  const { context, page } = await setup('5=https://buy.stripe.com/a, 10=http://buy.stripe.com/b')
  const sheet = await openSettings(page)
  check('Eine Liste mit einem schlechten Eintrag: kein Teil', (await sheet.locator('[data-settings-nav="spenden"]').count()) === 0)
  await context.close()
}

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
