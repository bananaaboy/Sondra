// Marking chapters by hand and the way to and from Comick (1.3.15), with a shelf as large as a reader's of some years:
// 7 000 chapters read. Until 1.3.14 only 5 000 places were kept and a chapter ticked by hand carried the oldest date —
// it was gone as it was written, so „bis hier“, „als gelesen markieren“ and „Von Comick holen“ did nothing there.
// No Drive here on purpose: a tick has to reach Comick without a round.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const now = Date.now()

/* -- Comick, as far as it is known ------------------------------------------------------------------------------------ */
const comick = {
  entries: new Map([
    ['hid-lang', { status: 1, progress: { number: '80' }, rating: 8.5 }],
    ['hid-halb', { status: 3, progress: { number: '2' }, rating: null }],
  ]),
  sent: [],
}
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
// Nothing here ever leaves for the real one.
await context.route((url) => /(^|\.)comick\.dev$/.test(url.hostname) && url.hostname !== 'api.comick.dev', (route) => route.abort())
await context.route('https://api.comick.dev/**', async (route) => {
  const request = route.request()
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Content-Type': 'application/json' }
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
  const url = new URL(request.url())
  if (url.pathname.endsWith('/titles')) {
    const known = { 'Lange Reise': 'hid-lang', 'Halbe Kapitel': 'hid-halb', 'Ohne Eintrag': 'hid-ohne' }
    const q = url.searchParams.get('q') ?? ''
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ data: known[q] ? [{ hid: known[q], title: q, year: 2020, country: 'kr' }] : [] }) })
  }
  const hid = /library\/([^/?]+)/.exec(url.pathname)?.[1]
  const entry = comick.entries.get(hid)
  if (request.method() === 'GET') return route.fulfill({ status: entry ? 200 : 404, headers, body: JSON.stringify(entry ? { data: { hid, title: hid, ...entry } } : { error: 'missing' }) })
  const body = request.postDataJSON()
  comick.sent.push({ method: request.method(), hid, ...body })
  if (request.method() === 'PATCH' && !entry) return route.fulfill({ status: 404, headers, body: '{}' })
  comick.entries.set(hid, { rating: null, ...entry, ...body })
  return route.fulfill({ status: 200, headers, body: '{}' })
})

/* -- The device --------------------------------------------------------------------------------------------------------- */
const paths = [
  ...Array.from({ length: 120 }, (_, i) => `downloads/Asura/Lange Reise/Chapter ${i + 1}.cbz`),
  ...['1', '2', '2.5', '3', '12.5'].map((n) => `downloads/Asura/Halbe Kapitel/Chapter ${n}.cbz`),
  ...['1', '2', '3'].map((n) => `downloads/Asura/Ohne Eintrag/Chapter ${n}.cbz`),
]
const stands = Object.fromEntries(Array.from({ length: 7000 }, (_, i) => [`gelesen ${i % 45}|chapter ${i}`, { page: 19, total: 20, at: now - 1e9 + i, mt: now - 1e9 + i }]))
await context.addInitScript(
  ({ paths, stands }) => {
    const make = (name, prefix) => ({
      name,
      kind: 'directory',
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      async *values() {
        const seen = new Set()
        for (const path of paths) {
          if (!path.startsWith(prefix)) continue
          const rest = path.slice(prefix.length).split('/')
          if (seen.has(rest[0])) continue
          seen.add(rest[0])
          yield rest.length === 1 ? { name: rest[0], kind: 'file', getFile: async () => new File([new Uint8Array(4)], rest[0]) } : make(rest[0], `${prefix}${rest[0]}/`)
        }
      },
      getDirectoryHandle: async (part) => make(part, `${prefix}${part}/`),
      getFileHandle: async (part) => ({ name: part, kind: 'file', getFile: async () => new File([new Uint8Array(4)], part) }),
    })
    window.__sondraLesenRemembered = make('Mihon', '')
    if (localStorage.getItem('e2e:prepared')) return
    localStorage.setItem('e2e:prepared', '1')
    localStorage.setItem('sondra:lesen:stand', JSON.stringify(stands))
    // Signed in, but nothing goes or comes by itself yet: first the page alone.
    localStorage.setItem('sondra:comick', JSON.stringify({ clientId: 'c', access: 'a', refresh: 'r', expiresAt: Date.now() + 3600_000, user: 'leser', autoAdd: false, pull: false }))
  },
  { paths, stands },
)
const page = await context.newPage()
page.on('pageerror', (e) => harmless(e) || errors.push(String(e)))
await page.goto(`${BASE}#lesen`)
const main = page.locator('main')
const open = async (title) => {
  await main.getByRole('button', { name: new RegExp(title) }).first().click()
  await page.getByRole('heading', { name: title }).waitFor()
}
const back = async () => {
  await page.locator('[role="tabpanel"]').getByRole('button', { name: /^Lesen$/ }).click()
  // The list stands a frame or two later (`lib/travel.ts`).
  await page.locator('[data-cover-box="head"]').waitFor({ state: 'detached' })
}
const counted = async () => /(\d+) von \d+ gelesen/.exec((await page.locator('[data-series-next]').textContent()) ?? '')?.[1]
const until = async (test, timeout = 15_000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await test()) return true
    await page.waitForTimeout(150)
  }
  return false
}
const dock = page.locator('[data-marked]')

/* -- By hand ------------------------------------------------------------------------------------------------------------- */
await open('Lange Reise')
await page.getByRole('button', { name: 'Kapitel 1 als gelesen markieren', exact: true }).click()
check('7 000 gelesene Kapitel, und ein Haken bleibt', (await counted()) === '1', await counted())
await page.getByRole('button', { name: 'Kapitel 5 als gelesen markieren', exact: true }).click()
await dock.getByRole('button', { name: 'Auch alles davor' }).click()
check('Ein Haken weiter hinten: „Auch alles davor“ nimmt die drei dazwischen mit', (await counted()) === '5', await counted())
await page.getByRole('button', { name: 'Alles bis Kapitel 60 als gelesen markieren' }).click()
check('„bis hier“: sechzig Kapitel sind gelesen', (await counted()) === '60', await counted())
check('… und die Seite sagt, wie viele es waren', /55 Kapitel als gelesen markiert/.test((await dock.textContent()) ?? ''), await dock.textContent())
await page.screenshot({ path: `${OUT}comick-bis-hier.png` })
await dock.getByRole('button', { name: 'Rückgängig' }).click()
check('„Rückgängig“ nimmt genau diese zurück', (await counted()) === '5', await counted())
check('„bis hier“ steht nur, wo davor etwas ungelesen ist', (await page.getByRole('button', { name: 'Alles bis Kapitel 3 als gelesen markieren' }).count()) === 0 && (await page.getByRole('button', { name: 'Alles bis Kapitel 6 als gelesen markieren' }).count()) === 1)
await page.getByRole('button', { name: 'Alles bis Kapitel 30 als gelesen markieren' }).click()
await page.reload()
await until(async () => (await main.getByRole('heading', { name: 'Lange Reise' }).count()) > 0 || (await main.getByRole('button', { name: /Lange Reise/ }).count()) > 0)
if ((await page.locator('[data-series-next]').count()) === 0) await open('Lange Reise')
check('Nach dem Neuladen ist alles noch da', (await counted()) === '30', await counted())
check('… auch die 7 000 von vorher', (await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem('sondra:lesen:stand'))
  return raw.v === 2 ? Object.values(raw.s).reduce((sum, one) => sum + Object.keys(one).length, 0) : Object.keys(raw).length
})) === 7030)
const more = async (name) => {
  await main.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name, exact: true }).click()
}
await more('Alle als gelesen markieren')
check('„Alle als gelesen markieren“', (await counted()) === '120', await counted())
await more('Alle als ungelesen markieren')
check('„Alle als ungelesen markieren“', (await counted()) === '0', await counted())
check('Bis hier ging nichts an Comick: die Serie ist noch nicht verknüpft', comick.sent.length === 0, JSON.stringify(comick.sent))

/* -- From Comick --------------------------------------------------------------------------------------------------------- */
await main.getByRole('button', { name: 'Tracking', exact: true }).click()
const tracking = page.locator('dialog[open]')
await tracking.getByRole('button', { name: /Lange Reise/ }).click()
await tracking.getByText(/steht in Ihrer Comick-Bibliothek/).waitFor({ timeout: 15_000 })
check('Verknüpft (holen ist aus): nichts von Comick überschrieben — Kapitel 80, 8,5 Punkte, „Am Lesen“', JSON.stringify(comick.entries.get('hid-lang')) === JSON.stringify({ status: 1, progress: { number: '80' }, rating: 8.5 }), JSON.stringify(comick.entries.get('hid-lang')))
await tracking.getByRole('button', { name: 'Von Comick holen' }).click()
await tracking.getByText(/Kapitel sind jetzt als gelesen markiert/).waitFor({ timeout: 15_000 })
check('„Von Comick holen“: achtzig Kapitel, obwohl sie hier eben ungelesen gemacht wurden, und es sagt, wo Comick steht', /80 Kapitel sind jetzt als gelesen markiert\. Comick steht auf Kapitel 80\./.test((await tracking.textContent()) ?? ''), await tracking.textContent())
await page.screenshot({ path: `${OUT}comick-geholt.png` })
await tracking.getByRole('button', { name: 'Von Comick holen' }).click()
await tracking.getByText(/ist hier schon alles gelesen/).waitFor({ timeout: 15_000 })
check('… noch einmal: nichts Neues, mit Grund', /Bis dahin ist hier schon alles gelesen/.test((await tracking.textContent()) ?? ''))
await page.keyboard.press('Escape')
await page.waitForFunction(() => !document.querySelector('dialog[open]'))
check('Die Seite der Serie zeigt es', (await counted()) === '80', await counted())

/* -- To Comick, without Drive -------------------------------------------------------------------------------------------- */
await page.getByRole('button', { name: 'Alles bis Kapitel 95 als gelesen markieren' }).click()
check('„bis hier“ kommt bei Comick an, ohne Drive und ohne weiteren Klick', await until(() => comick.entries.get('hid-lang').progress.number === '95'), JSON.stringify(comick.entries.get('hid-lang')))
check('… und die 8,5 Punkte dort bleiben 8,5', comick.entries.get('hid-lang').rating === 8.5)
await back()

await open('Ohne Eintrag')
await main.getByRole('button', { name: 'Tracking', exact: true }).click()
await tracking.getByRole('button', { name: /Ohne Eintrag/ }).click()
await tracking.getByText(/steht in Ihrer Comick-Bibliothek/).waitFor({ timeout: 15_000 })
check('Ein Titel, der bei Comick noch fehlt, wird eingetragen (Später, nichts gelesen)', JSON.stringify(comick.sent.filter((one) => one.hid === 'hid-ohne')) === JSON.stringify([{ method: 'PUT', hid: 'hid-ohne', status: 5, progress: null }]), JSON.stringify(comick.sent))
await tracking.getByRole('button', { name: 'Von Comick holen' }).click()
await tracking.getByText(/noch kein Kapitel als gelesen eingetragen/).waitFor({ timeout: 15_000 })
await page.keyboard.press('Escape')
await page.waitForFunction(() => !document.querySelector('dialog[open]'))
await back()

/* -- By itself, everything on --------------------------------------------------------------------------------------------- */
await page.evaluate(() => {
  const settings = JSON.parse(localStorage.getItem('sondra:comick'))
  localStorage.setItem('sondra:comick', JSON.stringify({ ...settings, autoAdd: true, pull: true }))
})
await page.reload()
await until(async () => (await main.getByRole('button', { name: /Halbe Kapitel/ }).count()) > 0)
await until(async () => page.evaluate(() => Boolean(JSON.parse(localStorage.getItem('sondra:comick:links') ?? '{}')['halbe kapitel']?.pulledAt)), 40_000)
await open('Halbe Kapitel')
check('Von selbst zugeordnet und geholt: Kapitel 1 und 2', await until(async () => (await counted()) === '2'), await counted())
check('„Pausiert“ bei Comick gilt auch hier, und Sondra hat es dort nicht überschrieben', /Pausiert/.test((await main.textContent()) ?? '') && comick.entries.get('hid-halb').status === 3, JSON.stringify(comick.entries.get('hid-halb')))
await more('Alle als gelesen markieren')
check('Kapitel 12,5 kommt als 12.5 an, nicht als 12', await until(() => comick.entries.get('hid-halb').progress.number === '12.5'), JSON.stringify(comick.entries.get('hid-halb')))

/* -- With a finger ------------------------------------------------------------------------------------------------------------ */
await page.setViewportSize({ width: 390, height: 844 })
await back()
await open('Ohne Eintrag')
const target = page.getByRole('button', { name: 'Alles bis Kapitel 3 als gelesen markieren' })
const box = await target.boundingBox()
check('Am Handy ist „bis hier“ zu sehen und gross genug', (await target.isVisible()) && box.height >= 36 && box.width >= 36, JSON.stringify(box))
await target.click()
check('… und wirkt', (await counted()) === '3', await counted())
await page.screenshot({ path: `${OUT}comick-handy.png` })

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
