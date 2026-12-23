/**
 * Comick as a tracker for „Lesen“: the chapters one has finished in the
 * reader are reported to one's Comick library, one way (Sondra → Comick), the
 * way Mihon's own tracker does it.
 *
 * Nothing is built in: the OAuth client is one the person registers at
 * comick.dev themselves (a public client — Authorization Code with PKCE, no
 * secret anywhere), so no Comick account and no client id is tied to this
 * copy of Sondra. The sign-in is the website's way: a popup to Comick, back
 * to `public/comick.html`, the code swapped for tokens by this page.
 *
 * The endpoints and fields below are those of Mihon's merged Comick tracker
 * (mihonapp/mihon#4056); Comick's own developer pages refuse automated
 * reading, so this was NOT checked against Comick itself — see the guide in
 * the panel and `verify:comick`, which runs against a stand-in.
 *
 *   authorize / token   https://comick.dev/api/auth/oauth2/…
 *   library             https://api.comick.dev/integrations/v1/me/library/{hid}
 *   search              …/titles?q=…&media_type=manga&limit=20
 *
 * Tokens live in this browser's `localStorage`, like the AniList token.
 */

import { create } from 'zustand'

import { getLesen, setLesen } from './lesenStore'
import { chapterKey, chapterNumber, isFinished, markChapters, readStands, standKey, unreadCount, type ReadStand, type Series, readRemovedStands, saveStands, isBook } from './manga'
import { prefsOf, setSeriesPrefs, statusFor, type ReadStatus, type SeriesKind, useSeriesPrefs, reloadSeriesPrefs } from './mangaSeries'
import { onVaultOpen } from './vault'
import { useLesenSync } from './lesenSyncState'

export const COMICK = {
  authorize: 'https://comick.dev/api/auth/oauth2/authorize',
  token: 'https://comick.dev/api/auth/oauth2/token',
  api: 'https://api.comick.dev/integrations/v1',
  scope: 'library:read library:write offline_access',
}
/** The client id of Sondra's own app at Comick, from the build; a person may enter another. */
const BUILT_CLIENT: string = (import.meta.env.VITE_COMICK_CLIENT_ID || '').trim()
export const COMICK_BUILT_IN = BUILT_CLIENT !== ''
const CHANNEL = 'sondra-comick'
const SETTINGS_KEY = 'sondra:comick'
const LINKS_KEY = 'sondra:comick:links'
/** Comick allows 55 requests a minute; one every 1.2 s stays under it. */
export const pace = { gap: 1200 }

export type ComickCode = 'not-configured' | 'popup-blocked' | 'denied' | 'cancelled' | 'timeout' | 'scope' | 'blocked' | 'unauthorized' | 'rate' | 'missing' | 'failed'

export class ComickError extends Error {
  code: ComickCode
  detail: string
  constructor(code: ComickCode, detail = '') {
    super(code)
    this.code = code
    this.detail = detail
  }
}

export function comickProblem(error: unknown): string {
  const code = error instanceof ComickError ? error.code : 'failed'
  switch (code) {
    case 'not-configured':
      return 'Tragen Sie zuerst die Client-ID Ihrer Comick-App ein.'
    case 'popup-blocked':
      return 'Der Browser hat das Anmeldefenster von Comick blockiert. Erlauben Sie Pop-ups für diese Seite und versuchen Sie es noch einmal.'
    case 'denied':
      return 'Comick hat den Zugriff nicht erlaubt — die Anmeldung wurde abgelehnt.'
    case 'cancelled':
      return 'Anmeldung abgebrochen.'
    case 'timeout':
      return 'Von Comick kam keine Antwort. Wurde das Anmeldefenster geschlossen?'
    case 'scope':
      return 'Comick hat die Erlaubnis „Bibliothek ändern“ nicht erteilt. Sie ist nötig, um Gelesenes zu melden.'
    case 'blocked':
      return 'Comick lässt diese Seite nicht zu (der Browser blockiert die Anfrage). Prüfen Sie die Adresse der Weiterleitung in Ihrer Comick-App; Sondra kann hier nichts ändern.'
    case 'unauthorized':
      return 'Die Verbindung zu Comick besteht nicht mehr. Bitte neu verbinden.'
    case 'rate':
      return 'Comick bremst gerade (zu viele Anfragen). Versuchen Sie es in einer Minute noch einmal.'
    case 'missing':
      return 'Diesen Eintrag gibt es bei Comick nicht.'
    default:
      return `Comick hat abgelehnt${error instanceof ComickError && error.detail ? ` (${error.detail})` : ''}.`
  }
}

/* -- Settings and links ---------------------------------------------------------------------------- */

export interface ComickSettings {
  clientId: string
  access: string
  refresh: string
  /** When the access token ends, ms. */
  expiresAt: number
  user: string
  /** Every chapter finished in the reader is reported by itself. */
  auto: boolean
  /** Where a series stands and its stars go along (for a linked series). */
  meta: boolean
  /** The library is matched to Comick titles and entered there, by itself. */
  autoAdd: boolean
  /** What Comick holds as read is taken over here — forward only. */
  pull: boolean
}

export interface ComickLink {
  hid: string
  title: string
  /** The highest chapter reported from here, so the same one is not sent again. */
  reported?: number
  /** When what Comick holds as read was last taken over. */
  pulledAt?: number
  /** 1.3.10: when it was chosen, or taken off by hand (then `hid` is empty) — the later choice holds on every device. */
  at?: number
  /** The state and stars last sent, and when: one device sends them, the others need not. */
  meta?: string
  metaAt?: number
}

const EMPTY: ComickSettings = { clientId: '', access: '', refresh: '', expiresAt: 0, user: '', auto: true, meta: true, autoAdd: true, pull: true }

function read<T>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
    return value ?? fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Not kept beyond this visit.
  }
}

/** The library being matched to Comick, by itself, in the background. */
export interface ComickSync {
  running: boolean
  done: number
  total: number
  /** Series that went into the Comick library new, in this run. */
  added: number
  /** Series that had no title of exactly that name at Comick: left for the person to link. */
  unmatched: string[]
  /** Chapters taken over from Comick, in this run. */
  pulled: number
}
const IDLE_SYNC: ComickSync = { running: false, done: 0, total: 0, added: 0, unmatched: [], pulled: 0 }

interface ComickState {
  settings: ComickSettings
  links: Record<string, ComickLink>
  signingIn: boolean
  /** Signed in at another browser: Sondra waits for the code that page shows. */
  awaitingCode: boolean
  problem: string | null
  sync: ComickSync
}

export const useComick = create<ComickState>(() => ({
  settings: { ...EMPTY, ...read<Partial<ComickSettings>>(SETTINGS_KEY, {}) },
  links: (() => {
    try {
      return (JSON.parse(getLesen(LINKS_KEY) ?? 'null') as Record<string, ComickLink> | null) ?? {}
    } catch {
      return {}
    }
  })(),
  signingIn: false,
  awaitingCode: false,
  problem: null,
  sync: IDLE_SYNC,
}))
const state = () => useComick.getState()

function saveSettings(patch: Partial<ComickSettings>) {
  const settings = { ...state().settings, ...patch }
  useComick.setState({ settings })
  write(SETTINGS_KEY, settings)
}
function saveLinks(links: Record<string, ComickLink>) {
  useComick.setState({ links })
  // Kept apart from the tokens: the links are the person's choices, and may be kept beyond localStorage (`lesenStore`).
  setLesen(LINKS_KEY, JSON.stringify(links))
}
/** After `hydrateLesen` found the links newer elsewhere. */
export function reloadComickLinks() {
  try {
    useComick.setState({ links: (JSON.parse(getLesen(LINKS_KEY) ?? 'null') as Record<string, ComickLink> | null) ?? {} })
  } catch {
    // Stays as it is.
  }
}

onVaultOpen(() => {
  useComick.setState({ settings: { ...EMPTY, ...read<Partial<ComickSettings>>(SETTINGS_KEY, {}) } })
  reloadComickLinks()
})

export const comickConnected = (settings: ComickSettings = state().settings) => Boolean(settings.refresh || settings.access)
export const setComickClientId = (id: string) => saveSettings({ clientId: id.trim() })
export const setComickAuto = (auto: boolean) => saveSettings({ auto })
export const setComickMeta = (meta: boolean) => saveSettings({ meta })
export const setComickAutoAdd = (autoAdd: boolean) => saveSettings({ autoAdd })
export const setComickPull = (pull: boolean) => saveSettings({ pull })
/** The client in use: the person's own, else Sondra's. */
export const comickClientId = (settings: ComickSettings = state().settings) => settings.clientId || BUILT_CLIENT
/** Where Comick's app is told to send people back to: the website's page, which the app's own window catches. */
const SITE_REDIRECT = 'https://sondra.lizge.ch/comick.html'
type AppDoor = (action: 'signin' | 'fetch' | 'cancel' | 'browser', ...args: unknown[]) => Promise<unknown>
/** The app's door to Comick (the Windows app); the test seam stands in for it. */
const appDoor = (): AppDoor | null => {
  if (typeof window === 'undefined') return null
  return (window.sondraApp?.comick as AppDoor | undefined) ?? (globalThis as { __sondraComickTest?: AppDoor }).__sondraComickTest ?? null
}
/** Sign-in and requests go through the app where there is one: its page is not an origin Comick knows. */
export const comickInApp = () => appDoor() !== null
export const comickRedirectUri = (): string => (appDoor() ? SITE_REDIRECT : typeof document === 'undefined' ? '' : new URL('comick.html', document.baseURI).toString())

/** `fetch`, or the app's request to Comick where there is an app; the answer is a `Response` either way. */
async function comickFetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Response> {
  const door = appDoor()
  if (!door) return fetch(url, init)
  const answer = (await door('fetch', { url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body })) as { status?: number; text?: string; error?: string } | null
  if (!answer || typeof answer.status !== 'number') throw new Error(answer?.error === 'network' ? 'keine Verbindung zu Comick' : 'keine Antwort der App')
  return new Response(answer.status === 204 || answer.status === 205 ? null : (answer.text ?? ''), { status: answer.status })
}

/** Titles compare without case, accents and punctuation, as the reader's places do. */
export const linkKey = (title: string) => chapterKey(title, '').replace(/\|$/, '')
export const comickLinkOf = (title: string): ComickLink | null => {
  const link = state().links[linkKey(title)]
  return link?.hid ? link : null
}
/** Taken off by hand: not matched again by itself. */
const takenOff = (title: string) => state().links[linkKey(title)]?.hid === ''

export function linkComick(title: string, hit: { hid: string; title: string }) {
  saveLinks({ ...state().links, [linkKey(title)]: { hid: hit.hid, title: hit.title, at: Date.now() } })
}
export function unlinkComick(title: string) {
  if (!comickLinkOf(title)) return
  // Kept as a mark: without it the next round with the shared database would bring the link back.
  saveLinks({ ...state().links, [linkKey(title)]: { hid: '', title: '', at: Date.now() } })
}

/* -- Sign-in --------------------------------------------------------------------------------------- */

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const random = (n: number) => base64url(crypto.getRandomValues(new Uint8Array(n)))

interface TokenBody {
  access_token?: string
  refresh_token?: string
  expires_at?: number
  scope?: string
  error?: string
  error_description?: string
}

async function tokenRequest(fields: Record<string, string>): Promise<TokenBody> {
  let response: Response
  try {
    response = await comickFetch(COMICK.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() })
  } catch (error) {
    // A browser refusing the request across origins looks like this.
    throw new ComickError('blocked', String((error as Error)?.message ?? error))
  }
  const body = (await response.json().catch(() => ({}))) as TokenBody
  if (!response.ok) {
    if (body.error === 'invalid_grant') throw new ComickError('unauthorized')
    throw new ComickError('failed', body.error_description || body.error || `HTTP ${response.status}`)
  }
  return body
}

function takeTokens(body: TokenBody, previousRefresh = '') {
  if (!body.access_token) throw new ComickError('failed', 'kein Token')
  if (typeof body.scope === 'string' && !body.scope.split(/\s+/).includes('library:write')) throw new ComickError('scope')
  saveSettings({
    access: body.access_token,
    refresh: body.refresh_token || previousRefresh,
    expiresAt: (Number(body.expires_at) || Date.now() / 1000 + 3600) * 1000,
  })
}

let cancelSignIn: (() => void) | null = null

/** The popup the website opens, and the code it sends back over a BroadcastChannel (`public/comick.html`). */
function signInInPopup(address: string, stateId: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const channel = new BroadcastChannel(CHANNEL)
    const timer = window.setTimeout(() => finish(new ComickError('timeout')), 5 * 60_000)
    const finish = (error: ComickError | null, value = '') => {
      window.clearTimeout(timer)
      channel.close()
      cancelSignIn = null
      if (error) reject(error)
      else resolve(value)
    }
    cancelSignIn = () => finish(new ComickError('cancelled'))
    channel.onmessage = (event: MessageEvent) => {
      const data = event.data as { state?: string; code?: string; error?: string } | null
      if (!data || data.state !== stateId) return
      if (data.error) finish(new ComickError(data.error === 'access_denied' ? 'denied' : 'failed', data.error))
      else if (data.code) finish(null, data.code)
    }
    if (!window.open(address, 'sondra-comick', 'popup,width=520,height=720')) finish(new ComickError('popup-blocked'))
  })
}

/** The app's own window: it answers with the code, read from the redirect it caught. */
async function signInInApp(door: AppDoor, address: string, redirect: string, stateId: string): Promise<string> {
  cancelSignIn = () => void door('cancel').catch(() => undefined)
  try {
    const answer = (await door('signin', { url: address, redirect })) as { code?: string; state?: string; error?: string; cancelled?: boolean } | null
    if (answer?.cancelled) throw new ComickError('cancelled')
    if (!answer || answer.error === 'invalid' || answer.error === 'unknown') throw new ComickError('failed', 'die App kennt die Anmeldung nicht')
    if (answer.error === 'busy') throw new ComickError('failed', 'das Anmeldefenster ist schon offen')
    if (answer.state !== stateId) throw new ComickError('failed', 'falsche Antwort')
    if (answer.error) throw new ComickError(answer.error === 'access_denied' ? 'denied' : 'failed', answer.error)
    if (!answer.code) throw new ComickError('failed', 'kein Code')
    return answer.code
  } finally {
    cancelSignIn = null
  }
}

/** One sign-in being set up: what Comick will be asked, and what is needed to finish it. */
interface Attempt {
  clientId: string
  redirect: string
  verifier: string
  stateId: string
  address: string
}

/** PKCE, no secret: the address to open at Comick, and the verifier that goes with it. `copy` marks the state of a code to be pasted. */
async function prepareSignIn(copy = false): Promise<Attempt | null> {
  const clientId = comickClientId()
  if (!clientId) {
    useComick.setState({ problem: comickProblem(new ComickError('not-configured')) })
    return null
  }
  const redirect = comickRedirectUri()
  const verifier = random(48)
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  const stateId = `comick.${copy ? 'copy.' : ''}${random(16)}`
  const url = new URL(COMICK.authorize)
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirect,
    scope: COMICK.scope,
    resource: COMICK.api,
    state: stateId,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString()
  return { clientId, redirect, verifier, stateId, address: url.toString() }
}

/** Code for tokens, then who it is — the end of every way of signing in. */
async function finishSignIn(attempt: Attempt, code: string): Promise<void> {
  takeTokens(await tokenRequest({ grant_type: 'authorization_code', client_id: attempt.clientId, code, redirect_uri: attempt.redirect, code_verifier: attempt.verifier, resource: COMICK.api }))
  try {
    const me = (await api<{ data?: { username?: string }; username?: string }>('/me')) ?? {}
    saveSettings({ user: me.data?.username ?? me.username ?? '' })
  } catch {
    // The name is only for show.
  }
}

/** Connects: a popup to Comick (a click: it has to open within it), PKCE, no secret — in the app, a window of its own. */
export async function connectComick(): Promise<boolean> {
  const attempt = await prepareSignIn()
  if (!attempt) return false
  useComick.setState({ signingIn: true, problem: null })
  try {
    const door = appDoor()
    const code = door ? await signInInApp(door, attempt.address, attempt.redirect, attempt.stateId) : await signInInPopup(attempt.address, attempt.stateId)
    await finishSignIn(attempt, code)
    return true
  } catch (error) {
    if (!(error instanceof ComickError && error.code === 'cancelled')) useComick.setState({ problem: comickProblem(error) })
    return false
  } finally {
    useComick.setState({ signingIn: false })
  }
}

/* -- Signing in at another browser: the code is carried over by hand ---------------------------------------------- */

const PENDING_KEY = 'sondra:comick:anmeldung'
let browserAttempt: Attempt | null = null

function rememberAttempt(attempt: Attempt | null) {
  browserAttempt = attempt
  try {
    if (attempt) sessionStorage.setItem(PENDING_KEY, JSON.stringify(attempt))
    else sessionStorage.removeItem(PENDING_KEY)
  } catch {
    // Kept in memory only.
  }
}
function recallAttempt(): Attempt | null {
  if (browserAttempt) return browserAttempt
  try {
    const stored = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as Attempt | null
    if (stored?.verifier && stored.stateId) browserAttempt = stored
  } catch {
    // Nothing kept.
  }
  return browserAttempt
}

/**
 * Opens Comick in the system's browser — where a Google or Discord sign-in is
 * allowed, which a window inside the app is not — and waits for the code the
 * website's page shows afterwards (`public/comick.html`, a state marked
 * `comick.copy.`). The Android app has no other way: a popup there goes to the
 * browser, and nothing comes back by itself.
 */
export async function startComickInBrowser(): Promise<boolean> {
  const attempt = await prepareSignIn(true)
  if (!attempt) return false
  rememberAttempt(attempt)
  useComick.setState({ awaitingCode: true, problem: null })
  const door = appDoor()
  try {
    if (door) await door('browser', { url: attempt.address })
    else if (!window.open(attempt.address, '_blank')) throw new ComickError('popup-blocked')
    return true
  } catch (error) {
    rememberAttempt(null)
    useComick.setState({ awaitingCode: false, problem: comickProblem(error) })
    return false
  }
}

/** What was pasted: the code itself, or the whole address of the page that showed it. */
export function codeFromPasted(text: string): { code: string; state: string } | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    const code = url.searchParams.get('code')
    return code ? { code, state: url.searchParams.get('state') ?? '' } : null
  } catch {
    return /^[\w\-.~%]{8,}$/.test(trimmed) ? { code: trimmed, state: '' } : null
  }
}

/** The pasted code, exchanged as the other sign-ins do theirs. */
export async function finishComickInBrowser(pasted: string): Promise<boolean> {
  const attempt = recallAttempt()
  const got = codeFromPasted(pasted)
  if (!attempt) {
    useComick.setState({ awaitingCode: false, problem: 'Die Anmeldung wurde nicht in dieser Sitzung begonnen. Bitte noch einmal von vorn.' })
    return false
  }
  if (!got) {
    useComick.setState({ problem: 'Das sieht nicht nach dem Code von Comick aus. Kopieren Sie ihn von der Seite, die sich nach der Anmeldung geöffnet hat.' })
    return false
  }
  if (got.state && got.state !== attempt.stateId) {
    useComick.setState({ problem: 'Dieser Code gehört zu einer anderen Anmeldung. Bitte beginnen Sie noch einmal.' })
    return false
  }
  useComick.setState({ signingIn: true, problem: null })
  try {
    await finishSignIn(attempt, got.code)
    rememberAttempt(null)
    useComick.setState({ awaitingCode: false })
    return true
  } catch (error) {
    // A code is used once: another has to be asked for.
    rememberAttempt(null)
    useComick.setState({ awaitingCode: false, problem: comickProblem(error) })
    return false
  } finally {
    useComick.setState({ signingIn: false })
  }
}

export function cancelComickInBrowser() {
  rememberAttempt(null)
  useComick.setState({ awaitingCode: false, problem: null })
}

export const cancelComickSignIn = () => cancelSignIn?.()

export function disconnectComick() {
  saveSettings({ access: '', refresh: '', expiresAt: 0, user: '' })
  useComick.setState({ problem: null })
}

/* -- Requests -------------------------------------------------------------------------------------- */

let lastCall = 0
let chain: Promise<unknown> = Promise.resolve()
/** One request at a time, a gap apart: Comick's limit is per minute. */
function paced<T>(job: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = lastCall + pace.gap - Date.now()
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    lastCall = Date.now()
    return job()
  })
  chain = run.catch(() => undefined)
  return run
}

async function freshToken(force = false): Promise<string> {
  const { access, refresh, expiresAt } = state().settings
  const clientId = comickClientId()
  if (!access && !refresh) throw new ComickError('unauthorized')
  if (!force && access && expiresAt - 60_000 > Date.now()) return access
  if (!refresh) throw new ComickError('unauthorized')
  try {
    takeTokens(await tokenRequest({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refresh, resource: COMICK.api }), refresh)
  } catch (error) {
    if (error instanceof ComickError && error.code === 'unauthorized') {
      disconnectComick()
    }
    throw error
  }
  return state().settings.access
}

/** A request to the library API; JSON back, `null` for a 404. */
async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T | null> {
  const send = async (token: string) => {
    try {
      return await comickFetch(`${COMICK.api}${path}`, {
        method: init.method ?? 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      })
    } catch (error) {
      throw new ComickError('blocked', String((error as Error)?.message ?? error))
    }
  }
  return paced(async () => {
    let response = await send(await freshToken())
    if (response.status === 401) response = await send(await freshToken(true))
    if (response.status === 404) return null
    if (response.status === 429) throw new ComickError('rate')
    if (!response.ok) {
      let detail = `HTTP ${response.status}`
      try {
        const body = (await response.json()) as { error?: string; message?: string }
        detail = `${detail} ${body.error ?? body.message ?? ''}`.trim()
      } catch {
        // No body.
      }
      throw new ComickError(response.status === 401 ? 'unauthorized' : 'failed', detail)
    }
    return (response.status === 204 ? ({} as T) : ((await response.json().catch(() => ({}))) as T)) ?? null
  })
}

export interface ComickHit {
  hid: string
  title: string
  year: number | null
  country: string | null
  cover: string | null
}

/** Titles by name (Comick refuses more than 100 characters). */
export async function searchComick(query: string): Promise<ComickHit[]> {
  const q = query.trim().slice(0, 100)
  if (!q) return []
  const body = await api<{ data?: { hid: string; title: string; year?: number | null; country?: string | null; cover_url?: string | null }[] }>(`/titles?${new URLSearchParams({ q, media_type: 'manga', limit: '20' })}`)
  return (body?.data ?? []).map((item) => ({ hid: item.hid, title: item.title, year: item.year ?? null, country: item.country ?? null, cover: item.cover_url ?? null }))
}

/** Comick's reading statuses. */
export const STATUS = { reading: 1, completed: 2, onHold: 3, dropped: 4, plan: 5 } as const

interface Entry {
  hid?: string
  status?: number
  progress?: { number?: string | number | null } | null
}

/** What Comick calls the stands a person sets (Mihon's mapping: Plan to read for „Später“). */
export const COMICK_STATUS: Record<ReadStatus, number> = { reading: STATUS.reading, later: STATUS.plan, paused: STATUS.onHold, done: STATUS.completed, dropped: STATUS.dropped }

/** One to five stars as Comick's ten-point score. */
export const comickRating = (stars: number | undefined) => (stars && stars >= 1 && stars <= 5 ? Math.round(stars) * 2 : undefined)

/** What goes along with the progress: where the series stands and its stars. */
export interface ComickMeta {
  status: number
  rating?: number
}

/** The stand and the stars of a series as Comick will have them — the person's own, else what the reading says. */
export function comickMeta(series: Pick<Series, 'title' | 'chapters'>, stands: Record<string, ReadStand>): ComickMeta {
  const prefs = prefsOf(series.title)
  const unread = unreadCount(series, stands)
  const begun = series.chapters.some((chapter) => stands[standKey(series.title, chapter.title)])
  return { status: COMICK_STATUS[statusFor(prefs, unread, series.chapters.length, begun)], rating: comickRating(prefs.rating) }
}

/**
 * Reports `chapter` as read for `hid`: a new entry when the title is not in
 * the library, else the progress moved forward — never back. With `meta`
 * the entry takes the person's stand and stars; without it a title stays as
 * Comick has it (completed stays completed, anything else is „reading“).
 */
export async function reportProgress(hid: string, chapter: number, meta?: ComickMeta): Promise<'added' | 'updated' | 'already'> {
  const path = `/me/library/${encodeURIComponent(hid)}`
  const have = await api<{ data?: Entry }>(path)
  const entry = have?.data
  if (!entry) {
    await api(path, { method: 'PUT', body: { status: meta?.status ?? STATUS.reading, progress: chapter > 0 ? { number: Math.floor(chapter) } : null } })
    if (meta?.rating) await api(path, { method: 'PATCH', body: { rating: meta.rating } })
    return 'added'
  }
  if (Number(entry.progress?.number ?? 0) >= chapter) {
    // Nothing to move, but a changed stand or score may still be due.
    if (meta && (entry.status !== meta.status || (meta.rating && (entry as { rating?: number }).rating !== meta.rating))) {
      await api(path, { method: 'PATCH', body: { status: meta.status, ...(meta.rating ? { rating: meta.rating } : {}) } })
    }
    return 'already'
  }
  const status = meta?.status ?? (entry.status === STATUS.completed ? STATUS.completed : STATUS.reading)
  await api(path, { method: 'PATCH', body: { status, progress: { number: String(chapter) }, ...(meta?.rating ? { rating: meta.rating } : {}) } })
  return 'updated'
}

/**
 * The stand and the stars alone, for a linked series: after the person
 * changed either. Made once their last change has rested, so a row of clicks
 * on the stars is one request.
 */
const pushing = new Map<string, number>()
export function pushComickMeta(series: Pick<Series, 'title' | 'chapters'>, stands: Record<string, ReadStand>): void {
  const { settings } = state()
  const link = comickLinkOf(series.title)
  if (!settings.meta || !comickConnected(settings) || !link) return
  const key = linkKey(series.title)
  window.clearTimeout(pushing.get(key))
  pushing.set(
    key,
    window.setTimeout(async () => {
      pushing.delete(key)
      const meta = comickMeta(series, stands)
      const prefs = prefsOf(series.title)
      try {
        const path = `/me/library/${encodeURIComponent(link.hid)}`
        const have = await api<{ data?: Entry }>(path)
        if (!have?.data) await api(path, { method: 'PUT', body: { status: meta.status, progress: null } })
        else await api(path, { method: 'PATCH', body: { status: meta.status, ...(meta.rating ? { rating: meta.rating } : {}) } })
        if (!have?.data && meta.rating) await api(path, { method: 'PATCH', body: { rating: meta.rating } })
        noteLink(key, link.hid, { meta: metaMark(prefs), metaAt: Date.now() })
      } catch (error) {
        useComick.setState({ problem: comickProblem(error) })
      }
    }, pace.gap === 0 ? 0 : 1500),
  )
}

/* -- The library, matched to Comick by itself ------------------------------------------------------------ */

const MISSES_KEY = 'sondra:comick:ohne'
/** A series that found no title is not asked about again for a week — unless the person asks. */
const MISS_DAYS = 7

/**
 * The Comick title for a series: only one of exactly that name counts (case,
 * accents and punctuation aside; where Comick has several, the country of its
 * kind first). A near match would put the wrong title in someone's list.
 */
export function pickHit(name: string, hits: ComickHit[], kind?: SeriesKind): ComickHit | null {
  const want = linkKey(name)
  const same = hits.filter((hit) => linkKey(hit.title) === want)
  if (same.length === 0) return null
  const country = kind === 'manhwa' ? 'kr' : kind === 'manga' ? 'jp' : undefined
  return same.find((hit) => country && hit.country === country) ?? same[0]
}

/** Looks the series up at Comick and links it if exactly one name fits; answers whether it did. */
export async function matchSeries(series: Pick<Series, 'title'>): Promise<boolean> {
  const prefs = prefsOf(series.title)
  const names = [...new Set([prefs.name?.trim(), series.title].filter((name): name is string => Boolean(name)))]
  for (const name of names) {
    const hit = pickHit(name, await searchComick(name), prefs.kind)
    if (hit) {
      linkComick(series.title, hit)
      return true
    }
  }
  return false
}

const readMisses = (): Record<string, number> => read<Record<string, number>>(MISSES_KEY, {})
const writeMisses = (misses: Record<string, number>) => write(MISSES_KEY, misses)

let stopSync = false
export const cancelComickSync = () => {
  stopSync = true
}

/** Hours between two takings-over from Comick for one series; asking costs a request each. */
const PULL_HOURS = 6

/**
 * What Comick holds for a linked series, taken over here: the chapters up to
 * the one it has as read are marked read (forward only — nothing is ever
 * marked unread, and a chapter without a number is left alone), and the stars
 * if none are set here. The stand is not taken: what Comick shows is mostly
 * what Sondra sent it, and a stand set here would freeze. Stars and marks are
 * written directly, not through the screen's handlers, so nothing is sent back.
 * Answers how many chapters were newly marked.
 */
export async function pullProgress(series: Pick<Series, 'title' | 'chapters'>): Promise<number> {
  const link = comickLinkOf(series.title)
  if (!link || isBook(series)) return 0
  const body = await api<{ data?: Entry & { rating?: number | null } }>(`/me/library/${encodeURIComponent(link.hid)}`)
  const entry = body?.data
  const remote = Number(entry?.progress?.number ?? 0)
  const current = comickLinkOf(series.title)
  // What Comick holds is by definition already there: not sent back.
  if (current) saveLinks({ ...state().links, [linkKey(series.title)]: { ...current, pulledAt: Date.now(), reported: Number.isFinite(remote) ? Math.max(current.reported ?? 0, remote) : current.reported } })
  if (!entry) return 0
  let marked = 0
  if (Number.isFinite(remote) && remote > 0) {
    // The shared database comes first (1.3.10): what was made unread there stays unread, and a chapter only Comick
    // knows is noted with the oldest stamp, so a real place from any other device wins over it in the next round.
    const stands = readStands()
    const removed = readRemovedStands()
    const todo = series.chapters.filter((chapter) => {
      const number = chapterNumber(chapter.title)
      const key = standKey(series.title, chapter.title)
      return number !== null && number <= remote && !isFinished(stands[key]) && removed[key] === undefined
    })
    if (todo.length > 0) {
      const begun = todo.filter((chapter) => stands[standKey(series.title, chapter.title)])
      if (begun.length > 0) markChapters(series, begun, true)
      saveStands(Object.fromEntries(todo.filter((chapter) => !begun.includes(chapter)).map((chapter) => [standKey(series.title, chapter.title), { page: 0, total: 1, at: 1, mt: 1 }])))
      marked = todo.length
    }
  }
  const stars = typeof entry.rating === 'number' && entry.rating > 0 ? Math.max(1, Math.min(5, Math.round(entry.rating / 2))) : 0
  if (stars && !prefsOf(series.title).rating) setSeriesPrefs(series.title, { rating: stars })
  return marked
}

/**
 * Matches every series of the library to a Comick title and enters what is not
 * there yet — the stand, the stars, the chapters read — so that signing in is
 * all it takes. One series at a time, a few requests each (Comick allows 55 a
 * minute), in the background; a series that is linked and has read nothing new
 * costs nothing. `force` asks again about series that found no title.
 */
export async function syncComickLibrary(shelf: Pick<Series, 'title' | 'chapters'>[], stands: Record<string, ReadStand>, { force = false }: { force?: boolean } = {}): Promise<void> {
  const { settings, sync } = state()
  if (sync.running || !comickConnected(settings) || (!settings.autoAdd && !force)) return
  const misses = readMisses()
  const pullDue = (link: ComickLink) => settings.pull && (force || Date.now() - (link.pulledAt ?? 0) > PULL_HOURS * 3_600_000)
  const due = (one: Pick<Series, 'title' | 'chapters'>) => {
    const link = comickLinkOf(one.title)
    if (link) return (lastFinished(one, stands) ?? 0) > (link.reported ?? 0) || pullDue(link)
    if (takenOff(one.title)) return false
    return force || Date.now() - (misses[linkKey(one.title)] ?? 0) > MISS_DAYS * 86_400_000
  }
  // Comick keeps comics; a novel of the same name is another work (1.3.10).
  const queue = shelf.filter((one) => !isBook(one) && due(one))
  if (queue.length === 0) return
  stopSync = false
  useComick.setState({ sync: { running: true, done: 0, total: queue.length, added: 0, unmatched: [], pulled: 0 }, problem: null })
  let added = 0
  let pulled = 0
  const unmatched: string[] = []
  let done = 0
  try {
    for (const one of queue) {
      if (stopSync) break
      let link = comickLinkOf(one.title)
      const hadLink = link !== null
      if (!link) {
        if (await matchSeries(one)) link = comickLinkOf(one.title)
        else {
          misses[linkKey(one.title)] = Date.now()
          unmatched.push(one.title)
        }
      }
      if (link) {
        // What Comick already has comes first, so the push below never starts from an older place.
        let live = stands
        if (settings.pull && (force || Date.now() - (link.pulledAt ?? 0) > PULL_HOURS * 3_600_000)) {
          const marked = await pullProgress(one)
          pulled += marked
          if (marked > 0) live = { ...stands, ...readStands() }
        }
        const number = lastFinished(one, live) ?? 0
        const current = comickLinkOf(one.title)
        if (!hadLink || number > (current?.reported ?? 0)) {
          const result = await reportProgress(link.hid, number, state().settings.meta ? comickMeta(one, live) : undefined)
          if (result === 'added') added += 1
          const after = comickLinkOf(one.title)
          if (after) saveLinks({ ...state().links, [linkKey(one.title)]: { ...after, reported: Math.max(after.reported ?? 0, number) } })
        }
      }
      done += 1
      useComick.setState({ sync: { running: true, done, total: queue.length, added, unmatched: [...unmatched], pulled } })
    }
  } catch (error) {
    // A refused sign-in, a limit, a blocked request: stop, and say so; what was done stays done.
    useComick.setState({ problem: comickProblem(error) })
  } finally {
    writeMisses(misses)
    useComick.setState({ sync: { running: false, done, total: queue.length, added, unmatched, pulled } })
  }
}

/* -- From the reader ------------------------------------------------------------------------------- */

/** The highest chapter number among the finished chapters of a series, or null. */
export function lastFinished(series: Pick<Series, 'title' | 'chapters'>, stands: Record<string, ReadStand>): number | null {
  let best: number | null = null
  for (const chapter of series.chapters) {
    if (!isFinished(stands[standKey(series.title, chapter.title)])) continue
    const number = chapterNumber(chapter.title)
    if (number !== null && (best === null || number > best)) best = number
  }
  return best
}

/** Sends the series' progress now (the button); the answer says what happened. */
export async function syncSeries(series: Pick<Series, 'title' | 'chapters'>, stands: Record<string, ReadStand>): Promise<'added' | 'updated' | 'already' | 'nothing' | 'unlinked'> {
  const link = comickLinkOf(series.title)
  if (!link) return 'unlinked'
  const number = lastFinished(series, stands)
  if (number === null) return 'nothing'
  const result = await reportProgress(link.hid, number, state().settings.meta ? comickMeta(series, stands) : undefined)
  saveLinks({ ...state().links, [linkKey(series.title)]: { ...link, reported: Math.max(link.reported ?? 0, number) } })
  return result
}

/**
 * Enters a linked series in the person's Comick library right away — as
 * Mihon does when a title is picked for tracking — with the stand, the stars
 * and the last finished chapter it has now. Nothing read yet is a title with
 * no progress.
 */
export async function trackSeries(series: Pick<Series, 'title' | 'chapters'>, stands: Record<string, ReadStand>): Promise<'added' | 'updated' | 'already' | 'unlinked'> {
  const link = comickLinkOf(series.title)
  if (!link) return 'unlinked'
  const number = lastFinished(series, stands)
  const result = await reportProgress(link.hid, number ?? 0, state().settings.meta ? comickMeta(series, stands) : undefined)
  if (number !== null) saveLinks({ ...state().links, [linkKey(series.title)]: { ...link, reported: Math.max(link.reported ?? 0, number) } })
  return result
}

/**
 * A chapter was finished in the reader: reported when Comick is connected,
 * the series is linked and automatic reporting is on. Quiet on failure — a
 * reader is no place for a tracker's errors; the series page shows them.
 */
export async function reportFinished(seriesTitle: string, chapterTitle: string, series?: Pick<Series, 'title' | 'chapters'>, stands?: Record<string, ReadStand>): Promise<void> {
  const { settings } = state()
  if (!settings.auto || !comickConnected(settings)) return
  let link = comickLinkOf(seriesTitle)
  const number = chapterNumber(chapterTitle)
  if (number === null) return
  try {
    // A series not linked yet is looked up now, once, when the library is to be entered by itself.
    if (!link && !takenOff(seriesTitle) && settings.autoAdd && series && !(readMisses()[linkKey(seriesTitle)] > Date.now() - MISS_DAYS * 86_400_000)) {
      if (await matchSeries(series)) link = comickLinkOf(seriesTitle)
      else writeMisses({ ...readMisses(), [linkKey(seriesTitle)]: Date.now() })
    }
    if (!link || number <= (link.reported ?? 0)) return
    await reportProgress(link.hid, number, settings.meta && series && stands ? comickMeta(series, stands) : undefined)
    const current = comickLinkOf(seriesTitle)
    if (current) saveLinks({ ...state().links, [linkKey(seriesTitle)]: { ...current, reported: Math.max(current.reported ?? 0, number) } })
  } catch (error) {
    useComick.setState({ problem: comickProblem(error) })
  }
}

/* -- From the shared database ------------------------------------------------------------------------- */

/** Notes something about a link, unless it was changed to another title meanwhile. */
function noteLink(key: string, hid: string, patch: Partial<ComickLink>): void {
  const now = state().links[key]
  if (now?.hid === hid) saveLinks({ ...state().links, [key]: { ...now, ...patch } })
}
const metaMark = (prefs: { status?: ReadStatus; rating?: number }) => `${prefs.status ?? ''}/${prefs.rating ?? ''}`

let reporting = false
/**
 * What the shared SQLite file holds goes to Comick from any device signed in there (1.3.10): chapters read, state and
 * stars set on a device without Comick reach it as soon as this one has done its round — no folder has to be open,
 * the stands themselves say how far each linked series is. Only forward, only what no device sent yet (`reported`,
 * `meta` travel with the link). Answers how many series were sent.
 */
export async function reportFromDatabase(): Promise<number> {
  const { settings, sync } = state()
  if (reporting || sync.running || !comickConnected(settings) || !settings.auto) return 0
  reporting = true
  let sent = 0
  // A round writes what is kept, not what this page still holds of it: read both as they are now.
  reloadComickLinks()
  reloadSeriesPrefs()
  try {
    const furthest = new Map<string, number>()
    for (const [key, stand] of Object.entries(readStands())) {
      // The stands of a profile with its own progress (`@…@`) are not the person's place at Comick.
      if (key.startsWith('@') || !isFinished(stand)) continue
      const cut = key.indexOf('|')
      const number = chapterNumber(key.slice(cut + 1))
      if (cut < 0 || number === null) continue
      const series = key.slice(0, cut)
      if (number > (furthest.get(series) ?? 0)) furthest.set(series, number)
    }
    const map = useSeriesPrefs.getState().map
    const unmarked: Record<string, ComickLink> = {}
    for (const [key, link] of Object.entries(state().links)) {
      if (!link.hid) continue
      const number = furthest.get(key) ?? 0
      const prefs = map[key] ?? {}
      const mark = metaMark(prefs)
      const newer = number > (link.reported ?? 0)
      // A link from before 1.3.10 has no mark: its state was sent when it was set; only what changes now goes.
      const changed = settings.meta && link.meta !== undefined && link.meta !== mark && mark !== '/'
      if (!newer && !changed) {
        if (link.meta === undefined) unmarked[key] = { ...link, meta: mark, metaAt: 1 }
        continue
      }
      const rating = comickRating(prefs.rating)
      if (newer) await reportProgress(link.hid, number, settings.meta && prefs.status ? { status: COMICK_STATUS[prefs.status], rating } : undefined)
      if (changed && (!newer || !prefs.status)) {
        const body = { ...(prefs.status ? { status: COMICK_STATUS[prefs.status] } : {}), ...(rating ? { rating } : {}) }
        await api(`/me/library/${encodeURIComponent(link.hid)}`, { method: 'PATCH', body })
      }
      noteLink(key, link.hid, { ...(newer ? { reported: number } : {}), meta: mark, metaAt: Date.now() })
      sent += 1
    }
    if (Object.keys(unmarked).length > 0) {
      const links = { ...state().links }
      for (const [key, link] of Object.entries(unmarked)) if (links[key]?.hid === link.hid && links[key].meta === undefined) links[key] = { ...links[key], meta: link.meta, metaAt: 1 }
      saveLinks(links)
    }
  } catch (error) {
    useComick.setState({ problem: comickProblem(error) })
  } finally {
    reporting = false
  }
  return sent
}

let watchingDatabase = false
/** After every round with the shared database (and once now): what it brought goes on to Comick. */
export function watchComickDatabase(): void {
  if (watchingDatabase || typeof window === 'undefined') return
  watchingDatabase = true
  const run = () => comickConnected() && void reportFromDatabase()
  useLesenSync.subscribe((now, before) => {
    if (now.at !== before.at && !now.running) run()
  })
  // The round of the start may be over already, or there is none (no Drive): what lies here goes too.
  window.setTimeout(() => !useLesenSync.getState().running && run(), 4000)
}
