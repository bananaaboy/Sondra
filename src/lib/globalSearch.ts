/**
 * Global search and ranking across everything Sondra holds: Merkliste, Lesen,
 * Galerie folders, Settings parts, open session files and all tools.
 *
 * Kept pure (no DOM, IndexedDB or heavy decoder imports) so the command palette
 * stays light and Node tests can verify every ranking rule directly.
 */

import { ACTIONS, GROUP_LABEL, type ToolAction, type ToolGroup } from './actions'
import { formatBytes } from './format'
import type { ShapeName } from './shapes'
import type { AssetKind, PanelId } from '../state/store'

/* -------------------------------------------------------------------------- */
/* Cross-component events and session handoff keys                             */
/* -------------------------------------------------------------------------- */

/** Dispatched on `window` to open the global command palette from anywhere. */
export const OPEN_PALETTE_EVENT = 'sondra:suche'

/** Dispatched on `window` when global search jumps straight to a Lesen series. */
export const OPEN_LESEN_EVENT = 'sondra:lesen-open'
/** Read by `LesenPanel` on mount after switching panels from global search. */
export const OPEN_LESEN_STORAGE_KEY = 'sondra:open-lesen'

/** Dispatched on `window` when global search jumps straight to a Galerie folder. */
export const OPEN_GALERIE_EVENT = 'sondra:galerie-open'
/** Read by `GalleryPanel` on mount after switching panels from global search. */
export const OPEN_GALERIE_STORAGE_KEY = 'sondra:open-galerie'

/** Opens the global search palette from any component or button. */
export function openCommandPalette(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))
}

/* -------------------------------------------------------------------------- */
/* Types                                                                       */
/* -------------------------------------------------------------------------- */

export type SearchCategory =
  | 'merkliste'
  | 'lesen'
  | 'galerie'
  | 'einstellungen'
  | 'dateien'
  | 'werkzeuge'

export type SettingsPartId =
  | 'darstellung'
  | 'drive'
  | 'profile'
  | 'pin'
  | 'geraete'
  | 'lesen'
  | 'abspielen'
  | 'speicher'
  | 'ueber'

export type MerkStatusLike = 'watching' | 'ongoing' | 'hiatus' | 'upcoming' | 'later' | 'paused' | 'done' | 'dropped'
export type LesenStatusLike = 'reading' | 'later' | 'paused' | 'done' | 'dropped'
export type LesenKindLike = 'manga' | 'manhwa' | 'comic'

export interface MerkSearchItem {
  id: string
  title: string
  season: number
  episode: number | null
  status?: MerkStatusLike
  updatedAt: number
  lastOpenedAt?: number
  seasons?: { number: number; episodes: number | null; watched: number[] }[]
  tags?: string[]
  notes?: string
  url?: string
}

export interface LesenStandLike {
  page: number
  total: number
  at: number
}

export interface LesenPrefsLike {
  name?: string
  kind?: LesenKindLike
  status?: LesenStatusLike
  tags?: string[]
  notes?: string
  rating?: number
  updatedAt?: number
}

export interface LesenScanSeriesLike {
  id: string
  title: string
  chapterTitles: readonly string[]
  source?: string
}

export interface LesenSearchItem {
  /** Canonical library/folder title used to match inside LesenPanel. */
  title: string
  /** Display title (custom rename when set, otherwise `title`). */
  displayTitle: string
  /** Exact `Series.id` when known from a cached scan, else normalized series key. */
  seriesId: string
  status: LesenStatusLike
  readChapters: number
  totalChapters: number | null
  currentPage?: number
  currentTotalPages?: number
  lastReadAt: number
  kind?: LesenKindLike
  tags?: string[]
  notes?: string
}

export interface GalerieSearchFolder {
  id: string
  name: string
  kind: 'app' | 'device'
  driveId?: string
}

export interface SessionFileSearchItem {
  id: string
  name: string
  kind: AssetKind
  sizeBytes: number
  mime?: string
}

export interface SettingsSearchEntry {
  part: SettingsPartId
  title: string
  subtitle: string
  shape: ShapeName
  keywords: readonly string[]
}

export interface GlobalSearchInput {
  merkliste?: readonly MerkSearchItem[]
  lesen?: readonly LesenSearchItem[]
  galerie?: readonly GalerieSearchFolder[]
  files?: readonly SessionFileSearchItem[]
  activeFileId?: string | null
  activeFileKind?: AssetKind | null
  actions?: readonly ToolAction[]
}

export type GlobalSearchAction =
  | { kind: 'merkliste'; itemId: string }
  | { kind: 'lesen'; title: string; seriesId: string }
  | { kind: 'galerie'; folderId: string }
  | { kind: 'einstellungen'; part: SettingsPartId }
  | { kind: 'datei'; assetId: string }
  | { kind: 'werkzeug'; actionId: string; panel: PanelId }

export interface GlobalSearchResult {
  id: string
  category: SearchCategory
  title: string
  subtitle: string
  badge?: string
  shape: ShapeName
  dimmed?: boolean
  score: number
  action: GlobalSearchAction
}

export interface GlobalSearchGroup {
  category: SearchCategory
  label: string
  shape: ShapeName
  items: GlobalSearchResult[]
}

export interface GlobalSearchOutput {
  query: string
  isQuickPick: boolean
  groups: GlobalSearchGroup[]
  flat: GlobalSearchResult[]
}

/* -------------------------------------------------------------------------- */
/* Static catalogs & shape mapping                                             */
/* -------------------------------------------------------------------------- */

export const CATEGORY_ORDER: readonly SearchCategory[] = [
  'dateien',
  'merkliste',
  'lesen',
  'galerie',
  'einstellungen',
  'werkzeuge',
]

export const CATEGORY_META: Record<SearchCategory, { label: string; quickLabel: string; shape: ShapeName }> = {
  merkliste: { label: 'Merkliste', quickLabel: 'Weiter in der Merkliste', shape: 'cookie9' },
  lesen: { label: 'Lesen', quickLabel: 'Zuletzt gelesen', shape: 'burst' },
  galerie: { label: 'Galerie', quickLabel: 'Galerie', shape: 'clover' },
  einstellungen: { label: 'Einstellungen', quickLabel: 'Einstellungen', shape: 'flower' },
  dateien: { label: 'Offene Dateien', quickLabel: 'Dateien in dieser Sitzung', shape: 'squircle' },
  werkzeuge: { label: 'Werkzeuge', quickLabel: 'Werkzeuge', shape: 'cookie4' },
}

export const TOOL_GROUP_SHAPE: Record<ToolGroup, ShapeName> = {
  holen: 'cookie4',
  ton: 'flower',
  video: 'cookie9',
  bild: 'clover',
  musik: 'burst',
}

const FILE_KIND_LABEL: Record<AssetKind, string> = {
  audio: 'Ton',
  video: 'Video',
  image: 'Bild',
  document: 'Dokument',
  archive: 'Archiv',
  unknown: 'Datei',
}

const FILE_KIND_SHAPE: Record<AssetKind, ShapeName> = {
  audio: 'flower',
  video: 'cookie9',
  image: 'clover',
  document: 'squircle',
  archive: 'cookie4',
  unknown: 'circle',
}

const MERK_STATUS_LABEL: Record<MerkStatusLike, string> = {
  watching: 'Am Schauen',
  ongoing: 'Laufend',
  hiatus: 'Hiatus',
  upcoming: 'Angekündigt',
  later: 'Später',
  paused: 'Pausiert',
  done: 'Fertig',
  dropped: 'Abgebrochen',
}

const LESEN_STATUS_LABEL: Record<LesenStatusLike, string> = {
  reading: 'Am Lesen',
  later: 'Später',
  paused: 'Pausiert',
  done: 'Fertig',
  dropped: 'Abgebrochen',
}

const LESEN_KIND_LABEL: Record<LesenKindLike, string> = {
  manga: 'Manga',
  manhwa: 'Manhwa',
  comic: 'Comic',
}

function seriesStateShape(state: string): ShapeName {
  switch (state) {
    case 'watching':
    case 'reading':
      return 'cookie9'
    case 'ongoing':
      return 'burst'
    case 'hiatus':
      return 'cookie5'
    case 'upcoming':
      return 'cookie7'
    case 'later':
      return 'squircle'
    case 'paused':
      return 'clover'
    case 'done':
      return 'flower'
    case 'dropped':
      return 'gem'
    default:
      return 'circle'
  }
}

/**
 * Every part of `SettingsDialog.tsx`, with its own shape and search keywords
 * (Swiss German spelling and common English terms).
 */
export const SETTINGS_ENTRIES: readonly SettingsSearchEntry[] = [
  {
    part: 'darstellung',
    title: 'Darstellung & Festtage',
    subtitle: 'Hell oder dunkel, Festtage, Schnee, Vibration',
    shape: 'flower',
    keywords: [
      'darstellung',
      'aussehen',
      'erscheinungsbild',
      'theme',
      'design',
      'hell',
      'dunkel',
      'dark',
      'light',
      'system',
      'farben',
      'festtage',
      'feiertage',
      'saison',
      'silvester',
      'neujahr',
      'valentin',
      'valentinstag',
      'ostern',
      '1. august',
      'bundesfeier',
      'halloween',
      'schnee',
      'winter',
      'weihnachten',
      'widget',
      'widgets',
      'startbildschirm',
      'vibration',
      'haptik',
      'haptics',
      'einstellungen',
    ],
  },
  {
    part: 'drive',
    title: 'Google Drive',
    subtitle: 'Abgleich zwischen Ihren Geräten',
    shape: 'cookie7',
    keywords: [
      'google',
      'drive',
      'cloud',
      'sync',
      'abgleich',
      'synchronisieren',
      'konto',
      'anmelden',
      'verbinden',
      'downloads',
      'einstellungen',
    ],
  },
  {
    part: 'profile',
    title: 'Profile',
    subtitle: 'Was Merkliste und „Lesen“ zeigen, je Profil',
    shape: 'cookie9',
    keywords: [
      'profil',
      'profile',
      'hauptprofil',
      'verstecken',
      'ausblenden',
      'cover',
      'covers',
      'benutzer',
      'ansicht',
      'getrennt',
      'einstellungen',
    ],
  },
  {
    part: 'pin',
    title: 'Sperre',
    subtitle: 'Muster, PIN, Passwort, Biometrie — und was gesperrt ist',
    shape: 'squircle',
    keywords: [
      'pin',
      'pin-schutz',
      'muster',
      'gesicht',
      'face',
      'fingerabdruck einrichten',
      'sperre',
      'lock',
      'lockscreen',
      'passwort',
      'code',
      'schutz',
      'verschlüsseln',
      'fingerabdruck',
      'biometrie',
      'passkey',
      'sicherheit',
      'einstellungen',
    ],
  },
  {
    part: 'geraete',
    title: 'Geräte',
    subtitle: 'Dieses und Ihre anderen Geräte',
    shape: 'clover',
    keywords: [
      'geräte',
      'gerät',
      'devices',
      'handy',
      'smartphone',
      'computer',
      'laptop',
      'pc',
      'android',
      'windows',
      'umbenennen',
      'verbinden',
      'einstellungen',
    ],
  },
  {
    part: 'lesen',
    title: 'Lesen (Einstellungen)',
    subtitle: 'Leser, Ränder, Komfort und Vorgaben für Manga, Manhwa, Comic',
    shape: 'burst',
    keywords: [
      'lesen',
      'leser',
      'reader',
      'manga',
      'manhwa',
      'comic',
      'streifen',
      'seite',
      'doppelseite',
      'richtung',
      'rechts nach links',
      'rtl',
      'vollbild',
      'seitenleiste',
      'komfort',
      'dimmen',
      'wärmer',
      'ränder',
      'randbeschnitt',
      'beschnitt',
      'vorgaben',
      'einstellungen',
    ],
  },
  {
    part: 'abspielen',
    title: 'Abspielen und Herunterladen',
    subtitle: 'Fenster schliessen, Pausieren, Klang, Sitzung, Meldungen',
    shape: 'cookie5',
    keywords: [
      'abspielen',
      'player',
      'herunterladen',
      'download',
      'pausieren',
      'minimieren',
      'schliessen',
      'hintergrund',
      'taskleiste',
      'infobereich',
      'planen',
      'klang',
      'ton',
      'chime',
      'sitzung',
      'behalten',
      'meldungen',
      'benachrichtigungen',
      'push',
      'einstellungen',
    ],
  },
  {
    part: 'speicher',
    title: 'Speicher',
    subtitle: 'Was wie viel Platz braucht, und aufräumen',
    shape: 'cookie4',
    keywords: ['speicher', 'speicherplatz', 'platz', 'aufräumen', 'löschen', 'cache', 'leeren', 'grösse', 'modelle', 'voll', 'verschlüsselung', 'verschlüsselt', 'schlüssel', 'einstellungen'],
  },
  {
    part: 'ueber',
    title: 'Über Sondra & Sicherung',
    subtitle: 'Komplett-Sicherung, Sondra Wrapped, Fassung und Was ist neu',
    shape: 'gem',
    keywords: [
      'über',
      'sondra',
      'version',
      'fassung',
      'neu',
      'changelog',
      'was ist neu',
      'sicherung',
      'komplett-sicherung',
      'komplettsicherung',
      'alles sichern',
      'sichern',
      'backup',
      'export',
      'import',
      'wiederherstellen',
      'zusammenführen',
      'wrapped',
      'jahresrückblick',
      'tagebuch',
      'app',
      'einstellungen',
    ],
  },
]

/**
 * Top-level panels that are not listed in `ACTIONS` (`src/lib/actions.ts`),
 * appended to the tool search pool so every Sondra area is reachable here.
 */
export const AREA_ACTIONS: readonly ToolAction[] = [
  {
    id: 'area-lesen',
    panel: 'reader',
    group: 'holen',
    label: 'Lesen öffnen',
    hint: 'Manga, Manhwa und Comics aus einem Ordner lesen',
    kinds: [],
    keywords: ['lesen', 'manga', 'manhwa', 'comic', 'comics', 'reader', 'bibliothek', 'kapitel'],
  },
  {
    id: 'area-galerie',
    panel: 'gallery',
    group: 'holen',
    label: 'Galerie öffnen',
    hint: 'Screenshots und Bilder in Ordnern ansehen',
    kinds: [],
    keywords: ['galerie', 'gallery', 'bilder', 'fotos', 'screenshots', 'ordner', 'diashow'],
  },
  {
    id: 'area-tresor',
    panel: 'safe',
    group: 'holen',
    label: 'Tresor öffnen',
    hint: 'Dateien, die verschlüsselt in Sondra liegen',
    kinds: [],
    keywords: ['tresor', 'verschlüsseln', 'verschlüsselt', 'geheim', 'privat', 'safe', 'sicher', 'ordner'],
  },
  {
    id: 'area-kalender',
    panel: 'calendar',
    group: 'holen',
    label: 'Kalender öffnen',
    hint: 'Sendetage Ihrer Serien und eigene Termine in der Woche',
    kinds: [],
    keywords: ['kalender', 'calendar', 'woche', 'termine', 'sendetage', 'erinnerung', 'plan'],
  },
  {
    id: 'area-geraete',
    panel: 'devices',
    group: 'holen',
    label: 'An Gerät senden',
    hint: 'Dateien direkt an Ihr Handy oder Ihren Rechner schicken',
    kinds: [],
    keywords: ['geräte', 'senden', 'schicken', 'übertragen', 'handy', 'rechner', 'share'],
  },
]

export const ALL_SEARCH_ACTIONS: readonly ToolAction[] = [...ACTIONS, ...AREA_ACTIONS]

/* -------------------------------------------------------------------------- */
/* Normalization and scoring                                                   */
/* -------------------------------------------------------------------------- */

const WORD_SPLIT = /[\s\-_/:·.,()„“"'|[\]]+/

/**
 * Case-, accent- and sharp-s-insensitive folding (`\u00df` → `ss`, NFD marks stripped).
 */
export function foldSearchText(text: string): string {
  return text
    .toLocaleLowerCase('de')
    .replace(/\u00df/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * German digraph folding (`ä→ae`, `ö→oe`, `ü→ue`, `\u00df→ss`) so queries like
 * „geraete“, „ueber“ or „groesse“ match „Geräte“, „Über“ and „Grösse“.
 */
function foldGermanDigraphs(text: string): string {
  return text
    .toLocaleLowerCase('de')
    .replace(/\u00df/g, 'ss')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

interface FoldedPair {
  base: string
  digraph: string
  baseWords: string[]
  digraphWords: string[]
}

function makeFolded(text: string): FoldedPair {
  const base = foldSearchText(text)
  const digraph = foldGermanDigraphs(text)
  return {
    base,
    digraph,
    baseWords: base ? base.split(WORD_SPLIT).filter(Boolean) : [],
    digraphWords: digraph ? digraph.split(WORD_SPLIT).filter(Boolean) : [],
  }
}

interface QueryTerm {
  base: string
  digraph: string
}

/** Splits a user query into normalized search terms (empty array for blank input). */
export function tokenizeQuery(query: string): QueryTerm[] {
  const rawTerms = query.trim().split(/\s+/).filter(Boolean)
  const out: QueryTerm[] = []
  for (const raw of rawTerms) {
    const base = foldSearchText(raw)
    const digraph = foldGermanDigraphs(raw)
    if (base) out.push({ base, digraph })
  }
  return out
}

type MatchKind = 'none' | 'substring' | 'wordPrefix' | 'prefix' | 'exact'

const MATCH_RANK: Record<MatchKind, number> = {
  none: 0,
  substring: 1,
  wordPrefix: 2,
  prefix: 3,
  exact: 4,
}

function matchSingle(field: string, words: string[], term: string): MatchKind {
  if (!field || !term) return 'none'
  if (field === term) return 'exact'
  if (field.startsWith(term)) return 'prefix'
  if (words.some((word) => word.startsWith(term))) return 'wordPrefix'
  if (field.includes(term)) return 'substring'
  return 'none'
}

function matchField(field: FoldedPair, term: QueryTerm): MatchKind {
  let best = matchSingle(field.base, field.baseWords, term.base)
  if (best === 'exact') return best
  if (field.digraph !== field.base) {
    const m = matchSingle(field.digraph, field.digraphWords, term.base)
    if (MATCH_RANK[m] > MATCH_RANK[best]) best = m
  }
  if (term.digraph !== term.base) {
    const m1 = matchSingle(field.base, field.baseWords, term.digraph)
    if (MATCH_RANK[m1] > MATCH_RANK[best]) best = m1
    const m2 = matchSingle(field.digraph, field.digraphWords, term.digraph)
    if (MATCH_RANK[m2] > MATCH_RANK[best]) best = m2
  }
  return best
}

const TITLE_POINTS: Record<MatchKind, number> = {
  none: 0,
  substring: 44,
  wordPrefix: 68,
  prefix: 90,
  exact: 125,
}

const KEYWORD_POINTS: Record<MatchKind, number> = {
  none: 0,
  substring: 24,
  wordPrefix: 38,
  prefix: 48,
  exact: 64,
}

const SUBTITLE_POINTS: Record<MatchKind, number> = {
  none: 0,
  substring: 16,
  wordPrefix: 26,
  prefix: 30,
  exact: 34,
}

/**
 * Scores a candidate against normalized multi-word query terms.
 * Every term must match at least one field; returns `null` otherwise.
 */
export function scoreCandidate(
  terms: readonly QueryTerm[],
  fullQuery: QueryTerm,
  title: string,
  subtitle: string,
  keywords: readonly string[] = [],
): number | null {
  if (terms.length === 0) return 0
  const foldedTitle = makeFolded(title)
  const foldedSubtitle = makeFolded(subtitle)
  const foldedKeywords = keywords.filter(Boolean).map(makeFolded)

  let total = 0
  for (const term of terms) {
    const titleScore = TITLE_POINTS[matchField(foldedTitle, term)]
    const subtitleScore = SUBTITLE_POINTS[matchField(foldedSubtitle, term)]
    let keywordScore = 0
    for (const kw of foldedKeywords) {
      const s = KEYWORD_POINTS[matchField(kw, term)]
      if (s > keywordScore) keywordScore = s
      if (keywordScore === KEYWORD_POINTS.exact) break
    }
    const best = Math.max(titleScore, keywordScore, subtitleScore)
    if (best === 0) return null
    total += best
    // Small synergy bonus when a term hits multiple fields (e.g. title + keyword).
    if (titleScore > 0 && (keywordScore > 0 || subtitleScore > 0)) total += 6
  }

  // Multi-word phrase bonus: contiguous phrase in title or keyword ranks higher.
  if (terms.length >= 2) {
    const titlePhrase = matchField(foldedTitle, fullQuery)
    if (titlePhrase === 'exact') total += 70
    else if (titlePhrase === 'prefix') total += 50
    else if (titlePhrase === 'wordPrefix' || titlePhrase === 'substring') total += 34
    else {
      const subPhrase = matchField(foldedSubtitle, fullQuery)
      if (subPhrase !== 'none') total += 16
      else if (foldedKeywords.some((kw) => matchField(kw, fullQuery) !== 'none')) total += 20
    }
  }

  return total
}

/* -------------------------------------------------------------------------- */
/* Domain formatters & pure Lesen collector                                    */
/* -------------------------------------------------------------------------- */

/** Same series normalization as `src/lib/manga.ts` (`norm`). */
export function normalizeLesenKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function titleCaseFallback(normalized: string): string {
  return normalized.replace(/(^|\s)(\p{L})/gu, (_, lead: string, ch: string) => `${lead}${ch.toLocaleUpperCase('de')}`)
}

/**
 * Combines cached Lesen scans, remembered titles, series preferences and
 * reading stands into searchable items, respecting the active profile's scope.
 */
export function collectLesenItems(options: {
  scanSeries?: readonly LesenScanSeriesLike[]
  titles?: readonly string[]
  prefsMap?: Readonly<Record<string, LesenPrefsLike>>
  stands?: Readonly<Record<string, LesenStandLike>>
  standPrefix?: string
  isVisible?: (seriesKey: string) => boolean
}): LesenSearchItem[] {
  const { scanSeries = [], titles = [], prefsMap = {}, stands = {}, standPrefix = '', isVisible } = options

  // Group reading stands for the active profile by normalized series key.
  interface StandSummary {
    finished: Set<string>
    started: number
    lastReadAt: number
    current?: { page: number; total: number; at: number }
  }
  const bySeries = new Map<string, StandSummary>()
  for (const [rawKey, stand] of Object.entries(stands)) {
    if (!stand || typeof stand.at !== 'number') continue
    let key = rawKey
    if (standPrefix) {
      if (!rawKey.startsWith(standPrefix)) continue
      key = rawKey.slice(standPrefix.length)
    } else if (rawKey.startsWith('@')) {
      continue
    }
    const bar = key.indexOf('|')
    if (bar <= 0) continue
    const sKey = key.slice(0, bar)
    const cKey = key.slice(bar + 1)
    let entry = bySeries.get(sKey)
    if (!entry) {
      entry = { finished: new Set<string>(), started: 0, lastReadAt: 0 }
      bySeries.set(sKey, entry)
    }
    entry.started += 1
    if (stand.at > entry.lastReadAt) entry.lastReadAt = stand.at
    const done = stand.total > 0 && stand.page >= stand.total - 1
    if (done) {
      entry.finished.add(cKey)
    } else if (!entry.current || stand.at > entry.current.at) {
      entry.current = { page: stand.page, total: stand.total, at: stand.at }
    }
  }

  // Merge series identity from scans -> remembered titles -> prefs -> stands.
  const entries = new Map<
    string,
    { title: string; seriesId: string; totalChapters: number | null; chapterKeys?: string[] }
  >()

  for (const series of scanSeries) {
    const sKey = normalizeLesenKey(series.title)
    if (!sKey || entries.has(sKey)) continue
    entries.set(sKey, {
      title: series.title,
      seriesId: series.id,
      totalChapters: series.chapterTitles.length,
      chapterKeys: series.chapterTitles.map(normalizeLesenKey),
    })
  }
  for (const rawTitle of titles) {
    const clean = rawTitle.trim()
    const sKey = normalizeLesenKey(clean)
    if (!sKey || entries.has(sKey)) continue
    entries.set(sKey, { title: clean, seriesId: sKey, totalChapters: null })
  }
  for (const [sKey, prefs] of Object.entries(prefsMap)) {
    if (!sKey || entries.has(sKey)) continue
    const label = prefs.name?.trim()
    if (!label) continue
    entries.set(sKey, { title: label, seriesId: sKey, totalChapters: null })
  }
  for (const sKey of bySeries.keys()) {
    if (!sKey || entries.has(sKey)) continue
    entries.set(sKey, { title: titleCaseFallback(sKey), seriesId: sKey, totalChapters: null })
  }

  const out: LesenSearchItem[] = []
  for (const [sKey, info] of entries) {
    if (isVisible && !isVisible(sKey)) continue
    const prefs = prefsMap[sKey] ?? {}
    const stand = bySeries.get(sKey)
    const readChapters = info.chapterKeys
      ? info.chapterKeys.filter((cKey) => stand?.finished.has(cKey)).length
      : (stand?.finished.size ?? 0)
    const totalChapters = info.totalChapters
    const started = stand?.started ?? 0
    const status: LesenStatusLike =
      prefs.status ??
      (totalChapters !== null && totalChapters > 0 && readChapters >= totalChapters
        ? 'done'
        : readChapters > 0 || started > 0
          ? 'reading'
          : 'later')
    const displayTitle = prefs.name?.trim() || info.title
    out.push({
      title: info.title,
      displayTitle,
      seriesId: info.seriesId,
      status,
      readChapters,
      totalChapters,
      ...(stand?.current
        ? { currentPage: stand.current.page, currentTotalPages: stand.current.total }
        : {}),
      lastReadAt: Math.max(stand?.lastReadAt ?? 0, prefs.updatedAt ?? 0),
      ...(prefs.kind ? { kind: prefs.kind } : {}),
      ...(prefs.tags?.length ? { tags: prefs.tags } : {}),
      ...(prefs.notes ? { notes: prefs.notes } : {}),
    })
  }

  return out.sort((a, b) => {
    if (b.lastReadAt !== a.lastReadAt) return b.lastReadAt - a.lastReadAt
    return a.displayTitle.localeCompare(b.displayTitle, 'de')
  })
}

/** Compact progress readout for a Merkliste entry (e.g. „S1 · F4“ or „Film 2“). */
export function formatMerkBadge(item: MerkSearchItem): string | undefined {
  const status = item.status ?? 'watching'
  const watchedTotal = (item.seasons ?? []).reduce((sum, season) => sum + season.watched.length, 0)
  if (status === 'done') return watchedTotal > 0 ? `${watchedTotal} gesehen` : 'Fertig'
  if (status === 'later' && watchedTotal === 0 && item.season === 1 && (item.episode === 1 || item.episode === null)) {
    return undefined
  }
  if (item.season === 0) return item.episode ? `Film ${item.episode}` : 'Filme'
  return item.episode !== null ? `S${item.season} · F${item.episode}` : `S${item.season}`
}

function formatMerkSubtitle(item: MerkSearchItem): string {
  const status = MERK_STATUS_LABEL[item.status ?? 'watching']
  const tags = item.tags?.slice(0, 2).join(', ')
  return tags ? `${status} · ${tags}` : status
}

function formatLesenBadge(item: LesenSearchItem): string | undefined {
  if (item.totalChapters !== null && item.totalChapters > 0) {
    if (item.currentPage !== undefined && item.currentTotalPages) {
      return `${item.readChapters}/${item.totalChapters} · S. ${item.currentPage + 1}`
    }
    return `${item.readChapters} / ${item.totalChapters} Kap.`
  }
  if (item.currentPage !== undefined && item.currentTotalPages) {
    return `S. ${item.currentPage + 1}/${item.currentTotalPages}`
  }
  if (item.readChapters > 0) return `${item.readChapters} gelesen`
  return undefined
}

function formatLesenSubtitle(item: LesenSearchItem): string {
  const parts: string[] = [LESEN_STATUS_LABEL[item.status]]
  if (item.kind) parts.push(LESEN_KIND_LABEL[item.kind])
  if (item.tags?.length) parts.push(item.tags.slice(0, 2).join(', '))
  return parts.join(' · ')
}

function formatGalerieSubtitle(folder: GalerieSearchFolder): string {
  if (folder.id === 'screenshots') return 'Bilder aus dem Leser'
  if (folder.kind === 'device') return 'Ordner auf diesem Gerät'
  return folder.driveId ? 'Eigener Ordner · Drive' : 'Eigener Ordner'
}

/* -------------------------------------------------------------------------- */
/* Quick-pick (empty query)                                                    */
/* -------------------------------------------------------------------------- */

const POPULAR_ACTION_IDS = ['download', 'player', 'folder', 'area-kalender', 'convert-audio', 'audio-cut']
const QUICK_SETTINGS_PARTS: readonly SettingsPartId[] = ['darstellung', 'ueber', 'pin']

function buildQuickPick(input: GlobalSearchInput): GlobalSearchOutput {
  const groups: GlobalSearchGroup[] = []
  const files = input.files ?? []
  const merkliste = input.merkliste ?? []
  const lesen = input.lesen ?? []
  const galerie = input.galerie ?? []
  const actions = input.actions ?? ALL_SEARCH_ACTIONS
  const activeKind = input.activeFileKind ?? null

  if (files.length > 0) {
    const ordered = [...files]
      .sort((a, b) => (a.id === input.activeFileId ? -1 : b.id === input.activeFileId ? 1 : 0))
      .slice(0, 3)
    groups.push({
      category: 'dateien',
      label: CATEGORY_META.dateien.quickLabel,
      shape: CATEGORY_META.dateien.shape,
      items: ordered.map((file) => ({
        id: `datei:${file.id}`,
        category: 'dateien',
        title: file.name,
        subtitle: file.id === input.activeFileId ? `${FILE_KIND_LABEL[file.kind]} · Aktiv` : FILE_KIND_LABEL[file.kind],
        badge: formatBytes(file.sizeBytes),
        shape: FILE_KIND_SHAPE[file.kind],
        score: 0,
        action: { kind: 'datei', assetId: file.id },
      })),
    })
  }

  if (merkliste.length > 0) {
    const picked = [...merkliste]
      .sort((a, b) => {
        const aWatching = (a.status ?? 'watching') === 'watching' ? 0 : 1
        const bWatching = (b.status ?? 'watching') === 'watching' ? 0 : 1
        if (aWatching !== bWatching) return aWatching - bWatching
        return (b.lastOpenedAt ?? b.updatedAt) - (a.lastOpenedAt ?? a.updatedAt)
      })
      .slice(0, 3)
    groups.push({
      category: 'merkliste',
      label: CATEGORY_META.merkliste.quickLabel,
      shape: CATEGORY_META.merkliste.shape,
      items: picked.map((item) => ({
        id: `merkliste:${item.id}`,
        category: 'merkliste',
        title: item.title,
        subtitle: formatMerkSubtitle(item),
        badge: formatMerkBadge(item),
        shape: seriesStateShape(item.status ?? 'watching'),
        score: 0,
        action: { kind: 'merkliste', itemId: item.id },
      })),
    })
  }

  if (lesen.length > 0) {
    const picked = [...lesen]
      .sort((a, b) => {
        const aReading = a.status === 'reading' ? 0 : 1
        const bReading = b.status === 'reading' ? 0 : 1
        if (aReading !== bReading) return aReading - bReading
        if (b.lastReadAt !== a.lastReadAt) return b.lastReadAt - a.lastReadAt
        return a.displayTitle.localeCompare(b.displayTitle, 'de')
      })
      .slice(0, 3)
    groups.push({
      category: 'lesen',
      label: CATEGORY_META.lesen.quickLabel,
      shape: CATEGORY_META.lesen.shape,
      items: picked.map((item) => ({
        id: `lesen:${item.seriesId}`,
        category: 'lesen',
        title: item.displayTitle,
        subtitle: formatLesenSubtitle(item),
        badge: formatLesenBadge(item),
        shape: seriesStateShape(item.status),
        score: 0,
        action: { kind: 'lesen', title: item.title, seriesId: item.seriesId },
      })),
    })
  }

  if (galerie.length > 0) {
    const picked = galerie.slice(0, 2)
    groups.push({
      category: 'galerie',
      label: CATEGORY_META.galerie.quickLabel,
      shape: CATEGORY_META.galerie.shape,
      items: picked.map((folder) => ({
        id: `galerie:${folder.id}`,
        category: 'galerie',
        title: folder.name,
        subtitle: formatGalerieSubtitle(folder),
        shape: folder.id === 'screenshots' ? 'cookie7' : 'clover',
        score: 0,
        action: { kind: 'galerie', folderId: folder.id },
      })),
    })
  }

  const quickSettings = QUICK_SETTINGS_PARTS.map((part) => SETTINGS_ENTRIES.find((entry) => entry.part === part)).filter(
    (entry): entry is SettingsSearchEntry => Boolean(entry),
  )
  groups.push({
    category: 'einstellungen',
    label: CATEGORY_META.einstellungen.quickLabel,
    shape: CATEGORY_META.einstellungen.shape,
    items: quickSettings.map((entry) => ({
      id: `einstellungen:${entry.part}`,
      category: 'einstellungen',
      title: entry.title,
      subtitle: entry.subtitle,
      shape: entry.shape,
      score: 0,
      action: { kind: 'einstellungen', part: entry.part },
    })),
  })

  const pickedTools: ToolAction[] = activeKind
    ? actions.filter((action) => action.kinds.includes(activeKind)).slice(0, 5)
    : POPULAR_ACTION_IDS.map((id) => actions.find((action) => action.id === id)).filter((action): action is ToolAction => Boolean(action))
  const fallbackTools = pickedTools.length > 0 ? pickedTools : actions.slice(0, 5)
  groups.push({
    category: 'werkzeuge',
    label: activeKind ? `Werkzeuge für ${FILE_KIND_LABEL[activeKind]}` : CATEGORY_META.werkzeuge.quickLabel,
    shape: CATEGORY_META.werkzeuge.shape,
    items: fallbackTools.map((action) => ({
      id: `werkzeug:${action.id}`,
      category: 'werkzeuge',
      title: action.label,
      subtitle: action.hint,
      badge: GROUP_LABEL[action.group],
      shape: TOOL_GROUP_SHAPE[action.group],
      score: 0,
      action: { kind: 'werkzeug', actionId: action.id, panel: action.panel },
    })),
  })

  return {
    query: '',
    isQuickPick: true,
    groups,
    flat: groups.flatMap((group) => group.items),
  }
}

/* -------------------------------------------------------------------------- */
/* Full global search                                                          */
/* -------------------------------------------------------------------------- */

const CATEGORY_LIMIT: Record<SearchCategory, number> = {
  dateien: 5,
  merkliste: 6,
  lesen: 6,
  galerie: 5,
  einstellungen: 5,
  werkzeuge: 8,
}

/**
 * Searches across all 6 Sondra categories (or builds the compact quick-pick
 * selection when `query` is empty). Groups are ordered by their top match score
 * so the strongest hit stands immediately under the cursor for `Enter`.
 */
export function searchGlobal(query: string, input: GlobalSearchInput): GlobalSearchOutput {
  const trimmed = query.trim()
  const terms = tokenizeQuery(trimmed)
  if (terms.length === 0) return buildQuickPick(input)

  const fullQuery: QueryTerm = {
    base: foldSearchText(trimmed),
    digraph: foldGermanDigraphs(trimmed),
  }

  const byCategory: Record<SearchCategory, GlobalSearchResult[]> = {
    dateien: [],
    merkliste: [],
    lesen: [],
    galerie: [],
    einstellungen: [],
    werkzeuge: [],
  }

  /* 1. Open session files */
  for (const file of input.files ?? []) {
    const ext = file.name.includes('.') ? file.name.split('.').pop() ?? '' : ''
    const subtitle = file.id === input.activeFileId ? `${FILE_KIND_LABEL[file.kind]} · Aktiv` : FILE_KIND_LABEL[file.kind]
    const score = scoreCandidate(terms, fullQuery, file.name, subtitle, [
      FILE_KIND_LABEL[file.kind],
      file.kind,
      file.mime ?? '',
      ext,
      'datei',
      'sitzung',
    ])
    if (score === null) continue
    byCategory.dateien.push({
      id: `datei:${file.id}`,
      category: 'dateien',
      title: file.name,
      subtitle,
      badge: formatBytes(file.sizeBytes),
      shape: FILE_KIND_SHAPE[file.kind],
      score: score + (file.id === input.activeFileId ? 4 : 0),
      action: { kind: 'datei', assetId: file.id },
    })
  }

  /* 2. Merkliste (active profile) */
  const merkItems = input.merkliste ?? []
  const maxMerkTime = merkItems.reduce((max, item) => Math.max(max, item.lastOpenedAt ?? item.updatedAt ?? 0), 0)
  for (const item of merkItems) {
    const status = item.status ?? 'watching'
    const badge = formatMerkBadge(item)
    const subtitle = formatMerkSubtitle(item)
    const keywords: string[] = [
      MERK_STATUS_LABEL[status],
      'merkliste',
      'serie',
      `s${item.season}`,
      `staffel ${item.season}`,
    ]
    if (badge) keywords.push(badge)
    if (item.episode !== null) {
      keywords.push(`f${item.episode}`, `folge ${item.episode}`, `s${item.season}f${item.episode}`, `s${item.season}e${item.episode}`)
    }
    if (item.tags) keywords.push(...item.tags)
    if (item.notes) keywords.push(item.notes)

    const baseScore = scoreCandidate(terms, fullQuery, item.title, subtitle, keywords)
    if (baseScore === null) continue
    const recency = maxMerkTime > 0 ? ((item.lastOpenedAt ?? item.updatedAt ?? 0) / maxMerkTime) * 3 : 0
    const statusBoost = status === 'watching' ? 5 : 0
    byCategory.merkliste.push({
      id: `merkliste:${item.id}`,
      category: 'merkliste',
      title: item.title,
      subtitle,
      badge,
      shape: seriesStateShape(status),
      score: baseScore + statusBoost + recency,
      action: { kind: 'merkliste', itemId: item.id },
    })
  }

  /* 3. Lesen (cached series / stands) */
  const lesenItems = input.lesen ?? []
  const maxLesenTime = lesenItems.reduce((max, item) => Math.max(max, item.lastReadAt ?? 0), 0)
  for (const item of lesenItems) {
    const subtitle = formatLesenSubtitle(item)
    const badge = formatLesenBadge(item)
    const keywords: string[] = [
      LESEN_STATUS_LABEL[item.status],
      'lesen',
      ...(!item.kind ? ['manga', 'comic'] : []),
    ]
    if (item.displayTitle !== item.title) keywords.push(item.title)
    if (item.kind) keywords.push(item.kind, LESEN_KIND_LABEL[item.kind])
    if (item.tags) keywords.push(...item.tags)
    if (item.notes) keywords.push(item.notes)
    if (badge) keywords.push(badge)

    const baseScore = scoreCandidate(terms, fullQuery, item.displayTitle, subtitle, keywords)
    if (baseScore === null) continue
    const recency = maxLesenTime > 0 ? ((item.lastReadAt ?? 0) / maxLesenTime) * 3 : 0
    const statusBoost = item.status === 'reading' ? 5 : 0
    byCategory.lesen.push({
      id: `lesen:${item.seriesId}`,
      category: 'lesen',
      title: item.displayTitle,
      subtitle,
      badge,
      shape: seriesStateShape(item.status),
      score: baseScore + statusBoost + recency,
      action: { kind: 'lesen', title: item.title, seriesId: item.seriesId },
    })
  }

  /* 4. Galerie folders */
  for (const folder of input.galerie ?? []) {
    const subtitle = formatGalerieSubtitle(folder)
    const keywords = [
      'galerie',
      'ordner',
      'bilder',
      'fotos',
      folder.kind === 'device' ? 'gerät' : 'app',
      ...(folder.id === 'screenshots' ? ['screenshot', 'bildschirmfoto', 'leser'] : []),
    ]
    const score = scoreCandidate(terms, fullQuery, folder.name, subtitle, keywords)
    if (score === null) continue
    byCategory.galerie.push({
      id: `galerie:${folder.id}`,
      category: 'galerie',
      title: folder.name,
      subtitle,
      shape: folder.id === 'screenshots' ? 'cookie7' : 'clover',
      score,
      action: { kind: 'galerie', folderId: folder.id },
    })
  }

  /* 5. Settings parts */
  for (const entry of SETTINGS_ENTRIES) {
    const score = scoreCandidate(terms, fullQuery, entry.title, entry.subtitle, entry.keywords)
    if (score === null) continue
    byCategory.einstellungen.push({
      id: `einstellungen:${entry.part}`,
      category: 'einstellungen',
      title: entry.title,
      subtitle: entry.subtitle,
      shape: entry.shape,
      score,
      action: { kind: 'einstellungen', part: entry.part },
    })
  }

  /* 6. Tools (prioritized by active session file kind) */
  const activeKind = input.activeFileKind ?? null
  for (const action of input.actions ?? ALL_SEARCH_ACTIONS) {
    const score = scoreCandidate(terms, fullQuery, action.label, action.hint, [
      ...action.keywords,
      GROUP_LABEL[action.group],
    ])
    if (score === null) continue
    const fits = !activeKind || action.kinds.length === 0 || action.kinds.includes(activeKind)
    const kindBonus = activeKind && action.kinds.includes(activeKind) ? 12 : activeKind && !fits ? -8 : 0
    byCategory.werkzeuge.push({
      id: `werkzeug:${action.id}`,
      category: 'werkzeuge',
      title: action.label,
      subtitle: action.hint,
      badge: GROUP_LABEL[action.group],
      shape: TOOL_GROUP_SHAPE[action.group],
      dimmed: Boolean(activeKind && !fits),
      score: score + kindBonus,
      action: { kind: 'werkzeug', actionId: action.id, panel: action.panel },
    })
  }

  const orderIndex = new Map(CATEGORY_ORDER.map((category, index) => [category, index]))

  const groups: GlobalSearchGroup[] = CATEGORY_ORDER.map((category) => {
    const sorted = byCategory[category]
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'de'))
      .slice(0, CATEGORY_LIMIT[category])
    return {
      category,
      label: CATEGORY_META[category].label,
      shape: CATEGORY_META[category].shape,
      items: sorted,
    }
  })
    .filter((group) => group.items.length > 0)
    .sort((a, b) => {
      const topDiff = (b.items[0]?.score ?? 0) - (a.items[0]?.score ?? 0)
      if (Math.abs(topDiff) > 0.01) return topDiff
      return (orderIndex.get(a.category) ?? 0) - (orderIndex.get(b.category) ?? 0)
    })

  return {
    query: trimmed,
    isQuickPick: false,
    groups,
    flat: groups.flatMap((group) => group.items),
  }
}
