/**
 * Google Drive, from the page: the sign-in, the queue of what goes there,
 * and the four things that do — projects, the session's files, downloads,
 * the Merkliste — each into its own folder under „Sondra".
 *
 * Nothing goes to Drive on its own until the user connected it, and nothing
 * but what they asked for: a project or a file on a click, downloads and the
 * Merkliste only with their switch on. It is the one place where Sondra
 * sends a user's files anywhere, and the dialog says so in so many words.
 *
 * The Merkliste is not only sent: with its switch on, the file in Drive is
 * the list every device signed in to the same account shares — read,
 * merged with this device's, written back when they differ, as with
 * Anytype, and on the website as well.
 *
 * Two ways to sign in, one way to upload:
 *
 * - On the website, Google's sign-in opens in a popup and comes back to
 *   `google-drive.html` on this origin, which hands the access token over a
 *   BroadcastChannel. Not through `window.opener`: the page is
 *   cross-origin isolated (COOP same-origin), and the trip through Google
 *   cuts the popup off from it. The token lives in memory for its hour and
 *   is never stored; after that, or after a reload, the next upload asks
 *   for one click to sign in again.
 * - In the app, the main process signs in through the system's browser and
 *   keeps the refresh token (desktop/googleDrive.mjs); the page asks it for
 *   an access token when it needs one.
 *
 * Either way the page itself sends the files to Drive (`driveClient.ts`), so
 * a large film goes there in pieces straight from the file it was picked
 * from.
 */

import { create } from 'zustand'

import { ANDROID_BRIDGE } from './android'
import { APP_BRIDGE } from './desktop'
import { createDriveClient, DriveError, folderPath, type DriveClient, type DriveErrorCode, type DriveFile, type DriveFolder } from './driveClient'
import {
  adoptRemovals,
  merkItems,
  merkRemovals,
  mergeShared,
  onMerkliste,
  readSharedFile,
  setMerkItems,
  sharedKey,
  sharedSnapshot,
  type SavedLinkItem,
} from './merkliste'
import type { EpisodeHint } from './episodeMatch'
import { hintProperties, seasonPath } from './folder'
import { lesenStep, watchLesen } from './lesenDrive'
import { databaseBytes } from './databaseBytes'
import { foldPlaces } from './manga'
import { whenNotReading } from './readingNow'
import { lesenReady } from './sondraDb'
import { lesenFromTables, lesenKey, lesenToTables, mergeLesen, readLesenFile, type LesenFile } from './lesenMerge'
import { useLesenSync } from './lesenSyncState'
import { buildProjectFile, loadProjectBytes } from './project'
import { useSession, type Asset, type AssetKind } from '../state/store'
import { DriveSealed, SEALED_TEXT, fromDrive, isDriveSealed, liesWrong, noteShut, toDrive } from './driveSeal'
import { accountKey, onVaultOpen, vaultOpen, vaultSettings, vaultWritable } from './vault'

export { DriveError, folderPath, type DriveErrorCode, type DriveFile, type DriveFolder }

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
const DEFAULT_CLIENT_ID = '736809827454-0mtp3prv4tvrrm7p7v8pfmv25brccdpe.apps.googleusercontent.com'
/** The website's OAuth client („Webanwendung"); from Vercel/build env or project default. */
const WEB_CLIENT_ID: string = (
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  import.meta.env.GOOGLE_CLIENT_ID ||
  DEFAULT_CLIENT_ID
).trim()
/** Exchanges codes and keeps the website's lasting sign-in; the client secret lives only there. */
const TOKEN_API = '/api/google-token'
/** The channel `public/google-drive.html` answers on. */
const CHANNEL = 'sondra-google-drive'
const SETTINGS_KEY = 'sondra:drive'
const WEB_TOKEN_KEY = 'sondra:drive:token'
export const MERKLISTE_FILE = 'Sondra-Merkliste.sqlite'
const LEGACY_MERKLISTE_FILE = 'Sondra-Merkliste.json'
/** The Merkliste is brought in step this long after its last change. */
const MERKLISTE_DELAY = 2500

/** The Windows app's sign-in: its main process, in the browser with PKCE. */
const APP_DRIVE = APP_BRIDGE?.drive ?? null
const IN_APP = Boolean(APP_DRIVE)
/** In the Windows app, whose main process signs in; elsewhere the website's sign-in. */
export const DRIVE_IN_APP = IN_APP
/**
 * The Android app signs in the website's way, with the browser in place of
 * the popup: a state with this mark tells `google-drive.html` to hand the
 * answer to the app, which hands it to this page.
 */
const APP_STATE = 'app.'
/** A sign-in the Android app opened, for a page that is new when the answer comes. */
const PENDING_KEY = 'sondra:drive:anmeldung'

export const DRIVE_PROBLEM: Record<DriveErrorCode, string> = {
  'not-configured': 'Google Drive ist in dieser Fassung von Sondra nicht eingerichtet.',
  unauthorized: 'Die Verbindung zu Google Drive besteht nicht mehr. Bitte neu verbinden.',
  expired: 'Die Anmeldung bei Google ist abgelaufen. Ein Klick auf „Anmelden“ macht weiter.',
  'popup-blocked': 'Der Browser hat das Anmeldefenster von Google blockiert. Erlauben Sie Pop-ups für diese Seite und versuchen Sie es noch einmal.',
  denied: 'Google hat den Zugriff nicht erlaubt — die Anmeldung wurde abgelehnt.',
  cancelled: 'Anmeldung abgebrochen.',
  timeout: 'Von Google kam keine Antwort. Wurde das Anmeldefenster geschlossen? Versuchen Sie es noch einmal.',
  scope: 'Bei der Anmeldung fehlte das Häkchen für Google Drive. Bitte neu verbinden und den Zugriff auf Drive erlauben.',
  quota: 'Ihr Google-Speicher ist voll. In Drive Platz schaffen, dann erneut versuchen.',
  offline: 'Google Drive ist gerade nicht erreichbar. Besteht eine Internetverbindung?',
  missing: 'Die Datei gibt es in Google Drive nicht mehr.',
  'app-outdated': 'Diese Fassung der Android-App kann sich nicht bei Google anmelden. Bitte die neue App installieren.',
  failed: 'Google Drive hat abgelehnt.',
}

export type DriveJobKind = 'project' | 'file' | 'download'

export interface DriveJob {
  id: string
  kind: DriveJobKind
  name: string
  folder: DriveFolder
  status: 'waiting' | 'running' | 'done' | 'skipped' | 'failed'
  loaded: number
  total: number
  /** The session file it came from, so the list can mark it. */
  assetId?: string
  error?: DriveErrorCode
  detail?: string
  at: number
}

export interface DriveSettings {
  /** Every finished download goes to „Heruntergeladen“ as well. */
  autoDownloads: boolean
  /** The Merkliste is kept in step with the file in „Merkliste“. */
  merkliste: boolean
  /** What is kept in „Lesen“ — places, stars, covers, settings — is kept in step with the file in „Lesen“. */
  lesen: boolean
  /** The own entries of the Kalender, in step through `Kalender/Sondra-Kalender.json` (1.3.8). */
  kalender: boolean
  /** Where each film was left („Weiter bei“), through `Abspielen/Sondra-Weiter.json` (1.3.8). */
  weiter: boolean
  /** Wrapped's journal, through `Wrapped/Sondra-Tagebuch.json` (1.3.8). */
  tagebuch: boolean
  /** The covers that have an address, small, in `Cover` (1.3.17, `coverStore.ts`). */
  cover: boolean
  /** Connected before (the website keeps no token, only the fact). */
  linked: boolean
  email: string
  name: string
  /** The last round that went through. */
  merklisteAt: number
  /** Folder ids per account, checked once a visit before they are used. */
  folders: Record<string, Partial<Record<DriveFolder, string>>>
  /** Custom Web OAuth client ID, if entered in settings. */
  clientId?: string
}

const DEFAULT_SETTINGS: DriveSettings = {
  autoDownloads: true,
  merkliste: true,
  lesen: true,
  kalender: true,
  weiter: true,
  tagebuch: true,
  cover: true,
  linked: false,
  email: '',
  name: '',
  merklisteAt: 0,
  folders: {},
  clientId: '',
}

/** Kept here by an earlier version: a client secret and a refresh token, neither of which belongs in the page. */
const RETIRED_SETTINGS = ['clientSecret', 'refreshToken']

function readSettings(): DriveSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const stored = JSON.parse(raw) as Record<string, unknown>
    if (RETIRED_SETTINGS.some((key) => key in stored)) {
      for (const key of RETIRED_SETTINGS) delete stored[key]
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(stored))
    }
    return { ...DEFAULT_SETTINGS, ...(stored as Partial<DriveSettings>) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export interface DriveState {
  /** There is a Google client to sign in with (website: the build has one; app: the app has one). */
  configured: boolean
  /** The app answered whether it is; on the website at once. */
  ready: boolean
  /** Uploads can go now: a token on the website, a stored sign-in in the app. */
  connected: boolean
  /** A sign-in is open in a popup or the browser. */
  signingIn: boolean
  /** The app could keep the sign-in encrypted (else it is gone after a restart). */
  lasting: boolean
  account: { name: string; email: string } | null
  jobs: DriveJob[]
  settings: DriveSettings
  problem: { code: DriveErrorCode; detail?: string } | null
  /** The Merkliste's rounds with the file in Drive. */
  merkSync: MerkSync
}

export type MerkSyncProblem = DriveErrorCode | 'unreadable' | 'sealed'

export interface MerkSync {
  running: boolean
  /** When the last round went through; 0 before one did on this visit. */
  at: number
  /** Series that came from Drive or changed through it in the last round. */
  received: number
  problem: { code: MerkSyncProblem; detail?: string } | null
}

const initialSettings = readSettings()

function readStoredWebToken(): { token: string; expiresAt: number } | null {
  if (IN_APP) return null
  try {
    const raw = localStorage.getItem(WEB_TOKEN_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { token?: unknown; expiresAt?: unknown }
    if (typeof parsed?.token === 'string' && typeof parsed?.expiresAt === 'number' && parsed.expiresAt - 60_000 > Date.now()) {
      return { token: parsed.token, expiresAt: parsed.expiresAt }
    }
    localStorage.removeItem(WEB_TOKEN_KEY)
  } catch {
    // Ignore storage read errors
  }
  return null
}

const initialWebToken = readStoredWebToken()

export const useDrive = create<DriveState>(() => ({
  configured: !IN_APP || Boolean(APP_DRIVE),
  ready: !IN_APP,
  connected: !IN_APP && initialWebToken !== null,
  signingIn: false,
  lasting: true,
  account: initialSettings.email ? { name: initialSettings.name || initialSettings.email, email: initialSettings.email } : null,
  jobs: [],
  settings: initialSettings,
  problem: null,
  merkSync: { running: false, at: 0, received: 0, problem: null },
}))

export function getWebClientId(): string {
  const custom = state().settings.clientId?.trim()
  return custom || WEB_CLIENT_ID
}

/**
 * Whether `api/google-token.js` holds a secret, and for which client: then a
 * sign-in on the website lasts. Asked once a visit; until it answers, and
 * where there is no such function (a static copy, `vite dev`), the sign-in
 * is for the hour.
 */
let lastingClient: string | null = null
let lastingAsked: Promise<void> | null = null
function askLasting(): Promise<void> {
  lastingAsked ??= fetch(TOKEN_API, { cache: 'no-store' })
    .then((res) => (res.ok ? (res.json() as Promise<{ lasting?: boolean; clientId?: string }>) : null))
    .then((body) => {
      lastingClient = body?.lasting && body.clientId ? body.clientId : null
    })
    .catch(() => {})
  return lastingAsked
}
/** A client id entered in the dialog is not the one the secret belongs to. */
const lastingHere = () => lastingClient !== null && lastingClient === getWebClientId()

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
    body: JSON.stringify(body),
  })
  return { status: res.status, body: ((await res.json().catch(() => ({}))) as TokenAnswer) ?? {} }
}

/** The cookie answered 401 once: no use asking again before the next sign-in. */
let cookieGone = false
let refreshing: Promise<string | null> | null = null

/** A new hour from the lasting sign-in, or null when there is none. One request at a time. */
function refreshWeb(): Promise<string | null> {
  refreshing ??= (async () => {
    // Disconnected meanwhile: the answer belongs to the sign-in just ended.
    const at = connection
    try {
      const answer = await tokenApi({ action: 'refresh' })
      if (at !== connection) return null
      if (answer.status === 200 && answer.body.access_token) {
        holdWebToken(answer.body.access_token, Number(answer.body.expires_in) || 3600)
        set({ connected: true })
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

const set = (patch: Partial<DriveState> | ((state: DriveState) => Partial<DriveState>)) => useDrive.setState(patch)
const state = () => useDrive.getState()

function saveSettings(patch: Partial<DriveSettings>) {
  const settings = { ...state().settings, ...patch }
  set({ settings })
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Full or blocked: the switches hold for this visit.
  }
}

const log = (message: string, level: 'info' | 'warn' | 'error' = 'info') => useSession.getState().log('drive', message, level)

/** Linked: connected before, so uploads may queue up for the next sign-in. */
export function driveLinked(current: DriveState = state()): boolean {
  return current.configured && (IN_APP ? current.connected : current.settings.linked || current.connected)
}

// With Drive linked its server is wanted in a moment: the connection is made while the page still builds itself, so
// the first question does not wait for it (1.3.9). Not linked, nothing is contacted.
if (typeof document !== 'undefined' && driveLinked()) {
  const link = document.createElement('link')
  link.rel = 'preconnect'
  link.href = 'https://www.googleapis.com'
  link.crossOrigin = 'anonymous'
  document.head.append(link)
}

/* -------------------------------------------------------------------------- */
/* Tokens                                                                     */
/* -------------------------------------------------------------------------- */

type Answer<T> = ({ ok: true } & T) | { ok: false; error: string; detail?: string }

function ask<T>(action: string, ...args: unknown[]): Promise<Answer<T>> {
  const send = APP_DRIVE
  if (!send) return Promise.resolve({ ok: false, error: 'not-configured' })
  return send(action, ...args).then(
    (answer) => answer as Answer<T>,
    () => ({ ok: false, error: 'failed' }) as const,
  )
}

const KNOWN_CODES = new Set<string>(Object.keys(DRIVE_PROBLEM))
const asCode = (error: string): DriveErrorCode => (KNOWN_CODES.has(error) ? (error as DriveErrorCode) : 'failed')

/** The website's token: persisted for its hour so reloads stay connected automatically. */
let webToken: { token: string; expiresAt: number } | null = initialWebToken
const webTokenUsable = () => webToken !== null && webToken.expiresAt - 60_000 > Date.now()
let expiryTimer: ReturnType<typeof setTimeout> | null = null

/** Keeps the website's token, and says „not connected“ when its hour is up — not first when an upload fails. */
function holdWebToken(token: string, seconds: number) {
  webToken = { token, expiresAt: Date.now() + seconds * 1000 }
  try {
    localStorage.setItem(WEB_TOKEN_KEY, JSON.stringify(webToken))
  } catch {
    // Ignore storage quota errors
  }
  if (expiryTimer) clearTimeout(expiryTimer)
  expiryTimer = setTimeout(() => {
    expiryTimer = null
    if (webTokenUsable()) return
    // A lasting sign-in renews itself; only without one does the header ask again.
    if (state().settings.linked && lastingHere() && !cookieGone) {
      void refreshWeb().then((next) => {
        if (!next) set({ connected: false })
      })
    } else set({ connected: false })
  }, Math.max(0, seconds * 1000 - 60_000))
}

async function accessToken(refused: boolean): Promise<string> {
  if (IN_APP) {
    const answer = await ask<{ token: string; expiresAt: number }>('token', refused)
    if (answer.ok) return answer.token
    if (answer.error === 'unauthorized') set({ connected: false })
    throw new DriveError(asCode(answer.error), answer.detail)
  }
  if (!refused && webTokenUsable()) return webToken!.token

  if (state().settings.linked && !cookieGone) {
    await askLasting()
    if (lastingHere()) {
      const token = await refreshWeb()
      if (token) return token
    }
  }

  webToken = null
  try {
    localStorage.removeItem(WEB_TOKEN_KEY)
  } catch {
    // Ignore
  }
  set({ connected: false })
  throw new DriveError('expired')
}

function makeClient() {
  return createDriveClient({
    token: accessToken,
    folders: {
      read: () => {
        const email = state().settings.email
        return email ? (state().settings.folders[email] ?? {}) : {}
      },
      write: (ids) => {
        const email = state().settings.email
        if (email) saveSettings({ folders: { ...state().settings.folders, [email]: ids } })
      },
    },
  })
}

/** Made anew for every account: it remembers which folders it found. */
let client = makeClient()

/* -------------------------------------------------------------------------- */
/* Sign-in                                                                    */
/* -------------------------------------------------------------------------- */

let cancelWeb: (() => void) | null = null

/**
 * The popup. Opened before anything is awaited, so the click that asked for
 * it still counts and the browser lets it through.
 *
 * With a secret in `api/google-token.js` Google sends a code, the function
 * exchanges it and keeps the refresh token in a cookie the page never sees;
 * without, Google sends the hour-long token straight back.
 */
/** What Google sends back to `google-drive.html`, from the query or the fragment. */
interface SignInAnswer {
  state?: string | null
  access_token?: string | null
  code?: string | null
  expires_in?: string | null
  scope?: string | null
  error?: string | null
}

function answerFrom(params: URLSearchParams): SignInAnswer {
  return {
    state: params.get('state'),
    access_token: params.get('access_token'),
    code: params.get('code'),
    expires_in: params.get('expires_in'),
    scope: params.get('scope'),
    error: params.get('error'),
  }
}

/** Google's answer turned into a token: a code through the function, a token as it is. */
async function takeSignInAnswer(data: SignInAnswer, redirectUri: string): Promise<void> {
  if (data.error) throw new DriveError(data.error === 'access_denied' ? 'denied' : 'failed', data.error)
  if (typeof data.scope === 'string' && !data.scope.split(/\s+/).includes(DRIVE_SCOPE)) throw new DriveError('scope')

  if (data.code) {
    let answer: Awaited<ReturnType<typeof tokenApi>>
    try {
      answer = await tokenApi({ action: 'code', code: data.code, redirectUri })
    } catch (err) {
      throw new DriveError('offline', String((err as Error)?.message ?? err))
    }
    if (answer.status !== 200 || !answer.body.access_token) {
      throw new DriveError('failed', answer.body.detail || answer.body.error || `HTTP ${answer.status}`)
    }
    if (typeof answer.body.scope === 'string' && !answer.body.scope.split(/\s+/).includes(DRIVE_SCOPE)) throw new DriveError('scope')
    cookieGone = false
    holdWebToken(answer.body.access_token, Number(answer.body.expires_in) || 3600)
    return
  }

  if (!data.access_token) throw new DriveError('failed', 'kein Token')
  holdWebToken(data.access_token, Number(data.expires_in) || 3600)
}

function signInWeb(): Promise<void> {
  const clientId = getWebClientId()
  if (!clientId) return Promise.reject(new DriveError('not-configured'))
  const android = ANDROID_BRIDGE
  const stateId = (android ? APP_STATE : '') + crypto.getRandomValues(new Uint32Array(4)).join('-')
  const url = new URL(AUTH_URL)
  const hint = state().settings.email
  const redirectUri = new URL('google-drive.html', document.baseURI).toString()
  const useCode = lastingHere()

  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: useCode ? 'code' : 'token',
    scope: DRIVE_SCOPE,
    state: stateId,
    include_granted_scopes: 'true',
    // A refresh token comes only with the consent screen, so it is asked for.
    ...(useCode ? { access_type: 'offline', prompt: 'consent' } : hint ? {} : { prompt: 'select_account' }),
    ...(hint ? { login_hint: hint } : {}),
  }).toString()

  return new Promise((resolve, reject) => {
    let finished = false
    const cleanups: Array<() => void> = []
    const done = (error: DriveError | null) => {
      if (finished) return
      finished = true
      window.clearTimeout(timer)
      for (const cleanup of cleanups) cleanup()
      cancelWeb = null
      if (error) reject(error)
      else resolve()
    }
    const timer = window.setTimeout(() => done(new DriveError('timeout')), 5 * 60_000)
    cancelWeb = () => done(new DriveError('cancelled'))
    const take = (data: SignInAnswer | null) => {
      if (finished || !data || data.state !== stateId) return
      takeSignInAnswer(data, redirectUri).then(
        () => done(null),
        (error: unknown) => done(error instanceof DriveError ? error : new DriveError('failed', String(error))),
      )
    }

    if (android) {
      // The app opens the sign-in in the browser and comes back with the answer.
      remember({ state: stateId, redirectUri, at: Date.now() })
      cleanups.push(() => remember(null))
      const look = async (closed: boolean) => {
        const query = await android.takeSignIn().catch(() => null)
        if (query) take(answerFrom(new URLSearchParams(query)))
        else if (closed) done(new DriveError('cancelled'))
      }
      cleanups.push(android.onSignIn((closed) => void look(closed)))
      android.openSignIn(url.toString()).then(
        (answer) => {
          if (!answer?.ok) done(new DriveError(answer?.error === 'rejected' ? 'app-outdated' : 'failed', answer?.error))
        },
        () => done(new DriveError('app-outdated')),
      )
      return
    }

    // The popup opens within the click: the executor runs right away.
    const channel = new BroadcastChannel(CHANNEL)
    cleanups.push(() => channel.close())
    channel.onmessage = (event: MessageEvent) => take(event.data as SignInAnswer | null)
    const popup = window.open(url.toString(), 'sondra-google', 'popup,width=520,height=680')
    if (!popup) done(new DriveError('popup-blocked'))
  })
}

interface PendingSignIn {
  state: string
  redirectUri: string
  at: number
}

function remember(pending: PendingSignIn | null) {
  try {
    if (pending) localStorage.setItem(PENDING_KEY, JSON.stringify(pending))
    else localStorage.removeItem(PENDING_KEY)
  } catch {
    // Without storage only a page that stays can finish the sign-in.
  }
}

/**
 * A sign-in the Android app opened, whose page was made anew meanwhile
 * (Android ended the app while the browser was in front): the answer
 * waits in the app, the state here.
 */
async function resumeAppSignIn(): Promise<void> {
  const android = ANDROID_BRIDGE
  if (!android) return
  let pending: PendingSignIn | null = null
  try {
    pending = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as PendingSignIn | null
  } catch {
    pending = null
  }
  const query = await android.takeSignIn().catch(() => null)
  if (!pending || !query) return
  remember(null)
  const data = answerFrom(new URLSearchParams(query))
  if (data.state !== pending.state || Date.now() - pending.at > 10 * 60_000) return
  set({ signingIn: true, problem: null })
  await settleSignIn(takeSignInAnswer(data, pending.redirectUri))
}

async function signInApp(): Promise<void> {
  const answer = await ask<{ lasting: boolean }>('connect')
  if (!answer.ok) throw new DriveError(asCode(answer.error), answer.detail)
  set({ lasting: answer.lasting })
}

/**
 * Connects, or signs in again on the website. Called from a click: the
 * popup has to open within it.
 */
export function connectDrive(): Promise<boolean> {
  if (!state().configured) return Promise.resolve(false)
  set({ signingIn: true, problem: null })
  return settleSignIn(IN_APP ? signInApp() : signInWeb())
}

const autoLoadListeners = new Set<() => void>()

export function onDriveAutoLoad(listener: () => void): () => void {
  autoLoadListeners.add(listener)
  return () => autoLoadListeners.delete(listener)
}

function notifyDriveAutoLoad(): void {
  if (state().settings.merkliste || state().settings.lesen) void syncMerklisteWithDrive()
  autoLoadListeners.forEach((listener) => listener())
}

/** After a sign-in: the account, the queue, the Merkliste — or what went wrong. */
function settleSignIn(signedIn: Promise<void>): Promise<boolean> {
  return signedIn.then(
    async () => {
      const before = state().settings.email
      const account = await client.account().catch(() => null)
      if (account?.email && account.email !== before) client = makeClient()
      saveSettings({ linked: true, email: account?.email || before, name: account?.name ?? state().settings.name })
      set({ connected: true, signingIn: false, account: account ?? state().account })
      log(`Mit Google Drive verbunden${account?.email ? ` (${account.email})` : ''}`)
      void pump()
      notifyDriveAutoLoad()
      return true
    },
    (error: unknown) => {
      const code = error instanceof DriveError ? error.code : 'failed'
      const detail = error instanceof DriveError ? error.detail : String(error)
      set({ signingIn: false, problem: code === 'cancelled' ? null : { code, detail } })
      return false
    },
  )
}

export function cancelDriveSignIn() {
  if (IN_APP) void ask('cancel')
  else cancelWeb?.()
}

export async function disconnectDrive(): Promise<void> {
  if (IN_APP) await ask('disconnect')
  else {
    if (webToken) {
      // Withdrawn at Google as well; the answer cannot be read across origins,
      // and does not need to be.
      // In the body: an address ends up in logs.
      void fetch(REVOKE_URL, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ token: webToken.token }) }).catch(() => {})
    }
    // The lasting sign-in: the function withdraws it and drops the cookie.
    if (lastingClient !== null) void tokenApi({ action: 'signout' }).catch(() => {})
    cookieGone = true
  }
  webToken = null
  try {
    localStorage.removeItem(WEB_TOKEN_KEY)
  } catch {
    // Ignore
  }
  // An upload still running belongs to the account just left: it ends there.
  connection += 1
  client = makeClient()
  for (const job of state().jobs) if (job.status === 'waiting') payloads.delete(job.id)
  set((current) => ({
    connected: false,
    account: null,
    problem: null,
    jobs: current.jobs.filter((job) => job.status !== 'waiting'),
  }))
  saveSettings({ linked: false, email: '', name: '', folders: {}, merklisteAt: 0 })
  inDrive = ''
  set({ merkSync: { running: false, at: 0, received: 0, problem: null } })
  log('Google Drive getrennt')
}

/** Once at start: in the app, whether it is set up and signed in. */
let started = false
export function initDrive(): void {
  if (started) return
  started = true
  onMerkliste(() => scheduleMerkliste())
  // „Lesen“ too, whether its tab is open or not (1.3.10): what Comick was told, a cover set from the gallery.
  void import('./lesenDriveIo').then(({ driveIo }) => watchLesen(driveIo))
  onVaultOpen(() => window.setTimeout(() => void syncMerklisteWithDrive({ quiet: true }), 0))
  answerStreamTokens()
  // Back at the window after a while: another device may have changed the list.
  const back = () => {
    if (document.visibilityState === 'visible' && Date.now() - lastRound > FOCUS_GAP) whenNotReading('drive', () => void syncMerklisteWithDrive({ quiet: true }))
  }
  window.addEventListener('focus', back)
  // A phone taken up again tells it so, not with a focus.
  document.addEventListener('visibilitychange', back)
  if (!IN_APP) {
    void resumeAppSignIn()
    if (webTokenUsable()) {
      const remainingSec = Math.max(60, Math.floor((webToken!.expiresAt - Date.now()) / 1000))
      holdWebToken(webToken!.token, remainingSec)
      void client
        .account()
        .then((account) => {
          if (account) {
            saveSettings({ linked: true, email: account.email, name: account.name })
            set({ connected: true, account })
          }
        })
        .catch(() => {})
      void pump()
      notifyDriveAutoLoad()
      return
    }
    // Signed in to stay: connected again without a click.
    void askLasting().then(() => {
      if (!state().settings.linked || !lastingHere()) return
      return accessToken(false)
        .then(async () => {
          const account = await client.account().catch(() => null)
          if (account) {
            saveSettings({ email: account.email, name: account.name })
            set({ connected: true, account })
          }
          void pump()
          notifyDriveAutoLoad()
        })
        .catch(() => {})
    })
    return
  }
  void ask<{ configured: boolean; connected: boolean; lasting: boolean }>('status').then(async (answer) => {
    if (!answer.ok) {
      set({ ready: true, configured: false })
      return
    }
    set({ ready: true, configured: answer.configured, connected: answer.connected, lasting: answer.lasting })
    if (!answer.connected) return
    const account = await client.account().catch(() => null)
    if (account) {
      if (account.email !== state().settings.email) saveSettings({ email: account.email, name: account.name })
      set({ account })
    }
    void pump()
    notifyDriveAutoLoad()
  })
}

/* -------------------------------------------------------------------------- */
/* The queue                                                                  */
/* -------------------------------------------------------------------------- */

interface Payload {
  data: () => Blob | Promise<Blob>
  mode: 'replace' | 'skip-same'
  mime?: string
  /** Subfolder path below „Sondra“ when filing directly into a series season. */
  path?: string[]
  /** Private Sondra metadata notes (e.g. series/season/episode hint). */
  appProperties?: Record<string, string>
  onDone?: (file: DriveFile) => void
}

const payloads = new Map<string, Payload>()
/** Counts disconnects; a job started before the last one does not wait for the next account. */
let connection = 0
let pumping = false
let jobCounter = 0
/** Finished jobs kept in the list. */
const KEEP_FINISHED = 20

const canRun = () => (IN_APP ? state().connected : webTokenUsable())

function patchJob(id: string, patch: Partial<DriveJob>) {
  set((current) => ({ jobs: current.jobs.map((job) => (job.id === id ? { ...job, ...patch } : job)) }))
}

function enqueue(job: Pick<DriveJob, 'kind' | 'name' | 'folder' | 'assetId'> & { total: number }, payload: Payload): string {
  const id = `drive-${Date.now()}-${(jobCounter += 1)}`
  set((current) => {
    let jobs = current.jobs
    const finished = jobs.filter((entry) => entry.status === 'done' || entry.status === 'skipped' || entry.status === 'failed')
    if (finished.length >= KEEP_FINISHED) {
      const drop = new Set(finished.slice(0, finished.length - KEEP_FINISHED + 1).map((entry) => entry.id))
      jobs = jobs.filter((entry) => !drop.has(entry.id))
    }
    return { jobs: [...jobs, { ...job, id, status: 'waiting', loaded: 0, at: Date.now() }] }
  })
  payloads.set(id, payload)
  // Jobs dropped from the list leave their payload behind.
  for (const key of payloads.keys()) if (!state().jobs.some((entry) => entry.id === key)) payloads.delete(key)
  void pump()
  return id
}

async function run(job: DriveJob): Promise<'go-on' | 'stop'> {
  const payload = payloads.get(job.id)
  if (!payload) {
    patchJob(job.id, { status: 'failed', error: 'failed', detail: 'Inhalt nicht mehr da' })
    return 'go-on'
  }
  patchJob(job.id, { status: 'running', loaded: 0, error: undefined, detail: undefined })
  const started = connection
  try {
    const data = await payload.data()
    const putOptions = {
      mode: payload.mode,
      mime: payload.mime,
      appProperties: payload.appProperties,
      onProgress: (loaded: number, total: number) => patchJob(job.id, { loaded, total }),
    }
    const result = payload.path?.length
      ? await client.putAt(payload.path, job.name, data, putOptions)
      : await client.put(job.folder, job.name, data, putOptions)
    patchJob(job.id, { status: result.skipped ? 'skipped' : 'done', loaded: data.size, total: data.size, at: Date.now() })
    payloads.delete(job.id)
    payload.onDone?.(result.file)
    const where = payload.path?.length ? `Sondra/${payload.path.join('/')}` : folderPath(job.folder)
    log(
      result.skipped
        ? `${job.name} liegt schon in Google Drive (${where})`
        : `${job.name} in Google Drive gespeichert (${where}${result.replaced ? ', neue Version' : ''})`,
    )
    return 'go-on'
  } catch (error) {
    const code = error instanceof DriveError ? error.code : 'failed'
    if (started !== connection) {
      // Disconnected meanwhile: not carried over to whoever signs in next.
      payloads.delete(job.id)
      set((current) => ({ jobs: current.jobs.filter((entry) => entry.id !== job.id) }))
      return 'stop'
    }
    if (code === 'expired' || code === 'unauthorized') {
      // Waits for the next sign-in; nothing is lost.
      patchJob(job.id, { status: 'waiting', loaded: 0 })
      return 'stop'
    }
    const detail = error instanceof DriveError ? error.detail : String((error as Error)?.message ?? error)
    patchJob(job.id, { status: 'failed', error: code, detail, at: Date.now() })
    log(`${job.name} nicht in Google Drive gespeichert: ${DRIVE_PROBLEM[code]}${detail ? ` (${detail})` : ''}`, 'warn')
    return 'go-on'
  }
}

/** One upload after the other: they share one connection, and the order is the order asked. */
async function pump(): Promise<void> {
  if (pumping) return
  pumping = true
  try {
    for (;;) {
      const next = state().jobs.find((job) => job.status === 'waiting')
      if (!next) break
      if (!canRun()) {
        // The website's hour ran out unnoticed: say so, so the header asks to sign in.
        if (!IN_APP && state().connected) set({ connected: false })
        break
      }
      if ((await run(next)) === 'stop') break
    }
  } finally {
    pumping = false
  }
}

/**
 * On the website, when the hour is up: a new hour from the lasting sign-in, without a window. Nothing that runs by
 * itself may open Google's sign-in — while reading, a page fetched from Drive or a picture taken from the reader
 * opened it for a few seconds, and Google, who knew the account, closed it again by itself (1.3.0).
 */
async function renewQuietly(): Promise<boolean> {
  if (canRun()) return true
  if (IN_APP || !state().settings.linked) return false
  try {
    await accessToken(false)
    return canRun()
  } catch {
    return false
  }
}

/** Whether a click a moment ago may still open a window (a reader page or a timer has none). */
const clickedJustNow = (): boolean => {
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation
  return activation ? activation.isActive : true
}

/**
 * Starts the queue: a new hour quietly first; Google's window only from a click (`interactive`), never from
 * something that started by itself — the header says „Drive anmelden“ while jobs wait.
 */
function go(interactive = true): void {
  if (canRun()) {
    void pump()
    return
  }
  if (IN_APP) return
  void renewQuietly().then((renewed) => {
    if (renewed) void pump()
    else if (interactive && !state().signingIn && clickedJustNow()) void connectDrive()
  })
}

export function retryDriveJob(id: string): void {
  if (!payloads.has(id)) return
  patchJob(id, { status: 'waiting', loaded: 0, error: undefined, detail: undefined })
  go()
}

export function clearDriveJobs(): void {
  set((current) => ({ jobs: current.jobs.filter((job) => job.status === 'waiting' || job.status === 'running') }))
  for (const key of payloads.keys()) if (!state().jobs.some((entry) => entry.id === key)) payloads.delete(key)
}

/** Waiting for a click to sign in on the website. */
export function driveWaitsForSignIn(current: DriveState = state()): boolean {
  return !IN_APP && !current.connected && current.jobs.some((job) => job.status === 'waiting')
}

/* -------------------------------------------------------------------------- */
/* What goes there                                                            */
/* -------------------------------------------------------------------------- */

export function folderForKind(kind: AssetKind): DriveFolder {
  if (kind === 'audio') return 'audio'
  if (kind === 'video') return 'video'
  if (kind === 'image') return 'images'
  return 'other'
}

/** The file as it was picked, when it is still the same; else its bytes. */
function assetBlob(asset: Pick<Asset, 'bytes' | 'source' | 'mime' | 'sizeBytes'>): Blob {
  if (asset.source && asset.source.size === asset.bytes.byteLength) return asset.source
  return new Blob([asset.bytes as Uint8Array<ArrayBuffer>], { type: asset.mime })
}

/** The session as a project, into „Projekte“; a project of the same name gets a new version. */
export function saveProjectToDrive(customName?: string): void {
  const { bytes, fileName } = buildProjectFile(customName)
  enqueue(
    { kind: 'project', name: fileName, folder: 'projects', total: bytes.byteLength },
    { data: () => new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }), mode: 'replace', mime: 'application/octet-stream' },
  )
  go()
}

/** Session files, each into the folder of its kind; one that is already there stays as it is. */
export function saveAssetsToDrive(assets: Asset[]): void {
  for (const asset of assets) {
    enqueue(
      { kind: 'file', name: asset.name, folder: folderForKind(asset.kind), total: asset.sizeBytes, assetId: asset.id },
      { data: () => assetBlob(asset), mode: 'skip-same', mime: asset.mime },
    )
  }
  go()
}

/** Files from a folder on this computer, each into the folder of its kind; read where they lie. */
export function saveFilesToDrive(files: { file: File; kind: AssetKind }[]): void {
  for (const { file, kind } of files) {
    enqueue(
      { kind: 'file', name: file.name, folder: folderForKind(kind), total: file.size },
      { data: () => file, mode: 'skip-same', mime: file.type || undefined },
    )
  }
  go()
}

export interface DriveSeriesFilingHint {
  seriesId: string
  title: string
  season: number
  episode?: number | null
}

function filingPayloadFor(hint?: DriveSeriesFilingHint): Pick<Payload, 'path' | 'appProperties'> {
  if (!hint || !hint.title.trim()) return {}
  const path = seasonPath(hint.title, hint.season)
  const appProperties =
    hint.seriesId && typeof hint.episode === 'number' && hint.episode > 0
      ? hintProperties({ series: hint.seriesId, season: hint.season, episode: hint.episode })
      : undefined
  return { path, ...(appProperties ? { appProperties } : {}) }
}

/** A finished download, into „Heruntergeladen“ (or straight into „Serien/<Serie>/<Staffel>“ when known) — only with the switch on and Drive connected before. */
export function offerDownloadToDrive(file: {
  name: string
  bytes: Uint8Array
  mime: string
  seriesHint?: DriveSeriesFilingHint
}): void {
  const current = state()
  if (!current.settings.autoDownloads || !driveLinked(current)) return
  enqueue(
    { kind: 'download', name: file.name, folder: 'downloads', total: file.bytes.byteLength },
    {
      data: () => new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.mime }),
      mode: 'skip-same',
      mime: file.mime,
      ...filingPayloadFor(file.seriesHint),
    },
  )
}

/**
 * A result straight into Drive, without the session (Wunsch vom 23.10.2026:
 * „Sachen direkt auf die Drive speichern, ohne sie in die Sitzung zu
 * bringen“): a download into „Heruntergeladen“ — or straight into
 * „Serien/<Serie>/<Staffel>“ when a series hint is provided — anything else
 * into the folder of its kind. Not signed in yet, the click signs in. Returns
 * the job's id, so the button can show how far it is.
 */
export function saveResultToDrive(
  file: {
    name: string
    bytes: Uint8Array | Blob
    mime: string
    folder: DriveFolder
    seriesHint?: DriveSeriesFilingHint
  },
  { interactive = true }: { interactive?: boolean } = {},
): string {
  const blob =
    file.bytes instanceof Blob ? file.bytes : new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.mime })
  const id = enqueue(
    { kind: file.folder === 'downloads' ? 'download' : 'file', name: file.name, folder: file.folder, total: blob.size },
    {
      data: () => blob,
      mode: 'skip-same',
      mime: file.mime || undefined,
      ...filingPayloadFor(file.seriesHint),
    },
  )
  if (canRun()) void pump()
  else go(interactive)
  return id
}

/* -------------------------------------------------------------------------- */
/* The Merkliste, shared through Drive                                         */
/* -------------------------------------------------------------------------- */

/** What the file in Drive held after the last round, as `sharedKey`. */
let inDrive = ''
let round: Promise<void> | null = null
let roundAgain = false
/** Set while a round puts the merged list in place, so that is not taken for a change. */
let applying = false
let lastRound = 0
/** Coming back to the window starts a round only after this long. */
const FOCUS_GAP = 15_000
/** The shared file as last read or written: while Drive's checksum is the same, it is not fetched again. */
let lastFile: { id: string; md5: string; bytes: Uint8Array; by: string | null } | null = null

const setSync = (patch: Partial<MerkSync>) => set((current) => ({ merkSync: { ...current.merkSync, ...patch } }))

/** True when this list is what the last round left in Drive — nothing to send. */
export function inStepWithDrive(items: SavedLinkItem[]): boolean {
  return inDrive !== '' && inDrive === sharedKey(items, merkRemovals())
}

/**
 * One round for the shared file „Sondra-Merkliste.sqlite“, which holds the
 * Merkliste and „Lesen“ side by side (or migrate from legacy
 * „Sondra-Merkliste.json“): read it, merge each half whose switch is on into
 * this device (`mergeShared` for the list — per series the side changed last
 * wins, removals stay removed, pictures from files stay on their device —,
 * `lesenStep` for „Lesen“), and write the file back unless it already holds
 * exactly that. A half whose switch is off goes back as the file held it, never
 * as this device's copy or as nothing — so switching one on never wipes the
 * other in Drive. A file without „Lesen“ in it (an older Sondra wrote it) has
 * no „Lesen“, it does not say that everything was removed.
 */
async function sharedRound(quiet: boolean): Promise<void> {
  const current = state()
  if (!driveLinked(current)) return
  const merkOn = current.settings.merkliste
  const lesenOn = current.settings.lesen
  if (!merkOn && !lesenOn) return
  if (!canRun()) {
    // The website's hour is up: said where the list is shown, asked for by a click.
    if (!quiet) {
      if (merkOn) setSync({ running: false, problem: { code: 'expired' } })
      if (lesenOn) useLesenSync.setState({ running: false, problem: 'Bei Google Drive ist die Anmeldung abgelaufen. Melden Sie sich neu an.' })
    }
    return
  }
  const started = connection
  if (merkOn) setSync({ running: true })
  if (lesenOn) useLesenSync.setState({ running: true })
  try {
    let file = await client.find('merkliste', MERKLISTE_FILE)
    let isLegacy = false
    if (!file) {
      file = await client.find('merkliste', LEGACY_MERKLISTE_FILE)
      if (file) isLegacy = true
    }
    let bytes: Uint8Array | null = null
    let sealedBy: string | null = null
    if (file) {
      if (lastFile && lastFile.id === file.id && lastFile.md5 === file.md5Checksum) ({ bytes, by: sealedBy } = lastFile)
      else {
        const opened = await fromDrive(await client.read(file.id))
        bytes = opened.plain
        sealedBy = opened.by
        lastFile = file.md5Checksum ? { id: file.id, md5: file.md5Checksum, bytes, by: sealedBy } : null
      }
    }
    noteShut('merkliste', false)
    const remote = bytes ? readSharedFile(bytes) : null
    if (file && !remote) {
      if (merkOn) setSync({ running: false, problem: { code: 'unreadable' } })
      if (lesenOn) useLesenSync.setState({ running: false, problem: `„${file.name}“ in Google Drive ist keine Datenbank von Sondra — sie wird nicht überschrieben.` })
      log(`${file.name} in Google Drive enthält keine Serien von Sondra — nicht überschrieben`, 'warn')
      return
    }
    if (started !== connection) return

    // The Merkliste half.
    let received = 0
    let merkDirty = false
    let list = remote?.items ?? []
    let removed = remote?.removed ?? {}
    if (merkOn) {
      if (remote) {
        const before = merkItems()
        const merged = mergeShared(before, remote)
        const known = new Map(before.map((item) => [item.id, item.updatedAt]))
        received = merged.items.filter((item) => known.get(item.id) !== item.updatedAt).length
        applying = true
        try {
          if (received > 0 || merged.items.length !== before.length) setMerkItems(merged.items)
          adoptRemovals(merged.removed)
        } finally {
          applying = false
        }
      }
      list = merkItems()
      removed = merkRemovals()
      merkDirty = !remote || isLegacy || remote.key !== sharedKey(list, removed)
    }

    // The „Lesen“ half: what the file holds, and what a Sondra 1.2.7 keeps in „Sondra-Lesen.json“.
    let lesen: LesenFile | null = remote?.lesen ? lesenFromTables(remote.lesen) : null
    let lesenDirty = false
    let lesenReceived = 0
    if (lesenOn) {
      // What this device keeps is read back first; merging into the browser's storage alone brought older values back.
      await lesenReady()
      const inFile = lesen
      let remoteLesen = inFile
      const legacy = await readLegacyLesen()
      if (legacy) remoteLesen = remoteLesen ? mergeLesen(remoteLesen, legacy.file).file : legacy.file
      foldPlaces()
      const step = lesenStep(remoteLesen)
      lesen = step.file
      lesenReceived = step.received
      lesenDirty = !inFile || lesenKey(step.file) !== lesenKey(inFile)
      // While a device on 1.2.7 still uses its own file, it is kept in step too: that device reads only it, and when it
      // writes the shared file back without „Lesen“, everything — removals included — is still there for the next round.
      // A file that does not exist is never made.
      if (legacy && (await accountKey())) {
        // Sealed for the account: a readable copy beside it would give everything away. It is merged, then it goes.
        await client.trash(legacy.id)
      } else if (legacy && lesenKey(step.file) !== lesenKey(legacy.file)) {
        await client.put('lesen', LEGACY_LESEN_FILE, new Blob([JSON.stringify({ ...step.file, savedAt: Date.now() })], { type: 'application/json' }), { mode: 'replace', mime: 'application/json' })
      }
    }

    if (!remote || isLegacy || merkDirty || lesenDirty || (await liesWrong(sealedBy))) {
      if (lesen && lesenDirty) lesen.savedAt = Date.now()
      const sqliteBytes = (await databaseBytes(sharedSnapshot(list, removed, lesen ? lesenToTables(lesen) : null))).bytes
      const lying = await toDrive(sqliteBytes)
      const by = isDriveSealed(lying) ? ((await accountKey())?.id ?? null) : null
      const put = await client.put('merkliste', MERKLISTE_FILE, new Blob([lying], { type: 'application/vnd.sqlite3' }), { mode: 'replace', mime: 'application/vnd.sqlite3' })
      lastFile = put.file.md5Checksum ? { id: put.file.id, md5: put.file.md5Checksum, bytes: sqliteBytes, by } : null
      if (by && !sealedBy) {
        // Sealed for the first time: the list an old version left as JSON goes too.
        const old = await client.find('merkliste', LEGACY_MERKLISTE_FILE)
        if (old) await client.trash(old.id)
      }
      if (started !== connection) return
      log(
        `${[merkOn ? `Serien (${list.length} Einträge${received ? `, ${received} von dort` : ''})` : null, lesenOn ? `Lesen${lesenReceived ? ` (${lesenReceived} von dort)` : ''}` : null]
          .filter(Boolean)
          .join(' und ')} in Google Drive abgeglichen`,
      )
    } else if (received > 0) {
      log(`Serien aus Google Drive: ${received} neu oder geändert`)
    }
    if (merkOn) inDrive = sharedKey(list, removed)
    const at = Date.now()
    if (merkOn) {
      setSync({ running: false, at, received, problem: null })
      saveSettings({ merklisteAt: at })
    }
    if (lesenOn) useLesenSync.setState({ running: false, at, received: lesenReceived, problem: null })
  } catch (error) {
    if (started !== connection) return
    if (error instanceof DriveSealed) {
      noteShut('merkliste', true)
      if (merkOn) setSync({ running: false, problem: { code: 'sealed' } })
      if (lesenOn) useLesenSync.setState({ running: false, problem: SEALED_TEXT })
      return
    }
    const code = error instanceof DriveError ? error.code : 'failed'
    const detail = error instanceof DriveError ? error.detail : String((error as Error)?.message ?? error)
    if (merkOn) setSync({ running: false, problem: { code, detail } })
    if (lesenOn) useLesenSync.setState({ running: false, problem: code === 'expired' && quiet ? null : `Nicht mit Google Drive abgeglichen: ${DRIVE_PROBLEM[code]}` })
    if (code !== 'expired') log(`Nicht mit Google Drive abgeglichen: ${DRIVE_PROBLEM[code]}${detail ? ` (${detail})` : ''}`, 'warn')
  } finally {
    lastRound = Date.now()
  }
}

/**
 * Brings the Merkliste in step with Drive. Rounds never overlap: a call
 * during one asks for another right after it. `quiet`: a round nobody
 * asked for says nothing when the website's sign-in is missing.
 */
export function syncMerklisteWithDrive({ quiet = false }: { quiet?: boolean } = {}): Promise<void> {
  const current = state()
  if ((!current.settings.merkliste && !current.settings.lesen) || !driveLinked(current)) return Promise.resolve()
  // Locked: this device's halves were not read; the round comes with the PIN (`initDrive`).
  if (!vaultWritable() || (vaultSettings()?.shared && !vaultOpen())) return Promise.resolve()
  if (round) {
    roundAgain = true
    return round
  }
  round = (async () => {
    do {
      roundAgain = false
      await sharedRound(quiet)
    } while (roundAgain)
  })().finally(() => {
    round = null
  })
  return round
}

/** A round now, from a click — on the website signing in first when its hour is up. */
export async function syncMerklisteNow(): Promise<void> {
  if (!canRun() && !IN_APP && !(await renewQuietly())) {
    if (!(await connectDrive())) return
    // Signing in starts a round of its own.
    return round ?? syncMerklisteWithDrive()
  }
  return syncMerklisteWithDrive()
}

let merklisteTimer: ReturnType<typeof setTimeout> | null = null
function scheduleMerkliste() {
  if (applying) return
  const current = state()
  if (!current.settings.merkliste || !driveLinked(current) || inStepWithDrive(merkItems())) return
  if (merklisteTimer) clearTimeout(merklisteTimer)
  merklisteTimer = setTimeout(() => {
    merklisteTimer = null
    whenNotReading('drive', () => void syncMerklisteWithDrive({ quiet: true }))
  }, MERKLISTE_DELAY)
}

export function setDriveSetting(
  patch: Partial<Pick<DriveSettings, 'autoDownloads' | 'merkliste' | 'lesen' | 'kalender' | 'weiter' | 'tagebuch' | 'cover' | 'clientId'>>,
): void {
  saveSettings(patch)
  if (patch.merkliste || patch.lesen) void syncMerklisteWithDrive()
  if (patch.merkliste === false) setSync({ running: false, problem: null })
}

/* -------------------------------------------------------------------------- */
/* „Lesen“, kept in step through Drive                                         */
/* -------------------------------------------------------------------------- */

/**
 * What Sondra 1.2.7 kept for „Lesen“ in Drive, before it moved into the shared
 * SQLite file: read in every round and merged, and — only where it exists —
 * written back with the merged state, so a device still on 1.2.7 neither is
 * left out nor can take anything away (it drops the `lesen_*` tables when it
 * writes the shared file; this file still holds all of it).
 */
const LEGACY_LESEN_FILE = 'Sondra-Lesen.json'

/** Whether Drive can be used right now without a click to sign in. */
export const lesenDriveReady = (): boolean => state().settings.lesen && driveLinked() && canRun()

async function readLegacyLesen(): Promise<{ id: string; file: LesenFile } | null> {
  const found = await client.find('lesen', LEGACY_LESEN_FILE)
  if (!found) return null
  const file = readLesenFile(new TextDecoder().decode(await client.read(found.id)))
  // Not one of ours: left alone, never written over.
  return file ? { id: found.id, file } : null
}

/** A round of the shared file now, for „Lesen“ (its watcher and its buttons). */
export const lesenRound = (quiet: boolean): Promise<void> => syncMerklisteWithDrive({ quiet })

/** A sentence for a refused or failed call, as the dialog words it. */
export const driveProblemText = (error: unknown): string => (error instanceof DriveError ? DRIVE_PROBLEM[error.code] : String((error as Error)?.message ?? error))
export const driveProblemCode = (error: unknown): string => (error instanceof DriveError ? error.code : 'failed')

/** A „Lesen“ round now, from a click — on the website signing in first when its hour is up. */
export async function connectForLesen(): Promise<boolean> {
  if (await renewQuietly()) return true
  if (IN_APP) return false
  return connectDrive()
}

/* -------------------------------------------------------------------------- */
/* What comes back                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Needs a token now. A new hour quietly first; Google's window only for what a click asked for (`interactive`) —
 * reading pages, checking titles and handing the app its access run by themselves and say „expired“ instead.
 */
async function ready(interactive = false): Promise<void> {
  if (await renewQuietly()) return
  if (IN_APP) throw new DriveError('unauthorized')
  if (!interactive || !clickedJustNow()) throw new DriveError('expired')
  if (!(await connectDrive())) throw new DriveError(state().problem?.code ?? 'expired')
}

export async function listDriveProjects(): Promise<DriveFile[]> {
  await ready(true)
  return (await client.list('projects')).filter((file) => /\.sondra$/i.test(file.name))
}

export async function openDriveProject(file: DriveFile): Promise<number> {
  await ready(true)
  const bytes = await client.read(file.id)
  return loadProjectBytes(bytes, file.name).assetCount
}

/** Everything in Sondra's folder in Drive, its subfolders walked through. On the website a click may sign in first. */
export async function readDriveTree(options: { signal?: AbortSignal; onProgress?: (files: number) => void; limit?: number; under?: string[]; make?: boolean } = {}) {
  await ready()
  return client.tree(options)
}

/** The contents of one folder below „Sondra“ into another (see `relocate` in `driveClient.ts`). */
export async function relocateInDrive(from: string[], to: string[]): Promise<{ moved: number; left: number }> {
  await ready()
  return client.relocate(from, to)
}

/** Bytes `start` to `end` (exclusive) of a file in Sondra's folder; `null` when Drive sent it whole. */
export async function readDriveRange(id: string, start: number, end: number): Promise<Uint8Array | null> {
  await ready()
  return client.range(id, start, end)
}

/** A file into a folder by its path below „Sondra“; one of the same name and size is not sent again. */
/** Into a folder below „Sondra“; says whether it was there already and how many bytes Drive holds now (`null` when Drive did not say). */
export async function putIntoSondra(path: string[], name: string, data: Blob, mime: string, mode: 'skip-same' | 'replace' = 'skip-same'): Promise<{ skipped: boolean; size: number | null; id: string }> {
  await ready()
  const { skipped, file } = await client.putAt(path, name, data, { mode, mime })
  return { skipped, size: file.size, id: file.id }
}

/** A folder below „Sondra“, made where missing; answers its id (the gallery's own folders, 1.3.4). */
export async function folderInSondra(path: string[]): Promise<string> {
  await ready()
  return client.folderAt(path)
}

/** A file of Sondra's into another folder below „Sondra“ (made where missing). */
export async function moveInSondra(id: string, from: string | undefined, to: string[]): Promise<void> {
  await ready()
  await client.move(id, { to: await client.folderAt(to), from })
}

/** A new name for a file or folder Sondra made. */
export async function renameInDrive(id: string, name: string): Promise<void> {
  await ready()
  await client.rename(id, name)
}

/**
 * For the Android app's own uploads (1.2.18, `drive-token`): the hour's token, when it runs out, and the id of a
 * folder below „Sondra“ (made where missing). Only when Drive can be used without a click — never opens a sign-in.
 */
export async function driveAccessFor(path: string[]): Promise<{ token: string; expiresAt: number; folder: string }> {
  if (!driveReadable()) throw new DriveError('expired')
  const token = await accessToken(false)
  const folder = await client.folderAt(path)
  const expiresAt = webToken?.token === token ? webToken.expiresAt : Date.now() + 50 * 60_000
  return { token, expiresAt, folder }
}

/** Whether Drive can be read right now, without a click to sign in. */
export const driveReadable = (): boolean => driveLinked() && canRun()

/** Files of Sondra's folder into Drive's bin, one after the other; says which went and which not. */
export async function trashDriveFiles(ids: string[]): Promise<{ trashed: string[]; failed: { id: string; reason: string }[] }> {
  await ready(true)
  const trashed: string[] = []
  const failed: { id: string; reason: string }[] = []
  for (const id of ids) {
    try {
      await client.trash(id)
      trashed.push(id)
    } catch (error) {
      failed.push({ id, reason: error instanceof DriveError ? DRIVE_PROBLEM[error.code] : error instanceof Error ? error.message : String(error) })
    }
  }
  return { trashed, failed }
}

export interface DriveBinned {
  id: string
  name: string
  size: number | null
  /** When it went into the bin. */
  at: number | null
}

/** What lies in Drive's bin of what Sondra made, the last first. */
export async function listDriveTrash(): Promise<DriveBinned[]> {
  await ready(true)
  return (await client.trashed()).map((file) => {
    const when = Date.parse(file.trashedTime ?? file.modifiedTime ?? '')
    return { id: file.id, name: file.name, size: file.size, at: Number.isFinite(when) ? when : null }
  })
}

/** Back out of Drive's bin, one after the other; says which came and which did not. */
export async function untrashDriveFiles(ids: string[]): Promise<{ done: string[]; failed: { id: string; reason: string }[] }> {
  await ready(true)
  const done: string[] = []
  const failed: { id: string; reason: string }[] = []
  for (const id of ids) {
    try {
      await client.untrash(id)
      done.push(id)
    } catch (error) {
      failed.push({ id, reason: error instanceof DriveError ? DRIVE_PROBLEM[error.code] : error instanceof Error ? error.message : String(error) })
    }
  }
  return { done, failed }
}

/** Out of Drive's bin for good — there is no way back from this. */
export async function eraseDriveFiles(ids: string[]): Promise<{ done: string[]; failed: { id: string; reason: string }[] }> {
  await ready(true)
  const done: string[] = []
  const failed: { id: string; reason: string }[] = []
  for (const id of ids) {
    try {
      await client.remove(id)
      done.push(id)
    } catch (error) {
      failed.push({ id, reason: error instanceof DriveError ? DRIVE_PROBLEM[error.code] : error instanceof Error ? error.message : String(error) })
    }
  }
  return { done, failed }
}

/** Drive for linking devices: only while it works without a click, never a sign-in of its own. */
export function deviceDrive(): DriveClient | null {
  return driveLinked() && canRun() ? client : null
}

/** One file's bytes, from Drive. */
export async function readDriveFile(id: string, signal?: AbortSignal, onProgress?: (loaded: number) => void): Promise<Uint8Array> {
  await ready()
  return client.read(id, signal, onProgress)
}

/**
 * Episodes in Drive filed into a series' season: the folder
 * „Sondra/Serien/<Titel>/Staffel n“ made where missing, each file moved
 * there, and noted on it which episode it is — private to Sondra, so the
 * Merkliste knows it whatever the file is called. Returns where they went.
 */
export async function fileIntoSeason(
  files: { id: string; parent?: string; hint: EpisodeHint }[],
  { title, season, onProgress }: { title: string; season: number; onProgress?: (done: number) => void },
): Promise<string> {
  await ready(true)
  const path = seasonPath(title, season)
  const target = await client.folderAt(path)
  let done = 0
  for (const file of files) {
    await client.move(file.id, { to: target, from: file.parent, appProperties: hintProperties(file.hint) })
    done += 1
    onProgress?.(done)
  }
  const where = `Sondra/${path.join('/')}`
  log(`${files.length} ${files.length === 1 ? 'Folge' : 'Folgen'} nach ${where} eingeordnet`)
  return where
}

/* -------------------------------------------------------------------------- */
/* Streaming                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * A film in Drive is played from there, piece by piece as the player asks
 * for it: the service worker answers `drive-media/<id>` on this origin
 * with ranges it fetches from Drive. A media element cannot send Drive the
 * token itself, and putting it into an address would hand it to whatever
 * logs addresses. The worker asks this page for a token when it needs one
 * and keeps it only in memory, as the page does.
 */
function answerStreamTokens(): void {
  navigator.serviceWorker?.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as { type?: string; refused?: boolean } | null
    const port = event.ports[0]
    if (!data || data.type !== 'drive-token-wanted' || !port) return
    accessToken(Boolean(data.refused)).then(
      (token) => port.postMessage({ token }),
      () => port.postMessage({ token: null }),
    )
  })
}

let streaming: Promise<boolean> | null = null

/** Whether a worker that knows `drive-media/` is in charge of this page. */
async function canStream(): Promise<boolean> {
  if (IN_APP) return false
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return false
  let worker = navigator.serviceWorker.controller
  if (!worker) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
      ])
      worker = navigator.serviceWorker.controller ?? reg?.active ?? null
    } catch {
      worker = null
    }
  }
  if (!worker || !navigator.serviceWorker.controller) return false
  const activeWorker = navigator.serviceWorker.controller
  streaming ??= new Promise<boolean>((resolve) => {
    const channel = new MessageChannel()
    const timer = window.setTimeout(() => resolve(false), 1500)
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer)
      resolve(event.data === 'drive-media')
    }
    activeWorker.postMessage({ type: 'drive-ping' }, [channel.port2])
  }).then((answer) => {
    // A worker from an older build may be replaced by one that can; ask again next time.
    if (!answer) streaming = null
    return answer
  })
  return streaming
}

/** The address to play a file in Drive from, or null when it has to be fetched whole. */
export async function driveMediaUrl(file: { id: string; size: number; type: string }): Promise<string | null> {
  const query = new URLSearchParams({ size: String(file.size), type: file.type || 'application/octet-stream' })
  if (await canStream()) {
    return new URL(`drive-media/${encodeURIComponent(file.id)}?${query}`, document.baseURI).toString()
  }
  const isLocalServer =
    IN_APP ||
    (typeof window !== 'undefined' &&
      (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost'))
  if (isLocalServer) {
    try {
      await ready()
      const token = await accessToken(false)
      if (token) {
        query.set('token', token)
        return new URL(`drive-media/${encodeURIComponent(file.id)}?${query}`, document.baseURI).toString()
      }
    } catch {
      return null
    }
  }
  return null
}

/** The folder in Drive's own page, made if it is not there yet. */
export async function driveFolderUrl(key: DriveFolder = 'root'): Promise<string> {
  await ready()
  return `https://drive.google.com/drive/folders/${encodeURIComponent(await client.folder(key))}`
}

/* -------------------------------------------------------------------------- */
/* The dialog                                                                 */
/* -------------------------------------------------------------------------- */

export const OPEN_DRIVE_EVENT = 'sondra:google-drive'

export function openDriveDialog(): void {
  window.dispatchEvent(new Event(OPEN_DRIVE_EVENT))
}
