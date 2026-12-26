/**
 * The session on this device: its files kept in the browser's own storage
 * (IndexedDB), so closing the tab, the app or an update's restart no longer
 * throws them away.
 *
 * Nothing leaves the machine — IndexedDB belongs to this origin on this
 * device. It can be switched off (`setKeepSession(false)`), which also
 * deletes what was kept; that switch is the old „closing is the delete
 * button“ for anyone on a shared computer.
 *
 * Every tab or app window is its own session. On start, the most recent
 * earlier session with files is offered, not loaded: the person decides
 * („Wiederherstellen“ / „Verwerfen“). Until they do, this session is saved
 * beside it rather than over it. Older sessions than the offered one are
 * cleared on start, so storage does not grow without end.
 *
 * Decoded audio is not stored — it is several times the size of the file and
 * is decoded again on demand. Only the bytes as they arrived, and what the
 * session needs to show them.
 *
 * Sealed since 1.3.13 — the files, their names and where they came from — with
 * this device's key (`vaultFiles.ts`), whatever the lock covers: a session goes
 * on being kept while the lock is closed. What a version before kept readable
 * is sealed once (`onReseal`).
 */

import type { Asset, AssetKind } from '../state/store'
import { deviceKeyKind, onReseal } from './vault'
import { openJson, openLong, sealJson, sealLong } from './vaultFiles'

const DB_NAME = 'sondra-sitzung'
const VERSION = 1
const KEEP_KEY = 'sondra:sitzung-behalten'

interface StoredAsset {
  key: string
  session: string
  id: string
  name: string
  mime: string
  kind: AssetKind
  sizeBytes: number
  durationSeconds: number | null
  origin: Asset['origin']
  createdAt: number
  order: number
  bytes: Blob
  /** Name, kind of file and origin while they lie sealed; `bytes` then holds sealed pieces. */
  about?: Uint8Array<ArrayBuffer>
}
type About = Pick<StoredAsset, 'name' | 'mime' | 'origin'>

interface StoredSession {
  id: string
  updatedAt: number
  activeAssetId: string | null
  count: number
  bytes: number
}

export interface SavedSession {
  id: string
  updatedAt: number
  count: number
  bytes: number
}

/** This tab's session. */
export const SESSION_ID =
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `s-${Date.now()}-${Math.random()}`

export function keepSession(): boolean {
  try {
    return localStorage.getItem(KEEP_KEY) !== 'nein'
  } catch {
    return true
  }
}

let database: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Dieser Browser hat keinen Speicher für Dateien (IndexedDB).'))
      return
    }
    const request = indexedDB.open(DB_NAME, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      const assets = db.createObjectStore('assets', { keyPath: 'key' })
      assets.createIndex('session', 'session')
      db.createObjectStore('sessions', { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB lässt sich nicht öffnen.'))
    request.onblocked = () => reject(new Error('IndexedDB ist von einem anderen Tab blockiert.'))
  })
  database.catch(() => {
    database = null
  })
  return database
}

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('Speichern fehlgeschlagen.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Speichern abgebrochen.'))
  })
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

const seals = () => deviceKeyKind() !== null
/** What stands beside the file in its record, sealed or as it is. */
async function described(about: About): Promise<Pick<StoredAsset, 'name' | 'mime' | 'origin' | 'about'>> {
  return seals() ? { name: '', mime: '', origin: 'file', about: await sealJson(about, 'device') } : about
}

async function allSessions(db: IDBDatabase): Promise<StoredSession[]> {
  const transaction = db.transaction('sessions', 'readonly')
  const sessions = await result(transaction.objectStore('sessions').getAll() as IDBRequest<StoredSession[]>)
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt)
}

async function deleteSession(db: IDBDatabase, id: string): Promise<void> {
  const transaction = db.transaction(['assets', 'sessions'], 'readwrite')
  const assets = transaction.objectStore('assets')
  const keys = await result(assets.index('session').getAllKeys(IDBKeyRange.only(id)))
  for (const key of keys) assets.delete(key)
  transaction.objectStore('sessions').delete(id)
  await done(transaction)
}

/**
 * The earlier session worth offering, if any. Clears everything older than
 * it — and empty leftovers — on the way.
 */
export async function findSavedSession(): Promise<SavedSession | null> {
  if (!keepSession()) return null
  const db = await open()
  const others = (await allSessions(db)).filter((session) => session.id !== SESSION_ID)
  const [latest, ...older] = others.filter((session) => session.count > 0)
  for (const session of [...older, ...others.filter((entry) => entry.count === 0)]) {
    await deleteSession(db, session.id).catch(() => undefined)
  }
  return latest ? { id: latest.id, updatedAt: latest.updatedAt, count: latest.count, bytes: latest.bytes } : null
}

/** Reads a saved session's files back, in their order. */
export async function loadSession(id: string): Promise<{ assets: Asset[]; activeAssetId: string | null }> {
  const db = await open()
  const transaction = db.transaction(['assets', 'sessions'], 'readonly')
  const stored = await result(
    transaction.objectStore('assets').index('session').getAll(IDBKeyRange.only(id)) as IDBRequest<StoredAsset[]>,
  )
  const session = await result(transaction.objectStore('sessions').get(id) as IDBRequest<StoredSession | undefined>)
  const assets: Asset[] = []
  for (const entry of stored.sort((a, b) => a.order - b.order)) {
    const about: About = entry.about ? await openJson<About>(entry.about, 'device') : entry
    assets.push({
      id: entry.id,
      name: about.name,
      bytes: entry.about ? await openLong(entry.bytes, entry.sizeBytes, 'device') : new Uint8Array(await entry.bytes.arrayBuffer()),
      mime: about.mime,
      sizeBytes: entry.sizeBytes,
      kind: entry.kind,
      audio: null,
      durationSeconds: entry.durationSeconds,
      origin: about.origin,
      createdAt: entry.createdAt,
    })
  }
  return { assets, activeAssetId: session?.activeAssetId ?? null }
}

export async function discardSession(id: string): Promise<void> {
  const db = await open()
  await deleteSession(db, id)
}

/** Everything kept on this device, every session. */
export async function clearAllSessions(): Promise<void> {
  const db = await open()
  const transaction = db.transaction(['assets', 'sessions'], 'readwrite')
  transaction.objectStore('assets').clear()
  transaction.objectStore('sessions').clear()
  await done(transaction)
}

export async function setKeepSession(keep: boolean): Promise<void> {
  try {
    localStorage.setItem(KEEP_KEY, keep ? 'ja' : 'nein')
  } catch {
    /* the default (keep) applies */
  }
  if (!keep) await clearAllSessions().catch(() => undefined)
}

/**
 * What each asset had when it was last written — its bytes, name and place
 * — to skip unchanged ones. A new name or place alone rewrites only the
 * record around the stored file; before, both were lost on a restart.
 */
const written = new Map<string, { bytes: Uint8Array; name: string; order: number }>()

/** One save after another: sealing takes its time, and two at once would write over each other. */
let saving: Promise<void> = Promise.resolve()

/**
 * Brings this session's stored copy in line with `assets`: new or changed
 * files are written, removed ones deleted. Decoding a file (which only fills
 * in `audio`) writes nothing.
 */
export function saveSession(assets: readonly Asset[], activeAssetId: string | null): Promise<void> {
  const job = saving.then(() => save(assets, activeAssetId))
  saving = job.catch(() => undefined)
  return job
}

async function save(assets: readonly Asset[], activeAssetId: string | null): Promise<void> {
  const db = await open()
  const present = new Set(assets.map((asset) => asset.id))
  // Sealed before the transaction begins: one that waits for anything else ends by itself.
  const records: StoredAsset[] = []
  const renamed: { key: string; about: Awaited<ReturnType<typeof described>>; order: number }[] = []
  const now = new Map(written)
  for (const [order, asset] of assets.entries()) {
    const before = written.get(asset.id)
    if (before?.bytes === asset.bytes && before.name === asset.name && before.order === order) continue
    const about = await described({ name: asset.name, mime: asset.mime, origin: asset.origin })
    const key = `${SESSION_ID}:${asset.id}`
    now.set(asset.id, { bytes: asset.bytes, name: asset.name, order })
    if (before?.bytes === asset.bytes) {
      renamed.push({ key, about, order })
      continue
    }
    records.push({
      key,
      session: SESSION_ID,
      id: asset.id,
      kind: asset.kind,
      sizeBytes: asset.bytes.byteLength,
      durationSeconds: asset.durationSeconds,
      createdAt: asset.createdAt,
      order,
      ...about,
      bytes: about.about
        ? await sealLong(asset.bytes, 'device')
        : new Blob([asset.bytes.buffer instanceof ArrayBuffer ? (asset.bytes as Uint8Array<ArrayBuffer>) : asset.bytes.slice()], { type: asset.mime }),
    })
  }
  const transaction = db.transaction(['assets', 'sessions'], 'readwrite')
  const store = transaction.objectStore('assets')
  for (const [id] of written) {
    if (present.has(id)) continue
    store.delete(`${SESSION_ID}:${id}`)
    now.delete(id)
  }
  for (const record of records) store.put(record)
  for (const { key, about, order } of renamed) {
    const read = store.get(key)
    read.onsuccess = () => {
      const stored = read.result as StoredAsset | undefined
      if (stored) store.put({ ...stored, ...about, order })
    }
  }
  const session: StoredSession = {
    id: SESSION_ID,
    updatedAt: Date.now(),
    activeAssetId,
    count: assets.length,
    bytes: assets.reduce((sum, asset) => sum + asset.sizeBytes, 0),
  }
  if (assets.length === 0) transaction.objectStore('sessions').delete(SESSION_ID)
  else transaction.objectStore('sessions').put(session)
  await done(transaction)
  // Only now is it on the disk; after a failure every file is tried again next time.
  written.clear()
  for (const [id, entry] of now) written.set(id, entry)
}

// What a version before 1.3.13 kept readable, sealed file by file.
onReseal(async () => {
  if (!seals() || typeof indexedDB === 'undefined') return
  const db = await open()
  const keys = await result(db.transaction('assets', 'readonly').objectStore('assets').getAllKeys())
  for (const key of keys) {
    const stored = await result(db.transaction('assets', 'readonly').objectStore('assets').get(key) as IDBRequest<StoredAsset | undefined>)
    if (!stored || stored.about) continue
    const bytes = new Uint8Array(await stored.bytes.arrayBuffer())
    const next: StoredAsset = { ...stored, ...(await described(stored)), sizeBytes: bytes.byteLength, bytes: await sealLong(bytes, 'device') }
    const transaction = db.transaction('assets', 'readwrite')
    const store = transaction.objectStore('assets')
    // Thrown away meanwhile: it stays away.
    const there = store.getKey(key)
    there.onsuccess = () => {
      if (there.result !== undefined) store.put(next)
    }
    await done(transaction)
  }
}, 'files')

/** Asks the browser not to evict what is kept here when space runs low. */
export function askToPersist(): void {
  void navigator.storage?.persist?.().catch(() => undefined)
}
