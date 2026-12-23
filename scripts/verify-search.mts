/**
 * Verification tests for `src/lib/globalSearch.ts` under Node:
 * normalization, umlauts/accents/digraphs, multi-word AND matching, ranking,
 * all 6 categories (Merkliste, Lesen, Galerie, Einstellungen, session files,
 * tools), profile isolation, quick-pick mode, empty matches and events.
 *
 *   npx esbuild scripts/verify-search.mts --bundle --platform=node --format=esm --log-level=warning --outfile=node_modules/.verify-search.mjs && node node_modules/.verify-search.mjs
 */

import {
  collectLesenItems,
  foldSearchText,
  formatMerkBadge,
  OPEN_GALERIE_EVENT,
  OPEN_GALERIE_STORAGE_KEY,
  OPEN_LESEN_EVENT,
  OPEN_LESEN_STORAGE_KEY,
  OPEN_PALETTE_EVENT,
  openCommandPalette,
  searchGlobal,
  SETTINGS_ENTRIES,
  type GalerieSearchFolder,
  type GlobalSearchInput,
  type MerkSearchItem,
  type SessionFileSearchItem,
} from '../src/lib/globalSearch'

let passed = 0
let failed = 0

function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed += 1
    console.log(`  ok  ${name}`)
  } else {
    failed += 1
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

/* -------------------------------------------------------------------------- */
/* Test fixtures                                                               */
/* -------------------------------------------------------------------------- */

const merkliste: MerkSearchItem[] = [
  {
    id: 'm-frieren',
    title: 'Frieren: Nach dem Ende der Reise',
    season: 1,
    episode: 4,
    status: 'watching',
    updatedAt: 5000,
    lastOpenedAt: 9000,
    tags: ['Anime', 'Fantasy'],
    notes: 'Ruhige Musik, sehr stark',
  },
  {
    id: 'm-cafe',
    title: 'Café Terrace and Its Goddesses',
    season: 2,
    episode: 7,
    status: 'paused',
    updatedAt: 3000,
  },
  {
    id: 'm-film',
    title: 'Prinzessin Mononoke',
    season: 0,
    episode: 1,
    status: 'done',
    updatedAt: 2000,
    seasons: [{ number: 0, episodes: 1, watched: [1] }],
  },
  {
    id: 'm-later',
    title: 'Vinland Saga',
    season: 1,
    episode: 1,
    status: 'later',
    updatedAt: 1000,
  },
]

const lesen = collectLesenItems({
  scanSeries: [
    {
      id: 'downloads/Asura/Solo Leveling',
      title: 'Solo Leveling',
      chapterTitles: ['Chapter 1', 'Chapter 2', 'Chapter 3'],
    },
    {
      id: 'local/Geheim Manga',
      title: 'Geheim Manga',
      chapterTitles: ['Kapitel 1'],
    },
  ],
  titles: ['Frieren Manga', 'Berserk', 'Café Liebe'],
  prefsMap: {
    'solo leveling': { kind: 'manhwa', tags: ['Action'], updatedAt: 4000 },
    'frieren manga': { name: 'Frieren (Lesen)', kind: 'manga', status: 'reading', updatedAt: 7000 },
    berserk: { kind: 'manga', status: 'paused', notes: 'Band 12 pausiert', updatedAt: 2000 },
    'geheim manga': { kind: 'manga', updatedAt: 1000 },
  },
  stands: {
    'solo leveling|chapter 1': { page: 19, total: 20, at: 6000 },
    'solo leveling|chapter 2': { page: 4, total: 18, at: 8500 },
    'frieren manga|kapitel 10': { page: 15, total: 16, at: 8000 },
    // Belongs to another profile with own progress — must be ignored for main prefix ''.
    '@schule@berserk|chapter 1': { page: 9, total: 10, at: 9999 },
  },
  standPrefix: '',
  isVisible: (key) => key !== 'geheim manga',
})

const galerie: GalerieSearchFolder[] = [
  { id: 'screenshots', name: 'Screenshots', kind: 'app' },
  { id: 'f-fav', name: 'Lieblingsbilder', kind: 'app', driveId: 'drv-123' },
  { id: 'f-cam', name: 'Kamera Zürich', kind: 'device' },
]

const files: SessionFileSearchItem[] = [
  { id: 'a-1', name: 'Podcast_Folge_12.mp3', kind: 'audio', sizeBytes: 4_800_000, mime: 'audio/mpeg' },
  { id: 'a-2', name: 'Urlaub_Schnitt.mp4', kind: 'video', sizeBytes: 52_000_000, mime: 'video/mp4' },
  { id: 'a-3', name: 'Cover_Überarbeitung.png', kind: 'image', sizeBytes: 420_000, mime: 'image/png' },
]

const fullInput: GlobalSearchInput = {
  merkliste,
  lesen,
  galerie,
  files,
  activeFileId: 'a-1',
  activeFileKind: 'audio',
}

/* -------------------------------------------------------------------------- */
/* 1. Normalization, umlauts, accents & sharp-s folding                        */
/* -------------------------------------------------------------------------- */

check('foldSearchText strips accents and folds case', foldSearchText('  Café Über  ') === 'cafe uber')
check('foldSearchText maps sharp-s (U+00DF) to ss', foldSearchText('Gr\u00f6\u00dfe') === 'grosse')

const cafeHits = searchGlobal('cafe', fullInput)
check(
  'Accent-free "cafe" finds "Café Terrace" in Merkliste and "Café Liebe" in Lesen',
  cafeHits.flat.some((r) => r.id === 'merkliste:m-cafe') && cafeHits.flat.some((r) => r.id === 'lesen:café liebe'.replace('é', 'e') || r.title === 'Café Liebe'),
  JSON.stringify(cafeHits.flat.map((r) => r.title)),
)

const geraeteAscii = searchGlobal('geraete', fullInput)
const geraeteNoUmlaut = searchGlobal('gerate', fullInput)
const geraeteUmlaut = searchGlobal('Geräte', fullInput)
check(
  'Umlaut/digraph variants "geraete", "gerate", "Geräte" all find Einstellungen -> Geräte',
  geraeteAscii.flat.some((r) => r.id === 'einstellungen:geraete') &&
    geraeteNoUmlaut.flat.some((r) => r.id === 'einstellungen:geraete') &&
    geraeteUmlaut.flat.some((r) => r.id === 'einstellungen:geraete'),
)

const ueberAscii = searchGlobal('ueber', fullInput)
const ueberNoUmlaut = searchGlobal('uber', fullInput)
check(
  'Umlaut/digraph variants "ueber" and "uber" find Einstellungen -> Über Sondra',
  ueberAscii.flat.some((r) => r.id === 'einstellungen:ueber') &&
    ueberNoUmlaut.flat.some((r) => r.id === 'einstellungen:ueber'),
)

const zurichHits = searchGlobal('zurich', fullInput)
check(
  'Accent-free "zurich" finds Galerie folder "Kamera Zürich"',
  zurichHits.flat.some((r) => r.id === 'galerie:f-cam'),
)

const grosseHits = searchGlobal('groesse', fullInput)
check(
  'Swiss digraph "groesse" matches action with German spelling in actions.ts',
  grosseHits.flat.some((r) => r.action.kind === 'werkzeug' && (r.action.actionId === 'image-resize' || r.action.actionId === 'image-compress')),
)

/* -------------------------------------------------------------------------- */
/* 2. Merkliste search, stand formatting & action payload                      */
/* -------------------------------------------------------------------------- */

check('formatMerkBadge formats watching episode as S1 · F4', formatMerkBadge(merkliste[0]) === 'S1 · F4')
check('formatMerkBadge formats done entry with watched count', formatMerkBadge(merkliste[2]) === '1 gesehen')
check('formatMerkBadge omits default S1·F1 badge on unstarted later entry', formatMerkBadge(merkliste[3]) === undefined)

const frierenHits = searchGlobal('frieren', fullInput)
const frierenMerk = frierenHits.flat.find((r) => r.id === 'merkliste:m-frieren')
check(
  'Merkliste match includes stand badge S1 · F4 and merkliste action',
  Boolean(frierenMerk && frierenMerk.badge === 'S1 · F4' && frierenMerk.action.kind === 'merkliste' && frierenMerk.action.itemId === 'm-frieren'),
)

const frierenStandHits = searchGlobal('frieren s1 f4', fullInput)
check(
  'Multi-word search "frieren s1 f4" narrows down to the matching Merkliste item',
  frierenStandHits.flat.length === 1 && frierenStandHits.flat[0].id === 'merkliste:m-frieren',
)

const noteHits = searchGlobal('ruhige musik', fullInput)
check('Merkliste notes are searchable', noteHits.flat.some((r) => r.id === 'merkliste:m-frieren'))

/* -------------------------------------------------------------------------- */
/* 3. Lesen collector, profile filtering, rename & progress                    */
/* -------------------------------------------------------------------------- */

check('Profile visibility hides "Geheim Manga" from Lesen items', !lesen.some((item) => item.title === 'Geheim Manga'))

const solo = lesen.find((item) => item.title === 'Solo Leveling')
check(
  'collectLesenItems preserves exact scan seriesId, chapter count and mid-chapter page',
  Boolean(
    solo &&
      solo.seriesId === 'downloads/Asura/Solo Leveling' &&
      solo.readChapters === 1 &&
      solo.totalChapters === 3 &&
      solo.currentPage === 4 &&
      solo.currentTotalPages === 18 &&
      solo.status === 'reading',
  ),
  JSON.stringify(solo),
)

const berserk = lesen.find((item) => item.title === 'Berserk')
check(
  'Main profile ignores @schule@ stand entries when counting read chapters',
  Boolean(berserk && berserk.readChapters === 0),
)

const schuleLesen = collectLesenItems({
  titles: ['Berserk'],
  stands: {
    '@schule@berserk|chapter 1': { page: 9, total: 10, at: 9999 },
    'berserk|chapter 2': { page: 9, total: 10, at: 5000 },
  },
  standPrefix: '@schule@',
})
check(
  'Profile with own progress reads only its own standPrefix',
  schuleLesen.length === 1 && schuleLesen[0].readChapters === 1 && schuleLesen[0].status === 'reading',
)

const soloHits = searchGlobal('solo leveling', fullInput)
const soloHit = soloHits.flat[0]
check(
  'Lesen search ranks exact match first with progress badge and lesen action',
  Boolean(
    soloHit &&
      soloHit.category === 'lesen' &&
      soloHit.badge === '1/3 · S. 5' &&
      soloHit.action.kind === 'lesen' &&
      soloHit.action.title === 'Solo Leveling' &&
      soloHit.action.seriesId === 'downloads/Asura/Solo Leveling',
  ),
  JSON.stringify(soloHit),
)

const renamedHits = searchGlobal('frieren manga', fullInput)
check(
  'Renamed Lesen series matches by original folder title and displays custom name',
  renamedHits.flat.some(
    (r) =>
      r.category === 'lesen' &&
      r.title === 'Frieren (Lesen)' &&
      r.action.kind === 'lesen' &&
      r.action.title === 'Frieren Manga',
  ),
)

/* -------------------------------------------------------------------------- */
/* 4. Galerie folders                                                          */
/* -------------------------------------------------------------------------- */

const shotHits = searchGlobal('screenshots', fullInput)
check(
  '"screenshots" ranks Galerie -> Screenshots as #1 result',
  Boolean(
    shotHits.flat[0] &&
      shotHits.flat[0].category === 'galerie' &&
      shotHits.flat[0].action.kind === 'galerie' &&
      shotHits.flat[0].action.folderId === 'screenshots',
  ),
  JSON.stringify(shotHits.flat[0]),
)

const favFolderHits = searchGlobal('lieblingsbilder', fullInput)
check(
  'Custom Drive gallery folder shows Drive hint and opens by folderId',
  Boolean(
    favFolderHits.flat[0] &&
      favFolderHits.flat[0].subtitle.includes('Drive') &&
      favFolderHits.flat[0].action.kind === 'galerie' &&
      favFolderHits.flat[0].action.folderId === 'f-fav',
  ),
)

/* -------------------------------------------------------------------------- */
/* 5. Settings parts & keywords                                                */
/* -------------------------------------------------------------------------- */

check('All 9 SettingsDialog parts are indexed', SETTINGS_ENTRIES.length === 9)

const settingsChecks: [string, string][] = [
  ['Festtage', 'darstellung'],
  ['Halloween', 'darstellung'],
  ['Schnee', 'darstellung'],
  ['Dunkel', 'darstellung'],
  ['Hell', 'darstellung'],
  ['Vibration', 'darstellung'],
  ['Sicherung', 'ueber'],
  ['Backup', 'ueber'],
  ['Wrapped', 'ueber'],
  ['PIN', 'pin'],
  ['Sperre', 'pin'],
  ['Profil', 'profile'],
  ['Drive', 'drive'],
  ['Randbeschnitt', 'lesen'],
  ['Pausieren', 'abspielen'],
  ['Geräte', 'geraete'],
]

for (const [term, expectedPart] of settingsChecks) {
  const res = searchGlobal(term, fullInput)
  const settingsGroup = res.groups.find((g) => g.category === 'einstellungen')
  check(
    `Settings keyword "${term}" hits part "${expectedPart}"`,
    Boolean(
      settingsGroup &&
        settingsGroup.items[0]?.action.kind === 'einstellungen' &&
        settingsGroup.items[0].action.part === expectedPart,
    ),
    JSON.stringify(settingsGroup?.items.map((i) => i.id)),
  )
}

/* -------------------------------------------------------------------------- */
/* 6. Tools, multi-word AND, active file kind prioritization & session files   */
/* -------------------------------------------------------------------------- */

const videoCut = searchGlobal('video schneiden', fullInput)
check(
  'Multi-word "video schneiden" ranks Video zuschneiden #1 and excludes Ton schneiden',
  videoCut.flat[0]?.action.kind === 'werkzeug' &&
    videoCut.flat[0].action.actionId === 'video-trim' &&
    !videoCut.flat.some((r) => r.id === 'werkzeug:audio-cut'),
  JSON.stringify(videoCut.flat.map((r) => r.id)),
)

const cutAudio = searchGlobal('schneiden', { ...fullInput, activeFileKind: 'audio' })
const cutAudioTools = cutAudio.groups.find((g) => g.category === 'werkzeuge')?.items ?? []
check(
  'With active audio file, "schneiden" ranks Ton schneiden ahead of Video zuschneiden and dims non-fitting tools',
  cutAudioTools[0]?.id === 'werkzeug:audio-cut' &&
    cutAudioTools.some((t) => t.id === 'werkzeug:video-trim' && t.dimmed === true),
  JSON.stringify(cutAudioTools.map((t) => ({ id: t.id, dimmed: t.dimmed, score: t.score }))),
)

const cutVideo = searchGlobal('schneiden', { ...fullInput, activeFileKind: 'video' })
const cutVideoTools = cutVideo.groups.find((g) => g.category === 'werkzeuge')?.items ?? []
check(
  'With active video file, "schneiden" ranks Video zuschneiden ahead of Ton schneiden',
  cutVideoTools[0]?.id === 'werkzeug:video-trim' &&
    cutVideoTools.some((t) => t.id === 'werkzeug:audio-cut' && t.dimmed === true),
  JSON.stringify(cutVideoTools.map((t) => ({ id: t.id, dimmed: t.dimmed, score: t.score }))),
)

const mp3Hits = searchGlobal('mp3', fullInput)
check(
  '"mp3" finds both open session file Podcast_Folge_12.mp3 and converter tool',
  mp3Hits.flat.some((r) => r.id === 'datei:a-1') && mp3Hits.flat.some((r) => r.id === 'werkzeug:convert-audio'),
)

const kalenderHits = searchGlobal('kalender', fullInput)
check(
  '"kalender" finds top-level Kalender panel in Werkzeuge',
  kalenderHits.flat.some((r) => r.action.kind === 'werkzeug' && r.action.panel === 'calendar'),
)

/* -------------------------------------------------------------------------- */
/* 7. Ranking: exact title > prefix > substring > keyword                      */
/* -------------------------------------------------------------------------- */

const rankInput: GlobalSearchInput = {
  merkliste: [
    { id: 'sub', title: 'Supernova Arc', season: 1, episode: 1, status: 'watching', updatedAt: 1000 },
    { id: 'pref', title: 'Arcane: League', season: 1, episode: 1, status: 'watching', updatedAt: 1000 },
    { id: 'exact', title: 'Arc', season: 1, episode: 1, status: 'watching', updatedAt: 1000 },
    { id: 'kw', title: 'Andere Serie', season: 1, episode: 1, status: 'watching', updatedAt: 1000, tags: ['arc'] },
  ],
}
const rankRes = searchGlobal('arc', rankInput)
const merkIds = (rankRes.groups.find((g) => g.category === 'merkliste')?.items ?? []).map((i) => i.id)
check(
  'Ranking orders exact title > prefix > word-prefix > keyword',
  merkIds.join(',') === 'merkliste:exact,merkliste:pref,merkliste:sub,merkliste:kw',
  merkIds.join(','),
)

/* -------------------------------------------------------------------------- */
/* 8. Quick-pick (empty query) & empty results                                 */
/* -------------------------------------------------------------------------- */

const quick = searchGlobal('   ', fullInput)
check(
  'Empty query returns quick-pick with all populated categories and watching/reading first',
  quick.isQuickPick === true &&
    quick.groups.length === 6 &&
    quick.groups.find((g) => g.category === 'merkliste')?.items[0]?.id === 'merkliste:m-frieren' &&
    quick.groups.find((g) => g.category === 'lesen')?.items[0]?.title === 'Solo Leveling' &&
    quick.flat.length === quick.groups.reduce((sum, g) => sum + g.items.length, 0),
)

const empty = searchGlobal('zxqv-nicht-existent-404', fullInput)
check(
  'Unknown query returns empty groups and empty flat list',
  empty.isQuickPick === false && empty.groups.length === 0 && empty.flat.length === 0,
)

/* -------------------------------------------------------------------------- */
/* 9. Event constants & openCommandPalette                                     */
/* -------------------------------------------------------------------------- */

check(
  'Event and storage key contracts match Sondra panels',
  OPEN_PALETTE_EVENT === 'sondra:suche' &&
    OPEN_LESEN_EVENT === 'sondra:lesen-open' &&
    OPEN_LESEN_STORAGE_KEY === 'sondra:open-lesen' &&
    OPEN_GALERIE_EVENT === 'sondra:galerie-open' &&
    OPEN_GALERIE_STORAGE_KEY === 'sondra:open-galerie',
)

let dispatchedEvent = ''
const fakeWindow = {
  dispatchEvent(event: Event) {
    dispatchedEvent = event.type
    return true
  },
}
;(globalThis as { window?: unknown }).window = fakeWindow
openCommandPalette()
delete (globalThis as { window?: unknown }).window
check('openCommandPalette dispatches sondra:suche event on window', dispatchedEvent === 'sondra:suche')

/* -------------------------------------------------------------------------- */

console.log(`\nverify-search: ${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
