/**
 * The reader's read-only access to Drive, checked without Google: a stand-in
 * for Drive's REST API (listing with pages and shortcuts, `alt=media` with
 * `Range`, a 401 for a spent token) and a stand-in for the Windows app's
 * main process, which hands out the tokens.
 *
 *   npm run verify:drive-read
 *
 * What it must show: only names are read for the library, a chapter is read
 * with Range requests (a fraction of its bytes), a browser or a server that
 * refuses Range still gets the chapter, a spent token is replaced once, and
 * nothing but GET ever leaves for Drive.
 */

import { crc32 } from 'node:zlib'

const store = new Map<string, string>()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
}
const appCalls: { action: string; args: unknown[] }[] = []
let tokenNumber = 1
g.window = {
  sondraApp: {
    driveRead: async (action: string, ...args: unknown[]) => {
      appCalls.push({ action, args })
      if (action === 'token') {
        if (args[0] === true) tokenNumber += 1
        return { ok: true, token: `tok-${tokenNumber}`, expiresAt: Date.now() + 3_600_000 }
      }
      if (action === 'connect') return { ok: true, lasting: true }
      return { ok: true }
    },
  },
}

const { scanDriveFolder, readToken, readProblem, ReadError, listChildren, findFolders, useDriveRead, READ_IN_APP, READ_SCOPE } = await import('../src/lib/driveRead')
const { buildLibrary, openChapter } = await import('../src/lib/manga')
const { openZip } = await import('../src/lib/zipRead')

let failures = 0
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(actual)}`}`)
}

/* -- a CBZ with a few stored pages -------------------------------------------- */

function cbz(pages: { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const page of pages) {
    const name = Buffer.from(page.name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc32(page.data), 14)
    local.writeUInt32LE(page.data.length, 18)
    local.writeUInt32LE(page.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    parts.push(local, name, page.data)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt32LE(crc32(page.data), 16)
    entry.writeUInt32LE(page.data.length, 20)
    entry.writeUInt32LE(page.data.length, 24)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(offset, 42)
    central.push(entry, name)
    offset += local.length + name.length + page.data.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(pages.length, 8)
  end.writeUInt16LE(pages.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, directory, end])
}

const bigPage = Buffer.alloc(3_000_000, 7)
const chapterZip = cbz([
  { name: '001.png', data: Buffer.from('page-one') },
  { name: '002.png', data: Buffer.from('page-two') },
  { name: '003.png', data: bigPage },
])

/* -- Drive, stand-in ---------------------------------------------------------- */

const FOLDER = 'application/vnd.google-apps.folder'
interface Node {
  id: string
  name: string
  mimeType: string
  parent: string
  content?: Buffer
  shortcutTo?: string
}
const nodes: Node[] = []
const add = (node: Node) => nodes.push(node)
add({ id: 'M', name: 'Mihon', mimeType: FOLDER, parent: 'root' })
add({ id: 'dl', name: 'downloads', mimeType: FOLDER, parent: 'M' })
add({ id: 'ab', name: 'autobackup', mimeType: FOLDER, parent: 'M' })
add({ id: 'ab1', name: 'backup.tachibk', mimeType: 'application/octet-stream', parent: 'ab', content: Buffer.from('x') })
add({ id: 'src', name: 'Quelle (DE)', mimeType: FOLDER, parent: 'dl' })
add({ id: 't1', name: 'Frieren', mimeType: FOLDER, parent: 'src' })
add({ id: 'c1', name: 'Chapter 1.cbz', mimeType: 'application/vnd.comicbook+zip', parent: 't1', content: chapterZip })
add({ id: 'c2', name: 'Chapter 2_tmp', mimeType: FOLDER, parent: 't1' })
add({ id: 'c2f', name: '001.png', mimeType: 'image/png', parent: 'c2', content: Buffer.from('half') })
add({ id: 'c3', name: 'Chapter 3', mimeType: FOLDER, parent: 't1' })
add({ id: 'c3a', name: '001.png', mimeType: 'image/png', parent: 'c3', content: Buffer.from('png-a') })
add({ id: 'c3b', name: '002.png', mimeType: 'image/png', parent: 'c3', content: Buffer.from('png-b') })
add({ id: 'doc', name: 'Notizen', mimeType: 'application/vnd.google-apps.document', parent: 't1' })
// A folder reached through a shortcut, as Drive lists it.
add({ id: 'real', name: 'Echt', mimeType: FOLDER, parent: 'elsewhere' })
add({ id: 'r1', name: 'Chapter 9.cbz', mimeType: 'application/vnd.comicbook+zip', parent: 'real', content: chapterZip })
add({ id: 'sc', name: 'Verknüpfung', mimeType: 'application/vnd.google-apps.shortcut', parent: 'src', shortcutTo: 'real' })
add({ id: 't2', name: 'Solo Leveling', mimeType: FOLDER, parent: 'src' })

const requests: { method: string; url: string; range: string | null; auth: string | null }[] = []
const stand = { range: 'ok' as 'ok' | 'ignored' | 'blocked', rejectToken: '', mediaBytes: 0, listPage: 3, lists: 0, parents: true }

let cacheable = 0
globalThis.fetch = (async (input: unknown, init: RequestInit = {}) => {
  if (init.cache !== 'no-store') cacheable += 1
  const url = new URL(String(input))
  const headers = (init.headers ?? {}) as Record<string, string>
  requests.push({ method: init.method ?? 'GET', url: url.pathname + url.search, range: headers.Range ?? null, auth: headers.Authorization ?? null })
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  if (url.hostname !== 'www.googleapis.com') return json({ error: 'host' }, 500)
  if (!headers.Authorization) return json({ error: { message: 'login' } }, 401)
  if (stand.rejectToken && headers.Authorization === `Bearer ${stand.rejectToken}`) return json({ error: { message: 'expired' } }, 401)

  const media = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname)
  if (media) {
    const node = nodes.find((n) => n.id === decodeURIComponent(media[1]))
    if (!node?.content) return json({ error: { message: 'nope' } }, 404)
    const range = /^bytes=(\d+)-(\d+)$/.exec(headers.Range ?? '')
    if (range && stand.range === 'blocked') throw new TypeError('Failed to fetch')
    if (range && stand.range === 'ok') {
      const part = node.content.subarray(Number(range[1]), Number(range[2]) + 1)
      stand.mediaBytes += part.length
      return new Response(new Uint8Array(part), { status: 206 })
    }
    stand.mediaBytes += node.content.length
    return new Response(new Uint8Array(node.content), { status: 200 })
  }

  if (url.pathname === '/drive/v3/files') {
    const q = url.searchParams.get('q') ?? ''
    const parents = [...q.matchAll(/'([^']+)' in parents/g)].map((m) => m[1])
    if (parents.length > 0) {
      stand.lists += 1
      const all = nodes.filter((n) => n.parent !== undefined && parents.includes(n.parent))
      const from = Number(url.searchParams.get('pageToken') ?? 0)
      const page = all.slice(from, from + stand.listPage)
      const next = from + stand.listPage < all.length ? String(from + stand.listPage) : undefined
      return json({
        nextPageToken: next,
        files: page.map((n) => ({
          id: n.id,
          name: n.name,
          mimeType: n.mimeType,
          ...(stand.parents ? { parents: [n.parent] } : {}),
          size: n.content ? String(n.content.length) : undefined,
          ...(n.shortcutTo ? { shortcutDetails: { targetId: n.shortcutTo, targetMimeType: FOLDER } } : {}),
        })),
      })
    }
    if (/name contains 'Mihon'/.test(q)) return json({ files: nodes.filter((n) => n.name === 'Mihon').map((n) => ({ id: n.id, name: n.name })) })
    return json({ files: [] })
  }
  return json({ error: { message: 'unknown' } }, 404)
}) as typeof fetch

/* -- the checks --------------------------------------------------------------- */

check('im Programm mit eigenem Lesezugang', READ_IN_APP, true)
check('der Bereich ist „nur lesen“', READ_SCOPE, 'https://www.googleapis.com/auth/drive.readonly')
check('das Token kommt vom Hauptprozess', await readToken(), 'tok-1')

{
  const children = await listChildren('t1')
  check('Auflisten nimmt jede Seite (drei je Seite)', children.map((c) => c.name), ['Chapter 1.cbz', 'Chapter 2_tmp', 'Chapter 3'])
}
{
  stand.listPage = 2
  const sources = await listChildren('src')
  check('über zwei Seiten: nichts fehlt', sources.map((c) => c.name).sort(), ['Frieren', 'Solo Leveling', 'Verknüpfung'].sort())
  check('eine Verknüpfung auf einen Ordner ist ein Ordner mit dem Ziel als Kennung', sources.find((c) => c.name === 'Verknüpfung'), { id: 'real', name: 'Verknüpfung', folder: true, size: 0, parents: ['src'] })
  stand.listPage = 3
}
{
  const found = await findFolders(['Mihon', 'Tachiyomi'])
  check('Ordner nach Namen finden', found.map((f) => f.name), ['Mihon'])
}

stand.rejectToken = 'tok-1'
{
  appCalls.length = 0
  const children = await listChildren('t1')
  check('ein abgelehntes Token wird einmal ersetzt', children.length, 3)
  check('… über „neu holen“ im Hauptprozess, genau einmal', appCalls.filter((c) => c.args[0] === true).length, 1)
}
stand.rejectToken = ''

requests.length = 0
const root = await scanDriveFolder({ id: 'M', name: 'Mihon' })
check('der Lauf liest nur Namen — keine Datei wird geholt', requests.filter((r) => /alt=media/.test(r.url)).length, 0)
check('unfertige Ordner (_tmp) fehlen; Mihons Sicherung ist da, damit sie sich übernehmen lässt', [root.paths.some((p) => /_tmp/.test(p)), root.paths.includes('autobackup/backup.tachibk')], [false, true])
check('der Wurzelname ist der des Ordners', root.name, 'Mihon')
check(
  'alle Dateien stehen mit ihrem Pfad da',
  [...root.paths].sort(),
  [
    'autobackup/backup.tachibk',
    'downloads/Quelle (DE)/Frieren/Chapter 1.cbz',
    'downloads/Quelle (DE)/Frieren/Chapter 3/001.png',
    'downloads/Quelle (DE)/Frieren/Chapter 3/002.png',
    'downloads/Quelle (DE)/Verknüpfung/Chapter 9.cbz',
  ].sort(),
)
check('Google-Dokumente zählen nicht', root.paths.some((p) => /Notizen/.test(p)), false)
check('nur GET geht nach Drive', [...new Set(requests.map((r) => r.method))], ['GET'])
check('jede Anfrage trägt ein Token', requests.every((r) => /^Bearer tok-/.test(r.auth ?? '')), true)

const library = buildLibrary(root.paths, root.name)
check('die Sicherung gehört nicht zur Bibliothek', buildLibrary(root.paths, root.name).series.some((s) => /backup/i.test(s.title)), false)
check('die Bibliothek erkennt die Serien aus den Drive-Pfaden', library.series.map((s) => s.title).sort(), ['Frieren', 'Verknüpfung'])
const frieren = library.series.find((s) => s.title === 'Frieren')!
check('Kapitel nach Nummer: CBZ und Bilderordner', frieren.chapters.map((c) => c.title), ['Chapter 1', 'Chapter 3'])

// A chapter, read with Range: the central directory and the pages that are looked at.
requests.length = 0
stand.mediaBytes = 0
const pages = await openChapter(root, frieren.chapters[0])
check('Seiten eines CBZ aus Drive', pages.count, 3)
const first = await pages.load(0)
check('die erste Seite stimmt', Buffer.from(await first.arrayBuffer()).toString(), 'page-one')
check('dafür fliesst nur ein Bruchteil des Kapitels', stand.mediaBytes < chapterZip.length / 4, true)
check('jede Anfrage war ein Bereich', requests.filter((r) => /alt=media/.test(r.url)).every((r) => r.range !== null), true)

// A server that answers with the whole file: read once, then served from memory.
stand.range = 'ignored'
requests.length = 0
const whole = await openChapter(await scanDriveFolder({ id: 'M', name: 'Mihon' }), frieren.chapters[0])
requests.length = 0
await whole.load(0)
await whole.load(1)
check('ohne Range: die Datei wird einmal geholt, nicht für jede Seite', requests.filter((r) => /alt=media/.test(r.url)).length <= 1, true)
check('… und die Seite stimmt', Buffer.from(await (await whole.load(1)).arrayBuffer()).toString(), 'page-two')

// A browser that refuses the Range header across origins.
stand.range = 'blocked'
const blocked = await openChapter(await scanDriveFolder({ id: 'M', name: 'Mihon' }), frieren.chapters[0])
check('Range gesperrt: das Kapitel wird trotzdem gelesen', Buffer.from(await (await blocked.load(0)).arrayBuffer()).toString(), 'page-one')
stand.range = 'ok'

// A page image is read whole.
const png = await root.blob('downloads/Quelle (DE)/Frieren/Chapter 3/002.png')
check('ein Bild ganz', Buffer.from(await png.arrayBuffer()).toString(), 'png-b')

// Zip over the Drive source works directly, too.
const zip = await openZip(await root.byteSource('downloads/Quelle (DE)/Frieren/Chapter 1.cbz'))
check('openZip über die Drive-Quelle', zip.entries.map((e) => e.name), ['001.png', '002.png', '003.png'])

// What goes wrong is said in a sentence.
check('ein Satz für einen Fehler', readProblem(new ReadError('scope')).includes('Häkchen'), true)
check('die Drive-API ist nicht aktiviert: genannt', await (async () => {
  const saved = globalThis.fetch
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: 'Google Drive API has not been used in project 1 before or it is disabled.', errors: [{ reason: 'accessNotConfigured' }] } }), { status: 403 })) as typeof fetch
  try {
    await listChildren('x')
    return 'kein Fehler'
  } catch (error) {
    return readProblem(error).includes('nicht aktiviert')
  } finally {
    globalThis.fetch = saved
  }
})(), true)
check('ein Ordner, den es nicht gibt: 404 heisst „fehlt“', await (async () => {
  const saved = globalThis.fetch
  globalThis.fetch = (async () => new Response('{}', { status: 404 })) as typeof fetch
  try {
    await listChildren('x')
    return 'kein Fehler'
  } catch (error) {
    return error instanceof ReadError ? error.code : 'anderer Fehler'
  } finally {
    globalThis.fetch = saved
  }
})(), 'missing')

useDriveRead.setState({ connected: false })

check('Lesezugang: keine Antwort darf in den lesbaren Zwischenspeicher des Browsers', cacheable, 0)

if (failures) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen`)
  process.exit(1)
}
console.log('\nLesezugang zu Drive: alles in Ordnung')
