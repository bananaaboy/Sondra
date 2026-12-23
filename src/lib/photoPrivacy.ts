/**
 * What a photo tells besides the picture — where it was taken, when, with which device — and taking it out again.
 *
 * The picture itself is never touched: no re-encoding, the same pixels byte for byte. „Only the place“ blanks the
 * places in the file where it stands (EXIF, XMP, IPTC, and what cameras append: a preview, a short film), so nothing
 * else moves. „Everything“ keeps only what the picture needs to look right: its rotation and its colour profile.
 *
 * Pure functions over bytes, for JPEG, PNG, WebP, HEIC/AVIF and TIFF; runs under Node (`verify:photo`).
 */

export interface PhotoFacts {
  format: 'jpeg' | 'png' | 'webp' | 'heif' | 'tiff' | null
  /** Where it was taken, in degrees. */
  place: { lat: number; lon: number } | null
  /** A place written in words. */
  placeName: string | null
  /** `2026-08-14 17:03`, as the camera's clock had it. */
  taken: string | null
  camera: string | null
  /** A serial number or an owner's name: it ties photos to one device or person. */
  personal: boolean
  /** Anything of this, or other details, stands in the file. */
  any: boolean
}
export type Strip = 'place' | 'all'

type Bytes = Uint8Array
interface Block {
  kind: 'exif' | 'xmp' | 'iptc'
  start: number
  end: number
}

const NOTHING: PhotoFacts = { format: null, place: null, placeName: null, taken: null, camera: null, personal: false, any: false }
const latin = (bytes: Bytes, from = 0, to = bytes.length) => {
  let text = ''
  for (let at = from; at < to; at += 8192) text += String.fromCharCode(...bytes.subarray(at, Math.min(to, at + 8192)))
  return text
}
const startsWith = (bytes: Bytes, at: number, text: string) => {
  if (at < 0 || at + text.length > bytes.length) return false
  for (let i = 0; i < text.length; i += 1) if (bytes[at + i] !== text.charCodeAt(i)) return false
  return true
}
const u32 = (bytes: Bytes, at: number) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0
const u16 = (bytes: Bytes, at: number) => (bytes[at] << 8) | bytes[at + 1]
const put32 = (bytes: Bytes, at: number, value: number) => bytes.set([value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255], at)
const join = (parts: Bytes[]) => {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) (all.set(part, at), (at += part.length))
  return all
}
const text = (value: string) => Uint8Array.from(value, (char) => char.charCodeAt(0))

export function photoFormat(bytes: Bytes): PhotoFacts['format'] {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg'
  if (startsWith(bytes, 1, 'PNG\r\n')) return 'png'
  if (startsWith(bytes, 0, 'RIFF') && startsWith(bytes, 8, 'WEBP')) return 'webp'
  if (startsWith(bytes, 4, 'ftyp') && /^(hei[cfmsx]|hev[cmsx]|mif1|msf1|avi[fs])/.test(latin(bytes, 8, 12))) return 'heif'
  if (startsWith(bytes, 0, 'II*\0') || startsWith(bytes, 0, 'MM\0*')) return 'tiff'
  return null
}

/* -- TIFF: the shape EXIF has ------------------------------------------------------------------------------ */

const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8]
interface Entry {
  tag: number
  type: number
  count: number
  /** Where the entry itself stands, and where its value does, in the file. */
  at: number
  value: number
  bytes: number
}
class Tiff {
  readonly view: DataView
  readonly little: boolean
  readonly ok: boolean
  private readonly bytes: Bytes
  private readonly start: number
  private readonly end: number
  constructor(bytes: Bytes, start: number, end: number) {
    this.bytes = bytes
    this.start = start
    this.end = end
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.little = startsWith(bytes, start, 'II*\0')
    this.ok = end - start >= 14 && (this.little || startsWith(bytes, start, 'MM\0*'))
  }
  short(at: number): number {
    return this.view.getUint16(at, this.little)
  }
  long(at: number): number {
    return this.view.getUint32(at, this.little)
  }
  /** The directories hanging in a row: the picture's own, then its thumbnail's. */
  *directories(): Generator<number> {
    const seen = new Set<number>()
    let offset = this.ok ? this.long(this.start + 4) : 0
    while (offset > 0 && !seen.has(offset) && seen.size < 64) {
      seen.add(offset)
      const at = this.start + offset
      if (at + 2 > this.end || at + 2 + this.short(at) * 12 + 4 > this.end) return
      yield at
      offset = this.long(at + 2 + this.short(at) * 12)
    }
  }
  entries(at: number): Entry[] {
    if (at < this.start || at + 2 > this.end) return []
    const count = this.short(at)
    if (at + 2 + count * 12 > this.end) return []
    return Array.from({ length: count }, (_, index) => {
      const entry = at + 2 + index * 12
      const type = this.short(entry + 2)
      const amount = this.long(entry + 4)
      const size = (SIZES[type] ?? 0) * amount
      return { tag: this.short(entry), type, count: amount, at: entry, value: size > 4 ? this.start + this.long(entry + 8) : entry + 8, bytes: size }
    }).filter((entry) => entry.value >= this.start && entry.value + entry.bytes <= this.end)
  }
  sub(entry: Entry | undefined): number {
    return entry && entry.bytes === 4 ? this.start + this.long(entry.value) : -1
  }
  ascii(entry: Entry | undefined): string {
    return entry && entry.type === 2 ? latin(this.bytes, entry.value, entry.value + entry.bytes).split('\0')[0].trim() : ''
  }
  rationals(entry: Entry | undefined): number[] {
    if (!entry || (entry.type !== 5 && entry.type !== 10)) return []
    return Array.from({ length: Math.min(entry.count, 8) }, (_, index) => this.long(entry.value + index * 8) / (this.long(entry.value + index * 8 + 4) || 1))
  }
  /** Blanks an entry's value and takes the entry out of its directory; the directory only gets shorter, nothing moves. */
  drop(at: number, tag: number): void {
    const entry = this.entries(at).find((one) => one.tag === tag)
    if (!entry) return
    this.bytes.fill(0, entry.value, entry.value + entry.bytes)
    const count = this.short(at)
    const end = at + 2 + count * 12 + 4
    this.bytes.copyWithin(entry.at, entry.at + 12, end)
    this.bytes.fill(0, end - 12, end)
    this.view.setUint16(at, count - 1, this.little)
  }
}
const GPS = 0x8825
const EXIF = 0x8769
const MAKER = 0x927c
const ORIENTATION = 0x0112

function readTiff(bytes: Bytes, start: number, end: number): Partial<PhotoFacts> & { orientation: number } {
  const tiff = new Tiff(bytes, start, end)
  const found: Partial<PhotoFacts> & { orientation: number } = { orientation: 1 }
  const [first] = tiff.directories()
  if (first === undefined) return found
  const top = tiff.entries(first)
  const by = (list: Entry[], tag: number) => list.find((entry) => entry.tag === tag)
  const turn = by(top, ORIENTATION)
  if (turn && turn.type === 3) found.orientation = tiff.short(turn.value)
  const make = tiff.ascii(by(top, 0x010f))
  const model = tiff.ascii(by(top, 0x0110))
  found.camera = (model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]) ? model : `${make} ${model}`).trim() || null
  const inner = tiff.entries(tiff.sub(by(top, EXIF)))
  const when = tiff.ascii(by(inner, 0x9003)) || tiff.ascii(by(top, 0x0132))
  found.taken = /^\d{4}:\d\d:\d\d \d\d:\d\d/.test(when) ? `${when.slice(0, 10).replaceAll(':', '-')} ${when.slice(11, 16)}` : null
  found.personal = Boolean(tiff.ascii(by(inner, 0xa430)) || tiff.ascii(by(inner, 0xa431)) || tiff.ascii(by(inner, 0xa435)) || tiff.ascii(by(top, 0x013b)))
  const gps = tiff.entries(tiff.sub(by(top, GPS)))
  const degrees = (value: Entry | undefined, side: string, minus: string) => {
    const [d, m = 0, s = 0] = tiff.rationals(value)
    return d === undefined || !Number.isFinite(d + m + s) ? null : (side.toUpperCase().startsWith(minus) ? -1 : 1) * (d + m / 60 + s / 3600)
  }
  const lat = degrees(by(gps, 2), tiff.ascii(by(gps, 1)), 'S')
  const lon = degrees(by(gps, 4), tiff.ascii(by(gps, 3)), 'W')
  if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) found.place = { lat, lon }
  found.any = top.some((entry) => entry.tag !== ORIENTATION)
  return found
}

function blankTiffPlace(bytes: Bytes, start: number, end: number): void {
  const tiff = new Tiff(bytes, start, end)
  for (const at of [...tiff.directories()]) {
    const list = tiff.entries(at)
    const gps = tiff.sub(list.find((entry) => entry.tag === GPS))
    for (const entry of tiff.entries(gps)) (bytes.fill(0, entry.value, entry.value + entry.bytes), bytes.fill(0, entry.at, entry.at + 12))
    if (gps > 0 && gps + 2 <= end) tiff.view.setUint16(gps, 0, tiff.little)
    tiff.drop(at, GPS)
    // The maker's private block: some cameras write the place there too, and nobody outside can read what it says.
    const inner = tiff.sub(list.find((entry) => entry.tag === EXIF))
    if (inner > 0) tiff.drop(inner, MAKER)
  }
}

/** The smallest EXIF there is: which way is up. */
const orientationOnly = (orientation: number) =>
  Uint8Array.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0])

/* -- XMP and IPTC: the same in words ------------------------------------------------------------------------- */

const PLACE_NAME = /^(gps.*|.*(latitude|longitude|altitude)|city|state|country.*|(sub)?location.*|provincestate|worldregion|lat|long?)$/i
const spaces = (bytes: Bytes, from: number, to: number) => bytes.fill(0x20, from, to)

/** The place in an XMP packet, as attributes or as elements; what stood there becomes blanks of the same length. */
function eachXmpPlace(xmp: string, found: (from: number, to: number, name: string, value: string) => void): void {
  for (const match of xmp.matchAll(/\s([\w-]+):([\w-]+)\s*=\s*("[^"]*"|'[^']*')/g)) {
    if (match[1] !== 'xmlns' && PLACE_NAME.test(match[2])) found(match.index + 1, match.index + match[0].length, match[2], match[3].slice(1, -1))
  }
  for (const match of xmp.matchAll(/<([\w-]+):([\w-]+)(?:\s[^>]*)?>/g)) {
    if (!PLACE_NAME.test(match[2])) continue
    const close = `</${match[1]}:${match[2]}>`
    const end = match[0].endsWith('/>') ? match.index + match[0].length : xmp.indexOf(close, match.index) + close.length
    if (end >= match.index + match[0].length) found(match.index, end, match[2], xmp.slice(match.index + match[0].length, end - close.length).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
  }
}
function readXmp(xmp: string): Partial<PhotoFacts> {
  const facts: Partial<PhotoFacts> = { any: true }
  const names: string[] = []
  let lat: number | null = null
  let lon: number | null = null
  const degrees = (value: string) => {
    const parts = /^(\d+)[,.](?:(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?)([NSEW])$/i.exec(value)
    return parts ? (/[SW]/i.test(parts[4]) ? -1 : 1) * (Number(parts[1]) + Number(parts[2]) / 60 + Number(parts[3] ?? 0) / 3600) : Number.isFinite(Number.parseFloat(value)) ? Number.parseFloat(value) : null
  }
  eachXmpPlace(xmp, (_from, _to, name, value) => {
    if (!value) return
    if (/latitude$/i.test(name)) lat ??= degrees(value)
    else if (/longitude$/i.test(name)) lon ??= degrees(value)
    else if (/^(city|state|country|countryname|location|sublocation|provincestate)$/i.test(name) && !names.includes(value)) names.push(value)
  })
  if (lat !== null && lon !== null && (lat !== 0 || lon !== 0)) facts.place = { lat, lon }
  if (names.length > 0) facts.placeName = decodeUtf8(names.join(', '))
  return facts
}
const decodeUtf8 = (latinText: string) => new TextDecoder().decode(text(latinText))

/** The records of an IPTC block that name a place: 2:26, 2:27, 2:90, 2:92, 2:95, 2:100, 2:101. */
const IPTC_PLACE = new Set([26, 27, 90, 92, 95, 100, 101])
function eachIptcPlace(bytes: Bytes, start: number, end: number, found: (from: number, to: number) => void): void {
  for (let at = start; at + 5 <= end; ) {
    if (bytes[at] !== 0x1c || bytes[at + 1] > 9) {
      at += 1
      continue
    }
    const length = u16(bytes, at + 3)
    if (length >= 0x8000 || at + 5 + length > end) return
    if (bytes[at + 1] === 2 && IPTC_PLACE.has(bytes[at + 2])) found(at + 5, at + 5 + length)
    at += 5 + length
  }
}

/** A short film some phones append to the photo keeps its own place. */
function eachFilmPlace(bytes: Bytes, start: number, found: (from: number, to: number) => void): void {
  for (let at = start + 4; at + 8 < bytes.length; at += 1) {
    if ((bytes[at] === 0xa9 && startsWith(bytes, at + 1, 'xyz')) || (bytes[at] === 0x6c && startsWith(bytes, at, 'loci'))) {
      const size = u32(bytes, at - 4)
      if (size > 8 && size < 1024 && at - 4 + size <= bytes.length) found(at, at - 4 + size)
    }
  }
}

/* -- The files ------------------------------------------------------------------------------------------------- */

const XMP_HEAD = 'http://ns.adobe.com/xap/1.0/\0'
const XMP_MORE = 'http://ns.adobe.com/xmp/extension/\0'
interface Segment {
  marker: number
  start: number
  end: number
}
/** A JPEG's segments up to the picture data, and where the picture ends. */
function jpegParts(bytes: Bytes): { segments: Segment[]; data: number; end: number } {
  const segments: Segment[] = []
  let at = 2
  let data = bytes.length
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) break
    const marker = bytes[at + 1]
    if (marker === 0xff) {
      at += 1
      continue
    }
    const end = at + 2 + u16(bytes, at + 2)
    if (marker === 0xda) {
      data = at
      break
    }
    if (end > bytes.length) break
    segments.push({ marker, start: at, end })
    at = end
  }
  if (data === bytes.length) data = at
  // Through the scans: a marker there is a restart (kept in the data), another table or scan, or the end.
  at = data
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff || bytes[at + 1] === 0 || bytes[at + 1] === 0xff || (bytes[at + 1] >= 0xd0 && bytes[at + 1] <= 0xd7)) at += 1
    else if (bytes[at + 1] === 0xd9) return { segments, data, end: at + 2 }
    else at += 2 + u16(bytes, at + 2)
  }
  return { segments, data, end: bytes.length }
}
function jpegBlock(bytes: Bytes, { marker, start, end }: Segment): Block | null {
  if (marker === 0xe1 && startsWith(bytes, start + 4, 'Exif\0')) return { kind: 'exif', start: start + 10, end }
  if (marker === 0xe1 && startsWith(bytes, start + 4, XMP_HEAD)) return { kind: 'xmp', start: start + 4 + XMP_HEAD.length, end }
  if (marker === 0xe1 && startsWith(bytes, start + 4, XMP_MORE)) return { kind: 'xmp', start: start + 4 + XMP_MORE.length + 40, end }
  if (marker === 0xed && startsWith(bytes, start + 4, 'Photoshop 3.0\0')) return { kind: 'iptc', start: start + 18, end }
  return null
}

/** EXIF blocks in what follows the picture itself: previews and second pictures bring their own. */
function tailBlocks(bytes: Bytes, from: number): Block[] {
  const blocks: Block[] = []
  for (let at = from; at + 14 < bytes.length; at += 1) {
    if (bytes[at] === 0x45 && startsWith(bytes, at, 'Exif\0\0')) blocks.push({ kind: 'exif', start: at + 6, end: Math.min(bytes.length, at + 6 + 65_536) })
    else if (bytes[at] === 0x3c && startsWith(bytes, at, '<x:xmpmeta')) {
      const end = latin(bytes, at, Math.min(bytes.length, at + 1_000_000)).indexOf('</x:xmpmeta>')
      if (end > 0) blocks.push({ kind: 'xmp', start: at, end: at + end })
    }
  }
  return blocks
}

interface Chunk {
  type: string
  start: number
  /** Its payload. */
  from: number
  to: number
  end: number
}
function pngChunks(bytes: Bytes): Chunk[] {
  const chunks: Chunk[] = []
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = u32(bytes, at)
    if (at + 12 + length > bytes.length) break
    chunks.push({ type: latin(bytes, at + 4, at + 8), start: at, from: at + 8, to: at + 8 + length, end: at + 12 + length })
    at += 12 + length
  }
  return chunks
}
function webpChunks(bytes: Bytes): Chunk[] {
  const chunks: Chunk[] = []
  for (let at = 12; at + 8 <= bytes.length; ) {
    const length = (bytes[at + 4] | (bytes[at + 5] << 8) | (bytes[at + 6] << 16) | (bytes[at + 7] << 24)) >>> 0
    if (at + 8 + length > bytes.length) break
    chunks.push({ type: latin(bytes, at, at + 4), start: at, from: at + 8, to: at + 8 + length, end: Math.min(bytes.length, at + 8 + length + (length & 1)) })
    at += 8 + length + (length & 1)
  }
  return chunks
}

/** HEIC and AVIF keep EXIF and XMP as items beside the picture; `iinf` names them, `iloc` says where they lie. */
function heifBlocks(bytes: Bytes): Block[] {
  const boxes = function* (from: number, to: number): Generator<{ type: string; from: number; to: number }> {
    for (let at = from; at + 8 <= to; ) {
      let size = u32(bytes, at)
      let head = 8
      if (size === 1) ((size = u32(bytes, at + 8) * 2 ** 32 + u32(bytes, at + 12)), (head = 16))
      if (size === 0) size = to - at
      if (size < head || at + size > to) return
      yield { type: latin(bytes, at + 4, at + 8), from: at + head, to: at + size }
      at += size
    }
  }
  const meta = [...boxes(0, bytes.length)].find((box) => box.type === 'meta')
  if (!meta) return []
  const inside = [...boxes(meta.from + 4, meta.to)]
  const kinds = new Map<number, Block['kind']>()
  const names = inside.find((box) => box.type === 'iinf')
  if (names) {
    for (const box of boxes(names.from + (bytes[names.from] === 0 ? 6 : 8), names.to)) {
      if (box.type !== 'infe' || bytes[box.from] < 2) continue
      const wide = bytes[box.from] > 2
      const id = wide ? u32(bytes, box.from + 4) : u16(bytes, box.from + 4)
      const type = latin(bytes, box.from + (wide ? 10 : 8), box.from + (wide ? 14 : 12))
      if (type === 'Exif') kinds.set(id, 'exif')
      if (type === 'mime' && latin(bytes, box.from, box.to).includes('rdf+xml')) kinds.set(id, 'xmp')
    }
  }
  const where = inside.find((box) => box.type === 'iloc')
  const store = inside.find((box) => box.type === 'idat')
  const blocks: Block[] = []
  if (!where) return blocks
  const version = bytes[where.from]
  let at = where.from + 4
  const [offsets, lengths, bases, indexes] = [bytes[at] >> 4, bytes[at] & 15, bytes[at + 1] >> 4, version > 0 ? bytes[at + 1] & 15 : 0]
  at += 2
  const number = (size: number) => {
    let value = 0
    for (let i = 0; i < size; i += 1) value = value * 256 + bytes[at++]
    return value
  }
  const items = number(version < 2 ? 2 : 4)
  for (let i = 0; i < items && at < where.to; i += 1) {
    const id = number(version < 2 ? 2 : 4)
    const method = version > 0 ? number(2) & 15 : 0
    number(2)
    const base = number(bases)
    const extents = number(2)
    for (let e = 0; e < extents && at < where.to; e += 1) {
      number(indexes)
      const start = base + number(offsets) + (method === 1 && store ? store.from : 0)
      const end = start + number(lengths)
      const kind = kinds.get(id)
      if (!kind || method > 1 || extents > 1 || end > bytes.length) continue
      // Four bytes say where the TIFF part begins.
      blocks.push(kind === 'exif' ? { kind, start: start + 4 + u32(bytes, start), end } : { kind, start, end })
    }
  }
  return blocks.filter((block) => block.start < block.end)
}

const tiffStart = (bytes: Bytes, from: number) => (startsWith(bytes, from, 'Exif\0\0') ? from + 6 : from)
function blocksOf(bytes: Bytes): { blocks: Block[]; film: number } {
  switch (photoFormat(bytes)) {
    case 'jpeg': {
      const { segments, end } = jpegParts(bytes)
      return { blocks: [...segments.map((segment) => jpegBlock(bytes, segment)).filter((block): block is Block => block !== null), ...tailBlocks(bytes, end)], film: end }
    }
    case 'png':
      return {
        blocks: pngChunks(bytes).flatMap((chunk): Block[] =>
          chunk.type === 'eXIf' ? [{ kind: 'exif', start: tiffStart(bytes, chunk.from), end: chunk.to }] : chunk.type === 'iTXt' && startsWith(bytes, chunk.from, 'XML:com.adobe.xmp\0\0') ? [{ kind: 'xmp', start: chunk.from + 20, end: chunk.to }] : [],
        ),
        film: bytes.length,
      }
    case 'webp':
      return {
        blocks: webpChunks(bytes).flatMap((chunk): Block[] => (chunk.type === 'EXIF' ? [{ kind: 'exif', start: tiffStart(bytes, chunk.from), end: chunk.to }] : chunk.type === 'XMP ' ? [{ kind: 'xmp', start: chunk.from, end: chunk.to }] : [])),
        film: bytes.length,
      }
    case 'heif':
      return { blocks: heifBlocks(bytes), film: bytes.length }
    case 'tiff':
      return { blocks: [{ kind: 'exif', start: 0, end: bytes.length }], film: bytes.length }
    default:
      return { blocks: [], film: bytes.length }
  }
}

/** What the file says about where, when and with what it was taken. */
export function photoFacts(bytes: Bytes): PhotoFacts {
  const format = photoFormat(bytes)
  if (!format) return NOTHING
  const facts: PhotoFacts = { ...NOTHING, format }
  try {
    const { blocks, film } = blocksOf(bytes)
    for (const block of blocks) {
      if (block.kind === 'iptc') {
        const names: string[] = []
        eachIptcPlace(bytes, block.start, block.end, (from, to) => to - from > 3 && names.push(latin(bytes, from, to).trim()))
        if (names.some(Boolean)) facts.placeName ??= decodeUtf8(names.filter(Boolean).join(', '))
        facts.any = true
        continue
      }
      const part = block.kind === 'exif' ? readTiff(bytes, block.start, block.end) : readXmp(latin(bytes, block.start, block.end))
      facts.place ??= part.place ?? null
      facts.placeName ??= part.placeName ?? null
      facts.taken ??= part.taken ?? null
      facts.camera ??= part.camera ?? null
      facts.personal ||= part.personal ?? false
      facts.any ||= part.any ?? false
    }
    eachFilmPlace(bytes, film, (from, to) => {
      const said = /([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(latin(bytes, from, to))
      facts.place ??= said ? { lat: Number(said[1]), lon: Number(said[2]) } : null
      facts.any = true
    })
  } catch {
    // A file cut short or bent: what was read until there counts.
  }
  return facts
}

let crcTable: Uint32Array | null = null
function crc(bytes: Bytes, from: number, to: number): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  let value = 0xffffffff
  for (let at = from; at < to; at += 1) value = crcTable[(value ^ bytes[at]) & 255] ^ (value >>> 8)
  return (value ^ 0xffffffff) >>> 0
}
const pngChunk = (type: string, payload: Bytes) => {
  const chunk = join([new Uint8Array(4), text(type), payload, new Uint8Array(4)])
  put32(chunk, 0, payload.length)
  put32(chunk, chunk.length - 4, crc(chunk, 4, chunk.length - 4))
  return chunk
}

function blankPlace(source: Bytes): Bytes {
  const bytes = source.slice()
  const { blocks, film } = blocksOf(bytes)
  for (const block of blocks) {
    if (block.kind === 'exif') blankTiffPlace(bytes, block.start, block.end)
    else if (block.kind === 'iptc') eachIptcPlace(bytes, block.start, block.end, (from, to) => spaces(bytes, from, to))
    else {
      eachXmpPlace(latin(bytes, block.start, block.end), (from, to) => spaces(bytes, block.start + from, block.start + to))
      // Written in a way this does not know: then the whole packet goes.
      if (/(latitude|longitude)["'\s>]*[=>]/i.test(latin(bytes, block.start, block.end))) spaces(bytes, block.start, block.end)
    }
  }
  eachFilmPlace(bytes, film, (from, to) => (bytes.set(text('free'), from), bytes.fill(0, from + 4, to)))
  if (photoFormat(bytes) !== 'png') return bytes
  // PNG checks every chunk, and keeps details packed away in texts of other programs: those go whole.
  return join([
    bytes.subarray(0, 8),
    ...pngChunks(bytes).flatMap((chunk) => {
      if (chunk.type === 'eXIf' || chunk.type === 'iTXt') {
        if (chunk.type === 'iTXt' && startsWith(bytes, chunk.from, 'XML:com.adobe.xmp\0\x01')) return []
        return [pngChunk(chunk.type, bytes.subarray(chunk.from, chunk.to))]
      }
      if (/^[tz]EXt$/.test(chunk.type) && /^(raw profile|exif|.*gps|.*location)/i.test(latin(bytes, chunk.from, Math.min(chunk.to, chunk.from + 80)))) return []
      return [bytes.subarray(chunk.start, chunk.end)]
    }),
  ])
}

function blankAll(source: Bytes): Bytes {
  const { blocks, film } = blocksOf(source)
  // Its own rotation, not that of a preview hanging behind it.
  const main = blocks.find((block) => block.kind === 'exif' && block.start < film)
  const turned = main ? readTiff(source, main.start, main.end).orientation : 1
  const orientation = turned > 1 && turned <= 8 ? turned : 0
  switch (photoFormat(source)) {
    case 'jpeg': {
      const { segments, data, end } = jpegParts(source)
      const kept = segments.filter(({ marker, start }) => {
        if (marker === 0xfe) return false
        if (marker < 0xe0 || marker > 0xef) return true
        // JFIF, the colour profile, and Adobe's word on how the colours are stored.
        return marker === 0xe0 ? startsWith(source, start + 4, 'JFIF\0') : marker === 0xe2 ? startsWith(source, start + 4, 'ICC_PROFILE\0') : marker === 0xee
      })
      const turn = orientation ? [join([Uint8Array.from([0xff, 0xe1, 0, 34]), text('Exif\0\0'), orientationOnly(orientation)])] : []
      const jfif = kept[0]?.marker === 0xe0 ? 1 : 0
      const cut = (list: Segment[]) => list.map(({ start, end: stop }) => source.subarray(start, stop))
      return join([source.subarray(0, 2), ...cut(kept.slice(0, jfif)), ...turn, ...cut(kept.slice(jfif)), source.subarray(data, end)])
    }
    case 'png': {
      const out = [source.subarray(0, 8)]
      for (const chunk of pngChunks(source)) {
        if (/^(eXIf|iTXt|tEXt|zTXt|tIME)$/.test(chunk.type)) continue
        out.push(source.subarray(chunk.start, chunk.end))
        if (chunk.type === 'IHDR' && orientation) out.push(pngChunk('eXIf', orientationOnly(orientation)))
      }
      return join(out)
    }
    case 'webp': {
      const out: Bytes[] = [source.slice(0, 12)]
      for (const chunk of webpChunks(source)) {
        if (chunk.type === 'XMP ' || chunk.type === 'EXIF') continue
        const part = source.slice(chunk.start, chunk.end)
        if (chunk.type === 'VP8X') part[8] = (part[8] & ~0x0c) | (orientation ? 0x08 : 0)
        out.push(part)
      }
      if (orientation) out.push(join([text('EXIF'), Uint8Array.from([26, 0, 0, 0]), orientationOnly(orientation)]))
      const all = join(out)
      new DataView(all.buffer).setUint32(4, all.length - 8, true)
      return all
    }
    case 'heif': {
      const bytes = source.slice()
      for (const block of blocks) {
        const blank = block.kind === 'exif' ? orientationOnly(orientation || 1) : text('<x:xmpmeta xmlns:x="adobe:ns:meta/"/>')
        bytes.fill(block.kind === 'exif' ? 0 : 0x20, block.start, block.end)
        if (blank.length <= block.end - block.start) bytes.set(blank, block.start)
      }
      return bytes
    }
    default:
      return blankPlace(source)
  }
}

/** The same picture without the place, or without any details. Throws when the file is none it knows. */
export function stripPhoto(bytes: Bytes, what: Strip): Bytes {
  if (!photoFormat(bytes)) throw new Error('In dieser Art Datei kennt Sondra die Angaben nicht. Speichern Sie das Bild als JPEG, PNG oder WebP — dabei fallen sie weg.')
  const clean = what === 'all' ? blankAll(bytes) : blankPlace(bytes)
  const left = photoFacts(clean)
  if (left.place || left.placeName) throw new Error('Der Standort liess sich nicht ganz entfernen. Speichern Sie das Bild neu als JPEG, PNG oder WebP — dabei fallen alle Angaben weg.')
  return clean
}

/** `47,3769° N, 8,5417° O` — four digits are some ten metres. */
export function placeText({ lat, lon }: { lat: number; lon: number }): string {
  const say = (value: number, plus: string, minus: string) => `${Math.abs(value).toLocaleString('de-DE', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}° ${value < 0 ? minus : plus}`
  return `${say(lat, 'N', 'S')}, ${say(lon, 'O', 'W')}`
}
