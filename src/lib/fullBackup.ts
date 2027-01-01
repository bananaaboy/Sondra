/**
 * Full backup and restore („Komplett-Sicherung“) for Sondra: exports and merges all portable user data
 * in one `.sondra` file — Merkliste, Lesen, Profiles, Calendar, Wrapped journal, and harmless preferences —
 * strictly excluding credentials, OAuth tokens, API keys, and PIN hashes.
 *
 * Optional encryption uses WebCrypto PBKDF2-SHA-256 (600 000 iterations, 200 000 before 1.3.13) to derive a 256-bit key and
 * `@noble/ciphers/chacha.js` XChaCha20-Poly1305 for authenticated encryption, mirroring `vault.ts`.
 */

import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'

import { setArchiveRules, useArchiveRules, type ArchivePart, type ArchiveRules } from './archive'
import { getDownloadChimeEnabled, setDownloadChimeEnabled } from './backgroundDownload'
import { EVENTS_MAX, normalizeEvent, useCalendar, type CalEvent } from './calendar'
import {
  applyCalendarFeeds,
  FEEDS_MAX,
  mergeCalendarFeeds,
  normalizeCalendarFeed,
  readFeedsRemoved,
  useCalendarFeeds,
  type CalendarFeed,
} from './calendarFeeds'
import {
  FESTTAG_IDS,
  allFesttageOff,
  allFesttageSeasonal,
  normalizeFesttageMap,
  setAllFesttage,
  setFesttagChoice,
  useFesttage,
  type FesttageMap,
} from './festtage'
import {
  applyGalleryMeta,
  mergeGalleryMeta,
  parseGalleryMeta,
  readGalleryMeta,
  sameGalleryMeta,
  type GalleryMetaFile,
} from './gallery'
import { setHapticsEnabled } from './haptics'
import { getLanguageOrder, normalizeOrder, setLanguageOrder, type LangCode } from './languages'
import { lesenStep, localLesen } from './lesenDrive'
import { foldPlaces } from './manga'
import { BOOKS_GONE_KEY, BOOKS_KEY, readBookList, travellingBooks } from './bookList'
import { emptyLesen, readLesenFile, type LesenFile } from './lesenMerge'
import { LESEN_KEYS, getLesen, lesenTime, setLesen } from './lesenStore'
import { readStands } from './manga'
import { readSettings, readView, saveSettings, saveView, type LibraryView, type ReaderSettings } from './mangaMemory'
import {
  PRESETS_KEY,
  PRESET_KINDS,
  reloadSeriesPrefs,
  setKindPreset,
  useSeriesPrefs,
  type PresetKind,
} from './mangaSeries'
import {
  createMerkItem,
  exportMerkliste,
  importMerkliste,
  type SavedLinkItem,
} from './merkliste'
import { setPauseOnMinimize, usePauseOnMinimize } from './pauseOnMinimize'
import { applyProfileFile, mergeProfileFiles, readProfileFile, useProfiles, type ProfileFile } from './profiles'
import { readReaderDevice, setReaderDevice, type Hand, type ReaderDevice } from './readerDevice'
import { applyThemeChoice, readThemeChoice, type ThemeChoice } from './theme'
import { APP_VERSION } from './version'
import { note, readJournal, setWrappedLogOn, useWrappedLog, type Act, type ActKind } from './wrappedLog'

/* -- Format constants -------------------------------------------------------------------------------------------- */

export const FULL_BACKUP_KIND = 'sondra-komplett' as const
export const FULL_BACKUP_VERSION = 1 as const
/** Ten since 1.3.13 (four before): a file can be tried on as many computers as somebody has. Older files still open. */
export const MIN_BACKUP_PASSWORD_LENGTH = 10

export const BACKUP_KDF = 'pbkdf2-sha256' as const
/** Written into each file, so those from before 1.3.13 (200 000) open as they were made. */
export const BACKUP_ITERATIONS = 600_000
export const BACKUP_CIPHER = 'xchacha20poly1305' as const

const MIN_ITERATIONS = 10_000
const MAX_ITERATIONS = 5_000_000

const THEME_KEY = 'sondra:theme'
const HAPTICS_KEY = 'sondra:vibration'
const CALENDAR_KEY = 'sondra:kalender'
const DOWNLOAD_PREFS_KEY = 'sondra:download_prefs'
const READER_PHONE_SETTINGS_KEY = 'sondra:lesen:einstellungen-handy'

/** Keys from `LESEN_KEYS` that are already carried by `LesenFile`, `wrapped`, or `settings`, or are device-local. */
const HANDLED_LESEN_KEYS = new Set<string>([
  'sondra:lesen:stand',
  'sondra:lesen:entfernt',
  'sondra:lesen:serien',
  'sondra:lesen:einstellungen',
  'sondra:comick:links',
  'sondra:lesen:tagebuch',
  'sondra:lesen:quelle',
  'sondra:lesen:ansicht',
  BOOKS_KEY,
  BOOKS_GONE_KEY,
])

const SECRET_KEY_RE = /token|secret|password|passwort|sperre|pin|oauth|auth|anmeldung|apikey|api_key|credential/i

const ACT_KINDS: readonly ActKind[] = ['ep', 'ch', 'dl', 'pic']
const HANDS: readonly Hand[] = ['desk', 'phone']

const VIDEO_PREFS = new Set(['untouched', 'best', '1080p', '720p', '480p', '360p'])
const VIDEO_ADAPT_MODES = new Set(['stream_only', 'reencode_lower'])
const AUDIO_PREFS = new Set(['untouched', 'high', 'medium', 'low', 'lossless'])
const DIRECT_PREFS = new Set(['untouched', 'apply_media_prefs'])
const DELIVERY_MODES = new Set([
  'session_only',
  'session_and_save',
  'save_only',
  'drive_only',
  'drive_and_save',
  'webdav_only',
  'drive_and_webdav',
])
const ANIWORLD_LANGS = new Set(['auto', 'ger_sub', 'ger_dub', 'eng_sub'])
const FOLDER_SCHEMES = new Set(['sondra', 'jellyfin'])

const LIBRARY_FILTERS = new Set(['all', 'reading', 'later', 'paused', 'done', 'dropped', 'archive'])
const LIBRARY_SORTS = new Set(['recent', 'name', 'unread', 'rating'])
const LIBRARY_LAYOUTS = new Set(['poster', 'kacheln', 'kompakt', 'liste', 'tabelle'])

/* -- Types ------------------------------------------------------------------------------------------------------- */

export type KindPresetsOverride = Partial<Record<Hand, Partial<Record<PresetKind, Partial<ReaderSettings>>>>>

export interface SafeDownloadPrefs {
  videoPref?: string
  videoAdaptMode?: string
  audioPref?: string
  directPref?: string
  deliveryMode?: string
  aniworldLanguage?: string
  directToDisk?: boolean
  folderScheme?: string
}

export interface FullBackupSettings {
  theme?: ThemeChoice
  festtage?: FesttageMap
  haptics?: boolean
  readerDevice?: ReaderDevice
  kindPresets?: KindPresetsOverride
  readerPhoneSettings?: ReaderSettings
  libraryView?: LibraryView
  languageOrder?: LangCode[]
  downloadChime?: boolean
  pauseOnMinimize?: boolean
  downloadPrefs?: SafeDownloadPrefs
  archiveRules?: Record<ArchivePart, ArchiveRules>
}

export interface FullBackupWrapped {
  on: boolean
  since: number | null
  years: Record<string, Act[]>
}

export interface FullBackupPayload {
  merkliste: {
    items: SavedLinkItem[]
  }
  lesen: LesenFile
  lesenExtras?: Record<string, { value: string; at: number }>
  profiles: ProfileFile
  calendar: CalEvent[]
  calendarFeeds?: CalendarFeed[]
  wrapped: FullBackupWrapped
  settings: FullBackupSettings
  galleryMeta?: GalleryMetaFile
}

export interface FullBackupPlainEnvelope {
  kind: typeof FULL_BACKUP_KIND
  version: typeof FULL_BACKUP_VERSION
  encrypted: false
  createdAt: string
  appVersion: string
  payload: FullBackupPayload
}

export interface FullBackupEncryptedEnvelope {
  kind: typeof FULL_BACKUP_KIND
  version: typeof FULL_BACKUP_VERSION
  encrypted: true
  createdAt: string
  appVersion: string
  kdf: typeof BACKUP_KDF
  iterations: number
  salt: string
  nonce: string
  cipher: typeof BACKUP_CIPHER
  ciphertext: string
}

export type FullBackupEnvelope = FullBackupPlainEnvelope | FullBackupEncryptedEnvelope

export interface FullBackupSummary {
  merklisteCount: number
  lesenSeriesCount: number
  lesenStandsCount: number
  profilesCount: number
  calendarCount: number
  journalCount: number
  galleryFavoritesCount: number
  hasSettings: boolean
  createdAt: string
  appVersion: string
}

export interface FullBackupResult {
  filename: string
  text: string
  bytes: Uint8Array
  encrypted: boolean
  createdAt: string
  appVersion: string
  summary: FullBackupSummary
}

export type FullBackupInspectResult =
  | {
      ok: true
      needsPassword: true
      encrypted: true
      createdAt: string
      appVersion: string
    }
  | {
      ok: true
      needsPassword: false
      encrypted: boolean
      createdAt: string
      appVersion: string
      payload: FullBackupPayload
      summary: FullBackupSummary
    }
  | {
      ok: false
      error: string
      wrongPassword?: boolean
    }

export interface FullBackupApplyResult {
  merkliste: {
    added: number
    updated: number
    same: number
    kept: number
    saved: boolean
  }
  lesen: {
    standsChanged: number
    seriesChanged: number
    extrasChanged: number
  }
  profiles: {
    added: number
    updated: number
    total: number
  }
  calendar: {
    added: number
    updated: number
    same: number
    kept: number
    saved: boolean
  }
  wrapped: {
    added: number
    on: boolean
  }
  settings: {
    applied: number
    theme?: ThemeChoice
  }
  galleryMeta: {
    changed: number
    total: number
  }
}

/* -- Helpers ----------------------------------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length))
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base,
    256,
  )
  return new Uint8Array(bits)
}

/** Suggests a date-stamped filename, e.g. `Sondra-Sicherung-2026-12-16.sondra`. */
export function fullBackupFileName(now = new Date()): string {
  const yyyy = String(now.getFullYear()).padStart(4, '0')
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `Sondra-Sicherung-${yyyy}-${mm}-${dd}.sondra`
}

function readHapticsPref(): boolean {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(HAPTICS_KEY) !== 'off' : true
  } catch {
    return true
  }
}

function cleanPartialReaderSettings(raw: unknown): Partial<ReaderSettings> | null {
  if (!isRecord(raw)) return null
  const out: Partial<ReaderSettings> = {}
  if (raw.mode === 'strip' || raw.mode === 'single' || raw.mode === 'double') out.mode = raw.mode
  if (typeof raw.rtl === 'boolean') out.rtl = raw.rtl
  if (raw.fit === 'height' || raw.fit === 'width') out.fit = raw.fit
  if (typeof raw.width === 'number' && Number.isFinite(raw.width)) {
    out.width = Math.max(30, Math.min(100, Math.round(raw.width)))
  }
  return Object.keys(out).length > 0 ? out : null
}

function cleanKindPresets(raw: unknown): KindPresetsOverride | undefined {
  if (!isRecord(raw)) return undefined
  const out: KindPresetsOverride = {}
  for (const hand of HANDS) {
    const rawHand = raw[hand]
    if (!isRecord(rawHand)) continue
    const handMap: Partial<Record<PresetKind, Partial<ReaderSettings>>> = {}
    for (const kind of PRESET_KINDS) {
      const cleaned = cleanPartialReaderSettings(rawHand[kind])
      if (cleaned) handMap[kind] = cleaned
    }
    if (Object.keys(handMap).length > 0) out[hand] = handMap
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function readRawKindPresets(): KindPresetsOverride | undefined {
  try {
    const raw = getLesen(PRESETS_KEY)
    return raw ? cleanKindPresets(JSON.parse(raw)) : undefined
  } catch {
    return undefined
  }
}

function cleanReaderDevice(raw: unknown): ReaderDevice | undefined {
  if (!isRecord(raw)) return undefined
  const dim = typeof raw.dim === 'number' && Number.isFinite(raw.dim) ? Math.min(0.7, Math.max(0, raw.dim)) : 0
  const speed = typeof raw.autoSpeed === 'number' && Number.isFinite(raw.autoSpeed) ? Math.round(raw.autoSpeed) : 2
  return {
    band: raw.band === 'left' || raw.band === 'right' ? raw.band : 'bottom',
    fullscreen: raw.fullscreen === true,
    awake: raw.awake !== false,
    dim,
    warm: raw.warm === true,
    gap: raw.gap === true,
    trimMargins: raw.trimMargins === true,
    autoSpeed: speed >= 1 && speed <= 5 ? speed : 2,
  }
}

function cleanReaderSettings(raw: unknown): ReaderSettings | undefined {
  if (!isRecord(raw)) return undefined
  return {
    mode: raw.mode === 'single' || raw.mode === 'double' ? raw.mode : 'strip',
    rtl: raw.rtl === true,
    fit: raw.fit === 'width' ? 'width' : 'height',
    width: typeof raw.width === 'number' && Number.isFinite(raw.width) ? Math.max(30, Math.min(100, Math.round(raw.width))) : 100,
  }
}

function cleanLibraryView(raw: unknown): LibraryView | undefined {
  if (!isRecord(raw)) return undefined
  return {
    filter: typeof raw.filter === 'string' && LIBRARY_FILTERS.has(raw.filter) ? (raw.filter as LibraryView['filter']) : 'all',
    sort: typeof raw.sort === 'string' && LIBRARY_SORTS.has(raw.sort) ? (raw.sort as LibraryView['sort']) : 'recent',
    layout: typeof raw.layout === 'string' && LIBRARY_LAYOUTS.has(raw.layout) ? (raw.layout as LibraryView['layout']) : 'poster',
    onlyUnread: raw.onlyUnread === true,
    tag: typeof raw.tag === 'string' ? raw.tag : null,
  }
}

function cleanDownloadPrefs(raw: unknown): SafeDownloadPrefs | undefined {
  if (!isRecord(raw)) return undefined
  const out: SafeDownloadPrefs = {}
  if (typeof raw.videoPref === 'string' && VIDEO_PREFS.has(raw.videoPref)) out.videoPref = raw.videoPref
  if (typeof raw.videoAdaptMode === 'string' && VIDEO_ADAPT_MODES.has(raw.videoAdaptMode)) out.videoAdaptMode = raw.videoAdaptMode
  if (typeof raw.audioPref === 'string' && AUDIO_PREFS.has(raw.audioPref)) out.audioPref = raw.audioPref
  if (typeof raw.directPref === 'string' && DIRECT_PREFS.has(raw.directPref)) out.directPref = raw.directPref
  if (typeof raw.deliveryMode === 'string' && DELIVERY_MODES.has(raw.deliveryMode)) out.deliveryMode = raw.deliveryMode
  if (typeof raw.aniworldLanguage === 'string' && ANIWORLD_LANGS.has(raw.aniworldLanguage)) out.aniworldLanguage = raw.aniworldLanguage
  if (typeof raw.directToDisk === 'boolean') out.directToDisk = raw.directToDisk
  if (typeof raw.folderScheme === 'string' && FOLDER_SCHEMES.has(raw.folderScheme)) out.folderScheme = raw.folderScheme
  return Object.keys(out).length > 0 ? out : undefined
}

function readSafeDownloadPrefs(): SafeDownloadPrefs | undefined {
  try {
    if (typeof localStorage === 'undefined') return undefined
    const raw = localStorage.getItem(DOWNLOAD_PREFS_KEY)
    return raw ? cleanDownloadPrefs(JSON.parse(raw)) : undefined
  } catch {
    return undefined
  }
}

function cleanArchiveRules(raw: unknown): Record<ArchivePart, ArchiveRules> | undefined {
  if (!isRecord(raw)) return undefined
  const days = (val: unknown): number | null => (typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.round(val) : null)
  const one = (part: unknown): ArchiveRules => {
    const obj = isRecord(part) ? part : {}
    return { done: days(obj.done), dropped: days(obj.dropped), idle: days(obj.idle) }
  }
  if (!isRecord(raw.merk) && !isRecord(raw.lesen)) return undefined
  return { merk: one(raw.merk), lesen: one(raw.lesen) }
}

function cleanSettings(raw: unknown): FullBackupSettings {
  if (!isRecord(raw)) return {}
  const settings: FullBackupSettings = {}
  if (raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'system') settings.theme = raw.theme
  if (isRecord(raw.festtage)) settings.festtage = normalizeFesttageMap(raw.festtage)
  if (typeof raw.haptics === 'boolean') settings.haptics = raw.haptics
  const readerDevice = cleanReaderDevice(raw.readerDevice)
  if (readerDevice) settings.readerDevice = readerDevice
  const kindPresets = cleanKindPresets(raw.kindPresets)
  if (kindPresets) settings.kindPresets = kindPresets
  const readerPhoneSettings = cleanReaderSettings(raw.readerPhoneSettings)
  if (readerPhoneSettings) settings.readerPhoneSettings = readerPhoneSettings
  const libraryView = cleanLibraryView(raw.libraryView)
  if (libraryView) settings.libraryView = libraryView
  if (Array.isArray(raw.languageOrder)) settings.languageOrder = normalizeOrder(raw.languageOrder)
  if (typeof raw.downloadChime === 'boolean') settings.downloadChime = raw.downloadChime
  if (typeof raw.pauseOnMinimize === 'boolean') settings.pauseOnMinimize = raw.pauseOnMinimize
  const downloadPrefs = cleanDownloadPrefs(raw.downloadPrefs)
  if (downloadPrefs) settings.downloadPrefs = downloadPrefs
  const archiveRules = cleanArchiveRules(raw.archiveRules)
  if (archiveRules) settings.archiveRules = archiveRules
  return settings
}

function cleanAct(raw: unknown): Act | null {
  if (!isRecord(raw)) return null
  if (typeof raw.id !== 'string' || !raw.id) return null
  if (typeof raw.t !== 'number' || !Number.isFinite(raw.t)) return null
  if (typeof raw.k !== 'string' || !ACT_KINDS.includes(raw.k as ActKind)) return null
  return {
    id: raw.id,
    t: raw.t,
    k: raw.k as ActKind,
    ...(typeof raw.ref === 'string' ? { ref: raw.ref } : {}),
    ...(typeof raw.s === 'string' ? { s: raw.s } : {}),
    ...(typeof raw.n === 'number' && Number.isFinite(raw.n) ? { n: raw.n } : {}),
  }
}

function cleanWrapped(raw: unknown): FullBackupWrapped {
  if (!isRecord(raw)) return { on: true, since: null, years: {} }
  const on = typeof raw.on === 'boolean' ? raw.on : true
  const since = typeof raw.since === 'number' && Number.isFinite(raw.since) ? raw.since : null
  const years: Record<string, Act[]> = {}
  if (isRecord(raw.years)) {
    for (const [year, entries] of Object.entries(raw.years)) {
      if (!/^\d{4}$/.test(year) || !Array.isArray(entries)) continue
      const seen = new Set<string>()
      const valid: Act[] = []
      for (const entry of entries) {
        const act = cleanAct(entry)
        if (act && !seen.has(act.id)) {
          seen.add(act.id)
          valid.push(act)
        }
      }
      if (valid.length > 0) years[year] = valid
    }
  }
  return { on, since, years }
}

function collectLesenExtras(): Record<string, { value: string; at: number }> | undefined {
  const extras: Record<string, { value: string; at: number }> = {}
  for (const key of LESEN_KEYS) {
    if (HANDLED_LESEN_KEYS.has(key) || SECRET_KEY_RE.test(key)) continue
    const value = getLesen(key)
    if (value !== null) {
      extras[key] = { value, at: lesenTime(key) }
    }
  }
  return Object.keys(extras).length > 0 ? extras : undefined
}

function cleanLesenExtras(raw: unknown): Record<string, { value: string; at: number }> | undefined {
  if (!isRecord(raw)) return undefined
  const allowed = new Set<string>(LESEN_KEYS)
  const out: Record<string, { value: string; at: number }> = {}
  for (const [key, entry] of Object.entries(raw)) {
    if (!allowed.has(key) || HANDLED_LESEN_KEYS.has(key) || SECRET_KEY_RE.test(key)) continue
    if (isRecord(entry) && typeof entry.value === 'string' && typeof entry.at === 'number' && Number.isFinite(entry.at)) {
      out[key] = { value: entry.value, at: entry.at }
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function cleanGalleryMeta(raw: unknown): GalleryMetaFile | undefined {
  if (!isRecord(raw)) return undefined
  const parsed = parseGalleryMeta(raw)
  return Object.keys(parsed.items).length > 0 ? parsed : undefined
}

function countGalleryFavorites(meta: GalleryMetaFile | undefined): number {
  if (!meta) return 0
  let total = 0
  for (const entry of Object.values(meta.items)) {
    if (entry.favorite) total += 1
  }
  return total
}

function countWrappedActs(years: Record<string, Act[]> | undefined): number {
  if (!years) return 0
  let total = 0
  for (const list of Object.values(years)) total += list.length
  return total
}

function summarizePayload(payload: FullBackupPayload, createdAt: string, appVersion: string): FullBackupSummary {
  return {
    merklisteCount: payload.merkliste.items.length,
    lesenSeriesCount: Object.keys(payload.lesen.series).length,
    lesenStandsCount: Object.keys(payload.lesen.stands).length,
    profilesCount: payload.profiles.profiles.length,
    calendarCount: payload.calendar.length,
    journalCount: countWrappedActs(payload.wrapped.years),
    galleryFavoritesCount: countGalleryFavorites(payload.galleryMeta),
    hasSettings: Object.keys(payload.settings).length > 0,
    createdAt,
    appVersion,
  }
}

function parsePayload(raw: unknown): FullBackupPayload | null {
  if (!isRecord(raw)) return null
  const knownSection =
    'merkliste' in raw ||
    'lesen' in raw ||
    'profiles' in raw ||
    'calendar' in raw ||
    'wrapped' in raw ||
    'settings' in raw ||
    'galleryMeta' in raw
  if (!knownSection) return null

  // 1. Merkliste
  let rawMerkItems: unknown[] = []
  if (isRecord(raw.merkliste) && Array.isArray(raw.merkliste.items)) {
    rawMerkItems = raw.merkliste.items
  } else if (Array.isArray(raw.merkliste)) {
    rawMerkItems = raw.merkliste
  }
  const merkItemsClean = rawMerkItems
    .filter((entry): entry is Partial<SavedLinkItem> => isRecord(entry))
    .map((entry) => createMerkItem(entry))

  // 2. Lesen (delegated to `readLesenFile` so any future fields in `lesenMerge` are preserved)
  let lesen: LesenFile = emptyLesen()
  if (isRecord(raw.lesen)) {
    const parsedLesen = readLesenFile(JSON.stringify({ kind: 'sondra-lesen', version: 1, ...raw.lesen }))
    if (parsedLesen) lesen = parsedLesen
  }
  // Until 1.3.17 the titles kept in „Quellen“ lay beside the rest of „Lesen“, as one value.
  const keptBefore = isRecord(raw.lesenExtras) ? raw.lesenExtras[BOOKS_KEY] : null
  if (Object.keys(lesen.books).length === 0 && isRecord(keptBefore) && typeof keptBefore.value === 'string') lesen.books = travellingBooks(readBookList(keptBefore.value))
  const lesenExtras = cleanLesenExtras(raw.lesenExtras)

  // 3. Profiles
  const profiles = readProfileFile(raw.profiles ?? null)

  // 4. Calendar
  const calById = new Map<string, CalEvent>()
  if (Array.isArray(raw.calendar)) {
    for (const entry of raw.calendar) {
      const normalized = normalizeEvent(entry)
      if (!normalized) continue
      const prev = calById.get(normalized.id)
      if (!prev || normalized.updatedAt > prev.updatedAt) calById.set(normalized.id, normalized)
    }
  }
  const calendar = [...calById.values()].slice(0, EVENTS_MAX)

  // 4b. Imported release calendar feeds (optional, backward-compatible with older backups)
  const feedById = new Map<string, CalendarFeed>()
  if (Array.isArray(raw.calendarFeeds)) {
    for (const entry of raw.calendarFeeds) {
      const normalized = normalizeCalendarFeed(entry)
      if (!normalized) continue
      const prev = feedById.get(normalized.id)
      if (!prev || normalized.updatedAt > prev.updatedAt) feedById.set(normalized.id, normalized)
    }
  }
  const calendarFeeds = [...feedById.values()].slice(0, FEEDS_MAX)

  // 5. Wrapped journal
  const wrapped = cleanWrapped(raw.wrapped)

  // 6. Settings
  const settings = cleanSettings(raw.settings)

  // 7. Gallery favorites metadata (optional, backward-compatible with older backups)
  const galleryMeta = cleanGalleryMeta(raw.galleryMeta)

  return {
    merkliste: { items: merkItemsClean },
    lesen,
    ...(lesenExtras ? { lesenExtras } : {}),
    profiles,
    calendar,
    ...(calendarFeeds.length > 0 ? { calendarFeeds } : {}),
    wrapped,
    settings,
    ...(galleryMeta ? { galleryMeta } : {}),
  }
}

/* -- Export ------------------------------------------------------------------------------------------------------ */

/** Collects all portable Sondra data into a clean, secret-free payload. */
export function collectFullBackupPayload(): FullBackupPayload {
  // 1. Merkliste via its existing export helper
  let merkItemsList: SavedLinkItem[] = []
  try {
    const parsed = JSON.parse(exportMerkliste()) as { items?: SavedLinkItem[] }
    if (Array.isArray(parsed.items)) merkItemsList = parsed.items
  } catch {
    merkItemsList = []
  }

  // 2. Lesen via its existing local snapshot helper (+ any extra portable `LESEN_KEYS`)
  foldPlaces()
  const lesen = localLesen()
  lesen.savedAt = Date.now()
  const lesenExtras = collectLesenExtras()

  // 3. Profiles via the profiles store
  const profiles = readProfileFile(useProfiles.getState().file)

  // 4. Calendar events & imported release calendar feeds
  const calendar = useCalendar
    .getState()
    .events.map((event) => normalizeEvent(event))
    .filter((event): event is CalEvent => event !== null)
  const calendarFeeds = useCalendarFeeds
    .getState()
    .feeds.map((feed) => normalizeCalendarFeed(feed))
    .filter((feed): feed is CalendarFeed => feed !== null)

  // 5. Wrapped journal
  const journal = readJournal()
  const wrapped: FullBackupWrapped = {
    on: useWrappedLog.getState().on,
    since: journal?.since ?? null,
    years: journal ? journal.years : {},
  }

  // 6. Harmless user preferences (strict allowlist — never OAuth tokens, API keys, or PIN hashes)
  const kindPresets = readRawKindPresets()
  const downloadPrefs = readSafeDownloadPrefs()
  const hasPhoneReaderSettings = getLesen(READER_PHONE_SETTINGS_KEY) !== null
  const settings: FullBackupSettings = {
    theme: readThemeChoice(),
    festtage: normalizeFesttageMap(useFesttage.getState().choices),
    haptics: readHapticsPref(),
    readerDevice: readReaderDevice(),
    ...(kindPresets ? { kindPresets } : {}),
    ...(hasPhoneReaderSettings ? { readerPhoneSettings: readSettings('phone') } : {}),
    libraryView: readView(),
    languageOrder: getLanguageOrder(),
    downloadChime: getDownloadChimeEnabled(),
    pauseOnMinimize: usePauseOnMinimize.getState().on,
    ...(downloadPrefs ? { downloadPrefs } : {}),
    archiveRules: useArchiveRules.getState(),
  }

  // 7. Gallery favorites metadata (`sondra:galerie:meta`)
  const galleryMeta = cleanGalleryMeta(readGalleryMeta())

  return {
    merkliste: { items: merkItemsList },
    lesen,
    ...(lesenExtras ? { lesenExtras } : {}),
    profiles,
    calendar,
    ...(calendarFeeds.length > 0 ? { calendarFeeds } : {}),
    wrapped,
    settings,
    ...(galleryMeta ? { galleryMeta } : {}),
  }
}

/**
 * Builds a complete `.sondra` backup file (plain JSON envelope by default, or XChaCha20-Poly1305 encrypted
 * with a PBKDF2-SHA-256 key when `options.password` is provided).
 */
export async function createFullBackup(options?: { password?: string; now?: Date }): Promise<FullBackupResult> {
  const now = options?.now ?? new Date()
  const createdAt = now.toISOString()
  const appVersion = APP_VERSION
  const filename = fullBackupFileName(now)
  const payload = collectFullBackupPayload()
  const summary = summarizePayload(payload, createdAt, appVersion)
  const password = options?.password ?? ''

  let envelope: FullBackupEnvelope
  let encrypted = false

  if (password.length > 0) {
    encrypted = true
    const salt = randomBytes(16)
    const nonce = randomBytes(24)
    const key = await deriveKey(password, salt, BACKUP_ITERATIONS)
    const plaintext = new TextEncoder().encode(JSON.stringify(payload))
    const ciphertext = xchacha20poly1305(key, nonce).encrypt(plaintext)
    envelope = {
      kind: FULL_BACKUP_KIND,
      version: FULL_BACKUP_VERSION,
      encrypted: true,
      createdAt,
      appVersion,
      kdf: BACKUP_KDF,
      iterations: BACKUP_ITERATIONS,
      salt: toBase64(salt),
      nonce: toBase64(nonce),
      cipher: BACKUP_CIPHER,
      ciphertext: toBase64(ciphertext),
    }
  } else {
    envelope = {
      kind: FULL_BACKUP_KIND,
      version: FULL_BACKUP_VERSION,
      encrypted: false,
      createdAt,
      appVersion,
      payload,
    }
  }

  const text = JSON.stringify(envelope)
  const bytes = new TextEncoder().encode(text)
  return { filename, text, bytes, encrypted, createdAt, appVersion, summary }
}

/* -- Inspect / Decrypt ------------------------------------------------------------------------------------------- */

/**
 * Parses and optionally decrypts a `.sondra` backup file for previewing before merging.
 * If the file is encrypted and no password is given, returns `{ ok: true, needsPassword: true, ... }`.
 */
export async function inspectFullBackup(
  textOrBytes: string | Uint8Array,
  password?: string,
): Promise<FullBackupInspectResult> {
  let rawText: string
  try {
    rawText = typeof textOrBytes === 'string' ? textOrBytes : new TextDecoder('utf-8', { fatal: false }).decode(textOrBytes)
  } catch {
    return { ok: false, error: 'Die Datei liess sich nicht lesen.' }
  }

  const trimmed = rawText.replace(/^\uFEFF/, '').trim()
  if (!trimmed) {
    return { ok: false, error: 'Die Datei ist leer.' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, error: 'Die Datei ist keine gültige Sondra-Sicherung — sie lässt sich nicht als JSON lesen.' }
  }

  if (!isRecord(parsed) || parsed.kind !== FULL_BACKUP_KIND) {
    return { ok: false, error: 'Das ist keine Komplett-Sicherung von Sondra.' }
  }

  if (parsed.version !== FULL_BACKUP_VERSION) {
    return { ok: false, error: 'Diese Sicherung stammt aus einer neueren oder nicht unterstützten Sondra-Fassung.' }
  }

  const createdAt = typeof parsed.createdAt === 'string' ? parsed.createdAt : ''
  const appVersion = typeof parsed.appVersion === 'string' ? parsed.appVersion : ''

  if (parsed.encrypted === true) {
    if (
      parsed.kdf !== BACKUP_KDF ||
      parsed.cipher !== BACKUP_CIPHER ||
      typeof parsed.iterations !== 'number' ||
      !Number.isInteger(parsed.iterations) ||
      parsed.iterations < MIN_ITERATIONS ||
      parsed.iterations > MAX_ITERATIONS ||
      typeof parsed.salt !== 'string' ||
      typeof parsed.nonce !== 'string' ||
      typeof parsed.ciphertext !== 'string'
    ) {
      return { ok: false, error: 'Die verschlüsselte Sicherung ist unvollständig oder beschädigt.' }
    }

    let salt: Uint8Array
    let nonce: Uint8Array
    let ciphertext: Uint8Array
    try {
      salt = fromBase64(parsed.salt)
      nonce = fromBase64(parsed.nonce)
      ciphertext = fromBase64(parsed.ciphertext)
    } catch {
      return { ok: false, error: 'Die verschlüsselte Sicherung ist beschädigt.' }
    }

    if (salt.length < 8 || nonce.length !== 24 || ciphertext.length < 16) {
      return { ok: false, error: 'Die verschlüsselte Sicherung ist beschädigt.' }
    }

    if (!password) {
      return { ok: true, needsPassword: true, encrypted: true, createdAt, appVersion }
    }

    let plaintextBytes: Uint8Array
    try {
      const key = await deriveKey(password, salt, parsed.iterations)
      plaintextBytes = xchacha20poly1305(key, nonce).decrypt(ciphertext)
    } catch {
      return {
        ok: false,
        error: 'Das Passwort oder der PIN stimmt nicht.',
        wrongPassword: true,
      }
    }

    let decryptedRaw: unknown
    try {
      decryptedRaw = JSON.parse(new TextDecoder().decode(plaintextBytes))
    } catch {
      return { ok: false, error: 'Der Inhalt der entschlüsselten Sicherung ist beschädigt.' }
    }

    const payload = parsePayload(decryptedRaw)
    if (!payload) {
      return { ok: false, error: 'Die Sicherung enthält keine lesbaren Sondra-Daten.' }
    }

    return {
      ok: true,
      needsPassword: false,
      encrypted: true,
      createdAt,
      appVersion,
      payload,
      summary: summarizePayload(payload, createdAt, appVersion),
    }
  }

  if (parsed.encrypted !== false && parsed.encrypted !== undefined) {
    return { ok: false, error: 'Die Sicherungsdatei hat ein unbekanntes Format.' }
  }

  const payload = parsePayload(parsed.payload)
  if (!payload) {
    return { ok: false, error: 'Die Sicherung enthält keine lesbaren Sondra-Daten.' }
  }

  return {
    ok: true,
    needsPassword: false,
    encrypted: false,
    createdAt,
    appVersion,
    payload,
    summary: summarizePayload(payload, createdAt, appVersion),
  }
}

/* -- Apply / Merge ----------------------------------------------------------------------------------------------- */

function mergeFesttageSetting(map: FesttageMap): void {
  const clean = normalizeFesttageMap(map)
  if (allFesttageSeasonal(clean)) {
    setAllFesttage('season')
    return
  }
  if (allFesttageOff(clean)) {
    setAllFesttage('off')
    return
  }
  const alwaysId = FESTTAG_IDS.find((id) => clean[id] === 'always')
  if (alwaysId) {
    setFesttagChoice(alwaysId, 'always')
    return
  }
  setAllFesttage('season')
  for (const id of FESTTAG_IDS) {
    if (clean[id] === 'off') setFesttagChoice(id, 'off')
  }
}

function mergeExtraLesenValue(localRaw: string | null, localAt: number, incoming: { value: string; at: number }): string {
  if (localRaw === null) return incoming.value
  if (localRaw === incoming.value) return localRaw
  try {
    const localParsed: unknown = JSON.parse(localRaw)
    const incomingParsed: unknown = JSON.parse(incoming.value)

    if (Array.isArray(localParsed) && Array.isArray(incomingParsed)) {
      const keyOf = (item: unknown): string => {
        if (isRecord(item)) {
          if (typeof item.id === 'string' && item.id) return `id:${item.id}`
          if (typeof item.source === 'string' && typeof item.url === 'string') return `src:${item.source}|${item.url}`
        }
        return JSON.stringify(item)
      }
      const timeOf = (item: unknown): number => {
        if (!isRecord(item)) return 0
        if (typeof item.updatedAt === 'number') return item.updatedAt
        if (typeof item.at === 'number') return item.at
        if (typeof item.added === 'number') return item.added
        return 0
      }
      const byKey = new Map<string, unknown>()
      for (const item of localParsed) byKey.set(keyOf(item), item)
      for (const item of incomingParsed) {
        const key = keyOf(item)
        const existing = byKey.get(key)
        if (existing === undefined || timeOf(item) > timeOf(existing)) {
          byKey.set(key, item)
        }
      }
      return JSON.stringify([...byKey.values()])
    }

    if (isRecord(localParsed) && isRecord(incomingParsed)) {
      const merged: Record<string, unknown> = { ...localParsed }
      const timeOf = (item: unknown): number => {
        if (!isRecord(item)) return 0
        if (typeof item.updatedAt === 'number') return item.updatedAt
        if (typeof item.at === 'number') return item.at
        return 0
      }
      for (const [k, v] of Object.entries(incomingParsed)) {
        if (!(k in merged)) {
          merged[k] = v
        } else {
          const tIn = timeOf(v)
          const tLoc = timeOf(merged[k])
          if (tIn > tLoc || (tIn === 0 && tLoc === 0 && incoming.at > localAt)) {
            merged[k] = v
          }
        }
      }
      return JSON.stringify(merged)
    }
  } catch {
    // Non-JSON string values fall back to timestamp comparison.
  }
  return incoming.at > localAt ? incoming.value : localRaw
}

/**
 * Merges a validated full backup payload into the current device's Sondra state.
 * Existing newer local entries are preserved across all domains rather than blindly overwritten.
 */
export function applyFullBackup(payload: FullBackupPayload): FullBackupApplyResult {
  // 1. Merkliste (existing merge logic: newer `updatedAt` wins, local-only items stay)
  let merkResult: FullBackupApplyResult['merkliste'] = { added: 0, updated: 0, same: 0, kept: 0, saved: true }
  const normalizedMerk = (payload.merkliste?.items ?? [])
    .filter((entry) => isRecord(entry))
    .map((entry) => createMerkItem(entry))
  if (normalizedMerk.length > 0) {
    const imported = importMerkliste(normalizedMerk)
    merkResult = {
      added: imported.result.added,
      updated: imported.result.updated,
      same: imported.result.same,
      kept: imported.result.kept,
      saved: imported.saved,
    }
  }

  // 2. Lesen (existing `lesenStep` / `mergeLesen` logic + `reloadSeriesPrefs` + extra portable `LESEN_KEYS`)
  const standsBefore = readStands()
  const seriesBefore = { ...useSeriesPrefs.getState().map }
  if (payload.lesen) {
    foldPlaces()
    lesenStep(payload.lesen)
    reloadSeriesPrefs()
  }
  const standsAfter = readStands()
  const seriesAfter = useSeriesPrefs.getState().map
  const allStandKeys = new Set([...Object.keys(standsBefore), ...Object.keys(standsAfter)])
  let standsChanged = 0
  for (const key of allStandKeys) {
    if (JSON.stringify(standsBefore[key]) !== JSON.stringify(standsAfter[key])) standsChanged += 1
  }
  const allSeriesKeys = new Set([...Object.keys(seriesBefore), ...Object.keys(seriesAfter)])
  let seriesChanged = 0
  for (const key of allSeriesKeys) {
    if (JSON.stringify(seriesBefore[key]) !== JSON.stringify(seriesAfter[key])) seriesChanged += 1
  }

  let extrasChanged = 0
  const allowedLesen = new Set<string>(LESEN_KEYS)
  if (payload.lesenExtras) {
    for (const [key, entry] of Object.entries(payload.lesenExtras)) {
      if (!allowedLesen.has(key) || HANDLED_LESEN_KEYS.has(key) || SECRET_KEY_RE.test(key)) continue
      const localRaw = getLesen(key)
      const mergedVal = mergeExtraLesenValue(localRaw, lesenTime(key), entry)
      if (mergedVal !== localRaw) {
        setLesen(key, mergedVal)
        extrasChanged += 1
      }
    }
  }

  // 3. Profiles (existing `mergeProfileFiles` + `applyProfileFile`)
  const localProfiles = useProfiles.getState().file
  const incomingProfiles = readProfileFile(payload.profiles)
  const mergedProfiles = mergeProfileFiles(localProfiles, incomingProfiles)
  const localProfileMap = new Map(localProfiles.profiles.map((profile) => [profile.id, profile]))
  let profilesAdded = 0
  let profilesUpdated = 0
  for (const profile of mergedProfiles.profiles) {
    const before = localProfileMap.get(profile.id)
    if (!before) profilesAdded += 1
    else if (JSON.stringify(before) !== JSON.stringify(profile)) profilesUpdated += 1
  }
  if (JSON.stringify(localProfiles) !== JSON.stringify(mergedProfiles)) {
    applyProfileFile(mergedProfiles)
  }

  // 4. Calendar (merge by `id`: preserve existing, add new, adopt newer `updatedAt`)
  const currentEvents = useCalendar.getState().events
  const eventMap = new Map<string, CalEvent>(currentEvents.map((event) => [event.id, event]))
  let calAdded = 0
  let calUpdated = 0
  let calSame = 0
  let calKept = 0
  for (const rawEvent of payload.calendar ?? []) {
    const incoming = normalizeEvent(rawEvent)
    if (!incoming) continue
    const existing = eventMap.get(incoming.id)
    if (!existing) {
      eventMap.set(incoming.id, incoming)
      calAdded += 1
    } else if (incoming.updatedAt > existing.updatedAt) {
      eventMap.set(incoming.id, incoming)
      calUpdated += 1
    } else if (incoming.updatedAt === existing.updatedAt) {
      calSame += 1
    } else {
      calKept += 1
    }
  }
  let calSaved = true
  if (calAdded > 0 || calUpdated > 0) {
    const mergedEvents = [...eventMap.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, EVENTS_MAX)
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CALENDAR_KEY, JSON.stringify(mergedEvents))
      }
    } catch {
      calSaved = false
    }
    useCalendar.setState({ events: mergedEvents, saveFailed: !calSaved })
  }

  // 4b. Imported release calendar feeds (merge by `id`, later `updatedAt` wins)
  const incomingFeeds = (payload.calendarFeeds ?? [])
    .map((feed) => normalizeCalendarFeed(feed))
    .filter((feed): feed is CalendarFeed => feed !== null)
  if (incomingFeeds.length > 0) {
    const localFeeds = useCalendarFeeds.getState().feeds
    const mergedFeeds = mergeCalendarFeeds(localFeeds, incomingFeeds, readFeedsRemoved(), {})
    if (JSON.stringify(localFeeds) !== JSON.stringify(mergedFeeds.feeds)) {
      applyCalendarFeeds(mergedFeeds.feeds, mergedFeeds.removed)
    }
  }

  // 5. Wrapped journal (`note(acts)` deduplicates automatically by `id`)
  const journalBefore = countWrappedActs(readJournal()?.years)
  const incomingActs: Act[] = []
  for (const list of Object.values(payload.wrapped?.years ?? {})) {
    for (const rawAct of list) {
      const act = cleanAct(rawAct)
      if (act) incomingActs.push(act)
    }
  }
  const wasLogOn = useWrappedLog.getState().on
  const targetLogOn = typeof payload.wrapped?.on === 'boolean' ? payload.wrapped.on : wasLogOn
  if (incomingActs.length > 0) {
    if (!useWrappedLog.getState().on) setWrappedLogOn(true)
    note(incomingActs)
  }
  if (useWrappedLog.getState().on !== targetLogOn) {
    setWrappedLogOn(targetLogOn)
  }
  const journalAfter = countWrappedActs(readJournal()?.years)
  const wrappedAdded = Math.max(0, journalAfter - journalBefore)

  // 6. Harmless user settings
  const settings = cleanSettings(payload.settings)
  let settingsApplied = 0
  let appliedTheme: ThemeChoice | undefined

  if (settings.theme) {
    appliedTheme = settings.theme
    if (typeof document !== 'undefined') {
      applyThemeChoice(settings.theme)
    } else {
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_KEY, settings.theme)
      } catch {
        // Ignore storage failure
      }
    }
    settingsApplied += 1
  }

  if (settings.festtage) {
    mergeFesttageSetting(settings.festtage)
    settingsApplied += 1
  }

  if (typeof settings.haptics === 'boolean') {
    setHapticsEnabled(settings.haptics)
    settingsApplied += 1
  }

  if (settings.readerDevice) {
    setReaderDevice(settings.readerDevice)
    settingsApplied += 1
  }

  if (settings.kindPresets) {
    let presetsSet = false
    for (const hand of HANDS) {
      const handPresets = settings.kindPresets[hand]
      if (!handPresets) continue
      for (const kind of PRESET_KINDS) {
        const preset = handPresets[kind]
        if (preset) {
          setKindPreset(hand, kind, preset)
          presetsSet = true
        }
      }
    }
    if (presetsSet) settingsApplied += 1
  }

  if (settings.readerPhoneSettings) {
    saveSettings(settings.readerPhoneSettings, 'phone')
    settingsApplied += 1
  }

  if (settings.libraryView) {
    saveView(settings.libraryView)
    settingsApplied += 1
  }

  if (settings.languageOrder) {
    setLanguageOrder(settings.languageOrder)
    settingsApplied += 1
  }

  if (typeof settings.downloadChime === 'boolean') {
    setDownloadChimeEnabled(settings.downloadChime)
    settingsApplied += 1
  }

  if (typeof settings.pauseOnMinimize === 'boolean') {
    setPauseOnMinimize(settings.pauseOnMinimize)
    settingsApplied += 1
  }

  if (settings.downloadPrefs && Object.keys(settings.downloadPrefs).length > 0) {
    try {
      if (typeof localStorage !== 'undefined') {
        const currentRaw = localStorage.getItem(DOWNLOAD_PREFS_KEY)
        const current = currentRaw ? (cleanDownloadPrefs(JSON.parse(currentRaw)) ?? {}) : {}
        localStorage.setItem(DOWNLOAD_PREFS_KEY, JSON.stringify({ ...current, ...settings.downloadPrefs }))
      }
      settingsApplied += 1
    } catch {
      // Ignore storage failure
    }
  }

  if (settings.archiveRules) {
    setArchiveRules('merk', settings.archiveRules.merk)
    setArchiveRules('lesen', settings.archiveRules.lesen)
    settingsApplied += 1
  }

  // 7. Gallery favorites metadata (`mergeGalleryMeta`: newer `favoriteAt` wins per key)
  let galleryMetaChanged = 0
  let galleryMetaTotal = Object.keys(readGalleryMeta().items).length
  const incomingGalleryMeta = cleanGalleryMeta(payload.galleryMeta)
  if (incomingGalleryMeta) {
    const localMeta = readGalleryMeta()
    const mergedMeta = mergeGalleryMeta(localMeta, incomingGalleryMeta)
    const keys = new Set([...Object.keys(localMeta.items), ...Object.keys(mergedMeta.items)])
    for (const key of keys) {
      const before = localMeta.items[key]
      const after = mergedMeta.items[key]
      if (!before || !after || before.favorite !== after.favorite || before.favoriteAt !== after.favoriteAt) {
        galleryMetaChanged += 1
      }
    }
    if (!sameGalleryMeta(localMeta, mergedMeta)) {
      applyGalleryMeta(mergedMeta, { notifyLocal: true })
    }
    galleryMetaTotal = Object.keys(mergedMeta.items).length
  }

  return {
    merkliste: merkResult,
    lesen: {
      standsChanged,
      seriesChanged,
      extrasChanged,
    },
    profiles: {
      added: profilesAdded,
      updated: profilesUpdated,
      total: mergedProfiles.profiles.length,
    },
    calendar: {
      added: calAdded,
      updated: calUpdated,
      same: calSame,
      kept: calKept,
      saved: calSaved,
    },
    wrapped: {
      added: wrappedAdded,
      on: targetLogOn,
    },
    settings: {
      applied: settingsApplied,
      ...(appliedTheme ? { theme: appliedTheme } : {}),
    },
    galleryMeta: {
      changed: galleryMetaChanged,
      total: galleryMetaTotal,
    },
  }
}
