/**
 * What the security check of 26.12.2026 found on the server's side, as checks that stay (1.3.13).
 *
 *   npm run verify:security
 *
 * Media hosts are stand-ins on this machine. Where the check is that such an address is refused, `SONDRA_TEST_LOCAL`
 * is off, as it is everywhere outside `scripts/`.
 */
import vm from 'node:vm'
import crypto from 'node:crypto'
import dns from 'node:dns'
import fs from 'node:fs'
import http from 'node:http'

import { isForeign, harmlessType, tooMany } from '../api/_gate.js'
import { allowedTarget, isPrivateIp, publicLookup } from '../api/_net.js'
import { runPlayerScript } from '../api/_player-script.js'
import { getSecret, hasSecret, sign, verify } from '../api/_token.js'
import { boundedFetch } from '../api/extractors.js'
import resolveHandler from '../api/resolve.js'
import streamHandler from '../api/stream.js'

let failures = 0
const check = (what, ok, detail = '') => {
  console.log(`${ok ? 'ok   ' : 'FEHLT'} ${what}${ok || detail === '' ? '' : ` — ${detail}`}`)
  if (!ok) failures += 1
}
const root = new URL('../', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

/** Vercel's request and response, on a real socket so that streaming is streaming. */
const site = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://x')
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  request.query = Object.fromEntries(url.searchParams)
  request.body = Buffer.concat(chunks).toString()
  response.status = (code) => ((response.statusCode = code), response)
  response.json = (data) => (response.setHeader('content-type', 'application/json'), response.end(JSON.stringify(data)))
  await (url.pathname === '/api/resolve' ? resolveHandler : streamHandler)(request, response)
})
await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${site.address().port}`
const native = globalThis.fetch

/* -- /api/stream passes files on, never a page --------------------------------------------------------- */
{
  const foreign = new Map([
    ['/seite', ['text/html; charset=utf-8', '<script>alert(1)</script>']],
    ['/bild.svg', ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>']],
    ['/code.js', ['text/javascript', 'alert(1)']],
    ['/x.xml', ['application/xhtml+xml', '<html/>']],
    ['/film.mp4', ['video/mp4', 'film']],
    ['/foto.jpg', ['image/jpeg', 'foto']],
    ['/liste.m3u8', ['application/vnd.apple.mpegurl', '#EXTM3U\n#EXTINF:4,\nteil1.ts\n']],
    ['/keine-liste.m3u8', ['text/html', '<b>keine Liste</b>']],
  ])
  const ask = async (path, headers = {}, extra = {}) => {
    const token = sign(`https://medien.beispiel.ch${path}`, extra)
    globalThis.fetch = async () => new Response(foreign.get(path)[1], { headers: { 'content-type': foreign.get(path)[0], 'set-cookie': 'a=b' } })
    try {
      return await native(`${base}/api/stream?t=${encodeURIComponent(token)}`, { headers })
    } finally {
      globalThis.fetch = native
    }
  }
  for (const path of ['/seite', '/bild.svg', '/code.js', '/x.xml']) {
    const answer = await ask(path)
    check(`${path}: kommt als blosse Bytes an`, answer.headers.get('content-type') === 'application/octet-stream', answer.headers.get('content-type'))
  }
  check('ein Film behält seinen Typ', (await ask('/film.mp4')).headers.get('content-type') === 'video/mp4')
  check('ein Foto behält seinen Typ', (await ask('/foto.jpg')).headers.get('content-type') === 'image/jpeg')
  const answer = await ask('/seite')
  check('der Browser darf keinen anderen Typ erraten', answer.headers.get('x-content-type-options') === 'nosniff')
  check('für sich geöffnet: ein Download, in einer Sandbox', answer.headers.get('content-disposition') === 'attachment' && /sandbox/.test(answer.headers.get('content-security-policy') ?? ''))
  check('ein Cookie der fremden Seite wird nicht gesetzt', !answer.headers.get('set-cookie'))
  for (const dest of ['document', 'iframe', 'script', 'worker', 'serviceworker', 'style', 'embed']) {
    check(`als „${dest}“ geöffnet: abgelehnt`, (await ask('/film.mp4', { 'sec-fetch-dest': dest })).status === 403)
  }
  check('von einer fremden Seite: abgelehnt', (await ask('/film.mp4', { 'sec-fetch-site': 'cross-site', origin: 'https://boese.example' })).status === 403)
  check('für das Videobild der eigenen Seite: erlaubt', (await ask('/film.mp4', { 'sec-fetch-dest': 'video', 'sec-fetch-site': 'same-origin' })).status === 200)
  const list = await (await ask('/liste.m3u8', {}, { isHls: true })).text()
  const inner = /\/api\/stream\?t=([\w-]+)/.exec(list)?.[1]
  check('eine Playlist wird umgeschrieben', verify(decodeURIComponent(inner ?? ''))?.u === 'https://medien.beispiel.ch/teil1.ts', list)
  const none = await ask('/keine-liste.m3u8', {}, { isHls: true })
  check('was keine Playlist ist: ganz und als Bytes', none.headers.get('content-type') === 'application/octet-stream' && (await none.text()) === '<b>keine Liste</b>')
}
check('harmlos sind nur Film, Ton und Bilder ohne Skript', harmlessType('image/svg+xml') === 'application/octet-stream' && harmlessType('text/html') === 'application/octet-stream' && harmlessType('audio/mpeg; x=1') === 'audio/mpeg')

/* -- the key and the tokens ------------------------------------------------------------------------------- */
{
  const names = ['SONDRA_SECRET', 'GOOGLE_CLIENT_SECRET', 'VERCEL_GOOGLE_CLIENT_SECRET', 'GOOGLE_DRIVE_CLIENT_SECRET', 'GOOGLE_READ_CLIENT_SECRET', 'SONDRA_PROVIDER_KEY', 'VERCEL', 'VERCEL_ENV', 'NODE_ENV']
  const before = Object.fromEntries(names.map((name) => [name, process.env[name]]))
  const env = (values) => {
    for (const name of names) delete process.env[name]
    Object.assign(process.env, values)
  }
  env({ VERCEL: '1', VERCEL_ENV: 'production' })
  let threw = false
  try {
    getSecret()
  } catch {
    threw = true
  }
  check('ohne Schlüssel in der Bereitstellung: keiner, statt eines öffentlichen', threw && !hasSecret())
  check('… und der Dienst sagt es', (await native(`${base}/api/resolve`, { method: 'POST', body: '{}' })).status === 503)
  env({ VERCEL: '1', SONDRA_SECRET: 'sondra-unconfigured' })
  check('das Wort aus dem öffentlichen Code gilt nicht als Schlüssel', !hasSecret())
  const payload = Buffer.from(JSON.stringify({ u: 'https://boese.example.org/x', exp: Date.now() })).toString('base64url')
  check('ein damit gefälschter Link wird abgelehnt', verify(`${payload}.${crypto.createHmac('sha256', 'sondra-unconfigured').update(payload).digest('base64url')}`) === null)
  env({ VERCEL: '1', GOOGLE_CLIENT_SECRET: 'nur-der-server-kennt-mich' })
  const derived = sign('https://medien.beispiel.ch/a.mp4', { cookie: 'geheim=1' })
  check('fehlt SONDRA_SECRET, trägt ein anderes Geheimnis des Servers', verify(derived)?.u === 'https://medien.beispiel.ch/a.mp4')
  check('im Link steht weder Adresse noch Cookie', !/medien|geheim/.test(Buffer.from(derived, 'base64url').toString('latin1')) && !/medien|geheim/.test(derived))
  process.env.SONDRA_SECRET = 'spaeter-eingetragen-und-lang-genug'
  check('kommt SONDRA_SECRET dazu, gelten laufende Links weiter', verify(derived) !== null)
  check('ein verändertes Zeichen: ungültig', verify(derived.slice(0, -2) + (derived.endsWith('AA') ? 'BB' : 'AA')) === null)
  const soon = { ip: { headers: { 'x-vercel-forwarded-for': '198.51.100.7' } }, other: { headers: { 'x-vercel-forwarded-for': '198.51.100.8' } } }
  let stopped = 0
  for (let i = 0; i < 130; i += 1) if (tooMany(soon.ip, 'probe', 120, 1000)) stopped += 1
  check('nach 120 Anfragen in einer Minute ist Schluss', stopped === 10, String(stopped))
  check('… nur für diese Adresse, und nach der Minute wieder offen', !tooMany(soon.other, 'probe', 120, 1000) && !tooMany(soon.ip, 'probe', 120, 62_000))
  env({})
  for (const name of names) if (before[name] !== undefined) process.env[name] = before[name]
}
check('eine fremde Seite wird an Sec-Fetch-Site erkannt', isForeign({ headers: { 'sec-fetch-site': 'cross-site' } }) && isForeign({ headers: { 'sec-fetch-site': 'same-site' } }))
check('… und an Origin', isForeign({ headers: { origin: 'https://boese.example', host: 'sondra.lizge.ch' } }) && !isForeign({ headers: { origin: 'https://sondra.lizge.ch', host: 'sondra.lizge.ch' } }))

/* -- nothing leads into a private network ------------------------------------------------------------------ */
{
  for (const [ip, wanted] of [['127.0.0.1', true], ['10.1.2.3', true], ['192.168.1.1', true], ['169.254.169.254', true], ['100.100.1.1', true], ['8.8.8.8', false], ['::1', true], ['::ffff:192.168.1.1', true], ['::ffff:7f00:1', true], ['64:ff9b::7f00:1', true], ['64:ff9b::808:808', false], ['2002:c0a8:101::', true], ['fd12::1', true], ['fe80::1', true], ['::127.0.0.1', true], ['2a00:1450:4001:81b::200e', false], ['nichts:hier', false], ['::ffff:0:7f00:1', true], ['2001:10::1', true], ['2001:4860:4860::8888', false], ['3fff::1', true], ['4000::1', true], ['5f00::1', true]]) {
    check(`${ip} ist ${wanted ? 'privat' : 'öffentlich'}`, isPrivateIp(ip) === wanted)
  }
  for (const url of ['https://[64:ff9b::7f00:1]/', 'https://2130706433/', 'https://0x7f.1/', 'https://fritz.box/', 'https://nas.home.arpa/']) check(`${url} ist kein Ziel`, allowedTarget(url) === null)

  delete process.env.SONDRA_TEST_LOCAL
  const inside = http.createServer((_q, r) => r.end('GEHEIM')).listen(0, '127.0.0.1')
  await new Promise((resolve) => inside.once('listening', resolve))
  const port = inside.address().port
  const refused = async (address, options) => boundedFetch(address, options).then(() => 'durchgekommen', (error) => error.code ?? error.message)
  check('eine Adresse im eigenen Rechner wird nicht geholt', (await refused(`http://127.0.0.1:${port}/`)) === 'EPRIVATE')
  // A public name that answers with a private address: the resolver's own answer, replaced for this one name.
  const lookup = dns.lookup
  dns.lookup = (name, options, done) => (name === 'harmlos.beispiel.ch' ? done(null, [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }]) : lookup(name, options, done))
  check('ein öffentlicher Name, der nach innen zeigt, wird nicht geholt', (await refused(`http://harmlos.beispiel.ch:${port}/`)) === 'EPRIVATE')
  dns.lookup = (_name, _options, done) => done(null, [{ address: '198.18.0.9', family: 4 }])
  check('Namen hinter einem VPN mit Ersatzadressen (198.18.x) gehen weiter', await new Promise((resolve) => publicLookup('irgendwo.ch', { all: true }, (error, found) => resolve(!error && found.length === 1))))
  dns.lookup = lookup
  // The first hop allowed, the second leads inside.
  process.env.SONDRA_TEST_LOCAL = '1'
  const outside = http.createServer((_q, r) => {
    delete process.env.SONDRA_TEST_LOCAL
    r.writeHead(302, { location: `http://127.0.0.1:${port}/router` })
    r.end()
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => outside.once('listening', resolve))
  check('eine Weiterleitung nach innen wird nicht befolgt', (await refused(`http://127.0.0.1:${outside.address().port}/film.mp4`)) === 'EPRIVATE')
  // Cookies stay with the host they were meant for.
  process.env.SONDRA_TEST_LOCAL = '1'
  let seen = null
  const second = http.createServer((q, r) => ((seen = q.headers), r.end('da'))).listen(0, '127.0.0.1')
  await new Promise((resolve) => second.once('listening', resolve))
  const first = http.createServer((_q, r) => (r.writeHead(302, { location: `http://localhost:${second.address().port}/` }), r.end())).listen(0, '127.0.0.1')
  await new Promise((resolve) => first.once('listening', resolve))
  await boundedFetch(`http://127.0.0.1:${first.address().port}/`, { headers: { Cookie: 'sitzung=1', Authorization: 'x', Referer: 'https://a.ch/' } })
  check('Cookies und Anmeldungen gehen nicht mit zu einem anderen Rechner', seen && !seen.cookie && !seen.authorization && seen.referer === 'https://a.ch/')
  delete process.env.SONDRA_TEST_LOCAL
  for (const server of [inside, outside, first, second]) server.close()
}

/* -- YouTube's script can only compute --------------------------------------------------------------------- */
{
  const run = (code, ms) => runPlayerScript(code, ms).catch((error) => `abgebrochen: ${error.message}`)
  check('ein Skript rechnet', (await run('const f=(x)=>x.split("").reverse().join(""); return {n:f("abc")}'))?.n === 'cba')
  const reach = await run(`globalThis.r='nichts'; import('x').catch((e)=>{globalThis.r=e.constructor.constructor('return typeof process')()}); return {p: typeof process, q: typeof require, f: typeof fetch, c: this.constructor.constructor('return typeof process')(), r: globalThis.r}`)
  check('… und kommt an nichts von Node', Object.values(reach).every((value) => value === 'undefined' || value === 'nichts'), JSON.stringify(reach))
  check('eine Endlosschleife endet', /abgebrochen/.test(String(await run('for(;;){}', 200))))
}

/* -- a playlist without end (1.3.18) ------------------------------------------------------------------------- */
{
  const ask = async (lines) => {
    globalThis.fetch = async () => new Response(`#EXTM3U\n${'a\n'.repeat(lines)}`, { headers: { 'content-type': 'application/vnd.apple.mpegurl' } })
    const began = Date.now()
    const answer = await native(`${base}/api/stream?t=${encodeURIComponent(sign('https://medien.beispiel.ch/x.m3u8', { isHls: true }))}`)
    await answer.arrayBuffer()
    globalThis.fetch = native
    return { status: answer.status, ms: Date.now() - began }
  }
  const film = await ask(6_000)
  check('eine Liste mit 6 000 Stücken geht', film.status === 200, JSON.stringify(film))
  const endless = await ask(2_000_000)
  check('eine mit zwei Millionen wird abgelehnt, bevor daran gerechnet wird', endless.status === 502 && endless.ms < 3_000, JSON.stringify(endless))
}

/* -- nothing readable is left in the system's temporary folder (1.3.18) --------------------------------------- */
{
  const { sweepLeftovers, workFolder } = await import('../desktop/leftovers.mjs')
  const os = await import('node:os')
  const path = await import('node:path')
  const { spawnSync } = await import('node:child_process')
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'pruefung-'))
  // Windows reads TEMP, everybody else TMPDIR.
  const before = ['TMPDIR', 'TEMP', 'TMP'].map((name) => [name, process.env[name]])
  for (const [name] of before) process.env[name] = own
  const work = workFolder('ff')
  fs.writeFileSync(path.join(work.folder, 'film.mkv'), 'film')
  // A process that is over, one that still runs, and a folder from before with nobody's name.
  const over = spawnSync(process.execPath, ['-e', '']).pid
  const put = (name, days = 0) => {
    const folder = path.join(own, name)
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder, 'film.mkv'), 'film')
    if (days) fs.utimesSync(folder, new Date(Date.now() - days * 86_400_000), new Date(Date.now() - days * 86_400_000))
    return folder
  }
  const crashed = put(`sondra-ff-${over}-abc123`)
  const other = put(`sondra-webdav-${process.ppid}-abc123`)
  const old = put('sondra-webdav-XyZ123', 2)
  const fresh = put('sondra-ff-XyZ456')
  const foreign = put('andere-app-1', 9)
  check('was ein Absturz liegen liess, ist beim nächsten Start weg', sweepLeftovers() === 2 && !fs.existsSync(crashed) && !fs.existsSync(old))
  check('… was noch gebraucht wird oder anderen gehört, bleibt', [work.folder, other, fresh, foreign].every((folder) => fs.existsSync(folder)))
  work.drop()
  check('… und der eigene Ordner geht mit seiner Arbeit', !fs.existsSync(work.folder))
  const left = spawnSync(process.execPath, ['--input-type=module', '-e', `const { workFolder } = await import(${JSON.stringify(new URL('../desktop/leftovers.mjs', import.meta.url).href)}); console.log(workFolder('ff').folder); process.exit(0)`], { encoding: 'utf8', env: process.env })
  check('… oder wenn Sondra endet', left.stdout.includes('sondra-ff-') && !fs.existsSync(left.stdout.trim()), left.stderr)
  for (const [name, value] of before) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  fs.rmSync(own, { recursive: true, force: true })
}

/* -- what is not Sondra's own gets no rights and no page of Sondra's (1.3.18) ---------------------------------- */
{
  const comick = read('desktop/comick.mjs')
  check('das Anmeldefenster für Comick bekommt weder Kamera noch Mikrofon noch Downloads', /setPermissionRequestHandler\(.*callback\(false\)/.test(comick) && /setPermissionCheckHandler\(\(\) => false\)/.test(comick) && /will-download/.test(comick))
  const activity = read('android/app/src/main/java/ch/lizge/sondra/MainActivity.java')
  const bridge = read('android/app/src/main/java/ch/lizge/sondra/Bridge.java')
  const sources = read('android/app/src/main/kotlin/ch/lizge/sondra/quellen/QuellenBridge.kt')
  check('Android: innere Adressen gehen nie als Seite auf', /isForMainFrame\(\) && isInner/.test(bridge) && (activity.match(/isPage\(/g) ?? []).length >= 6 && !/isOwn\((?:uri|data)\)\)? (?:return|webView)/.test(activity))
  check('Android: jede Antwort der App ist als Daten gekennzeichnet', (sources.match(/guarded\(\)/g) ?? []).length >= 5)
  // The browser writes an answer to its disk even without being told to: what says something about a person never is.
  for (const name of ['comick', 'anilist', 'sequel', 'coverSources']) {
    const code = read(`src/lib/${name}.ts`)
    const asked = [...code.matchAll(/\bfetch\((?:url|URL_|ANILIST_GRAPHQL|pictureUrl)/g)]
    check(`${name}: keine Antwort bleibt lesbar auf der Platte`, asked.length > 0 && asked.every((one) => code.slice(one.index, one.index + 420).includes("'no-store'")), `${asked.length} Anfragen`)
  }
  const { webLink } = await import('../src/lib/webLink.ts')
  check('ein Link von anderswo ist eine Webseite oder keiner', ['javascript:alert(1)', 'data:text/html,x', 'file:///c:/x', 'https://a:b@c.ch/', '', null, 5].every((one) => webLink(one) === null) && webLink(' https://aniworld.to/anime/x ') === 'https://aniworld.to/anime/x')
}

/* -- the same protective headers on every host ------------------------------------------------------------- */
{
  const vercel = JSON.parse(read('vercel.json')).headers
  const page = Object.fromEntries(vercel.filter((rule) => new RegExp(`^${rule.source}$`).test('/')).flatMap((rule) => rule.headers.map(({ key, value }) => [key, value])))
  const policy = page['Content-Security-Policy'] ?? ''
  check('die Seite lädt Skripte nur von sich selbst', /script-src 'self' 'wasm-unsafe-eval'(?: blob:)?;/.test(policy) && !/unsafe-inline[^;]*;?[^;]*script|script-src[^;]*unsafe-inline/.test(policy), policy)
  check('niemand darf sie einbetten', /frame-ancestors 'none'/.test(policy) && page['X-Frame-Options'] === 'DENY')
  for (const name of ['X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'Strict-Transport-Security']) check(`Kopfzeile ${name}`, Boolean(page[name]))
  const plain = read('public/_headers')
  const azure = JSON.parse(read('public/staticwebapp.config.json')).globalHeaders
  for (const [name, value] of Object.entries(page)) {
    check(`${name}: überall gleich`, plain.includes(`${name}: ${value}`) && azure[name] === value)
  }
  for (const name of ['index.html', 'public/google-drive.html', 'public/comick.html', 'public/datenschutz.html', 'public/lizenz.html']) {
    check(`${name}: kein Skript in der Seite selbst`, !/<script(?![^>]*\bsrc=)[^>]*>|\son\w+=/.test(read(name)))
  }
}

/* -- the service worker: what it keeps, and what it lets a film be ------------------------------------------ */
{
  const listeners = {}
  const self = { location: new URL('https://sondra.test/coi-serviceworker.js'), registration: { scope: 'https://sondra.test/' }, addEventListener: (name, listener) => (listeners[name] ??= []).push(listener) }
  const worker = vm.runInNewContext(`${read('public/coi-serviceworker.js')}\n;({ isOwnFile, worthKeeping, mediaType, mayPlay, guard: MEDIA_GUARD, cache: CACHE, own: OWN_CACHE })`, { self, URL, Headers, Response, console })
  const own = (address) => worker.isOwnFile(address)
  check('Service Worker: Sondras Dateien werden behalten', ['https://sondra.test/', 'https://sondra.test/assets/index-abc.js', 'https://sondra.test/fonts.css', './offline.html'].every(own))
  check('… Antworten, Filme und Fremdes nie', ['https://sondra.test/api/stream?u=x', 'https://sondra.test/api/resolve', 'https://sondra.test/drive-media/x', 'https://sondra.test/safe-media/x', 'https://sondra.test/__app/x.js', 'https://sondra.test/assets/x.js?a=1', 'https://fremd.test/assets/x.js'].every((address) => !own(address)))
  const answer = (type, status = 200) => ({ status, type: 'basic', redirected: false, headers: new Headers({ 'Content-Type': type }) })
  check('… und eine Seite nie unter dem Namen eines Skripts', !worker.worthKeeping({ url: 'https://sondra.test/assets/x.js' }, answer('text/html')) && worker.worthKeeping({ url: 'https://sondra.test/assets/x.js' }, answer('text/javascript')))
  const type = (value) => worker.mediaType(new URL(`https://sondra.test/drive-media/x?type=${encodeURIComponent(value)}`))
  check('Ein Film bleibt ein Film', type('video/mp4') === 'video/mp4' && type('audio/mpeg') === 'audio/mpeg' && type('image/png') === 'image/png')
  check('… was ein Browser ausführen würde, sind nur Bytes', ['text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/javascript', 'text/xml', 'video/mp4, text/html', ''].every((value) => type(value) === 'application/octet-stream'))
  check('… und als Seite, Rahmen oder Skript kommt nichts davon', !worker.mayPlay({ mode: 'navigate', destination: 'document' }) && ['document', 'iframe', 'script', 'worker', 'object', 'embed', 'style'].every((destination) => !worker.mayPlay({ mode: 'no-cors', destination })) && worker.mayPlay({ mode: 'no-cors', destination: 'video' }))
  check('Was frühere Fassungen behielten, wird weggeworfen', worker.own.test('sondra-v1.3.12') && worker.own.test(worker.cache) && !worker.own.test('transformers-cache'))
}

/* -- the Windows app: pictures from elsewhere stay off the disk (desktop/pictures.mjs) ----------------------- */
{
  const { createPictureKey, sendPicture, turnedHere, turnedPicture } = await import('../desktop/pictures.mjs')
  const key = createPictureKey()
  const turned = new URL(turnedPicture('https://bilder.beispiel.ch/cover.jpg?x=1&y=2', 'http://127.0.0.1:47199', key))
  check('ein fremdes Bild geht über den eigenen Server', turned.origin === 'http://127.0.0.1:47199' && turned.searchParams.get('u') === 'https://bilder.beispiel.ch/cover.jpg?x=1&y=2')
  check('… das eigene nicht', turnedPicture('http://127.0.0.1:47199/favicon.svg', 'http://127.0.0.1:47199', key) === null)
  const image = { headers: { 'sec-fetch-dest': 'image' } }
  const without = new URL(turned)
  without.searchParams.set('k', createPictureKey())
  check('nur mit dem Schlüssel dieses Starts, und nur als Bild', turnedHere(image, turned, key) && !turnedHere(image, without, key) && !turnedHere(image, turned, null) && !turnedHere({ headers: { 'sec-fetch-dest': 'document' } }, turned, key))
  const got = async (type, body = 'x', status = 200) => {
    const headers = new Map()
    const response = { statusCode: 0, setHeader: (name, value) => headers.set(name.toLowerCase(), value), end: () => undefined }
    await sendPicture({ method: 'GET' }, response, turned, async () => new Response(body, { status, headers: { 'content-type': type } }))
    return { status: response.statusCode, headers }
  }
  const picture = await got('image/jpeg')
  check('es bleibt nirgends liegen (no-store)', picture.status === 200 && picture.headers.get('cache-control') === 'no-store' && picture.headers.get('content-type') === 'image/jpeg')
  check('… und nur Bilder ohne Skript kommen durch', (await got('text/html')).status === 415 && (await got('image/svg+xml')).status === 415)
  check('… keine 16 MB', (await got('image/png', new Uint8Array(16 * 1024 * 1024))).status === 413)
  check('eine Adresse ohne https wird nicht geholt', await (async () => {
    const response = { statusCode: 0, setHeader: () => undefined, end: () => undefined }
    await sendPicture({ method: 'GET' }, response, new URL('http://127.0.0.1/api/bild?u=http%3A%2F%2Fnas.local%2Fx.jpg'), async () => { throw new Error('gefragt') })
    return response.statusCode === 400
  })())
}

/* -- /api/cover: a cover for the page, nothing else, nothing kept (1.3.17) ------------------------------------- */
{
  const { default: cover } = await import('../api/cover.js')
  let from = 0
  const ask = async (body, { method = 'POST', headers = {}, address = `198.51.100.${(from += 1)}` } = {}) => {
    const kept = new Map()
    const response = {
      statusCode: 0,
      body: null,
      setHeader: (name, value) => kept.set(name.toLowerCase(), String(value)),
      getHeader: (name) => kept.get(name.toLowerCase()),
      status(code) {
        this.statusCode = code
        return this
      },
      json(value) {
        this.body = value
        return this
      },
      end(value) {
        this.body = value ?? this.body
        return this
      },
    }
    await cover({ method, headers: { host: 'sondra.test', 'x-forwarded-for': address, ...headers }, body, query: {}, socket: { remoteAddress: address } }, response)
    return { status: response.statusCode, headers: kept, body: response.body }
  }
  check('Cover: nur als POST — die Adresse steht nie in der Zeile des Protokolls', (await ask(null, { method: 'GET' })).status === 405)
  const inner = ['http://127.0.0.1/x.png', 'https://127.0.0.1/x.png', 'https://localhost/x.png', 'https://169.254.169.254/latest', 'https://[::1]/x.png', 'https://10.0.0.8/x.png', 'file:///etc/passwd', 'https://name:wort@bilder.beispiel.ch/x.png', 'keine-adresse', '']
  const refused = await Promise.all(inner.map((u) => ask({ u })))
  check('Cover: nichts aus dem eigenen Netz, keine andere Art von Adresse', refused.every((answer) => answer.status === 400 || answer.status === 502), JSON.stringify(refused.map((answer) => answer.status)))
  check('Cover: Unlesbares ist eine Absage, kein Absturz', (await ask('{kaputt')).status === 400 && (await ask({ u: 7 })).status === 400 && (await ask({ u: `https://x.ch/${'a'.repeat(3000)}` })).status === 400)
  check('Cover: keine fremde Seite darf fragen', (await ask({ u: 'https://bilder.beispiel.ch/x.png' }, { headers: { origin: 'https://fremd.test', 'sec-fetch-site': 'cross-site' } })).status === 403)
  check('Cover: die Antwort bleibt nirgends liegen', refused[0].headers.get('cache-control') === 'no-store')
}

site.close()
site.closeAllConnections?.()
console.log(failures === 0 ? '\nSicherheit des Servers: alles in Ordnung.' : `\n${failures} Prüfung(en) fehlgeschlagen.`)
process.exit(failures === 0 ? 0 : 1)
