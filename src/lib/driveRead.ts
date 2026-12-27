/**
 * Google Drive, read only — the reader's second access („Lesen“).
 *
 * Sondra's other Drive access (`googleDrive.ts`) is `drive.file`: it sees
 * what Sondra put there and nothing else, which is the right size for saving
 * files. Mihon, Syncthing-style sync apps and the person's own uploads are not
 * Sondra's files, so reading them needs `drive.readonly` — a different
 * permission, asked for on its own, with its own OAuth client, its own cookie
 * and (in the Windows app) its own key file. Nothing here can write, move or
 * delete anything in Drive, and the file access of the other sign-in stays as
 * it was.
 *
 * What Sondra reads from Drive is names first (a walk of the chosen folder,
 * to build the library), bytes later: a .cbz is read with `Range` requests,
 * so a chapter of 60 MB costs the pages that are looked at.
 *
 * The sign-in is the website's way (popup, `google-drive.html`, a code
 * exchanged by `api/google-token.js` with `kind: 'read'`), the Windows app's
 * (system browser, loopback, `sondraApp.driveRead`) or the Android app's
 * (browser, then back into the app) — each with the reader's own client.
 */

import { create } from 'zustand'

import { ANDROID_BRIDGE } from './android'
import { APP_BRIDGE } from './desktop'
import { MANGA_SCAN_LIMIT, skippedName, skippedScanTop, type MangaRoot } from './manga'
import { aheadSource, sourcesKept } from './aheadSource'
import { inParents, walkDrive } from './driveWalk'
import { blobSource, type ByteSource } from './zipRead'
import { onVaultOpen } from './vault'

export const READ_SCOPE = 'https://www.googleapis.com/auth/drive.readonly'
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const API = 'https://www.googleapis.com/drive/v3'
const TOKEN_API = '/api/google-token'
/** The channel `public/google-drive.html` answers on (shared with the other sign-in; states tell them apart). */
const CHANNEL = 'sondra-google-drive'
const STATE_MARK = 'lesen.'
const APP_STATE = 'app.'
const FOLDER_KEY = 'sondra:lesen:drive:ordner'
const LINKED_KEY = 'sondra:lesen:drive:verbunden'
const CLIENT_KEY = 'sondra:lesen:drive:client'
const FOLDER_MIME = 'application/vnd.google-apps.folder'

/** The reader's OAuth client („Webanwendung“) from the build; a client id entered by hand replaces it. */
const BUILT_CLIENT: string = (import.meta.env.VITE_GOOGLE_READ_CLIENT_ID || '').trim()

export type ReadErrorCode =
  | 'not-configured'
  | 'unauthorized'
  | 'expired'
  | 'popup-blocked'
  | 'denied'
  | 'cancelled'
  | 'timeout'
  | 'scope'
  | 'offline'
  | 'missing'
  | 'app-outdated'
  | 'failed'

export class ReadError extends Error {
  code: ReadErrorCode
  detail: string
  constructor(code: ReadErrorCode, detail = '') {
    super(code)
    this.code = code
    this.detail = detail
  }
}

export const READ_PROBLEM: Record<ReadErrorCode, string> = {
  'not-configured': 'Der Lesezugang zu Google Drive ist hier noch nicht eingerichtet.',
  unauthorized: 'Die Verbindung zu Drive besteht nicht mehr. Bitte neu verbinden.',
  expired: 'Die Anmeldung bei Google ist abgelaufen. Ein Klick auf „Mit Drive verbinden“ macht weiter.',
  'popup-blocked': 'Der Browser hat das Anmeldefenster von Google blockiert. Erlauben Sie Pop-ups für diese Seite und versuchen Sie es noch einmal.',
  denied: 'Google hat den Zugriff nicht erlaubt — die Anmeldung wurde abgelehnt.',
  cancelled: 'Anmeldung abgebrochen.',
  timeout: 'Von Google kam keine Antwort. Wurde das Anmeldefenster geschlossen? Versuchen Sie es noch einmal.',
  scope: 'Bei der Anmeldung fehlte das Häkchen „Dateien in Google Drive ansehen und herunterladen“. Bitte neu verbinden und es setzen.',
  offline: 'Google Drive ist gerade nicht erreichbar. Besteht eine Internetverbindung?',
  missing: 'Diesen Ordner gibt es in Google Drive nicht mehr oder er ist nicht mehr freigegeben.',
  'app-outdated': 'Diese Fassung der App kann den Lesezugang nicht öffnen. Bitte die neue App installieren.',
  failed: 'Google Drive hat abgelehnt.',
}

/** A person-readable sentence for anything this module throws. */
export function readProblem(error: unknown): string {
  if (error instanceof ReadError) return `${READ_PROBLEM[error.code]}${error.code === 'failed' && error.detail ? ` (${error.detail})` : ''}`
  return READ_PROBLEM.failed
}

/** The client id in use: the one entered here, else the build's. */
export function readClientId(): string {
  try {
    const own = localStorage.getItem(CLIENT_KEY)?.trim()
    if (own) return own
  } catch {
    // No storage: the build's client.
  }
  return BUILT_CLIENT
}

/** A client id of the person's own (their own Google Cloud project); `''` removes it. */
export function setOwnReadClient(id: string): void {
  try {
    const clean = id.trim()
    if (clean) localStorage.setItem(CLIENT_KEY, clean)
    else localStorage.removeItem(CLIENT_KEY)
  } catch {
    // Not kept.
  }
  useDriveRead.setState({ configured: isConfigured() })
}

export const ownReadClient = (): string => {
  try {
    return localStorage.getItem(CLIENT_KEY)?.trim() ?? ''
  } catch {
    return ''
  }
}

/** Where Google redirects: the page that hands the answer back (the same for both sign-ins). */
export const readRedirectUri = (): string => (typeof document === 'undefined' ? '' : new URL('google-drive.html', document.baseURI).toString())

const IN_APP = typeof APP_BRIDGE?.driveRead === 'function'
/** In the Windows app, whose main process signs in; elsewhere the website's way. */
export const READ_IN_APP = IN_APP

function isConfigured(): boolean {
  // The Windows app has its client built in; whether it does is `status`' answer.
  return IN_APP ? true : readClientId() !== ''
}

const linkedBefore = (): boolean => {
  try {
    return localStorage.getItem(LINKED_KEY) === '1'
  } catch {
    return false
  }
}
const rememberLinked = (linked: boolean) => {
  try {
    if (linked) localStorage.setItem(LINKED_KEY, '1')
    else localStorage.removeItem(LINKED_KEY)
  } catch {
    // Only this visit knows.
  }
}

export interface DriveReadState {
  /** A client is there to sign in with. */
  configured: boolean
  /** Signed in now (a token in hand, or a lasting sign-in to take one from). */
  connected: boolean
  /** Connected before: a sign-in is worth trying without a click. */
  linked: boolean
  signingIn: boolean
  /** A sign-in here lasts beyond the hour (a secret on the server, or the app's key). */
  lasting: boolean
  problem: string | null
}

export const useDriveRead = create<DriveReadState>(() => ({
  configured: isConfigured(),
  connected: false,
  linked: linkedBefore(),
  signingIn: false,
  lasting: IN_APP,
  problem: null,
}))
const set = (patch: Partial<DriveReadState>) => useDriveRead.setState(patch)
onVaultOpen(() => set({ configured: isConfigured(), linked: linkedBefore() }))

/* -------------------------------------------------------------------------- */
/* Tokens                                                                     */
/* -------------------------------------------------------------------------- */

/** In memory only: gone with the page, a lasting sign-in brings the next one. */
let held: { token: string; expiresAt: number } | null = null
let connection = 0

function hold(token: string, expiresIn: number) {
  held = { token, expiresAt: Date.now() + Math.max(60, expiresIn) * 1000 }
  set({ connected: true, linked: true, problem: null })
  rememberLinked(true)
}

let lastingClient: string | null = null
let lastingAsked: Promise<void> | null = null
/** Asks `api/google-token.js` once a visit whether it holds the reader's secret, and for which client. */
function askLasting(): Promise<void> {
  lastingAsked ??= fetch(TOKEN_API, { cache: 'no-store' })
    .then((res) => (res.ok ? (res.json() as Promise<{ read?: { lasting?: boolean; clientId?: string } }>) : null))
    .then((body) => {
      lastingClient = body?.read?.lasting && body.read.clientId ? body.read.clientId : null
      if (!IN_APP) set({ lasting: lastingHere() })
    })
    .catch(() => {})
  return lastingAsked
}
/** A client id entered by hand is not the one the server's secret belongs to. */
const lastingHere = () => lastingClient !== null && lastingClient === readClientId()

interface TokenAnswer {
  access_token?: string
  expires_in?: number
  scope?: string
  error?: string
  detail?: string
}

async function tokenApi(body: Record<string, string>): Promise<{ status: number; body: TokenAnswer }> {
  const res = await fetch(TOKEN_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'read', ...body }),
  })
  return { status: res.status, body: ((await res.json().catch(() => ({}))) as TokenAnswer) ?? {} }
}

let cookieGone = false
let refreshing: Promise<string | null> | null = null

function refreshWeb(): Promise<string | null> {
  refreshing ??= (async () => {
    const at = connection
    try {
      const answer = await tokenApi({ action: 'refresh' })
      if (at !== connection) return null
      if (answer.status === 200 && answer.body.access_token) {
        hold(answer.body.access_token, Number(answer.body.expires_in) || 3600)
        return answer.body.access_token
      }
      if (answer.status === 401) cookieGone = true
    } catch {
      // Offline: the next request tries again.
    }
    return null
  })().finally(() => {
    refreshing = null
  })
  return refreshing
}

interface AppAnswer {
  ok: boolean
  token?: string
  expiresAt?: number
  error?: string
  detail?: string
  [key: string]: unknown
}

async function askApp(action: string, ...args: unknown[]): Promise<AppAnswer> {
  const ask = APP_BRIDGE?.driveRead
  if (!ask) throw new ReadError('app-outdated')
  return (await ask(action, ...args)) as AppAnswer
}

const asCode = (value: unknown): ReadErrorCode => {
  const known: ReadErrorCode[] = ['not-configured', 'unauthorized', 'expired', 'popup-blocked', 'denied', 'cancelled', 'timeout', 'scope', 'offline', 'missing', 'app-outdated', 'failed']
  return typeof value === 'string' && (known as string[]).includes(value) ? (value as ReadErrorCode) : 'failed'
}

/** A token that is good for a request; `refused` after Drive turned the last one away. */
export async function readToken(refused = false): Promise<string> {
  if (IN_APP) {
    const answer = await askApp('token', refused)
    if (!answer.ok || !answer.token) {
      set({ connected: false })
      throw new ReadError(asCode(answer.error), String(answer.detail ?? ''))
    }
    set({ connected: true, linked: true })
    return answer.token
  }
  if (!refused && held && held.expiresAt - 60_000 > Date.now()) return held.token
  held = null
  await askLasting()
  if (lastingHere() && !cookieGone) {
    const token = await refreshWeb()
    if (token) return token
  }
  set({ connected: false })
  throw new ReadError('expired')
}

/** In the Windows app: whether a client was built in and a key is kept. Elsewhere there is nothing to ask. */
export async function refreshReadStatus(): Promise<void> {
  if (!IN_APP) {
    void askLasting()
    return
  }
  try {
    const answer = await askApp('status')
    if (answer.ok) set({ configured: Boolean(answer.configured), connected: Boolean(answer.connected), linked: Boolean(answer.connected) || linkedBefore(), lasting: Boolean(answer.lasting) })
  } catch {
    // An older app: the panel says so on the first click.
  }
}

/** Tries, without a click, to be connected: a lasting sign-in, or the app's key. */
export async function reconnectRead(): Promise<boolean> {
  if (!useDriveRead.getState().configured) return false
  try {
    await readToken()
    return true
  } catch {
    return false
  }
}

/* -------------------------------------------------------------------------- */
/* Sign-in                                                                    */
/* -------------------------------------------------------------------------- */

interface SignInAnswer {
  state?: string | null
  access_token?: string | null
  code?: string | null
  expires_in?: string | null
  scope?: string | null
  error?: string | null
}

const answerFrom = (params: URLSearchParams): SignInAnswer => ({
  state: params.get('state'),
  access_token: params.get('access_token'),
  code: params.get('code'),
  expires_in: params.get('expires_in'),
  scope: params.get('scope'),
  error: params.get('error'),
})

const hasReadScope = (scope: unknown) => typeof scope !== 'string' || scope.split(/\s+/).includes(READ_SCOPE)

async function takeAnswer(data: SignInAnswer, redirectUri: string): Promise<void> {
  if (data.error) throw new ReadError(data.error === 'access_denied' ? 'denied' : 'failed', data.error)
  if (!hasReadScope(data.scope)) throw new ReadError('scope')
  if (data.code) {
    let answer: Awaited<ReturnType<typeof tokenApi>>
    try {
      answer = await tokenApi({ action: 'code', code: data.code, redirectUri })
    } catch (error) {
      throw new ReadError('offline', String((error as Error)?.message ?? error))
    }
    if (answer.status !== 200 || !answer.body.access_token) throw new ReadError('failed', answer.body.detail || answer.body.error || `HTTP ${answer.status}`)
    if (!hasReadScope(answer.body.scope)) throw new ReadError('scope')
    cookieGone = false
    hold(answer.body.access_token, Number(answer.body.expires_in) || 3600)
    return
  }
  if (!data.access_token) throw new ReadError('failed', 'kein Token')
  hold(data.access_token, Number(data.expires_in) || 3600)
}

let cancelWeb: (() => void) | null = null

function signInWeb(): Promise<void> {
  const clientId = readClientId()
  if (!clientId) return Promise.reject(new ReadError('not-configured'))
  const android = ANDROID_BRIDGE
  const stateId = (android ? APP_STATE : '') + STATE_MARK + crypto.getRandomValues(new Uint32Array(4)).join('-')
  const redirectUri = readRedirectUri()
  const useCode = lastingHere()
  const url = new URL(AUTH_URL)
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: useCode ? 'code' : 'token',
    scope: READ_SCOPE,
    state: stateId,
    // Not `include_granted_scopes`: the file access is a different grant, and this one stays read only.
    ...(useCode ? { access_type: 'offline', prompt: 'consent' } : { prompt: 'select_account' }),
  }).toString()

  return new Promise((resolve, reject) => {
    let finished = false
    const cleanups: Array<() => void> = []
    const done = (error: ReadError | null) => {
      if (finished) return
      finished = true
      window.clearTimeout(timer)
      for (const cleanup of cleanups) cleanup()
      cancelWeb = null
      if (error) reject(error)
      else resolve()
    }
    const timer = window.setTimeout(() => done(new ReadError('timeout')), 5 * 60_000)
    cancelWeb = () => done(new ReadError('cancelled'))
    const take = (data: SignInAnswer | null) => {
      if (finished || !data || data.state !== stateId) return
      takeAnswer(data, redirectUri).then(
        () => done(null),
        (error: unknown) => done(error instanceof ReadError ? error : new ReadError('failed', String(error))),
      )
    }

    if (android) {
      const look = async (closed: boolean) => {
        const query = await android.takeSignIn().catch(() => null)
        if (query) take(answerFrom(new URLSearchParams(query)))
        else if (closed) done(new ReadError('cancelled'))
      }
      cleanups.push(android.onSignIn((closed) => void look(closed)))
      android.openSignIn(url.toString()).then(
        (answer) => {
          if (!answer?.ok) done(new ReadError(answer?.error === 'rejected' ? 'app-outdated' : 'failed', answer?.error))
        },
        () => done(new ReadError('app-outdated')),
      )
      return
    }

    // The popup opens within the click: the executor runs right away.
    const channel = new BroadcastChannel(CHANNEL)
    cleanups.push(() => channel.close())
    channel.onmessage = (event: MessageEvent) => take(event.data as SignInAnswer | null)
    const popup = window.open(url.toString(), 'sondra-google-lesen', 'popup,width=520,height=680')
    if (!popup) done(new ReadError('popup-blocked'))
  })
}

async function signInApp(): Promise<void> {
  const answer = await askApp('connect')
  if (!answer.ok) throw new ReadError(asCode(answer.error), String(answer.detail ?? ''))
  set({ connected: true, linked: true, lasting: Boolean(answer.lasting) })
  rememberLinked(true)
}

/** Connects (a click: the popup has to open within it). */
export async function connectRead(): Promise<boolean> {
  if (!useDriveRead.getState().configured) return false
  // Only from a click, like the file access (`connectDrive`): never a window that opens and closes by itself.
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation
  if (!IN_APP && activation && !activation.isActive) return false
  set({ signingIn: true, problem: null })
  try {
    await (IN_APP ? signInApp() : signInWeb())
    return true
  } catch (error) {
    if (!(error instanceof ReadError && error.code === 'cancelled')) set({ problem: readProblem(error) })
    return false
  } finally {
    set({ signingIn: false })
  }
}

export function cancelReadSignIn(): void {
  cancelWeb?.()
  if (IN_APP) void askApp('cancel').catch(() => {})
}

/** Signs out of the reader's access only; the file access stays. */
export async function disconnectRead(): Promise<void> {
  connection += 1
  held = null
  cookieGone = false
  rememberLinked(false)
  forgetDriveFolder()
  set({ connected: false, linked: false, problem: null })
  if (IN_APP) {
    await askApp('disconnect').catch(() => {})
    return
  }
  await tokenApi({ action: 'signout' }).catch(() => {})
}

/* -------------------------------------------------------------------------- */
/* Drive requests                                                             */
/* -------------------------------------------------------------------------- */

/** One authorised request; a 401 gets one new token and a second try. */
async function authed(url: string, init: RequestInit = {}): Promise<Response> {
  const send = async (refused: boolean) => {
    const token = await readToken(refused)
    // Never into the browser's readable cache (see `driveClient.ts`).
    return fetch(url, { cache: 'no-store', ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` } })
  }
  let response: Response
  try {
    response = await send(false)
    if (response.status === 401) response = await send(true)
  } catch (error) {
    if (error instanceof ReadError || (error as Error)?.name === 'AbortError') throw error
    throw new ReadError('offline', String((error as Error)?.message ?? error))
  }
  return response
}

async function failure(response: Response): Promise<ReadError> {
  if (response.status === 401) return new ReadError('unauthorized')
  if (response.status === 404) return new ReadError('missing')
  let detail = `HTTP ${response.status}`
  try {
    const body = (await response.json()) as { error?: { message?: string; errors?: { reason?: string }[] } }
    const reason = body.error?.errors?.[0]?.reason
    if (response.status === 403 && (reason === 'accessNotConfigured' || /has not been used|is disabled/i.test(body.error?.message ?? ''))) {
      detail = 'Die Drive-API ist im Google-Projekt nicht aktiviert'
    } else if (body.error?.message) detail = body.error.message.slice(0, 160)
  } catch {
    // Not JSON.
  }
  return new ReadError('failed', detail)
}

/** A file in Drive as kept: id, size and — from 1.3.2 — when it was put there. */
export type DriveIdEntry = [string, number] | [string, number, number]

export interface DriveEntry {
  id: string
  name: string
  folder: boolean
  size: number
  /** Drive's `modifiedTime` (ms): for a chapter, when it was put there. */
  modified?: number
  /** The folders it is in, where Drive says so. */
  parents?: string[]
}

const quoted = (id: string) => `'${id.replace(/'/g, "\\'")}'`

/** The children of a folder (`root` for „Meine Ablage“), folders and files, every page. */
export async function listChildren(parent: string, signal?: AbortSignal): Promise<DriveEntry[]> {
  const out: DriveEntry[] = []
  let token = ''
  do {
    const page = await listPage([parent], token, signal)
    out.push(...page.entries)
    token = page.next ?? ''
  } while (token)
  return out
}

/** One page of what lies in these folders. */
async function listPage(parents: string[], page: string, signal?: AbortSignal): Promise<{ entries: DriveEntry[]; next?: string }> {
  const out: DriveEntry[] = []
  const url = new URL(`${API}/files`)
  url.search = new URLSearchParams({
    q: `${inParents(parents, quoted)} and trashed = false`,
    fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,shortcutDetails(targetId,targetMimeType))',
    pageSize: '1000',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    ...(page ? { pageToken: page } : {}),
  }).toString()
  const response = await authed(url.toString(), { signal })
  if (!response.ok) throw await failure(response)
  const body = (await response.json()) as {
    nextPageToken?: string
    files?: { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; parents?: string[]; shortcutDetails?: { targetId?: string; targetMimeType?: string } }[]
  }
  for (const file of body.files ?? []) {
    // A shortcut to a folder is walked as that folder; one to a file as the file.
    const target = file.mimeType === 'application/vnd.google-apps.shortcut' ? file.shortcutDetails : undefined
    const mime = target?.targetMimeType ?? file.mimeType
    if (mime.startsWith('application/vnd.google-apps.') && mime !== FOLDER_MIME) continue
    const modified = Date.parse(file.modifiedTime ?? '')
    out.push({ id: target?.targetId ?? file.id, name: file.name, folder: mime === FOLDER_MIME, size: Number(file.size) || 0, ...(modified > 0 ? { modified } : {}), ...(file.parents ? { parents: file.parents } : {}) })
  }
  return { entries: out, next: body.nextPageToken }
}

/** Folders by name — where Mihon's folder might be, offered before anything is browsed. */
export async function findFolders(words: string[], signal?: AbortSignal): Promise<DriveEntry[]> {
  const clause = words.map((word) => `name contains '${word.replace(/'/g, "\\'")}'`).join(' or ')
  const url = new URL(`${API}/files`)
  url.search = new URLSearchParams({
    q: `mimeType = '${FOLDER_MIME}' and trashed = false and (${clause})`,
    fields: 'files(id,name)',
    pageSize: '30',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  }).toString()
  const response = await authed(url.toString(), { signal })
  if (!response.ok) throw await failure(response)
  const body = (await response.json()) as { files?: { id: string; name: string }[] }
  return (body.files ?? []).map((file) => ({ id: file.id, name: file.name, folder: true, size: 0 }))
}

/** Folders shared with the person („Für mich freigegeben“) — Mihon's folder may live there. */
export async function sharedFolders(signal?: AbortSignal): Promise<DriveEntry[]> {
  const url = new URL(`${API}/files`)
  url.search = new URLSearchParams({
    q: `sharedWithMe = true and mimeType = '${FOLDER_MIME}' and trashed = false`,
    fields: 'files(id,name)',
    pageSize: '100',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  }).toString()
  const response = await authed(url.toString(), { signal })
  if (!response.ok) throw await failure(response)
  const body = (await response.json()) as { files?: { id: string; name: string }[] }
  return (body.files ?? []).map((file) => ({ id: file.id, name: file.name, folder: true, size: 0 }))
}

/* -------------------------------------------------------------------------- */
/* The chosen folder                                                          */
/* -------------------------------------------------------------------------- */

export interface DriveFolderChoice {
  id: string
  name: string
}

export function rememberedDriveFolder(): DriveFolderChoice | null {
  try {
    const value = JSON.parse(localStorage.getItem(FOLDER_KEY) ?? 'null') as DriveFolderChoice | null
    return value && typeof value.id === 'string' && typeof value.name === 'string' ? value : null
  } catch {
    return null
  }
}

export function rememberDriveFolder(choice: DriveFolderChoice): void {
  try {
    localStorage.setItem(FOLDER_KEY, JSON.stringify(choice))
  } catch {
    // Only this visit knows.
  }
}

export function forgetDriveFolder(): void {
  try {
    localStorage.removeItem(FOLDER_KEY)
  } catch {
    // Nothing to forget.
  }
}

/** A file larger than this is not fetched whole when Range is refused. */
const WHOLE_FILE_LIMIT = 400 * 1024 * 1024

/**
 * Walks the folder by names and hands back a library source whose bytes come
 * from Drive. Only names are read here; a page or a chapter is fetched when
 * it is opened.
 */
export async function scanDriveFolder(
  folder: DriveFolderChoice,
  { onProgress, signal }: { onProgress?: (names: number) => void; signal?: AbortSignal } = {},
): Promise<MangaRoot> {
  const files = new Map<string, DriveEntry>()
  let truncated = false
  let heard = 0
  await walkDrive<DriveEntry>({
    start: [{ id: folder.id, path: '' }],
    list(ids, pageToken) {
      if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError')
      return listPage(ids, pageToken, signal)
    },
    parentsOf: (entry) => entry.parents,
    onAnswer: (entries) => onProgress?.((heard += entries)),
    take(child, prefix) {
      if (skippedName(child.name) || (prefix === '' && skippedScanTop(child.name))) return null
      const path = prefix ? `${prefix}/${child.name}` : child.name
      if (child.folder) return { id: child.id, path }
      if (files.size >= MANGA_SCAN_LIMIT) {
        truncated = true
        return false
      }
      files.set(path, child)
      return null
    },
  })
  onProgress?.(files.size)

  return driveRoot(folder, files, truncated)
}

/** A Drive folder whose names (and ids) are known — just read, or kept from last time. */
export function driveRoot(folder: DriveFolderChoice, files: Map<string, Pick<DriveEntry, 'id' | 'size' | 'modified'>>, truncated: boolean): MangaRoot {
  const whole = new Map<string, Promise<Blob>>()
  const kept = sourcesKept()
  const media = (id: string) => `${API}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`

  const blob = (path: string): Promise<Blob> => {
    const entry = files.get(path)
    if (!entry) return Promise.reject(new ReadError('missing'))
    let pending = whole.get(path)
    if (!pending) {
      pending = (async () => {
        const response = await authed(media(entry.id))
        if (!response.ok) throw await failure(response)
        return response.blob()
      })()
      // A failed fetch is tried again next time, not remembered.
      pending.catch(() => whole.delete(path))
      whole.set(path, pending)
      // A page is looked at once or twice; a long chapter would otherwise keep every page.
      if (whole.size > 12) whole.delete(whole.keys().next().value as string)
    }
    return pending
  }

  const byteSource = async (path: string): Promise<ByteSource> => {
    const entry = files.get(path)
    if (!entry) throw new ReadError('missing')
    let rangeWorks = true
    return kept(path, () => aheadSource({
      size: entry.size,
      async read(start, end) {
        if (rangeWorks) {
          try {
            const response = await authed(media(entry.id), { headers: { Range: `bytes=${start}-${end - 1}` } })
            if (response.status === 206) return new Uint8Array(await response.arrayBuffer())
            if (response.status === 200) {
              // Drive ignored Range and sent the file; keep it rather than ask again for every piece.
              rangeWorks = false
              whole.set(path, Promise.resolve(await response.blob()))
            } else throw await failure(response)
          } catch (error) {
            if (error instanceof ReadError && error.code !== 'offline') throw error
            // A browser that refuses the Range header across origins: fall back to the whole file.
            rangeWorks = false
          }
        }
        if (entry.size > WHOLE_FILE_LIMIT) throw new ReadError('failed', 'Die Datei ist zu gross, um sie ganz zu laden')
        return blobSource(await blob(path)).read(start, end)
      },
    }))
  }

  const driveIds = Object.fromEntries([...files].map(([path, entry]) => [path, (entry.modified ? [entry.id, entry.size, entry.modified] : [entry.id, entry.size]) as DriveIdEntry]))
  const times = Object.fromEntries([...files].filter(([, entry]) => entry.modified).map(([path, entry]) => [path, entry.modified as number]))
  return { name: folder.name, id: `drive:${folder.id}`, paths: [...files.keys()], truncated, byteSource, blob, driveIds, times }
}
