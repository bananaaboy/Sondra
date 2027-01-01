/**
 * The reader's parts, checked without a browser: reading a ZIP at random
 * (stored and deflated, Zip64, a data descriptor, names in UTF-8 and CP437,
 * what it refuses), the library in what Mihon writes, the pages of a chapter
 * and the place one stopped at.
 *
 *   npm run verify:reader
 */

import { deflateRawSync } from 'node:zlib'
import { keptPath, mihonDrivePaths } from '../src/lib/mihonPaths'

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
}

import {
  buildLibrary,
  certainNumber,
  chapterNumber,
  chapterTitle,
  isFinished,
  mangaFromFileList,
  naturalCompare,
  nextChapter,
  openChapter,
  readRemovedStands,
  readStands,
  foldPlaces,
  savePlace,
  saveStand,
  saveStands,
  markChapters,
  markMany,
  unreadCount,
  chapterLabel,
  seriesKey,
  STANDS_KEPT,
  standKey,
  type Chapter,
} from '../src/lib/manga'
import { beginReading } from '../src/lib/readingNow'
import { getLesen, setLesen } from '../src/lib/lesenStore'
import { splitNew, weekStart, type NewChapter } from '../src/lib/newChapters'
import { displayName, parseTags, prefsOf, readerFor, setSeriesPrefs, setSeriesReader, statusFor } from '../src/lib/mangaSeries'
import { exportBackup, importBackup, readingLog, readingStats } from '../src/lib/mangaLog'
import { blobSource, openZip, ZipError, type ByteSource } from '../src/lib/zipRead'

let failures = 0
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(actual)}`}`)
}

/* -- A ZIP builder, for fixtures ------------------------------------------------- */

interface Part {
  name: Buffer
  data: Buffer
  deflate?: boolean
  utf8?: boolean
  descriptor?: boolean
  encrypted?: boolean
  method?: number
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let k = 0; k < 8; k += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

function buildZip(parts: Part[], { zip64 = false, comment = '' }: { zip64?: boolean; comment?: string } = {}): Buffer {
  const chunks: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const part of parts) {
    const method = part.method ?? (part.deflate ? 8 : 0)
    const body = method === 8 ? deflateRawSync(part.data) : part.data
    const flags = (part.utf8 ? 0x800 : 0) | (part.descriptor ? 0x8 : 0) | (part.encrypted ? 0x1 : 0)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(method, 8)
    // With a data descriptor the local header holds zeros; only the central directory knows.
    if (!part.descriptor) {
      local.writeUInt32LE(crc32(part.data), 14)
      local.writeUInt32LE(body.length, 18)
      local.writeUInt32LE(part.data.length, 22)
    }
    local.writeUInt16LE(part.name.length, 26)
    // An extra field in the local header only: the local lengths may differ from the directory's.
    const localExtra = Buffer.from([0x55, 0x54, 0x01, 0x00, 0x00])
    local.writeUInt16LE(localExtra.length, 28)
    chunks.push(local, part.name, localExtra, body)

    const extra = zip64
      ? (() => {
          const field = Buffer.alloc(4 + 24)
          field.writeUInt16LE(0x0001, 0)
          field.writeUInt16LE(24, 2)
          field.writeBigUInt64LE(BigInt(part.data.length), 4)
          field.writeBigUInt64LE(BigInt(body.length), 12)
          field.writeBigUInt64LE(BigInt(offset), 20)
          return field
        })()
      : Buffer.alloc(0)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt16LE(flags, 8)
    entry.writeUInt16LE(method, 10)
    entry.writeUInt32LE(crc32(part.data), 16)
    entry.writeUInt32LE(zip64 ? 0xffffffff : body.length, 20)
    entry.writeUInt32LE(zip64 ? 0xffffffff : part.data.length, 24)
    entry.writeUInt16LE(part.name.length, 28)
    entry.writeUInt16LE(extra.length, 30)
    entry.writeUInt32LE(zip64 ? 0xffffffff : offset, 42)
    central.push(entry, part.name, extra)
    offset += local.length + part.name.length + localExtra.length + body.length
  }
  const directory = Buffer.concat(central)
  const tail: Buffer[] = [...chunks, directory]
  const directoryAt = offset
  if (zip64) {
    const record = Buffer.alloc(56)
    record.writeUInt32LE(0x06064b50, 0)
    record.writeBigUInt64LE(44n, 4)
    record.writeBigUInt64LE(BigInt(parts.length), 24)
    record.writeBigUInt64LE(BigInt(parts.length), 32)
    record.writeBigUInt64LE(BigInt(directory.length), 40)
    record.writeBigUInt64LE(BigInt(directoryAt), 48)
    const locator = Buffer.alloc(20)
    locator.writeUInt32LE(0x07064b50, 0)
    locator.writeBigUInt64LE(BigInt(directoryAt + directory.length), 8)
    locator.writeUInt32LE(1, 16)
    tail.push(record, locator)
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(zip64 ? 0xffff : parts.length, 8)
  end.writeUInt16LE(zip64 ? 0xffff : parts.length, 10)
  end.writeUInt32LE(zip64 ? 0xffffffff : directory.length, 12)
  end.writeUInt32LE(zip64 ? 0xffffffff : directoryAt, 16)
  end.writeUInt16LE(Buffer.byteLength(comment), 20)
  tail.push(end, Buffer.from(comment))
  return Buffer.concat(tail)
}

const text = (value: string) => Buffer.from(value, 'utf8')
const page = (n: number) => Buffer.from(`page-${n}-`.repeat(200))
const asSource = (buffer: Buffer): ByteSource => blobSource(new Blob([buffer as unknown as Uint8Array<ArrayBuffer>]))
const decode = (bytes: Uint8Array) => Buffer.from(bytes).toString('utf8')

/* -- Reading a ZIP ----------------------------------------------------------------- */

{
  const zip = await openZip(asSource(buildZip([{ name: text('1.jpg'), data: page(1) }, { name: text('2.jpg'), data: page(2), deflate: true }])))
  check('ZIP: zwei Einträge, gespeichert und gepackt', zip.entries.map((e) => `${e.name}:${e.method}`), ['1.jpg:0', '2.jpg:8'])
  check('ZIP: gespeicherter Eintrag', decode(await zip.read(zip.entries[0])), page(1).toString())
  check('ZIP: gepackter Eintrag', decode(await zip.read(zip.entries[1])), page(2).toString())
  check('ZIP: die Grössen kommen aus dem Verzeichnis', [zip.entries[1].size, zip.entries[1].compressed < zip.entries[1].size], [page(2).length, true])
}
{
  const zip = await openZip(asSource(buildZip([{ name: text('a.png'), data: page(3), deflate: true, descriptor: true }])))
  check('ZIP: Datenbeschreiber (die lokale Kopfzeile hat Nullen)', decode(await zip.read(zip.entries[0])), page(3).toString())
}
{
  const zip = await openZip(asSource(buildZip([{ name: text('Kapitel 1 – Größe/001.jpg'), data: page(4), utf8: true }, { name: Buffer.from([0x81, 0x2e, 0x6a, 0x70, 0x67]), data: page(5) }])))
  check('ZIP: Namen in UTF-8', zip.entries[0].name, 'Kapitel 1 – Größe/001.jpg')
  check('ZIP: Namen in CP437 (0x81 ist ü)', zip.entries[1].name, 'ü.jpg')
}
{
  const zip = await openZip(asSource(buildZip([{ name: text('x.jpg'), data: page(6), deflate: true }, { name: text('y.jpg'), data: page(7) }], { zip64: true })))
  check('ZIP: Zip64 (Verzeichnis, Grössen und Lage aus den langen Feldern)', [zip.entries.length, decode(await zip.read(zip.entries[0])) === page(6).toString(), decode(await zip.read(zip.entries[1])) === page(7).toString()], [2, true, true])
}
{
  const zip = await openZip(asSource(buildZip([{ name: text('z.jpg'), data: page(8) }], { comment: 'x'.repeat(40_000) })))
  check('ZIP: ein langer Kommentar am Ende', zip.entries.length, 1)
}
{
  const zip = await openZip(asSource(buildZip([{ name: text('d/'), data: Buffer.alloc(0) }, { name: text('d/1.jpg'), data: page(9) }])))
  check('ZIP: Ordner-Einträge sind Ordner', zip.entries.map((e) => e.directory), [true, false])
}
const code = async (run: () => Promise<unknown>) => run().then(() => 'ok', (error) => (error instanceof ZipError ? error.code : String(error)))
check('ZIP: eine Textdatei ist keins', await code(() => openZip(asSource(Buffer.from('das ist kein archiv, nur text. '.repeat(10))))), 'not-zip')
check('ZIP: zu kurz', await code(() => openZip(asSource(Buffer.from('PK')))), 'not-zip')
{
  const zip = await openZip(asSource(buildZip([{ name: text('e.jpg'), data: page(1), encrypted: true }, { name: text('m.jpg'), data: page(1), method: 14 }])))
  check('ZIP: mit Passwort — ein Satz, kein Absturz', await code(() => zip.read(zip.entries[0])), 'encrypted')
  check('ZIP: eine andere Packart — ein Satz', await code(() => zip.read(zip.entries[1])), 'method')
}
{
  const broken = buildZip([{ name: text('a.jpg'), data: page(1), deflate: true }])
  check('ZIP: abgeschnitten (kein Ende)', await code(() => openZip(asSource(broken.subarray(0, broken.length - 10)))), 'not-zip')
  const corrupt = Buffer.from(broken)
  corrupt.fill(0xee, 40, 60)
  const zip = await openZip(asSource(corrupt))
  check('ZIP: beschädigte Daten — ein Satz', await code(() => zip.read(zip.entries[0])), 'corrupt')
}
{
  let reads = 0
  const counting: ByteSource = { size: 0, read: async () => new Uint8Array() }
  const big = buildZip(Array.from({ length: 60 }, (_, i) => ({ name: text(`${i}.jpg`), data: Buffer.alloc(20_000, i), deflate: false })))
  const source = asSource(big)
  Object.assign(counting, { size: source.size, read: async (a: number, b: number) => { reads += b - a; return source.read(a, b) } })
  const zip = await openZip(counting)
  await zip.read(zip.entries[30])
  check('ZIP: ein Archiv von 1,2 MB, eine Seite gelesen — nur ein Bruchteil geholt', reads < big.length / 5, true)
}

/* -- Names and numbers ----------------------------------------------------------------- */

check('Nummer: Chapter 12', chapterNumber('Chapter 12'), 12)
check('Nummer: Ch. 12.5 - Titel', chapterNumber('Ch. 12.5 - Titel'), 12.5)
check('Nummer: Kapitel 003', chapterNumber('Kapitel 003'), 3)
check('Nummer: Band 2', chapterNumber('Band 2'), 2)
check('Nummer: nur die letzte Zahl', chapterNumber('Berserk 41'), 41)
check('Nummer: keine', chapterNumber('Prolog'), null)
// 1.3.15: a number out of the title is not the chapter's.
check('Nummer: vorn mit Strich oder Punkt gilt vor einer Zahl im Titel', [chapterNumber('005 - The 100 Girls'), chapterNumber('12. Der 3. Tag'), chapterNumber('007 – Folge der 2')], [5, 12, 7])
check('Nummer: „012v2“ ist die zweite Fassung von Kapitel 12', [chapterNumber('012v2.cbz'), chapterNumber('c012v3')], [12, 12])
check('Nummer: ein Titel, der mit einer Zahl beginnt, zählt nicht mit', buildLibrary(['86/86 - 12.cbz', '86/86 - 13.cbz', '7 Seeds/7 Seeds 041.cbz', '100/1001.cbz']).series.map((one) => [one.title, one.chapters.map((chapter) => chapter.number)]), [['7 Seeds', [41]], ['86', [12, 13]], ['100', [1001]]])
check('Nummer aus dem Schlüssel: nur wo sie sicher ist', [certainNumber('chapter 12 5'), certainNumber('005 the 100 girls'), certainNumber('41'), certainNumber('band 3'), certainNumber('prolog')], [12, null, 41, null, null])
check('Titel: Mihons Scanlator-Vorsatz fällt weg', chapterTitle('Asura Scans_Chapter 12'), 'Chapter 12')
check('Titel: .cbz fällt weg', chapterTitle('Chapter 3.cbz'), 'Chapter 3')
check('Titel: ein Unterstrich ohne Zahl bleibt', chapterTitle('Ohne_Zahl'), 'Ohne_Zahl')
check('natürlich: 2 vor 10', ['10', '2', '1'].sort(naturalCompare), ['1', '2', '10'])

/* -- What a file is, by its first bytes ---------------------------------------------------------------- */
{
  const { sniffArchive } = await import('../src/lib/comicFormats')
  const { blobSource } = await import('../src/lib/zipRead')
  const sniff = (bytes: number[]) => sniffArchive(blobSource(new Blob([Uint8Array.from(bytes)])))
  check('Dateikennung: ZIP', await sniff([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]), 'zip')
  check('Dateikennung: leeres ZIP', await sniff([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0]), 'zip')
  check('Dateikennung: RAR 4 und 5', [await sniff([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00]), await sniff([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00])], ['rar', 'rar'])
  check('Dateikennung: PDF', await sniff([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]), 'pdf')
  check('Dateikennung: alles andere, auch eine leere Datei', [await sniff([1, 2, 3, 4]), await sniff([])], ['unknown', 'unknown'])
}

/* -- The library ------------------------------------------------------------------------ */

const mihon = [
  'downloads/MangaDex/Berserk/Chapter 1/001.jpg',
  'downloads/MangaDex/Berserk/Chapter 1/002.jpg',
  'downloads/MangaDex/Berserk/Chapter 10/001.jpg',
  'downloads/MangaDex/Berserk/Chapter 2/001.jpg',
  'downloads/MangaDex/Berserk/Chapter 2.5/001.jpg',
  'downloads/MangaDex/Berserk/Chapter 3_tmp/001.jpg',
  'downloads/Asura/Solo Leveling/Asura Scans_Chapter 11.cbz',
  'downloads/Asura/Solo Leveling/Asura Scans_Chapter 2.cbz',
  'downloads/Asura/Solo Leveling/.nomedia',
  'local/Eigener Manga/cover.jpg',
  'local/Eigener Manga/Kapitel 1.cbz',
  'local/Eigener Manga/Kapitel 2/1.png',
  'local/Eigener Manga/Kapitel 2/2.png',
  'local/Ordner Only/cover.jpg',
  'local/Ordner Only/Chapter 1/1.jpg',
  'autobackup/mihon_2026-11-29.tachibk.gz',
  'autobackup/x/1.jpg',
  'local/Alt/Band 1.cbr',
  'local/Alt/Buch.pdf',
  'local/Alt/Band 2.rar',
  'local/Alt/Notizen.cb7',
  'local/Alt/Rest.7z',
  'losesVolume.cbz',
  '__MACOSX/downloads/MangaDex/Berserk/Chapter 1/._001.jpg',
]
const lib = buildLibrary(mihon, 'Mihon')
const byTitle = Object.fromEntries(lib.series.map((s) => [s.title, s]))
check('Bibliothek: die Serien, sortiert', lib.series.map((s) => s.title), ['Alt', 'Berserk', 'Eigener Manga', 'Mihon', 'Ordner Only', 'Solo Leveling'])
check('Bibliothek: die Quelle aus „downloads“', [byTitle['Berserk'].source, byTitle['Solo Leveling'].source, byTitle['Eigener Manga'].source], ['MangaDex', 'Asura', ''])
check('Bibliothek: Bilderordner als Kapitel, natürlich sortiert, 2.5 zwischen 2 und 10', byTitle['Berserk'].chapters.map((c) => c.title), ['Chapter 1', 'Chapter 2', 'Chapter 2.5', 'Chapter 10'])
check('Bibliothek: unfertiger Download (_tmp) fehlt', byTitle['Berserk'].chapters.some((c) => /3/.test(c.title) && !/10|2\.5/.test(c.title)), false)
check('Bibliothek: CBZ als Kapitel, ohne Scanlator-Vorsatz, 2 vor 11', byTitle['Solo Leveling'].chapters.map((c) => `${c.title}:${c.type}`), ['Chapter 2:cbz', 'Chapter 11:cbz'])
check('Bibliothek: cover.jpg neben den Kapiteln ist das Titelbild, kein Kapitel', [byTitle['Eigener Manga'].cover, byTitle['Eigener Manga'].chapters.map((c) => c.title)], ['local/Eigener Manga/cover.jpg', ['Kapitel 1', 'Kapitel 2']])
check('Bibliothek: Titelbild neben Bilderordnern', [byTitle['Ordner Only'].cover, byTitle['Ordner Only'].chapters.length], ['local/Ordner Only/cover.jpg', 1])
check('Bibliothek: Mihons Sicherungen sind keine Bibliothek', lib.series.some((s) => /autobackup|tachibk|^x$/.test(s.dir)), false)
check('Bibliothek: .nomedia und __MACOSX zählen nicht', lib.series.some((s) => s.dir.includes('MACOSX')), false)
check('Bibliothek: eine lose Datei oben gehört dem Ordner, der gewählt wurde', byTitle['Mihon'].chapters.map((c) => c.title), ['losesVolume'])
check('Bibliothek: .cbr, .rar und .pdf sind Kapitel, nach ihrem Format benannt', byTitle['Alt'].chapters.map((c) => `${c.title}:${c.type}`), ['Band 1:cbr', 'Band 2:cbr', 'Buch:pdf'])
check('Bibliothek: was Sondra nicht liest (.cb7, .7z), wird gezählt', lib.unsupported, 2)
check('Bibliothek: leer ist leer', buildLibrary([]), { series: [], unsupported: 0 })
check('Bibliothek: nur Fremdes ist keine Serie', buildLibrary(['notiz.txt', 'a/b/c.mp4']).series.length, 0)
{
  const inside = buildLibrary(['Berserk/Chapter 1/1.jpg', 'Berserk/Chapter 2/1.jpg'], 'Manga')
  check('Bibliothek: ein einzelner Serienordner gewählt', [inside.series.length, inside.series[0].title], [1, 'Berserk'])
  const direct = buildLibrary(['Chapter 1/1.jpg', 'Chapter 2/1.jpg'], 'Meine Serie')
  check('Bibliothek: der Serienordner selbst gewählt — er trägt den Titel', [direct.series[0].title, direct.series[0].chapters.length], ['Meine Serie', 2])
}

/* -- The pages ------------------------------------------------------------------------------ */

{
  const cbz = buildZip([
    { name: text('10.jpg'), data: page(10), deflate: true },
    { name: text('2.jpg'), data: page(2) },
    { name: text('1.jpg'), data: page(1), deflate: true },
    { name: text('__MACOSX/._1.jpg'), data: Buffer.from('x') },
    { name: text('ComicInfo.xml'), data: text('<ComicInfo/>') },
    { name: text('Thumbs.db'), data: Buffer.from('x') },
  ])
  const files = [
    new File([cbz as unknown as Uint8Array<ArrayBuffer>], 'Kapitel 1.cbz'),
    new File([page(21) as unknown as Uint8Array<ArrayBuffer>], '2.png'),
    new File([page(20) as unknown as Uint8Array<ArrayBuffer>], '10.png'),
    new File([page(19) as unknown as Uint8Array<ArrayBuffer>], '1.png'),
    new File([text('x')], 'notiz.txt'),
  ]
  const named = files.map((file, index) => Object.assign(file, { webkitRelativePath: index === 0 ? 'Serie/Kapitel 1.cbz' : `Serie/Kapitel 2/${file.name}` }))
  const root = mangaFromFileList(named)
  const library = buildLibrary(root.paths, root.name)
  const chapters = library.series[0].chapters
  const cbzPages = await openChapter(root, chapters.find((c) => c.type === 'cbz') as Chapter)
  check('Seiten: aus dem CBZ, natürlich sortiert, ohne Fremdes', cbzPages.count, 3)
  check('Seiten: die Reihenfolge 1, 2, 10', [decode(new Uint8Array(await (await cbzPages.load(0)).arrayBuffer())) === page(1).toString(), decode(new Uint8Array(await (await cbzPages.load(1)).arrayBuffer())) === page(2).toString(), decode(new Uint8Array(await (await cbzPages.load(2)).arrayBuffer())) === page(10).toString()], [true, true, true])
  check('Seiten: der Medientyp stimmt', (await cbzPages.load(0)).type, 'image/jpeg')
  const folderPages = await openChapter(root, chapters.find((c) => c.type === 'folder') as Chapter)
  check('Seiten: aus einem Bilderordner, natürlich sortiert', [folderPages.count, decode(new Uint8Array(await (await folderPages.load(2)).arrayBuffer())) === page(20).toString()], [3, true])
}

/* -- Where one stopped -------------------------------------------------------------------------- */

check('Stand: derselbe Schlüssel, egal woher die Datei kommt', standKey('Solo  Leveling', 'Chapter 11'), standKey('solo leveling', 'chapter 11'))
check('Stand: andere Kapitel, anderer Schlüssel', standKey('A', 'Chapter 1') === standKey('A', 'Chapter 2'), false)
const berserk = byTitle['Berserk']
check('Weitermachen: ohne Stand das erste Kapitel', nextChapter(berserk, {})?.title, 'Chapter 1')
saveStand(standKey('Berserk', 'Chapter 1'), { page: 1, total: 2, at: 10 })
check('Stand: bis zur letzten Seite gelesen heisst fertig', isFinished(readStands()[standKey('Berserk', 'Chapter 1')]), true)
check('Weitermachen: das erste, das nicht fertig ist', nextChapter(berserk, readStands())?.title, 'Chapter 2')
saveStand(standKey('Berserk', 'Chapter 2.5'), { page: 3, total: 20, at: 30 })
check('Weitermachen: ein angefangenes Kapitel geht vor', nextChapter(berserk, readStands())?.title, 'Chapter 2.5')
check('Stand: mittendrin ist nicht fertig', isFinished(readStands()[standKey('Berserk', 'Chapter 2.5')]), false)
saveStands(Object.fromEntries(Array.from({ length: STANDS_KEPT + 100 }, (_, i) => [`k${i}`, { page: 0, total: 1, at: 100 + i }])))
check('Stand: höchstens so viele werden behalten, die neuesten', [Object.keys(readStands()).length, `k${STANDS_KEPT + 99}` in readStands(), 'k0' in readStands()], [STANDS_KEPT, true, false])


// 1.3.15: a shelf far larger than the 5 000 places kept until then. A chapter ticked by hand carries the oldest date,
// was cut off as it was written, and stood there unread: „bis hier“ and „als gelesen markieren“ did nothing.
{
  const reset = () => {
    setLesen('sondra:lesen:stand', '{}')
    setLesen('sondra:lesen:entfernt', '{}')
  }
  reset()
  saveStands(Object.fromEntries(Array.from({ length: 12_000 }, (_, i) => [standKey(`Serie ${i % 60}`, `Chapter ${i}`), { page: 9, total: 10, at: 1_000_000 + i }])))
  const manga = { title: 'Neu hier', chapters: Array.from({ length: 200 }, (_, i) => ({ title: `Chapter ${i + 1}` })) }
  const finished = () => manga.chapters.filter((chapter) => isFinished(readStands()[standKey(manga.title, chapter.title)])).length
  const upTo = markChapters(manga, manga.chapters.slice(0, 120), true)
  check('grosse Bibliothek: „bis hier“ markiert alle 120 Kapitel', [upTo.count, finished(), Object.keys(readStands()).length], [120, 120, 12_120])
  check('… ein einzelnes Kapitel auch', [markChapters(manga, [manga.chapters[150]], true).count, finished()], [1, 121])
  check('… und noch einmal ist nichts zu tun', markChapters(manga, manga.chapters.slice(0, 120), true).count, 0)
  upTo.undo()
  check('„Rückgängig“: nur das eine bleibt', finished(), 1)
  saveStand(standKey(manga.title, 'Chapter 3'), { page: 4, total: 20, at: 5_000 })
  const all = markChapters(manga, manga.chapters, true)
  all.undo()
  check('„Rückgängig“ gibt eine angefangene Seite zurück', [readStands()[standKey(manga.title, 'Chapter 3')]?.page, finished()], [4, 1])

  // As written on the device: by series, and read back the same — also beside lines of an older version.
  const text = getLesen('sondra:lesen:stand') ?? ''
  const before = readStands()
  check('viele Stände stehen je Serie da, knapp', [text.startsWith('{"v":2'), text.length < 700_000], [true, true])
  setLesen('sondra:lesen:stand', `${text} `)
  check('… und kommen genau so zurück', JSON.stringify(Object.entries(readStands()).sort()) === JSON.stringify(Object.entries(before).sort()), true)
  setLesen('sondra:lesen:stand', `${text.slice(0, -1)},"alt|chapter 1":{"page":2,"total":9,"at":77}}`)
  check('… auch mit Zeilen einer älteren Fassung daneben', [readStands()['alt|chapter 1']?.page, Object.keys(readStands()).length], [2, Object.keys(before).length + 1])

  // The two series at once, written once.
  reset()
  const both = markMany([manga, { title: 'Zweite', chapters: [{ title: 'Chapter 1' }] }], true)
  check('mehrere Serien auf einmal', [both.count, isFinished(readStands()[standKey('Zweite', 'Chapter 1')])], [201, true])
  markChapters(manga, manga.chapters.slice(0, 10), false)
  check('ungelesen: zehn weg, je mit einem Vermerk', [finished(), Object.keys(readRemovedStands()).length], [190, 10])
  reset()
}

// 1.3.19: the open reader notes its place in a line of its own — the long list is one value, and writing it at every
// page stood in the way of the scroll. It joins the list when the reader is closed.
{
  setLesen('sondra:lesen:stand', '{}')
  setLesen('sondra:lesen:entfernt', '{}')
  saveStands(Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [standKey('Lang', `Chapter ${i}`), { page: 9, total: 10, at: 1_000 + i }])))
  const list = getLesen('sondra:lesen:stand')
  const key = standKey('Lang', 'Chapter 5000')
  const closed = beginReading()
  for (let page = 0; page < 9; page += 1) savePlace(key, { page, total: 10, at: 9_000_000 + page })
  check('beim Lesen: die lange Liste wird nicht angefasst', getLesen('sondra:lesen:stand') === list, true)
  check('… die Stelle gilt trotzdem sofort', [readStands()[key]?.page, Object.keys(readStands()).length], [8, 3001])
  check('… und readStands bleibt dasselbe, bis sich etwas ändert', readStands() === readStands(), true)
  check('… sie steht allein in ihrer Zeile', Object.keys(JSON.parse(store.get('sondra:lesen:hier') ?? '{}')), [key])
  // Something else is ticked while the reader is open (another window of the app, a chapter list): both stand.
  saveStand(standKey('Lang', 'Chapter 5001'), { page: 0, total: 1, at: 1 })
  check('eine andere Änderung nimmt sie in die Liste mit', [readStands()[key]?.page, store.has('sondra:lesen:hier'), (getLesen('sondra:lesen:stand') ?? '').includes('5001')], [8, false, true])
  savePlace(key, { page: 9, total: 10, at: 9_000_100 })
  closed()
  await new Promise((done) => setTimeout(done, 900))
  check('geschlossen: in der Liste, die eigene Zeile ist weg', [store.has('sondra:lesen:hier'), readStands()[key]?.page, isFinished(readStands()[key])], [false, 9, true])
  // Made unread on another device a moment ago: what is read here now is the later word.
  setLesen('sondra:lesen:entfernt', JSON.stringify({ [key]: Date.now() + 60_000 }))
  savePlace(key, { page: 2, total: 10, at: 9_000_200 })
  foldPlaces()
  check('was hier gelesen wird, schlägt eine Entfernung von vorher', (readStands()[key]?.mt ?? 0) > readRemovedStands()[key], true)
  savePlace(key, { page: 3, total: 10, at: 9_000_300 })
  markChapters({ title: 'Lang' }, [{ title: 'Chapter 5000' }], false)
  check('als ungelesen markiert: auch die offene Stelle geht', [key in readStands(), store.has('sondra:lesen:hier')], [false, false])
  setLesen('sondra:lesen:stand', '{}')
  setLesen('sondra:lesen:entfernt', '{}')
}

// Downloaded chapters: one path form for the app's list, /__app/mihon/ and „Sondra/Lesen“ in Drive.
check('Pfad der App: bleibt wie er ist', keptPath('downloads/MangaDex (EN)/Titel/Ch. 1.cbz'), 'downloads/MangaDex (EN)/Titel/Ch. 1.cbz')
check('Pfad ohne downloads/ (Nachbau vor 4.12.2026): bekommt es einmal', keptPath('MangaDex (EN)/Titel/Ch. 1.cbz'), 'downloads/MangaDex (EN)/Titel/Ch. 1.cbz')
const inDrive = mihonDrivePaths([
  { path: 'downloads/downloads/Q (EN)/Titel/Ch. 1.cbz', id: 'alt-1' },
  { path: 'downloads/downloads/Q (EN)/Titel/Ch. 2.cbz', id: 'alt-2' },
  { path: 'downloads/Q (EN)/Titel/Ch. 2.cbz', id: 'neu-2' },
  { path: 'downloads/Q (EN)/Titel/Ch. 3.cbz', id: 'neu-3' },
])
check('Drive: downloads/downloads/ zählt als downloads/, die richtige Ablage gewinnt', [...inDrive].map(([path, file]) => `${path}=${file.id}`).sort(), [
  'downloads/Q (EN)/Titel/Ch. 1.cbz=alt-1',
  'downloads/Q (EN)/Titel/Ch. 2.cbz=neu-2',
  'downloads/Q (EN)/Titel/Ch. 3.cbz=neu-3',
])
check('Drive: ein Titel aus beiden Ordnern ist eine Serie', buildLibrary([...inDrive.keys()]).series.map((serie) => [serie.title, serie.chapters.length]), [['Titel', 3]])

/* -- „Neue Kapitel“ (1.3.4): new is this week, not read, not downloaded; downloaded is „neu geladen“ ------------ */
{
  // Thursday, 17 Dec 2026, 15:00 local: the week began Monday the 14th.
  const now = new Date(2026, 11, 17, 15).getTime()
  check('Die Woche beginnt am Montag um 0 Uhr', new Date(weekStart(now)).toString(), new Date(2026, 11, 14).toString())
  check('Am Sonntag gehört der Tag noch zur Woche, die am Montag begann', new Date(weekStart(new Date(2026, 11, 20, 23).getTime())).getDate(), 14)
  const entry = (key: string, extra: Partial<NewChapter>): NewChapter => ({ key: standKey('S', key), series: 'S', chapter: key, number: 1, at: now, ...extra })
  const book = { source: 'q', url: '/m', thumbnail: null, chapter: '/c' }
  const list = [
    entry('frisch', { book, date: new Date(2026, 11, 15).getTime() }),
    entry('alt', { book, date: new Date(2026, 11, 10).getTime() }),
    entry('geladen', {}),
    entry('schlange', { book, queued: true, date: new Date(2026, 11, 1).getTime() }),
    entry('gelesen', { book, date: new Date(2026, 11, 16).getTime() }),
    entry('alt-geladen', { at: new Date(2026, 11, 2).getTime() }),
  ]
  const stands = { [standKey('S', 'gelesen')]: { page: 9, total: 10, at: now } } as unknown as Parameters<typeof splitNew>[1]
  const split = splitNew(list, stands, (item) => !item.book || Boolean(item.queued), now)
  check('Neu: diese Woche erschienen, weder gelesen noch geladen', split.fresh.map((item) => item.chapter), ['frisch'])
  check('Neu geladen: diese Woche geladen (auch was in der Schlange ist), ungelesen', split.loaded.map((item) => item.chapter), ['geladen', 'schlange'])
  check('Vor dieser Woche: erschienen oder geladen davor; Gelesenes nirgends', split.older.map((item) => item.chapter), ['alt', 'alt-geladen'])
}

if (failures > 0) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('\nAlles in Ordnung.')
