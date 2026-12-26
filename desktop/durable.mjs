/**
 * What „Lesen“ keeps, as files of the app's own (`lesenStore.ts` on the page's
 * side): the places in the chapters, the stars, the covers, the settings of each
 * series. The page's `localStorage` is small and shared with the Merkliste, and
 * a write that did not fit used to be lost; a file in the app's data folder is
 * not. One file per key, written whole through a temporary file and renamed, so
 * a crash in the middle leaves the one before.
 *
 * Only the page's own keys are taken, and never a sign-in token.
 */

import fs from 'node:fs/promises'
import path from 'node:path'

const KEY = /^sondra:(lesen|comick):[a-z]+$/
const MAX = 40 * 1024 * 1024

/** A key's file name: the key with its colons turned into dashes. */
export const durableFile = (key) => `${String(key).replace(/:/g, '-')}.json`

/**
 * Puts the finished file in the place of the old one. Windows refuses that (EPERM) while anyone has the old one open —
 * the page reading it, a virus scanner, a backup —, and the value was lost without a word. They let go within
 * milliseconds, so it is tried again, for about two seconds.
 */
async function replaceFile(temporary, file) {
  for (let tries = 0; ; tries += 1) {
    try {
      return await fs.rename(temporary, file)
    } catch (failure) {
      if (tries >= 40 || !['EPERM', 'EACCES', 'EBUSY'].includes(failure?.code)) throw failure
      await new Promise((resolve) => setTimeout(resolve, Math.min(60, 5 + tries * 5)))
    }
  }
}

export function createDurable({ dataDir, log = () => undefined }) {
  const dir = path.join(dataDir, 'lesen-daten')
  /** One write after another per key, so a later value never lands before an earlier one. */
  const queues = new Map()

  async function read() {
    const found = {}
    let names = []
    try {
      names = await fs.readdir(dir)
    } catch {
      return found
    }
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      try {
        const entry = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'))
        if (typeof entry?.key === 'string' && KEY.test(entry.key) && typeof entry.value === 'string' && typeof entry.at === 'number') found[entry.key] = { value: entry.value, at: entry.at }
      } catch {
        // A file that is not ours or is cut off is passed over; the page keeps what it has.
      }
    }
    return found
  }

  function write(key, value, at) {
    if (!KEY.test(String(key)) || typeof value !== 'string' || value.length > MAX || typeof at !== 'number') return Promise.resolve(false)
    const file = path.join(dir, durableFile(key))
    const job = (queues.get(key) ?? Promise.resolve()).then(async () => {
      try {
        await fs.mkdir(dir, { recursive: true })
        const temporary = `${file}.${process.pid}.tmp`
        await fs.writeFile(temporary, JSON.stringify({ key, value, at }), 'utf8')
        await replaceFile(temporary, file)
        return true
      } catch (failure) {
        log(`Lesen-Daten: Schreiben gescheitert (${failure?.code ?? failure?.message ?? 'Fehler'})`)
        return false
      }
    })
    queues.set(key, job.catch(() => undefined))
    return job
  }

  /**
   * The one database of Sondra (`Sondra.sqlite` in the app's data folder): the
   * Merkliste and „Lesen“ in one SQLite file, as the page builds it
   * (`lib/sondraDb.ts`). Written whole through a temporary file; only bytes that
   * begin like a SQLite database are taken.
   */
  const dbFile = path.join(dataDir, 'Sondra.sqlite')
  let dbQueue = Promise.resolve()
  const MAGIC = Buffer.from('SQLite format 3\0', 'latin1')
  // 1.2.21: with a PIN the page seals the database before it comes here (`src/lib/vault.ts`).
  const SEALED = Buffer.from('SondraSperre1\0\0\0', 'latin1')
  // 1.3.13: and without one, with this device's own key.
  const SEALED_HERE = Buffer.from('SondraGeraet1\0\0\0', 'latin1')
  const known = (buffer) => [MAGIC, SEALED, SEALED_HERE].some((head) => buffer.subarray(0, 16).equals(head))

  async function readDb() {
    try {
      const bytes = await fs.readFile(dbFile)
      return known(bytes) ? new Uint8Array(bytes) : null
    } catch {
      return null
    }
  }

  function writeDb(bytes) {
    const buffer = bytes instanceof Uint8Array ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) : null
    if (!buffer || buffer.byteLength < 100 || buffer.byteLength > MAX || !known(buffer)) return Promise.resolve(false)
    const job = dbQueue.then(async () => {
      try {
        await fs.mkdir(dataDir, { recursive: true })
        const temporary = `${dbFile}.${process.pid}.tmp`
        await fs.writeFile(temporary, buffer)
        await replaceFile(temporary, dbFile)
        return true
      } catch (failure) {
        log(`Sondra.sqlite: Schreiben gescheitert (${failure?.code ?? failure?.message ?? 'Fehler'})`)
        return false
      }
    })
    dbQueue = job.then(() => undefined, () => undefined)
    return job
  }

  return {
    handle(action, args) {
      if (action === 'read') return read()
      if (action === 'write') return write(args[0], args[1], args[2])
      if (action === 'db-read') return readDb()
      if (action === 'db-write') return writeDb(args[0])
      return Promise.resolve(null)
    },
  }
}
