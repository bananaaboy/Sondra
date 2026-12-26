/**
 * Verification script for full backup & restore (`src/lib/fullBackup.ts`) under Node:
 * - Unencrypted export, secret exclusion, preview counters, restore on empty state, and non-destructive merge on prefilled state
 * - Encrypted export (PBKDF2-SHA-256 + XChaCha20-Poly1305), needsPassword detection, wrong password rejection, tamper detection, decrypt + merge
 * - Clean rejection of corrupted JSON, unknown formats, unsupported versions, and malformed encrypted envelopes
 */

class MemoryStorage {
  #map = new Map<string, string>()
  get length() {
    return this.#map.size
  }
  key(index: number) {
    return [...this.#map.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.#map.has(key) ? this.#map.get(key)! : null
  }
  setItem(key: string, value: string) {
    this.#map.set(key, String(value))
  }
  removeItem(key: string) {
    this.#map.delete(key)
  }
  clear() {
    this.#map.clear()
  }
}

const storage = new MemoryStorage()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = storage

const { createFullBackup, inspectFullBackup, applyFullBackup } = await import('../src/lib/fullBackup')
const { createMerkItem, merkItems, setMerkItems } = await import('../src/lib/merkliste')
const { saveStands, readStands } = await import('../src/lib/manga')
const { setSeriesPrefs, prefsOf, reloadSeriesPrefs, setKindPreset, readKindPresets } = await import('../src/lib/mangaSeries')
const { setLesen, getLesen } = await import('../src/lib/lesenStore')
const { applyProfileFile, createProfile, readProfileFile, useProfiles } = await import('../src/lib/profiles')
const { useCalendar } = await import('../src/lib/calendar')
const { clearJournal, note, readJournal, setWrappedLogOn, useWrappedLog } = await import('../src/lib/wrappedLog')
const { setAllFesttage, setFesttagChoice, useFesttage } = await import('../src/lib/festtage')
const { setHapticsEnabled } = await import('../src/lib/haptics')
const { readReaderDevice, setReaderDevice } = await import('../src/lib/readerDevice')
const { readThemeChoice } = await import('../src/lib/theme')
const { getLanguageOrder, setLanguageOrder } = await import('../src/lib/languages')
const { getDownloadChimeEnabled, setDownloadChimeEnabled } = await import('../src/lib/backgroundDownload')
const { setPauseOnMinimize, usePauseOnMinimize } = await import('../src/lib/pauseOnMinimize')
const { setArchiveRules, useArchiveRules } = await import('../src/lib/archive')
const {
  applyGalleryMeta,
  emptyGalleryMeta,
  isGalleryFavorite,
  readGalleryMeta,
  setGalleryFavorite,
} = await import('../src/lib/gallery')

let failures = 0
function check(label: string, ok: boolean, detail = '') {
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${detail ? ` — ${detail}` : ''}`)
}

function resetAllState() {
  storage.clear()
  setMerkItems([])
  setLesen('sondra:lesen:stand', '{}')
  setLesen('sondra:lesen:entfernt', '{}')
  setLesen('sondra:lesen:serien', '{}')
  setLesen('sondra:lesen:einstellungen', '{}')
  setLesen('sondra:comick:links', '{}')
  setLesen('sondra:lesen:arten', '{}')
  storage.removeItem('sondra:lesen:quellen')
  reloadSeriesPrefs()
  applyProfileFile(readProfileFile(null))
  useCalendar.setState({ events: [], saveFailed: false })
  setWrappedLogOn(true)
  clearJournal()
  setAllFesttage('season')
  setHapticsEnabled(true)
  setReaderDevice({ band: 'bottom', fullscreen: false, awake: true, dim: 0, warm: false, gap: false, trimMargins: false, autoSpeed: 2 })
  setKindPreset('desk', 'manga', null)
  setKindPreset('phone', 'manga', null)
  setLanguageOrder(['ger_sub', 'ger_dub', 'eng_sub'])
  setDownloadChimeEnabled(true)
  setPauseOnMinimize(false)
  setArchiveRules('merk', { done: null, dropped: null, idle: null })
  setArchiveRules('lesen', { done: null, dropped: null, idle: null })
  applyGalleryMeta(emptyGalleryMeta())
}

function plantSecrets() {
  storage.setItem('sondra:drive:token', JSON.stringify({ access_token: 'SECRET_DRIVE_TOKEN_999', expires_at: 9999999999 }))
  storage.setItem('sondra:drive', JSON.stringify({ email: 'secret@example.ch', autoDownloads: true }))
  storage.setItem('sondra:comick', JSON.stringify({ access: 'SECRET_COMICK_ACCESS', refresh: 'SECRET_COMICK_REFRESH' }))
  storage.setItem('sondra:anilist:settings', JSON.stringify({ anilistToken: 'SECRET_ANILIST_PAT', malToken: 'SECRET_MAL_PAT' }))
  storage.setItem('sondra:sperre', JSON.stringify({ v: 1, rounds: 600000, salt: 'SECRET_VAULT_SALT', wrapped: 'SECRET_VAULT_KEY', idle: 0 }))
  storage.setItem('sondra:sperre:fehl', JSON.stringify({ count: 3, at: 12345 }))
}

function populateRichFixture() {
  resetAllState()
  plantSecrets()

  // 1. Merkliste
  const frieren = createMerkItem({
    id: 'm-frieren',
    title: 'Frieren',
    url: 'https://aniworld.to/anime/stream/frieren',
    status: 'watching',
    season: 1,
    episode: 4,
    rating: 5,
    notes: 'Ruhig und stark',
    tags: ['Fantasy', 'Liebling'],
    updatedAt: 2000,
    seasons: [{ number: 1, episodes: 28, watched: [1, 2, 3] }],
    history: [{ id: 'wh-1', season: 1, episode: 3, at: 1950 }],
    airing: { weekday: 4, time: '18:00', remind: 15 },
    archive: { state: 'out', at: 1900 },
  })
  const dandadan = createMerkItem({
    id: 'm-dandadan',
    title: 'DanDaDan',
    status: 'done',
    season: 1,
    episode: 12,
    rating: 4,
    notes: 'Sicherung-Stand',
    tags: ['Action'],
    updatedAt: 1500,
    seasons: [{ number: 1, episodes: 12, watched: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }],
  })
  setMerkItems([frieren, dandadan])

  // 2. Lesen
  setSeriesPrefs('Berserk', { rating: 5, notes: 'Klassiker', status: 'reading', kind: 'manga', tags: ['Seinen'] })
  setSeriesPrefs('Solo Leveling', {
    rating: 4,
    kind: 'manhwa',
    reader: { mode: 'strip', width: 75, deskAt: 500, phone: { mode: 'strip', width: 100 }, phoneAt: 600 },
  })
  saveStands({
    'berserk|chapter 1': { page: 19, total: 20, at: 1000, mt: 2000 },
    'berserk|chapter 2': { page: 5, total: 22, at: 1100, mt: 2100 },
    'solo leveling|chapter 1': { page: 0, total: 1, at: 1, mt: 2200 },
  })
  setLesen(
    'sondra:lesen:quellen',
    JSON.stringify([
      { source: 'dex', sourceName: 'MangaDex', lang: 'en', url: '/m/1', title: 'Vagabond', thumbnail: null, added: 500 },
    ]),
  )

  // 3. Profiles
  createProfile({
    name: 'Schule',
    shape: 'flower',
    covers: false,
    merk: { mode: 'only', ids: ['m-frieren'], state: 'main' },
  })

  // 4. Calendar
  const events = [
    {
      id: 'kal-1',
      title: 'Anime-Abend',
      date: '2026-12-20',
      time: '20:15',
      repeat: 'weekly' as const,
      remind: 30,
      note: 'Staffel 1 weiter',
      updatedAt: 3000,
    },
    {
      id: 'kal-2',
      title: 'Manga-Band holen',
      date: '2026-12-22',
      repeat: 'none' as const,
      updatedAt: 2000,
    },
  ]
  storage.setItem('sondra:kalender', JSON.stringify(events))
  useCalendar.setState({ events, saveFailed: false })

  // 5. Wrapped journal
  const nowYear = new Date().getFullYear()
  const baseTs = new Date(nowYear, 5, 10, 12, 0, 0).getTime()
  note([
    { id: 'ep:m-frieren:1:1', t: baseTs, k: 'ep', ref: 'm-frieren', s: 'Frieren', n: 24 },
    { id: 'ch:berserk|chapter 1', t: baseTs + 1000, k: 'ch', ref: 'berserk|chapter 1', s: 'Berserk', n: 20 },
    { id: 'dl:clip-1', t: baseTs + 2000, k: 'dl', s: 'Frieren', n: 120_000_000 },
  ])

  // 6. Harmless settings
  storage.setItem('sondra:theme', 'dark')
  setFesttagChoice('halloween', 'always')
  setHapticsEnabled(false)
  setReaderDevice({ band: 'right', fullscreen: true, awake: false, dim: 0.3, warm: true, gap: true, trimMargins: true, autoSpeed: 4 })
  setKindPreset('phone', 'manga', { mode: 'strip', width: 100 })
  setLanguageOrder(['ger_dub', 'ger_sub', 'eng_sub'])
  setDownloadChimeEnabled(false)
  setPauseOnMinimize(true)
  storage.setItem(
    'sondra:download_prefs',
    JSON.stringify({ videoPref: '1080p', audioPref: 'lossless', folderScheme: 'jellyfin' }),
  )
  setArchiveRules('merk', { done: 30, dropped: 7, idle: null })

  // 7. Gallery favorites metadata (`sondra:galerie:meta`)
  setGalleryFavorite({ driveId: 'drv-fav-1' }, true, 2000)
  setGalleryFavorite({ id: 'local-img-1' }, true, 1500)
  setGalleryFavorite({ driveId: 'drv-unfav-1' }, false, 1800)
}

/* -- 1. Unencrypted export, secret exclusion, and preview inspection -------------------------------------------- */

populateRichFixture()
const fixedDate = new Date('2026-12-16T12:30:00.000Z')
const plain = await createFullBackup({ now: fixedDate })

check('Unverschlüsselter Export erzeugt .sondra-Dateinamen mit Datum', plain.filename === 'Sondra-Sicherung-2026-12-16.sondra', plain.filename)
check('Unverschlüsselter Export markiert encrypted=false', plain.encrypted === false)

const parsedEnvelope = JSON.parse(plain.text) as Record<string, unknown>
check(
  'Envelope hat kind=sondra-komplett und version=1',
  parsedEnvelope.kind === 'sondra-komplett' && parsedEnvelope.version === 1 && parsedEnvelope.encrypted === false,
)

const forbiddenTokens = [
  'SECRET_DRIVE_TOKEN_999',
  'SECRET_COMICK_ACCESS',
  'SECRET_COMICK_REFRESH',
  'SECRET_ANILIST_PAT',
  'SECRET_MAL_PAT',
  'SECRET_VAULT_SALT',
  'SECRET_VAULT_KEY',
  'secret@example.ch',
  'sondra:drive:token',
  'sondra:sperre',
  'sondra:anilist',
]
const leaked = forbiddenTokens.filter((token) => plain.text.includes(token))
check('Keine OAuth-, Token-, Konto- oder PIN-Daten landen im Export', leaked.length === 0, leaked.join(', '))

const inspectedPlain = await inspectFullBackup(plain.bytes)
check(
  'inspectFullBackup liest unverschlüsselte Datei mit exakten Zählern',
  inspectedPlain.ok &&
    !inspectedPlain.needsPassword &&
    inspectedPlain.summary.merklisteCount === 2 &&
    inspectedPlain.summary.lesenSeriesCount === 2 &&
    inspectedPlain.summary.lesenStandsCount === 3 &&
    inspectedPlain.summary.profilesCount === 2 &&
    inspectedPlain.summary.calendarCount === 2 &&
    inspectedPlain.summary.journalCount === 3 &&
    inspectedPlain.summary.galleryFavoritesCount === 2 &&
    inspectedPlain.summary.hasSettings === true &&
    inspectedPlain.payload.settings.readerDevice?.trimMargins === true &&
    inspectedPlain.summary.createdAt === '2026-12-16T12:30:00.000Z' &&
    inspectedPlain.summary.appVersion.length > 0,
  inspectedPlain.ok && !inspectedPlain.needsPassword ? JSON.stringify(inspectedPlain.summary) : JSON.stringify(inspectedPlain),
)

if (!inspectedPlain.ok || inspectedPlain.needsPassword) {
  console.error('Abbruch: unverschlüsselte Vorschau fehlgeschlagen')
  process.exit(1)
}

/* -- 2. Apply on empty state + idempotence ---------------------------------------------------------------------- */

resetAllState()
check(
  'Leerer Zustand vor dem Einlesen',
  merkItems().length === 0 &&
    Object.keys(readStands()).length === 0 &&
    useCalendar.getState().events.length === 0 &&
    readReaderDevice().trimMargins === false &&
    Object.keys(readGalleryMeta().items).length === 0,
)

const appliedEmpty = applyFullBackup(inspectedPlain.payload)
check(
  'Einlesen auf leerem Zustand übernimmt Merkliste vollständig',
  appliedEmpty.merkliste.added === 2 &&
    appliedEmpty.merkliste.saved &&
    merkItems().length === 2 &&
    merkItems().find((i) => i.id === 'm-frieren')?.notes === 'Ruhig und stark' &&
    merkItems().find((i) => i.id === 'm-frieren')?.airing?.time === '18:00' &&
    merkItems().find((i) => i.id === 'm-frieren')?.archive?.state === 'out',
)
check(
  'Einlesen auf leerem Zustand übernimmt Lesen-Serien, Stände und Quellen',
  prefsOf('Berserk').rating === 5 &&
    prefsOf('Berserk').notes === 'Klassiker' &&
    prefsOf('Solo Leveling').reader?.phone?.width === 100 &&
    readStands()['berserk|chapter 1']?.page === 19 &&
    readStands()['berserk|chapter 2']?.page === 5 &&
    JSON.parse(getLesen('sondra:lesen:quellen') ?? '[]').length === 1,
)
check(
  'Einlesen auf leerem Zustand übernimmt Profile',
  useProfiles.getState().file.profiles.length === 2 &&
    useProfiles.getState().file.profiles.some((p) => p.name === 'Schule' && p.covers === false),
)
check(
  'Einlesen auf leerem Zustand übernimmt Kalender-Termine',
  appliedEmpty.calendar.added === 2 &&
    useCalendar.getState().events.length === 2 &&
    useCalendar.getState().events.some((e) => e.id === 'kal-1' && e.title === 'Anime-Abend' && e.remind === 30),
)
check(
  'Einlesen auf leerem Zustand übernimmt Wrapped-Tagebuch',
  appliedEmpty.wrapped.added === 3 &&
    Object.values(readJournal()?.years ?? {}).flat().length === 3 &&
    useWrappedLog.getState().on === true,
)
const restoredDlPrefs = JSON.parse(storage.getItem('sondra:download_prefs') ?? '{}') as Record<string, unknown>
const restoredReaderDeviceRaw = JSON.parse(storage.getItem('sondra:leser:geraet') ?? '{}') as Record<string, unknown>
check(
  'Einlesen auf leerem Zustand übernimmt alle harmlosen Einstellungen (inkl. trimMargins)',
  readThemeChoice() === 'dark' &&
    useFesttage.getState().choices.halloween === 'always' &&
    storage.getItem('sondra:vibration') === 'off' &&
    readReaderDevice().band === 'right' &&
    readReaderDevice().fullscreen === true &&
    readReaderDevice().warm === true &&
    readReaderDevice().trimMargins === true &&
    restoredReaderDeviceRaw.trimMargins === true &&
    readReaderDevice().autoSpeed === 4 &&
    readKindPresets().phone.manga.mode === 'strip' &&
    getLanguageOrder()[0] === 'ger_dub' &&
    getDownloadChimeEnabled() === false &&
    usePauseOnMinimize.getState().on === true &&
    restoredDlPrefs.videoPref === '1080p' &&
    restoredDlPrefs.folderScheme === 'jellyfin' &&
    useArchiveRules.getState().merk.done === 30,
)
check(
  'Einlesen auf leerem Zustand übernimmt Galerie-Favoriten (inkl. Zeitstempel)',
  appliedEmpty.galleryMeta.changed === 3 &&
    appliedEmpty.galleryMeta.total === 3 &&
    isGalleryFavorite({ driveId: 'drv-fav-1' }) === true &&
    isGalleryFavorite({ id: 'local-img-1' }) === true &&
    isGalleryFavorite({ driveId: 'drv-unfav-1' }) === false &&
    readGalleryMeta().items['drive:drv-unfav-1']?.favoriteAt === 1800 &&
    storage.getItem('sondra:galerie:meta') !== null,
  JSON.stringify(appliedEmpty.galleryMeta),
)

const appliedAgain = applyFullBackup(inspectedPlain.payload)
check(
  'Wiederholtes Einlesen erzeugt keine Duplikate',
  appliedAgain.merkliste.added === 0 &&
    appliedAgain.merkliste.updated === 0 &&
    appliedAgain.calendar.added === 0 &&
    appliedAgain.calendar.updated === 0 &&
    appliedAgain.wrapped.added === 0 &&
    appliedAgain.galleryMeta.changed === 0 &&
    appliedAgain.galleryMeta.total === 3 &&
    merkItems().length === 2 &&
    useCalendar.getState().events.length === 2 &&
    Object.values(readJournal()?.years ?? {}).flat().length === 3,
)

/* -- 3. Merge semantics on prefilled state ---------------------------------------------------------------------- */

resetAllState()

// Prefill local items: one local-only, one newer than backup, one older than backup
setMerkItems([
  createMerkItem({ id: 'm-local-only', title: 'Nur Lokal', updatedAt: 5000, notes: 'Bleibt hier' }),
  createMerkItem({ id: 'm-frieren', title: 'Frieren', updatedAt: 9999, notes: 'Neuere lokale Notiz', status: 'done' }),
  createMerkItem({ id: 'm-dandadan', title: 'DanDaDan', updatedAt: 500, notes: 'Alte lokale Notiz', status: 'watching' }),
])

// Prefill Lesen: one local-only series, one newer stand on berserk|chapter 2, one local Quellen entry
setSeriesPrefs('Vinland Saga', { rating: 5, notes: 'Lokal' })
saveStands({
  'vinland saga|chapter 1': { page: 10, total: 10, at: 3000, mt: 8000 },
  'berserk|chapter 2': { page: 18, total: 22, at: 3500, mt: 9999 },
})
setLesen(
  'sondra:lesen:quellen',
  JSON.stringify([
    { source: 'dex', sourceName: 'MangaDex', lang: 'en', url: '/m/2', title: 'Monster', thumbnail: null, added: 700 },
  ]),
)

// Prefill Profiles: one local custom profile
createProfile({ name: 'Unterwegs', shape: 'gem', covers: true })

// Prefill Calendar: one local-only, one newer, one older
const prefilledEvents = [
  { id: 'kal-local', title: 'Lokaler Termin', date: '2026-12-24', repeat: 'none' as const, updatedAt: 4000 },
  { id: 'kal-1', title: 'Anime-Abend lokal neuer', date: '2026-12-20', repeat: 'weekly' as const, updatedAt: 9999 },
  { id: 'kal-2', title: 'Alter Titel', date: '2026-12-22', repeat: 'none' as const, updatedAt: 100 },
]
storage.setItem('sondra:kalender', JSON.stringify(prefilledEvents))
useCalendar.setState({ events: prefilledEvents, saveFailed: false })

// Prefill Wrapped journal: one local act + one overlapping id
const nowYear = new Date().getFullYear()
const localTs = new Date(nowYear, 4, 1, 10, 0, 0).getTime()
note([
  { id: 'ep:m-local-only:1:1', t: localTs, k: 'ep', ref: 'm-local-only', s: 'Nur Lokal', n: 24 },
  { id: 'ep:m-frieren:1:1', t: localTs, k: 'ep', ref: 'm-frieren', s: 'Frieren', n: 24 },
])

// Prefill Gallery favorites: one local-only, one newer local, one older local, one older local vs backup tombstone
setGalleryFavorite({ driveId: 'drv-local-only' }, true, 4000)
setGalleryFavorite({ driveId: 'drv-fav-1' }, false, 9000)
setGalleryFavorite({ id: 'local-img-1' }, false, 500)
setGalleryFavorite({ driveId: 'drv-unfav-1' }, true, 1000)

const mergedRes = applyFullBackup(inspectedPlain.payload)

const afterMerk = merkItems()
check(
  'Merge Merkliste: lokaler Eintrag bleibt, neuerer lokaler gewinnt, älterer wird aktualisiert',
  afterMerk.length === 3 &&
    afterMerk.find((i) => i.id === 'm-local-only')?.notes === 'Bleibt hier' &&
    afterMerk.find((i) => i.id === 'm-frieren')?.notes === 'Neuere lokale Notiz' &&
    afterMerk.find((i) => i.id === 'm-dandadan')?.notes === 'Sicherung-Stand' &&
    mergedRes.merkliste.kept === 1 &&
    mergedRes.merkliste.updated === 1,
  JSON.stringify(mergedRes.merkliste),
)

const afterStands = readStands()
const afterQuellen = JSON.parse(getLesen('sondra:lesen:quellen') ?? '[]') as { title: string }[]
check(
  'Merge Lesen: lokale Serie & neuerer Stand bleiben, Sicherungs-Stände & Quellen werden ergänzt',
  prefsOf('Vinland Saga').rating === 5 &&
    prefsOf('Berserk').rating === 5 &&
    afterStands['vinland saga|chapter 1']?.page === 10 &&
    afterStands['berserk|chapter 1']?.page === 19 &&
    afterStands['berserk|chapter 2']?.page === 18 &&
    afterQuellen.length === 2 &&
    afterQuellen.some((b) => b.title === 'Monster') &&
    afterQuellen.some((b) => b.title === 'Vagabond'),
)

const afterProfileNames = useProfiles.getState().file.profiles.map((p) => p.name)
check(
  'Merge Profile: Hauptprofil, lokales Profil und Sicherungs-Profil vereint',
  afterProfileNames.length === 3 && afterProfileNames.includes('Unterwegs') && afterProfileNames.includes('Schule'),
  afterProfileNames.join(', '),
)

const afterCal = useCalendar.getState().events
check(
  'Merge Kalender: lokaler Termin bleibt, neuerer lokaler gewinnt, älterer wird aktualisiert',
  afterCal.length === 3 &&
    afterCal.find((e) => e.id === 'kal-local')?.title === 'Lokaler Termin' &&
    afterCal.find((e) => e.id === 'kal-1')?.title === 'Anime-Abend lokal neuer' &&
    afterCal.find((e) => e.id === 'kal-2')?.title === 'Manga-Band holen' &&
    mergedRes.calendar.kept === 1 &&
    mergedRes.calendar.updated === 1,
  JSON.stringify(mergedRes.calendar),
)

const afterJournalActs = Object.values(readJournal()?.years ?? {}).flat()
check(
  'Merge Wrapped-Tagebuch: dedupliziert nach id und behält lokale Einträge',
  afterJournalActs.length === 4 &&
    mergedRes.wrapped.added === 2 &&
    afterJournalActs.some((a) => a.id === 'ep:m-local-only:1:1'),
  `total=${afterJournalActs.length}, added=${mergedRes.wrapped.added}`,
)

const afterGalleryMeta = readGalleryMeta()
check(
  'Merge Galerie-Favoriten: lokaler Favorit bleibt, neuerer Zeitstempel gewinnt je Schlüssel',
  mergedRes.galleryMeta.changed === 2 &&
    mergedRes.galleryMeta.total === 4 &&
    isGalleryFavorite({ driveId: 'drv-local-only' }) === true &&
    isGalleryFavorite({ driveId: 'drv-fav-1' }) === false &&
    afterGalleryMeta.items['drive:drv-fav-1']?.favoriteAt === 9000 &&
    isGalleryFavorite({ id: 'local-img-1' }) === true &&
    afterGalleryMeta.items['local:local-img-1']?.favoriteAt === 1500 &&
    isGalleryFavorite({ driveId: 'drv-unfav-1' }) === false &&
    afterGalleryMeta.items['drive:drv-unfav-1']?.favoriteAt === 1800,
  JSON.stringify(mergedRes.galleryMeta),
)

/* -- 4. Encrypted export, unlock, wrong password, tamper detection, wrapped off-flag --------------------------- */

populateRichFixture()
// Also verify that wrapped `on: false` with existing journal acts restores both acts and `on: false`
setWrappedLogOn(false)

const secretPass = 'Sondra-PIN-2026!ü'
const encrypted = await createFullBackup({ password: secretPass, now: fixedDate })
const encJson = JSON.parse(encrypted.text) as Record<string, unknown>

check(
  'Verschlüsseltes Envelope hat alle Krypto-Felder (PBKDF2 600000 + XChaCha20-Poly1305)',
  encrypted.encrypted === true &&
    encJson.kind === 'sondra-komplett' &&
    encJson.version === 1 &&
    encJson.encrypted === true &&
    encJson.kdf === 'pbkdf2-sha256' &&
    encJson.iterations === 600_000 &&
    encJson.cipher === 'xchacha20poly1305' &&
    typeof encJson.salt === 'string' &&
    typeof encJson.nonce === 'string' &&
    typeof encJson.ciphertext === 'string' &&
    !('payload' in encJson),
)

check(
  'Verschlüsselter Export enthält keinen Klartext der Nutzerdaten oder Secrets',
  !encrypted.text.includes('Frieren') &&
    !encrypted.text.includes('Berserk') &&
    !encrypted.text.includes('Anime-Abend') &&
    !encrypted.text.includes('drv-fav-1') &&
    !encrypted.text.includes('SECRET_DRIVE_TOKEN_999'),
)

const lockedPreview = await inspectFullBackup(encrypted.text)
check(
  'inspectFullBackup ohne Passwort meldet needsPassword=true mit Metadaten',
  lockedPreview.ok === true &&
    lockedPreview.needsPassword === true &&
    lockedPreview.createdAt === '2026-12-16T12:30:00.000Z' &&
    lockedPreview.appVersion.length > 0,
  JSON.stringify(lockedPreview),
)

const wrongPass = await inspectFullBackup(encrypted.text, 'falsches-passwort')
check(
  'inspectFullBackup mit falschem Passwort liefert klaren deutschen Fehler',
  wrongPass.ok === false && wrongPass.wrongPassword === true && wrongPass.error.includes('stimmt nicht'),
  JSON.stringify(wrongPass),
)

// Tamper ciphertext byte
const tamperedObj = { ...encJson, ciphertext: String(encJson.ciphertext).slice(0, -4) + 'AAAA' }
const tamperedRes = await inspectFullBackup(JSON.stringify(tamperedObj), secretPass)
check('Manipulierter Ciphertext wird abgelehnt', tamperedRes.ok === false)

// One made before 1.3.13: 200 000 rounds, and a password of four characters was enough. It must open as ever.
{
  const { xchacha20poly1305 } = await import('@noble/ciphers/chacha.js')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const nonce = crypto.getRandomValues(new Uint8Array(24))
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode('1234'), 'PBKDF2', false, ['deriveBits'])
  const key = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 200_000 }, base, 256))
  const open = JSON.parse((await createFullBackup({ now: fixedDate })).text) as { payload: unknown }
  const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
  const old = { ...encJson, appVersion: '1.3.12', iterations: 200_000, salt: text(salt), nonce: text(nonce), ciphertext: text(xchacha20poly1305(key, nonce).encrypt(new TextEncoder().encode(JSON.stringify(open.payload)))) }
  const seen = await inspectFullBackup(JSON.stringify(old), '1234')
  check('Eine Sicherung von vor 1.3.13 (200000 Runden, vier Zeichen) geht weiter auf', seen.ok === true && !seen.needsPassword && seen.summary.merklisteCount === 2, JSON.stringify(seen).slice(0, 200))
}

const unlocked = await inspectFullBackup(encrypted.bytes, secretPass)
check(
  'inspectFullBackup mit richtigem Passwort entschlüsselt und liefert exakte Zähler',
  unlocked.ok === true &&
    !unlocked.needsPassword &&
    unlocked.encrypted === true &&
    unlocked.summary.merklisteCount === 2 &&
    unlocked.summary.lesenSeriesCount === 2 &&
    unlocked.summary.lesenStandsCount === 3 &&
    unlocked.summary.profilesCount === 2 &&
    unlocked.summary.calendarCount === 2 &&
    unlocked.summary.journalCount === 3 &&
    unlocked.summary.galleryFavoritesCount === 2 &&
    unlocked.summary.hasSettings === true &&
    unlocked.payload.settings.readerDevice?.trimMargins === true,
)

if (unlocked.ok && !unlocked.needsPassword) {
  resetAllState()
  const appliedEnc = applyFullBackup(unlocked.payload)
  check(
    'Entschlüsselte Sicherung wird sauber übernommen (inkl. wrapped.on=false, trimMargins & Galerie-Favoriten)',
    appliedEnc.merkliste.added === 2 &&
      appliedEnc.wrapped.added === 3 &&
      appliedEnc.wrapped.on === false &&
      useWrappedLog.getState().on === false &&
      Object.values(readJournal()?.years ?? {}).flat().length === 3 &&
      merkItems().length === 2 &&
      useCalendar.getState().events.length === 2 &&
      readReaderDevice().trimMargins === true &&
      appliedEnc.galleryMeta.changed === 3 &&
      isGalleryFavorite({ driveId: 'drv-fav-1' }) === true &&
      isGalleryFavorite({ id: 'local-img-1' }) === true,
  )
}

/* -- 5. Backward compatibility with older backups (without trimMargins or galleryMeta) ------------------------- */

resetAllState()
setReaderDevice({ band: 'right', fullscreen: false, awake: true, dim: 0, warm: false, gap: false, trimMargins: true, autoSpeed: 2 })
setGalleryFavorite({ driveId: 'drv-keep-legacy' }, true, 7000)

const legacyBackupText = JSON.stringify({
  kind: 'sondra-komplett',
  version: 1,
  encrypted: false,
  createdAt: '2026-10-01T10:00:00.000Z',
  appVersion: '1.3.5',
  payload: {
    merkliste: { items: [] },
    settings: {
      readerDevice: { band: 'left', fullscreen: false, awake: true, dim: 0.2, warm: false, gap: true, autoSpeed: 3 },
    },
  },
})
const legacyInspected = await inspectFullBackup(legacyBackupText)
check(
  'Alte Sicherung ohne trimMargins und ohne galleryMeta bleibt abwärtskompatibel',
  legacyInspected.ok &&
    !legacyInspected.needsPassword &&
    legacyInspected.summary.galleryFavoritesCount === 0 &&
    legacyInspected.payload.galleryMeta === undefined &&
    legacyInspected.payload.settings.readerDevice?.trimMargins === false,
)
if (legacyInspected.ok && !legacyInspected.needsPassword) {
  const appliedLegacy = applyFullBackup(legacyInspected.payload)
  check(
    'Einlesen alter Sicherung setzt trimMargins auf Standard (false) und lässt lokale Galerie-Favoriten unberührt',
    readReaderDevice().band === 'left' &&
      readReaderDevice().trimMargins === false &&
      appliedLegacy.galleryMeta.changed === 0 &&
      isGalleryFavorite({ driveId: 'drv-keep-legacy' }) === true,
  )
}

/* -- 6. Corrupted inputs & wrong formats ------------------------------------------------------------------------ */

const badEmpty = await inspectFullBackup('')
check('Leere Datei wird abgelehnt', !badEmpty.ok && badEmpty.error.length > 0)

const badJson = await inspectFullBackup('{nicht-valides-json')
check('Kaputtes JSON wird abgelehnt', !badJson.ok && badJson.error.includes('JSON'))

const wrongKind = await inspectFullBackup(JSON.stringify({ kind: 'sondra-merkliste', version: 1, items: [] }))
check('Anderes Sondra-Format (z. B. nur Merkliste) wird abgelehnt', !wrongKind.ok && wrongKind.error.includes('Komplett-Sicherung'))

const futureVer = await inspectFullBackup(JSON.stringify({ kind: 'sondra-komplett', version: 99, encrypted: false, payload: {} }))
check('Unbekannte Sicherungsversion wird abgelehnt', !futureVer.ok && futureVer.error.includes('Fassung'))

const emptyPayload = await inspectFullBackup(JSON.stringify({ kind: 'sondra-komplett', version: 1, encrypted: false, payload: { unbekannt: 1 } }))
check('Leeres oder fremdes Payload wird abgelehnt', !emptyPayload.ok)

const badEncrypted = await inspectFullBackup(
  JSON.stringify({ kind: 'sondra-komplett', version: 1, encrypted: true, kdf: 'pbkdf2-sha256', iterations: 5, cipher: 'xchacha20poly1305', salt: 'AA==', nonce: 'AA==', ciphertext: 'AA==' }),
)
check('Unvollständiges/schwaches verschlüsseltes Envelope wird abgelehnt', !badEncrypted.ok)

if (failures > 0) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('\nKomplett-Sicherung: alle Prüfungen grün.')
process.exit(0)
