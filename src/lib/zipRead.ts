/**
 * Reading a ZIP — a comic book archive (.cbz) — without reading all of it.
 *
 * The central directory sits at the end of the file and says where every
 * entry starts, so a chapter of eighty megabytes opens by reading its last
 * few kilobytes and then only the pages that are looked at. The bytes come
 * from a `ByteSource`: a file on this device is a `Blob.slice`, a file in
 * Google Drive is a `Range` request — the reader does not care which.
 *
 * Supports stored and deflated entries (all a comic archive uses), Zip64
 * and names in UTF-8 or CP437. An encrypted entry or another method is a
 * sentence (`ZipError`), never a crash. Nothing here writes: `zip.ts` does.
 */

/** Bytes by position; `end` is exclusive. */
export interface ByteSource {
  size: number
  read(start: number, end: number): Promise<Uint8Array>
}

export function blobSource(blob: Blob): ByteSource {
  return {
    size: blob.size,
    async read(start, end) {
      return new Uint8Array(await blob.slice(start, end).arrayBuffer())
    },
  }
}

export type ZipErrorCode = 'not-zip' | 'encrypted' | 'method' | 'corrupt' | 'too-large'

export class ZipError extends Error {
  constructor(public code: ZipErrorCode, message?: string) {
    super(message ?? code)
  }
}

export interface ZipEntryInfo {
  name: string
  /** The name's bytes in the archive (as many again stand in front of the entry itself). */
  nameLength: number
  method: number
  compressed: number
  size: number
  /** Where its local header starts. */
  offset: number
  flags: number
  directory: boolean
}

export interface OpenedZip {
  entries: ZipEntryInfo[]
  /** The entry's bytes, inflated. */
  read(entry: ZipEntryInfo): Promise<Uint8Array>
}

/** One page of a chapter is never more than this; a bigger entry is no page. */
export const ENTRY_MAX = 200 * 1024 * 1024

const CP437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ '

function decodeName(bytes: Uint8Array, utf8: boolean): string {
  if (utf8) return new TextDecoder('utf-8').decode(bytes)
  let text = ''
  for (const byte of bytes) text += byte < 128 ? String.fromCharCode(byte) : CP437[byte - 128]
  return text
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** A 64-bit field as a number; archives past 2^53 bytes do not exist. */
const u64 = (data: DataView, at: number) => Number(data.getBigUint64(at, true))

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** What an extra field in front of an entry's bytes usually needs at most (times, Zip64, alignment). */
const HEADER_ROOM = 256

export async function openZip(source: ByteSource): Promise<OpenedZip> {
  if (source.size < 22) throw new ZipError('not-zip')
  // The end-of-central-directory record is in the last 22 bytes plus a comment of up to 64 KB.
  const tailStart = Math.max(0, source.size - 65_557)
  const tail = await source.read(tailStart, source.size)
  const tailView = view(tail)
  let eocd = -1
  for (let at = tail.length - 22; at >= 0; at -= 1) {
    if (tailView.getUint32(at, true) === 0x06054b50) {
      eocd = at
      break
    }
  }
  if (eocd < 0) throw new ZipError('not-zip')

  let total = tailView.getUint16(eocd + 10, true)
  let directorySize = tailView.getUint32(eocd + 12, true)
  let directoryAt = tailView.getUint32(eocd + 16, true)

  // Zip64: the real numbers are in a record the locator in front of the end record points to.
  if (total === 0xffff || directorySize === 0xffffffff || directoryAt === 0xffffffff) {
    const locator = eocd - 20
    if (locator < 0 || tailView.getUint32(locator, true) !== 0x07064b50) throw new ZipError('corrupt')
    const recordAt = u64(tailView, locator + 8)
    const record = await source.read(recordAt, recordAt + 56)
    const recordView = view(record)
    if (record.length < 56 || recordView.getUint32(0, true) !== 0x06064b50) throw new ZipError('corrupt')
    total = u64(recordView, 32)
    directorySize = u64(recordView, 40)
    directoryAt = u64(recordView, 48)
  }
  if (directoryAt + directorySize > source.size) throw new ZipError('corrupt')

  // Nearly always the list lies within what was just read.
  const directory = directoryAt >= tailStart ? tail.subarray(directoryAt - tailStart, directoryAt - tailStart + directorySize) : await source.read(directoryAt, directoryAt + directorySize)
  const data = view(directory)
  const entries: ZipEntryInfo[] = []
  let at = 0
  for (let index = 0; index < total && at + 46 <= directory.length; index += 1) {
    if (data.getUint32(at, true) !== 0x02014b50) throw new ZipError('corrupt')
    const flags = data.getUint16(at + 8, true)
    const method = data.getUint16(at + 10, true)
    let compressed = data.getUint32(at + 20, true)
    let size = data.getUint32(at + 24, true)
    const nameLength = data.getUint16(at + 28, true)
    const extraLength = data.getUint16(at + 30, true)
    const commentLength = data.getUint16(at + 32, true)
    let offset = data.getUint32(at + 42, true)
    const name = decodeName(directory.subarray(at + 46, at + 46 + nameLength), (flags & 0x800) !== 0)

    // Zip64 extra field: only the numbers that were 0xFFFFFFFF are in it, in this order.
    if (size === 0xffffffff || compressed === 0xffffffff || offset === 0xffffffff) {
      let extraAt = at + 46 + nameLength
      const extraEnd = extraAt + extraLength
      while (extraAt + 4 <= extraEnd) {
        const id = data.getUint16(extraAt, true)
        const length = data.getUint16(extraAt + 2, true)
        if (id === 0x0001) {
          let field = extraAt + 4
          if (size === 0xffffffff) {
            size = u64(data, field)
            field += 8
          }
          if (compressed === 0xffffffff) {
            compressed = u64(data, field)
            field += 8
          }
          if (offset === 0xffffffff) offset = u64(data, field)
          break
        }
        extraAt += 4 + length
      }
    }
    entries.push({ name, nameLength, method, compressed, size, offset, flags, directory: name.endsWith('/') })
    at += 46 + nameLength + extraLength + commentLength
  }

  return {
    entries,
    async read(entry) {
      if (entry.flags & 0x1) throw new ZipError('encrypted')
      if (entry.method !== 0 && entry.method !== 8) throw new ZipError('method')
      if (entry.size > ENTRY_MAX || entry.compressed > ENTRY_MAX) throw new ZipError('too-large')
      // The local header has its own name and extra lengths, which may differ from the directory's. Header and bytes are
      // read together with room for both (1.3.9: two questions a page were half the wait on a chapter in Drive).
      const guess = entry.offset + 30 + entry.nameLength + HEADER_ROOM + entry.compressed
      const header = await source.read(entry.offset, Math.min(source.size, guess))
      if (header.length < 30) throw new ZipError('corrupt')
      const headerView = view(header)
      if (headerView.getUint32(0, true) !== 0x04034b50) throw new ZipError('corrupt')
      const start = 30 + headerView.getUint16(26, true) + headerView.getUint16(28, true)
      const stored =
        start + entry.compressed <= header.length
          ? header.slice(start, start + entry.compressed)
          : await source.read(entry.offset + start, entry.offset + start + entry.compressed)
      if (stored.length !== entry.compressed) throw new ZipError('corrupt')
      if (entry.method === 0) return stored
      try {
        return await inflate(stored)
      } catch {
        throw new ZipError('corrupt')
      }
    },
  }
}

/** The sentence for a failure. */
export function zipProblem(error: unknown): string {
  if (error instanceof ZipError) {
    switch (error.code) {
      case 'not-zip':
        return 'Das ist keine ZIP- oder CBZ-Datei.'
      case 'encrypted':
        return 'Das Archiv ist mit einem Passwort geschützt.'
      case 'method':
        return 'Das Archiv ist anders gepackt, als Sondra lesen kann.'
      case 'too-large':
        return 'Eine Seite im Archiv ist zu groß.'
      default:
        return 'Das Archiv ist beschädigt oder unvollständig.'
    }
  }
  return 'Das Archiv liess sich nicht lesen.'
}
