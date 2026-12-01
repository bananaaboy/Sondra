/**
 * Mihon's backup, read without Mihon: a protobuf message is built here the
 * way Mihon's `Backup` / `BackupManga` / `BackupChapter` describe it, packed
 * with gzip, and taken into the reader's places. What a real backup looks like
 * could not be checked — only that this reader follows the layout it
 * documents, skips what it does not know, and refuses what is not a backup.
 *
 *   npm run verify:mihon
 */

import { gzipSync } from 'node:zlib'

import { backupPaths, BackupError, parseBackup, standsFromBackup } from '../src/lib/mihonBackup'
import { buildLibrary } from '../src/lib/manga'

let failures = 0
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(actual)}`}`)
}

/* -- a protobuf writer ------------------------------------------------------------------------------------ */
const varint = (n: number): number[] => {
  const out: number[] = []
  let v = n
  while (v >= 0x80) (out.push((v % 0x80) | 0x80), (v = Math.floor(v / 0x80)))
  out.push(v)
  return out
}
const key = (field: number, wire: number) => varint(field * 8 + wire)
const num = (field: number, n: number) => [...key(field, 0), ...varint(n)]
const str = (field: number, s: string) => {
  const bytes = [...Buffer.from(s)]
  return [...key(field, 2), ...varint(bytes.length), ...bytes]
}
const msg = (field: number, inner: number[]) => [...key(field, 2), ...varint(inner.length), ...inner]
const float = (field: number, f: number) => {
  const b = Buffer.alloc(4)
  b.writeFloatLE(f)
  return [...key(field, 5), ...b]
}
const chapter = (name: string, number: number, read: boolean, lastPage = 0) => msg(16, [...str(1, `/c/${name}`), ...str(2, name), ...str(3, 'Gruppe'), ...num(4, read ? 1 : 0), ...num(6, lastPage), ...num(7, 1700000000000), ...float(9, number), ...num(10, 3)])
const manga = (title: string, chapters: number[][], extra: number[] = []) => msg(1, [...num(1, 1234567890123), ...str(2, '/m/x'), ...str(3, title), ...str(4, 'Künstler'), ...extra, ...chapters.flat(), ...num(100, 1)])

const backup = Buffer.from([
  ...manga('Solo Leveling', [chapter('Chapter 1', 1, true), chapter('Chapter 2', 2, true), chapter('Chapter 3', 3, false, 7), chapter('Chapter 10', 10, true)]),
  ...manga('Frieren – Beyond Journey’s End', [chapter('Kapitel 1', 1, true)]),
  ...manga('Nicht in der Bibliothek', [chapter('Chapter 1', 1, true)]),
  // A field no reader here knows (a varint, a float, a nested message), and a category list, at the top.
  ...msg(2, [...str(1, 'Lesen'), ...num(2, 0)]),
  ...num(99, 42),
])

const library = buildLibrary(
  [
    'downloads/Q/Solo Leveling/Chapter 1.cbz',
    'downloads/Q/Solo Leveling/Chapter 2.cbz',
    'downloads/Q/Solo Leveling/Chapter 3.cbz',
    'downloads/Q/Solo Leveling/Ch. 10 - Finale.cbz',
    'downloads/Q/Frieren - Beyond Journeys End/Kapitel 1/001.png',
    'downloads/Q/Frieren - Beyond Journeys End/Kapitel 2/001.png',
  ],
  'Mihon',
)

check('gzip-gepackt wird gelesen', (await parseBackup(gzipSync(backup))).series.map((s) => s.title), ['Solo Leveling', 'Frieren – Beyond Journey’s End', 'Nicht in der Bibliothek'])
check('ungepackt auch', (await parseBackup(new Uint8Array(backup))).series.length, 3)
const parsed = await parseBackup(gzipSync(backup))
check('Kapitel: Name, Nummer, gelesen, letzte Seite', parsed.series[0].chapters, [
  { name: 'Chapter 1', number: 1, read: true, lastPage: 0 },
  { name: 'Chapter 2', number: 2, read: true, lastPage: 0 },
  { name: 'Chapter 3', number: 3, read: false, lastPage: 7 },
  { name: 'Chapter 10', number: 10, read: true, lastPage: 0 },
])
check('Umlaute und typografische Zeichen bleiben', parsed.series[1].title, 'Frieren – Beyond Journey’s End')

const result = standsFromBackup(library, parsed, {}, 1000)
check('zwei der drei Serien passen (Titel ohne Satzzeichen-Unterschiede)', [result.inBackup, result.matched], [3, 2])
check('gelesen: 1, 2 und — über die Nummer — „Ch. 10 - Finale“; nicht das begonnene 3; Frieren Kapitel 1', result.marked, 4)
check(
  'die Stände nennen Serie und Kapitel',
  Object.keys(result.stands).sort(),
  ['solo leveling|chapter 1', 'solo leveling|chapter 2', 'solo leveling|ch 10 finale', 'frieren beyond journeys end|kapitel 1'].sort(),
)
check('ein Stand gilt als fertig gelesen', result.stands['solo leveling|chapter 1'], { page: 0, total: 1, at: 1000 })
const kept = standsFromBackup(library, parsed, { 'solo leveling|chapter 1': { page: 3, total: 9, at: 5 } }, 1000)
check('ein vorhandener Stand wird nicht überschrieben', ['solo leveling|chapter 1' in kept.stands, kept.marked], [false, 3])

for (const [label, bytes] of [
  ['leer', new Uint8Array()],
  ['Text', Buffer.from('Das ist keine Sicherung')],
  ['abgeschnitten', backup.subarray(0, 20)],
  ['gepackter Unsinn', gzipSync(Buffer.from('nur Text, kein Protobuf'))],
  ['Protobuf ohne Serie', Buffer.from(num(5, 1))],
] as const) {
  let code = 'ok'
  try {
    await parseBackup(new Uint8Array(bytes))
  } catch (error) {
    code = error instanceof BackupError ? error.code : String(error)
  }
  check(`abgelehnt: ${label}`, code === 'ok' ? 'angenommen' : 'abgelehnt', 'abgelehnt')
}

check(
  'Sicherungen im Ordner: nur die in autobackup oder mit der Endung, die neuesten zuerst',
  backupPaths(['autobackup/mihon_2026-11-01.tachibk', 'autobackup/mihon_2026-11-29.tachibk', 'autobackup/notiz.txt', 'downloads/x/c.cbz', 'meine.tachibk']),
  ['meine.tachibk', 'autobackup/mihon_2026-11-29.tachibk', 'autobackup/mihon_2026-11-01.tachibk'],
)

if (failures) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen`)
  process.exit(1)
}
console.log('\nMihon-Sicherung: alles in Ordnung')
