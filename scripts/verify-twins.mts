/**
 * Doubles in „Lesen“ (1.3.18): which names are one title, who of them stays by the rules the user set, what copying
 * from Comick leaves out, and that nothing known of a cleaned-away title is lost — or, undone, changed.
 *
 *   npm run verify:twins
 */

const store = new Map<string, string>()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
}
g.window = { setTimeout, clearTimeout, addEventListener: () => undefined }

const { byRules, findTwins, nearKey, oneSlip, soleKey } = await import('../src/lib/titleTwins')
const { buildLibrary, isFinished, readStands, saveStands, seriesKey, standKey } = await import('../src/lib/manga')
const { prefsOf, rememberLesenTitles, setSeriesPrefs } = await import('../src/lib/mangaSeries')
const { COMICK_SOURCE, keepBooks, takeUpTo, useBooks } = await import('../src/lib/quellenLibrary')
const { cleanTwins, countTwins, gatherTwins, keepApart, onlyIn, twinItems } = await import('../src/lib/twinCleanup')
const { useShelf } = await import('../src/lib/lesenShelf')
const { comickLinkOf, linkComick, useComick } = await import('../src/lib/comick')
const { compareTitles, copyTitles, chosenAtFirst } = await import('../src/lib/comickCopy')
type QBook = import('../src/lib/bookList').QBook

let failures = 0
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(actual)}`}`)
}

/* -- Names -------------------------------------------------------------------------------------------------------------- */

const one: [string, string][] = [
  ['The Beginning After the End', 'The beginning after the end (Official)'],
  ['Omniscient Reader’s Viewpoint', "Omniscient Reader's Viewpoint [Webtoon]"],
  ['Re:Zero', 'Re Zero'],
  ['One Piece', 'OnePiece'],
  ['Pokémon Adventures', 'Pokemon Adventures'],
  ['Hell’s Paradise: Jigokuraku', 'Hells Paradise - Jigokuraku'],
  ['Beauty & the Beast', 'Beauty and the Beast'],
  ['Tower of God - Official', 'Tower of God'],
  ['Overlord II', 'Overlord 2'],
  ['ダンジョン飯', 'ダンジョン飯 (Manga)'],
]
check('Ein Titel, zwei Schreibweisen: gleich', one.filter(([a, b]) => soleKey(a) !== soleKey(b)), [])
const two: [string, string][] = [
  ['Overlord 2', 'Overlord 3'],
  ['Solo Leveling', 'Solo Leveling: Ragnarok'],
  ['One-Punch Man', 'One-Punch Man (Colored)'],
  ['Attack on Titan (Novel)', 'Attack on Titan'],
  ['バス', 'ハス'],
  ['The Gamer', 'Gamer'],
  ['Season 1', 'Season 11'],
]
check('Verschiedene Titel bleiben verschieden', two.filter(([a, b]) => soleKey(a) === soleKey(b)), [])
check('Ein Titel nur aus Zeichen ist nicht leer', [soleKey('!!!') !== '', soleKey('???') !== soleKey('!!!'), soleKey('(Official)')], [true, true, 'official'])
check('Ähnlich: eine andere Ausgabe, ein Artikel davor', [nearKey('One-Punch Man (Colored)') === nearKey('One Punch Man'), nearKey('The Gamer') === nearKey('Gamer')], [true, true])
check('Ein Buchstabe daneben: nur in langen Namen, nie eine andere Zahl', [oneSlip('kaguyasamaloveiswar', 'kaguyasamaloveiswr'), oneSlip('naruto', 'narutp'), oneSlip('thegreatestestate2', 'thegreatestestate3'), oneSlip('mushokutensei', 'mushoktuensei'), oneSlip('mushokutensei', 'mushokutanseix')], [true, false, false, true, false])

/* -- Who stays ----------------------------------------------------------------------------------------------------------- */

const entry = (id: string, more: Partial<import('../src/lib/titleTwins').TwinEntry> = {}) => ({ id, title: 'Frieren', readable: true, loaded: 0, read: 0, added: 100, ...more })
const order = (...list: ReturnType<typeof entry>[]) => [...list].sort(byRules).map((item) => item.id).join(' ')
check('Kapitel hier schlägt alles andere, auch das Ältere', order(entry('alt', { added: 1, read: 90 }), entry('geladen', { loaded: 2, added: 900 })), 'geladen alt')
check('Beide haben Kapitel: das mit mehr', order(entry('alt', { loaded: 12, added: 1 }), entry('neu', { loaded: 34, added: 900 })), 'neu alt')
check('Gleich viele: das frühere', order(entry('neu', { loaded: 5, added: 900 }), entry('alt', { loaded: 5, added: 1 })), 'alt neu')
check('Keines hat Kapitel: was sich lesen lässt, dann das frühere', order(entry('comick', { readable: false, added: 1 }), entry('neu', { added: 900 }), entry('alt', { added: 5 })), 'alt neu comick')
{
  const { sure, maybe } = findTwins([
    entry('a', { title: 'Solo Leveling', loaded: 3 }),
    entry('b', { title: 'Solo Leveling (Official)', readable: false }),
    entry('c', { title: 'Na Honjaman Level-Up', comick: 'hid-solo' }),
    entry('d', { title: 'Ore dake Level Up na Ken', comick: 'hid-solo', added: 4 }),
    entry('e', { title: 'Vagabond' }),
    entry('f', { title: 'Solo Leveling [Colored]' }),
    entry('g', { title: 'Der Vagabund', also: ['Vagabond'] }),
  ])
  check('Gleicher Name und gleiche Comick-Verknüpfung: sicher', sure.map((group) => [group.entries.map((item) => item.id).join(''), group.reason]), [['dc', 'earlier'], ['ab', 'loaded']])
  check('Andere Ausgabe und anderer Name bei Comick: vielleicht, je einmal', maybe.map((group) => group.entries.map((item) => item.id).sort().join('')), ['eg', 'af'])
  const { sure: less } = findTwins([entry('a'), entry('b'), entry('c')], new Set(['a\nb', 'b\nc', 'a\nc']))
  check('„Kein Doppel“ hält sie auseinander', less.length, 0)
}
{
  const many = Array.from({ length: 4000 }, (_, i) => entry(String(i), { title: `Ein ziemlich langer Titel ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + ((i / 26) % 26))}${String.fromCharCode(97 + ((i / 676) % 26))} Nummer` }))
  const start = performance.now()
  const { sure } = findTwins(many)
  check('4 000 Titel in unter zwei Sekunden, keiner sicher doppelt', [performance.now() - start < 2000, sure.length], [true, 0])
}

/* -- In „Lesen“ ------------------------------------------------------------------------------------------------------------ */

const book = (source: string, title: string, more: Partial<QBook> = {}): QBook => ({ source, sourceName: source === COMICK_SOURCE ? 'Comick' : source === '7' ? 'MangaDex (EN)' : 'Asura (EN)', lang: 'en', url: `/${source}/${title}`, title, thumbnail: null, added: 1000, ...more })
const path = (source: string, title: string, n: number) => `downloads/${source}/${title}/Chapter ${n}.cbz`
const paths = [...[1, 2, 3].map((n) => path('MangaDex (EN)', 'Solo Leveling', n)), ...[1, 2, 3, 4, 5].map((n) => path('Asura (EN)', 'Solo Leveling (Official)', n)), path('MangaDex (EN)', 'Vagabond', 1)]
const root = { name: 'Sondra/Lesen', id: 'mihon', paths, truncated: false } as never
const library = buildLibrary(paths, 'Sondra/Lesen').series
useComick.setState({ links: {} })
useBooks.setState({ books: [] })
keepBooks([
  book('7', 'Solo Leveling', { added: 10 }),
  book('8', 'Solo Leveling (Official)', { added: 500 }),
  book(COMICK_SOURCE, 'Solo Leveling', { url: 'hid-solo', upTo: 4, state: 'paused', added: 700, web: 'https://comick.dev/comic/solo' }),
  book(COMICK_SOURCE, 'Vagabond', { url: 'hid-vaga', upTo: 1, added: 701 }),
  book('8', 'Berserk', { added: 20 }),
  book(COMICK_SOURCE, 'Berserk (Official)', { url: 'hid-berserk', upTo: 40, state: 'dropped', added: 5, also: ['Kenpuu'] }),
])
useShelf.setState({ shelf: { root, series: library, place: 'mihon' } })
setSeriesPrefs('Solo Leveling', { rating: 4, notes: 'Alt', tags: ['Action'], cover: 'https://c.test/alt.jpg' })
setSeriesPrefs('Solo Leveling (Official)', { notes: 'Neu', tags: ['action', 'KR'] })
linkComick('Berserk (Official)', { hid: 'hid-berserk', title: 'Berserk' })
saveStands({ [standKey('Solo Leveling', 'Chapter 2')]: { page: 9, total: 10, at: 5000 }, [standKey('Solo Leveling', 'Chapter 3')]: { page: 2, total: 10, at: 6000 }, [standKey('Berserk (Official)', 'Chapter 12')]: { page: 9, total: 10, at: 7000 } })

check('Ohne nachzufragen: vier Titel zu viel', countTwins(useBooks.getState().books, useShelf.getState().shelf).sure, 4)
const twins = await gatherTwins()
const names = twins.sure.map((group) => group.entries.map((item) => `${item.place}:${item.loaded}`))
check('Wer bleibt, steht zuerst: mehr Kapitel, Kapitel, lesbar', names, [['Asura (EN):0', 'Comick:0'], ['Asura (EN):5', 'MangaDex (EN):3', 'Comick:0'], ['MangaDex (EN):1', 'Comick:0']])
check('… mit dem Grund', twins.sure.map((group) => group.reason), ['readable', 'more', 'loaded'])
const solo = twins.sure[1]
check('Nichts ist nur beim kleineren', onlyIn(solo.entries[1], [solo.entries[0]]), 0)
check('… umgekehrt zwei', onlyIn(solo.entries[0], [solo.entries[1]]), 2)

const beforeAll = JSON.stringify({ stands: Object.keys(readStands()).sort(), solo: { ...prefsOf('Solo Leveling (Official)'), updatedAt: 0 }, berserk: { ...prefsOf('Berserk'), updatedAt: 0 }, books: useBooks.getState().books.map((item) => [item.source, item.title, item.upTo ?? null]).sort() })
// Without Drive nothing of it can be deleted there: the chapters are refused first, and nothing else has happened.
{
  let code = ''
  await cleanTwins([{ keep: solo.entries[0], drop: solo.entries.slice(1) }]).catch((error: { code?: string }) => (code = error.code ?? String(error)))
  check('Ohne Drive-Anmeldung: abgelehnt, bevor etwas geschieht', [code, useBooks.getState().books.length], ['drive-signin', 6])
}
// The same with what needs no deleting: the kept titles alone.
const bare = (item: (typeof solo.entries)[number]) => ({ ...item, own: null })
const result = await cleanTwins(twins.sure.map((group) => ({ keep: group.entries[0], drop: group.entries.slice(1).map(bare) })))
check('Vier gehen, drei bleiben', [result.titles, useBooks.getState().books.map((item) => item.title).sort()], [4, ['Berserk', 'Solo Leveling (Official)']])
check('Sterne, Cover und Schlagwörter gehen über, Notizen kommen dazu', (({ rating, cover, tags, notes, status }) => [rating, cover, tags, notes, status])(prefsOf('Solo Leveling (Official)')), [4, 'https://c.test/alt.jpg', ['action', 'KR'], 'Neu\nAlt', 'paused'])
const read = (title: string, chapter: string) => isFinished(readStands()[standKey(title, chapter)])
check('Gelesenes geht nach Nummer über, bis Kapitel 4 wie bei Comick', [1, 2, 3, 4, 5].map((n) => read('Solo Leveling (Official)', `Chapter ${n}`)), [true, true, true, true, false])
check('Die Verknüpfung mit Comick bleibt am Titel', [comickLinkOf('Solo Leveling (Official)')?.hid, comickLinkOf('Berserk')?.hid], ['hid-solo', 'hid-berserk'])
const berserk = () => useBooks.getState().books.find((item) => item.title === 'Berserk')!
check('Ohne bekannte Kapitel merkt sich der Titel, bis wohin gelesen ist', [berserk().upTo, berserk().also, prefsOf('Berserk').status], [40, ['Kenpuu'], 'dropped'])
await result.undo()
check(
  'Rückgängig: alles wie vorher',
  JSON.stringify({ stands: Object.keys(readStands()).sort(), solo: { ...prefsOf('Solo Leveling (Official)'), updatedAt: 0 }, berserk: { ...prefsOf('Berserk'), updatedAt: 0 }, books: useBooks.getState().books.map((item) => [item.source, item.title, item.upTo ?? null]).sort() }),
  beforeAll,
)
{
  const again = await cleanTwins([{ keep: twins.sure[0].entries[0], drop: twins.sure[0].entries.slice(1) }])
  check('… und die Seite des Titels hakt sie ab, sobald sie die Kapitel kennt', [again.titles, takeUpTo('8', '/8/Berserk', 'Berserk', [39, 40, 41].map((n) => ({ url: `/c${n}`, name: `Ch. ${n}`, number: n, scanlator: null, date: 0, kept: false }))), berserk().upTo ?? null, read('Berserk', 'Ch. 40'), read('Berserk', 'Ch. 41')], [1, 2, null, true, false])
}
{
  const back = keepApart(twins.sure[1].entries.map((item) => item.id))
  check('„Kein Doppel“ gilt weiter', (await gatherTwins()).sure.map((group) => group.entries.length), [2])
  back()
}

/* -- A folder of the person's own ---------------------------------------------------------------------------------------------- */
{
  const own = buildLibrary(['Vagabond/Kapitel 1.cbz', 'Berserk/Kapitel 1.cbz', 'Berserk (Colored)/Kapitel 1.cbz'], 'Manga').series
  const items = twinItems([book(COMICK_SOURCE, 'Vagabond', { url: 'hid-vaga' })], own.map((series) => ({ series, own: null })))
  check('Ein eigener Ordner ist nur hier: kein Doppel eines Titels, der überall gemerkt ist', [findTwins(items).sure.length, items[0].loaded, items[0].place], [0, 1, 'Comick · Ihr Ordner'])
}

/* -- Copying from Comick ---------------------------------------------------------------------------------------------------------- */
{
  useComick.setState({ links: {} })
  useBooks.setState({ books: [] })
  keepBooks([book('7', 'Omniscient Reader’s Viewpoint', { added: 10 }), book(COMICK_SOURCE, 'Nana', { url: 'hid-nana', added: 11 })])
  linkComick('Omniscient Reader’s Viewpoint', { hid: 'hid-anderer', title: 'x' })
  rememberLesenTitles(['Solo Leveling (Official)'])
  const title = (hid: string, name: string, upTo = 0) => ({ hid, title: name, cover: null, web: null, state: null, upTo, stars: 3 })
  const rows = compareTitles([title('h1', "Omniscient Reader's Viewpoint (Official)", 5), title('h2', 'Solo Leveling', 9), title('hid-nana', 'Nana', 3), title('h3', 'Gantz', 10), title('h4', 'GANTZ!', 60), title('hid-anderer', 'Ganz anderer Name')])
  check('Kopieren erkennt, was unter etwas anderem Namen schon da ist', rows.map((row) => [row.here, row.as ?? null]), [['source', 'Omniscient Reader’s Viewpoint'], ['library', 'Solo Leveling (Official)'], ['copied', null], ['twice', 'GANTZ!'], ['new', null], ['source', 'Omniscient Reader’s Viewpoint']])
  check('Vorgewählt ist nichts, was doppelt würde', rows.filter(chosenAtFirst).map((row) => row.hid), ['h1', 'h2', 'h4', 'hid-anderer'])
  const done = copyTitles(rows)
  check('Kopiert: einer neu, einer aufgefrischt, vier nur verknüpft', done, { added: 1, updated: 1, linked: 4 })
  check('… keiner steht zweimal da', useBooks.getState().books.map((item) => item.title).sort(), ['GANTZ!', 'Nana', 'Omniscient Reader’s Viewpoint'])
  check('… Sterne liegen bei dem Namen, den Sondra kennt', [prefsOf('Omniscient Reader’s Viewpoint').rating, prefsOf('Solo Leveling (Official)').rating], [3, 3])
  check('… und die Verknüpfung auch', comickLinkOf('Solo Leveling (Official)')?.hid, 'h2')
  useShelf.setState({ shelf: null })
  const alone = compareTitles([title('h5', 'Dorohedoro'), title('h6', 'Dorohedoro (Official)', 2), title('h7', 'Solo Leveling')])
  check('Der zweite von zweien allein gewählt wird kopiert, ein Titel aus dem eigenen Ordner auch', copyTitles(alone.filter((row) => row.hid !== 'h6')), { added: 2, updated: 0, linked: 0 })
}
void seriesKey

if (failures) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen`)
  process.exit(1)
}
console.log('\nDoppelte: alles in Ordnung')
process.exit(0)
