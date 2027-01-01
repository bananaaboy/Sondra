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
 * Read back once at the start (`lesenReady`): every copy — `localStorage`,
 * the per-key copies and this database — merged thing by thing, before
 * anything writes „Lesen“ elsewhere. The Merkliste comes back from it only when this device
 * holds no list at all (its storage was cleared).
 */

import { create } from 'zustand'

import { lesenStep, localLesen } from './lesenDrive'
import { emptyLesen, lesenFromTables, lesenToTables, type LesenFile } from './lesenMerge'
import { BOOKS_GONE_KEY, BOOKS_KEY, readBookList, readGone, travellingBooks } from './bookList'
import { getLesen, hydrateLesen, LESEN_KEYS, lesenCopies, onLesenChange } from './lesenStore'
import { reloadSeriesPrefs } from './mangaSeries'
import { databaseBytes, type DatabaseBytes } from './databaseBytes'
import { foldPlaces } from './manga'
import { readAgain } from './readAgain'
import { whenNotReading } from './readingNow'
import { patience, removedText, standsText } from './placesText'
import { adoptRemovals, merkItems, merkRemovals, onMerkliste, setMerkItems, sqliteAppState, type SavedLinkItem } from './merkliste'
import { coerceToSqliteBytes, deserializeSondraSqlite, serializeSondraSqlite, type SqliteMerklisteSnapshot } from './sqlite'
import { bytesSealer, onReseal, onVaultOpen, openBytes, sealBytes, vaultWritable } from './vault'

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

/** `sealed`: as it is to lie there, under the lock's key or this device's (`vault.ts`). */
async function idbWrite(sealed: Uint8Array, at: number): Promise<boolean> {
  const handle = await openIdb()
  if (!handle) return false
  return new Promise((resolve) => {
    try {
      const tx = handle.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put({ bytes: sealed, at }, DB_NAME)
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
  const once = () =>
    new Promise<{ found: Uint8Array | null } | null>((resolve) => {
      try {
        const tx = handle.transaction(STORE, 'readonly')
        const request = tx.objectStore(STORE).get(DB_NAME)
        request.onsuccess = () => {
          const value = request.result as { bytes?: unknown } | undefined
          resolve({ found: value?.bytes instanceof Uint8Array ? openBytes(value.bytes) : null })
        }
        request.onerror = tx.onabort = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  return readAgain(once, null)
}

/* -- Building and saving ------------------------------------------------------------------------- */

/** Everything as it stands now: the Merkliste (with this device's covers) and „Lesen“. */
function snapshotNow(at: number): SqliteMerklisteSnapshot<Record<string, unknown>> {
  foldPlaces()
  const lesen = localLesen()
  lesen.savedAt = at
  return {
    items: merkItems() as unknown as Record<string, unknown>[],
    removed: merkRemovals(),
    appState: sqliteAppState(),
    lesen: lesenToTables(lesen),
  }
}
export const buildSondraDb = (at = Date.now()): Uint8Array => serializeSondraSqlite(snapshotNow(at))

let timer: ReturnType<typeof setTimeout> | null = null
let writing: Promise<SavedInfo> | null = null

/** Writes the database now — in this browser and, in the app, as its file. */
export function saveSondraDb(): Promise<SavedInfo> {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  const job = (writing ?? Promise.resolve(null as unknown as SavedInfo)).then(async () => {
    // Locked: the list and „Lesen“ were not read, the database would be written empty over what it holds.
    if (!vaultWritable()) return { at: Date.now(), bytes: 0, device: false, app: null }
    // Never before „Lesen“ has read back what it keeps: the database would hold the browser's (maybe empty) copy.
    await lesenReady()
    const at = Date.now()
    useSondraDb.setState({ saving: true })
    let built: DatabaseBytes
    try {
      const sealer = bytesSealer()
      built = await databaseBytes(snapshotNow(at), sealer)
      // A lock set or taken away while it was built: under the key that holds now.
      if (bytesSealer()?.key !== sealer?.key) built.sealed = sealBytes(built.bytes)
    } catch {
      const info: SavedInfo = { at, bytes: 0, device: false, app: null }
      useSondraDb.setState({ saving: false, problem: 'Die Datenbank liess sich nicht zusammenstellen.' })
      return info
    }
    const store = appStore()
    const [device, app] = await Promise.all([
      idbWrite(built.sealed, at),
      store
        ? store('db-write', built.sealed).then(
            (answer) => answer === true,
            () => false,
          )
        : Promise.resolve(null),
    ])
    const info: SavedInfo = { at, bytes: built.bytes.byteLength, device, app }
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
    whenNotReading('database', () => void saveSondraDb())
  }, DELAY * patience(getLesen('sondra:lesen:stand')))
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
  const readBack = () => {
    void restoreMerkliste()
    // „Lesen“ read back at the start, before the round with Drive can merge into it.
    void lesenReady().then((changed) => {
      if (changed.length > 0) reloadSeriesPrefs()
    })
  }
  readBack()
  // Locked at the start (1.3.9): all of it once the PIN is given.
  onVaultOpen(readBack)
}

// A PIN set or taken away, or an update from before 1.3.13: each copy is written again as it is, under the key that
// holds now — not built anew, so a copy that knows more than the page does keeps it.
onReseal(async () => {
  const job = (writing ?? Promise.resolve(null)).then(async () => {
    if (!vaultWritable()) return
    const store = appStore()
    const kept = await idbRead()
    if (kept) await idbWrite(sealBytes(kept), Date.now())
    const answer = await store?.('db-read').catch(() => null)
    const file = answer instanceof Uint8Array ? openBytes(answer) : null
    if (file) await store?.('db-write', sealBytes(file))
  })
  writing = job.then(() => null as unknown as SavedInfo).finally(() => undefined)
  await job
})

/* -- Reading back ------------------------------------------------------------------------------- */

/** The newest database on this device (this browser's or the app's file), or null. */
export async function loadSondraDb(): Promise<SqliteMerklisteSnapshot<Record<string, unknown>> | null> {
  const store = appStore()
  const [fromIdb, fromApp] = await Promise.all([
    idbRead(),
    store
      ? store('db-read').then(
          (answer) => (answer instanceof Uint8Array ? openBytes(answer) : null),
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

/** A copy kept key by key (IndexedDB, the app's files) as a file of „Lesen“, for merging thing by thing. */
function fileOfEntries(entries: Record<string, { value: string; at: number }>): LesenFile | null {
  const parse = (key: string) => {
    try {
      const value = entries[key]?.value
      const parsed: unknown = value ? JSON.parse(value) : null
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, never>) : null
    } catch {
      return null
    }
  }
  const stands = entries['sondra:lesen:stand'] ? standsText.read(entries['sondra:lesen:stand'].value) : null
  const removed = entries['sondra:lesen:entfernt'] ? removedText.read(entries['sondra:lesen:entfernt'].value) : null
  const series = parse('sondra:lesen:serien')
  const links = parse('sondra:comick:links')
  const books = readBookList(entries[BOOKS_KEY]?.value ?? null)
  const gone = parse(BOOKS_GONE_KEY)
  if (!stands && !removed && !series && !links && !gone && books.length === 0) return null
  const file = emptyLesen()
  file.stands = stands ?? {}
  file.removed = removed ?? {}
  file.series = series ?? {}
  file.comickLinks = links ?? {}
  file.books = travellingBooks(books)
  file.booksGone = readGone(gone)
  const settings = entries['sondra:lesen:einstellungen']
  if (settings) file.settings = { value: settings.value, at: settings.at }
  return file
}

let ready: Promise<string[]> | null = null

/**
 * „Lesen“ read back from everything this device keeps, once, before anything
 * reads it to write it elsewhere — the round with Drive, the database, the
 * reader. First the newest copy of each key (`hydrateLesen`), then every
 * copy merged into it thing by thing (`lesenStep`: per place and per series
 * the later change wins, a removal stays): a whole key that is newer is not
 * newer in everything it holds. In 1.2.8 the round with Drive and the
 * database ran at the start on what the browser's (often full) storage held,
 * and older stars and covers came back with a fresh stamp.
 * Answers the keys that changed.
 */
export function lesenReady(): Promise<string[]> {
  // Locked: nothing to read yet, and the answer is not kept — the first call after the PIN reads.
  if (!vaultWritable()) return Promise.resolve([])
  ready ??= (async () => {
    const changed = new Set<string>(await hydrateLesen().catch(() => [] as string[]))
    const files: LesenFile[] = []
    for (const entries of await lesenCopies().catch(() => [])) {
      const file = fileOfEntries(entries)
      if (file) files.push(file)
    }
    const db = await loadSondraDb().catch(() => null)
    if (db?.lesen) files.push(lesenFromTables(db.lesen))
    for (const file of files) {
      if (lesenStep(file).changed) for (const key of LESEN_KEYS) changed.add(key)
    }
    // Only now: what the reader left beside the list when Sondra was ended goes into the newest one.
    foldPlaces()
    return [...changed]
  })()
  return ready
}

/** A device whose storage was cleared gets its Merkliste back from the database — never over a list it holds. */
async function restoreMerkliste(): Promise<void> {
  if (!vaultWritable()) return
  if (merkItems().length > 0 || Object.keys(merkRemovals()).length > 0) return
  const snapshot = await loadSondraDb()
  if (!snapshot || snapshot.items.length === 0) return
  if (merkItems().length > 0 || Object.keys(merkRemovals()).length > 0) return
  setMerkItems(snapshot.items as unknown as SavedLinkItem[])
  adoptRemovals(snapshot.removed ?? {})
}
