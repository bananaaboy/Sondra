/**
 * A RAR 5 archive written by hand — files stored, not packed — for the tests:
 * there is no `rar` here, and only a decoder may be shipped. The real unrar
 * (node-unrar-js) is what reads it, so an archive it accepts is a real one.
 *
 * Format: https://www.rarlab.com/technote.htm („RAR 5.0 archive format“).
 */

const table = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (bytes) => {
  let c = 0xffffffff
  for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
/** A „vint“: seven bits a byte, the high bit says another follows. */
const vint = (n) => {
  const out = []
  let rest = n
  while (rest >= 0x80) {
    out.push((rest % 0x80) | 0x80)
    rest = Math.floor(rest / 0x80)
  }
  out.push(rest)
  return out
}
const u32 = (n) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]

/** One block: its CRC, then the size, then what the size counts. */
function block(type, flags, specific, dataSize = null) {
  const inner = [...vint(type), ...vint(flags | (dataSize !== null ? 0x2 : 0)), ...(dataSize !== null ? vint(dataSize) : []), ...specific]
  const sized = [...vint(inner.length), ...inner]
  return [...u32(crc32(Uint8Array.from(sized))), ...sized]
}

/** `entries`: [name, Buffer|Uint8Array] pairs. */
export function makeRar5(entries) {
  const out = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00]
  out.push(...block(1, 0, vint(0)))
  for (const [name, data] of entries) {
    const bytes = Buffer.from(name, 'utf8')
    const specific = [...vint(0x4), ...vint(data.length), ...vint(0x20), ...u32(crc32(data)), ...vint(0), ...vint(1), ...vint(bytes.length), ...bytes]
    out.push(...block(2, 0, specific, data.length), ...data)
  }
  out.push(...block(5, 0, vint(0)))
  return Buffer.from(out)
}
