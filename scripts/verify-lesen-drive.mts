/**
 * „Lesen“ in step through Drive: the merge of two copies and the rounds, against
 * a Drive that is only a file in memory.
 *
 *   npm run verify:lesen-drive
 */

const store = new Map<string, string>()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
}

const { setLesen, getLesen } = await import('../src/lib/lesenStore')
const { syncLesen, watchLesen, onLesenApplied, localLesen } = await import('../src/lib/lesenDrive')
const { useLesenSync } = await import('../src/lib/lesenSyncState')
const { lesenKey, mergeComickLink, mergeLesen, emptyLesen, lesenFromTables, lesenToTables } = await import('../src/lib/lesenMerge')
const { serializeSondraSqlite, deserializeSondraSqlite, coerceToSqliteBytes } = await import('../src/lib/sqlite')
type LesenFile = ReturnType<typeof emptyLesen>
const { saveStands, removeStands, readStands, readRemovedStands } = await import('../src/lib/manga')
const { setSeriesPrefs, prefsOf, reloadSeriesPrefs } = await import('../src/lib/mangaSeries')

let failures = 0
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(actual)}`}`)
}

/* -- Drive, as the shared SQLite file (Merkliste and „Lesen“ in one database) ------------------------- */
const drive = { bytes: null as Uint8Array | null, ready: true, reads: 0, writes: 0, fail: null as string | null }
/** What a device with a Merkliste wrote beside „Lesen“ — must come through every round untouched. */
const MERK_ITEM = { id: 'm1', url: '', title: 'Frieren', language: 'auto', season: 1, episode: 3, mode: 'video', audioFormat: 'mp3', videoPref: 'untouched', audioPref: 'high', autoTranscribe: false, updatedAt: 7 }
const fileOf = (lesen: LesenFile | null) => serializeSondraSqlite({ items: [MERK_ITEM], removed: { gone: 3 }, lesen: lesen ? lesenToTables(lesen) : null })
const io = {
  ready: () => drive.ready,
  connect: async () => {
    drive.ready = true
    return true
  },
  read: async () => {
    drive.reads += 1
    if (drive.fail) throw new Error(drive.fail)
    if (!drive.bytes) return null
    if (!coerceToSqliteBytes(drive.bytes)) throw new Error('unreadable: keine Datenbank von Sondra')
    const lesen = deserializeSondraSqlite(drive.bytes).lesen
    return lesen ? lesenFromTables(lesen) : null
  },
  write: async (file: LesenFile) => {
    drive.writes += 1
    // As the shared round does: the Merkliste half goes back as the file held it.
    const before = drive.bytes ? deserializeSondraSqlite(drive.bytes) : null
    drive.bytes = serializeSondraSqlite({ items: before?.items ?? [MERK_ITEM], removed: before?.removed ?? { gone: 3 }, lesen: lesenToTables(file) })
  },
  problem: (error: unknown) => ({ code: /expired/.test(String(error)) ? 'expired' : 'failed', text: `Nicht abgeglichen: ${String((error as Error).message)}` }),
}
const remoteFile = () => lesenFromTables(deserializeSondraSqlite(drive.bytes!).lesen!)
const reset = () => {
  store.clear()
  drive.bytes = null
  drive.ready = true
  drive.reads = 0
  drive.writes = 0
  drive.fail = null
  useLesenSync.setState({ running: false, at: 0, received: 0, problem: null })
  reloadSeriesPrefs()
}

/* -- The merge, on its own ---------------------------------------------------------------------------------- */
{
  const a = emptyLesen()
  const b = emptyLesen()
  a.stands.x = { page: 3, total: 10, at: 5, mt: 100 }
  b.stands.x = { page: 9, total: 10, at: 5, mt: 200 }
  a.stands.y = { page: 1, total: 4, at: 1, mt: 50 }
  b.removed.y = 60
  a.series.s = { rating: 3, updatedAt: 10 }
  b.series.s = { rating: 5, updatedAt: 20 }
  a.series.t = { notes: 'nur hier', updatedAt: 1 }
  b.series.u = { notes: 'nur dort', updatedAt: 1 }
  a.settings = { value: '{"mode":"strip"}', at: 5 }
  b.settings = { value: '{"mode":"single"}', at: 9 }
  a.comickLinks = { s: { hid: 'a' } }
  b.comickLinks = { s: { hid: 'b' }, t: { hid: 'c' } }
  const { file, received } = mergeLesen(a, b)
  check('Merge: der spätere Stand gewinnt', file.stands.x.page, 9)
  check('Merge: ein Stand, den die andere Seite später wegnahm, bleibt weg', [file.stands.y, file.removed.y], [undefined, 60])
  check('Merge: die spätere Änderung an einer Serie gewinnt, ganz', file.series.s, { rating: 5, updatedAt: 20 })
  {
    // 1.3.5: how a series is read merges per hand — a later desk change keeps what the phone set.
    const pa = emptyLesen()
    const pb = emptyLesen()
    pa.series.h = { rating: 2, updatedAt: 10, reader: { mode: 'single', deskAt: 1, phone: { mode: 'strip', width: 100 }, phoneAt: 9 } }
    pb.series.h = { rating: 4, updatedAt: 30, reader: { mode: 'double', deskAt: 30 } }
    const merged = mergeLesen(pa, pb).file.series.h
    check('Merge: die Ansicht am Computer kommt vom späteren Computer, die am Handy vom Handy', [merged.rating, merged.reader], [4, { mode: 'double', deskAt: 30, phone: { mode: 'strip', width: 100 }, phoneAt: 9 }])
    const { ownReader } = await import('../src/lib/mangaSeries')
    check('Handy ohne eigene Ansicht nimmt die des Computers nicht', ownReader({ mode: 'single', width: 55 }, 'phone'), {})
    const { readerFor, setKindPreset } = await import('../src/lib/mangaSeries')
    setKindPreset('desk', 'other', { mode: 'single', rtl: true })
    const plain = { updatedAt: 1 }
    check('Eine Serie, deren Art Sondra nicht kennt, folgt der Vorgabe „Nicht erkannt“', [readerFor(plain, undefined, 'desk', 'Ordner 7').mode, readerFor(plain, undefined, 'desk', 'Ordner 7').rtl], ['single', true])
    check('… nur am Computer: das Handy bleibt bei seiner', readerFor(plain, undefined, 'phone', 'Ordner 7').mode, 'strip')
    setKindPreset('desk', 'other', null)
  }
  check('Merge: was nur eine Seite kennt, bleibt', [file.series.t?.notes, file.series.u?.notes], ['nur hier', 'nur dort'])
  check('Merge: die späteren Einstellungen gewinnen', file.settings?.value, '{"mode":"single"}')
  check('Merge: Zuordnungen zu Comick, beide Richtungen gleich', [file.comickLinks.t, JSON.stringify(mergeLesen(b, a).file.comickLinks.s) === JSON.stringify(file.comickLinks.s)], [{ hid: 'c', title: '' }, true])
  {
    // 1.3.10: the later choice holds everywhere, and what one device sent to Comick holds for the others.
    const old = { hid: 'x', title: 'Alt', at: 10, reported: 7, pulledAt: 100, meta: 'reading/3', metaAt: 5 }
    const same = { metaAt: 9, meta: 'done/5', reported: 4, pulledAt: 300, title: 'Alt', hid: 'x', at: 10 }
    check('Comick: für denselben Titel gilt, was irgendein Gerät schon meldete', mergeComickLink(old, same), { hid: 'x', title: 'Alt', at: 10, reported: 7, pulledAt: 300, meta: 'done/5', metaAt: 9 })
    check('… Wort für Wort gleich, egal welches Gerät zusammenführt', JSON.stringify(mergeComickLink(old, same)) === JSON.stringify(mergeComickLink(same, old)), true)
    check('Comick: ein später gewählter anderer Titel gewinnt, ohne den Stand des alten', mergeComickLink(old, { hid: 'y', title: 'Neu', at: 20 }), { hid: 'y', title: 'Neu', at: 20 })
    check('Comick: „Lösen“ bleibt gelöst', [mergeComickLink(old, { hid: '', title: '', at: 30 })?.hid, mergeComickLink({ hid: '', title: '', at: 5 }, old)?.hid], ['', 'x'])
  }
  check('Merge: gezählt wird, was von drüben kam', received.stands + received.series > 0, true)
  const again = mergeLesen(file, file)
  check('Merge: gleich mit gleich verändert nichts', JSON.stringify(again.file) === JSON.stringify(file) && again.received.stands === 0 && again.received.series === 0, true)
  const back = emptyLesen()
  back.stands.z = { page: 0, total: 1, at: 1, mt: 300 }
  const gone = emptyLesen()
  gone.removed.z = 250
  {
    const one = emptyLesen()
    const two = emptyLesen()
    one.series.s = { rating: 4, status: 'reading', updatedAt: 5, reader: { mode: 'strip', width: 75 } }
    two.series.s = { updatedAt: 5, reader: { width: 75, mode: 'strip' }, status: 'reading', rating: 4, notes: undefined }
    check('Gleich ist gleich, in welcher Reihenfolge die Datenbank es zurückgibt (sonst schriebe jede Runde)', lesenKey(one) === lesenKey(two), true)
  }
  check('Merge: neu gesetzt (nach der Entfernung) kommt zurück', mergeLesen(back, gone).file.stands.z?.mt, 300)
}

/* -- Rounds -------------------------------------------------------------------------------------------- */
reset()
saveStands({ 'berserk|chapter 1': { page: 4, total: 5, at: 100 } })
setSeriesPrefs('Berserk', { rating: 4, notes: 'Meine Notiz' })
await syncLesen(io)
check('Runde: ohne Datei in Drive wird sie angelegt', drive.writes, 1)
check('… mit Stand, Sternen und Notiz', [remoteFile().stands['berserk|chapter 1']?.page, remoteFile().series['berserk']?.rating, remoteFile().series['berserk']?.notes], [4, 4, 'Meine Notiz'])
check('… und der Zustand sagt es', [useLesenSync.getState().at > 0, useLesenSync.getState().problem], [true, null])
await syncLesen(io)
check('Runde: ist nichts neu, wird nichts geschrieben', drive.writes, 1)

// Another device: a later rating, a place in another chapter, a cover.
{
  const remote = remoteFile()
  remote.series['berserk'] = { ...remote.series['berserk'], rating: 5, cover: 'data:image/jpeg;base64,AAA', updatedAt: Date.now() + 5 }
  remote.stands['berserk|chapter 2'] = { page: 1, total: 8, at: 200, mt: Date.now() + 5 }
  drive.bytes = fileOf(remote)
}
let applied = 0
const off = onLesenApplied(() => (applied += 1))
const writesBefore = drive.writes
await syncLesen(io)
reloadSeriesPrefs()
check('Runde: Bewertung und Cover von drüben sind hier', [prefsOf('Berserk').rating, prefsOf('Berserk').cover, prefsOf('Berserk').notes], [5, 'data:image/jpeg;base64,AAA', 'Meine Notiz'])
check('… der Stand dort auch', readStands()['berserk|chapter 2']?.page, 1)
check('… das Lesen weiss es (das Gezeigte wird neu gelesen)', applied, 1)
check('… und es wird nichts zurückgeschrieben, was drüben schon so steht', drive.writes, writesBefore)
check('… gezählt', useLesenSync.getState().received > 0, true)
off()

// A later change here goes over.
await new Promise((resolve) => setTimeout(resolve, 30))
setSeriesPrefs('Berserk', { rating: 2 })
await syncLesen(io)
check('Runde: die spätere Änderung hier geht nach Drive', remoteFile().series['berserk']?.rating, 2)

// A place taken away here stays away there.
await new Promise((resolve) => setTimeout(resolve, 30))
removeStands(['berserk|chapter 1'])
await syncLesen(io)
check('Runde: ein Kapitel „ungelesen“ gemacht — der Stand fehlt in Drive und die Entfernung steht da', [remoteFile().stands['berserk|chapter 1'], typeof remoteFile().removed['berserk|chapter 1']], [undefined, 'number'])
check('… hier ist es auch weg und wird nicht zurückgebracht', [readStands()['berserk|chapter 1'], typeof readRemovedStands()['berserk|chapter 1']], [undefined, 'number'])

// Another device marks it read again, later.
{
  const remote = remoteFile()
  remote.stands['berserk|chapter 1'] = { page: 0, total: 1, at: 1, mt: Date.now() + 40 }
  drive.bytes = fileOf(remote)
}
await syncLesen(io)
check('Runde: später dort wieder gelesen markiert — kommt hierher', readStands()['berserk|chapter 1']?.total, 1)

/* -- What is not Drive's to take ------------------------------------------------------------------------ */
reset()
drive.bytes = new TextEncoder().encode('{"kind":"etwas-anderes"}')
setSeriesPrefs('Frieren', { rating: 5 })
await syncLesen(io)
check('Eine Datei, die keine Datenbank von Sondra ist, wird nie überschrieben', [new TextDecoder().decode(drive.bytes!), drive.writes, useLesenSync.getState().problem?.includes('keine Datenbank')], ['{"kind":"etwas-anderes"}', 0, true])

/* -- The one database: „Lesen“ beside the Merkliste ------------------------------------------------------- */
reset()
drive.bytes = fileOf(null)
setSeriesPrefs('Solo Leveling', { rating: 4, status: 'reading', notes: 'Notiz', tags: ['Action'], kind: 'manhwa', format: 'poster', coverFrame: { x: 30, y: 40, zoom: 1.5 }, reader: { mode: 'strip', width: 75 }, cover: `data:image/webp;base64,${'A'.repeat(180_000)}` })
saveStands({ 'solo leveling|chapter 1': { page: 9, total: 10, at: 123 } })
await syncLesen(io)
const db = deserializeSondraSqlite(drive.bytes!)
check('Datenbank: eine Datei ohne „Lesen“ heisst nichts von „Lesen“ — der erste Abgleich schreibt es dazu', [drive.writes, Boolean(db.lesen)], [1, true])
check('Datenbank: die Merkliste daneben bleibt, wie sie war', [db.items.map((item) => item.title), db.removed], [['Frieren'], { gone: 3 }])
const solo = remoteFile().series['solo leveling']
check(
  'Datenbank: alles einer Serie — Stand, Sterne, Notiz, Schlagwörter, Art, Form, Ausschnitt, Ansicht',
  [solo?.status, solo?.rating, solo?.notes, solo?.tags, solo?.kind, solo?.format, solo?.coverFrame, solo?.reader],
  ['reading', 4, 'Notiz', ['Action'], 'manhwa', 'poster', { x: 30, y: 40, zoom: 1.5 }, { mode: 'strip', width: 75 }],
)
check('Datenbank: ein grosses Cover aus einer Datei (über 180 KB) kommt Zeichen für Zeichen zurück', solo?.cover?.length, `data:image/webp;base64,${'A'.repeat(180_000)}`.length)
check('Datenbank: der Stand im Kapitel auch', remoteFile().stands['solo leveling|chapter 1'], { page: 9, total: 10, at: 123, mt: readStands()['solo leveling|chapter 1']?.mt })
check('Datenbank: die Tabellen heissen, was sie halten', ['lesen_serien', 'lesen_staende', 'lesen_entfernt', 'lesen_comick', 'lesen_einstellungen', 'merkliste_items'].every((name) => new TextDecoder('latin1').decode(drive.bytes!).includes(`CREATE TABLE ${name}`)), true)

reset()
drive.ready = false
await syncLesen(io)
check('Ohne Anmeldung: leise nichts', [drive.reads, useLesenSync.getState().problem], [0, null])
await syncLesen(io, { quiet: false })
check('… von einem Klick gerufen: ein Satz', useLesenSync.getState().problem?.includes('abgelaufen'), true)

reset()
drive.fail = 'unerreichbar'
await syncLesen(io)
check('Ein Fehler bei Drive: ein Satz, nichts geht verloren', [useLesenSync.getState().running, useLesenSync.getState().problem?.includes('unerreichbar')], [false, true])

/* -- Rounds by themselves, after changes ---------------------------------------------------------------- */
reset()
const stop = watchLesen(io)
setSeriesPrefs('Dorohedoro', { rating: 3 })
setSeriesPrefs('Dorohedoro', { rating: 4 })
check('Nach einer Änderung: nicht sofort', drive.writes, 0)
await new Promise((resolve) => setTimeout(resolve, 3000))
check('… nach einer Weile Ruhe eine Runde, mit der letzten Fassung', [drive.writes, remoteFile().series['dorohedoro']?.rating], [1, 4])
const wrote = drive.writes
await new Promise((resolve) => setTimeout(resolve, 3000))
check('… und keine Schleife: was die Runde selbst einsetzt, löst keine neue aus', drive.writes, wrote)
stop()

/* -- 1.3.15: more places than were kept until then ----------------------------------------------------------------- */
{
  reset()
  drive.bytes = null
  const { markChapters, standKey, isFinished } = await import('../src/lib/manga')
  saveStands(Object.fromEntries(Array.from({ length: 9_000 }, (_, i) => [`regal ${i % 50}|chapter ${i}`, { page: 9, total: 10, at: 1_000 + i }])))
  const manga = { title: 'Zuletzt dazu', chapters: Array.from({ length: 80 }, (_, i) => ({ title: `Chapter ${i + 1}` })) }
  markChapters(manga, manga.chapters, true)
  await syncLesen(io)
  const there = Object.keys(remoteFile().stands).length
  await syncLesen(io)
  const finished = manga.chapters.filter((chapter) => isFinished(readStands()[standKey(manga.title, chapter.title)])).length
  check('9 080 Stände: alle in Drive, alle hier, auch die von Hand gesetzten', [there, Object.keys(readStands()).length, finished], [9_080, 9_080, 80])
  const writes = drive.writes
  await syncLesen(io)
  check('… und danach herrscht Ruhe (nichts wird hin und her geschrieben)', drive.writes, writes)

  // A clock that runs ahead on another device must not win over what is ticked here now.
  const ahead = remoteFile()
  delete ahead.stands['zuletzt dazu|chapter 7']
  ahead.removed['zuletzt dazu|chapter 7'] = Date.now() + 3_600_000
  drive.bytes = fileOf(ahead)
  await syncLesen(io)
  check('anderswo ungelesen gemacht, mit vorgehender Uhr: hier auch', isFinished(readStands()['zuletzt dazu|chapter 7']), false)
  markChapters(manga, [manga.chapters[6]], true)
  await syncLesen(io)
  check('… und danach hier wieder abgehakt: es bleibt abgehakt', [isFinished(readStands()['zuletzt dazu|chapter 7']), isFinished(remoteFile().stands['zuletzt dazu|chapter 7'])], [true, true])
}

/* -- 1.3.17: the titles kept in „Quellen“ travel too ------------------------------------------------------------- */
{
  const { useBooks, keepBook, keepBooks, dropBooks } = await import('../src/lib/quellenLibrary')
  const { COMICK_SOURCE, mergeBooks, travellingBooks } = await import('../src/lib/bookList')
  const wait = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
  const names = () => useBooks.getState().books.map((book) => book.title).sort()
  reset()
  useBooks.setState({ books: [] })
  keepBook({ id: '7', name: 'Beispiel', lang: 'en' } as never, 'Beispiel (EN)', { url: '/a', title: 'Aus einer Quelle', thumbnail: 'https://c.test/a.jpg', memo: 'nur-hier' } as never, 12)
  keepBooks([{ source: COMICK_SOURCE, sourceName: 'Comick', lang: 'all', url: 'hid-b', title: 'Von Comick', thumbnail: null, added: Date.now(), upTo: 4.5, state: 'paused', web: 'https://comick.dev/comic/b' }])
  await syncLesen(io)
  const there = () => Object.values(remoteFile().books)
  check('Gemerkte Titel: beide stehen in Drive', there().map((book) => book.title).sort(), ['Aus einer Quelle', 'Von Comick'])
  check('… der von Comick mit Kapitel, Stand und Seite', there().filter((book) => book.source === COMICK_SOURCE).map((book) => [book.upTo, book.state, book.web]), [[4.5, 'paused', 'https://comick.dev/comic/b']])
  check('… was nur dieses Gerät angeht (Notiz der Quelle, Kapitelzahl), reist nicht', there().some((book) => 'memo' in book || 'chapters' in book), false)
  const wrote = drive.writes
  await syncLesen(io)
  check('… und danach ist Ruhe', drive.writes, wrote)

  // A second device: empty, the same account.
  const file = drive.bytes
  store.clear()
  useBooks.setState({ books: [] })
  drive.bytes = file
  await syncLesen(io)
  check('Ein zweites Gerät: beide gemerkt', names(), ['Aus einer Quelle', 'Von Comick'])
  await wait()
  dropBooks(useBooks.getState().books.filter((book) => book.title === 'Von Comick'))
  await syncLesen(io)
  check('Dort weggenommen: in Drive weg, mit einer Notiz, wann', [there().map((book) => book.title), Object.keys(remoteFile().booksGone).length], [['Aus einer Quelle'], 1])
  await syncLesen(io)
  check('… und es kommt nicht wieder', names(), ['Aus einer Quelle'])

  // The same whichever device merges.
  const a = { books: travellingBooks([{ source: 's', sourceName: '', lang: '', url: '/x', title: 'X', thumbnail: null, added: 1, at: 5 }]), gone: {} }
  const b = { books: travellingBooks([{ source: 's', sourceName: '', lang: '', url: '/x', title: 'X neu', thumbnail: null, added: 1, at: 9 }]), gone: { 's\u0000/y': 3 } }
  check('Die spätere Änderung gewinnt, in beide Richtungen gleich', [JSON.stringify(mergeBooks(a, b)) === JSON.stringify(mergeBooks(b, a)), Object.values(mergeBooks(a, b).books)[0].title], [true, 'X neu'])
  check('Weggenommen nach dem Merken: weg; danach wieder gemerkt: da', [Object.keys(mergeBooks(a, { books: {}, gone: { 's\u0000/x': 6 } }).books).length, Object.keys(mergeBooks(b, { books: {}, gone: { 's\u0000/x': 6 } }).books).length], [0, 1])
  const old = lesenToTables(remoteFile()) as Record<string, unknown>
  delete old.books
  delete old.booksGone
  const before = deserializeSondraSqlite(serializeSondraSqlite({ items: [MERK_ITEM], removed: {}, lesen: old as never })).lesen
  check('Eine Datei von 1.3.16 (ohne diese Tabelle) nimmt hier nichts weg', [Object.keys(lesenFromTables(before!).books).length, mergeLesen(remoteFile(), lesenFromTables(before!)).file.books], [0, remoteFile().books])
}

/* -- 1.3.3: what a Merkliste entry has without a column of its own travels in `extra_json` ------------------- */
{
  const archived = { ...MERK_ITEM, archive: { state: 'in', at: 12 }, airing: { weekday: 3, time: '18:00' } }
  const back = deserializeSondraSqlite(serializeSondraSqlite({ items: [archived], removed: {}, lesen: null })).items[0] as Record<string, unknown>
  check('Merkliste in SQLite: das Archiv-Zeichen und der Sendetag kommen zurück', [back.archive, back.airing, back.goal], [{ state: 'in', at: 12 }, { weekday: 3, time: '18:00' }, undefined])
  const plain = deserializeSondraSqlite(serializeSondraSqlite({ items: [MERK_ITEM], removed: {}, lesen: null })).items[0] as Record<string, unknown>
  check('… und ein Eintrag ohne sie bekommt keine', ['archive' in plain, 'airing' in plain], [false, false])
}

void getLesen
void setLesen
void localLesen
if (failures) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen`)
  process.exit(1)
}
console.log('\nLesen und Drive: alles in Ordnung')
process.exit(0)
