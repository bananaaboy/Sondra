/**
 * The small storage written anew: the app's side (`desktop/storage.mjs`, the real one) and the page's
 * (`src/lib/storageRewrite.ts`) against a storage held here, with everything that can go wrong in between. That the
 * browser's files are really new afterwards is checked with the installed app (`desktop-update-test.mjs`).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let failed = 0
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${ok || !detail ? '' : ` — ${detail}`}`)
  if (!ok) failed += 1
}
const { createStorageRewrite } = await import('../desktop/storage.mjs')
const page = await import('../src/lib/storageRewrite')

const KEY = 'sondra:geraeteschluessel'
const VALUES: [string, string][] = [
  [KEY, '{"v":1}'],
  ['sondra:saved_links', '§G2:merkliste'],
  ['sondra:theme', 'dark'],
]
const sealed = (key: string, value: string) => key === KEY || key === 'sondra:theme' || value.startsWith('§')

/** A computer: its data folder, its storage, and how the browser empties it. */
function computer(values: [string, string][], { clears = async (map: Map<string, string>) => void map.clear() } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sondra-speicher-'))
  const map = new Map(values)
  let origin = 'http://127.0.0.1:47199'
  let reloads = 0
  const store = { get: (key: string) => map.get(key) ?? null, set: (key: string, value: string) => void map.set(key, value), remove: (key: string) => void map.delete(key), keys: () => [...map.keys()] }
  /** A start of the app: its process and its page are new, the folder and the storage are not. */
  const start = async (all = true) => {
    const app = createStorageRewrite({ dataDir, origin: () => origin, clear: () => clears(map), flush: () => undefined, settled: 30 })
    ;(globalThis as { window?: unknown }).window = { sondraApp: { storage: (action: string, value: unknown) => app.handle(action, value) } }
    ;(globalThis as { location?: unknown }).location = { reload: () => (reloads += 1) }
    await page.putValuesBack(store)
    const again = all ? await page.rewriteIfDue(store, sealed) : false
    return { again, app }
  }
  const has = (file: string) => fs.existsSync(path.join(dataDir, file))
  return { dataDir, map, start, has, reloads: () => reloads, move: (to: string) => (origin = to) }
}
const same = (map: Map<string, string>) => map.size === VALUES.length && VALUES.every(([key, value]) => map.get(key) === value)
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

{
  const pc = computer(VALUES)
  const first = await pc.start()
  check('Nach einem Update: geleert, aufgehoben, die Seite lädt neu', first.again && pc.reloads() === 1 && pc.map.size === 0 && pc.has('speicher-umzug.json'))
  const second = await pc.start()
  check('Danach ist jeder Wert wieder da, und es geht weiter', !second.again && same(pc.map) && page.smallStorageClean())
  await wait(80)
  check('Was die App aufhob, ist weg', !pc.has('speicher-umzug.json') && pc.has('speicher-neu-geschrieben'))
  pc.map.set('sondra:theme', 'light')
  await pc.start()
  check('Beim nächsten Start geschieht nichts', pc.reloads() === 1 && pc.map.get('sondra:theme') === 'light')
  check('Die Sperre geändert: beim nächsten Start noch einmal', (await page.rewriteAtNextStart()) === true && (await pc.start()).again && pc.map.size === 0)
  await pc.start()
  check('… und wieder alles da', pc.map.size === VALUES.length && pc.map.get('sondra:theme') === 'light')
}
{
  const pc = computer(VALUES)
  await pc.start()
  // Off in the middle, three times over: the file stays until the values are in place.
  pc.map.set(KEY, 'ein neuer Schlüssel, der nicht hierher gehört')
  await pc.start(false)
  check('Mittendrin aus: der nächste Start legt alles zurück', same(pc.map))
}
{
  const pc = computer(VALUES)
  await pc.start()
  const { app } = await pc.start(false)
  await app.handle('back')
  pc.map.clear()
  await pc.start(false)
  check('Zurückgelegt, aber vom Browser nie geschrieben: noch einmal', same(pc.map))
}
{
  const pc = computer(VALUES, { clears: async () => Promise.reject(new Error('geht nicht')) })
  await pc.start()
  await pc.start()
  check('Leeren scheitert: nichts verloren', same(pc.map) && pc.reloads() === 1)
}
{
  const pc = computer([...VALUES, ['sondra:kalender', 'lesbar']])
  const { again } = await pc.start()
  check('Ein Wert ist noch lesbar: dann nicht (er stünde sonst gleich wieder da)', !again && pc.map.size === 4 && !pc.has('speicher-neu-geschrieben'))
}
{
  const pc = computer(VALUES)
  fs.writeFileSync(path.join(pc.dataDir, 'port.json'), '{"spare":50123}')
  const { again } = await pc.start()
  check('Zwei Adressen, zwei Speicher: keiner wird geleert', !again && same(pc.map) && !page.smallStorageClean() && (await page.rewriteAtNextStart()) === false)
}
{
  const pc = computer(VALUES)
  await pc.start()
  pc.move('http://127.0.0.1:50123')
  await pc.start(false)
  check('Mittendrin auf einer anderen Adresse: dort kommt nichts Fremdes an', pc.map.size === 0 && pc.has('speicher-umzug.json'))
  pc.move('http://127.0.0.1:47199')
  await pc.start(false)
  check('… und zurück auf der eigenen ist alles da', same(pc.map))
}
{
  const pc = computer([])
  const { again } = await pc.start()
  check('Neu installiert: nichts zu tun', !again && pc.reloads() === 0 && pc.has('speicher-neu-geschrieben') && page.smallStorageClean())
}
{
  ;(globalThis as { window?: unknown }).window = {}
  await page.putValuesBack({ get: () => null, set: () => undefined, remove: () => undefined, keys: () => [] })
  check('Im Browser: keine App, also das Rauschen wie bisher', !page.smallStorageClean() && (await page.rewriteAtNextStart()) === false)
}
console.log(failed ? `${failed} Prüfung(en) fehlgeschlagen.` : 'Alles grün.')
process.exit(failed ? 1 : 0)
