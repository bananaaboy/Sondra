// Which source has the most covers (1.3.18): in the app every installed source stands for itself. For many series each is
// asked for a sample and counted, the fullest comes first and is chosen, what it lacks comes from the others — and
// nothing is asked twice. For one series all answer side by side, the one with the most covers of it shown first.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
/** One pixel each, told apart by their address. */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAEhgGAjR9awAAAAABJRU5ErkJggg==', 'base64')

/** Three sources: MangaDex knows most, Asura some (and one MangaDex lacks), the third refuses. */
function app() {
  const send = (data) => setTimeout(() => window.SondraNative.onmessage?.({ data: JSON.stringify(data) }), 15)
  const asked = (window.__asked = [])
  const title = (source, name, n = 0) => ({ url: `/${source}/${name}/${n}`, title: name, thumbnail: `https://bilder.${source}.test/${encodeURIComponent(name)}-${n}.png`, author: null, status: 'ongoing', description: null, genres: [] })
  const KNOWS = {
    7: ['Berserk', 'Vagabond', 'Dorohedoro', 'Nana', 'Gantz'],
    8: ['Berserk', 'Solo Leveling'],
  }
  const ext = (id, name) => ({ pkg: `ext.${id}`, name, version: '1', versionCode: 1, lang: 'en', nsfw: false, sources: [{ id, name, lang: 'en', latest: true, browsable: true }] })
  const handle = (m) => {
    switch (m.action) {
      case 'status':
        return { ok: true, stores: [{ indexUrl: 'https://store.example/index.min.json', name: 'Store', badge: '', signingKey: 'ab'.repeat(32), website: '' }], installed: [ext('8', 'Asura'), ext('7', 'MangaDex'), ext('9', 'Kaputt')], broken: {}, jobs: [] }
      case 'catalogue':
        return { ok: true, extensions: [] }
      case 'settings':
        return { ok: true, place: 'both', chapters: 2, pages: 4, limitMb: 0, fresh: false, used: 0, freeable: 0, freeableCount: 0, check: true, direct: true, maxChapters: 8, openUrl: true }
      case 'kept':
        return { ok: true, files: [] }
      case 'browse': {
        if (m.query) asked.push(`${m.source} ${m.query}`)
        if (m.source === '9') return { ok: false, error: 'network' }
        const known = KNOWS[m.source]?.includes(m.query)
        // Asura has three covers of Berserk (three editions of one name), MangaDex one and something that sounds alike.
        const list = !known ? [] : m.source === '8' && m.query === 'Berserk' ? [0, 1, 2].map((n) => title('asura', 'Berserk', n)) : [title(m.source === '7' ? 'dex' : 'asura', m.query)]
        return { ok: true, mangas: m.source === '7' && m.query === 'Berserk' ? [title('dex', 'Berserk of Gluttony'), ...list] : list, hasNext: false }
      }
      default:
        return { ok: false, error: 'rejected' }
    }
  }
  window.SondraNative = {
    postMessage(raw) {
      const m = JSON.parse(raw)
      send({ id: m.id, answer: m.type === 'quellen' ? handle(m) : m.type === 'opened' ? [] : { ok: false, error: 'rejected' } })
    },
  }
}

const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'de-CH', colorScheme: process.env.E2E_DARK === '1' ? 'dark' : 'light' })
await context.addInitScript(app)
await context.route('**/__app/**', (route) => route.fulfill(route.request().url().includes('/quellen/bild') ? { status: 200, contentType: 'image/png', body: PIXEL } : { status: 404, body: '' }))
await context.route(/https:\/\/bilder\..*\.test\//, (route) => route.abort())
const anilist = []
await context.route('https://graphql.anilist.co/**', (route) => {
  if (route.request().method() === 'POST') anilist.push(route.request().postData())
  return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json' }, body: '{"data":{"Page":{"media":[]}}}' })
})
const book = (title, at) => ({ source: '8', sourceName: 'Asura (EN)', lang: 'en', url: `/b/${title}`, title, thumbnail: null, added: 1000 + at })
await context.addInitScript(
  (books) => localStorage.getItem('sondra:lesen:quellen') || localStorage.setItem('sondra:lesen:quellen', JSON.stringify(books)),
  ['Berserk', 'Vagabond', 'Dorohedoro', 'Nana', 'Gantz', 'Solo Leveling', 'Kennt niemand'].map(book),
)
const page = await context.newPage()
page.on('pageerror', (error) => harmless(error) || errors.push(String(error)))
const fits = () =>
  page.evaluate(() => {
    const box = [...document.querySelectorAll('dialog[open]')].at(-1)
    const edge = box.getBoundingClientRect()
    const wide = [...box.querySelectorAll('*')].filter((node) => { const own = node.getBoundingClientRect(); return own.width > 0 && !node.closest('svg, [data-shape-field], .sr-only') && (own.right > edge.right + 1 || own.left < edge.left - 1) })
    return document.documentElement.scrollWidth <= innerWidth + 1 && edge.right <= innerWidth + 1 && wide.length === 0
  })

await page.goto(`${BASE}#lesen`)
await page.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).tap()
await page.locator('[data-quellen-gemerkt] [data-book="Berserk"]').waitFor({ timeout: 15_000 })
await page.locator('[data-quellen-gemerkt]').getByRole('button', { name: 'Auswählen', exact: true }).or(page.getByRole('button', { name: 'Mehrere auswählen' })).first().tap()
const dock = page.locator('[data-bulk-dock]')
await dock.waitFor()
await dock.getByRole('button', { name: /^Alle/ }).first().tap()
await dock.locator('[data-bulk="cover"]').tap()

const run = page.locator('[data-cover-run]')
await run.waitFor()
const row = (id) => run.locator(`[data-cover-row="${id}"]`)
await page.waitForFunction(() => /hat die meisten/.test(document.querySelector('[data-cover-run]')?.textContent ?? ''), null, { timeout: 15_000 })
const order = await run.locator('[data-cover-row]').evaluateAll((nodes) => nodes.map((node) => node.dataset.coverRow))
check('Jede installierte Quelle steht für sich, die mit den meisten zuerst', order[0] === 'q:7' && order[1] === 'q:8' && order.length === 4, order.join(' '))
check('… gezählt: 5 von 7 und 2 von 7', /5 von 7/.test(await row('q:7').innerText()) && /2 von 7/.test(await row('q:8').innerText()), `${await row('q:7').innerText()} | ${await row('q:8').innerText()}`)
check('… und sie ist vorgewählt', (await row('q:7').getByRole('radio').getAttribute('aria-checked')) === 'true')
check('Eine, die nicht antwortet, sagt es und steht hinten', /antwortet nicht/.test(await row('q:9').innerText()) && order.indexOf('q:9') === 3, order.join(' '))
check('AniList ist nicht gefragt worden', anilist.length === 0 && /noch nicht gezählt/.test(await row('anilist').innerText()))
check('Was fehlt, kommt aus den anderen — ohne die, die nicht antwortet', /Danach Asura \(EN\)\./.test(await run.innerText()), await run.innerText())
await page.waitForTimeout(700)
check('Es passt auf das Handy', await fits())
await page.screenshot({ path: `${OUT}cover-quellen.png` })
const before = await page.evaluate(() => window.__asked.length)
await run.locator('[data-cover-run-start]').tap()
await run.getByRole('button', { name: 'Fertig' }).waitFor({ timeout: 15_000 })
check('Geholt: sechs von sieben, eine kennt niemand', /7 von 7 · 6 mit Cover · 1 ohne Treffer/.test(await run.locator('[data-cover-run-state]').innerText()), await run.innerText())
check('… mit der Quelle dahinter', /5 von MangaDex \(EN\), 1 von Asura \(EN\)/.test(await run.innerText()), await run.innerText())
check('… und keine wurde ein zweites Mal gefragt', (await page.evaluate(() => window.__asked.length)) === before)
await page.waitForTimeout(300)
await page.screenshot({ path: `${OUT}cover-quellen-fertig.png` })
const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:serien') ?? '{}'))
check('Solo Leveling hat es von Asura, Berserk von MangaDex', prefs['solo leveling']?.cover?.includes('asura') && prefs.berserk?.cover === 'https://bilder.dex.test/Berserk-0.png', JSON.stringify(prefs))

// One series: „Kennt niemand“ stays; Berserk is looked for on its own.
await run.getByRole('button', { name: 'Fertig' }).tap()
await dock.getByRole('button', { name: 'Fertig' }).tap()
await page.evaluate(() => {
  const list = JSON.parse(localStorage.getItem('sondra:lesen:quellen'))
  localStorage.setItem('sondra:lesen:quellen', JSON.stringify(list))
})
await page.locator('[data-quellen-gemerkt] [data-book="Berserk"]').tap()
await page.locator('[role="tabpanel"]').getByRole('button', { name: 'Mehr', exact: true }).first().tap()
await page.getByRole('button', { name: /Cover suchen/ }).tap()
const search = page.locator('[data-cover-search]')
await search.locator('[data-cover-most]').waitFor({ timeout: 10_000 })
const pills = await search.locator('[data-cover-source]').evaluateAll((nodes) => nodes.map((node) => `${node.dataset.coverSource}=${node.querySelector('[data-cover-count]')?.firstChild.textContent ?? '-'}`))
check('Eine Serie: die Quelle mit den meisten Covern dieses Titels steht vorn und ist offen', pills[0] === 'q:8=3' && pills[1] === 'q:7=2' && (await search.locator('[data-cover-source="q:8"]').getAttribute('aria-pressed')) === 'true', pills.join(' '))
check('… und es steht da', /Asura \(EN\) hat die meisten Cover dieses Titels/.test(await search.innerText()))
await search.locator('[data-cover-source="q:7"]').tap()
await search.getByRole('region', { name: 'Ähnliche Titel' }).waitFor()
check('Die andere: erst der Titel selbst, darunter ähnliche', (await search.locator('[data-cover-hit]').first().innerText()).trim() === 'Berserk' && /Berserk of Gluttony/.test(await search.getByRole('region', { name: 'Ähnliche Titel' }).innerText()))
await page.waitForTimeout(500)
check('Auch das passt auf das Handy', await fits())
await page.screenshot({ path: `${OUT}cover-quellen-suche.png` })

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
