/**
 * „Quellen“ on the page: what the Android app (`ch.lizge.sondra.quellen`) runs —
 * extension stores as Mihon has them, their extensions, browsing a source and
 * chapters downloaded into `Download/Sondra/Lesen` in Mihon's layout.
 *
 * Nothing is built in (4.12.2026: „standardmässig sind keine Quellen gegeben“):
 * a store is added by its address, its signing key is shown before it is
 * trusted, and the app holds every extension to that key.
 *
 * Only in the Android app. Everything here goes through the bridge; the answers
 * are plain data, the errors short codes turned into sentences by `problemText`.
 */

import { ANDROID_BRIDGE } from './android'
import type { MangaRoot } from './manga'
import { blobSource } from './zipRead'
import { keptPath } from './mihonPaths'

export { keptPath }

export interface QStore {
  indexUrl: string
  name: string
  badge: string
  signingKey: string
  website: string
}

export interface QSource {
  /** 64-bit, as a string. */
  id: string
  name: string
  lang: string
  latest: boolean
  browsable: boolean
}

export interface QInstalled {
  pkg: string
  name: string
  version: string
  versionCode: number
  lang: string
  nsfw: boolean
  sources: QSource[]
}

export interface QOffer {
  name: string
  pkg: string
  icon: string
  lang: string
  version: string
  versionCode: number
  nsfw: boolean
  supported: boolean
  installed: number | null
  sources: { name: string; lang: string }[]
}

export interface QManga {
  url: string
  title: string
  thumbnail: string | null
  author?: string | null
  artist?: string | null
  description?: string | null
  genre?: string | null
  status?: number
  web?: string | null
  /**
   * What the source noted on the title for itself (Mihon's `SManga.memo`, JSON as text): handed back untouched.
   * Missing from an app before 1.2.15.
   */
  memo?: string | null
}

export interface QChapter {
  url: string
  name: string
  scanlator: string | null
  number: number
  date: number
  /** Already in Download/Sondra/Lesen. */
  kept: boolean
  /** Where it lies then (`downloads/…`, served under /__app/mihon/); missing from an app before 1.2.13. */
  path?: string | null
  /** Where it would lie, kept or not (`downloads/<Quelle>/<Titel>/<Kapitel>.cbz`); from 1.2.19. */
  file?: string | null
  /** Drive holds it too, wherever else it lies (from 1.2.19). */
  drive?: boolean
  /** On the phone, or only in „Sondra/Lesen“ in Drive (from 1.2.16; an older app means the phone). */
  where?: 'phone' | 'drive' | null
  /**
   * What the source noted on the chapter for itself (`SChapter.memo`, JSON as text). Newer extensions keep the
   * chapter's id there and answer „Refresh the chapter list“ without it — so it goes back with every chapter.
   */
  memo?: string | null
}

export interface QJob {
  id: string
  source: string
  title: string
  chapter: string
  url: string
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
  page: number
  pages: number
  /** A code (`network`, `storage`, `source`, `no-pages` …); from 1.2.14 on the exception is in `detail`. */
  error: string | null
  detail?: string | null
  where: string | null
}

/** A chapter Sondra downloaded, as the app lists it. */
export interface QKept {
  path: string
  size: number
  at: number
  /** On the phone (an app before 1.2.16 lists only those, without the field). */
  phone?: boolean
  /** Drive holds it whole („Sondra/Lesen“). */
  drive?: boolean
  /** Stays on the phone once in Drive; false for chapters written under „Nur Drive“. */
  keepOnPhone?: boolean
}

/** Where chapters go: „Nur Drive“ (the phone copy goes once Drive holds it), „Nur Handy“, both. */
export type QPlace = 'drive' | 'phone' | 'both'

/** How chapters come down (5.12.2026), kept by the app. */
export interface QSettings {
  place: QPlace
  /** Chapters at once, 1–4. */
  chapters: number
  /** Pages of each chapter at once, 1–10 (1–8 before 1.2.19). */
  pages: number
  /** What Sondra's chapters may take on the phone, in MB; 0 = no limit. */
  limitMb: number
  /** Nothing was ever set in the app (the page then carries over an older choice). */
  fresh: boolean
  /** Bytes the chapters take on the phone now. */
  used: number
  /** Phone copies of chapters Drive holds: what „Vom Handy entfernen“ frees. */
  freeable: number
  freeableCount: number
  /** Chapters in Drive that should have left the phone under „Nur Drive“ and Android would not delete (1.2.17). */
  stuck?: number
  /** Phone copies removed by this very change („Nur Drive“ picked, 1.2.17). */
  removed?: number
  /** The app sends chapters asked for with `direct` straight to Drive under „Nur Drive“, nothing on the phone (1.2.18). */
  direct?: boolean
  /** The app checks its list against the phone and Drive and deletes chapters (1.2.19). */
  check?: boolean
  /** 1.2.20: how many chapters at once the app takes (before: four). */
  maxChapters?: number
  /** 1.2.20: the app opens a title from a web address (`open-url`). */
  openUrl?: boolean
}

export interface QStatus {
  stores: QStore[]
  installed: QInstalled[]
  broken: Record<string, string>
  jobs: QJob[]
}

export class QuellenError extends Error {
  constructor(
    readonly code: string,
    readonly detail?: string,
  ) {
    super(code)
  }
}

/** Whether this page can offer Quellen at all: only inside the Android app. */
export const QUELLEN_HERE = ANDROID_BRIDGE !== null

async function call<T>(action: string, fields: Record<string, unknown> = {}): Promise<T> {
  if (!ANDROID_BRIDGE) throw new QuellenError('no-app')
  const answer = await ANDROID_BRIDGE.quellen(action, fields)
  if (!answer || answer.ok !== true) {
    throw new QuellenError(String(answer?.error ?? 'rejected'), answer?.detail ? String(answer.detail) : undefined)
  }
  return answer as T
}

export const quellen = {
  status: () => call<QStatus>('status'),
  inspect: (url: string) => call<{ store: QStore; count: number; nsfw: number }>('inspect', { url }),
  addStore: (url: string, key: string) => call<{ store: QStore }>('add-store', { url, key }),
  removeStore: (indexUrl: string) => call<object>('remove-store', { indexUrl }),
  catalogue: (indexUrl: string) => call<{ extensions: QOffer[] }>('catalogue', { indexUrl }).then((a) => a.extensions),
  install: (indexUrl: string, pkg: string) => call<{ extension: QInstalled }>('install', { indexUrl, pkg }).then((a) => a.extension),
  uninstall: (pkg: string) => call<object>('uninstall', { pkg }),
  browse: (source: string, kind: 'popular' | 'latest', query: string, page: number) =>
    call<{ mangas: QManga[]; hasNext: boolean }>('browse', { source, kind, query, page }),
  /** `dir` (from 1.2.19): the title's folder as the app's list names it, `downloads/<Quelle>/<Titel>`. */
  manga: (source: string, manga: QManga) =>
    call<{ manga: QManga; chapters: QChapter[]; dir?: string }>('manga', { source, url: manga.url, title: manga.title, thumbnail: manga.thumbnail ?? '', memo: manga.memo ?? '' }),
  /**
   * 1.2.20: a title from its web address — the installed source whose site it is on (the given languages first)
   * finds it; `chapter` is the chapter the address names, if it named one. An older app answers `rejected`.
   */
  openUrl: (url: string, langs: string[]) =>
    call<{ source: string; manga: QManga; chapters: QChapter[]; dir?: string; chapter: string | null; how: 'path' | 'search' }>('open-url', { url, langs }),
  /**
   * `direct` (1.2.18): under „Nur Google Drive“ the app sends the chapter straight to Drive and writes nothing on
   * the phone — the page hands it the Drive access for that (`driveToken`). An older app ignores the field.
   */
  download: (source: string, manga: QManga, chapters: QChapter[], direct = false) =>
    call<{ added: number }>('download', {
      direct,
      source,
      url: manga.url,
      title: manga.title,
      thumbnail: manga.thumbnail ?? '',
      memo: manga.memo ?? '',
      chapters: chapters.map(({ url, name, scanlator, number, date, memo }) => ({ url, name, scanlator: scanlator ?? '', number, date, memo: memo ?? '' })),
    }),
  cancel: (job?: string) => call<object>('download-cancel', job ? { job } : {}),
  /** Failed chapters (or one) queued again; `rejected` from an app before 1.2.13. */
  retry: (job?: string) => call<{ again: number }>('download-retry', job ? { job } : {}).then((a) => a.again),
  clearJobs: () => call<object>('download-clear'),
  /** How many pages a chapter has, asked of the source (read without downloading). */
  pages: (source: string, chapter: string, memo?: string | null) => call<{ count: number }>('pages', { source, chapter, memo: memo ?? '' }).then((a) => a.count),
  kept: () => call<{ files: QKept[] }>('kept').then((a) => a.files),
  /** `rejected` from an app before 1.2.16 (then chapters stay on the phone and also go to Drive, as before). */
  settings: () => call<QSettings>('settings'),
  setSettings: (next: Partial<Pick<QSettings, 'place' | 'chapters' | 'pages' | 'limitMb'>>) => call<QSettings>('set-settings', next),
  /** Drive holds `path` with `size` bytes: marked, and — written under „Nur Drive“ — the phone copy goes. */
  inDrive: (path: string, size: number) => call<{ removed: boolean }>('in-drive', { path, size }).then((a) => a.removed),
  /** Every phone copy of a chapter Drive holds goes from the phone. */
  freePhone: () => call<{ count: number; bytes: number }>('free-phone'),
  /** A notice on the phone about new chapters of kept titles; an app before 1.2.17 answers `rejected`. */
  notifyNew: (title: string, text: string) => call<{ posted: boolean }>('notify-new', { title, text }).then((a) => a.posted),
  /** The page's Drive access for chapters sent straight to Drive; `linked: false` lets them fail at once (1.2.18). */
  driveToken: (access: { token?: string; expiresAt?: number; folder?: string; linked: boolean }) => call<object>('drive-token', access),
  /**
   * 1.2.19: the app's list against the phone for paths starting with `prefix` ("" = all) — gone files are no longer
   * „on the phone“, finished files the list missed come in. `rejected` from an app before 1.2.19.
   */
  verify: (prefix = '') => call<{ fixed: number; added: number }>('verify', { prefix }),
  /** 1.2.19: what „Sondra/Lesen“ in Drive holds below `prefix` (paths as the app lists them), for the app's list. */
  /** `asOf`: when Drive was read — what went to Drive after that keeps its mark (the listing may not show it yet). */
  driveState: (prefix: string, files: { path: string; size: number }[], asOf: number) => call<{ changed: number }>('drive-state', { prefix, files, asOf }).then((a) => a.changed),
  /** 1.2.19: chapters deleted from the phone and/or (trashed by the page before) from Drive. */
  deleteKept: (paths: string[], where: { phone: boolean; drive: boolean }) => call<{ deleted: number; failed: string[] }>('delete', { paths, ...where }),
  onDriveWanted: (callback: () => void) => ANDROID_BRIDGE?.onQuellenDrive(callback) ?? (() => undefined),
  onJob: (callback: (job: QJob) => void) => ANDROID_BRIDGE?.onQuellenJob((job) => callback(job as QJob)) ?? (() => undefined),
}

/** A source's picture, fetched by the app with the source's own headers. */
export function pictureUrl(source: string, address: string | null | undefined): string | null {
  if (!address) return null
  return `/__app/quellen/bild?q=${encodeURIComponent(source)}&u=${encodeURIComponent(address)}`
}

/** Mihon's language codes, as people read them. */
export function languageName(code: string): string {
  if (code === 'all') return 'Mehrsprachig'
  if (code === 'other' || !code) return 'Andere'
  try {
    return new Intl.DisplayNames(['de'], { type: 'language' }).of(code.replace('_', '-')) ?? code
  } catch {
    return code
  }
}

/** The short code an answer carries, as a sentence. */
/**
 * Why a chapter did not come down, as a [QuellenError]. An app of 1.2.13 sends the exception itself as
 * `error` („SocketTimeoutException: timeout“, „HttpException: HTTP error 403“) — read as a code, it matched
 * nothing, and the page said only „Die Quelle meldete einen Fehler.“ From 1.2.14 on code and detail come apart.
 */
export function jobProblem(job: Pick<QJob, 'error' | 'detail'>): QuellenError {
  const error = job.error ?? ''
  if (/^[a-z-]+$/.test(error)) return new QuellenError(error, job.detail ?? undefined)
  if (/nicht beschreibbar|nicht anlegbar|IOException: rename|EACCES|ENOSPC|No space|Permission denied|SecurityException/i.test(error)) return new QuellenError('storage', error)
  if (/HttpException|Timeout|UnknownHost|ConnectException|SSL|Socket|EOFException|IOException|connection/i.test(error)) return new QuellenError('network', error)
  return new QuellenError('source', error || undefined)
}

/** „1,2 GB“, „340 MB“. */
export function bytesText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toLocaleString('de-CH', { maximumFractionDigits: 1 })} GB`
  return `${Math.max(1, Math.round(bytes / 1024 ** 2)).toLocaleString('de-CH')} MB`
}

/** A reason in plain words: „HttpException: HTTP error 403“ is „HTTP 403“, a timeout says so. */
function plainDetail(detail?: string): string | undefined {
  if (!detail) return undefined
  const http = /HTTP error (\d+)/.exec(detail)
  if (http) return `HTTP ${http[1]}`
  if (/Timeout/i.test(detail)) return 'Zeitüberschreitung'
  if (/UnknownHost/i.test(detail)) return 'keine Verbindung zum Internet oder Adresse unbekannt'
  return detail
}

export function problemText(error: unknown): string {
  const code = error instanceof QuellenError ? error.code : 'source'
  const detail = plainDetail(error instanceof QuellenError ? error.detail : error instanceof Error ? error.message : undefined)
  switch (code) {
    case 'rejected':
      return 'Diese Fassung der App kennt Quellen noch nicht. Aktualisieren Sie Sondra (oben „Nach Updates suchen“).'
    case 'android-too-old':
      return 'Quellen brauchen Android 8 oder neuer — wie Mihon.'
    case 'not-https':
      return 'Die Adresse muss mit https:// beginnen.'
    case 'not-a-store':
    case 'legacy-address':
      return 'Unter dieser Adresse liegt kein Store. Gemeint ist die Adresse, die Sie in Mihon unter „Erweiterungs-Repos“ eintragen würden.'
    case 'no-key':
      return 'Dieser Store nennt keinen Schlüssel — Sondra fügt ihn deshalb nicht hinzu.'
    case 'key-changed':
      return 'Der Store nennt inzwischen einen anderen Schlüssel als beim Hinzufügen. Sondra vertraut ihm deshalb nicht mehr; entfernen Sie ihn und fügen Sie ihn nur neu hinzu, wenn Sie wissen, warum.'
    case 'wrong-key':
      return 'Diese Erweiterung ist nicht mit dem Schlüssel des Stores signiert und wurde nicht installiert.'
    case 'unsigned':
      return 'Diese Erweiterung ist nicht signiert und wurde nicht installiert.'
    case 'lib':
      return 'Diese Erweiterung ist für eine andere Fassung von Mihon geschrieben (nur 1.4 und 1.6 laufen).'
    case 'downgrade':
      return 'Installiert ist schon eine neuere Fassung.'
    case 'not-apk':
    case 'not-extension':
    case 'wrong-package':
    case 'malformed':
      return 'Die geladene Datei ist keine Erweiterung für Mihon.'
    case 'untrusted':
      return 'Der Store dieser Erweiterung ist nicht mehr hinzugefügt.'
    case 'too-large':
      return 'Die Datei ist ungewöhnlich gross; Sondra hat sie nicht geladen.'
    case 'no-source':
      return 'Diese Quelle ist nicht mehr installiert.'
    case 'no-pages':
      return 'Die Quelle nannte für dieses Kapitel keine Seiten.'
    case 'limit': {
      const [used, limit] = (detail ?? '').split('/').map(Number)
      return `Die Speichergrenze für Kapitel auf dem Handy ist erreicht${limit > 0 ? ` (${bytesText(used)} von ${bytesText(limit)})` : ''}. Heben Sie die Grenze an oder entfernen Sie vom Handy, was schon in Drive liegt.`
    }
    case 'size':
      return 'In Drive kam die Datei nicht ganz an; Sondra schickt sie noch einmal.'
    case 'drive-signin':
      return 'Google Drive ist nicht angemeldet. Melden Sie sich oben bei Drive an — oder wählen Sie unter „Speichern“ eine Ablage auf dem Handy.'
    case 'drive-wait':
      return 'Drive nahm das Kapitel nicht an: Sondra bekam lange keinen Zugang (oben „Drive anmelden“). Versuchen Sie es erneut.'
    case 'drive':
      return `Drive nahm das Kapitel nicht an${detail ? ` (${detail})` : ''}. Auf dem Handy liegt nichts davon; versuchen Sie es erneut.`
    case 'storage':
      return `Sondra konnte das Kapitel nicht in „Download/Sondra/Lesen“ speichern${detail ? ` (${detail})` : ''}.`
    case 'permission':
      return 'Ohne Erlaubnis für den Speicher kann Sondra nichts nach „Download“ schreiben.'
    case 'network':
      return `Die Seite antwortete nicht${detail ? ` (${detail})` : ''}.`
    case 'not-an-address':
      return 'Das ist keine Adresse einer Seite (sie beginnt mit https://).'
    case 'url-no-source':
      return 'Für diese Seite ist keine Erweiterung installiert. Installieren Sie unter „Erweiterungen“ die der Seite — dann geht die Adresse.'
    case 'url-not-found':
      return 'Die Erweiterung dieser Seite fand unter der Adresse keinen Titel. Öffnen Sie die Seite des Titels selbst (nicht die Startseite) und kopieren Sie deren Adresse — oder suchen Sie den Titel oben.'
    case 'no-app':
      return 'Quellen gibt es nur in der Android-App.'
    default:
      return `Die Quelle meldete einen Fehler${detail ? `: ${detail}` : ''}.`
  }
}

/**
 * What Sondra downloaded through „Quellen“, as a library root (`downloads/<Quelle>/<Titel>/<Kapitel>.cbz`
 * like Mihon's folder). The app serves exactly the files on its kept list that are on the phone under
 * `/__app/mihon/`, with Range, so a CBZ is read from its end as from a folder or Drive. A chapter that went to
 * „Sondra/Lesen“ in Drive under „Nur Drive“ (5.12.2026) is on the list without a phone copy and is read from
 * Drive, by the same path.
 */
export async function phoneRoot(): Promise<MangaRoot> {
  const files = await quellen.kept()
  // The app lists `downloads/<Quelle>/…` and serves exactly that path; the library wants the same form.
  const sizes = new Map(files.map((file) => [keptPath(file.path), file.size]))
  const asked = new Map(files.map((file) => [keptPath(file.path), file.path]))
  const inDrive = new Set(files.filter((file) => file.phone === false).map((file) => keptPath(file.path)))
  let drive: Promise<MangaRoot> | null = null
  const driveRoot = () => {
    // Imported here: mihonDrive imports this module.
    drive ??= import('./mihonDrive').then(async ({ mihonDriveRoot }) => {
      const { driveReadable } = await import('./googleDrive')
      if (!driveReadable()) throw new Error('Dieses Kapitel liegt in Google Drive. Melden Sie sich oben bei Drive an, um es zu lesen.')
      return mihonDriveRoot()
    })
    drive.catch(() => {
      drive = null
    })
    return drive
  }
  const address = (path: string) => `/__app/mihon/${(asked.get(path) ?? path).split('/').map(encodeURIComponent).join('/')}`
  const fetched = async (path: string, init?: RequestInit) => {
    const response = await fetch(address(path), { cache: 'no-store', ...init })
    if (!response.ok) throw new Error(response.status === 404 ? 'Die Datei liegt nicht mehr auf dem Handy.' : `Antwort ${response.status}`)
    return response
  }
  return {
    name: 'Aus „Quellen“',
    id: 'phone:mihon',
    paths: [...sizes.keys()],
    truncated: false,
    times: Object.fromEntries(files.filter((file) => file.at > 0).map((file) => [keptPath(file.path), file.at])),
    blob: async (path) => (inDrive.has(path) ? (await driveRoot()).blob(path) : (await fetched(path)).blob()),
    byteSource: async (path) => {
      if (inDrive.has(path)) return (await driveRoot()).byteSource(path)
      const size = sizes.get(path) ?? 0
      let whole: Promise<Blob> | null = null
      return {
        size,
        async read(start, end) {
          if (!whole) {
            const response = await fetched(path, { headers: { Range: `bytes=${start}-${end - 1}` } })
            if (response.status === 206) return new Uint8Array(await response.arrayBuffer())
            // The whole file came back; keep it rather than ask again for every piece.
            whole = response.blob()
          }
          return blobSource(await whole).read(start, end)
        },
      }
    },
  }
}

/** One page of a chapter read without downloading it, fetched by the app from the source. */
export function onlinePageUrl(source: string, chapter: string, index: number): string {
  return `/__app/quellen/seite?q=${encodeURIComponent(source)}&c=${encodeURIComponent(chapter)}&i=${index}`
}
