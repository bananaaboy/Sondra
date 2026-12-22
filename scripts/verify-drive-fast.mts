/**
 * Reading Drive faster (1.3.9): several folders in one question (`driveWalk`), and a chapter's archive in blocks with
 * the pages to come fetched ahead (`aheadSource`). Against stand-ins that count the questions and answer after a wait.
 */
import { aheadSource, sourcesKept } from '../src/lib/aheadSource'
import { inParents, walkDrive, type WalkFolder } from '../src/lib/driveWalk'
import { openZip } from '../src/lib/zipRead'

let failed = 0
const check = (label: string, ok: boolean, detail = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`)
}
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/* -- The walk --------------------------------------------------------------------------------------------------------- */
interface Node { id: string; name: string; folder: boolean; parent: string }
const nodes: Node[] = []
const add = (id: string, name: string, parent: string, folder = false) => nodes.push({ id, name, folder, parent })
for (let s = 0; s < 300; s += 1) {
  add(`s${s}`, `Serie ${s}`, 'top', true)
  for (let c = 0; c < 12; c += 1) add(`s${s}c${c}`, `Kapitel ${c}.cbz`, `s${s}`)
}
let questions = 0
let atOnce = 0
let most = 0
let longest = 0
const list = (tellParents: boolean) => async (ids: string[], token: string) => {
  questions += 1
  atOnce += 1
  most = Math.max(most, atOnce)
  longest = Math.max(longest, inParents(ids, (id) => `'${id}'`).length)
  await wait(2)
  atOnce -= 1
  const all = nodes.filter((node) => ids.includes(node.parent))
  const from = Number(token || 0)
  return { entries: all.slice(from, from + 1000).map((node) => ({ ...node, parents: tellParents ? [node.parent] : undefined })), next: from + 1000 < all.length ? String(from + 1000) : undefined }
}
const walk = async (tellParents = true, start: WalkFolder[] = [{ id: 'top', path: '' }]) => {
  const paths: string[] = []
  questions = 0
  await walkDrive<Node & { parents?: string[] }>({
    start,
    list: list(tellParents),
    parentsOf: (node) => node.parents,
    take(node, path) {
      const inside = path ? `${path}/${node.name}` : node.name
      if (node.folder) return { id: node.id, path: inside }
      paths.push(inside)
      return null
    },
  })
  return paths
}
const paths = await walk()
check('300 Serien: jedes Kapitel ist da, unter seiner Serie', paths.length === 3600 && paths.includes('Serie 299/Kapitel 11.cbz') && new Set(paths).size === 3600)
check('… mit einer Handvoll Fragen statt 301', questions <= 12, `${questions} Fragen`)
check('… höchstens sechs zugleich, keine zu lang', most <= 6 && longest < 2000, `${most} zugleich, ${longest} Zeichen`)
check('… immer in derselben Reihenfolge', JSON.stringify(paths) === JSON.stringify(await walk()))
const untold = await walk(false)
check('Sagt Drive nicht, worin etwas liegt, wird einzeln gefragt', untold.length === 3600 && untold.includes('Serie 299/Kapitel 11.cbz'), `${questions} Fragen`)
add('loop', 'Zurück', 's0', true)
nodes.push({ id: 'top', name: 'Kreis', folder: true, parent: 'loop' })
check('Eine Verknüpfung im Kreis endet', (await walk()).length === 3600)
let refused = ''
await walkDrive<Node>({ start: [{ id: 'top', path: '' }], list: () => Promise.reject(new Error('offline')), parentsOf: () => undefined, take: () => null }).catch((error: Error) => (refused = error.message))
check('Ein Fehler kommt beim Aufrufer an', refused === 'offline')

/* -- A chapter in blocks ------------------------------------------------------------------------------------------------ */
const crc = new Uint8Array(4)
/** A stored archive, its pages one after the other. */
function archive(pages: Uint8Array[]): Uint8Array {
  const parts: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let offset = 0
  pages.forEach((page, i) => {
    const name = new TextEncoder().encode(`${String(i + 1).padStart(3, '0')}.jpg`)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt32LE(page.length, 18)
    local.writeUInt32LE(page.length, 22)
    local.writeUInt16LE(name.length, 26)
    // An extra field the list does not have, longer than is allowed for in one entry.
    const extra = Buffer.alloc(i === 3 ? 400 : 20)
    local.writeUInt16LE(extra.length, 28)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt32LE(page.length, 20)
    central.writeUInt32LE(page.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    parts.push(local, name, extra, page)
    directory.push(central, name)
    offset += 30 + name.length + extra.length + page.length
  })
  const size = directory.reduce((sum, part) => sum + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(pages.length, 8)
  end.writeUInt16LE(pages.length, 10)
  end.writeUInt32LE(size, 12)
  end.writeUInt32LE(offset, 16)
  return new Uint8Array(Buffer.concat([...parts, ...directory, end, crc.subarray(0, 0)]))
}
const pages = Array.from({ length: 40 }, (_, i) => new Uint8Array(300_000 + i * 1000).fill(i + 1))
const file = archive(pages)
const LATENCY = 20
const remote = () => {
  const seen = { asked: 0, bytes: 0, broken: false }
  return {
    seen,
    source: {
      size: file.length,
      async read(start: number, end: number) {
        seen.asked += 1
        await wait(LATENCY)
        if (seen.broken) throw new Error('offline')
        seen.bytes += end - start
        return file.slice(start, end)
      },
    },
  }
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && Buffer.compare(a, b) === 0

{
  const { source, seen } = remote()
  const zip = await openZip(aheadSource(source))
  const first = await zip.read(zip.entries[0])
  check('Ein Titelbild: höchstens drei Fragen, und nicht das ganze Kapitel', same(first, pages[0]) && seen.asked <= 3 && seen.bytes < 1024 * 1024, `${seen.asked} Fragen, ${Math.round(seen.bytes / 1024)} KB`)
}
{
  const { source, seen } = remote()
  const ahead = aheadSource(source)
  await ahead.read(0, 8)
  const zip = await openZip(ahead)
  let right = true
  const times: number[] = []
  for (let i = 0; i < pages.length; i += 1) {
    const at = performance.now()
    right = same(await zip.read(zip.entries[i]), pages[i]) && right
    times.push(performance.now() - at)
    // Someone looks at the page for a moment.
    await wait(LATENCY)
  }
  check('Ein Kapitel Seite für Seite: jede Seite stimmt, auch mit langem Zusatzfeld', right)
  check('… mit weniger Fragen als Seiten', seen.asked < pages.length, `${seen.asked} Fragen für ${pages.length} Seiten`)
  const instant = times.slice(6).filter((ms) => ms < LATENCY / 2).length
  check('… nach den ersten Seiten liegen die nächsten schon da', instant >= (pages.length - 6) * 0.9, `${instant} von ${pages.length - 6} ohne Warten`)
  check('… und nichts kommt zweimal', seen.bytes < file.length * 1.05, `${Math.round(seen.bytes / 1024)} von ${Math.round(file.length / 1024)} KB`)
}
{
  const { source, seen } = remote()
  const ahead = aheadSource(source, { block: 1000, keep: 10_000, ahead: 0 })
  const spans = [[0, 10], [990, 2010], [file.length - 5, file.length + 50], [5000, 5000], [123_456, 140_000], [0, 10]]
  const got = await Promise.all(spans.map(([a, b]) => ahead.read(a, b)))
  check('Stücke über Blockgrenzen, am Ende und leer stimmen', got.every((bytes, i) => same(bytes, file.slice(spans[i][0], Math.min(file.length, spans[i][1])))))
  seen.broken = true
  const problem = await ahead.read(500_000, 500_100).then(() => '', (error: Error) => error.message)
  seen.broken = false
  check('Ein Fehler wird gesagt und beim nächsten Mal neu versucht', problem === 'offline' && same(await ahead.read(500_000, 500_100), file.slice(500_000, 500_100)))
}
{
  const { source, seen } = remote()
  const kept = sourcesKept(2)
  await kept('a', () => aheadSource(source)).read(0, 100)
  const asked = seen.asked
  await kept('a', () => aheadSource(source)).read(0, 100)
  check('Dasselbe Kapitel wieder geöffnet: nichts wird neu geholt', seen.asked === asked)
}

await wait(100)
console.log(failed ? `\n${failed} Prüfung(en) gescheitert.` : '\nAlles grün.')
process.exit(failed ? 1 : 0)
