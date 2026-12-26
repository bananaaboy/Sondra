/**
 * This device's own key (1.3.13: „alles soll verschlüsselt sein, wo verschlüsselt werden kann“).
 *
 * Until now only what a lock covered lay encrypted; without a PIN everything Sondra remembers was readable text in the
 * browser's storage — the Merkliste as much as the token of a sign-in. Now 32 random bytes seal all of it, lock or no
 * lock (`vault.ts` does the sealing). Nobody is asked for anything: the key is made at the first start and lies here
 * only wrapped, by the best thing this device has:
 *
 * - `windows`: the system's store (Electron's `safeStorage`, DPAPI) — bound to this Windows account on this computer.
 *   A copy of the data folder opens nowhere else.
 * - `android`: a key in the Android Keystore (`DeviceKey.java`) that never leaves the phone's secure hardware.
 * - `browser`: a key of the browser's own (WebCrypto, not extractable) in IndexedDB. No page and no script can read it
 *   out — but the browser keeps it in the same profile on the disk, so somebody with a **copy of the whole profile**
 *   has it too. Against that only the lock helps, whose key is nowhere. The portable app uses this one as well: its
 *   folder is meant to be carried from one computer to another.
 *
 * What was made as `browser` moves to the app's store as soon as the app offers one (an update). A key that can no
 * longer be opened is said (`lost`) and nothing is written over what it sealed: `components/LostKey.tsx` asks.
 */
import { ANDROID_BRIDGE } from './android'
import { b64, random, unb64 } from './sealing'

/** Where the wrapped key lies; readable, like the lock's record. */
export const DEVICE_RECORD = 'sondra:geraeteschluessel'
const DB = 'sondra-geraeteschluessel'
const STORE = 'huelle'

export type DeviceKeyKind = 'windows' | 'android' | 'browser'
interface DeviceRecord {
  v: 1
  kind: DeviceKeyKind
  /** base64 */
  wrapped: string
  /** What lay readable beside `localStorage` before 1.3.13 has been sealed. */
  moved?: boolean
  /** … and is gone from the files of the browser's databases too (`sweep.ts`), and from those of `localStorage`. */
  swept?: boolean
  values?: boolean
}
/** What an update from before 1.3.13 does once, each by itself: a page closed in between goes on with the next one. */
export type TidyStep = 'moved' | 'swept' | 'values'
export type Tidied = Readonly<Record<TidyStep, boolean>>
const NOTHING_YET: Tidied = { moved: false, swept: false, values: false }
export type DeviceKeyAnswer = { state: 'ready'; key: Uint8Array; kind: DeviceKeyKind; done: Tidied } | { state: 'none' } | { state: 'lost'; kind: DeviceKeyKind }

/** `localStorage` past the shim. */
export interface RawStore {
  get(key: string): string | null
  set(key: string, value: string): void
}

const within = <T>(work: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([work.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])

/* -- The apps ------------------------------------------------------------------------------------------------- */

type AppKey = (action: 'wrap' | 'unwrap', value: string) => Promise<{ ok: boolean; value?: string } | null>
function appKey(): { kind: 'windows' | 'android'; ask: AppKey } | null {
  if (typeof window === 'undefined') return null
  const desktop = (window.sondraApp as { deviceKey?: AppKey } | undefined)?.deviceKey
  if (typeof desktop === 'function') return { kind: 'windows', ask: desktop }
  // An app before 1.3.13 answers `rejected`: then the browser's own key, until it is updated.
  if (ANDROID_BRIDGE) return { kind: 'android', ask: (action, value) => ANDROID_BRIDGE!.deviceKey(action, value) }
  return null
}

/* -- The browser ------------------------------------------------------------------------------------------------ */

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('kein IndexedDB'))
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('blockiert'))
  })
}
async function browserKey(make: boolean): Promise<CryptoKey | null> {
  const db = await openDb()
  try {
    const read = () =>
      new Promise<CryptoKey | null>((resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).get('schluessel')
        request.onsuccess = () => resolve(request.result instanceof CryptoKey ? request.result : null)
        request.onerror = () => reject(request.error)
      })
    const known = await read()
    if (known || !make) return known
    const fresh = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await new Promise<void>((resolve, reject) => {
      // On the disk before anything is sealed with it: `strict` where the browser knows the word.
      const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' })
      tx.objectStore(STORE).put(fresh, 'schluessel')
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('nicht gespeichert'))
    })
    // Read back: what counts is the one that lies there.
    return await read()
  } finally {
    db.close()
  }
}
async function browserWrap(key: Uint8Array): Promise<string | null> {
  const wrapper = await browserKey(true)
  if (!wrapper) return null
  const iv = random(12)
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, wrapper, key as BufferSource))
  const both = new Uint8Array(12 + sealed.length)
  both.set(iv)
  both.set(sealed, 12)
  return b64(both)
}
async function browserUnwrap(wrapped: string): Promise<Uint8Array | null> {
  const wrapper = await browserKey(false)
  if (!wrapper) return null
  const both = unb64(wrapped)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: both.subarray(0, 12) as BufferSource }, wrapper, both.subarray(12) as BufferSource))
}

/* -- Wrapping and opening --------------------------------------------------------------------------------------- */

async function wrap(kind: DeviceKeyKind, key: Uint8Array): Promise<string | null> {
  // A browser whose database never answers must not keep Sondra from starting.
  if (kind === 'browser') return within(browserWrap(key), 4000)
  const answer = await within(appKey()!.ask('wrap', b64(key)), 5000)
  return answer?.ok && typeof answer.value === 'string' ? answer.value : null
}
async function unwrap(kind: DeviceKeyKind, wrapped: string): Promise<Uint8Array | null> {
  // The phone's Keystore is known to stumble once in a while: asked again before anything is called lost.
  for (let tries = 0; tries < 3; tries += 1) {
    if (tries > 0) await new Promise((resolve) => setTimeout(resolve, 250 * tries))
    try {
      if (kind === 'browser') {
        const key = await within(browserUnwrap(wrapped), 4000)
        if (key?.length === 32) return key
        continue
      }
      const app = appKey()
      if (app?.kind !== kind) return null
      const answer = await within(app.ask('unwrap', wrapped), 8000)
      const key = answer?.ok && typeof answer.value === 'string' ? unb64(answer.value) : null
      if (key?.length === 32) return key
    } catch {
      // once more
    }
  }
  return null
}
const same = (a: Uint8Array, b: Uint8Array | null) => b !== null && a.length === b.length && a.every((byte, i) => byte === b[i])

function readRecord(store: RawStore): DeviceRecord | null {
  try {
    const record = JSON.parse(store.get(DEVICE_RECORD) ?? 'null') as DeviceRecord | null
    return record?.v === 1 && typeof record.wrapped === 'string' && typeof record.kind === 'string' ? record : null
  } catch {
    return null
  }
}
/** Wraps `key` the given way and writes the record — only when what was wrapped opens again. */
async function settle(store: RawStore, kind: DeviceKeyKind, key: Uint8Array, moved: boolean): Promise<boolean> {
  const wrapped = await wrap(kind, key)
  if (!wrapped || !same(key, await unwrap(kind, wrapped))) return false
  const text = JSON.stringify({ v: 1, kind, wrapped, ...(moved ? { moved } : {}) } satisfies DeviceRecord)
  try {
    store.set(DEVICE_RECORD, text)
    return store.get(DEVICE_RECORD) === text
  } catch {
    return false
  }
}

/** One window at a time: two that start together must not each make a key. */
const alone = <T>(work: () => Promise<T>): Promise<T> => (typeof navigator !== 'undefined' && navigator.locks ? (navigator.locks.request('sondra-geraeteschluessel', work) as Promise<T>) : work())

/**
 * The key of this device, made if there is none yet. `none`: this browser keeps no key (a private window in some) —
 * then Sondra stores things as it did before 1.3.13. `sealed` says whether something lies there that only a device key
 * could have sealed.
 */
export function openDeviceKey(store: RawStore, sealed: () => boolean): Promise<DeviceKeyAnswer> {
  return alone(async (): Promise<DeviceKeyAnswer> => {
    const record = readRecord(store)
    if (!record) {
      if (sealed()) return { state: 'lost', kind: appKey()?.kind ?? 'browser' }
      const key = random(32)
      const app = appKey()
      if (app && (await settle(store, app.kind, key, false))) return { state: 'ready', key, kind: app.kind, done: NOTHING_YET }
      return (await settle(store, 'browser', key, false)) ? { state: 'ready', key, kind: 'browser', done: NOTHING_YET } : { state: 'none' }
    }
    const key = await unwrap(record.kind, record.wrapped)
    if (!key) return { state: 'lost', kind: record.kind }
    const app = appKey()
    if (record.kind === 'browser' && app && (await settle(store, app.kind, key, record.moved === true))) {
      // The app keeps it now; the browser's copy of the wrapper goes.
      await dropBrowserKey()
      return { state: 'ready', key, kind: app.kind, done: { ...NOTHING_YET, moved: record.moved === true } }
    }
    return { state: 'ready', key, kind: record.kind, done: { moved: record.moved === true, swept: record.swept === true, values: record.values === true } }
  })
}

/** Notes that the copies from before 1.3.13 have been sealed, and that their old bytes are gone. */
export function markDone(store: RawStore, what: TidyStep): void {
  const record = readRecord(store)
  if (record && !record[what]) store.set(DEVICE_RECORD, JSON.stringify({ ...record, [what]: true }))
}

/** The browser's wrapping key away. */
export function dropBrowserKey(): Promise<void> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(DB)
      request.onsuccess = request.onerror = request.onblocked = () => resolve()
    } catch {
      resolve()
    }
  })
}
