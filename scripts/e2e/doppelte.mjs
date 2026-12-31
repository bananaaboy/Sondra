// Doubles in „Lesen“ (1.3.18). In the Android app, on a phone's screen: what stands twice is offered, the one with more
// chapters stays, the other is chosen with its reason beside it, nothing goes before it was said how much goes for
// good, chapters leave the phone and Drive (into its bin), what was read and the stars move over, „Rückgängig“ brings
// the titles back. At the desk: copying from Comick makes no second entry of a title written a little differently, and
// what stands double from before is cleaned from there. Comick, Drive and the app are stand-ins.
import { BASE, OUT, check, create as driveCreate, drive as fakeDrive, files as driveFiles, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
const MANGADEX = 'downloads/MangaDex (EN)/Solo Leveling'
const ASURA = 'downloads/Asura (EN)/Solo Leveling (Official)'

/** The app: a store, two sources, and a list of loaded chapters it can delete from. */
function app({ kept }) {
  const send = (data) => setTimeout(() => window.SondraNative.onmessage?.({ data: JSON.stringify(data) }), 5)
  const state = JSON.parse(sessionStorage.getItem('e2e:app') ?? 'null') ?? { kept, deleted: [] }
  window.__app = state
  const save = () => sessionStorage.setItem('e2e:app', JSON.stringify(state))
  const ext = (id, name) => ({ pkg: `ext.${id}`, name, version: '1', versionCode: 1, lang: 'en', nsfw: false, sources: [{ id, name, lang: 'en', latest: true, browsable: true }] })
  const handle = (m) => {
    switch (m.action) {
      case 'status':
        return { ok: true, stores: [{ indexUrl: 'https://store.example/index.min.json', name: 'Store', badge: '', signingKey: 'ab'.repeat(32), website: '' }], installed: [ext('7', 'MangaDex'), ext('8', 'Asura')], broken: {}, jobs: [] }
      case 'catalogue':
        return { ok: true, extensions: [] }
      case 'settings':
        return { ok: true, place: 'both', chapters: 2, pages: 4, limitMb: 0, fresh: false, used: 0, freeable: 0, freeableCount: 0, check: true, direct: true, maxChapters: 8, openUrl: true }
      case 'kept':
        return { ok: true, files: state.kept }
      case 'verify':
        return { ok: true, fixed: 0, added: 0 }
      case 'drive-state': {
        const held = new Set(m.files.map((file) => file.path))
        for (const file of state.kept) if (file.path.startsWith(m.prefix)) file.drive = held.has(file.path)
        for (const file of m.files) if (!state.kept.some((one) => one.path === file.path)) state.kept.push({ ...file, at: Date.now(), phone: false, drive: true })
        save()
        return { ok: true, changed: 0 }
      }
      case 'drive-token':
        return { ok: true }
      case 'delete':
        for (const file of state.kept) {
          if (!m.paths.includes(file.path)) continue
          if (m.phone) (file.phone = false), state.deleted.push(file.path)
          if (m.drive) file.drive = false
        }
        state.kept = state.kept.filter((file) => file.phone || file.drive)
        save()
        return { ok: true, deleted: m.paths.length, failed: [] }
      default:
        return { ok: false, error: 'rejected' }
    }
  }
  window.SondraNative = {
    postMessage(raw) {
      const m = JSON.parse(raw)
      const answer = m.type === 'quellen' ? handle(m) : m.type === 'opened' ? [] : { ok: false, error: 'rejected' }
      send({ id: m.id, answer })
    },
  }
}

const book = (source, sourceName, title, url, more = {}) => ({ source, sourceName, lang: 'en', url, title, thumbnail: null, added: Date.UTC(2026, 10, 3), ...more })
const seed = (context, values) =>
  context.addInitScript((values) => {
    if (sessionStorage.getItem('e2e:prepared')) return
    sessionStorage.setItem('e2e:prepared', '1')
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, JSON.stringify(value))
  }, values)
const read = (page, key) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), key)
const DRIVE = { 'sondra:drive': { linked: true, email: 'test@example.com', merkliste: false, lesen: false }, 'sondra:drive:token': { token: 'tok', expiresAt: Date.now() + 3600_000 } }
const watch = (page, name) => page.on('pageerror', (error) => harmless(error) || errors.push(`${name}: ${String(error)}`))
const until = async (test, timeout = 10_000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await test()) return true
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  return false
}

/* -- On the phone, in the app -------------------------------------------------------------------------------------------- */
{
  // Three chapters from MangaDex on the phone; five from Asura under another spelling, two of them in Drive too.
  const folder = (name, parent) => driveCreate({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parent] }).id
  const at = ['Lesen', 'downloads', 'MangaDex (EN)', 'Solo Leveling'].reduce((parent, name) => folder(name, parent), folder('Sondra', 'root'))
  const inDrive = driveCreate({ name: 'Chapter 1.cbz', mimeType: 'application/octet-stream', parents: [at] }, Buffer.from('eins'))
  const chapter = (dir, n, more) => ({ path: `${dir}/Chapter ${n}.cbz`, size: 4, at: Date.now(), phone: true, drive: false, keepOnPhone: true, ...more })
  const kept = [chapter(MANGADEX, 1, { drive: true }), chapter(MANGADEX, 2), chapter(MANGADEX, 9), ...[1, 2, 3, 4, 5].map((n) => chapter(ASURA, n))]

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'de-CH', colorScheme: process.env.E2E_DARK === '1' ? 'dark' : 'light' })
  await context.route('https://www.googleapis.com/**', fakeDrive)
  await context.route('**/__app/**', (route) => route.fulfill({ status: 404, body: '' }))
  await context.addInitScript(app, { kept })
  await seed(context, {
    ...DRIVE,
    'sondra:lesen:quellen': [
      book('7', 'MangaDex (EN)', 'Solo Leveling', '/solo', { added: Date.UTC(2026, 9, 1) }),
      book('8', 'Asura (EN)', 'Solo Leveling (Official)', '/solo-official'),
      book('comick', 'Comick', 'Solo Leveling', 'hid-solo', { upTo: 4, added: Date.UTC(2026, 11, 28) }),
      book('8', 'Asura (EN)', 'Vagabond', '/vagabond'),
      book('comick', 'Comick', 'Vagabond', 'hid-vaga', { upTo: 40, added: Date.UTC(2026, 11, 28) }),
      book('7', 'MangaDex (EN)', 'One-Punch Man', '/opm'),
      book('7', 'MangaDex (EN)', 'One-Punch Man (Colored)', '/opm-farbig'),
      book('7', 'MangaDex (EN)', 'Berserk', '/berserk'),
    ],
    'sondra:lesen:serien': { 'solo leveling': { rating: 5, updatedAt: 1 } },
    'sondra:lesen:stand': { 'solo leveling|chapter 2': { page: 9, total: 10, at: 5000 } },
  })
  const page = await context.newPage()
  watch(page, 'Handy')
  await page.goto(`${BASE}#lesen`)
  await page.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).tap()
  const line = page.locator('[data-twins-line]')
  await line.waitFor({ timeout: 15_000 })
  check('Unter „Gemerkt“ steht, dass drei Titel doppelt sind', /3 Titel stehen doppelt da/.test(await line.innerText()), await line.innerText())
  await line.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${OUT}doppelte-zeile.png` })
  await page.locator('[data-twins-open]').tap()
  const twins = page.locator('[data-twins]')
  await twins.locator('[data-twins-sure]').waitFor({ timeout: 10_000 })
  const groups = twins.locator('[data-twins-sure] [data-twin-group]')
  check('Zwei Gruppen sind sicher, eine nur vielleicht', (await groups.count()) === 2 && (await twins.locator('[data-twins-maybe] [data-twin-group]').count()) === 1)
  const solo = groups.first()
  const rows = solo.locator('[data-twin-row]')
  const goes = async (list) => list.evaluateAll((nodes) => nodes.map((node) => node.dataset.goes))
  check('Es bleibt, was mehr Kapitel hier hat, und der Grund steht da', /Solo Leveling \(Official\)/.test(await rows.first().innerText()) && /bleibt — hat mehr Kapitel hier/.test(await rows.first().innerText()) && JSON.stringify(await goes(rows)) === '["false","true","true"]', `${await rows.first().innerText()} ${JSON.stringify(await goes(rows))}`)
  check('… die anderen sind angekreuzt, mit ihren Kapiteln', /3 Kapitel hier/.test(await rows.nth(1).innerText()) && /Die 3 geladenen Kapitel werden mitgelöscht/.test(await rows.nth(1).innerText()), await rows.nth(1).innerText())
  check('… und was es nur dort gibt, wird gesagt', /Ein Kapitel davon gibt es nur dort/.test(await solo.innerText()))
  check('Ohne Kapitel bleibt, was sich lesen lässt', /Asura/.test(await groups.nth(1).locator('[data-twin-row]').first().innerText()) && /lässt sich lesen/.test(await groups.nth(1).innerText()), await groups.nth(1).innerText())
  check('„Vielleicht“ ist nichts vorgewählt', (await goes(twins.locator('[data-twins-maybe] [data-twin-row]'))).every((one) => one === 'false'))
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${OUT}doppelte-handy.png` })
  const fits = () => page.evaluate(() => {
    const box = [...document.querySelectorAll('dialog[open]')].at(-1)
    const edge = box.getBoundingClientRect()
    const wide = [...box.querySelectorAll('*')].filter((node) => { const own = node.getBoundingClientRect(); return own.width > 0 && !node.closest('svg, [data-shape-field], .sr-only') && (own.right > edge.right + 1 || own.left < edge.left - 1) })
    return document.documentElement.scrollWidth <= innerWidth + 1 && edge.right <= innerWidth + 1 && wide.length === 0
  })
  check('Alles passt auf das Handy', await fits())

  // A tap turns it round, and one always stays.
  await rows.first().getByRole('checkbox').tap()
  check('Den, der bleibt, angekreuzt: der nächste bleibt dafür', JSON.stringify(await goes(rows)) === '["true","false","true"]', JSON.stringify(await goes(rows)))
  await rows.nth(1).getByRole('checkbox').tap()
  await rows.first().getByRole('checkbox').tap()
  await rows.first().getByRole('checkbox').tap().catch(() => undefined)
  while (JSON.stringify(await goes(rows)) !== '["false","true","true"]') {
    const now = await goes(rows)
    const wrong = ['false', 'true', 'true'].findIndex((one, at) => one !== now[at])
    await rows.nth(wrong).getByRole('checkbox').tap()
  }
  await twins.locator('[data-twins-maybe]').getByRole('button', { name: 'Kein Doppel' }).tap()
  check('„Kein Doppel“ nimmt die Gruppe weg', (await twins.locator('[data-twins-maybe]').count()) === 0)

  const go = twins.locator('[data-twins-go]')
  await go.tap()
  const ask = twins.locator('[data-twins-ask]')
  await ask.waitFor()
  check('Vor dem Löschen: wie viel, und was davon endgültig ist', /3 Kapitel gehen mit: 3 vom Handy, endgültig; 1 aus Google Drive, dort 30 Tage im Papierkorb/.test(await ask.innerText()), await ask.innerText())
  check('… noch ist nichts geschehen', (await page.evaluate(() => window.__app.deleted.length)) === 0 && (await read(page, 'sondra:lesen:quellen')).length === 8)
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${OUT}doppelte-frage.png` })
  await go.tap()
  await twins.locator('[data-twins-done]').waitFor({ timeout: 15_000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${OUT}doppelte-fertig.png` })
  check('Drei Doppelte sind weg', /3 Doppelte sind weg/.test(await twins.innerText()), await twins.innerText())
  const books = async () => (await read(page, 'sondra:lesen:quellen')).map((one) => `${one.source}:${one.title}`).sort().join(' | ')
  check('… gemerkt sind noch fünf', (await books()) === '7:Berserk | 7:One-Punch Man | 7:One-Punch Man (Colored) | 8:Solo Leveling (Official) | 8:Vagabond', await books())
  const left = await page.evaluate(() => window.__app.kept.map((file) => file.path))
  check('… die Kapitel des kleineren sind vom Handy, die des grösseren da', left.length === 5 && left.every((path) => path.startsWith(ASURA)), left.join(', '))
  check('… und in Drives Papierkorb', driveFiles.get(inDrive.id).trashed === true)
  check('Sterne sind übergegangen', (await read(page, 'sondra:lesen:serien'))['solo leveling official']?.rating === 5, JSON.stringify(await read(page, 'sondra:lesen:serien')))
  const stands = await read(page, 'sondra:lesen:stand')
  check('Gelesenes auch: bis Kapitel 4, wie Comick es wusste, das zweite mit seinem Tag', [1, 2, 3, 4].every((n) => stands[`solo leveling official|chapter ${n}`]) && !stands['solo leveling official|chapter 5'] && stands['solo leveling official|chapter 2'].at === 5000, JSON.stringify(stands))
  await twins.locator('[data-twins-undo]').tap()
  await twins.getByText('Alles steht wieder da.').waitFor({ timeout: 10_000 })
  check('Rückgängig: acht Titel, und gesagt ist, was nicht zurückkommt', (await read(page, 'sondra:lesen:quellen')).length === 8 && /vom Handy kommen nicht zurück/.test(await twins.innerText()), await twins.innerText())
  check('… aus Drives Papierkorb ist es zurück', driveFiles.get(inDrive.id).trashed !== true)
  await twins.getByRole('button', { name: 'Noch einmal nachsehen' }).tap()
  await twins.locator('[data-twins-sure]').waitFor()
  check('„Kein Doppel“ gilt weiter', (await twins.locator('[data-twins-maybe]').count()) === 0)
  await context.close()
}

/* -- At the desk: copying from Comick ------------------------------------------------------------------------------------------ */
{
  driveFiles.clear()
  const at = (hid, title, upTo) => ({ hid, title, status: 1, progress: { number: String(upTo) }, rating: 8, cover_url: null, url: `https://comick.dev/comic/${hid}` })
  const LIBRARY = [at('h1', 'Omniscient Reader', 12), at('h2', 'Tower of God', 87), at('h3', 'TOWER OF GOD!', 3), at('h4', 'Nana', 4), at('h5', 'Vagabond', 7)]
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', locale: 'de-CH' })
  await context.route((url) => /(^|\.)comick\.dev$/.test(url.hostname), (route) =>
    route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ data: route.request().url().endsWith('/me/library') ? LIBRARY : {} }) }),
  )
  await seed(context, {
    'sondra:comick': { clientId: 'c', access: 'a', refresh: 'r', expiresAt: Date.now() + 3600_000, user: 'leser', autoAdd: false, pull: false },
    'sondra:lesen:quellen': [book('7', 'MangaDex (EN)', 'Omniscient Reader (Official)', '/orv'), book('7', 'MangaDex (EN)', 'Vagabond', '/vagabond'), book('comick', 'Comick', 'Vagabond', 'h5', { upTo: 7 })],
  })
  const page = await context.newPage()
  watch(page, 'Schreibtisch')
  await page.goto(`${BASE}#lesen`)
  await page.locator('main').getByRole('button', { name: 'Quellen', exact: true }).first().click()
  await page.locator('[data-comick-open]').click()
  const copying = page.locator('[data-comick-library]')
  const row = (hid) => copying.locator(`[data-comick-row="${hid}"]`)
  await row('h1').waitFor({ timeout: 10_000 })
  // A row's text is empty to the browser until its first frame (`content-visibility`).
  await page.waitForTimeout(500)
  check('Ein Titel, der hier etwas anders heisst, wird erkannt', /schon gemerkt/.test(await row('h1').textContent()) && /Omniscient Reader \(Official\)/.test(await row('h1').textContent()), await row('h1').textContent())
  check('Zweimal derselbe bei Comick: der weiter gelesene ist vorgewählt, der andere nicht', (await row('h2').getAttribute('aria-checked')) === 'true' && (await row('h3').getAttribute('aria-checked')) === 'false' && /doppelt bei Comick/.test(await row('h3').textContent()))
  await page.screenshot({ path: `${OUT}doppelte-kopieren.png` })
  await copying.locator('[data-comick-copy]').click()
  await copying.locator('[data-comick-copied]').waitFor()
  check('Kopiert: zwei neu, einer stand schon da', /2 Titel stehen jetzt/.test(await copying.innerText()) && /Einer stand schon in Sondra/.test(await copying.innerText()), await copying.innerText())
  check('… und nichts steht dadurch zweimal da', (await read(page, 'sondra:lesen:quellen')).map((one) => one.title).sort().join('|') === 'Nana|Omniscient Reader (Official)|Tower of God|Vagabond|Vagabond')
  await page.screenshot({ path: `${OUT}doppelte-kopiert.png` })
  check('Was von früher doppelt ist, wird gleich angeboten', /Ein Titel steht von früher doppelt da/.test(await copying.innerText()))
  await copying.locator('[data-comick-twins]').click()
  const twins = page.locator('[data-twins]')
  await twins.locator('[data-twins-sure]').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${OUT}doppelte-computer.png` })
  check('Nur gemerkte Titel: ein Klick genügt, gefragt wird nichts', (await twins.locator('[data-twin-row][data-goes="true"]').count()) === 1)
  await twins.locator('[data-twins-go]').click()
  await twins.locator('[data-twins-done]').waitFor()
  check('Einer weg, der aus der Quelle blieb und weiss, bis wohin gelesen ist', await until(async () => {
    const books = await read(page, 'sondra:lesen:quellen')
    const vagabond = books.filter((one) => one.title === 'Vagabond')
    return vagabond.length === 1 && vagabond[0].source === '7' && vagabond[0].upTo === 7
  }))
  await twins.getByRole('button', { name: 'Fertig' }).click()
  await page.reload()
  await page.locator('main').getByRole('button', { name: 'Quellen', exact: true }).first().click()
  await page.locator('[data-quellen-gemerkt] [data-book="Nana"]').waitFor()
  check('Nach dem Neuladen steht nichts mehr doppelt da', (await page.locator('[data-twins-line]').count()) === 0 && (await page.locator('[data-quellen-gemerkt] [data-book]').count()) === 4)
  await context.close()
}

check('Keine Fehler auf der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
