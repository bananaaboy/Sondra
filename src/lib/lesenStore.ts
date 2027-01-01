/**
 * Where „Lesen“ keeps what a person did there — the places in the chapters, the
 * stars, the covers, the settings of each series — so that it is still there
 * the next time, however the browser's storage behaves.
 *
 * `localStorage` stays the copy that is read at once, but it is small (five or
 * ten megabytes for the whole origin, which the Merkliste's covers share) and a
 * write that does not fit used to be dropped without a word. Every write now
 * goes, at the same moment, to IndexedDB too and, in the Windows app, to a file
 * of the app's own (`desktop/durable.mjs`). When the page opens, the newest of
 * the three wins (`hydrateLesen`), and `getLesen` answers from that winner even
 * where `localStorage` could not take it.
 *
 * Only what is read and chosen in „Lesen“ goes here — never a sign-in token.
 */

import { readAgain } from './readAgain'
import { onReseal, onVaultOpen, openText, sealText, vaultWritable } from './vault'

const DB = 'sondra-lesen-daten'
const STORE = 'werte'

/** Every key this keeps; nothing else is mirrored. */
export const LESEN_KEYS = ['sondra:lesen:stand', 'sondra:lesen:entfernt', 'sondra:lesen:serien', 'sondra:lesen:einstellungen', 'sondra:lesen:quelle', 'sondra:lesen:ansicht', 'sondra:comick:links', 'sondra:lesen:quellen', 'sondra:lesen:quellenweg', 'sondra:lesen:tagebuch'] as const

interface Entry {
  value: string
  at: number
}

type AppDurable = (action: 'read' | 'write', ...args: unknown[]) => Promise<unknown>
const appStore = (): AppDurable | null => (typeof window === 'undefined' ? null : ((window.sondraApp as { durable?: AppDurable } | undefined)?.durable ?? null))

/** What `hydrateLesen` found newer than `localStorage` — read in its place while localStorage cannot hold it. */
const restored = new Map<string, string>()
const atKey = (key: string) => `${key}@`
// Locked, nothing was read: what a store set meanwhile is not newer than what lies there.
onVaultOpen(() => restored.clear())

/** Told when something is kept (by whoever keeps it in step elsewhere). */
const listeners = new Set<(key: string) => void>()
export function onLesenChange(listener: (key: string) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** When a key was last kept here, as `setLesen` stamped it — 0 for a value that was never stamped. */
export function lesenTime(key: string): number {
  try {
    return Number(localStorage.getItem(atKey(key))) || 0
  } catch {
    return 0
  }
}

/** The value of a key: the restored one if there is one, else what `localStorage` holds. */
export function getLesen(key: string): string | null {
  if (restored.has(key)) return restored.get(key) ?? null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/* -- IndexedDB ------------------------------------------------------------------------------------ */

let db: Promise<IDBDatabase | null> | null = null
function openDb(): Promise<IDBDatabase | null> {
  if (db) return db
  db = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const request = indexedDB.open(DB, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return db
}

async function idbPut(key: string, entry: Entry): Promise<void> {
  if (!vaultWritable()) return
  const handle = await openDb()
  if (!handle) return
  await new Promise<void>((resolve) => {
    try {
      const transaction = handle.transaction(STORE, 'readwrite')
      // Sealed when a PIN is set (`vault.ts`), as everything „Lesen“ keeps beside localStorage.
      transaction.objectStore(STORE).put({ value: sealText(entry.value), at: entry.at }, key)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => resolve()
      transaction.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

async function idbAll(): Promise<Record<string, Entry>> {
  const handle = await openDb()
  if (!handle) return {}
  let found: Record<string, Entry> = {}
  const once = () =>
    new Promise<{ found: Record<string, Entry> } | null>((resolve) => {
      try {
        found = {}
        const tx = handle.transaction(STORE, 'readonly')
        const request = tx.objectStore(STORE).openCursor()
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) return resolve({ found })
          const entry = cursor.value as Partial<Entry>
          const value = typeof entry?.value === 'string' ? openText(entry.value) : null
          if (value !== null && typeof entry.at === 'number') found[String(cursor.key)] = { value, at: entry.at }
          cursor.continue()
        }
        request.onerror = tx.onabort = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  const all = await readAgain<Record<string, Entry> | null>(once, null)
  // Still not all of it: what could be read.
  return all ?? found
}

/** The app's files as plain entries: a sealed value is opened, one that cannot be is left out. */
function openEntries(entries: Record<string, Entry>): Record<string, Entry> {
  const out: Record<string, Entry> = {}
  for (const [key, entry] of Object.entries(entries)) {
    const value = typeof entry?.value === 'string' ? openText(entry.value) : null
    if (value !== null && typeof entry.at === 'number') out[key] = { value, at: entry.at }
  }
  return out
}

// A PIN set or taken away: every copy is written again, sealed or plain as the vault now says.
onReseal(async () => {
  const [fromDb, fromApp] = await lesenCopies()
  await Promise.all(Object.entries(fromDb).map(([key, entry]) => idbPut(key, entry)))
  await Promise.all(Object.entries(fromApp).map(([key, entry]) => appStore()?.('write', key, sealText(entry.value), entry.at)?.catch(() => undefined)))
})

/* -- Writing --------------------------------------------------------------------------------------- */

/**
 * Keeps a value: in `localStorage` (answers whether it took it), and at the same
 * moment in IndexedDB and, in the app, in its file — nothing waits for a timer.
 */
export function setLesen(key: string, value: string): boolean {
  // Locked (`vault.ts`): what lies there was not read, so nothing goes over it.
  if (!vaultWritable()) return true
  const at = Date.now()
  restored.delete(key)
  let kept = true
  try {
    localStorage.setItem(key, value)
    localStorage.setItem(atKey(key), String(at))
  } catch {
    kept = false
    // The next reads must not fall back to an older value `localStorage` still holds.
    restored.set(key, value)
  }
  void idbPut(key, { value, at })
  void appStore()?.('write', key, sealText(value), at)?.catch(() => undefined)
  for (const listener of listeners) listener(key)
  return kept
}

/* -- Reading it all back, once, when „Lesen“ opens ------------------------------------------------- */

function localEntry(key: string): Entry | null {
  try {
    const value = localStorage.getItem(key)
    if (value === null) return null
    return { value, at: Number(localStorage.getItem(atKey(key))) || 0 }
  } catch {
    return null
  }
}

/**
 * Takes, for each key, the newest of `localStorage`, IndexedDB, the app's
 * file and the SQLite database (`extra`), and makes it the one that is read. Answers the keys whose value changed,
 * so the caller reads those again. What only `localStorage` holds (from before
 * this existed) is copied to the other two.
 */
export async function hydrateLesen(extra: Record<string, Entry> = {}): Promise<string[]> {
  if (!vaultWritable()) return []
  const [fromDb, fromApp] = await Promise.all([
    idbAll(),
    (async () => {
      try {
        const answer = await appStore()?.('read')
        return answer && typeof answer === 'object' ? openEntries(answer as Record<string, Entry>) : {}
      } catch {
        return {}
      }
    })(),
  ])
  const changed: string[] = []
  for (const key of LESEN_KEYS) {
    const local = localEntry(key)
    let best: Entry | null = local
    // `extra`: the one SQLite database of this device (`sondraDb.ts`), stamped with the time it was saved.
    for (const other of [fromDb[key], fromApp[key], extra[key]]) {
      if (other && typeof other.value === 'string' && typeof other.at === 'number' && (!best || other.at > best.at)) best = other
    }
    if (!best) continue
    if (best !== local) {
      if (!local || local.value !== best.value) changed.push(key)
      restored.set(key, best.value)
      try {
        localStorage.setItem(key, best.value)
        localStorage.setItem(atKey(key), String(best.at))
        restored.delete(key)
      } catch {
        // Stays read from `restored`.
      }
    }
    // A copy that is missing or older is brought up to date.
    if (!fromDb[key] || fromDb[key].at < best.at) void idbPut(key, best)
    if (!fromApp[key] || fromApp[key].at < best.at) void appStore()?.('write', key, sealText(best.value), best.at)?.catch(() => undefined)
  }
  return changed
}

/** Every copy kept beside `localStorage` — IndexedDB's and the app's files —, key by key, for merging thing by thing. */
export async function lesenCopies(): Promise<Record<string, Entry>[]> {
  const [fromDb, fromApp] = await Promise.all([
    idbAll(),
    (async () => {
      try {
        const answer = await appStore()?.('read')
        return answer && typeof answer === 'object' ? openEntries(answer as Record<string, Entry>) : {}
      } catch {
        return {}
      }
    })(),
  ])
  return [fromDb, fromApp]
}
