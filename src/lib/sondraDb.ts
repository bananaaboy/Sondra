/**
 * Sondra's one database on this device: the Merkliste and „Lesen“ in one
 * SQLite file (`Sondra.sqlite`, the same tables as the file in Drive —
 * `lib/sqlite.ts`). It is written 1.5 s after any change in either, when the
 * page is left or hidden, and at once when „Speichern“ is pressed; in this
 * browser to IndexedDB (`sondra-datenbank`), in the Windows app also as a file
 * in the app's data folder (`desktop/durable.mjs`).
 *
 * Why not `localStorage` like the Merkliste's older copy (`sondra:sqlite_db`):
 * the covers of „Lesen“ are pictures, and `localStorage` holds a few megabytes
 * for the whole site — a database that no longer fits was dropped without a
 * word. IndexedDB and the app's file have room.
 *
 * Read back when „Lesen“ opens (`lesenEntriesFromDb`): for each thing, the
 * newest of `localStorage`, the per-key copies and this database wins
 * (`hydrateLesen`). The Merkliste comes back from it only when this device
 * holds no list at all (its storage was cleared).
 */

import { create } from 'zustand'

import { localLesen } from './lesenDrive'
import { lesenFromTables, lesenToTables, type LesenFile } from './lesenMerge'
import { LESEN_KEYS, onLesenChange } from './lesenStore'
import { adoptRemovals, merkItems, merkRemovals, onMerkliste, setMerkItems, sqliteAppState, type SavedLinkItem } from './merkliste'
import { coerceToSqliteBytes, deserializeSondraSqlite, serializeSondraSqlite, type SqliteMerklisteSnapshot } from './sqlite'

export const DB_NAME = 'Sondra.sqlite'
const IDB = 'sondra-datenbank'
const STORE = 'dateien'
const DELAY = 1500

export interface SavedInfo {
  at: number
  bytes: number
  /** Kept in this browser (IndexedDB). */
  device: boolean
  /** Kept as a file by the Windows app; null outside the app. */
  app: boolean | null
}

interface DbState {
  saved: SavedInfo | null
  saving: boolean
  /** Said when a write failed, until the next one goes through. */
  problem: string | null
}

export const useSondraDb = create<DbState>(() => ({ saved: null, saving: false, problem: null }))

type AppDurable = (action: string, ...args: unknown[]) => Promise<unknown>
const appStore = (): AppDurable | null => (typeof window === 'undefined' ? null : ((window.sondraApp as { durable?: AppDurable } | undefined)?.durable ?? null))

/* -- IndexedDB ----------------------------------------------------------------------------------- */

let opened: Promise<IDBDatabase | null> | null = null
function openIdb(): Promise<IDBDatabase | null> {
  opened ??= new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const request = indexedDB.open(IDB, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opened
}

async function idbWrite(bytes: Uint8Array, at: number): Promise<boolean> {
  const handle = await openIdb()
  if (!handle) return false
  return new Promise((resolve) => {
    try {
      const tx = handle.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put({ bytes, at }, DB_NAME)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
      tx.onabort = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

async function idbRead(): Promise<Uint8Array | null> {
  const handle = await openIdb()
  if (!handle) return null
  return new Promise((resolve) => {
    try {
      const request = handle.transaction(STORE, 'readonly').objectStore(STORE).get(DB_NAME)
      request.onsuccess = () => {
        const value = request.result as { bytes?: unknown } | undefined
        resolve(value?.bytes instanceof Uint8Array ? value.bytes : null)
      }
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

/* -- Building and saving ------------------------------------------------------------------------- */

/** The whole database as it stands now: the Merkliste (with this device's covers) and „Lesen“. */
export function buildSondraDb(at = Date.now()): Uint8Array {
  const lesen = localLesen()
  lesen.savedAt = at
  return serializeSondraSqlite({
    items: merkItems() as unknown as Record<string, unknown>[],
    removed: merkRemovals(),
    appState: sqliteAppState(),
    lesen: lesenToTables(lesen),
  })
}

let timer: ReturnType<typeof setTimeout> | null = null
let writing: Promise<SavedInfo> | null = null

/** Writes the database now — in this browser and, in the app, as its file. */
export function saveSondraDb(): Promise<SavedInfo> {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  const job = (writing ?? Promise.resolve(null as unknown as SavedInfo)).then(async () => {
    const at = Date.now()
    useSondraDb.setState({ saving: true })
    let bytes: Uint8Array
    try {
      bytes = buildSondraDb(at)
    } catch {
      const info: SavedInfo = { at, bytes: 0, device: false, app: null }
      useSondraDb.setState({ saving: false, problem: 'Die Datenbank liess sich nicht zusammenstellen.' })
      return info
    }
    const store = appStore()
    const [device, app] = await Promise.all([
      idbWrite(bytes, at),
      store
        ? store('db-write', bytes).then(
            (answer) => answer === true,
            () => false,
          )
        : Promise.resolve(null),
    ])
    const info: SavedInfo = { at, bytes: bytes.byteLength, device, app }
    const failed = !device && app !== true
    useSondraDb.setState({
      saving: false,
      saved: failed ? useSondraDb.getState().saved : info,
      problem: failed ? 'Speichern ging nicht: Der Browser nimmt gerade nichts an (privates Fenster oder voller Speicher).' : null,
    })
    return info
  })
  writing = job.finally(() => {
    if (writing === job) writing = null
  }) as Promise<SavedInfo>
  return job
}

function schedule(): void {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void saveSondraDb()
  }, DELAY)
}

function flush(): void {
  if (timer) void saveSondraDb()
}

let started = false
/** Keeps the database in step from now on; called once at the start. */
export function startSondraDb(): void {
  if (started || typeof window === 'undefined') return
  started = true
  onLesenChange(schedule)
  onMerkliste(schedule)
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
  void restoreMerkliste()
}

/* -- Reading back ------------------------------------------------------------------------------- */

/** The newest database on this device (this browser's or the app's file), or null. */
export async function loadSondraDb(): Promise<SqliteMerklisteSnapshot<Record<string, unknown>> | null> {
  const store = appStore()
  const [fromIdb, fromApp] = await Promise.all([
    idbRead(),
    store
      ? store('db-read').then(
          (answer) => (answer instanceof Uint8Array ? answer : null),
          () => null,
        )
      : Promise.resolve(null),
  ])
  let best: SqliteMerklisteSnapshot<Record<string, unknown>> | null = null
  for (const bytes of [fromIdb, fromApp]) {
    if (!bytes || !coerceToSqliteBytes(bytes)) continue
    try {
      const snapshot = deserializeSondraSqlite(bytes)
      if (!best || (snapshot.lesen?.savedAt ?? 0) > (best.lesen?.savedAt ?? 0)) best = snapshot
    } catch {
      // A damaged copy is passed over.
    }
  }
  return best
}

/** „Lesen“ from the database, as the entries `hydrateLesen` weighs against its other copies. */
export async function lesenEntriesFromDb(): Promise<Record<string, { value: string; at: number }>> {
  const snapshot = await loadSondraDb()
  if (!snapshot?.lesen) return {}
  return lesenEntries(lesenFromTables(snapshot.lesen))
}

/** A file of „Lesen“ as the keys `lesenStore` keeps, each stamped with the time it was saved. */
export function lesenEntries(file: LesenFile): Record<string, { value: string; at: number }> {
  const at = file.savedAt
  const entries: Record<string, { value: string; at: number }> = {
    'sondra:lesen:stand': { value: JSON.stringify(file.stands), at },
    'sondra:lesen:entfernt': { value: JSON.stringify(file.removed), at },
    'sondra:lesen:serien': { value: JSON.stringify(file.series), at },
    'sondra:comick:links': { value: JSON.stringify(file.comickLinks), at },
  }
  if (file.settings) entries['sondra:lesen:einstellungen'] = { value: file.settings.value, at: Math.min(at, file.settings.at || at) }
  for (const key of Object.keys(entries)) if (!(LESEN_KEYS as readonly string[]).includes(key)) delete entries[key]
  return entries
}

/** A device whose storage was cleared gets its Merkliste back from the database — never over a list it holds. */
async function restoreMerkliste(): Promise<void> {
  if (merkItems().length > 0 || Object.keys(merkRemovals()).length > 0) return
  const snapshot = await loadSondraDb()
  if (!snapshot || snapshot.items.length === 0) return
  if (merkItems().length > 0 || Object.keys(merkRemovals()).length > 0) return
  setMerkItems(snapshot.items as unknown as SavedLinkItem[])
  adoptRemovals(snapshot.removed ?? {})
}
