/**
 * The Comick tracker against a stand-in for Comick's OAuth and library API (the
 * endpoints and fields of Mihon's tracker, which is all there is to go by):
 * PKCE sign-in with a popup, tokens and their refresh, search, a new entry
 * (PUT) and a moved one (PATCH), progress that never goes back, a completed
 * title that stays completed, the 404 and 429 answers, and what is sent when.
 *
 *   npm run verify:comick
 */

import { createHash } from 'node:crypto'

const store = new Map<string, string>()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
}
g.document = { baseURI: 'https://sondra.test/' }
const opened: URL[] = []
let popup: 'answer' | 'deny' | 'blocked' | 'close' = 'answer'
g.window = {
  setTimeout,
  clearTimeout,
  open: (address: string) => {
    if (popup === 'blocked') return null
    const url = new URL(address)
    opened.push(url)
    if (popup !== 'close') {
      setTimeout(() => {
        const channel = new BroadcastChannel('sondra-comick')
        channel.postMessage(popup === 'deny' ? { state: url.searchParams.get('state'), error: 'access_denied' } : { state: url.searchParams.get('state'), code: 'code-1' })
        channel.close()
      }, 20)
    }
    return {}
  },
}

const comick = await import('../src/lib/comick')
const { setSeriesPrefs } = await import('../src/lib/mangaSeries')
const { standKey } = await import('../src/lib/manga')
const { buildLibrary } = await import('../src/lib/manga')
comick.pace.gap = 0

let failures = 0
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(actual)}`}`)
}

/* -- Comick, stand-in --------------------------------------------------------------------------------- */

const library = new Map<string, { status: number; progress: { number: string } | null; rating: number | null }>()
const sent: { method: string; path: string; body: unknown; auth: string | null }[] = []
const tokens = { access: 'acc-1', refresh: 'ref-1', challenge: '', version: 1, expired: false, limit: false, forbidScope: false }

/** The whole library as `GET /me/library` hands it out, and how it does so: nobody has written that down. */
const shelf = { entries: [] as Record<string, unknown>[], way: 'all' as 'all' | 'cursor' | 'pages' | 'page' | 'offset' | 'first', part: 50 }

/** Titles this stand-in refuses to touch. */
const refused = new Set<string>()
globalThis.fetch = (async (input: unknown, init: RequestInit = {}) => {
  const url = new URL(String(input))
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const headers = (init.headers ?? {}) as Record<string, string>
  if (url.href === 'https://comick.dev/api/auth/oauth2/token') {
    const form = new URLSearchParams(String(init.body))
    if (form.get('resource') !== 'https://api.comick.dev/integrations/v1') return json({ error: 'invalid_target' }, 400)
    if (form.get('grant_type') === 'authorization_code') {
      const verifier = form.get('code_verifier') ?? ''
      const expected = createHash('sha256').update(verifier).digest('base64url')
      if (form.get('code') !== 'code-1' || expected !== tokens.challenge || form.get('client_secret')) return json({ error: 'invalid_grant' }, 400)
      return json({ access_token: tokens.access, refresh_token: tokens.refresh, expires_at: Math.floor(Date.now() / 1000) + 3600, scope: tokens.forbidScope ? 'library:read' : 'library:read library:write offline_access' })
    }
    if (form.get('grant_type') === 'refresh_token') {
      if (form.get('refresh_token') !== tokens.refresh) return json({ error: 'invalid_grant' }, 400)
      tokens.version += 1
      tokens.access = `acc-${tokens.version}`
      return json({ access_token: tokens.access, refresh_token: tokens.refresh, expires_at: Math.floor(Date.now() / 1000) + 3600, scope: 'library:read library:write offline_access' })
    }
  }
  if (url.origin === 'https://api.comick.dev' && url.pathname.startsWith('/integrations/v1')) {
    const path = url.pathname.replace('/integrations/v1', '') + url.search
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    sent.push({ method: init.method ?? 'GET', path, body, auth: headers.Authorization ?? null })
    if (headers.Authorization !== `Bearer ${tokens.access}` || tokens.expired) return json({ error: 'unauthorized' }, 401)
    if (tokens.limit) return json({ error: 'rate' }, 429)
    if (url.pathname.endsWith('/me')) return json({ data: { id: 'u1', username: 'leser' } })
    if (url.pathname.endsWith('/me/library')) {
      const { entries, way, part } = shelf
      const query = url.searchParams
      const cut = (from: number) => entries.slice(from, from + part)
      if (way === 'all') return json({ data: entries })
      if (way === 'cursor') {
        const from = Number(query.get('cursor') ?? 0)
        return json({ data: cut(from), meta: { next_cursor: from + part < entries.length ? String(from + part) : null } })
      }
      if (way === 'pages') {
        const page = Number(query.get('page') ?? 1)
        return json({ data: cut((page - 1) * part), pagination: { page, total: entries.length } })
      }
      if (way === 'page') return json({ data: cut((Number(query.get('page') ?? 1) - 1) * part) })
      if (way === 'offset') return json({ data: cut(Number(query.get('offset') ?? 0)) })
      return json({ data: cut(0) })
    }
    if (url.pathname.endsWith('/titles')) {
      if ((url.searchParams.get('q') ?? '').length > 100) return json({ error: 'long' }, 400)
      const q = url.searchParams.get('q') ?? ''
      if (q === 'Tower of God') return json({ data: [{ hid: 'ToGjp001', title: 'Tower of God', year: 2010, country: 'jp' }, { hid: 'ToGkr002', title: 'Tower of God', year: 2010, country: 'kr' }] })
      if (q === 'Frieren') return json({ data: [{ hid: 'Fr000001', title: 'Frieren: Beyond Journey’s End', year: 2020, country: 'jp' }] })
      if (q === 'Berserk') return json({ data: [{ hid: 'Be000001', title: 'berserk!', year: 1989, country: 'jp' }] })
      return json({ data: [{ hid: 'AbCd1234', title: 'Solo Leveling', year: 2018, country: 'kr', cover_url: 'https://c.test/1.jpg' }] })
    }
    const entry = /\/me\/library\/([^/]+)$/.exec(url.pathname)
    if (entry) {
      const hid = decodeURIComponent(entry[1])
      if (refused.has(hid)) return json({ error: 'no such title' }, 422)
      if (init.method === 'PUT') {
        if (body.progress && body.progress.number === null) return json({ error: 'bad' }, 400)
        library.set(hid, { status: body.status, progress: body.progress ? { number: String(body.progress.number) } : null, rating: null })
        return json({ data: { hid } })
      }
      if (init.method === 'PATCH') {
        const have = library.get(hid)
        if (!have) return json({ error: 'missing' }, 404)
        library.set(hid, { ...have, status: body.status ?? have.status, progress: body.progress ?? have.progress, rating: body.rating ?? have.rating })
        return json({ data: { hid } })
      }
      const have = library.get(hid)
      return have ? json({ data: { hid, title: 'x', ...have } }) : json({ error: 'missing' }, 404)
    }
  }
  return json({ error: 'unknown' }, 404)
}) as typeof fetch

/* -- Not set up ---------------------------------------------------------------------------------------- */

check('ohne Client-ID wird nicht verbunden', await comick.connectComick(), false)
check('… und der Satz sagt, was fehlt', comick.useComick.getState().problem?.includes('Client-ID'), true)
check('die Weiterleitung liegt auf der eigenen Seite', comick.comickRedirectUri(), 'https://sondra.test/comick.html')

/* -- Sign-in --------------------------------------------------------------------------------------------- */

comick.setComickClientId('  client-xyz ')
popup = 'blocked'
check('ein blockiertes Fenster wird gesagt', [await comick.connectComick(), comick.useComick.getState().problem?.includes('Pop-ups')], [false, true])
popup = 'deny'
check('abgelehnt', [await comick.connectComick(), comick.useComick.getState().problem?.includes('abgelehnt')], [false, true])

popup = 'answer'
const pending = comick.connectComick()
await new Promise((resolve) => setTimeout(resolve, 5))
const asked = opened.at(-1)!
tokens.challenge = asked.searchParams.get('code_challenge') ?? ''
check('PKCE mit S256, ohne Secret, mit den drei Bereichen', [asked.origin + asked.pathname, asked.searchParams.get('code_challenge_method'), asked.searchParams.get('client_id'), asked.searchParams.get('scope'), asked.searchParams.get('response_type')], ['https://comick.dev/api/auth/oauth2/authorize', 'S256', 'client-xyz', 'library:read library:write offline_access', 'code'])
check('Weiterleitung und Ressource stehen in der Anfrage', [asked.searchParams.get('redirect_uri'), asked.searchParams.get('resource')], ['https://sondra.test/comick.html', 'https://api.comick.dev/integrations/v1'])
check('verbunden', await pending, true)
{
  const s = comick.useComick.getState().settings
  check('Tokens und Name sind da', [s.access, s.refresh, s.user, comick.comickConnected()], ['acc-1', 'ref-1', 'leser', true])
}

// A grant without the write scope is refused.
comick.disconnectComick()
tokens.forbidScope = true
{
  const again = comick.connectComick()
  await new Promise((resolve) => setTimeout(resolve, 5))
  tokens.challenge = opened.at(-1)!.searchParams.get('code_challenge') ?? ''
  check('ohne „Bibliothek ändern“ → abgelehnt', [await again, comick.comickConnected()], [false, false])
}
tokens.forbidScope = false
{
  const again = comick.connectComick()
  await new Promise((resolve) => setTimeout(resolve, 5))
  tokens.challenge = opened.at(-1)!.searchParams.get('code_challenge') ?? ''
  check('erneut verbunden', await again, true)
}

/* -- Search, link, progress ------------------------------------------------------------------------ */

check('Suche: Treffer mit Kennung, Jahr, Land', await comick.searchComick('Solo Leveling'), [{ hid: 'AbCd1234', title: 'Solo Leveling', year: 2018, country: 'kr', cover: 'https://c.test/1.jpg' }])
check('Suche kürzt auf 100 Zeichen', (await comick.searchComick('x'.repeat(300))).length, 1)
check('Suche: manga, 20', sent.some((r) => r.path.startsWith('/titles?') && r.path.includes('media_type=manga') && r.path.includes('limit=20')), true)

const series = { title: 'Solo Leveling', chapters: [{ title: 'Chapter 1' }, { title: 'Chapter 2' }, { title: 'Chapter 10' }, { title: 'Extra' }] }
const stands = {
  'solo leveling|chapter 1': { page: 9, total: 10, at: 1 },
  'solo leveling|chapter 2': { page: 9, total: 10, at: 2 },
  'solo leveling|chapter 10': { page: 2, total: 10, at: 3 },
}
void buildLibrary
check('das höchste fertig gelesene Kapitel (nicht das begonnene)', comick.lastFinished(series as never, stands), 2)
check('ohne Verknüpfung wird nichts gesendet', await comick.syncSeries(series as never, stands), 'unlinked')

comick.linkComick('Solo Leveling', { hid: 'AbCd1234', title: 'Solo Leveling' })
check('die Verknüpfung gilt für Schreibweisen des Titels', comick.comickLinkOf('solo  LEVELING')?.hid, 'AbCd1234')

sent.length = 0
check('neuer Eintrag: „added“', await comick.syncSeries(series as never, stands), 'added')
check('… per PUT, Status Lese ich, Kapitel als Text wie bei Mihon', sent.find((r) => r.method === 'PUT')?.body, { status: 1, progress: { number: '2' } })
check('jede Anfrage trägt das Token', sent.every((r) => r.auth === 'Bearer acc-1'), true)
check('derselbe Stand wird nicht noch einmal gesendet', await comick.syncSeries(series as never, stands), 'already')

await comick.reportFinished('Solo Leveling', 'Chapter 3')
check('ein fertig gelesenes Kapitel wird gemeldet (PATCH, Zahl als Text)', library.get('AbCd1234'), { status: 1, progress: { number: '3' }, rating: null })
sent.length = 0
await comick.reportFinished('Solo Leveling', 'Chapter 3')
check('dasselbe Kapitel noch einmal: keine Anfrage', sent.length, 0)
await comick.reportFinished('Solo Leveling', 'Chapter 2')
check('ein älteres Kapitel: keine Anfrage', sent.length, 0)
library.set('AbCd1234', { status: 2, progress: { number: '3' }, rating: 9 })
await comick.reportFinished('Solo Leveling', 'Chapter 4')
check('Abgeschlossenes bleibt abgeschlossen, die Bewertung wird nicht angefasst', [library.get('AbCd1234')?.status, library.get('AbCd1234')?.progress, sent.filter((r) => r.method === 'PATCH').map((r) => Object.keys(r.body as object))], [2, { number: '4' }, [['status', 'progress']]])
library.set('AbCd1234', { status: 4, progress: { number: '4' }, rating: null })
await comick.reportFinished('Solo Leveling', 'Chapter 5')
check('Abgebrochen und weitergelesen: wieder „Lese ich“', library.get('AbCd1234')?.status, 1)
await comick.reportFinished('Solo Leveling', 'Ohne Nummer')
check('ein Kapitel ohne Nummer wird nicht geraten', library.get('AbCd1234')?.progress, { number: '5' })

comick.setComickAuto(false)
sent.length = 0
await comick.reportFinished('Solo Leveling', 'Chapter 6')
check('„automatisch“ aus: nichts geht von selbst', sent.length, 0)
comick.setComickAuto(true)

/* -- Stand and stars go along ------------------------------------------------------------------------------- */
check('Sterne als zehn Punkte', [comick.comickRating(4), comick.comickRating(5), comick.comickRating(1), comick.comickRating(0), comick.comickRating(undefined)], [8, 10, 2, undefined, undefined])
check('Stände wie bei Mihon: Später ist „Plan to read“', comick.COMICK_STATUS, { reading: 1, later: 5, paused: 3, done: 2, dropped: 4 })
{
  const shelf = { title: 'Solo Leveling', chapters: [{ title: 'Chapter 1' }, { title: 'Chapter 2' }] }
  check('ohne Angabe: nichts gelesen heisst „Plan to read“, ohne Sterne', comick.comickMeta(shelf as never, {}), { status: 5, rating: undefined, guessed: true })
  setSeriesPrefs('Solo Leveling', { status: 'paused', rating: 4 })
  check('der gesetzte Stand und die Sterne gehen mit', comick.comickMeta(shelf as never, {}), { status: 3, rating: 8 })

  library.set('AbCd1234', { status: 1, progress: { number: '6' }, rating: null })
  sent.length = 0
  check('Fortschritt mit Stand und Sternen: ein PATCH', await comick.reportProgress('AbCd1234', 7, { status: 3, rating: 8 }), 'updated')
  check('… Stand „On hold“, Kapitel 7, Wertung 8', [library.get('AbCd1234')?.status, library.get('AbCd1234')?.progress, library.get('AbCd1234')?.rating], [3, { number: '7' }, 8])
  check('… in einer einzigen Anfrage', sent.filter((r) => r.method === 'PATCH').length, 1)

  sent.length = 0
  check('derselbe Fortschritt, geänderte Sterne: nur Stand und Sterne', await comick.reportProgress('AbCd1234', 7, { status: 3, rating: 10 }), 'already')
  check('… die Wertung wird 10, das Kapitel bleibt', [library.get('AbCd1234')?.rating, library.get('AbCd1234')?.progress], [10, { number: '7' }])

  library.delete('Neu00001')
  await comick.reportProgress('Neu00001', 2, { status: 1, rating: 6 })
  check('neuer Eintrag mit Stand und Sternen: PUT, dann die Wertung', [library.get('Neu00001')?.status, library.get('Neu00001')?.rating], [1, 6])

  // After the person changes the stars or the stand: one request once they rest.
  sent.length = 0
  setSeriesPrefs('Solo Leveling', { rating: 2 })
  comick.pushComickMeta(shelf as never, {})
  comick.pushComickMeta(shelf as never, {})
  await new Promise((resolve) => setTimeout(resolve, 150))
  check('Sterne geändert: eine Anfrage (nicht eine je Klick), Wertung 4, Stand „On hold“', [sent.filter((r) => r.method === 'PATCH').length, library.get('AbCd1234')?.rating, library.get('AbCd1234')?.status], [1, 4, 3])
  // 1.3.15: what Comick has already is not sent, and „8.5“ given there is not flattened to 8.
  library.set('AbCd1234', { status: 3, progress: { number: '7' }, rating: 4.5 })
  sent.length = 0
  comick.pushComickMeta(shelf as never, {})
  await new Promise((resolve) => setTimeout(resolve, 50))
  check('dieselben Sterne: nichts wird geschrieben', [sent.filter((r) => r.method !== 'GET').length, library.get('AbCd1234')?.rating], [0, 4.5])

  comick.setComickMeta(false)
  sent.length = 0
  setSeriesPrefs('Solo Leveling', { status: 'done' })
  comick.pushComickMeta(shelf as never, {})
  await comick.reportFinished('Solo Leveling', 'Chapter 8', shelf as never, {})
  await new Promise((resolve) => setTimeout(resolve, 100))
  check('„Stand und Bewertung mitsenden“ aus: nur das Kapitel geht (ein gelesenes Kapitel heisst „Lese ich“), keine Wertung', [library.get('AbCd1234')?.progress, library.get('AbCd1234')?.status, sent.some((r) => (r.body as { rating?: number } | undefined)?.rating !== undefined && r.method === 'PATCH' && sent.indexOf(r) > 0)], [{ number: '8' }, 1, false])
  comick.setComickMeta(true)
  setSeriesPrefs('Solo Leveling', { status: undefined, rating: 0 })
  // Back to where the checks below start from.
  library.set('AbCd1234', { status: 1, progress: { number: '5' }, rating: null })
  comick.unlinkComick('Solo Leveling')
  comick.linkComick('Solo Leveling', { hid: 'AbCd1234', title: 'Solo Leveling' })
}

/* -- Signed in: the library is matched and entered by itself ------------------------------------------------------ */
check('Treffer: nur ein Titel mit genau diesem Namen (Gross-/Kleinschreibung, Satzzeichen egal)', [comick.pickHit('berserk', [{ hid: 'a', title: 'Berserk!', year: null, country: null, cover: null }])?.hid, comick.pickHit('Frieren', [{ hid: 'f', title: 'Frieren: Beyond Journey’s End', year: null, country: null, cover: null }])], ['a', null])
check('Treffer: bei zwei gleichnamigen gilt das Land der Art (Manhwa → kr)', comick.pickHit('Tower of God', [{ hid: 'jp', title: 'Tower of God', year: null, country: 'jp', cover: null }, { hid: 'kr', title: 'Tower of God', year: null, country: 'kr', cover: null }], 'manhwa')?.hid, 'kr')
{
  // As a device that never linked it (a link taken off by hand stays off since 1.3.10).
  const forget = (key: string) => {
    const { [key]: _gone, ...rest } = comick.useComick.getState().links
    comick.useComick.setState({ links: rest })
  }
  const shelf = [
    { title: 'Solo Leveling', chapters: [{ title: 'Chapter 1' }, { title: 'Chapter 2' }] },
    { title: 'Frieren', chapters: [{ title: 'Chapter 1' }] },
    { title: 'Tower of God', chapters: [{ title: 'Chapter 1' }] },
  ]
  const places = { [standKey('Solo Leveling', 'Chapter 1')]: { page: 9, total: 10, at: Date.now() } }
  forget('solo leveling')
  setSeriesPrefs('Tower of God', { kind: 'manhwa' })
  library.clear()
  sent.length = 0
  await comick.syncComickLibrary(shelf as never, places)
  const run = comick.useComick.getState().sync
  check('Abgleich: drei Serien durchgesehen, zwei bei Comick neu eingetragen, eine ohne Treffer', [run.running, run.done, run.total, run.added, run.unmatched], [false, 3, 3, 2, ['Frieren']])
  check('Abgleich: Solo Leveling zugeordnet und mit Kapitel 1 eingetragen', [comick.comickLinkOf('Solo Leveling')?.hid, library.get('AbCd1234')?.progress, library.get('AbCd1234')?.status], ['AbCd1234', { number: '1' }, 1])
  check('Abgleich: Tower of God (Manhwa → kr), noch nichts gelesen: „Plan to read“ ohne Fortschritt', [comick.comickLinkOf('Tower of God')?.hid, library.get('ToGkr002')?.status, library.get('ToGkr002')?.progress], ['ToGkr002', 5, null])
  check('Abgleich: Frieren bleibt ohne Zuordnung, nichts Falsches wird eingetragen', [comick.comickLinkOf('Frieren'), library.has('Fr000001')], [null, false])
  check('Abgleich: nur lesende Anfragen und das Eintragen — kein Löschen', [...new Set(sent.map((r) => r.method))].sort(), ['GET', 'PATCH', 'PUT'].filter((m) => sent.some((r) => r.method === m)))

  sent.length = 0
  await comick.syncComickLibrary(shelf as never, places)
  check('Zweiter Abgleich: nichts Neues, keine Anfrage (Frieren wird eine Woche nicht erneut gefragt)', sent.length, 0)
  await comick.syncComickLibrary(shelf as never, places, { force: true })
  check('„Jetzt abgleichen“ fragt auch nach Frieren noch einmal', sent.some((r) => r.path.startsWith('/titles?') && r.path.includes('q=Frieren')), true)

  comick.setComickAutoAdd(false)
  forget('tower of god')
  sent.length = 0
  await comick.syncComickLibrary(shelf as never, places)
  check('„Meine Serien eintragen“ aus: kein Abgleich von selbst', sent.length, 0)
  await comick.reportFinished('Tower of God', 'Chapter 1', shelf[2] as never, {})
  check('… auch kein Zuordnen beim Lesen', [sent.length, comick.comickLinkOf('Tower of God')], [0, null])
  comick.setComickAutoAdd(true)
  await comick.reportFinished('Tower of God', 'Chapter 1', shelf[2] as never, {})
  check('Eingeschaltet: ein gelesenes Kapitel einer noch nicht zugeordneten Serie ordnet sie zu und meldet es', [comick.comickLinkOf('Tower of God')?.hid, library.get('ToGkr002')?.progress], ['ToGkr002', { number: '1' }])
  library.clear()
  comick.unlinkComick('Solo Leveling')
  comick.unlinkComick('Tower of God')
  comick.linkComick('Solo Leveling', { hid: 'AbCd1234', title: 'Solo Leveling' })
  library.set('AbCd1234', { status: 1, progress: { number: '5' }, rating: null })
}

// A token that ended: the refresh token brings a new one, once.
{
  const s = comick.useComick.getState().settings
  localStorage.setItem('sondra:comick', JSON.stringify({ ...s, expiresAt: Date.now() - 1000 }))
}
tokens.version = 1
// (the page reads its own copy; a refresh happens when the stored end has passed)
comick.useComick.setState((state) => ({ settings: { ...state.settings, expiresAt: Date.now() - 1000 } }))
await comick.reportFinished('Solo Leveling', 'Chapter 6')
check('abgelaufenes Token: neues über das Refresh-Token', [comick.useComick.getState().settings.access, library.get('AbCd1234')?.progress], ['acc-2', { number: '6' }])

// A 401 with a token that looked good: one new try.
tokens.access = 'acc-rotated'
await comick.reportFinished('Solo Leveling', 'Chapter 7')
check('ein abgelehntes Token wird einmal ersetzt', library.get('AbCd1234')?.progress, { number: '7' })

tokens.limit = true
comick.useComick.setState({ problem: null })
await comick.reportFinished('Solo Leveling', 'Chapter 8')
check('Comick bremst: ein Satz, keine Ausnahme im Leser', comick.useComick.getState().problem?.includes('bremst'), true)
tokens.limit = false

// Withdrawn at Comick: the connection is dropped, not kept half alive.
tokens.refresh = 'ref-other'
comick.useComick.setState((state) => ({ settings: { ...state.settings, expiresAt: Date.now() - 1000 } }))
await comick.reportFinished('Solo Leveling', 'Chapter 9')
check('zurückgezogen: getrennt, mit Satz', [comick.comickConnected(), comick.useComick.getState().problem?.includes('neu verbinden')], [false, true])

comick.unlinkComick('Solo Leveling')
check('Verknüpfung lösen', comick.comickLinkOf('Solo Leveling'), null)

/* -- Signing in at another browser: the code is carried over ---------------------------------------------------- */
{
  comick.disconnectComick()
  tokens.forbidScope = false
  popup = 'close' // a browser of its own: nothing comes back over a channel
  check('der Code wird erkannt: bloss, mit Adresse, mit Leerraum', [comick.codeFromPasted('  abcdEFGH12345  ')?.code, comick.codeFromPasted('https://sondra.test/comick.html?code=xyz98765&state=comick.copy.q')?.code, comick.codeFromPasted('https://sondra.test/comick.html?state=a')], ['abcdEFGH12345', 'xyz98765', null])
  check('… und was kein Code ist, nicht', [comick.codeFromPasted(''), comick.codeFromPasted('hallo welt'), comick.codeFromPasted('kurz')], [null, null, null])
  check('ohne begonnene Anmeldung: ein Satz, kein Absturz', [await comick.finishComickInBrowser('code-1'), comick.useComick.getState().problem?.includes('nicht in dieser Sitzung')], [false, true])

  check('der Browser wird geöffnet', await comick.startComickInBrowser(), true)
  const asked = opened.at(-1)!
  check('… mit dem Marker im state, PKCE und der Weiterleitung der Seite', [asked.searchParams.get('state')?.startsWith('comick.copy.'), asked.searchParams.get('code_challenge_method'), asked.searchParams.get('redirect_uri')], [true, 'S256', 'https://sondra.test/comick.html'])
  check('Sondra wartet auf den Code', comick.useComick.getState().awaitingCode, true)
  tokens.challenge = asked.searchParams.get('code_challenge') ?? ''
  check('etwas, das kein Code ist, wird gesagt, die Anmeldung bleibt offen', [await comick.finishComickInBrowser('hallo welt'), comick.useComick.getState().awaitingCode], [false, true])
  check('der Code einer anderen Anmeldung wird nicht genommen', [await comick.finishComickInBrowser('https://sondra.test/comick.html?code=code-1&state=comick.copy.fremd'), comick.comickConnected()], [false, false])
  check('mit dem richtigen Code: verbunden, mit Name', [await comick.finishComickInBrowser(`https://sondra.test/comick.html?code=code-1&state=${asked.searchParams.get('state')}`), comick.comickConnected(), comick.useComick.getState().settings.user, comick.useComick.getState().awaitingCode], [true, true, 'leser', false])
  check('ein Code gilt einmal: derselbe noch einmal geht nicht', [await comick.finishComickInBrowser('code-1'), comick.comickConnected()], [false, true])

  comick.disconnectComick()
  check('ein falscher Code: abgelehnt, nicht verbunden, nicht mehr wartend', [(await comick.startComickInBrowser()) && (await comick.finishComickInBrowser('falscher-code-123')), comick.comickConnected(), comick.useComick.getState().awaitingCode], [false, false, false])
  await comick.startComickInBrowser()
  comick.cancelComickInBrowser()
  check('abbrechen: nichts wartet mehr', comick.useComick.getState().awaitingCode, false)
  popup = 'answer'
}

/* -- Taking over what Comick holds -------------------------------------------------------------------------------- */
{
  const manga = await import('../src/lib/manga')
  // The sign-in was withdrawn above: connect again.
  tokens.expired = false
  popup = 'answer'
  {
    const again = comick.connectComick()
    await new Promise((resolve) => setTimeout(resolve, 5))
    tokens.challenge = opened.at(-1)!.searchParams.get('code_challenge') ?? ''
    check('für das Holen: wieder verbunden', await again, true)
  }
  const wipe = () => {
    store.delete('sondra:lesen:stand')
    store.delete('sondra:lesen:stand@')
  }
  const finished = () => series.chapters.filter((chapter) => manga.isFinished(manga.readStands()[manga.standKey(series.title, chapter.title)])).map((chapter) => chapter.title)
  wipe()
  setSeriesPrefs('Solo Leveling', { rating: undefined, status: undefined })
  comick.linkComick('Solo Leveling', { hid: 'AbCd1234', title: 'Solo Leveling' })
  library.set('AbCd1234', { status: 1, progress: { number: '2' }, rating: 8 })
  sent.length = 0
  check('geholt: die Kapitel bis zu dem, was Comick als gelesen hat', [(await comick.pullProgress(series as never)).marked, finished()], [2, ['Chapter 1', 'Chapter 2']])
  check('… ohne etwas zu senden', sent.filter((r) => r.method !== 'GET').length, 0)
  check('… von Hand Markiertes bekommt das Datum 1, nichts Echtes wird verdrängt', manga.readStands()['solo leveling|chapter 1']?.at, 1)
  check('… die Sterne kommen mit, wo hier keine gesetzt sind (8 Punkte = 4 Sterne)', (await import('../src/lib/mangaSeries')).prefsOf('Solo Leveling').rating, 4)
  check('… und es gilt als schon gemeldet', comick.comickLinkOf('Solo Leveling')?.reported, 2)
  check('ein zweites Mal ist nichts neu', (await comick.pullProgress(series as never)).marked, 0)
  library.set('AbCd1234', { status: 1, progress: { number: '1' }, rating: 10 })
  check('nie rückwärts: Comick steht weiter hinten, nichts wird ungelesen', [(await comick.pullProgress(series as never)).marked, finished()], [0, ['Chapter 1', 'Chapter 2']])
  check('eine Bewertung, die hier schon da ist, bleibt', (await import('../src/lib/mangaSeries')).prefsOf('Solo Leveling').rating, 4)
  library.set('AbCd1234', { status: 1, progress: { number: '10' }, rating: null })
  check('ein Kapitel ohne Nummer („Extra“) wird nie geraten', [(await comick.pullProgress(series as never)).marked, finished()], [1, ['Chapter 1', 'Chapter 2', 'Chapter 10']])
  library.delete('AbCd1234')
  check('nicht bei Comick: nichts geholt, und die Antwort sagt es', await comick.pullProgress(series as never), { entry: null, marked: 0, upTo: 0, held: 0, unnumbered: 0, within: 0 })

  // In the sync: before the push, and only when switched on.
  wipe()
  library.set('AbCd1234', { status: 1, progress: { number: '2' }, rating: null })
  comick.linkComick('Solo Leveling', { hid: 'AbCd1234', title: 'Solo Leveling' })
  comick.setComickPull(false)
  await comick.syncComickLibrary([series] as never, manga.readStands(), { force: true })
  check('Schalter aus: der Abgleich holt nichts', finished(), [])
  comick.setComickPull(true)
  sent.length = 0
  await comick.syncComickLibrary([series] as never, manga.readStands(), { force: true })
  check('Schalter an: der Abgleich holt und sendet nicht zurück, was Comick schon hat', [finished(), sent.filter((r) => r.method === 'PATCH' || r.method === 'PUT').length], [['Chapter 1', 'Chapter 2'], 0])
  check('… und sagt, wie viele', comick.useComick.getState().sync.pulled, 2)
  sent.length = 0
  await comick.syncComickLibrary([series] as never, manga.readStands())
  check('nicht noch einmal, solange es nicht fällig ist (6 Stunden)', sent.length, 0)
  wipe()

  // 1.3.10: the shared database comes first, and a device with Comick sends on what the others read.
  manga.saveStands({ 'solo leveling|chapter 1': { page: 0, total: 1, at: 1 } })
  manga.markChapters(series as never, series.chapters.filter((chapter) => chapter.title === 'Chapter 1') as never, false)
  library.set('AbCd1234', { status: 1, progress: { number: '2' }, rating: null })
  const held = await comick.pullProgress(series as never)
  check('was in der Datenbank „ungelesen“ gemacht wurde, bringt Comick nicht zurück', [finished(), held.held], [['Chapter 2'], 1])
  check('… und was nur Comick weiss, weicht jedem echten Stand (ältester Stempel)', manga.readStands()['solo leveling|chapter 2']?.mt, 1)
  comick.linkComick('Solo Leveling', { hid: 'AbCd1234', title: 'Solo Leveling' })
  wipe()
  sent.length = 0
  // As a round brings it: read on the phone, which has no Comick.
  manga.saveStands({ 'solo leveling|chapter 10': { page: 19, total: 20, at: 5000, mt: 6000 }, '@p1@solo leveling|chapter 99': { page: 0, total: 1, at: 1, mt: 6000 } })
  check('gelesen auf einem Gerät ohne Comick: dieses meldet es, ohne offenen Ordner', [await comick.reportFromDatabase(), library.get('AbCd1234')?.progress?.number], [1, '10'])
  sent.length = 0
  check('… und nur einmal', [await comick.reportFromDatabase(), sent.length], [0, 0])
  setSeriesPrefs('Solo Leveling', { status: 'paused', rating: 3 })
  await comick.reportFromDatabase()
  check('Stand und Sterne von einem anderen Gerät gehen auch hin', [library.get('AbCd1234')?.status, (library.get('AbCd1234') as { rating?: number }).rating], [3, 6])
  comick.unlinkComick('Solo Leveling')
  check('gelöst: kein Titel mehr, und der Abgleich ordnet nicht wieder zu', [comick.comickLinkOf('Solo Leveling'), (await comick.syncComickLibrary([series] as never, manga.readStands()), comick.comickLinkOf('Solo Leveling'))], [null, null])
  setSeriesPrefs('Solo Leveling', { rating: undefined, status: undefined })
  comick.linkComick('Solo Leveling', { hid: 'AbCd1234', title: 'Solo Leveling' })
  wipe()
}

/* -- 1.3.15: what went missing on the way ------------------------------------------------------------------------- */
{
  const manga = await import('../src/lib/manga')
  const { prefsOf } = await import('../src/lib/mangaSeries')
  const wait = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms))
  const read = (one: { title: string; chapters: { title: string }[] }) => one.chapters.filter((chapter) => manga.isFinished(manga.readStands()[manga.standKey(one.title, chapter.title)])).length
  const long = { title: 'Lange Serie', chapters: Array.from({ length: 60 }, (_, i) => ({ title: `Chapter ${i + 1}` })) }
  const writes = () => sent.filter((r) => r.method !== 'GET')

  // A shelf with far more read than 1.3.14 kept (5 000).
  store.delete('sondra:lesen:stand')
  store.delete('sondra:lesen:entfernt')
  manga.saveStands(Object.fromEntries(Array.from({ length: 6000 }, (_, i) => [`andere ${i % 40}|chapter ${i}`, { page: 9, total: 10, at: 1_000_000 + i }])))
  comick.linkComick('Lange Serie', { hid: 'Lang0001', title: 'Lange Serie' })
  library.set('Lang0001', { status: 1, progress: { number: '40' }, rating: null })
  check('„Von Comick holen“ bei mehr als 5 000 gelesenen Kapiteln: alle vierzig bleiben gelesen', [(await comick.pullProgress(long as never, { asked: true })).marked, read(long)], [40, 40])

  // „Gelesen bis Kapitel 10“ used to leave a mark on every chapter behind it.
  store.delete('sondra:lesen:stand')
  store.delete('sondra:lesen:entfernt')
  comick.linkComick('Lange Serie', { hid: 'Lang0001', title: 'Lange Serie' })
  manga.markChapters(long as never, long.chapters.slice(0, 10) as never, true)
  check('ungelesen machen, was nie gelesen war, hinterlässt nichts', [manga.markChapters(long as never, long.chapters.slice(10) as never, false).count, Object.keys(manga.readRemovedStands()).length], [0, 0])
  check('… und Comick bringt danach alles bis Kapitel 40', [(await comick.pullProgress(long as never)).marked, read(long)], [30, 40])

  // Made unread here on purpose.
  const undone = manga.markChapters(long as never, long.chapters.slice(4) as never, false)
  check('ungelesen gemacht: 36 Kapitel, und von selbst kommt keines zurück', [undone.count, (await comick.pullProgress(long as never)).marked, read(long)], [36, 0, 4])
  library.set('Lang0001', { status: 1, progress: { number: '42' }, rating: null })
  check('bei Comick weitergelesen: das Neue kommt, das Alte bleibt ungelesen', [(await comick.pullProgress(long as never)).marked, read(long)], [2, 6])
  const asked = await comick.pullProgress(long as never, { asked: true })
  check('der Knopf „Von Comick holen“ gilt auch für von Hand Ungelesenes', [asked.marked, read(long)], [36, 42])
  check('… mit neuerem Stempel als die Entfernung, sonst nähme ihn der nächste Abgleich zurück', (manga.readStands()['lange serie|chapter 20']?.mt ?? 0) > (manga.readRemovedStands()['lange serie|chapter 20'] ?? 0), true)

  // Numbers.
  library.set('Halb0001', { status: 1, progress: { number: '12' }, rating: null })
  check('Kapitel 12,5 wird nicht zu 12', [await comick.reportProgress('Halb0001', 12.5), library.get('Halb0001')?.progress], ['updated', { number: '12.5' }])
  await comick.reportProgress('Halb0002', 3.1000000001)
  check('… auch bei einem neuen Eintrag, höchstens zwei Stellen', library.get('Halb0002')?.progress, { number: '3.1' })
  const volumes = { title: 'Bände', chapters: [{ title: 'Band 1' }, { title: 'Vol. 2' }] }
  comick.linkComick('Bände', { hid: 'Band0001', title: 'Bände' })
  library.set('Band0001', { status: 1, progress: { number: '50' }, rating: null })
  const fromVolumes = await comick.pullProgress(volumes as never, { asked: true })
  check('ein ganzer Band ist kein Kapitel: nicht geholt, nicht gemeldet', [fromVolumes.marked, fromVolumes.unnumbered, comick.lastFinished(volumes as never, { 'bände|band 1': { page: 0, total: 1, at: 1 } })], [0, 2, null])

  // Comick's own state.
  const paused = { title: 'Pausiert dort', chapters: [{ title: 'Chapter 1' }, { title: 'Chapter 2' }] }
  comick.linkComick('Pausiert dort', { hid: 'Paus0001', title: 'Pausiert dort' })
  library.set('Paus0001', { status: 3, progress: { number: '1' }, rating: null })
  manga.saveStands({ 'pausiert dort|chapter 1': { page: 0, total: 1, at: 1 } })
  sent.length = 0
  await comick.syncSeries(paused as never, manga.readStands())
  check('Sondras Schätzung überschreibt „Pausiert“ bei Comick nicht', [library.get('Paus0001')?.status, writes().length], [3, 0])
  await comick.pullProgress(paused as never)
  check('… und beim Holen gilt es hier auch', prefsOf('Pausiert dort').status, 'paused')
  setSeriesPrefs('Pausiert dort', { status: 'dropped' })
  await comick.syncSeries(paused as never, manga.readStands())
  check('Ein selbst gesetzter Stand geht hin', library.get('Paus0001')?.status, 4)

  // One series that is refused does not stop the rest.
  const shelf = [
    { title: 'Weg', chapters: [{ title: 'Chapter 1' }] },
    { title: 'Solo Leveling', chapters: [{ title: 'Chapter 1' }] },
  ]
  comick.linkComick('Weg', { hid: 'Weg00001', title: 'Weg' })
  comick.linkComick('Solo Leveling', { hid: 'AbCd1234', title: 'Solo Leveling' })
  library.delete('AbCd1234')
  refused.add('Weg00001')
  manga.saveStands({ 'weg|chapter 1': { page: 0, total: 1, at: 1 }, 'solo leveling|chapter 1': { page: 0, total: 1, at: 1 } })
  await comick.syncComickLibrary(shelf as never, manga.readStands(), { force: true })
  const run = comick.useComick.getState().sync
  check('eine Serie, die Comick ablehnt, hält die anderen nicht auf', [run.done, run.failed, library.get('AbCd1234')?.progress], [2, ['Weg'], { number: '1' }])
  refused.clear()

  // The entry read for the pull is the one the report goes by.
  library.set('AbCd1234', { status: 1, progress: { number: '1' }, rating: null })
  comick.linkComick('Solo Leveling', { hid: 'AbCd1234', title: 'Solo Leveling' })
  manga.saveStands({ 'solo leveling|chapter 2': { page: 0, total: 1, at: 1 } })
  sent.length = 0
  await comick.syncComickLibrary([{ title: 'Solo Leveling', chapters: [{ title: 'Chapter 1' }, { title: 'Chapter 2' }] }] as never, manga.readStands(), { force: true })
  check('holen und melden: ein GET und ein PATCH', sent.map((r) => r.method), ['GET', 'PATCH'])

  // Ticked by hand: told without a reader, a folder or a round.
  sent.length = 0
  const ticked = { title: 'Solo Leveling', chapters: [{ title: 'Chapter 1' }, { title: 'Chapter 2' }, { title: 'Chapter 7' }] }
  manga.markChapters(ticked as never, ticked.chapters as never, true)
  comick.reportMarked(ticked as never)
  comick.reportMarked(ticked as never)
  await wait()
  check('„bis hier“ geht an Comick, einmal', [library.get('AbCd1234')?.progress, writes().length], [{ number: '7' }, 1])

  // A profile with its own progress reads for itself.
  manga.setStandPrefix(() => '@p1@')
  sent.length = 0
  manga.markChapters(ticked as never, [{ title: 'Chapter 9' }] as never, true)
  comick.reportMarked({ title: 'Solo Leveling', chapters: [{ title: 'Chapter 9' }] } as never)
  await comick.reportFinished('Solo Leveling', 'Chapter 9')
  await wait()
  check('ein Profil mit eigenem Stand meldet nichts', sent.length, 0)
  manga.setStandPrefix(() => '')

  const hit = (title: string) => ({ hid: title, title, year: null, country: null, cover: null })
  check('Schreibweisen: Akzente, Apostroph und „&“ trennen einen Titel nicht', [comick.pickHit('Pokemon Adventures', [hit('Pokémon Adventures')])?.title, comick.pickHit('Dont Mess Up', [hit('Don’t Mess Up')])?.title, comick.pickHit('Blood & Ash', [hit('Blood and Ash')])?.title], ['Pokémon Adventures', 'Don’t Mess Up', 'Blood and Ash'])
  check('… der genaue Name geht vor', comick.pickHit('Dont', [hit('Don’t'), hit('Dont')])?.title, 'Dont')
  check('… ein anderer Titel bleibt ein anderer', comick.pickHit('Frieren', [hit('Frieren Side Story')]), null)
}

/* -- What the app lets through ----------------------------------------------------------------------------------------- */
{
  const rules = await import('../desktop/comick-rules.mjs')
  check('die App spricht nur mit Comicks zwei Hosts, über https', ['https://comick.dev/api/auth/oauth2/token', 'https://api.comick.dev/integrations/v1/me', 'http://comick.dev/x', 'https://evil.example/x', 'https://comick.dev.evil.example/x', 'https://user:pw@comick.dev/x', 'file:///etc/passwd', 'nicht-eine-adresse'].map((a) => rules.comickAddress(a)), [true, true, false, false, false, false, false, false])
  check('die Weiterleitung ist eine https-Adresse auf …/comick.html', ['https://sondra.lizge.ch/comick.html', 'https://sondra.lizge.ch/comick.html?x=1', 'http://sondra.lizge.ch/comick.html', 'https://sondra.lizge.ch/anderes.html', 'https://u:p@sondra.lizge.ch/comick.html'].map((a) => rules.redirectBase(a)), ['https://sondra.lizge.ch/comick.html', 'https://sondra.lizge.ch/comick.html', null, null, null])
  const base = 'https://sondra.lizge.ch/comick.html'
  check('die Antwort wird aus der Adresse gelesen: Code und state', rules.readRedirect(`${base}?code=abc&state=comick.x`, base), { code: 'abc', state: 'comick.x', error: '' })
  check('… ein Fehler auch', rules.readRedirect(`${base}?error=access_denied&state=comick.x`, base), { code: '', state: 'comick.x', error: 'access_denied' })
  check('jede andere Adresse ist keine Antwort', [rules.readRedirect('https://comick.dev/login', base), rules.readRedirect('https://sondra.lizge.ch/comick.html.evil/x?code=a', base), rules.readRedirect('https://evil.example/comick.html?code=a', base)], [null, null, null])
  check('nur diese Kopfzeilen und Verben gehen mit', [[...rules.KEPT_HEADERS].sort(), [...rules.METHODS].sort()], [['accept', 'authorization', 'content-type'], ['DELETE', 'GET', 'PATCH', 'POST', 'PUT']])
}

/* -- In the Windows app: its own window and its own requests ------------------------------------------------ */
{
  comick.disconnectComick()
  const door: string[] = []
  let signin: { url: string; redirect: string } | null = null
  let answer: 'ok' | 'denied' | 'closed' | 'wrong-state' = 'ok'
  let direct = 0
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
    direct += 1
    return realFetch(...args)
  }) as typeof fetch
  ;(globalThis as Record<string, unknown>).__sondraComickTest = async (action: string, options?: Record<string, unknown>) => {
    door.push(action)
    if (action === 'signin') {
      signin = options as { url: string; redirect: string }
      const url = new URL(signin.url)
      // The stand-in checks the code against the challenge the page sent.
      tokens.challenge = url.searchParams.get('code_challenge') ?? ''
      if (answer === 'closed') return { cancelled: true }
      if (answer === 'denied') return { state: url.searchParams.get('state'), error: 'access_denied' }
      return { state: answer === 'wrong-state' ? 'comick.other' : url.searchParams.get('state'), code: 'code-1' }
    }
    if (action === 'fetch') {
      const { url, method, headers, body } = options as { url: string; method: string; headers: Record<string, string>; body?: string }
      const response = await realFetch(url, { method, headers, body })
      return { status: response.status, text: await response.text() }
    }
    return { ok: true }
  }
  const connectInApp = (mode: typeof answer) => {
    answer = mode
    return comick.connectComick()
  }
  comick.setComickClientId('app-client')
  check('in der App ist die Weiterleitung die der Website (die bei Comick eingetragene)', comick.comickRedirectUri(), 'https://sondra.lizge.ch/comick.html')
  check('in der App: abgelehnt wird gesagt', [await connectInApp('denied'), comick.useComick.getState().problem?.includes('abgelehnt')], [false, true])
  check('in der App: das geschlossene Fenster ist keine Fehlermeldung', [await connectInApp('closed'), comick.useComick.getState().problem], [false, null])
  check('in der App: eine fremde Antwort (falscher state) wird nicht genommen', [await connectInApp('wrong-state'), comick.comickConnected()], [false, false])
  signin = null
  check('in der App: die Anmeldung gelingt', [await connectInApp('ok'), comick.comickConnected()], [true, true])
  check('… mit dem Fenster der App, der Weiterleitung der Website und PKCE', [(signin as { redirect: string } | null)?.redirect, new URL((signin as { url: string } | null)?.url ?? 'x:/').searchParams.get('code_challenge_method')], ['https://sondra.lizge.ch/comick.html', 'S256'])
  check('… und der Austausch des Codes und die Anfrage nach dem Namen gingen durch die App, nie die Seite selbst', [door.filter((action) => action === 'fetch').length >= 2, direct], [true, 0])
  const before = direct
  await comick.searchComick('Frieren')
  check('eine Suche geht ebenfalls durch die App, nicht durch die Seite', [door.filter((action) => action === 'fetch').length >= 3, direct - before], [true, 0])
  delete (globalThis as Record<string, unknown>).__sondraComickTest
  globalThis.fetch = realFetch
  comick.disconnectComick()
}

/* -- 1.3.17: the whole Comick library, and copying it over ------------------------------------------------------- */
{
  const { compareTitles, copyTitles } = await import('../src/lib/comickCopy')
  const { useBooks, keepBook } = await import('../src/lib/quellenLibrary')
  const { COMICK_SOURCE } = await import('../src/lib/bookList')
  const { prefsOf, rememberLesenTitles } = await import('../src/lib/mangaSeries')
  const { nextPart } = comick

  tokens.expired = false
  popup = 'answer'
  comick.disconnectComick()
  {
    const again = comick.connectComick()
    await new Promise((resolve) => setTimeout(resolve, 5))
    tokens.challenge = opened.at(-1)!.searchParams.get('code_challenge') ?? ''
    check('für die ganze Bibliothek: wieder verbunden', await again, true)
  }

  const entry = (i: number) => ({ hid: `h${String(i).padStart(4, '0')}`, title: `Titel ${i}`, status: 1, progress: { number: String(i) }, rating: null, cover_url: `https://c.test/${i}.jpg` })
  const many = Array.from({ length: 130 }, (_, i) => entry(i + 1))
  const fetched = async (way: typeof shelf.way, entries: Record<string, unknown>[] = many) => {
    shelf.way = way
    shelf.entries = entries
    sent.length = 0
    const { titles, complete } = await comick.fetchComickLibrary()
    return [titles.length, complete, sent.length]
  }
  check('Bibliothek auf einmal: 129 Titel sind alle, eine Anfrage', await fetched('all', many.slice(0, 129)), [129, true, 1])
  check('Bibliothek klein: ein Dutzend, eine Anfrage', await fetched('all', many.slice(0, 12)), [12, true, 1])
  check('Bibliothek leer: kein Titel, kein Fehler', await fetched('all', []), [0, true, 1])
  check('… in Teilen mit Zeiger', await fetched('cursor'), [130, true, 3])
  check('… in Seiten mit Gesamtzahl', await fetched('pages'), [130, true, 3])
  check('… in Seiten, ohne ein Wort dazu', (await fetched('page')).slice(0, 2), [130, true])
  check('… mit Versatz, ohne ein Wort dazu', (await fetched('offset')).slice(0, 2), [130, true])
  check('… nur der erste Teil: Sondra sagt, dass es nicht alles sein muss', (await fetched('first')).slice(0, 2), [50, false])
  check('nur gelesen, nichts geändert', sent.every((r) => r.method === 'GET'), true)
  check('Ein „weiter“ mit fremder Adresse: genommen wird nur die Frage, nie der Ort', nextPart({ next: 'https://fremd.test/x?cursor=9' }, 1, 1), { cursor: '9' })

  const real = [
    { hid: 'So000001', title: 'Solo Leveling', status: 1, progress: { number: '110' }, rating: 9, cover_url: 'https://c.test/solo.jpg', url: 'https://comick.dev/comic/solo' },
    { hid: 'Be000001', title: 'Berserk', status: 3, progress: { number: '12.5' }, rating: null, cover_url: 'http://c.test/offen.jpg', url: 'https://fremd.test/berserk' },
    { hid: 'Na000001', title: { title: 'Nana', hid: 'Na000001' }, status: 5, progress: null, rating: null },
    { hid: 'To000001', title: 'Tower of God', status: 4, progress: { number: '7' }, rating: 6 },
    { nichts: true },
  ]
  shelf.way = 'all'
  shelf.entries = real
  const { titles } = await comick.fetchComickLibrary()
  check('Titel mit Stand, Kapitel, Sternen; nur https-Bilder und nur Comicks eigene Seite', titles.map((t) => [t.hid, t.title, t.state, t.upTo, t.stars, t.cover, t.web]), [
    ['So000001', 'Solo Leveling', 'reading', 110, 5, 'https://c.test/solo.jpg', 'https://comick.dev/comic/solo'],
    ['Be000001', 'Berserk', 'paused', 12.5, 0, null, null],
    ['Na000001', 'Nana', 'later', 0, 0, null, null],
    ['To000001', 'Tower of God', 'dropped', 7, 3, null, null],
  ])

  // Kept from a source already, one in the library, one set here by hand; none linked to Comick yet.
  comick.useComick.setState({ links: {} })
  useBooks.setState({ books: [] })
  keepBook({ id: '42', name: 'Beispiel', lang: 'en' } as never, 'Beispiel (EN)', { url: '/tower', title: 'Tower of God', thumbnail: null } as never)
  rememberLesenTitles(['Berserk'])
  setSeriesPrefs('Solo Leveling', { rating: 2, status: undefined })
  setSeriesPrefs('Berserk', { rating: undefined, status: undefined })
  setSeriesPrefs('Tower of God', { rating: undefined, status: undefined })
  const rows = compareTitles(titles)
  check('was schon hier steht, wird gesagt', rows.map((row) => row.here), ['new', 'library', 'new', 'source'])
  check('kopiert: drei neue, einer nur verknüpft', copyTitles(rows), { added: 3, updated: 0, linked: 1 })
  const books = () => useBooks.getState().books
  check('sie stehen unter „Quellen“, in Comicks Reihenfolge, keiner doppelt', books().filter((book) => book.source === COMICK_SOURCE).map((book) => [book.title, book.upTo ?? 0, book.state ?? null]), [['Solo Leveling', 110, 'reading'], ['Berserk', 12.5, 'paused'], ['Nana', 0, 'later']])
  check('… der aus einer Quelle bleibt der aus der Quelle', books().filter((book) => book.title === 'Tower of God').map((book) => book.source), ['42'])
  check('Sterne, die hier stehen, bleiben; fehlende kommen mit', [prefsOf('Solo Leveling').rating, prefsOf('Tower of God').rating], [2, 3])
  check('Pausiert und Abgebrochen kommen mit, „Am Lesen“ rät Sondra weiter selbst', [prefsOf('Berserk').status, prefsOf('Tower of God').status, prefsOf('Solo Leveling').status], ['paused', 'dropped', undefined])
  check('alle vier sind verknüpft', ['Solo Leveling', 'Berserk', 'Nana', 'Tower of God'].map((title) => comick.comickLinkOf(title)?.hid), ['So000001', 'Be000001', 'Na000001', 'To000001'])
  check('zu Comick geht dabei nichts', sent.every((r) => r.method === 'GET'), true)

  // Again, one chapter further there: brought up to date, not kept twice.
  shelf.entries = [{ ...real[0], progress: { number: '111' } }, ...real.slice(1)]
  const again = compareTitles((await comick.fetchComickLibrary()).titles)
  check('ein zweites Mal: alle bekannt', again.map((row) => row.here), ['copied', 'copied', 'copied', 'source'])
  check('… auf den neuesten Stand gebracht, nichts doppelt', [copyTitles(again), books().length, books().find((book) => book.title === 'Solo Leveling')?.upTo], [{ added: 0, updated: 3, linked: 1 }, 4, 111])
}

if (failures) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen`)
  process.exit(1)
}
console.log('\nComick-Tracking: alles in Ordnung')
process.exit(0)
