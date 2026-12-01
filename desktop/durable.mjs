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
        await fs.rename(temporary, file)
        return true
      } catch (failure) {
        log(`Lesen-Daten: Schreiben gescheitert (${failure?.code ?? failure?.message ?? 'Fehler'})`)
        return false
      }
    })
    queues.set(key, job.catch(() => undefined))
    return job
  }

  return {
    handle(action, args) {
      if (action === 'read') return read()
      if (action === 'write') return write(args[0], args[1], args[2])
      return Promise.resolve(null)
    },
  }
}
