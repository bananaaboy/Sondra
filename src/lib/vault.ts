/**
 * The PIN (1.2.21: „einen PIN-Schutz einrichten, damit die Daten für Merkliste, Lesen und so geladen werden dürfen …
 * lokales Passwort, sicher, nicht einfach so lesbar und umgehbar … serverless“).
 *
 * Not a question in front of plain data: what it guards lies **encrypted** on the device. A random data key (32 bytes)
 * seals every guarded value with XChaCha20-Poly1305 (`@noble/ciphers`, synchronous, so `localStorage` keeps its
 * synchronous answers); the data key itself lies only wrapped — AES-GCM under a key derived from the PIN with
 * PBKDF2-SHA-256 (600 000 rounds, a salt of its own). Neither the PIN nor either key is ever written down; the data
 * key lives in this page's memory from the unlocking until the page goes. Without the PIN the values are noise, and
 * the page does not load the rest of Sondra before it is given (`main.tsx`).
 *
 * What is guarded: `localStorage` keys of the Merkliste, „Lesen“, Comick, the calendar, the player's places, what
 * was downloaded, the Drive token of the hour (`isGuarded`) — through a shim on `Storage.prototype` — and, through
 * `sealText`/`sealBytes`, the copies „Lesen“ and the one SQLite database keep in IndexedDB and in the Windows app's
 * files. Not guarded: what lies in Google Drive or Anytype (their own sign-in guards them), the cover cache, the
 * gallery, the session's files.
 *
 * Honest limits, also said where the PIN is set: a short PIN can be tried through offline by someone who has copied
 * this browser's data — six digits are a million tries; a longer one or a password is much stronger. The waiting
 * after wrong tries is a courtesy, not a lock. A forgotten PIN leaves only one way: deleting what it guarded here.
 */

import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { ANDROID_BRIDGE } from './android'

const META = 'sondra:sperre'
const FAILS = 'sondra:sperre:fehl'
/** Marks a sealed value in `localStorage` and in the copies of „Lesen“. */
const TEXT_MARK = '§S1:'
/** The first 16 bytes of a sealed database. */
const BYTES_MARK = new TextEncoder().encode('SondraSperre1\0\0\0')
const ROUNDS = 600_000

export interface VaultMeta {
  v: 1
  rounds: number
  /** base64 */
  salt: string
  /** base64: AES-GCM IV (12) + the wrapped data key. */
  wrapped: string
  /** Lock again after this many minutes in the background; 0 = only when Sondra starts. */
  idle: number
  /** Digits only: the phone then offers its number pad. */
  digits?: boolean
  /** How many digits (1.2.22): the lock screen shows as many dots and opens by itself at the last one. */
  length?: number
  /** The data key wrapped a second time, for a fingerprint (1.2.22). */
  bio?: BioRecord
  /**
   * The PIN holds on every device of the Google account (1.3.1, `vaultShare.ts`): this device shares one data key
   * with the others, wrapped by the same PIN, and `at` says which change of it this is.
   */
  shared?: { at: number }
}

/**
 * A fingerprint opens the data key, it does not walk past it: the key is wrapped once more, by something only the
 * finger unlocks — in the Android app a Keystore key bound to strong biometrics (`Fingerprint.java`), in a browser a
 * platform passkey's PRF output (WebAuthn). Without that device and that finger the copy is noise, like the PIN's.
 */
export type BioRecord = { kind: 'android'; wrapped: string } | { kind: 'webauthn'; id: string; salt: string; wrapped: string }

/* -- Which keys -------------------------------------------------------------------------------------------- */

const EXACT = new Set([
  'sondra:saved_links',
  'sondra:merkliste_removed',
  'sondra:merkliste:rechner',
  'sondra:merkliste-serie',
  'sondra:sqlite_db',
  'sondra:sqlite_db_stale',
  'sondra:kalender',
  'sondra:kalender:erinnert',
  'sondra:kalender:entfernt',
  'sondra:download_history',
  'sondra:neue_folgen',
  'sondra:neue_folgen_gemeldet',
  'sondra:abspielen:stellen',
  'sondra:abspielen:marken',
  'sondra:abspielen:vorspann',
  'sondra:geteilt:teile',
  'sondra:drive:token',
  'sondra:comick',
  // The profiles: their names and which series each hides (1.3.2).
  'sondra:profile',
  // Where „Lesen“ was left (1.3.3): the series names itself in its id.
  'sondra:lesestelle',
  'sondra:archiv',
])
const PREFIXES = ['sondra:lesen:', 'sondra:comick:']

/** Whether a `localStorage` key is one the PIN guards. */
export function isGuarded(key: string): boolean {
  return EXACT.has(key) || PREFIXES.some((prefix) => key.startsWith(prefix))
}

/* -- Bytes and text ------------------------------------------------------------------------------------- */

const b64 = (bytes: Uint8Array): string => {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}
const unb64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

/** The data key, from unlocking (or setting the PIN) until the page goes. Never stored. */
let dataKey: Uint8Array | null = null

function sealRaw(key: Uint8Array, plain: Uint8Array): Uint8Array {
  const nonce = random(24)
  const sealed = xchacha20poly1305(key, nonce).encrypt(plain)
  const out = new Uint8Array(24 + sealed.length)
  out.set(nonce)
  out.set(sealed, 24)
  return out
}
function openRaw(key: Uint8Array, data: Uint8Array): Uint8Array {
  return xchacha20poly1305(key, data.subarray(0, 24)).decrypt(data.subarray(24))
}

/** Whether a PIN is set on this device. */
export function vaultSet(): boolean {
  return readMeta() !== null
}
/** Whether the guarded data can be read now (no PIN, or the PIN was given). */
export function vaultOpen(): boolean {
  return !vaultSet() || dataKey !== null
}

/** Text sealed with the data key when a PIN is set and given; as it is otherwise. */
export function sealText(value: string): string {
  if (!dataKey) return value
  return TEXT_MARK + b64(sealRaw(dataKey, new TextEncoder().encode(value)))
}
/** Plain text from a sealed value (null where it cannot be opened), or the value itself when it was never sealed. */
export function openText(value: string): string | null {
  if (!value.startsWith(TEXT_MARK)) return value
  // While the data key changes (`adoptShared`), what was sealed with the old one still opens.
  for (const key of [dataKey, openingKey]) {
    if (!key) continue
    try {
      return new TextDecoder().decode(openRaw(key, unb64(value.slice(TEXT_MARK.length))))
    } catch {
      // the other key, if there is one
    }
  }
  return null
}
export const isSealedText = (value: string) => value.startsWith(TEXT_MARK)

/** Bytes (the SQLite database) sealed behind a mark of their own; as they are without a PIN. */
export function sealBytes(bytes: Uint8Array): Uint8Array {
  if (!dataKey) return bytes
  const sealed = sealRaw(dataKey, bytes)
  const out = new Uint8Array(BYTES_MARK.length + sealed.length)
  out.set(BYTES_MARK)
  out.set(sealed, BYTES_MARK.length)
  return out
}
export function openBytes(bytes: Uint8Array): Uint8Array | null {
  const marked = bytes.length > BYTES_MARK.length && BYTES_MARK.every((b, i) => bytes[i] === b)
  if (!marked) return bytes
  for (const key of [dataKey, openingKey]) {
    if (!key) continue
    try {
      return openRaw(key, bytes.subarray(BYTES_MARK.length))
    } catch {
      // the other key, if there is one
    }
  }
  return null
}

/* -- localStorage, guarded ------------------------------------------------------------------------------------ */

const plainCache = new Map<string, string>()
const raw = typeof Storage !== 'undefined' ? { get: Storage.prototype.getItem, set: Storage.prototype.setItem, remove: Storage.prototype.removeItem, key: Storage.prototype.key } : null
const isLocal = (store: Storage): boolean => {
  try {
    return store === window.localStorage
  } catch {
    return false
  }
}

let shimmed = false
/**
 * Makes `localStorage` seal the guarded keys as they are written and open them as they are read, for every module
 * of Sondra alike (they all call `getItem`/`setItem`). Without a PIN nothing changes. A write that does not fit still
 * throws, as before.
 */
export function installVaultShim(): void {
  if (shimmed || !raw || typeof window === 'undefined') return
  shimmed = true
  Storage.prototype.getItem = function (this: Storage, key: string) {
    if (!isLocal(this) || !isGuarded(String(key))) return raw.get.call(this, key)
    const name = String(key)
    if (plainCache.has(name)) return plainCache.get(name) ?? null
    const stored = raw.get.call(this, name)
    if (stored === null || !isSealedText(stored)) return stored
    const plain = openText(stored)
    if (plain !== null) plainCache.set(name, plain)
    return plain
  }
  Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
    const name = String(key)
    if (!isLocal(this) || !isGuarded(name) || !dataKey) {
      plainCache.delete(name)
      return raw.set.call(this, key, value)
    }
    const text = String(value)
    raw.set.call(this, name, sealText(text))
    plainCache.set(name, text)
  }
  Storage.prototype.removeItem = function (this: Storage, key: string) {
    if (isLocal(this)) plainCache.delete(String(key))
    return raw.remove.call(this, key)
  }
}

/** Every guarded key in `localStorage` as it is stored. */
function guardedKeys(): string[] {
  if (!raw) return []
  const keys: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = raw.key.call(localStorage, i)
    if (key && isGuarded(key)) keys.push(key)
  }
  return keys
}

/* -- The PIN --------------------------------------------------------------------------------------------- */

function readMeta(): VaultMeta | null {
  try {
    const text = raw ? raw.get.call(localStorage, META) : localStorage.getItem(META)
    const meta = text ? (JSON.parse(text) as VaultMeta) : null
    return meta && meta.v === 1 && typeof meta.salt === 'string' && typeof meta.wrapped === 'string' ? meta : null
  } catch {
    return null
  }
}
function writeMeta(meta: VaultMeta | null): void {
  if (!raw) return
  if (meta) raw.set.call(localStorage, META, JSON.stringify(meta))
  else raw.remove.call(localStorage, META)
}

async function wrapKey(pin: string, salt: Uint8Array, rounds: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
async function wrap(pin: string, key: Uint8Array, idle: number): Promise<VaultMeta> {
  const salt = random(16)
  const iv = random(12)
  const kek = await wrapKey(pin, salt, ROUNDS)
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, kek, key as BufferSource))
  const both = new Uint8Array(12 + wrapped.length)
  both.set(iv)
  both.set(wrapped, 12)
  const digits = /^\d+$/.test(pin)
  return { v: 1, rounds: ROUNDS, salt: b64(salt), wrapped: b64(both), idle, digits, ...(digits ? { length: pin.length } : {}) }
}
async function unwrap(pin: string, meta: VaultMeta): Promise<Uint8Array | null> {
  try {
    const both = unb64(meta.wrapped)
    const kek = await wrapKey(pin, unb64(meta.salt), meta.rounds)
    const key = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: both.subarray(0, 12) as BufferSource }, kek, both.subarray(12) as BufferSource))
    return key.length === 32 ? key : null
  } catch {
    return null
  }
}

/** How long to wait before the next try, after wrong ones: none for five, then 30 s doubling up to an hour. */
export function waitBeforeTry(now = Date.now()): number {
  try {
    const fails = JSON.parse((raw ? raw.get.call(localStorage, FAILS) : null) ?? '{}') as { count?: number; at?: number }
    const count = fails.count ?? 0
    if (count < 5) return 0
    const wait = Math.min(3600_000, 30_000 * 2 ** (count - 5))
    return Math.max(0, (fails.at ?? 0) + wait - now)
  } catch {
    return 0
  }
}
function noteFail(ok: boolean): void {
  if (!raw) return
  if (ok) return raw.remove.call(localStorage, FAILS)
  let count = 0
  try {
    count = (JSON.parse(raw.get.call(localStorage, FAILS) ?? '{}') as { count?: number }).count ?? 0
  } catch {
    count = 0
  }
  raw.set.call(localStorage, FAILS, JSON.stringify({ count: count + 1, at: Date.now() }))
}

/** Opens the data with the PIN; false for a wrong one. */
export async function unlock(pin: string): Promise<boolean> {
  const meta = readMeta()
  if (!meta) return true
  if (waitBeforeTry() > 0) return false
  const key = await unwrap(pin, meta)
  noteFail(key !== null)
  if (!key) return false
  dataKey = key
  plainCache.clear()
  // A PIN set with 1.2.21 kept no length: learnt now, so the dots are right next time.
  if (meta.digits && !meta.length && /^\d+$/.test(pin)) writeMeta({ ...meta, length: pin.length })
  return true
}

/** Whether `pin` is the PIN, without changing what is open; a wrong one counts towards the wait like at the lock. */
export async function checkPin(pin: string): Promise<boolean> {
  const meta = readMeta()
  if (!meta) return true
  if (waitBeforeTry() > 0) return false
  const key = await unwrap(pin, meta)
  noteFail(key !== null)
  return key !== null
}

/** The settings of the PIN, when one is set. */
export function vaultSettings(): { idle: number; digits: boolean; length: number | null; bio: BioRecord['kind'] | null; shared: number | null } | null {
  const meta = readMeta()
  return meta ? { idle: meta.idle, digits: meta.digits === true, length: meta.digits && meta.length ? meta.length : null, bio: meta.bio?.kind ?? null, shared: meta.shared?.at ?? null } : null
}

/* -- One PIN for every device (1.3.1, the Drive side in `vaultShare.ts`) ------------------------------------- */

/** What travels to Drive: the wrapped key and how to unwrap it — never the fingerprint's copy, which is this device's. */
export type SharedLock = Pick<VaultMeta, 'v' | 'rounds' | 'salt' | 'wrapped' | 'digits' | 'length'>

/** This device's PIN as the others take it; null without a PIN. */
export function lockToShare(): SharedLock | null {
  const meta = readMeta()
  if (!meta) return null
  return { v: 1, rounds: meta.rounds, salt: meta.salt, wrapped: meta.wrapped, ...(meta.digits ? { digits: true } : {}), ...(meta.length ? { length: meta.length } : {}) }
}

/** Marks the PIN as shared (at `at`) or as this device's own again. */
export function markShared(at: number | null): void {
  const meta = readMeta()
  if (!meta) return
  const { shared: _shared, ...rest } = meta
  void _shared
  writeMeta(at === null ? rest : { ...rest, shared: { at } })
}

/**
 * The PIN of the account was changed on another device: the same data key, wrapped anew — taken over as it is.
 * Only for a device that shares it already (its data key is that key); the fingerprint's copy stays good.
 */
export function takeSharedChange(lock: SharedLock, at: number): void {
  const meta = readMeta()
  if (!meta?.shared) return
  writeMeta({ ...meta, rounds: lock.rounds, salt: lock.salt, wrapped: lock.wrapped, digits: lock.digits === true, ...(lock.length ? { length: lock.length } : { length: undefined }), shared: { at } })
}

/**
 * Takes the account's PIN on this device: its data key is opened with the PIN, and everything guarded here is sealed
 * again with it (what had a PIN of its own here is opened with that one first). False for a wrong PIN. The
 * fingerprint wrapped the old key: it has to be set up again.
 */
export async function adoptShared(pin: string, lock: SharedLock, at: number): Promise<boolean> {
  if (vaultSet() && !dataKey) throw new Error('locked')
  const key = await unwrap(pin, { ...lock, idle: 0 } as VaultMeta)
  if (!key) return false
  const old = dataKey
  const idle = readMeta()?.idle ?? 0
  const hadBio = Boolean(readMeta()?.bio)
  openingKey = old
  dataKey = key
  try {
    rewriteLocal(old)
    await resealCopies()
  } finally {
    openingKey = null
  }
  if (hadBio) await forgetFingerprint()
  writeMeta({ v: 1, rounds: lock.rounds, salt: lock.salt, wrapped: lock.wrapped, idle, digits: lock.digits === true, ...(lock.length ? { length: lock.length } : {}), shared: { at } })
  return true
}

/** The PIN was taken away on another device of the account: here too, with the key this open page holds. */
export async function dropPinOpen(): Promise<boolean> {
  const meta = readMeta()
  if (!meta) return true
  if (!dataKey) return false
  const key = dataKey
  dataKey = null
  openingKey = key
  try {
    rewriteLocal(key)
    await resealCopies()
  } finally {
    openingKey = null
  }
  await forgetFingerprint()
  writeMeta(null)
  return true
}

let idleWatch = false
/** Locks again (a reload: the data key goes with the page) after the minutes the PIN says in the background. */
export function watchIdleLock(): void {
  if (idleWatch || typeof document === 'undefined') return
  idleWatch = true
  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    const idle = readMeta()?.idle ?? 0
    if (document.visibilityState === 'hidden') hiddenAt = Date.now()
    else if (idle > 0 && hiddenAt && dataKey && Date.now() - hiddenAt >= idle * 60_000) lockNow()
  })
}
/** Forgets the data key: the page starts again and asks for the PIN. */
export function lockNow(): void {
  // The key stays until the page is gone: what is written while it unloads must still be sealed.
  window.location.reload()
}
export function setVaultIdle(idle: number): void {
  const meta = readMeta()
  if (meta && dataKey) writeMeta({ ...meta, idle })
}

/** Runs once the guarded data changed form: the copies beside `localStorage` are written again (lesenStore, sondraDb). */
const resealers = new Set<() => Promise<void>>()
export function onReseal(job: () => Promise<void>): () => void {
  resealers.add(job)
  return () => resealers.delete(job)
}
async function resealCopies(): Promise<void> {
  for (const job of resealers) await job().catch(() => undefined)
}

/** Rewrites every guarded key of `localStorage` as the vault now says (sealed with a data key, plain without). */
function rewriteLocal(from: Uint8Array | null): void {
  if (!raw) return
  for (const key of guardedKeys()) {
    const stored = raw.get.call(localStorage, key)
    if (stored === null) continue
    let plain: string | null = stored
    if (isSealedText(stored)) {
      if (!from) continue
      try {
        plain = new TextDecoder().decode(openRaw(from, unb64(stored.slice(TEXT_MARK.length))))
      } catch {
        plain = null
      }
    }
    if (plain === null) continue
    try {
      raw.set.call(localStorage, key, sealText(plain))
    } catch {
      // Too big for this browser once sealed: the copy in IndexedDB (sealed below) stays.
      raw.remove.call(localStorage, key)
    }
  }
  plainCache.clear()
}

/** Sets a new PIN — or, with one already given, changes it. Everything guarded is sealed at once. */
export async function setPin(pin: string, idle = 0): Promise<void> {
  if (vaultSet() && !dataKey) throw new Error('locked')
  const key = dataKey ?? random(32)
  const before = readMeta()
  const meta = await wrap(pin, key, before?.idle ?? idle)
  const fresh = !dataKey
  dataKey = key
  // A new PIN wraps the same data key: the fingerprint's copy stays good, and a PIN shared with the account stays
  // shared (the next write to Drive carries the new wrapping).
  writeMeta({ ...meta, ...(before?.bio ? { bio: before.bio } : {}), ...(before?.shared ? { shared: before.shared } : {}) })
  if (fresh) {
    rewriteLocal(null)
    await resealCopies()
  }
}

/** While the PIN is taken away: the old data key, so the copies can be read once more and written plain. */
let openingKey: Uint8Array | null = null

/** Takes the PIN away (it must be given again): everything lies plain again. */
export async function removePin(pin: string): Promise<boolean> {
  const meta = readMeta()
  if (!meta) return true
  const key = await unwrap(pin, meta)
  if (!key) return false
  dataKey = null
  openingKey = key
  try {
    rewriteLocal(key)
    await resealCopies()
  } finally {
    openingKey = null
  }
  await forgetFingerprint()
  writeMeta(null)
  return true
}

/**
 * The PIN is forgotten: what it guarded on this device goes (the IndexedDB copies with the jobs of `onForget`), and
 * Sondra starts without a PIN. What lies in Drive comes back with the next round there.
 */
const forgetters = new Set<() => Promise<void>>()
export function onForget(job: () => Promise<void>): () => void {
  forgetters.add(job)
  return () => forgetters.delete(job)
}
export async function forgetAll(): Promise<void> {
  if (!raw) return
  for (const key of guardedKeys()) raw.remove.call(localStorage, key)
  for (const name of ['sondra-lesen-daten', 'sondra-datenbank']) {
    await new Promise<void>((resolve) => {
      try {
        const request = indexedDB.deleteDatabase(name)
        request.onsuccess = request.onerror = request.onblocked = () => resolve()
      } catch {
        resolve()
      }
    })
  }
  for (const job of forgetters) await job().catch(() => undefined)
  await forgetFingerprint()
  writeMeta(null)
  raw.remove.call(localStorage, FAILS)
  dataKey = null
  plainCache.clear()
}

/* -- The fingerprint (1.2.22) ------------------------------------------------------------------------------- */

/** A host a passkey can belong to: not an address (the Windows app runs on 127.0.0.1, where WebAuthn refuses). */
const passkeyHost = () => typeof location !== 'undefined' && location.protocol === 'https:' && !/^[\d.]+$|^\[|^localhost$/.test(location.hostname)

/** What this device offers: the app's Keystore, a browser's platform passkey (PRF is learnt when it is set up), or nothing. */
export async function fingerprintOffered(): Promise<BioRecord['kind'] | null> {
  if (ANDROID_BRIDGE) {
    const answer = await ANDROID_BRIDGE.fingerprint('state').catch(() => null)
    return answer?.ok && answer.state === 'ok' ? 'android' : null
  }
  if (!passkeyHost() || typeof PublicKeyCredential === 'undefined') return null
  try {
    return (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()) ? 'webauthn' : null
  } catch {
    return null
  }
}

/** Why the app could not, as the app says it (`Fingerprint.java`). */
export type FingerprintProblem = 'cancelled' | 'invalidated' | 'locked' | 'none' | 'no-prf' | 'unavailable' | 'failed'
const problemOf = (code?: string): FingerprintProblem =>
  code === 'cancelled' || code === 'invalidated' || code === 'locked' || code === 'none' ? code : code === 'old' || code === 'no-hardware' || code === 'rejected' ? 'unavailable' : 'failed'

interface PrfResults {
  prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } }
}
async function passkeyPrf(id: Uint8Array, salt: Uint8Array): Promise<Uint8Array | null> {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: random(32) as BufferSource,
      allowCredentials: [{ type: 'public-key', id: id as BufferSource }],
      userVerification: 'required',
      timeout: 60_000,
      extensions: { prf: { eval: { first: salt as BufferSource } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null
  const first = (credential?.getClientExtensionResults() as PrfResults | undefined)?.prf?.results?.first
  return first ? new Uint8Array(first) : null
}
async function prfKey(output: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', output as BufferSource, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('Sondra Sperre 1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

/** Sets the fingerprint up for the open vault: the data key wrapped by the device. */
export async function enrollFingerprint(): Promise<{ ok: true } | { ok: false; problem: FingerprintProblem }> {
  const meta = readMeta()
  if (!meta || !dataKey) return { ok: false, problem: 'failed' }
  if (ANDROID_BRIDGE) {
    const answer = await ANDROID_BRIDGE.fingerprint('enroll', { key: b64(dataKey) }).catch(() => null)
    if (!answer?.ok || !answer.value) return { ok: false, problem: problemOf(answer?.error) }
    writeMeta({ ...meta, bio: { kind: 'android', wrapped: answer.value } })
    return { ok: true }
  }
  if (!passkeyHost() || typeof PublicKeyCredential === 'undefined') return { ok: false, problem: 'unavailable' }
  try {
    const salt = random(32)
    const created = (await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Sondra' },
        user: { id: random(16) as BufferSource, name: 'Sondra-Sperre', displayName: 'Sondra · PIN' },
        challenge: random(32) as BufferSource,
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60_000,
        extensions: { prf: { eval: { first: salt as BufferSource } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null
    if (!created) return { ok: false, problem: 'cancelled' }
    const id = new Uint8Array(created.rawId)
    const results = created.getClientExtensionResults() as PrfResults
    if (!results.prf?.enabled && !results.prf?.results?.first) return { ok: false, problem: 'no-prf' }
    const first = results.prf?.results?.first ? new Uint8Array(results.prf.results.first) : await passkeyPrf(id, salt)
    if (!first) return { ok: false, problem: 'no-prf' }
    const iv = random(12)
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, await prfKey(first), dataKey as BufferSource))
    const both = new Uint8Array(12 + sealed.length)
    both.set(iv)
    both.set(sealed, 12)
    writeMeta({ ...meta, bio: { kind: 'webauthn', id: b64(id), salt: b64(salt), wrapped: b64(both) } })
    return { ok: true }
  } catch (error) {
    return { ok: false, problem: error instanceof DOMException && error.name === 'NotAllowedError' ? 'cancelled' : 'failed' }
  }
}

/** Opens the vault with the finger. On a copy the device no longer can open (a new finger enrolled), it is dropped. */
export async function unlockWithFingerprint(): Promise<{ ok: true } | { ok: false; problem: FingerprintProblem }> {
  const meta = readMeta()
  const bio = meta?.bio
  if (!meta || !bio) return { ok: false, problem: 'unavailable' }
  let key: Uint8Array | null = null
  if (bio.kind === 'android') {
    if (!ANDROID_BRIDGE) return { ok: false, problem: 'unavailable' }
    const answer = await ANDROID_BRIDGE.fingerprint('open', { wrapped: bio.wrapped }).catch(() => null)
    if (!answer?.ok || !answer.value) {
      const problem = problemOf(answer?.error)
      if (problem === 'invalidated') writeMeta({ ...meta, bio: undefined })
      return { ok: false, problem }
    }
    key = unb64(answer.value)
  } else {
    if (ANDROID_BRIDGE || !passkeyHost()) return { ok: false, problem: 'unavailable' }
    try {
      const output = await passkeyPrf(unb64(bio.id), unb64(bio.salt))
      if (!output) return { ok: false, problem: 'no-prf' }
      const both = unb64(bio.wrapped)
      key = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: both.subarray(0, 12) as BufferSource }, await prfKey(output), both.subarray(12) as BufferSource))
    } catch (error) {
      return { ok: false, problem: error instanceof DOMException && error.name === 'NotAllowedError' ? 'cancelled' : 'failed' }
    }
  }
  if (!key || key.length !== 32) return { ok: false, problem: 'failed' }
  dataKey = key
  plainCache.clear()
  noteFail(true)
  return { ok: true }
}

/** The fingerprint's copy away (and, in the app, the Keystore key with it): only the PIN opens then. */
export async function forgetFingerprint(): Promise<void> {
  const meta = readMeta()
  if (meta?.bio) writeMeta({ ...meta, bio: undefined })
  if (ANDROID_BRIDGE) await ANDROID_BRIDGE.fingerprint('forget').catch(() => null)
}

/** For the tests only: the data key as the page holds it. */
export const __vaultTest = { hasKey: () => dataKey !== null }
