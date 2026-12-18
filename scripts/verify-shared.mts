/**
 * The files every device of the account shares since 1.3.8 — the Kalender, „Weiter bei“ and Wrapped's journal —
 * checked without a browser and without Drive: how two copies merge (in either order the same), what a deletion
 * leaves behind, and a round between two devices through a Drive held in a Map.
 *
 *   npm run verify:shared
 */

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
}

const { mergeCalendars, readCalendarFile } = await import('../src/lib/calendar')
const { mergePlaces, cleanPlaces } = await import('../src/lib/player')
const { mergeJournals, readJournalFile } = await import('../src/lib/wrappedLog')
const { sharedRound, SharedUnreadable } = await import('../src/lib/sharedRound')
type SharedDoc<T> = import('../src/lib/sharedRound').SharedDoc<T>
type CalendarFile = import('../src/lib/calendar').CalendarFile
type Journal = import('../src/lib/wrappedLog').Journal

let failed = 0
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed += 1
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/* -- Kalender -------------------------------------------------------------------------------------------------- */

const cal = (events: Partial<import('../src/lib/calendar').CalEvent>[], removed: Record<string, number> = {}): CalendarFile =>
  readCalendarFile({ v: 1, kind: 'sondra-kalender', events: events.map((entry) => ({ date: '2026-12-24', repeat: 'none', ...entry })), removed })!

const now = Date.now()
const laptop = cal([{ id: 'a', title: 'Zahnarzt', updatedAt: now - 5000 }, { id: 'b', title: 'Kino', updatedAt: now - 4000 }])
const phone = cal([{ id: 'a', title: 'Zahnarzt 14 Uhr', time: '14:00', updatedAt: now - 1000 }, { id: 'c', title: 'Training', updatedAt: now - 3000 }])
const both = mergeCalendars(laptop, phone)
check('Kalender: beide Geräte ergeben alle drei Einträge', same(both.events.map((entry) => entry.id), ['a', 'b', 'c']))
check('Kalender: die spätere Änderung gewinnt', both.events.find((entry) => entry.id === 'a')?.title === 'Zahnarzt 14 Uhr')
check('Kalender: in beiden Reihenfolgen dasselbe', same(both, mergeCalendars(phone, laptop)))

const deleted = cal([{ id: 'a', title: 'Zahnarzt 14 Uhr', time: '14:00', updatedAt: now - 1000 }, { id: 'c', title: 'Training', updatedAt: now - 3000 }], { b: now - 500 })
const afterDelete = mergeCalendars(laptop, deleted)
check('Kalender: ein gelöschter Eintrag kommt vom anderen Gerät nicht zurück', !afterDelete.events.some((entry) => entry.id === 'b') && afterDelete.removed.b === now - 500)
const changedLater = cal([{ id: 'b', title: 'Kino, verschoben', updatedAt: now }])
const revived = mergeCalendars(afterDelete, changedLater)
check('Kalender: nach dem Löschen geändert, gilt die Änderung', revived.events.some((entry) => entry.id === 'b' && entry.title === 'Kino, verschoben') && revived.removed.b === undefined)
check('Kalender: eine fremde Datei wird nicht gelesen', readCalendarFile({ v: 1, kind: 'sondra-merkliste', events: [] }) === null && readCalendarFile([]) === null)
check('Kalender: Unsinn in einem Eintrag fällt weg', cal([{ id: 'x', title: '', updatedAt: 1 }, { id: 'y', title: 'Ok', date: '2026-02-30', updatedAt: 1 }]).events.length === 0)

/* -- „Weiter bei“ ---------------------------------------------------------------------------------------------- */

const placesLaptop = { 'Film.mkv|100': { s: 1200, t: now - 60_000 }, 'Alt.mp4|5': { s: 300, t: now - 90_000 } }
const placesPhone = { 'Film.mkv|100': { s: 1500, t: now - 1000 }, 'Alt.mp4|5': { s: 0, t: now - 2000 } }
const places = mergePlaces(placesLaptop, placesPhone)
check('Weiter bei: die spätere Stelle gilt', places['Film.mkv|100']?.s === 1500)
check('Weiter bei: zu Ende geschaut gilt auch auf dem anderen Gerät', places['Alt.mp4|5']?.s === 0)
check('Weiter bei: in beiden Reihenfolgen dasselbe', same(places, mergePlaces(placesPhone, placesLaptop)))
check('Weiter bei: alte Stellen (nur Sekunden) werden gelesen und verlieren gegen jede neuere', cleanPlaces({ 'x|1': 42 })['x|1']?.t === 0 && mergePlaces(cleanPlaces({ 'x|1': 42 }), { 'x|1': { s: 50, t: 1 } })['x|1']?.s === 50)
const many = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [`f${index}|1`, { s: index + 1, t: index }]))
const kept = cleanPlaces(many)
check('Weiter bei: höchstens 120, die neuesten', Object.keys(kept).length === 120 && kept['f299|1']?.s === 300 && !kept['f0|1'])

/* -- Wrapped-Tagebuch ------------------------------------------------------------------------------------------ */

const journal = (since: number, acts: import('../src/lib/wrappedLog').Act[], cleared?: number): Journal => readJournalFile({ v: 1, since, ...(cleared ? { cleared } : {}), years: { 2026: acts } })!
const jan = new Date(2026, 0, 10).getTime()
const laptopLog = journal(jan, [
  { id: 'ep:1:1:1', t: jan + 1000, k: 'ep', s: 'Frieren', n: 24 },
  { id: 'ep:1:1:2', t: jan + 9000, k: 'ep', s: 'Frieren', n: 24 },
])
const phoneLog = journal(jan + 50_000, [
  { id: 'ep:1:1:2', t: jan + 5000, k: 'ep', s: 'Frieren', n: 24 },
  { id: 'ch:solo:1', t: jan + 60_000, k: 'ch', s: 'Solo', n: 40 },
])
const log = mergeJournals(laptopLog, phoneLog)
check('Tagebuch: Folgen vom Laptop und Kapitel vom Handy ergeben ein Jahr', log.years['2026']?.length === 3)
check('Tagebuch: dieselbe Folge zählt einmal, mit der früheren Zeit', log.years['2026']?.filter((act) => act.id === 'ep:1:1:2').length === 1 && log.years['2026']?.find((act) => act.id === 'ep:1:1:2')?.t === jan + 5000)
check('Tagebuch: der früheste Anfang gilt', log.since === jan)
check('Tagebuch: in beiden Reihenfolgen dasselbe', same(log, mergeJournals(phoneLog, laptopLog)))
const clearedLog = journal(jan + 100_000, [], jan + 100_000)
const afterClear = mergeJournals(log, clearedLog)
check('Tagebuch: „löschen“ auf einem Gerät löscht auch, was das andere noch hielt', (afterClear.years['2026'] ?? []).length === 0 && afterClear.cleared === jan + 100_000)
const later = mergeJournals(afterClear, journal(jan, [{ id: 'pic:9', t: jan + 200_000, k: 'pic' }]))
check('Tagebuch: was nach dem Löschen geschah, zählt wieder', later.years['2026']?.length === 1)
const fourYears = readJournalFile({ v: 1, since: 0, years: Object.fromEntries([2022, 2023, 2024, 2025, 2026].map((year) => [year, [{ id: `x${year}`, t: new Date(year, 5, 1).getTime(), k: 'dl' }]])) })!
check('Tagebuch: drei Jahre bleiben', same(Object.keys(mergeJournals(fourYears, fourYears).years), ['2024', '2025', '2026']))
check('Tagebuch: eine fremde Datei wird nicht gelesen', readJournalFile({ v: 1, kind: 'sondra-kalender', years: {} }) === null && readJournalFile({ v: 2, years: {} }) === null)

/* -- Eine Runde zwischen zwei Geräten --------------------------------------------------------------------------- */

const drive = new Map<string, string>()
let writes = 0
const io = {
  async read(path: string[], file: string) {
    return drive.get([...path, file].join('/')) ?? null
  },
  async write(path: string[], file: string, text: string) {
    writes += 1
    drive.set([...path, file].join('/'), text)
  },
}

/** A device whose calendar is just a variable. */
function device(start: CalendarFile): { doc: SharedDoc<CalendarFile>; get: () => CalendarFile; set: (next: CalendarFile) => void } {
  let mine = start
  return {
    doc: {
      id: 'kalender',
      path: ['Kalender'],
      file: 'Sondra-Kalender.json',
      local: () => mine,
      check: readCalendarFile,
      merge: mergeCalendars,
      apply: (value) => (mine = value),
      empty: (value) => value.events.length === 0 && Object.keys(value.removed).length === 0,
    },
    get: () => mine,
    set: (next) => (mine = next),
  }
}

const empty = device(cal([]))
let result = await sharedRound(empty.doc, io)
check('Runde: ein leeres Gerät legt keine Datei an', !result.wrote && drive.size === 0)

const one = device(laptop)
const two = device(phone)
result = await sharedRound(one.doc, io)
check('Runde: das erste Gerät legt die Datei an', result.wrote && !result.received && drive.has('Kalender/Sondra-Kalender.json'))
result = await sharedRound(two.doc, io)
check('Runde: das zweite Gerät bekommt, was das erste hat, und schreibt die Vereinigung', result.received && result.wrote && two.get().events.length === 3)
result = await sharedRound(one.doc, io)
check('Runde: das erste Gerät bekommt, was das zweite hat', result.received && !result.wrote && same(one.get(), two.get()))
writes = 0
result = await sharedRound(one.doc, io)
check('Runde: nichts Neues — nichts geschrieben, nichts übernommen', !result.received && !result.wrote && writes === 0)

drive.set('Kalender/Sondra-Kalender.json', '{"etwas":"anderes"}')
let threw: unknown = null
try {
  await sharedRound(one.doc, io)
} catch (error) {
  threw = error
}
check('Runde: eine fremde Datei unter dem Namen wird nie überschrieben', threw instanceof SharedUnreadable && drive.get('Kalender/Sondra-Kalender.json') === '{"etwas":"anderes"}')

if (failed) {
  console.error(`\n${failed} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('\nAlles in Ordnung.')
