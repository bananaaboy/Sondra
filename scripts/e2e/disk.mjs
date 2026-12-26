// What stands in a browser profile's files, whatever the browser itself would still show of it: Chromium keeps
// `localStorage` and IndexedDB in LevelDB, whose files are only ever added to. Reads its tables (Snappy) and logs, and
// every other file as it is.
import fs from 'node:fs'
import path from 'node:path'

function varint(data, at) {
  let value = 0
  let shift = 1
  for (;;) {
    const byte = data[at++]
    value += (byte & 127) * shift
    shift *= 128
    if (byte < 128) return [value, at]
  }
}

function unsnappy(data) {
  let [size, at] = varint(data, 0)
  const out = Buffer.alloc(size)
  let to = 0
  while (at < data.length) {
    const tag = data[at++]
    if ((tag & 3) === 0) {
      let length = tag >> 2
      if (length >= 60) {
        const bytes = length - 59
        length = data.readUIntLE(at, bytes)
        at += bytes
      }
      data.copy(out, to, at, at + length + 1)
      at += length + 1
      to += length + 1
      continue
    }
    let length, back
    if ((tag & 3) === 1) [length, back, at] = [((tag >> 2) & 7) + 4, ((tag >> 5) << 8) | data[at], at + 1]
    else if ((tag & 3) === 2) [length, back, at] = [(tag >> 2) + 1, data.readUInt16LE(at), at + 2]
    else [length, back, at] = [(tag >> 2) + 1, data.readUInt32LE(at), at + 4]
    for (let i = 0; i < length; i += 1, to += 1) out[to] = out[to - back]
  }
  return out
}

/** Every block of a table, opened. */
function table(data) {
  const block = (offset, size) => (data[offset + size] === 1 ? unsnappy(data.subarray(offset, offset + size)) : data.subarray(offset, offset + size))
  const foot = data.subarray(data.length - 48)
  let at = varint(foot, 0)[1]
  at = varint(foot, at)[1]
  let offset, size
  ;[offset, at] = varint(foot, at)
  ;[size, at] = varint(foot, at)
  const index = block(offset, size)
  const end = index.length - 4 - 4 * index.readUInt32LE(index.length - 4)
  const blocks = []
  for (at = 0; at < end; ) {
    let unshared, length
    ;[, at] = varint(index, at)
    ;[unshared, at] = varint(index, at)
    ;[length, at] = varint(index, at)
    at += unshared
    const handle = index.subarray(at, at + length)
    at += length
    const [start, next] = varint(handle, 0)
    blocks.push(block(start, varint(handle, next)[0]))
  }
  return Buffer.concat(blocks)
}

/** A log's records without the seven bytes before each piece. */
function log(data) {
  const pieces = []
  for (let from = 0; from < data.length; from += 32768) {
    const end = Math.min(from + 32768, data.length)
    for (let at = from; at + 7 <= end; ) {
      const length = data.readUInt16LE(at + 4)
      if (length === 0 && data[at + 6] === 0) break
      pieces.push(data.subarray(at + 7, at + 7 + length))
      at += 7 + length
    }
  }
  return Buffer.concat(pieces)
}

/** Which of the words stand in which files below `root`: „path: word“. Throws for a table it cannot read. */
export function wordsOnDisk(root, words) {
  const found = []
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = path.join(entry.parentPath, entry.name)
    const data = fs.readFileSync(file)
    const forms = [data]
    if (entry.name.endsWith('.ldb')) forms.push(table(data))
    else if (entry.name.endsWith('.log') && /leveldb$/.test(entry.parentPath)) forms.push(log(data))
    for (const word of words) if (forms.some((form) => form.includes(word) || form.includes(Buffer.from(word, 'utf16le')))) found.push(`${path.relative(root, file)}: ${word}`)
  }
  return found
}
