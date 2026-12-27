#!/usr/bin/env node
/**
 * Quellen: does Sondra's Android app still hold everything an extension calls?
 *
 * An extension written for Mihon is compiled against Mihon's libraries and
 * calls into them by name from its own dex. R8 shrinks Sondra's dex and never
 * sees those calls; a class or method it drops shows up only when a person
 * opens that source. This compares, offline, what each given extension
 * references against what the given app APK defines:
 *
 *   node scripts/android-abi.mjs <app.apk> <extension.apk>...
 *   node scripts/android-abi.mjs --index <repo.json or index.pb> --sample 40 <app.apk>
 *
 * With --index the extensions come from a store: its index is read (protobuf,
 * gzipped or not, or a repo.json pointing to it), and a fixed-seed sample of
 * its APKs is fetched. A store that cannot be reached is a warning, not a
 * failure — what is checked here is Sondra, not the network.
 *
 * Every type, method and field an extension uses that it does not define
 * itself must be the platform's (java.*, android.*, …) or Sondra's. A method
 * is looked up the class chain, as the runtime does; a chain that leaves
 * Sondra's dex for the platform's counts as found. Exit 1 if anything is
 * missing. Needs `dexdump` from the Android build tools (ANDROID_HOME).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PLATFORM = /^L(java|javax|android|dalvik|org\/json|org\/w3c|org\/xml|org\/apache\/http|sun|libcore|com\/android\/internal)\//

function dexdumpPath() {
  const home = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '/opt/android-sdk'
  const tools = join(home, 'build-tools')
  if (!existsSync(tools)) throw new Error(`Keine Build-Tools unter ${tools}`)
  const versions = readdirSync(tools).sort().reverse()
  for (const v of versions) {
    const candidate = join(tools, v, 'dexdump')
    if (existsSync(candidate)) return candidate
  }
  throw new Error('dexdump nicht gefunden')
}

const DEXDUMP = dexdumpPath()

/** Every dex of an APK, disassembled. */
function dump(apk) {
  const dir = mkdtempSync(join(tmpdir(), 'sondra-abi-'))
  try {
    execFileSync('unzip', ['-q', '-o', apk, 'classes*.dex', '-d', dir])
    return readdirSync(dir)
      .filter((name) => /^classes\d*\.dex$/.test(name))
      .map((name) => execFileSync(DEXDUMP, ['-d', join(dir, name)], { maxBuffer: 1 << 30, encoding: 'utf8' }))
      .join('\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Classes with their super, interfaces, methods and fields; and every reference made. */
function parse(text) {
  const classes = new Map()
  const refs = { methods: new Set(), fields: new Set(), types: new Set(), strings: new Set() }
  let current = null
  let section = null
  let member = null
  for (const line of text.split('\n')) {
    let m
    if ((m = line.match(/^ {2}Class descriptor\s+: '(L[^']+;)'/))) {
      current = { name: m[1], super: null, interfaces: [], methods: new Set(), fields: new Set() }
      classes.set(current.name, current)
      section = null
      continue
    }
    if (!current) continue
    if ((m = line.match(/^ {2}Superclass\s+: '(L[^']+;)'/))) {
      current.super = m[1]
      refs.types.add(m[1])
      continue
    }
    if (/^ {2}Interfaces\s+-/.test(line)) {
      section = 'interfaces'
      continue
    }
    if (/^ {2}(Static fields|Instance fields)\s+-/.test(line)) {
      section = 'fields'
      continue
    }
    if (/^ {2}(Direct methods|Virtual methods)\s+-/.test(line)) {
      section = 'methods'
      continue
    }
    if (section === 'interfaces' && (m = line.match(/^ {4}#\d+\s+: '(L[^']+;)'/))) {
      current.interfaces.push(m[1])
      refs.types.add(m[1])
      continue
    }
    if ((section === 'methods' || section === 'fields') && (m = line.match(/^ {6}name\s+: '([^']+)'/))) {
      member = m[1]
      continue
    }
    if (member && (m = line.match(/^ {6}type\s+: '([^']+)'/))) {
      ;(section === 'methods' ? current.methods : current.fields).add(`${member}:${m[1]}`)
      member = null
      continue
    }
    if ((m = line.match(/const-string(?:\/jumbo)? v\d+, "([^"]*)" \/\/ string@/))) refs.strings.add(m[1])
    if ((m = line.match(/(L[^;\s]+;)\.([^:\s]+):(\S+) \/\/ (method|field)@/))) {
      ;(m[4] === 'method' ? refs.methods : refs.fields).add(`${m[1]}|${m[2]}:${m[3]}`)
      refs.types.add(m[1])
      continue
    }
    if ((m = line.match(/(?:new-instance|const-class|check-cast|instance-of|new-array|filled-new-array)[^,]*, (?:v\d+, )?\[*(L[^;\s]+;) \/\/ type@/))) {
      refs.types.add(m[1])
    }
  }
  return { classes, refs }
}

/** Whether `name` resolves from `owner` up its chain; leaving the app's classes for the platform counts as found. */
function resolves(app, owner, name, kind, seen = new Set()) {
  if (seen.has(owner)) return false
  seen.add(owner)
  if (PLATFORM.test(owner) || owner === 'Ljava/lang/Object;') return true
  const cls = app.get(owner)
  if (!cls) return false
  if ((kind === 'method' ? cls.methods : cls.fields).has(name)) return true
  const parents = [cls.super, ...cls.interfaces].filter(Boolean)
  return parents.some((parent) => resolves(app, parent, name, kind, seen))
}

/* -- A store's index, enough of it to find the APKs (fields as in Mihon's NetworkExtensionStore) -- */

function* protoFields(buf) {
  let i = 0
  const varint = () => {
    let shift = 0n
    let value = 0n
    for (;;) {
      const byte = buf[i++]
      value |= BigInt(byte & 0x7f) << shift
      if (!(byte & 0x80)) return value
      shift += 7n
    }
  }
  while (i < buf.length) {
    const key = Number(varint())
    const field = key >> 3
    const wire = key & 7
    if (wire === 0) yield [field, varint()]
    else if (wire === 2) {
      const length = Number(varint())
      yield [field, buf.subarray(i, i + length)]
      i += length
    } else if (wire === 1) i += 8
    else if (wire === 5) i += 4
    else throw new Error(`Unbekannter Typ ${wire}`)
  }
}

async function storeApks(address) {
  const res = await fetch(address)
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${address}`)
  let bytes = Buffer.from(await res.arrayBuffer())
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes)
  if (bytes[0] === 0x7b) {
    const repo = JSON.parse(bytes.toString('utf8'))
    if (!repo.index_v2) throw new Error('repo.json ohne index_v2')
    return storeApks(repo.index_v2)
  }
  const apks = []
  for (const [field, list] of protoFields(bytes)) {
    if (field !== 101) continue
    for (const [f, ext] of protoFields(list)) {
      if (f !== 1) continue
      for (const [g, resources] of protoFields(ext)) {
        if (g !== 3) continue
        for (const [h, url] of protoFields(resources)) if (h === 1) apks.push(url.toString('utf8'))
      }
    }
  }
  return apks
}

/** Same picks every run (so a failure can be run again), spread over the whole list. */
function sample(list, n) {
  let seed = 20261204
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy.slice(0, n)
}

const args = process.argv.slice(2)
let index = null
let count = 40
while (args[0]?.startsWith('--')) {
  const flag = args.shift()
  if (flag === '--index') index = args.shift()
  else if (flag === '--sample') count = Number(args.shift())
}
const [appApk, ...extensions] = args
if (index) {
  const dir = mkdtempSync(join(tmpdir(), 'sondra-abi-ext-'))
  try {
    for (const url of sample(await storeApks(index), count)) {
      const file = join(dir, url.split('/').pop())
      writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()))
      extensions.push(file)
    }
  } catch (error) {
    console.log(`::warning::Store nicht erreichbar, nichts geprüft: ${error.message}`)
    process.exit(0)
  }
}
if (!appApk || extensions.length === 0) {
  console.error('Aufruf: node scripts/android-abi.mjs <app.apk> <erweiterung.apk>...')
  process.exit(2)
}

const app = parse(dump(appApk)).classes
// Keiyoushi's core (12.2026) names newer tachiyomix 1.7 types, but only touches each when the app defines its
// getter (`keiyoushi.source.internal.AppSupport`, asked by reflection — minified, so it is found by the method name
// it asks for). Without it the reference is never resolved — ART resolves lazily.
const GUARDED = {
  'Leu/kanade/tachiyomi/source/model/SChapter$Thumbnail;': 'getThumbnail',
  'Leu/kanade/tachiyomi/source/model/SManga$ContentRating;': 'getContentRating',
  'Leu/kanade/tachiyomi/source/model/SManga$ReadingMode;': 'getReadingMode',
  'Leu/kanade/tachiyomi/source/model/SManga$Tracker;': 'getTrackers',
  // 22.12.2026, read in its source (LibConversions.kt): each use stands behind the same question.
  'Leu/kanade/tachiyomi/source/model/SManga$Rating;': 'getRating',
  'Leu/kanade/tachiyomi/source/model/SManga$Stats;': 'getStats',
  'Leu/kanade/tachiyomi/source/model/SManga$ExternalLink;': 'getExternalLinks',
  'Leu/kanade/tachiyomi/source/model/SManga$ExtraInfo;': 'getExtraInfo',
  'Leu/kanade/tachiyomi/source/model/SChapter$Stats;': 'getStats',
  'Leu/kanade/tachiyomi/source/model/SChapter$ContentAccess;': 'getContentAccess',
  'Leu/kanade/tachiyomi/source/model/SChapter$ContentAccess$Open;': 'getContentAccess',
  'Leu/kanade/tachiyomi/source/model/SChapter$ContentAccess$Unlocked;': 'getContentAccess',
  'Leu/kanade/tachiyomi/source/model/SChapter$ContentAccess$Locked;': 'getContentAccess',
  'Leu/kanade/tachiyomi/source/model/SChapter$ContentAccess$Scheduled;': 'getContentAccess',
}
// Two native libraries of Mihon are not in Sondra: its image decoder (the few extensions that unscramble pages with it)
// and libarchive (Jellyfin's, which reads books packed on a server; since 27.12.2026). Those extensions fail there. Known
// and said, not hidden — but no reason to stop a build that did not change it.
const KNOWN_GAP = /^L(tachiyomi\/decoder|ca\/mpreg\/imagedecoder|me\/zhanghai\/android\/libarchive)\//
let missingTotal = 0
const gaps = new Set()
for (const apk of extensions) {
  const ext = parse(dump(apk))
  const own = (type) => ext.classes.has(type)
  const missing = new Set()
  const usedPackages = new Map()
  for (const type of ext.refs.types) {
    if (own(type) || PLATFORM.test(type)) continue
    const pkg = type.slice(1, type.lastIndexOf('/') > 0 ? type.lastIndexOf('/') : undefined)
    usedPackages.set(pkg, (usedPackages.get(pkg) ?? 0) + 1)
    if (app.has(type)) continue
    if (GUARDED[type] && ext.refs.strings.has(GUARDED[type])) continue
    if (KNOWN_GAP.test(type)) {
      gaps.add(apk.split('/').pop())
      continue
    }
    missing.add(`Klasse ${type}`)
  }
  for (const [set, kind] of [[ext.refs.methods, 'method'], [ext.refs.fields, 'field']]) {
    for (const ref of set) {
      const [owner, name] = ref.split('|')
      if (own(owner) || PLATFORM.test(owner)) continue
      if (!app.has(owner)) continue // reported (or excused) as a class above
      if (Object.entries(GUARDED).some(([type, guard]) => name.includes(type) && ext.refs.strings.has(guard))) continue
      if (!resolves(app, owner, name, kind)) missing.add(`${kind === 'method' ? 'Methode' : 'Feld'} ${owner}.${name}`)
    }
  }
  const label = apk.split('/').pop()
  const packages = [...usedPackages.keys()].map((p) => p.split('/').slice(0, 2).join('.'))
  console.log(`${missing.size === 0 ? 'ok  ' : 'FEHLT'} ${label}  (${[...new Set(packages)].sort().join(', ')})`)
  for (const line of [...missing].sort()) console.log(`       ${line}`)
  missingTotal += missing.size
}
if (gaps.size > 0) console.log(`\nBekannte Lücke (Bilddecoder und libarchive von Mihon fehlen in Sondra): ${[...gaps].sort().join(', ')}`)
if (missingTotal > 0) {
  console.error(`\n${missingTotal} Bezüge fehlen in ${appApk.split('/').pop()}.`)
  process.exit(1)
}
