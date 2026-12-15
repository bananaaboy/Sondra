/**
 * Sondra Wrapped's numbers, checked without a browser: the window it is open in, what counts for a year (only
 * dated episodes and chapters read to the end, only the profile in use), the run of days and the kind of viewer.
 *
 *   npm run verify:wrapped
 */

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
}

const { computeWrapped, countDownload, personaOf, previewYear, readCounts, sinceLabel, timeLabel, wrappedWindow } = await import('../src/lib/wrapped')

let failed = 0
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed += 1
}

const day = (y: number, m: number, d: number, h = 20) => new Date(y, m - 1, d, h).getTime()

// The window.
check('14. Dezember: zu, Vorschau zeigt das laufende Jahr', !wrappedWindow(new Date(2026, 11, 14)).open && previewYear(new Date(2026, 11, 14)) === 2026)
check('1. Januar: offen, für das Jahr davor', wrappedWindow(new Date(2027, 0, 1)).open && wrappedWindow(new Date(2027, 0, 1)).year === 2026)
check('7. Februar: noch offen', wrappedWindow(new Date(2027, 1, 7, 23)).open)
check('8. Februar: wieder zu', !wrappedWindow(new Date(2027, 1, 8)).open)
check('Im Januar zeigt die Vorschau das Jahr davor', previewYear(new Date(2027, 0, 5)) === 2026)

// The numbers.
const items = [
  {
    id: 'a',
    title: 'Frieren',
    url: '',
    season: 1,
    episode: 4,
    status: 'watching',
    updatedAt: 0,
    episodeDuration: 24,
    history: [
      { id: '1', season: 1, episode: 1, at: day(2026, 3, 1) },
      { id: '2', season: 1, episode: 2, at: day(2026, 3, 2) },
      { id: '2b', season: 1, episode: 2, at: day(2026, 3, 9) },
      { id: '3', season: 1, episode: 3, at: day(2026, 3, 3, 23) },
      { id: 'x', season: 1, episode: 9, at: day(2025, 5, 1) },
    ],
  },
] as never
const stands = {
  'solo leveling|kapitel 1': { page: 19, total: 20, at: day(2026, 3, 4, 23) },
  'solo leveling|kapitel 2': { page: 3, total: 20, at: day(2026, 3, 5) },
  'solo leveling|kapitel 3': { page: 19, total: 20, at: 1 },
  'berserk|kapitel 1': { page: 9, total: 10, at: day(2026, 7, 1, 23) },
  '@p1@berserk|kapitel 2': { page: 9, total: 10, at: day(2026, 7, 2) },
  'versteckt|kapitel 1': { page: 9, total: 10, at: day(2026, 8, 1) },
}
const names: Record<string, string> = { 'solo leveling': 'Solo Leveling', berserk: 'Berserk' }
const data = computeWrapped({
  year: 2026,
  items,
  stands,
  prefix: '',
  showsSeries: (key) => key !== 'versteckt',
  nameOf: (key) => names[key] ?? key,
  counts: { '2026': { downloads: 3, bytes: 3e9 } },
  pictures: 2,
})
check('Folgen: drei, die zweimal abgehakte einmal, das Vorjahr nicht', data.episodes === 3, String(data.episodes))
check('Sehzeit aus der Länge der Folgen', data.minutes === 72, String(data.minutes))
check('Kapitel: nur fertig gelesen, mit Datum, im Profil, ohne die anderer Profile', data.chapters === 2, String(data.chapters))
check('Seiten der gelesenen Kapitel', data.pages === 30, String(data.pages))
check('Die Manga mit ihren Namen', data.readTop.map((row) => row.title).join(',') === 'Berserk,Solo Leveling', JSON.stringify(data.readTop))
check('Am Stück: vier Tage (1.–4. März; am 5. nur angefangen, zählt nicht)', data.streak === 4, String(data.streak))
check('Stärkster Monat: März', data.busiestMonth === 2)
check('Downloads und Bilder', data.downloads === 3 && data.pictures === 2 && data.bytes === 3e9)
check('Nicht leer', !data.empty)
const own = computeWrapped({ year: 2026, items: [] as never, stands, prefix: '@p1@', showsSeries: () => true, nameOf: (key) => key, counts: {}, pictures: 0 })
check('Ein Profil mit eigenem Stand zählt nur seine Kapitel', own.chapters === 1, String(own.chapters))
const empty = computeWrapped({ year: 2024, items, stands, prefix: '', showsSeries: () => true, nameOf: (key) => key, counts: {}, pictures: 0 })
check('Ein Jahr ohne Daten ist leer', empty.empty)

// Kinds and words.
const hours = new Array(24).fill(0)
hours[23] = 5
hours[14] = 2
check('Typ: nach zehn Uhr abends ist Nachteule', personaOf(hours) === 'nacht')
check('Typ: nichts, kein Typ', personaOf(new Array(24).fill(0)) === null)
check('Zeit in Worten', timeLabel(90) === '2 Std.' && timeLabel(60 * 50) === '2 Tage 2 Std.', `${timeLabel(90)} / ${timeLabel(3000)}`)

// The count of downloads.
countDownload(1000, day(2026, 4, 1))
countDownload(500, day(2026, 4, 2))
check('Downloads werden je Jahr gezählt', readCounts()['2026']?.downloads === 2 && readCounts()['2026']?.bytes === 1500)
check('Der erste Download eines Jahres merkt, seit wann gezählt wird', readCounts()['2026']?.since === day(2026, 4, 1))
const late = computeWrapped({ year: 2026, items: [], stands: {}, prefix: '', showsSeries: () => true, nameOf: (key) => key, counts: readCounts(), pictures: 0 })
check('Erst ab April gezählt: Wrapped sagt „seit 1. Apr.“, nicht das ganze Jahr', late.downloadsSince === day(2026, 4, 1) && sinceLabel(late.downloadsSince) === ' seit 1. Apr.', sinceLabel(late.downloadsSince))
check('Ohne Anfang (seit dem 1. Januar gezählt): das Jahr', data.downloadsSince === null)

// The journal (1.3.5): what the lists forget still counts, each thing once.
const { note, actsOf, newlyWatched, episodeId, chapterId, setWrappedLogOn, clearJournal } = await import('../src/lib/wrappedLog')
const watched = newlyWatched({ id: 'x', title: 'X' }, [{ number: 1, watched: [1] }], [{ number: 1, watched: [1, 2] }], () => 24, day(2026, 6, 1))
check('Tagebuch: eine neu abgehakte Folge wird festgehalten, mit Länge', watched.length === 1 && watched[0].id === episodeId('x', 1, 2) && watched[0].n === 24)
check('… eine ganze Staffel auf einmal nachgetragen nicht', newlyWatched({ id: 'x', title: 'X' }, [], [{ number: 1, watched: [1, 2, 3, 4, 5] }], () => 24).length === 0)
note([...watched, ...watched])
check('Dieselbe Folge zweimal ist eine Zeile', actsOf(2026).filter((act) => act.k === 'ep').length === 1)
note([
  { id: episodeId('weg', 1, 1), t: day(2026, 6, 2), k: 'ep', ref: 'weg', s: 'Entfernt', n: 30 },
  { id: episodeId('versteckt', 1, 1), t: day(2026, 6, 2), k: 'ep', ref: 'versteckt', s: 'Versteckt', n: 30 },
  { id: chapterId('alt|kapitel 1'), t: day(2026, 6, 3), k: 'ch', ref: 'alt|kapitel 1', n: 20 },
  { id: 'pic:r1', t: day(2026, 6, 3), k: 'pic', ref: 'r1' },
  { id: 'pic:r9', t: day(2026, 6, 3), k: 'pic', ref: 'r9' },
])
const journaled = computeWrapped({
  year: 2026,
  items: [{ id: 'x', title: 'X', url: '', seasons: [{ number: 1, episodes: 12, watched: [1, 2] }], history: [{ id: 'h', season: 1, episode: 1, at: day(2026, 5, 1) }] }] as never,
  stands: {},
  prefix: '',
  showsSeries: () => true,
  nameOf: (key) => key,
  counts: {},
  pictures: ['r1', 'r2'],
  acts: actsOf(2026),
  allItemIds: new Set(['x', 'versteckt']),
})
check('Mit dem Tagebuch: die Folge ohne Datum der Liste, die einer entfernten Serie; die einer im Profil verborgenen nicht', journaled.episodes === 3, String(journaled.episodes))
check('… das Kapitel, dessen Stand längst weg ist, zählt', journaled.chapters === 1 && journaled.pages === 20, `${journaled.chapters}/${journaled.pages}`)
check('… Bilder: die noch da sind und die schon gelöschten, jedes einmal', journaled.pictures === 3, String(journaled.pictures))
check('… und ein Download im Tagebuch zählt auch ohne den Zähler', computeWrapped({ year: 2026, items: [], stands: {}, prefix: '', showsSeries: () => true, nameOf: (key) => key, counts: {}, pictures: 0, acts: actsOf(2026) }).downloads === 2)
setWrappedLogOn(false)
note([{ id: 'pic:aus', t: day(2026, 6, 4), k: 'pic', ref: 'aus' }])
check('Ausgeschaltet: nichts wird festgehalten', !actsOf(2026).some((act) => act.id === 'pic:aus'))
setWrappedLogOn(true)
clearJournal()
check('Löschen leert das Tagebuch', actsOf(2026).length === 0)

if (failed) {
  console.log(`\n${failed} Prüfungen gescheitert.`)
  process.exit(1)
}
console.log('\nAlles in Ordnung.')
