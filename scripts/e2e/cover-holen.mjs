// Covers from what Sondra is connected to, and the Comick library copied over (1.3.17): a cover searched for one series
// and fetched for many (Comick for „Lesen“, AniList for „Serien“, and that one only on a click), the picture laid down
// small in „Sondra/Cover“ in Drive; a second device — a phone without Comick — finds the copied titles under „Quellen“
// and takes their covers from Drive, without asking the hosts. Comick, AniList, Drive and the hosts are stand-ins.
import { deflateSync } from 'node:zlib'

import { BASE, OUT, check, drive as fakeDrive, files as driveFiles, finish, harmless, launch } from './lib.mjs'

/* -- Pictures ----------------------------------------------------------------------------------------------------- */
const crc = (() => {
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k += 1) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
  return (bytes) => { let c = 0xffffffff; for (const byte of bytes) c = table[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
})()
const chunk = (type, data) => {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'latin1')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, tail])
}
/** A cover of its own for each address: two colours, 200 × 300. */
const pictures = new Map()
const pictureOf = (address) => {
  if (pictures.has(address)) return pictures.get(address)
  const seed = crc(Buffer.from(address))
  const [r, g, b] = [60 + (seed & 127), 60 + ((seed >> 8) & 127), 60 + ((seed >> 16) & 127)]
  const head = Buffer.alloc(13)
  head.writeUInt32BE(200, 0)
  head.writeUInt32BE(300, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const rows = Array.from({ length: 300 }, (_, y) => {
    const row = Buffer.alloc(601)
    for (let x = 0; x < 200; x += 1) {
      const low = y > 200 + 40 * Math.sin((x + (seed & 255)) / 26)
      row.set(low ? [r >> 1, g >> 1, b >> 1] : [r + (y >> 3), g + (y >> 3), b + (y >> 3)], 1 + x * 3)
    }
    return row
  })
  const bytes = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
  pictures.set(address, bytes)
  return bytes
}

/* -- Comick and AniList ----------------------------------------------------------------------------------------------- */
const cover = (name) => `https://bilder.beispiel.test/${name}.png`
const title = (hid, name, more = {}) => ({ hid, title: name, year: 2018, country: 'kr', cover_url: cover(hid), url: `https://comick.dev/comic/${hid}`, ...more })
const KNOWN = {
  'Solo Leveling': [title('solo', 'Solo Leveling'), title('newbie', 'Solo Max-Level Newbie', { year: 2021 })],
  Berserk: [title('berserk', 'Berserk', { country: 'jp', year: 1989 }), title('berserker', 'Berserk of Gluttony', { country: 'jp' })],
  Dorohedoro: [title('doro', 'Dorohedoro', { country: 'jp', year: 2000 })],
}
const LIBRARY = [
  title('solo', 'Solo Leveling', { status: 1, progress: { number: '110' }, rating: 9 }),
  title('tower', 'Tower of God', { status: 1, progress: { number: '87.5' }, rating: 8 }),
  title('nana', 'Nana', { status: 5, progress: null, rating: null }),
  title('vaga', 'Vagabond', { status: 3, progress: { number: '200' }, rating: 10 }),
  title('gantz', 'Gantz', { status: 2, progress: { number: '383' }, rating: 6 }),
  title('naru', 'Eine Serie mit einem wirklich langen Namen, der auf dem Handy umbricht', { status: 4, progress: { number: '12' }, rating: null }),
]
const comick = { asked: [], sent: [] }
const anilist = []
const hosts = { direct: [], through: [] }

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
const answer = (route, body, status = 200) => route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
async function comickRoute(route) {
  const request = route.request()
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
  const url = new URL(request.url())
  if (request.method() !== 'GET') comick.sent.push(`${request.method()} ${url.pathname}`)
  comick.asked.push(url.pathname.replace('/integrations/v1', '') + url.search)
  if (url.pathname.endsWith('/me/library')) return answer(route, { data: LIBRARY })
  if (url.pathname.endsWith('/titles')) return answer(route, { data: KNOWN[url.searchParams.get('q') ?? ''] ?? [] })
  const one = /\/titles\/([^/]+)$/.exec(url.pathname)
  if (one) return answer(route, { data: [...Object.values(KNOWN).flat(), ...LIBRARY].find((entry) => entry.hid === one[1]) ?? {} })
  const mine = /\/me\/library\/([^/]+)$/.exec(url.pathname)
  if (mine && request.method() === 'GET') {
    const entry = LIBRARY.find((one) => one.hid === mine[1])
    return entry ? answer(route, { data: entry }) : answer(route, { error: 'missing' }, 404)
  }
  return answer(route, { data: {} })
}
async function anilistRoute(route) {
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
  const { variables } = route.request().postDataJSON()
  anilist.push(variables)
  const media = {
    Frieren: [{ id: 1, title: { romaji: 'Sousou no Frieren', english: 'Frieren: Beyond Journey’s End' }, synonyms: ['Frieren'], startDate: { year: 2023 }, coverImage: { extraLarge: cover('ani-frieren') } }],
    Dandadan: [{ id: 2, title: { romaji: 'Dandadan', english: 'DAN DA DAN' }, synonyms: [], startDate: { year: 2024 }, coverImage: { extraLarge: cover('ani-dandadan') } }],
    Eigenbau: [{ id: 3, title: { romaji: 'Etwas anderes', english: null }, synonyms: [], startDate: { year: 2001 }, coverImage: { extraLarge: cover('ani-falsch') } }],
  }[variables.search]
  return answer(route, { data: { Page: { media: media ?? [] } } })
}

/* -- Devices ---------------------------------------------------------------------------------------------------------------- */
const browser = await launch()
const errors = []
const item = (id, name) => ({ id, title: name, url: '', status: 'watching', season: 1, episode: 2, seasons: [{ number: 1, episodes: 12, watched: [1] }], updatedAt: 1000 })

async function device(name, { options = {}, comickOn, folder, seed = {} }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', ...options })
  await context.route('https://www.googleapis.com/**', fakeDrive)
  await context.route((url) => /(^|\.)comick\.dev$/.test(url.hostname), (route) => (new URL(route.request().url()).hostname === 'api.comick.dev' ? comickRoute(route) : route.abort()))
  await context.route('https://graphql.anilist.co/**', anilistRoute)
  // The host of the covers lets no other page read them: only Sondra's own function can.
  await context.route('https://bilder.beispiel.test/**', (route) => {
    hosts.direct.push(`${name} ${route.request().resourceType()} ${route.request().url()}`)
    return route.request().resourceType() === 'image' ? route.fulfill({ body: pictureOf(route.request().url()), contentType: 'image/png' }) : route.abort('failed')
  })
  await context.route('**/api/cover', (route) => {
    const { u } = route.request().postDataJSON()
    hosts.through.push(`${name} ${u}`)
    return route.fulfill({ status: 200, headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }, body: pictureOf(u) })
  })
  await context.addInitScript(
    ({ comickOn, folder, seed }) => {
      if (folder) {
        const make = (name, prefix) => ({
          name,
          kind: 'directory',
          queryPermission: async () => 'granted',
          requestPermission: async () => 'granted',
          async *values() {
            const seen = new Set()
            for (const path of folder) {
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
      }
      if (localStorage.getItem('e2e:prepared')) return
      localStorage.setItem('e2e:prepared', '1')
      localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: true, lesen: true }))
      localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
      if (comickOn) localStorage.setItem('sondra:comick', JSON.stringify({ clientId: 'c', access: 'a', refresh: 'r', expiresAt: Date.now() + 3600_000, user: 'leser', autoAdd: false, pull: false }))
      for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, JSON.stringify(value))
    },
    { comickOn, folder, seed },
  )
  const page = await context.newPage()
  page.on('pageerror', (error) => harmless(error) || errors.push(`${name}: ${String(error)}`))
  return { context, page }
}
const until = async (what, test, timeout = 20_000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await test()) return true
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  console.log(`  (gewartet auf: ${what})`)
  return false
}
const read = (page, key) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), key)
const coversInDrive = () => {
  const folder = [...driveFiles.values()].find((file) => file.name === 'Cover' && file.bytes === null && !file.trashed)
  return folder ? [...driveFiles.values()].filter((file) => file.parents?.includes(folder.id) && !file.trashed) : []
}
/** An open window or dock: inside the screen, nothing wider than it, and the page itself not wider than the screen. */
const fits = (page, selector) =>
  page.evaluate((selector) => {
    const box = [...document.querySelectorAll(selector)].at(-1)
    if (!box) return { ok: false, why: 'fehlt' }
    const { left, right, top, bottom } = box.getBoundingClientRect()
    const wide = [...box.querySelectorAll('*')].filter((node) => {
      const inner = node.getBoundingClientRect()
      return inner.width > 0 && getComputedStyle(node).position !== 'fixed' && !node.closest('.sr-only') && (inner.right > right + 1 || inner.left < left - 1) && !node.closest('[data-shape-field], svg')
    })
    const page = document.documentElement.scrollWidth <= innerWidth + 1
    return { ok: page && wide.length === 0 && left >= -1 && right <= innerWidth + 1 && top >= -1 && bottom <= innerHeight + 1, why: JSON.stringify({ page, box: [left, top, right, bottom].map(Math.round), wide: wide.slice(0, 3).map((node) => node.outerHTML.slice(0, 120)) }) }
  }, selector)

const desk = await device('Schreibtisch', {
  comickOn: true,
  folder: ['Solo Leveling', 'Berserk', 'Dorohedoro', 'Selbst gescannt'].flatMap((name) => [1, 2, 3].map((n) => `downloads/Quelle/${name}/Chapter ${n}.cbz`)),
  seed: { 'sondra:saved_links': [item('f', 'Frieren'), item('d', 'Dandadan'), item('e', 'Eigenbau')] },
})
const { page } = desk
const dialog = page.locator('dialog[open]').last()
const panel = page.locator('[role="tabpanel"]')

/* -- One series: Comick is asked, AniList waits --------------------------------------------------------------------------- */
await page.goto(`${BASE}#lesen`)
await page.locator('main').getByRole('button', { name: /Solo Leveling/ }).first().click()
await page.getByRole('heading', { name: 'Solo Leveling' }).waitFor()
await panel.getByRole('button', { name: 'Bearbeiten', exact: true }).click()
await dialog.locator('[data-cover-look]').click()
const search = page.locator('[data-cover-search]')
await search.locator('[data-cover-hit="solo"]').waitFor({ timeout: 10_000 })
check('Cover suchen: Comick ist verbunden und antwortet sofort, mit Titel, Art und Jahr', /Solo Leveling/.test(await search.locator('[data-cover-hit="solo"]').innerText()) && /Manhwa · 2018/.test(await search.locator('[data-cover-hit="solo"]').innerText()), await search.locator('[data-cover-hit="solo"]').innerText())
check('… AniList wird nicht von selbst gefragt', anilist.length === 0 && (await search.locator('[data-cover-source="anilist"]').count()) === 1)
check('… und es steht da, was wohin geht', /Der Titel geht an Comick/.test(await search.innerText()) && /in Ihrem Google Drive ab/.test(await search.innerText()))
await page.waitForTimeout(600)
await page.screenshot({ path: `${OUT}cover-suchen.png` })
await search.locator('[data-cover-hit="solo"]').click()
await page.keyboard.press('Escape')
await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 5000 }).catch(() => page.keyboard.press('Escape'))
check('Gewählt: die Serie trägt die Adresse des Covers', (await read(page, 'sondra:lesen:serien'))['solo leveling']?.cover === cover('solo'), JSON.stringify(await read(page, 'sondra:lesen:serien')))
check('… geholt über Sondras eigene Funktion, weil die Seite es nicht lesen lässt; die Adresse steht nicht in der Zeile', hosts.through.includes(`Schreibtisch ${cover('solo')}`))
await until('das Cover in Drive', () => coversInDrive().length === 1)
{
  const [file] = coversInDrive()
  check('Das Cover liegt in „Sondra/Cover“ in Drive', coversInDrive().length === 1)
  check('… unter einem Namen, der nichts verrät', /^[0-9a-f]{40}\.(jpg|png|webp)$/.test(file?.name ?? ''), file?.name)
  check('… als Bild', Boolean(file) && (file.bytes.subarray(1, 4).toString('latin1') === 'PNG' || file.bytes.readUInt16BE(0) === 0xffd8 || file.bytes.subarray(8, 12).toString('latin1') === 'WEBP'))
}

/* -- Many at once ------------------------------------------------------------------------------------------------------------- */
await panel.getByRole('button', { name: /^Lesen$/ }).click()
await panel.locator('[data-cover-box="head"]').waitFor({ state: 'detached' })
const tile = (name) => page.locator('main [data-pick]', { hasText: name }).first()
await tile('Berserk').waitFor()
await tile('Berserk').getByRole('button').first().click({ modifiers: ['Control'] })
await page.keyboard.press('Control+a')
const dock = page.locator('[data-bulk-dock]')
await dock.getByText('4 ausgewählt').waitFor()
await page.screenshot({ path: `${OUT}cover-leiste.png` })
await dock.locator('[data-bulk="cover"]').click()
const run = page.locator('[data-cover-run]')
await run.waitFor()
check('Vier gewählt, eine hat schon ein Cover: drei zu holen, und das wird gesagt', /3 Cover holen/.test(await run.locator('[data-cover-run-start]').innerText()) && /1 von 4 hat schon eines/.test(await run.innerText()), await run.innerText())
await page.screenshot({ path: `${OUT}cover-holen.png` })
await run.locator('[data-cover-run-start]').click()
await run.getByRole('button', { name: 'Fertig' }).waitFor({ timeout: 25_000 })
check('Geholt: zwei mit Cover, eine ohne Treffer, eine behielt ihres', /3 von 3 · 2 mit Cover · 1 ohne Treffer · 1 behielt ihres/.test(await run.locator('[data-cover-run-state]').innerText()), await run.locator('[data-cover-run-state]').innerText())
{
  const prefs = await read(page, 'sondra:lesen:serien')
  check('… nur der Titel mit genau demselben Namen („Berserk“, nicht „Berserk of Gluttony“)', prefs.berserk?.cover === cover('berserk') && prefs.dorohedoro?.cover === cover('doro') && !prefs['selbst gescannt']?.cover && prefs['solo leveling']?.cover === cover('solo'), JSON.stringify(prefs))
}
check('… was ohne Treffer blieb, lässt sich selbst suchen', (await run.getByRole('region', { name: 'Ohne Treffer' }).getByRole('button', { name: 'Suchen …' }).count()) === 1)
await page.waitForTimeout(400)
await page.screenshot({ path: `${OUT}cover-geholt.png` })
await run.getByRole('button', { name: 'Rückgängig' }).click()
check('„Rückgängig“ gibt den beiden ihr altes Cover zurück', await until('zurück', async () => !(await read(page, 'sondra:lesen:serien')).berserk?.cover, 3000))
await run.getByRole('button', { name: 'Fertig' }).click()
await dock.locator('[data-bulk="cover"]').click()
await run.locator('[data-cover-run-start]').click()
await run.getByRole('button', { name: 'Fertig' }).waitFor({ timeout: 25_000 })
await run.getByRole('button', { name: 'Fertig' }).click()
check('Die Leiste sagt danach, was geschah', /2 Cover geholt/.test(await dock.locator('[data-bulk-said]').innerText()))
await dock.getByRole('button', { name: 'Fertig' }).click()

/* -- „Serien“: AniList, on a click ----------------------------------------------------------------------------------------------- */
await page.evaluate(() => (location.hash = '#serien'))
await tile('Frieren').waitFor()
await panel.getByRole('button', { name: 'Mehr', exact: true }).click()
await page.getByRole('button', { name: 'Cover holen …' }).click()
await run.waitFor()
check('Serien: AniList steht bereit, gefragt ist noch nichts', (await run.locator('[data-cover-source="anilist"]').getAttribute('aria-checked')) === 'true' && anilist.length === 0)
await run.locator('[data-cover-run-start]').click()
await run.getByRole('button', { name: 'Fertig' }).waitFor({ timeout: 40_000 })
{
  const list = await read(page, 'sondra:saved_links')
  check('Serien: Cover von AniList, auch über den zweiten Namen; ein fremder Titel wird nie genommen', JSON.stringify(list.map((entry) => entry.cover ?? null)) === JSON.stringify([cover('ani-frieren'), cover('ani-dandadan'), null]), JSON.stringify(list.map((entry) => [entry.title, entry.cover])))
  check('… AniList bekam nur die Titel', anilist.every((asked) => JSON.stringify(Object.keys(asked)) === '["search","type"]' && asked.type === 'ANIME'), JSON.stringify(anilist))
}
await run.getByRole('button', { name: 'Fertig' }).click()

/* -- Everything saved at Comick, over to Sondra --------------------------------------------------------------------------------------- */
await page.evaluate(() => (location.hash = '#lesen'))
await page.getByRole('group', { name: 'Ansicht von „Lesen“' }).or(page.locator('main')).first().getByRole('button', { name: 'Quellen', exact: true }).first().click()
await page.locator('[data-comick-open]').click()
const copying = page.locator('[data-comick-library]')
await copying.locator('[data-comick-row]').first().waitFor({ timeout: 10_000 })
check('Von Comick kopieren: alles, was dort gespeichert ist, mit Stand und Kapitel', (await copying.locator('[data-comick-row]').count()) === 6 && /Am Lesen · bis Kapitel 87,5/.test(await copying.locator('[data-comick-row="tower"]').textContent()), await copying.locator('[data-comick-row="tower"]').textContent())
check('… was schon in der Bibliothek steht, wird gesagt; alles ist vorgewählt', /in Ihrer Bibliothek/.test(await copying.locator('[data-comick-row="solo"]').textContent()) && /6 Titel kopieren/.test(await copying.locator('[data-comick-copy]').innerText()))
await page.waitForTimeout(500)
await page.screenshot({ path: `${OUT}comick-kopieren.png` })
await copying.locator('[data-comick-row="gantz"]').click()
check('Abgewählt: einer weniger', /5 Titel kopieren/.test(await copying.locator('[data-comick-copy]').innerText()))
const before = comick.sent.length
await copying.locator('[data-comick-copy]').click()
await copying.getByText('5 Titel stehen jetzt unter „Quellen“.').waitFor()
await page.screenshot({ path: `${OUT}comick-kopiert.png` })
await copying.getByRole('button', { name: 'Ansehen' }).click()
const shelf = page.locator('[data-quellen-gemerkt]')
await shelf.locator('[data-book="Tower of God"]').waitFor()
check('Die fünf stehen unter „Quellen“, das abgewählte nicht', (await shelf.locator('[data-book]').count()) === 5 && (await shelf.locator('[data-book="Gantz"]').count()) === 0)
check('… und bei Comick wurde nichts geändert', comick.sent.length === before, JSON.stringify(comick.sent))
await page.waitForTimeout(500)
await page.screenshot({ path: `${OUT}comick-quellen.png` })

await page.locator('[data-comick-open]').click()
await copying.locator('[data-comick-row="tower"]').waitFor()
// A row's text is empty to the browser until its first frame (`content-visibility`): wait for it, as a person does.
await copying.getByText('schon kopiert').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
await page.waitForTimeout(300)
check('Ein zweites Mal: was da ist, ist nicht vorgewählt, nur das neue', /schon kopiert/.test(await copying.locator('[data-comick-row="tower"]').textContent()) && /^1 Titel kopieren/.test(await copying.locator('[data-comick-copy]').innerText()), `${await copying.locator('[data-comick-copy]').innerText()} · ${(await copying.locator('[data-comick-row="tower"]').textContent()).replace(/\n/g, ' ')}`)
await page.keyboard.press('Escape')

await shelf.locator('[data-book="Vagabond"]').click()
const kept = page.locator('[data-kept-title="Vagabond"]')
await kept.waitFor()
check('Die Seite eines Titels: bis Kapitel 200, Pausiert, und wie man ihn liest', /200/.test(await kept.innerText()) && /Pausiert/.test(await kept.innerText()), (await kept.innerText()).slice(0, 400))
await page.screenshot({ path: `${OUT}comick-titel.png` })

/* -- Drive has them; the phone needs neither Comick nor the hosts ------------------------------------------------------------------- */
const wanted = 3 + 2 + 4 // Lesen, Serien, and the copied ones without „Solo Leveling“, whose picture is the same
await page.locator('[data-kept-title]').getByRole('button').first().click().catch(() => undefined)
check('Alle Cover liegen in Drive, jedes einmal', await until('alle Cover in Drive', () => coversInDrive().length === wanted, 45_000), `${coversInDrive().length} statt ${wanted}`)
await until('die Datenbank in Drive', () => [...driveFiles.values()].some((file) => /\.sqlite$/.test(file.name) && file.bytes?.includes(Buffer.from('Vagabond'))), 20_000)

const dark = process.env.E2E_DARK === '1'
const phone = await device('Handy', { comickOn: false, options: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: dark ? 'dark' : 'light' } })
hosts.direct.length = 0
hosts.through.length = 0
await phone.page.goto(`${BASE}#lesen`)
const small = phone.page
await until('„Quellen“ auf dem Handy', async () => (await small.locator('main').getByRole('button', { name: 'Quellen', exact: true }).count()) > 0, 25_000)
await small.locator('main').getByRole('button', { name: 'Quellen', exact: true }).first().tap()
const pocket = small.locator('[data-quellen-gemerkt]')
await pocket.locator('[data-book="Tower of God"]').waitFor({ timeout: 25_000 })
check('Handy, ohne Comick: die kopierten Titel stehen unter „Quellen“', (await pocket.locator('[data-book]').count()) === 5)
await small.waitForTimeout(3500)
check('… ihre Cover kommen aus Drive, kein Rechner mit Bildern wird gefragt', hosts.direct.length === 0 && hosts.through.length === 0, JSON.stringify([...hosts.direct, ...hosts.through].slice(0, 4)))
const drawn = await small.evaluate(() => [...document.querySelectorAll('[data-quellen-gemerkt] [data-book] [data-cover="there"]')].filter((cover) => cover.clientWidth > 40).length)
check('… und sind gezeichnet', drawn >= 4, String(drawn))
check('Handy: die Seite ist nicht breiter als der Bildschirm', await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
await pocket.scrollIntoViewIfNeeded()
await small.screenshot({ path: `${OUT}handy-quellen.png` })
await pocket.locator('[data-book="Vagabond"]').tap()
await small.locator('[data-kept-title]').waitFor()
await small.screenshot({ path: `${OUT}handy-titel.png` })
check('Handy: die Seite eines Titels passt', await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))

// „Serien“ on the phone: the list came through Drive, the dock and the windows fit.
await small.evaluate(() => (location.hash = '#serien'))
await small.locator('main [data-pick]').first().waitFor({ timeout: 25_000 })
await small.locator('[data-pick-start]').tap()
await small.locator('main [data-pick]').first().getByRole('button').first().tap()
await small.locator('[data-bulk-dock]').getByText('1 ausgewählt').waitFor()
await small.waitForTimeout(400)
{
  const it = await fits(small, '[data-bulk-dock]')
  check('Handy: die Leiste der Auswahl passt', it.ok, it.why)
  const low = await small.evaluate(() => [...document.querySelectorAll('[data-bulk-dock] [data-bulk]')].map((node) => node.getBoundingClientRect()).filter((box) => box.width > 0 && (box.height < 44 || box.width < 44)).length)
  check('… mit Kacheln, gross genug für den Finger', low === 0, String(low))
}
await small.screenshot({ path: `${OUT}handy-leiste.png` })
for (const [action, name] of [['state', 'Stand'], ['stars', 'Bewertung'], ['tag', 'Schlagwort'], ['remove', 'Entfernen']]) {
  if (!(await small.locator(`[data-bulk="${action}"]`).isVisible())) await small.locator('[data-bulk-dock]').getByRole('button', { name: /Mehr|weitere/i }).first().tap()
  await small.locator(`[data-bulk="${action}"]`).tap()
  await small.locator(`[data-bulk-panel="${action}"]`).waitFor()
  await small.waitForTimeout(350)
  const it = await fits(small, '[data-bulk-dock]')
  check(`Handy: „${name}“ öffnet in der Leiste und passt`, it.ok, it.why)
  await small.screenshot({ path: `${OUT}handy-leiste-${action}.png` })
  await small.locator('[data-bulk-panel]').getByRole('button', { name: 'Auswahl schliessen' }).tap()
}
await small.locator('[data-bulk-dock] [data-bulk="cover"]').tap()
await small.locator('[data-cover-run]').waitFor()
await small.waitForTimeout(400)
{
  const it = await fits(small, 'dialog[open]')
  check('Handy: „Cover holen“ passt', it.ok, it.why)
}
await small.screenshot({ path: `${OUT}handy-cover-holen.png` })
await small.keyboard.press('Escape')
await small.locator('[data-bulk-dock]').getByRole('button', { name: 'Fertig' }).tap()

/* -- The two windows with rows of titles, at 390 and 320, with Comick on ------------------------------------------------------------ */
for (const [width, height] of [[390, 844], [320, 568]]) {
  await page.setViewportSize({ width, height })
  await page.evaluate(() => (location.hash = '#lesen'))
  if ((await page.locator('[data-comick-open]').count()) === 0) await page.locator('main').getByRole('button', { name: 'Quellen', exact: true }).first().click()
  if ((await page.locator('[data-comick-open]').count()) === 0) await page.locator('[role="tabpanel"]').getByRole('button', { name: 'Quellen', exact: true }).first().click()
  await page.locator('[data-comick-open]').click()
  await copying.locator('[data-comick-row="naru"]').waitFor()
  await page.waitForTimeout(400)
  let it = await fits(page, 'dialog[open]')
  check(`${width} px: „Von Comick kopieren“ passt`, it.ok, it.why)
  await page.screenshot({ path: `${OUT}comick-kopieren-${width}.png` })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  await page.locator('main').getByRole('button', { name: 'Bibliothek', exact: true }).first().click()
  await page.locator('main').getByRole('button', { name: /Berserk/ }).first().click()
  await panel.getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  await dialog.locator('[data-cover-look]').click()
  await search.locator('[data-cover-hit]').first().waitFor()
  await page.waitForTimeout(500)
  it = await fits(page, 'dialog[open]')
  check(`${width} px: „Cover suchen“ passt`, it.ok, it.why)
  await page.screenshot({ path: `${OUT}cover-suchen-${width}.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  await panel.getByRole('button', { name: /^Lesen$/ }).click()
  await panel.locator('[data-cover-box="head"]').waitFor({ state: 'detached' })
}

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
