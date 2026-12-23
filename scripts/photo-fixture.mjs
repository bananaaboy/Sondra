// Pieces of photos as cameras write them, for the checks of what a photo tells (`verify:photo`, scenario „bilder“).
export const text = (value) => Uint8Array.from(value, (char) => char.charCodeAt(0))
export const join = (...parts) => {
  const all = parts.map((part) => (typeof part === 'string' ? text(part) : Uint8Array.from(part)))
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of all) (out.set(part, at), (at += part.length))
  return out
}

/** An EXIF block as cameras write it: orientation 6, a camera, a time, a private block, a serial number, and the place. */
export function exif(little, orientation = 6) {
  const bytes = new Uint8Array(700)
  const view = new DataView(bytes.buffer)
  bytes.set(text(little ? 'II' : 'MM'))
  view.setUint16(2, 42, little)
  view.setUint32(4, 8, little)
  let free = 300
  const directory = (at, entries, next = 0) => {
    view.setUint16(at, entries.length, little)
    entries.forEach(([tag, type, value], index) => {
      const entry = at + 2 + index * 12
      view.setUint16(entry, tag, little)
      view.setUint16(entry + 2, type, little)
      const data = typeof value === 'string' ? [...text(`${value}\0`)] : value
      const count = typeof data === 'number' ? 1 : type === 5 ? data.length / 2 : data.length
      view.setUint32(entry + 4, count, little)
      if (typeof data === 'number') return type === 3 ? view.setUint16(entry + 8, data, little) : view.setUint32(entry + 8, data, little)
      const size = type === 5 ? data.length * 4 : data.length
      const spot = size > 4 ? free : entry + 8
      if (size > 4) (view.setUint32(entry + 8, free, little), (free += size + (size & 1)))
      data.forEach((item, i) => (type === 5 ? view.setUint32(spot + i * 4, item, little) : view.setUint8(spot + i, item)))
    })
    view.setUint32(at + 2 + entries.length * 12, next, little)
  }
  directory(8, [[0x010f, 2, 'Acme'], [0x0110, 2, 'Kamera 7'], [0x0112, 3, orientation], [0x8769, 4, 120], [0x8825, 4, 200]])
  directory(120, [[0x9003, 2, '2026:08:14 17:03:22'], [0x927c, 7, [...text('MAKER Zuerich Hauptbahnhof')]], [0xa431, 2, 'SN-123456']])
  directory(200, [[1, 2, 'N'], [2, 5, [47, 1, 22, 1, 3684, 100]], [3, 2, 'W'], [4, 5, [8, 1, 32, 1, 3012, 100]], [29, 2, '2026:08:14']])
  return bytes.slice(0, free)
}
export const segment = (marker, ...parts) => {
  const body = join(...parts)
  return join([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255], body)
}
