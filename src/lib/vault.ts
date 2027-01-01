/**
 * Two layers of sealing (1.3.13). **This device's key** (`deviceKey.ts`) seals everything Sondra keeps here, always,
 * without asking anybody: every `sondra:` key but the few read before it is open (`OPEN_KEYS`), the copies in
 * IndexedDB and in the Windows app's files, the pictures, the last session. **The lock** — what the rest of this
 * comment is about — seals what its parts cover with a key that lies nowhere, instead of the device's.
 *
 * The PIN (1.2.21: „einen PIN-Schutz einrichten, damit die Daten für Merkliste, Lesen und so geladen werden dürfen …
 * lokales Passwort, sicher, nicht einfach so lesbar und umgehbar … serverless“).
 *
 * Not a question in front of plain data: what it guards lies **encrypted** on the device. A random data key (32 bytes)
 * seals every guarded value with XChaCha20-Poly1305 (`@noble/ciphers`, synchronous, so `localStorage` keeps its
 * synchronous answers); the data key itself lies only wrapped — AES-GCM under a key derived from the PIN with
 * PBKDF2-SHA-256 (600 000 rounds, a salt of its own). Neither the PIN nor either key is ever written down; the data
 * key lives in this page's memory from the unlocking until the page goes. Without the PIN the values are noise.
 *
 * How much is locked (1.3.9, `scope`): by default the tabs „Merkliste“ (with the Kalender made from it) and „Lesen“ —
 * Sondra starts, everything else works, and those tabs stand behind the lock (`components/VaultGate.tsx`). While they
 * are locked, reads of what is guarded answer null and **writes to it are dropped**, so nothing sealed is ever
 * overwritten by a page that could not read it; the stores read themselves again on `onVaultOpen`. „Alles sperren“ is
 * the lock as it was: nothing of Sondra loads before the PIN (`main.tsx`).
 *
 * Which parts (1.3.10, `areas`): each part of Sondra has a switch of its own — Merkliste/Kalender/„Lesen“, the
 * Galerie, Ordner, Geräte, the player, the downloads, the last session, the mirrored phone. `areaClosed(area)` says
 * whether a part stands behind the lock now; `seals(area)` whether what it keeps here is encrypted. Pictures and files
 * are sealed with a key of their own (`vaultFiles.ts`), which the data key wraps. One series or one folder of the
 * gallery can be locked by itself (`privateHidden`): it asks once more, whatever else is open.
 *
 * The secret is a PIN, a password or a pattern (`method`) — one way of deriving the key for all three. „PIN“ below
 * means whichever it is.
 *
 * What is guarded: `localStorage` keys of the Merkliste, „Lesen“, Comick, the calendar, the player's places, what
 * was downloaded, the Drive token of the hour (`isGuarded`) — through a shim on `Storage.prototype` — and, through
 * `sealText`/`sealBytes`, the copies „Lesen“ and the one SQLite database keep in IndexedDB and in the Windows app's
 * files. Not guarded: what lies in Google Drive or Anytype (their own sign-in guards them), the
 * session's files, the files in a folder of this device (Sondra only hides its own view of them).
 *
 * Honest limits, also said where the PIN is set: a short PIN can be tried through offline by someone who has copied
 * this browser's data — six digits are a million tries; a longer one or a password is much stronger. The waiting
 * after wrong tries is a courtesy, not a lock. A forgotten PIN leaves only one way: deleting what it guarded here.
 */

import { ANDROID_BRIDGE } from './android'
import { DEVICE_RECORD, dropBrowserKey, markDone, openDeviceKey, type DeviceKeyKind, type Tidied } from './deviceKey'
import { b64, dense, openRaw, random, sealRaw, sealWith, unb64, undense, type Sealer } from './sealing'
import { putValuesBack, rewriteIfDue, smallStorageClean } from './storageRewrite'
import { FILL, sweepOldBytes, sweepValues } from './sweep'

const META = 'sondra:sperre'
const FAILS = 'sondra:sperre:fehl'
const SCOPE_NEWS = 'sondra:sperre:umgestellt'
/**
 * Marks of a sealed value: whose key (S: the lock's, G: this device's) and how it is written — 1 in base 64 (the copies
 * beside `localStorage`, and everything from before 1.3.13), 2 dense (`localStorage`, where characters are counted).
 */
const MARKS = { lock: ['§S1:', '§S2:'], device: ['§G1:', '§G2:'] } as const
/** The first 16 bytes of a sealed database. */
const BYTES_MARKS = { lock: new TextEncoder().encode('SondraSperre1\0\0\0'), device: new TextEncoder().encode('SondraGeraet1\0\0\0') } as const
/** Whose key seals something. */
export type SealedBy = keyof typeof MARKS
const ROUNDS = 600_000

/** `tabs`: the chosen parts (`areas`); `all`: Sondra as a whole. */
export type VaultScope = 'tabs' | 'all'
/** A part of Sondra with a switch of its own (1.3.10). `lists` is Merkliste, Kalender and „Lesen“ together: one database holds them. */
export type VaultArea = 'lists' | 'gallery' | 'folder' | 'devices' | 'player' | 'downloads' | 'session' | 'phone'
export const VAULT_AREAS: readonly VaultArea[] = ['lists', 'gallery', 'folder', 'devices', 'player', 'downloads', 'session', 'phone']
export const DEFAULT_AREAS: readonly VaultArea[] = ['lists', 'gallery', 'folder', 'devices']
/** A pattern is the row of its dots, 1–9 from the top left („1478“), and derived like a PIN. */
export type VaultMethod = 'pin' | 'password' | 'pattern'

/**
 * How long something new must be (1.3.13; four of anything before). Four digits are ten thousand tries, four dots 1 624:
 * a program is through with them in an hour. What is shorter goes on opening, and Sondra says so (`weak`).
 */
export const LEAST: Record<VaultMethod, number> = { pin: 6, pattern: 6, password: 8 }

export interface VaultMeta {
  v: 1
  rounds: number
  /** base64 */
  salt: string
  /** base64: AES-GCM IV (12) + the wrapped data key. */
  wrapped: string
  /** Lock again after this many minutes in the background; 0 = only when Sondra starts. */
  idle: number
  /** What the tabs' lock covers: „Merkliste“ and „Lesen“, or all of Sondra. Missing on a PIN from before 1.3.9 (all). */
  scope?: VaultScope
  /** Which parts the lock covers under `tabs` (1.3.10). Missing before: taken as `DEFAULT_AREAS` the next time it opens. */
  areas?: VaultArea[]
  /** Lock when the phone is laid on its face (1.3.10). */
  flip?: boolean
  /** How it is entered. Missing before 1.3.9: a PIN when `digits`, else a password. */
  method?: VaultMethod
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
  /** Which data key this record wraps (1.3.13), without saying anything about it. */
  kid?: string
}

/**
 * A fingerprint opens the data key, it does not walk past it: the key is wrapped once more, by something only the
 * finger unlocks — in the Android app a Keystore key bound to strong biometrics (`Fingerprint.java`), in a browser a
 * platform passkey's PRF output (WebAuthn). Without that device and that finger the copy is noise, like the PIN's.
 */
export type BioRecord = { kind: 'android'; wrapped: string } | { kind: 'webauthn'; id: string; salt: string; wrapped: string }

/* -- Which keys -------------------------------------------------------------------------------------------- */

const LISTS = [
  'sondra:saved_links',
  'sondra:merkliste_removed',
  'sondra:merkliste:rechner',
  'sondra:merkliste-serie',
  'sondra:sqlite_db',
  'sondra:sqlite_db_stale',
  'sondra:kalender',
  'sondra:kalender:erinnert',
  'sondra:kalender:entfernt',
  'sondra:neue_folgen',
  'sondra:neue_folgen_gemeldet',
  'sondra:geteilt:teile',
  'sondra:comick',
  // The profiles: their names and which series each hides (1.3.2).
  'sondra:profile',
  // Where „Lesen“ was left (1.3.3): the series names itself in its id.
  'sondra:lesestelle',
  'sondra:archiv',
  // The keys the account's lists in Drive were sealed with (1.3.13).
  'sondra:drive:siegel',
]
const PREFIXES = ['sondra:lesen:', 'sondra:comick:']
/** The keys of each part. `null`: guarded only when all of Sondra is locked — Drive works beside locked tabs. */
const KEY_AREA = new Map<string, VaultArea | null>([
  ...LISTS.map((key) => [key, 'lists'] as const),
  ['sondra:galerie:meta', 'gallery'],
  ['sondra:galerie:entfernt', 'gallery'],
  ['sondra:ordner:je', 'folder'],
  ['sondra:ordner:besuch', 'folder'],
  ['sondra:ordner:ignoriert', 'folder'],
  ['sondra:abspielen:stellen', 'player'],
  ['sondra:abspielen:marken', 'player'],
  ['sondra:abspielen:vorspann', 'player'],
  ['sondra:download_history', 'downloads'],
  ['sondra:download_plan', 'downloads'],
  ['sondra:spiegeln:schluessel', 'phone'],
  ['sondra:drive:token', null],
])
/** Read before the device's key is open, or needed to open it; nothing private stands in them. */
const OPEN_KEYS = new Set(['sondra:theme', META, FAILS, SCOPE_NEWS, DEVICE_RECORD])
/** Every key this device's own key seals when the lock does not (1.3.13). */
const isOwn = (key: string): boolean => key.startsWith('sondra:') && !OPEN_KEYS.has(key)
/** Wrapped by the lock whatever its parts are: the key of the sealed pictures and of the Tresor (`vaultFiles.ts`). */
export const FILE_KEY = 'sondra:dateischluessel'

/** The scope and the parts that hold now; kept beside the record so `isGuarded` need not parse it for every key. */
let scopeNow: VaultScope = 'all'
let areasNow: ReadonlySet<VaultArea> = new Set(DEFAULT_AREAS)
const covers = (area: VaultArea): boolean => scopeNow === 'all' || areasNow.has(area)
/** The part a key belongs to; undefined for a key no lock ever touches. */
const areaOfKey = (key: string): VaultArea | null | undefined => {
  const area = KEY_AREA.get(key)
  return area !== undefined ? area : PREFIXES.some((prefix) => key.startsWith(prefix)) ? 'lists' : undefined
}

/** Whether a `localStorage` key is one the lock guards now. */
export function isGuarded(key: string): boolean {
  if (key === FILE_KEY) return true
  const area = areaOfKey(key)
  if (area === undefined) return false
  return area === null ? scopeNow === 'all' : covers(area)
}

/* -- The keys ---------------------------------------------------------------------------------------------- */

/** The data key, from unlocking (or setting the PIN) until the page goes. Never stored. */
let dataKey: Uint8Array | null = null
/** This device's own key (1.3.13), from the start of the page on; null where the browser keeps none. */
let baseKey: Uint8Array | null = null
let baseKind: DeviceKeyKind | null = null
/** What keeps this device's key: the system (Windows, Android), the browser, or nothing. */
export const deviceKeyKind = (): DeviceKeyKind | null => baseKind

/** Whether a PIN is set on this device. */
export function vaultSet(): boolean {
  return readMeta() !== null
}
/** Whether the guarded data can be read now (no PIN, or the PIN was given). */
export function vaultOpen(): boolean {
  return !vaultSet() || dataKey !== null
}

/** A PIN is set, was not given, and is not being taken away right now: guarded data can neither be read nor written. */
const lockedNow = (): boolean => dataKey === null && openingKey === null && vaultSet()
/** For the copies beside `localStorage` and the rounds with Drive: they stand still while the data is locked. */
// Without the shim nothing is sealed (the checks under Node), so nothing is locked either.
export const vaultWritable = (area: VaultArea = 'lists'): boolean => raw === null || !covers(area) || !lockedNow()
/** Whether what a part keeps on this device is encrypted (a lock is set and covers it). */
export const seals = (area: VaultArea): boolean => vaultSet() && covers(area)

/* -- The locked tabs (1.3.9) ----------------------------------------------------------------------------- */

/** The tabs were locked again while the page goes on (a film, a download): the key stays, what they hold does not show. */
let gated = false
/** Single series and folders locked by themselves are shown (1.3.10): asked for on their own, forgotten with the page. */
let privateOpen = false
export interface VaultState {
  /** A lock is set, open or not. */
  set: boolean
  /** Guarded data can be read. */
  open: boolean
  /** Merkliste, Kalender and „Lesen“ stand behind the lock now. */
  hidden: boolean
  /** The lock stands, whatever it covers. */
  locked: boolean
  /** The parts that stand behind it. */
  closed: ReadonlySet<VaultArea>
  /** What is locked by itself does not show. */
  privateHidden: boolean
}
let shown: VaultState = { set: false, open: true, hidden: false, locked: false, closed: new Set(), privateHidden: false }
const watchers = new Set<() => void>()

/** What the page may show now. */
export const vaultState = (): VaultState => shown
/** Whether a part of Sondra (and anything taken from it elsewhere) must not show now. */
export const areaClosed = (area: VaultArea): boolean => shown.closed.has(area)
/** Whether „Merkliste“, Kalender and „Lesen“ (and anything taken from them elsewhere) must not show now. */
export const tabsHidden = (): boolean => shown.hidden
/** Whether series and folders locked by themselves must not show now. */
export const privateHidden = (): boolean => shown.privateHidden
export function onVaultState(listener: () => void): () => void {
  watchers.add(listener)
  return () => watchers.delete(listener)
}
/** Told when `armed()` may have changed: the apps keep their window covered only then (`privacyCover.ts`). */
const armers = new Set<() => void>()
export function onArmedChange(listener: () => void): () => void {
  armers.add(listener)
  return () => armers.delete(listener)
}
function publish(): void {
  for (const listener of armers) listener()
  const open = vaultOpen()
  const locked = vaultSet() && (!open || gated)
  const closed = locked ? VAULT_AREAS.filter(covers) : []
  const hidden = closed.includes('lists')
  const secret = vaultSet() && !privateOpen
  const set = vaultSet()
  if (set === shown.set && open === shown.open && hidden === shown.hidden && locked === shown.locked && secret === shown.privateHidden && closed.length === shown.closed.size && closed.every((area) => shown.closed.has(area))) return
  shown = { set, open, hidden, locked, closed: new Set(closed), privateHidden: secret }
  for (const listener of watchers) listener()
}

/** Runs when the PIN opened the data in a page that was already running: every store reads its part again. */
const openers = new Set<() => void>()
export function onVaultOpen(job: () => void): () => void {
  openers.add(job)
  return () => openers.delete(job)
}
/** The data key is there: the stores read again, then the tabs show. */
function opened(key: Uint8Array): void {
  const before = dataKey
  dataKey = key
  plainCache.clear()
  gated = false
  // A PIN from before 1.3.9 locked everything; from now on the two tabs, as said once in a line (`VaultGate.tsx`).
  const meta = readMeta()
  // One from before 1.3.10 named no parts: the pictures and folders join, said the same way — and are sealed now.
  const joins = meta !== null && meta.areas === undefined
  if (meta && joins) {
    if (raw && meta.scope !== 'all') raw.set.call(localStorage, SCOPE_NEWS, '1')
    cover({ scope: meta.scope ?? 'tabs', areas: [...DEFAULT_AREAS] })
  }
  // A lock from before 1.3.13 did not say which key it wraps.
  if (meta && !meta.kid) void keyId(key).then((kid) => {
    const now = readMeta()
    if (now && !now.kid && dataKey === key) writeMeta({ ...now, kid })
  })
  if (!before) readAgain()
  publish()
  if (joins) void resealCopies('files')
}
function readAgain(): void {
  for (const job of openers) {
    try {
      job()
    } catch (error) {
      console.error('Sperre: ein Teil liess sich nicht neu lesen', error)
    }
  }
}
/** Locks the tabs again without starting the page over; the PIN opens them again. */
export function gateTabs(): void {
  if (!dataKey || scopeNow !== 'tabs') return
  gated = true
  privateOpen = false
  publish()
}

/** Everything the lock covers goes behind it at once (1.3.10): the key press, the phone on its face. */
const beforeLock = new Set<() => void>()
/** Runs as Sondra is locked by hand: what plays stops, what floats goes. */
export function onLockAtOnce(job: () => void): () => void {
  beforeLock.add(job)
  return () => beforeLock.delete(job)
}
export function lockAtOnce(): boolean {
  if (!vaultSet() || (!dataKey && !privateOpen)) return false
  for (const job of beforeLock) {
    try {
      job()
    } catch (error) {
      console.error('Sperre: ein Teil liess sich nicht anhalten', error)
    }
  }
  if (scopeNow === 'all') lockNow()
  else if (dataKey) gateTabs()
  else {
    privateOpen = false
    publish()
  }
  return true
}

/* -- One series, one folder (1.3.10) -------------------------------------------------------------------------- */

/** Shows what is locked by itself, after the secret; false for a wrong one. */
export async function openPrivate(pin: string): Promise<boolean> {
  const ok = dataKey && !gated ? await checkPin(pin) : await unlock(pin)
  if (!ok) return false
  privateOpen = true
  publish()
  return true
}
export async function openPrivateWithFinger(): Promise<{ ok: true } | { ok: false; problem: FingerprintProblem }> {
  const answer = await unlockWithFingerprint()
  if (answer.ok) {
    privateOpen = true
    publish()
  }
  return answer
}
export function closePrivate(): void {
  privateOpen = false
  publish()
}

/** What the lock covers from now on; every key that changes sides is sealed or laid open at once. */
function cover({ scope, areas }: { scope: VaultScope; areas: readonly VaultArea[] }): boolean {
  const meta = readMeta()
  if (!meta || !dataKey || !raw) return false
  const keys = storedKeys(isOwn)
  const was = new Map(keys.map((key) => [key, isGuarded(key)]))
  writeMeta({ ...meta, scope, areas: VAULT_AREAS.filter((area) => areas.includes(area)) })
  for (const key of keys) {
    if (was.get(key) === isGuarded(key)) continue
    const stored = raw.get.call(localStorage, key)
    const plain = stored === null ? null : openWith(stored)
    if (plain === null) continue
    try {
      raw.set.call(localStorage, key, formOf(key, plain))
    } catch {
      raw.remove.call(localStorage, key)
    }
  }
  plainCache.clear()
  publish()
  return true
}
/** What is locked from now on: the chosen parts, or all of Sondra. */
export async function setVaultScope(scope: VaultScope): Promise<boolean> {
  const done = cover({ scope, areas: readMeta()?.areas ?? DEFAULT_AREAS })
  if (done) await resealCopies()
  return done
}
export async function setVaultAreas(areas: readonly VaultArea[]): Promise<boolean> {
  const done = cover({ scope: readMeta()?.scope ?? 'tabs', areas })
  if (done) await resealCopies()
  return done
}
/** Whether what the lock covers changed with an update (1.3.9, 1.3.10) and is still to be said, and that it was. */
export function scopeNews(): boolean {
  return Boolean(raw && raw.get.call(localStorage, SCOPE_NEWS)) && scopeNow === 'tabs' && vaultSet()
}
export function scopeNewsSeen(): void {
  if (raw) raw.remove.call(localStorage, SCOPE_NEWS)
}

const written = (by: SealedBy, key: Uint8Array, value: string, tight: boolean): string => {
  const sealed = sealRaw(key, new TextEncoder().encode(value))
  return MARKS[by][tight ? 1 : 0] + (tight ? dense(sealed) : b64(sealed))
}
/** The long value sealed last. Its copy beside `localStorage` is asked for right after: sealing it again would stall. */
let sealedLast: { key: Uint8Array; value: string; text: string } | null = null
const LONG = 20_000
function writtenTight(by: SealedBy, key: Uint8Array, value: string): string {
  const text = written(by, key, value, true)
  if (value.length > LONG) sealedLast = { key, value, text }
  return text
}
/** A value of `localStorage` as it is to lie there: under the lock, under this device's key, or as it is. */
function formOf(key: string, value: string): string {
  if (dataKey && isGuarded(key)) return writtenTight('lock', dataKey, value)
  return baseKey && isOwn(key) ? writtenTight('device', baseKey, value) : value
}
/** Text for a copy of Merkliste or „Lesen“ beside `localStorage` (IndexedDB, the Windows app's files). */
export function sealText(value: string): string {
  const by: SealedBy = dataKey && covers('lists') ? 'lock' : 'device'
  const key = by === 'lock' ? dataKey : baseKey
  if (!key) return value
  return sealedLast?.key === key && sealedLast.value === value ? sealedLast.text : written(by, key, value, false)
}
/** The keys that may open what `by` sealed: while the lock's changes (`adoptShared`), the one before it too. */
const keysOf = (by: SealedBy): Uint8Array[] => (by === 'lock' ? [dataKey, openingKey] : [baseKey]).filter((key): key is Uint8Array => key !== null)
const markOf = (value: string): { by: SealedBy; tight: boolean } | null => {
  if (value[0] !== '§') return null
  const mark = value.slice(0, 4)
  for (const by of ['lock', 'device'] as const) {
    const at = (MARKS[by] as readonly string[]).indexOf(mark)
    if (at >= 0) return { by, tight: at === 1 }
  }
  return null
}
/** Plain text from a sealed value (null where it cannot be opened), or the value itself when it was never sealed. */
export const openText = (value: string): string | null => openWith(value)
function openWith(value: string): string | null {
  const mark = markOf(value)
  if (!mark) return value
  for (const key of keysOf(mark.by)) {
    try {
      return new TextDecoder().decode(openRaw(key, mark.tight ? undense(value.slice(4)) : unb64(value.slice(4))))
    } catch {
      // the other key, if there is one
    }
  }
  return null
}
export const isSealedText = (value: string) => markOf(value) !== null

/** Bytes (the SQLite database) sealed behind a mark of their own; as they are without any key. */
export function sealBytes(bytes: Uint8Array): Uint8Array {
  const sealer = bytesSealer()
  return sealer ? sealWith(sealer, bytes) : bytes
}
/** What `sealBytes` seals with now — for the worker that builds the database (`databaseBytes.ts`), in memory only. */
export function bytesSealer(): Sealer | null {
  const by: SealedBy = dataKey && covers('lists') ? 'lock' : 'device'
  const key = by === 'lock' ? dataKey : baseKey
  return key && { key, mark: BYTES_MARKS[by] }
}
export function openBytes(bytes: Uint8Array): Uint8Array | null {
  for (const by of ['lock', 'device'] as const) {
    const mark = BYTES_MARKS[by]
    if (bytes.length <= mark.length || !mark.every((b, i) => bytes[i] === b)) continue
    for (const key of keysOf(by)) {
      try {
        return openRaw(key, bytes.subarray(mark.length))
      } catch {
        // the other key, if there is one
      }
    }
    return null
  }
  return bytes
}
/**
 * Whose key seals the pictures and files of a part now (`vaultFiles.ts`): the lock's where it covers the part, this
 * device's everywhere else, nobody's in a browser that keeps none.
 */
export const sealedBy = (area: VaultArea): SealedBy | null => (seals(area) ? 'lock' : baseKey ? 'device' : null)

/* -- localStorage, guarded ------------------------------------------------------------------------------------ */

const plainCache = new Map<string, string>()
const raw = typeof Storage !== 'undefined' ? { get: Storage.prototype.getItem, set: Storage.prototype.setItem, remove: Storage.prototype.removeItem, clear: Storage.prototype.clear, key: Storage.prototype.key } : null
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
  takeCover(readMeta())
  publish()
  // Another window of Sondra: what it wrote is read anew; a PIN it set or took away holds here too.
  if (typeof window.addEventListener === 'function') {
    let had = vaultSet()
    window.addEventListener('storage', (event) => {
      if (event.key !== null) plainCache.delete(event.key)
      else plainCache.clear()
      if (event.key !== null && event.key !== META) return
      const meta = readMeta()
      const scopeBefore = scopeNow
      takeCover(meta)
      // Set over there: this page holds everything plain and has no key to seal it with — it starts again, locked. The
      // same where „Alles“ was chosen over there and this page has no key, and where a full lock is no longer one.
      if (!dataKey && had !== (meta !== null) && (meta !== null || scopeBefore === 'all')) return window.location.reload()
      if (!dataKey && meta && scopeBefore !== scopeNow) return window.location.reload()
      if (!meta && had) {
        const locked = dataKey === null
        dataKey = null
        gated = false
        plainCache.clear()
        if (locked) readAgain()
      }
      had = meta !== null
      publish()
    })
  }
  Storage.prototype.getItem = function (this: Storage, key: string) {
    if (!isLocal(this) || !isOwn(String(key))) return raw.get.call(this, key)
    const name = String(key)
    if (plainCache.has(name)) return plainCache.get(name) ?? null
    const stored = raw.get.call(this, name)
    if (stored === null || !isSealedText(stored)) return stored
    const plain = openWith(stored)
    if (plain !== null) plainCache.set(name, plain)
    return plain
  }
  Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
    const name = String(key)
    if (!isLocal(this) || !isOwn(name)) return raw.set.call(this, key, value)
    // Locked: what lies there is sealed and was not read — nothing goes over it.
    if (isGuarded(name) && lockedNow()) return
    const text = String(value)
    raw.set.call(this, name, formOf(name, text))
    plainCache.set(name, text)
  }
  Storage.prototype.removeItem = function (this: Storage, key: string) {
    if (isLocal(this)) {
      if (isGuarded(String(key)) && lockedNow()) return
      plainCache.delete(String(key))
    }
    return raw.remove.call(this, key)
  }
  // Everything goes but the way to the key: the pictures and copies in IndexedDB, which stay, are sealed with it too —
  // and so is what this page writes a moment later.
  Storage.prototype.clear = function (this: Storage) {
    const record = isLocal(this) ? raw.get.call(this, DEVICE_RECORD) : null
    raw.clear.call(this)
    if (!isLocal(this)) return
    plainCache.clear()
    if (record !== null) raw.set.call(this, DEVICE_RECORD, record)
  }
}

/**
 * Opens this device's key and seals with it whatever still lies readable (1.3.13) — before anything reads, so
 * `main.tsx` waits for it. What was readable is from a version before, from a page of one that is still open, or was
 * put there by hand. `lost`: something is sealed here that this device can no longer open; nothing is touched.
 */
export async function startDeviceKey(): Promise<'ready' | 'none' | 'lost'> {
  if (!raw) return 'none'
  const sealed = () => storedKeys(isOwn).some((key) => markOf(raw.get.call(localStorage, key) ?? '')?.by === 'device')
  // Whatever goes wrong: where something lies sealed, Sondra must not start as if there were nothing.
  const answer = await openDeviceKey(rawStore, sealed).catch(() => (sealed() ? ({ state: 'lost', kind: 'browser' } as const) : ({ state: 'none' } as const)))
  if (answer.state !== 'ready') {
    baseKind = answer.state === 'lost' ? answer.kind : null
    return answer.state
  }
  baseKey = answer.key
  baseKind = answer.kind
  tidied = answer.done
  plainCache.clear()
  takeCover(readMeta())
  // The lock's own record under the system's key: whoever copies the storage cannot even begin to try PINs on it.
  const meta = readMeta()
  if (meta) writeMeta(meta)
  // Left behind by a sweep the page was closed in.
  rawStore.remove(FILL)
  for (const key of storedKeys(isOwn)) {
    const stored = raw.get.call(localStorage, key)
    // Of a locked part it waits for the lock: what is guarded was sealed when the lock was set.
    if (stored === null || markOf(stored) || (isGuarded(key) && lockedNow())) continue
    try {
      raw.set.call(localStorage, key, formOf(key, stored))
    } catch {
      // No room even for this: as it was.
    }
  }
  publish()
  return 'ready'
}
const rawStore = {
  get: (key: string) => (raw ? raw.get.call(localStorage, key) : null),
  set: (key: string, value: string) => void raw?.set.call(localStorage, key, value),
  remove: (key: string) => void raw?.remove.call(localStorage, key),
  keys: () => storedKeys(() => true),
}
/** Before `startDeviceKey`: what the Windows app holds while the small storage is written anew (`storageRewrite.ts`). */
export const settleSmallStorage = (): Promise<void> => putValuesBack(rawStore)
/** After it: true when the page is about to load again. Only where everything is sealed — else it would begin readable. */
export const rewriteSmallStorage = (): Promise<boolean> => (baseKey ? rewriteIfDue(rawStore, (key, value) => !isOwn(key) || markOf(value) !== null) : Promise.resolve(false))
let tidied: Tidied | null = null
/**
 * Once after an update from before 1.3.13: the copies beside `localStorage`, the pictures and the last session, sealed —
 * and then what they were before, gone from the browser's files as well.
 */
export async function sealOldCopies(): Promise<void> {
  if (!baseKey || !tidied) return
  const done = tidied
  tidied = null
  if (!done.moved) {
    if (!(await resealCopies(undefined, false))) return
    markDone(rawStore, 'moved')
  }
  if (!done.swept && (await sweepOldBytes())) markDone(rawStore, 'swept')
  if (!done.values && (smallStorageClean() || (await sweepValues(rawStore)))) markDone(rawStore, 'values')
}
/** The device's key is gone for good: what it sealed goes, and Sondra starts anew (`LostKey.tsx`). */
export async function startAnew(): Promise<void> {
  if (!raw) return
  // What the lock sealed opens with the lock, as long as its record can be read.
  const kept = readMeta()
  if (kept) takeCover(kept)
  const stays = (area: VaultArea) => kept !== null && covers(area)
  for (const key of storedKeys(isOwn)) if (!kept || markOf(raw.get.call(localStorage, key) ?? '')?.by !== 'lock') raw.remove.call(localStorage, key)
  if (!kept) for (const key of [META, FAILS, SCOPE_NEWS]) raw.remove.call(localStorage, key)
  await dropDatabases(['sondra-sitzung', ...(stays('gallery') ? [] : ['sondra-galerie']), ...(stays('lists') ? [] : ['sondra-lesen-cache', 'sondra-lesen-daten', 'sondra-datenbank']), ...(kept ? [] : ['sondra-tresor'])])
  await dropBrowserKey()
  raw.remove.call(localStorage, DEVICE_RECORD)
}
async function dropDatabases(names: string[]): Promise<void> {
  for (const name of names) {
    await new Promise<void>((resolve) => {
      try {
        const request = indexedDB.deleteDatabase(name)
        request.onsuccess = request.onerror = request.onblocked = () => resolve()
      } catch {
        resolve()
      }
    })
  }
}

/** Every guarded key in `localStorage` as it is stored. */
const guardedKeys = (): string[] => storedKeys(isGuarded)
function storedKeys(take: (key: string) => boolean): string[] {
  if (!raw) return []
  const keys: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = raw.key.call(localStorage, i)
    if (key && take(key)) keys.push(key)
  }
  return keys
}

/* -- The PIN --------------------------------------------------------------------------------------------- */

function readMeta(): VaultMeta | null {
  try {
    const lying = raw ? raw.get.call(localStorage, META) : localStorage.getItem(META)
    const text = lying && openWith(lying)
    const meta = text ? (JSON.parse(text) as VaultMeta) : null
    return meta && meta.v === 1 && typeof meta.salt === 'string' && typeof meta.wrapped === 'string' ? meta : null
  } catch {
    return null
  }
}
function takeCover(meta: VaultMeta | null): void {
  scopeNow = meta?.scope ?? 'all'
  areasNow = new Set(Array.isArray(meta?.areas) ? meta.areas : DEFAULT_AREAS)
}
function writeMeta(meta: VaultMeta | null): void {
  if (!raw) return
  takeCover(meta)
  // Only where the system keeps the device's key: a browser's lies in the same profile, and must not be one more thing
  // the lock can be lost with.
  if (meta) raw.set.call(localStorage, META, baseKey && baseKind !== 'browser' ? written('device', baseKey, JSON.stringify(meta), false) : JSON.stringify(meta))
  else raw.remove.call(localStorage, META)
}

async function wrapKey(pin: string, salt: Uint8Array, rounds: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
async function wrap(pin: string, key: Uint8Array, idle: number, method: VaultMethod): Promise<VaultMeta> {
  const salt = random(16)
  const iv = random(12)
  const kek = await wrapKey(pin, salt, ROUNDS)
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, kek, key as BufferSource))
  const both = new Uint8Array(12 + wrapped.length)
  both.set(iv)
  both.set(wrapped, 12)
  const digits = /^\d+$/.test(pin)
  // A pattern keeps no length: how many dots it has is part of what is not said.
  return { v: 1, rounds: ROUNDS, salt: b64(salt), wrapped: b64(both), idle, digits, method, kid: await keyId(key), ...(digits && method === 'pin' ? { length: pin.length } : {}) }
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
  // A PIN set with 1.2.21 kept no length: learnt now, so the dots are right next time.
  if (methodOf(meta) === 'pin' && !meta.length && /^\d+$/.test(pin)) writeMeta({ ...meta, length: pin.length })
  opened(key)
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

const methodOf = (meta: Pick<VaultMeta, 'method' | 'digits'>): VaultMethod => (meta.method === 'pattern' || meta.method === 'password' || meta.method === 'pin' ? meta.method : meta.digits ? 'pin' : 'password')
/** How the account's shared secret is entered. */
export const lockMethod = (lock: SharedLock): VaultMethod => methodOf(lock)

export interface VaultSettings {
  idle: number
  digits: boolean
  length: number | null
  bio: BioRecord['kind'] | null
  shared: number | null
  method: VaultMethod
  scope: VaultScope
  areas: VaultArea[]
  flip: boolean
  /** Shorter than what is asked for today (`LEAST`). */
  weak: boolean
}

/** The settings of the PIN, when one is set. */
export function vaultSettings(): VaultSettings | null {
  const meta = readMeta()
  return meta ? { method: methodOf(meta), scope: meta.scope ?? 'all', areas: [...(meta.areas ?? DEFAULT_AREAS)], flip: meta.flip === true, idle: meta.idle, digits: meta.digits === true, length: meta.digits && meta.length ? meta.length : null, bio: meta.bio?.kind ?? null, shared: meta.shared?.at ?? null, weak: meta.digits === true && (meta.length ?? Infinity) < LEAST[methodOf(meta)] } : null
}

/* -- One PIN for every device (1.3.1, the Drive side in `vaultShare.ts`) ------------------------------------- */

/** What travels to Drive: the wrapped key and how to unwrap it — never the fingerprint's copy, which is this device's. */
export type SharedLock = Pick<VaultMeta, 'v' | 'rounds' | 'salt' | 'wrapped' | 'digits' | 'length' | 'method' | 'kid'>

/** This device's PIN as the others take it; null without a PIN. */
export function lockToShare(): SharedLock | null {
  const meta = readMeta()
  if (!meta) return null
  return { v: 1, rounds: meta.rounds, salt: meta.salt, wrapped: meta.wrapped, method: methodOf(meta), ...(meta.digits ? { digits: true } : {}), ...(meta.length ? { length: meta.length } : {}), ...(meta.kid ? { kid: meta.kid } : {}) }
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
 *
 * `other`: the record wraps another key — the lock was taken away and a new one set while this device was not looking.
 * Taken over like a changed PIN, it would leave everything here sealed with a key nobody has any more (before 1.3.13
 * it did). This device then keeps its own lock, and the account's is offered. `later`: that cannot be told while locked.
 */
export async function takeSharedChange(lock: SharedLock, at: number): Promise<'taken' | 'other' | 'later'> {
  const meta = readMeta()
  if (!meta?.shared) return 'taken'
  if (lock.kid) {
    const mine = meta.kid ?? (dataKey ? await keyId(dataKey) : null)
    if (!mine) return 'later'
    if (mine !== lock.kid) {
      markShared(null)
      return 'other'
    }
  }
  writeMeta({ ...meta, rounds: lock.rounds, salt: lock.salt, wrapped: lock.wrapped, digits: lock.digits === true, method: methodOf(lock), ...(lock.length ? { length: lock.length } : { length: undefined }), ...(lock.kid ? { kid: lock.kid } : {}), shared: { at } })
  return 'taken'
}

/* -- The key for the account's lists in Drive (1.3.13, `driveSeal.ts`) ---------------------------------------- */

async function derived(key: Uint8Array, what: string, bits: number): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey('raw', key as BufferSource, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode(what) }, base, bits))
}
const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
/** A name for a data key that says nothing about it: two locks with the same one wrap the same key. */
const keyId = async (key: Uint8Array): Promise<string> => hex(await derived(key, 'sondra-kennung', 64))

export interface AccountKey {
  id: string
  key: Uint8Array
}
const DRIVE_KEYS = 'sondra:drive:siegel'
let account: { from: Uint8Array; made: AccountKey } | null = null
/** What this device's lists in Drive are sealed with now: null without a lock for all devices, and while it is shut. */
export async function accountKey(): Promise<AccountKey | null> {
  if (!dataKey || !readMeta()?.shared) return null
  if (account?.from !== dataKey) {
    const from = dataKey
    account = { from, made: { id: await keyId(from), key: await derived(from, 'sondra-drive-listen', 256) } }
    if (from !== dataKey) return null
  }
  const { made } = account
  const known = keptKeys()
  if (known[0]?.id !== made.id) {
    try {
      localStorage.setItem(DRIVE_KEYS, JSON.stringify([made, ...known.filter((entry) => entry.id !== made.id)].slice(0, 4).map(({ id, key }) => ({ id, key: b64(key) }))))
    } catch {
      // Then it is known as long as the lock is.
    }
  }
  return made
}
function keptKeys(): AccountKey[] {
  try {
    return (JSON.parse(localStorage.getItem(DRIVE_KEYS) ?? '[]') as { id: string; key: string }[]).map(({ id, key }) => ({ id, key: unb64(key) }))
  } catch {
    return []
  }
}
/** That one, and those of before: what was sealed with them can still be opened, and laid down anew. */
export function accountKeysKnown(): AccountKey[] {
  const now = account && dataKey === account.from ? [account.made] : []
  return [...now, ...keptKeys().filter((entry) => entry.id !== now[0]?.id)]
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
  // What is locked is this device's own choice; a device without a PIN begins with the two tabs.
  const scope = readMeta()?.scope ?? 'tabs'
  const areas = readMeta()?.areas ?? [...DEFAULT_AREAS]
  const flip = readMeta()?.flip
  const hadBio = Boolean(readMeta()?.bio)
  openingKey = old
  dataKey = key
  scopeNow = scope
  areasNow = new Set(areas)
  const next: VaultMeta = { v: 1, rounds: lock.rounds, salt: lock.salt, wrapped: lock.wrapped, idle, scope, areas, ...(flip ? { flip } : {}), method: methodOf(lock), digits: lock.digits === true, ...(lock.length ? { length: lock.length } : {}), kid: await keyId(key), shared: { at } }
  // The way to the key lies there before anything is sealed with it.
  if (!old) writeMeta(next)
  try {
    rewriteLocal()
    await resealCopies()
  } finally {
    openingKey = null
  }
  if (hadBio) await forgetFingerprint()
  writeMeta(next)
  gated = false
  publish()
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
    rewriteLocal()
    await resealCopies()
  } finally {
    // The record goes first: between the two nothing may count as locked, or what is written then would be dropped.
    writeMeta(null)
    openingKey = null
  }
  gated = false
  await forgetFingerprint()
  publish()
  return true
}

/** Whether coming back after `idle` minutes locks something now: a PIN with minutes, given, and not locked already. */
export const armed = (): boolean => dataKey !== null && !gated && (readMeta()?.idle ?? 0) > 0
/** Forgets the data key: the page starts again and asks for the PIN. */
export function lockNow(): void {
  // The key stays until the page is gone: what is written while it unloads must still be sealed.
  window.location.reload()
}
export function setVaultFlip(flip: boolean): void {
  const meta = readMeta()
  if (!meta || !dataKey) return
  writeMeta({ ...meta, flip })
  publish()
}
export function setVaultIdle(idle: number): void {
  const meta = readMeta()
  if (!meta || !dataKey) return
  writeMeta({ ...meta, idle })
  publish()
}

/**
 * Runs once the guarded data changed form: the copies beside `localStorage` are written again — `lists` the database
 * and „Lesen“ (`lesenStore`, `sondraDb`), `files` the pictures and the cover cache (1.3.10).
 */
type Reseal = 'lists' | 'files'
const resealers = new Map<() => Promise<void>, Reseal>()
export function onReseal(job: () => Promise<void>, kind: Reseal = 'lists'): () => void {
  resealers.set(job, kind)
  return () => resealers.delete(job)
}
/** The parts with copies of their own may not be loaded yet (the gallery is, once it is opened): `main.tsx` says how. */
let loadHolders: () => Promise<unknown> = async () => undefined
export function setCopyHolders(load: () => Promise<unknown>): void {
  loadHolders = load
}
async function resealCopies(only?: Reseal, sweep = !only): Promise<boolean> {
  let all = true
  await loadHolders().catch(() => (all = false))
  for (const [job, kind] of resealers)
    if (!only || kind === only)
      await job().catch((error) => {
        all = false
        console.error('Sperre: eine Kopie liess sich nicht neu schreiben', error)
      })
  // What lay there before — readable, or under the key that no longer counts.
  if (sweep) void sweepOldBytes().then(() => sweepValues(rawStore))
  return all
}

/** Rewrites every guarded key of `localStorage` as the vault now says: under the lock's key, or under this device's. */
function rewriteLocal(): void {
  if (!raw) return
  for (const key of guardedKeys()) {
    const stored = raw.get.call(localStorage, key)
    const plain = stored === null ? null : openWith(stored)
    if (plain === null) continue
    try {
      raw.set.call(localStorage, key, formOf(key, plain))
    } catch {
      if (key === FILE_KEY) continue
      // Too big for this browser once sealed: the copy in IndexedDB (sealed below) stays.
      raw.remove.call(localStorage, key)
    }
  }
  plainCache.clear()
}

/** Sets a new PIN — or, with one already given, changes it. Everything guarded is sealed at once. */
export async function setPin(pin: string, idle = 0, { method, scope = 'tabs', areas = DEFAULT_AREAS }: { method?: VaultMethod; scope?: VaultScope; areas?: readonly VaultArea[] } = {}): Promise<void> {
  if (vaultSet() && !dataKey) throw new Error('locked')
  const key = dataKey ?? random(32)
  const before = readMeta()
  const meta = await wrap(pin, key, before?.idle ?? idle, method ?? (/^\d+$/.test(pin) ? 'pin' : 'password'))
  const fresh = !dataKey
  dataKey = key
  // Whoever just chose it is here: what is locked by itself shows until the lock closes.
  if (fresh) privateOpen = true
  // A new PIN wraps the same data key: the fingerprint's copy stays good, and a PIN shared with the account stays
  // shared (the next write to Drive carries the new wrapping).
  writeMeta({ ...meta, scope: before?.scope ?? scope, areas: before?.areas ?? [...areas], ...(before?.flip ? { flip: true } : {}), ...(before?.bio ? { bio: before.bio } : {}), ...(before?.shared ? { shared: before.shared } : {}) })
  publish()
  if (fresh) {
    rewriteLocal()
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
  // From a page that was locked: the stores read what they hold first, or their empty lists would be written plain.
  if (!dataKey) opened(key)
  dataKey = null
  openingKey = key
  try {
    rewriteLocal()
    await resealCopies()
  } finally {
    writeMeta(null)
    openingKey = null
  }
  gated = false
  await forgetFingerprint()
  publish()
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
  await loadHolders().catch(() => undefined)
  const lists = covers('lists')
  for (const key of guardedKeys()) raw.remove.call(localStorage, key)
  await dropDatabases(['sondra-tresor', ...(lists ? ['sondra-lesen-daten', 'sondra-datenbank'] : [])])
  for (const job of forgetters) await job().catch(() => undefined)
  await forgetFingerprint()
  writeMeta(null)
  raw.remove.call(localStorage, FAILS)
  dataKey = null
  gated = false
  plainCache.clear()
  publish()
}

/* -- The fingerprint (1.2.22) ------------------------------------------------------------------------------- */

/** A host a passkey can belong to: not an address (the Windows app runs on 127.0.0.1, where WebAuthn refuses). */
const passkeyHost = () => typeof location !== 'undefined' && location.protocol === 'https:' && !/^[\d.]+$|^\[|^localhost$/.test(location.hostname)

/** What the device was asked for last: whether it can tell a face, a finger (the app says it from 1.3.9 on). */
let senses: { face: boolean; finger: boolean } | null = null

/** What this device offers: the app's Keystore, a browser's platform passkey (PRF is learnt when it is set up), or nothing. */
export async function fingerprintOffered(): Promise<BioRecord['kind'] | null> {
  if (ANDROID_BRIDGE) {
    const answer = await ANDROID_BRIDGE.fingerprint('state').catch(() => null)
    if (typeof answer?.face === 'boolean' || typeof answer?.finger === 'boolean') senses = { face: answer.face === true, finger: answer.finger === true }
    return answer?.ok && answer.state === 'ok' ? 'android' : null
  }
  if (!passkeyHost() || typeof PublicKeyCredential === 'undefined') return null
  try {
    return (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()) ? 'webauthn' : null
  } catch {
    return null
  }
}

/**
 * How this device recognises a person, in its own words: a finger, a face, or both (1.3.9: „face scan wenn supportet“).
 * The device decides which it takes — Sondra never sees either.
 */
export function bioName(): { name: string; with: string; icon: 'finger' | 'face' } {
  if (ANDROID_BRIDGE) {
    if (senses?.face && senses.finger) return { name: 'Fingerabdruck oder Gesicht', with: 'Mit Fingerabdruck oder Gesicht', icon: 'finger' }
    if (senses?.face) return { name: 'Gesicht', with: 'Mit Gesicht', icon: 'face' }
    return { name: 'Fingerabdruck', with: 'Mit Fingerabdruck', icon: 'finger' }
  }
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
  if (/iPhone|iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return { name: 'Face ID oder Touch ID', with: 'Mit Face ID oder Touch ID', icon: 'face' }
  if (/Macintosh/.test(agent)) return { name: 'Touch ID', with: 'Mit Touch ID', icon: 'finger' }
  if (/Windows/.test(agent)) return { name: 'Windows Hello', with: 'Mit Windows Hello', icon: 'face' }
  return { name: 'Fingerabdruck oder Gesicht', with: 'Mit Fingerabdruck oder Gesicht', icon: 'finger' }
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
        user: { id: random(16) as BufferSource, name: 'Sondra-Sperre', displayName: 'Sondra · Sperre' },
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
  opened(key)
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
