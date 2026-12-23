// Downloads for later (1.3.10, Windows app): two addresses planned for the night start by themselves behind another
// tool, the computer is told to stay awake until then, „Danach“ waits for them; one that was missed asks instead. And
// what closing the window means. The app is a stand-in that writes down what the page tells it; the clock is Playwright's.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const foreign = []
const asked = []
const open = async (app) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', locale: 'de-CH', timezoneId: 'Europe/Zurich', ...(app ? { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Electron/38.0.0 Safari/537.36' } : {}) })
  await context.clock.install({ time: new Date('2026-12-23T21:00:00+01:00') })
  await context.route('**/api/resolve', async (route) => {
    const { url } = route.request().postDataJSON()
    asked.push(url)
    const name = url.split('/').pop()
    if (name === 'weg.mp4') return route.fulfill({ status: 404, json: { error: 'gone', message: 'Die Seite kennt diese Adresse nicht mehr.' } })
    await route.fulfill({ json: { kind: 'direct', source: 'direct', title: `Folge ${name.replace('.mp4', '')}`, author: null, durationSeconds: 60, thumbnail: null, streams: [{ id: 's', label: '720p', hasVideo: true, hasAudio: true, width: 1280, height: 720, ext: 'mp4', mime: 'video/mp4', bytes: 2000, token: '', directUrl: `${BASE}datei/${name}` }] } })
  })
  await context.route('**/datei/*', (route) => route.fulfill({ body: Buffer.alloc(2000, 7), contentType: 'video/mp4' }))
  await context.route('http://localhost:9000/**', (route) => route.abort())
  await context.route('http://127.0.0.1:9000/**', (route) => route.abort())
  if (app)
    await context.addInitScript(() => {
      const no = () => Promise.resolve(false)
      window.said = []
      window.states = []
      let mode = 'ask'
      window.sondraApp = {
        updateState: () => Promise.resolve({ status: 'idle', version: '1.3.10' }),
        checkForUpdates: () => Promise.resolve({ status: 'idle', version: '1.3.10' }),
        installUpdate: no,
        onUpdate: () => () => {},
        onWindowState: (callback) => (window.states.push(callback), () => {}),
        notify: (title, body) => (window.said.push(['notify', title, body]), Promise.resolve(true)),
        power: (action) => (window.said.push(['power', action]), Promise.resolve(action === 'status' ? { available: true } : { ok: true })),
        background: (action, value) => {
          window.said.push([action, value])
          if (action === 'set') mode = value
          return Promise.resolve({ available: true, mode })
        },
      }
    })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (error) => !harmless(error) && errors.push(String(error)))
  page.on('request', (request) => /^https?:/.test(request.url()) && !request.url().startsWith(new URL(BASE).origin) && !/:900\d\//.test(request.url()) && foreign.push(request.url()))
  return page
}
const enter = async (page, addresses) => {
  await page.getByRole('textbox', { name: 'Adresse zum Herunterladen' }).fill(addresses)
  await page.getByRole('textbox', { name: 'Adresse zum Herunterladen' }).press('Enter')
}
const lastWork = (page) => page.evaluate(() => window.said.filter(([what]) => what === 'work').at(-1)?.[1])

/* -- Planned for the night -------------------------------------------------------------------------------------- */
const page = await open(true)
await page.goto(`${BASE}#herunterladen`)
await enter(page, 'https://beispiel.test/1.mp4, https://beispiel.test/2.mp4')
await page.getByText('2 Einträge').waitFor()
await page.getByText('Folge 2').first().waitFor()
await page.getByRole('button', { name: 'Später laden …' }).click()
const dialog = page.locator('[data-plan-dialog]')
await dialog.waitFor()
check('Später laden: vorgeschlagen ist zwei Uhr nachts, mit Tag und Dauer', /^Beginnt morgen um 02:00, in (5 Std\.|4 Std\. 59 Min\.)$/.test(await dialog.locator('[data-plan-when]').innerText()), await dialog.locator('[data-plan-when]').innerText())
await dialog.getByRole('button', { name: 'In einer Stunde' }).click()
check('…oder heute, in einer Stunde', /^Beginnt heute um 22:0\d, in (1 Std\.|59 Min\.)/.test(await dialog.locator('[data-plan-when]').innerText()))
await dialog.getByRole('button', { name: 'Nachts um 2' }).click()
await dialog.getByLabel('Danach').selectOption('shutdown')
check('Danach herunterfahren, aber die Dateien gingen nur in die Sitzung: das steht da', (await dialog.getByText('Die Dateien gingen in die Sitzung').count()) === 1)
await page.waitForTimeout(400)
await page.screenshot({ path: `${OUT}geplant-fenster.png` })
await dialog.getByRole('button', { name: 'Planen', exact: true }).click()
const planned = page.locator('[data-planned]')
await planned.waitFor()
check('Geplant: Zeit, was danach kommt, und die Titel', /2 Downloads morgen um 02:00.*danach herunterfahren.*Folge 1.*Folge 2/s.test(await planned.innerText()), await planned.innerText())
check('…und nicht mehr in der Liste zum Laden', (await page.getByText('2 Einträge').count()) === 0)
let work = await lastWork(page)
check('Die App weiss es: zwei, um zwei Uhr, und der Computer bleibt wach', work?.planned === 2 && work.wake === true && new Date(work.at).toISOString() === '2026-12-24T01:00:00.000Z', JSON.stringify(work))
await page.waitForTimeout(400)
await page.screenshot({ path: `${OUT}geplant.png` })

await page.reload()
await planned.waitFor()
check('Nach einem Neustart steht der Plan noch da', /2 Downloads morgen um 02:00/.test(await planned.innerText()))
await page.goto(`${BASE}#kalender`)
await page.reload()
await page.getByRole('heading', { name: 'Kalender' }).first().waitFor()
const before = asked.length
await page.clock.fastForward('04:50:00')
await page.waitForTimeout(500)
check('Vor der Zeit geschieht nichts', asked.length === before)
await page.clock.fastForward('00:11:00')
await page.waitForFunction(() => window.said.some(([what, title]) => what === 'notify' && title === 'Batch-Download abgeschlossen'), null, { timeout: 20_000 })
check('Um zwei Uhr lädt es von selbst, hinter dem Kalender, mit frisch gesuchten Adressen', asked.slice(before).sort().join() === 'https://beispiel.test/1.mp4,https://beispiel.test/2.mp4', asked.slice(before).join())
const ending = page.getByRole('dialog', { name: 'Herunterfahren' })
await ending.waitFor()
check('Danach: der Countdown zählt die zwei, und lässt sich abbrechen', /2 Downloads sind fertig/.test(await ending.innerText()))
await ending.getByRole('button', { name: 'Abbrechen' }).click()
check('…dann bleibt der Computer an', (await page.evaluate(() => window.said.filter(([what, action]) => what === 'power' && action !== 'status').length)) === 0)
work = await lastWork(page)
check('Nichts mehr geplant: die App lässt den Computer wieder schlafen', work?.planned === 0 && work.active === 0, JSON.stringify(work))
await page.goto(`${BASE}#herunterladen`)
await page.getByText('2 von 2 geladen').waitFor()
check('Im Werkzeug stehen beide als geladen, der Plan ist weg', (await planned.count()) === 0)

/* -- Missed ------------------------------------------------------------------------------------------------------ */
await page.reload()
await enter(page, 'https://beispiel.test/3.mp4')
await page.getByText('Folge 3').first().waitFor()
await page.getByRole('button', { name: 'Später laden …' }).click()
await dialog.getByRole('button', { name: 'In einer Stunde' }).click()
await dialog.getByRole('button', { name: 'Planen', exact: true }).click()
await planned.waitFor()
check('Auch ein einzelner Download lässt sich planen', /Ein Download heute um 03:\d\d/.test(await planned.innerText()), await planned.innerText())
await page.goto('about:blank')
await page.clock.fastForward('03:00:00')
const quiet = asked.length
await page.goto(`${BASE}#herunterladen`)
await planned.waitFor()
await page.waitForTimeout(600)
check('War Sondra zur Zeit nicht offen, lädt es nicht einfach los, sondern sagt es', /verpasst, Sondra war nicht offen/.test(await planned.innerText()) && asked.length === quiet)
await planned.getByRole('button', { name: 'Neue Zeit' }).click()
await dialog.getByRole('button', { name: 'Morgens um 6' }).click()
await dialog.getByRole('button', { name: 'Morgens um 6' }).press('Tab')
await dialog.getByRole('textbox').or(dialog.locator('input[type=time]')).first().fill('23:30')
await dialog.getByRole('button', { name: 'Zeit ändern' }).click()
check('Eine neue Zeit gilt sofort', /Ein Download heute um 23:30/.test(await planned.innerText()), await planned.innerText())
await planned.getByRole('button', { name: 'Jetzt laden' }).click()
await page.getByText('1 von 1 geladen').waitFor()
check('„Jetzt laden“ wartet nicht', (await planned.count()) === 0 && asked.at(-1) === 'https://beispiel.test/3.mp4')

/* -- The window closed ------------------------------------------------------------------------------------------- */
const stopped = await page.evaluate(async () => {
  const bytes = new Uint8Array(44 + 80_000)
  const view = new DataView(bytes.buffer)
  const write = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  write(0, 'RIFF'), view.setUint32(4, 36 + 80_000, true), write(8, 'WAVEfmt '), view.setUint32(16, 16, true), view.setUint16(20, 1, true), view.setUint16(22, 1, true), view.setUint32(24, 8000, true), view.setUint32(28, 8000, true), view.setUint16(32, 1, true), view.setUint16(34, 8, true), write(36, 'data'), view.setUint32(40, 80_000, true)
  const audio = new Audio(URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })))
  await audio.play()
  const played = !audio.paused
  window.states.forEach((tell) => tell('closed'))
  return played && audio.paused
})
check('Schliesst man das Fenster und Sondra läuft weiter, hält an, was spielt', stopped)
await page.evaluate(() => window.states.forEach((tell) => tell('restored')))
await page.locator('[data-settings-button]').click()
await page.getByRole('button', { name: /Abspielen und Herunterladen/ }).first().click()
const choice = page.getByRole('radiogroup', { name: /Fenster schliessen/ })
await choice.waitFor()
check('Einstellungen: vorgegeben ist die Frage, solange etwas lädt', (await choice.getByRole('radio', { checked: true }).innerText()) === 'Fragen, wenn etwas lädt')
await choice.getByRole('radio', { name: 'Weiterlaufen' }).click()
await page.getByText('Sondra steht dann neben der Uhr.', { exact: false }).last().waitFor()
await page.waitForTimeout(500)
await page.screenshot({ path: `${OUT}geplant-einstellungen.png` })
check('…„Weiterlaufen“ geht an die App', await page.evaluate(() => window.said.some(([what, value]) => what === 'set' && value === 'keep')))

/* -- In a browser there is none of it ------------------------------------------------------------------------------ */
const plain = await open(false)
await plain.goto(`${BASE}#herunterladen`)
await enter(plain, 'https://beispiel.test/1.mp4, https://beispiel.test/2.mp4')
await plain.getByText('2 Einträge').waitFor()
check('Im Browser: kein Planen, denn ein geschlossener Reiter lädt nichts', (await plain.getByRole('button', { name: 'Später laden …' }).count()) === 0)

check('Nichts fragte eine fremde Adresse', foreign.length === 0, foreign.join(' '))
check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
