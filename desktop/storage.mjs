/**
 * The page's small storage, written anew (after 1.3.15).
 *
 * Chromium keeps `localStorage` in files it only adds to and puts together now and then (`src/lib/sweep.ts`). What a
 * version before 1.3.13 once wrote there in one go of more than 64 KB lies on a level the browser never comes back to
 * by itself: the readable Merkliste of that day stayed in the data folder for good, however often it was written over.
 * Only emptying the whole storage makes the browser begin a new file — so the page hands its values over first, as they
 * lie there (sealed), and puts them back after a reload.
 *
 * The values are in a file of the app's own the whole time in between and until the browser has written them down again:
 * a computer that goes off in the middle loses nothing, the next start goes on from the file.
 *
 *   state    `able` to at all, what is to do: `due`, and `kept` — values that still have to be put back (`back`: they were, once)
 *   rewrite  [[key, value], …] → kept in the file, the storage emptied
 *   back     the values are in place again
 *   clean    nothing old in there (a new installation)
 *   again    the lock changed: what lay there before goes at the next start; false where it cannot be done
 */
import fs from 'node:fs'
import path from 'node:path'

import { writeWhole } from './files.mjs'

/** Until the browser has written the values down; it is asked to do so at once. */
const SETTLED = 20_000

export function createStorageRewrite({ dataDir, origin, clear, flush, log = () => undefined, settled = SETTLED }) {
  const kept = path.join(dataDir, 'speicher-umzug.json')
  const done = path.join(dataDir, 'speicher-neu-geschrieben')
  // Once started on another port than its own, this installation has a second storage beside this one, and emptying
  // would take both.
  const alone = () => !fs.existsSync(path.join(dataDir, 'port.json'))
  const read = () => {
    try {
      const value = JSON.parse(fs.readFileSync(kept, 'utf8'))
      return value?.origin === origin() && Array.isArray(value.entries) ? value : null
    } catch {
      return null
    }
  }
  const mark = () => fs.writeFileSync(done, '')
  let timer = null

  return {
    async handle(action, value) {
      try {
        if (action === 'state') {
          const lying = read()
          return { able: alone(), due: alone() && !fs.existsSync(done), kept: lying?.entries ?? null, back: Boolean(lying?.back) }
        }
        if (action === 'clean') return mark(), true
        if (action === 'again') {
          if (!alone()) return false
          fs.rmSync(done, { force: true })
          return true
        }
        if (action === 'rewrite') {
          const entries = Array.isArray(value) ? value.filter((one) => Array.isArray(one) && one.length === 2 && one.every((part) => typeof part === 'string')) : []
          if (!alone() || entries.length === 0 || entries.length !== value.length || read()) return false
          writeWhole(kept, JSON.stringify({ v: 1, origin: origin(), back: false, entries }))
          // Read back before anything goes.
          if (read()?.entries.length !== entries.length) return false
          mark()
          // Whether it says so or not: from here on the page puts back what the file holds.
          await clear().catch((failure) => log(`Kleiner Speicher: Leeren gescheitert (${failure?.message ?? failure})`))
          log(`Kleiner Speicher neu geschrieben (${entries.length} Werte)`)
          return true
        }
        if (action === 'back') {
          const lying = read()
          if (!lying) return false
          if (!lying.back) writeWhole(kept, JSON.stringify({ ...lying, back: true }))
          flush()
          clearTimeout(timer)
          timer = setTimeout(() => fs.rmSync(kept, { force: true }), settled)
          timer.unref?.()
          return true
        }
      } catch (failure) {
        log(`Kleiner Speicher: ${action} gescheitert (${failure?.code ?? failure?.message ?? failure})`)
        if (action === 'state') return { able: false, due: false, kept: null, back: false }
      }
      return false
    },
  }
}
