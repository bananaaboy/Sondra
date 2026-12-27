// The widgets of the Android app (1.3.10, `src/lib/widgets.ts`), with a stand-in for the app that keeps what the page
// says: „Weiter: Folge 5“ and „Neue Kapitel“, a tap opens that series or that list, and a lock takes every title out.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const open = async (known) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
  await context.addInitScript(
    ([known]) => {
      if (location.protocol === 'about:') return
      window.sent = JSON.parse(sessionStorage.getItem('sent') ?? '[]')
      const port = {
        onmessage: null,
        postMessage(raw) {
          const m = JSON.parse(raw)
          if (m.type.startsWith('widget')) {
            window.sent.push(m)
            sessionStorage.setItem('sent', JSON.stringify(window.sent))
          }
          const answer = m.type === 'opened' ? [] : known && m.type === 'widgets' ? { ok: true, pin: true } : known && m.type === 'widget-pin' ? { ok: true } : { ok: false, error: 'rejected' }
          setTimeout(() => port.onmessage?.({ data: JSON.stringify({ id: m.id, answer }) }), 5)
        },
      }
      window.SondraNative = port
      if (localStorage.getItem('sondra:saved_links')) return
      const now = Date.now()
      const drawing = Object.assign(document.createElement('canvas'), { width: 200, height: 300 })
      const brush = drawing.getContext('2d')
      brush.fillStyle = '#0b4a22'
      brush.fillRect(0, 0, 200, 300)
      const poster = drawing.toDataURL('image/png')
      const series = (id, title, more) => ({ id, title, url: '', status: 'watching', season: 1, episode: 1, updatedAt: now - 1000, seasons: [{ number: 1, episodes: 12, watched: [] }], ...more })
      localStorage.setItem(
        'sondra:saved_links',
        JSON.stringify([
          series('A/1', 'Frieren', { episode: 5, seasons: [{ number: 1, episodes: 28, watched: [1, 2, 3, 4] }], updatedAt: now, cover: poster }),
          series('b-2', 'Dungeon Meshi', { season: 2, episode: 3, seasons: [{ number: 1, episodes: 2, watched: [1, 2] }, { number: 2, episodes: 9, watched: [1, 2] }], updatedAt: now - 500 }),
          series('c-3', 'Geheime Serie', { locked: true, updatedAt: now + 500 }),
          series('d-4', 'Fertige Serie', { status: 'done', updatedAt: now + 900 }),
        ]),
      )
      const chapter = (series, number, more) => ({ key: `${series.toLowerCase()}|kapitel ${number}`, series, chapter: `Kapitel ${number}`, number, at: now, date: now, ...more })
      localStorage.setItem('sondra:lesen:neu', JSON.stringify([chapter('Berserk', 376), chapter('Berserk', 375), chapter('Vagabond', 12.5), chapter('Gelesen', 1), chapter('Gesehen', 2, { seen: true }), chapter('Alt', 3, { at: now - 20 * 86_400_000, date: now - 20 * 86_400_000 })]))
      localStorage.setItem('sondra:lesen:stand', JSON.stringify({ 'gelesen|kapitel 1': { page: 9, total: 10, at: now } }))
    },
    [known],
  )
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  page.on('pageerror', (e) => harmless(e) || errors.push(String(e)))
  return page
}
const last = (page) => page.evaluate(() => window.sent.filter((m) => m.type === 'widgets').at(-1)?.state)
/** Asked from out here: the page's own rules let nothing be made into code in there. */
const until = async (page, test) => {
  const holds = new Function('state', `return ${test}`)
  for (let tries = 0; tries < 120; tries += 1) {
    if (holds(await last(page))) return
    await page.waitForTimeout(100)
  }
  throw new Error(`nicht eingetreten: ${test}`)
}

const page = await open(true)
await page.goto(BASE)
await until(page, 'state?.next.length')
let state = await last(page)
const say = () => JSON.stringify({ ...state, next: state?.next.map((row) => ({ ...row, cover: row.cover?.length })) })
check('„Weiter“: zuletzt Geschautes zuerst, mit Folge; die Staffel nur, wo es mehrere gibt', state.next.map((row) => `${row.title} ${row.line}`).join() === 'Frieren Weiter: Folge 5,Dungeon Meshi Weiter: Staffel 2, Folge 3', say())
check('…mit dem Poster, wo es eines gibt', /^(UklG|\/9j\/)/.test(state.next[0].cover ?? '') && !state.next[1].cover, state.next[0].cover?.slice(0, 12))
check('Eine einzeln gesperrte Serie steht nie auf dem Startbildschirm', !JSON.stringify(state).includes('Geheime'))
check('„Neue Kapitel“: von dieser Woche, weder gelesen noch gesehen, je Serie eine Zeile', state.fresh.count === 3 && state.fresh.rows.map((row) => `${row.title} ${row.line}`).join() === 'Berserk Kapitel 375–376,Vagabond Kapitel 12.5', say())

/* -- A tap ---------------------------------------------------------------------------------------------------------- */
await page.evaluate((hash) => (location.hash = hash), state.next[0].hash)
await page.getByRole('heading', { name: 'Frieren' }).first().waitFor()
check('Antippen öffnet genau diese Serie, auch mit einem Schrägstrich in der Kennung', (await page.evaluate(() => location.hash)) === '#serien')
await page.evaluate((hash) => (location.hash = hash), state.next[1].hash)
await page.getByRole('heading', { name: 'Dungeon Meshi' }).first().waitFor()
check('…und danach die andere, ohne den Reiter zu verlassen', true)
await page.evaluate(() => (location.hash = '#lesen/neu'))
await page.getByRole('dialog', { name: 'Neue Kapitel' }).waitFor()
check('„Neue Kapitel“ öffnet die Liste in „Lesen“', (await page.evaluate(() => location.hash)) === '#lesen')
await page.goto('about:blank')
await page.goto(`${BASE}#lesen/neu`)
await page.getByRole('dialog', { name: 'Neue Kapitel' }).waitFor()
check('…auch wenn Sondra dafür erst startet', true)
await page.keyboard.press('Escape')

/* -- Watching on ------------------------------------------------------------------------------------------------------ */
await page.evaluate(() => (location.hash = `#merkliste/${encodeURIComponent('A/1')}`))
await page.getByRole('button', { name: /Folge 5 gesehen/ }).first().click()
check('Ein Widget von vorher (#merkliste/…) öffnet dieselbe Serie', (await page.evaluate(() => location.hash)) === '#serien')
await until(page, "state?.next[0]?.line === 'Weiter: Folge 6'")
check('Eine Folge abgehakt: das Widget sagt die nächste', (await last(page)).next[0].title === 'Frieren')

/* -- Einstellungen ------------------------------------------------------------------------------------------------------ */
await page.locator('header [data-settings-button]').click()
const sheet = page.locator('[data-settings]')
await sheet.locator('[data-settings-nav="darstellung"]').click()
await sheet.getByRole('button', { name: '„Weiter“ hinzufügen' }).click()
await sheet.getByRole('button', { name: '„Neue Kapitel“ hinzufügen' }).click()
check('Einstellungen: beide lassen sich von dort auf den Startbildschirm legen', (await page.evaluate(() => window.sent.filter((m) => m.type === 'widget-pin').map((m) => m.kind).join())) === 'next,new')
await sheet.getByRole('heading', { name: 'Auf dem Startbildschirm' }).scrollIntoViewIfNeeded()
await page.waitForTimeout(400)
await page.screenshot({ path: `${OUT}widgets-einstellungen.png` })
await page.reload()
await page.locator('header [data-settings-button]').click()

/* -- The lock ----------------------------------------------------------------------------------------------------------- */
await sheet.locator('[data-settings-nav="pin"]').click()
await sheet.getByRole('button', { name: 'PIN festlegen' }).click()
await page.keyboard.type('482916')
await page.keyboard.press('Enter')
await sheet.getByText('PIN wiederholen').waitFor()
await page.keyboard.type('482916')
await page.keyboard.press('Enter')
await until(page, 'state?.locked')
state = await last(page)
check('Mit einer Sperre geht kein Titel mehr hinaus, auch solange sie offen ist', state.next.length === 0 && state.fresh.count === 0 && !/Frieren|Berserk/.test(JSON.stringify(state)), say())
await page.reload()
await page.waitForTimeout(2500)
check('…und nach dem Neustart ebenso', (await last(page)).locked === true && !(await page.evaluate(() => window.sent.slice(-1)[0].state?.next?.length)))

/* -- An app before 1.3.10 ------------------------------------------------------------------------------------------------ */
const old = await open(false)
await old.goto(BASE)
await old.waitForFunction(() => window.sent.length > 0)
await old.locator('header [data-settings-button]').click()
await old.locator('[data-settings] [data-settings-nav="darstellung"]').click()
await old.locator('[data-settings]').getByRole('heading', { name: 'Vibration' }).waitFor()
await old.waitForTimeout(1500)
check('Eine ältere App: einmal gefragt, danach steht nichts von Widgets da', (await old.evaluate(() => window.sent.length)) === 1 && (await old.getByText('Auf dem Startbildschirm').count()) === 0)

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
