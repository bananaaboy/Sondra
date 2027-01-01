/**
 * What „Lesen“ keeps must survive a full or cleared `localStorage`: every write
 * also goes to the app's file store (the real `desktop/durable.mjs`, here in a
 * temporary folder), the newest copy wins when the page opens, and a write the
 * browser's storage could not take is still the value that is read.
 *
 *   npm run verify:lesen-store
 */

import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

// A localStorage that refuses what does not fit (about 2 KB here).
const store = new Map<string, string>()
const limit = { bytes: Infinity }
const used = () => [...store.entries()].reduce((sum, [key, value]) => sum + key.length + value.length, 0)
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    const before = store.get(key)
    store.set(key, value)
    if (used() > limit.bytes) {
      if (before === undefined) store.delete(key)
      else store.set(key, before)
      throw new DOMException('full', 'QuotaExceededError')
    }
  },
  removeItem: (key: string) => void store.delete(key),
}

const { createDurable, durableFile } = await import('../desktop/durable.mjs')
const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sondra-durable-'))
const durable = createDurable({ dataDir })
g.window = { sondraApp: { durable: (action: string, ...args: unknown[]) => durable.handle(action, args) } }

const { getLesen, setLesen, hydrateLesen } = await import('../src/lib/lesenStore')

let failures = 0
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(actual)}`}`)
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))
const onDisk = async (key: string) => (await durable.handle('read', []))[key]?.value ?? null

/* -- A write goes everywhere at once ---------------------------------------------------------------- */
check('ein Wert wird in localStorage genommen', setLesen('sondra:lesen:stand', '{"a":1}'), true)
await settle()
check('… und liegt sofort auch in der Datei der App', await onDisk('sondra:lesen:stand'), '{"a":1}')
check('… und wird gelesen', getLesen('sondra:lesen:stand'), '{"a":1}')

/* -- localStorage is full -------------------------------------------------------------------------------- */
limit.bytes = used() + 10
check('ein Wert, der nicht passt, wird gemeldet', setLesen('sondra:lesen:serien', JSON.stringify({ x: 'y'.repeat(500) })), false)
await settle()
check('… wird trotzdem gelesen (nicht der alte Wert)', getLesen('sondra:lesen:serien'), JSON.stringify({ x: 'y'.repeat(500) }))
check('… und liegt in der Datei', await onDisk('sondra:lesen:serien'), JSON.stringify({ x: 'y'.repeat(500) }))
limit.bytes = Infinity
check('ein Wert, der passt, überschreibt die Merkung wieder', setLesen('sondra:lesen:serien', '{}'), true)
check('… und wird gelesen', getLesen('sondra:lesen:serien'), '{}')

/* -- The page opens again: the newest copy wins ---------------------------------------------------- */
store.clear()
check('ein geleertes localStorage kennt nichts', getLesen('sondra:lesen:stand'), null)
let changed = await hydrateLesen()
check('beim Öffnen kommt es aus der Datei zurück', getLesen('sondra:lesen:stand'), '{"a":1}')
check('… und die Schlüssel, die sich geändert haben, werden genannt', changed.includes('sondra:lesen:stand'), true)

store.set('sondra:lesen:ansicht', '{"sort":"name"}')
store.set('sondra:lesen:ansicht@', '5')
await (durable.handle('write', ['sondra:lesen:ansicht', '{"sort":"rating"}', 9]) as Promise<unknown>)
changed = await hydrateLesen()
check('die neuere Kopie gewinnt, auch gegen localStorage', getLesen('sondra:lesen:ansicht'), '{"sort":"rating"}')

await (durable.handle('write', ['sondra:lesen:quelle', 'device', 1]) as Promise<unknown>)
store.set('sondra:lesen:quelle', 'drive')
store.set('sondra:lesen:quelle@', '2')
await hydrateLesen()
check('die neuere Fassung in localStorage bleibt', getLesen('sondra:lesen:quelle'), 'drive')
await settle()
check('… und wird in die Datei nachgetragen', await onDisk('sondra:lesen:quelle'), 'drive')

store.clear()
store.set('sondra:lesen:einstellungen', '{"mode":"single"}')
await hydrateLesen()
await settle()
check('was nur in localStorage lag (von früher), wird in die Datei kopiert', await onDisk('sondra:lesen:einstellungen'), '{"mode":"single"}')

/* -- The file store only takes its own keys ------------------------------------------------------------ */
check('ein fremder Schlüssel wird nicht angenommen', await (durable.handle('write', ['sondra:comick', '{"access":"geheim"}', 1]) as Promise<unknown>), false)
check('… auch kein Pfad', await (durable.handle('write', ['../../etc:lesen:x', 'x', 1]) as Promise<unknown>), false)
check('ein eigener Schlüssel schon', await (durable.handle('write', ['sondra:comick:links', '{}', 1]) as Promise<unknown>), true)
check('der Dateiname hat keine Doppelpunkte', durableFile('sondra:lesen:stand'), 'sondra-lesen-stand.json')
// Windows refuses to replace a file that is being read; half of these were lost before 1.3.9.
let lost = 0
for (let round = 0; round < 200; round += 1) {
  const write = durable.handle('write', ['sondra:lesen:stand', `v${round}`, round]) as Promise<unknown>
  const reads = [durable.handle('read', []), durable.handle('read', [])]
  await new Promise((resolve) => setImmediate(resolve))
  reads.push(durable.handle('read', []))
  if ((await write) !== true) lost += 1
  await Promise.all(reads)
}
check('Schreiben, während gelesen wird: nichts geht verloren', [lost, await onDisk('sondra:lesen:stand')], [0, 'v199'])
const names = await fs.readdir(path.join(dataDir, 'lesen-daten'))
check('keine halbe Datei bleibt liegen', names.filter((name) => name.endsWith('.tmp')), [])

// A large value just being written anew cannot be read for a moment: asked again, not taken for missing (1.3.19).
const { readAgain } = await import('../src/lib/readAgain')
let tries = 0
check('Kopie gerade nicht lesbar: noch einmal gefragt', [await readAgain(async () => ((tries += 1) < 3 ? null : { found: 'da' }), 'nichts', [1, 1, 1]), tries], ['da', 3])
tries = 0
check('… nichts da ist eine Antwort, kein Fehler', [await readAgain(async () => ((tries += 1), { found: null }), 'nichts', [1, 1, 1]), tries], [null, 1])
tries = 0
check('… und irgendwann ist Schluss', [await readAgain(async () => ((tries += 1), null), 'nichts', [1, 1, 1]), tries], ['nichts', 4])

await fs.rm(dataDir, { recursive: true, force: true })
if (failures > 0) {
  console.error(`${failures} Prüfung(en) gescheitert.`)
  process.exit(1)
}
console.log('Alles in Ordnung.')
