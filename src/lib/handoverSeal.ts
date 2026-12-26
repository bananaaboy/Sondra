/**
 * Files on their way between two devices through Drive („Geräte“, when no direct line opens), sealed (1.3.13).
 *
 * Each file has a key of its own, 32 random bytes, used for this one file and never again; it travels in the message
 * that says where the file lies, and that message only the other device can open (`deviceIdentity.ts`). Drive holds
 * noise under a name that says nothing.
 *
 * Pieces of 8 MB, each AES-GCM with its number as the nonce — the key is used once, so a number is enough, and a
 * piece sealed twice (an upload that is tried again) is the same bytes. Each is bound to its place and to the length
 * of the whole: pieces cannot be swapped, and a file cut short is noticed.
 */
const PIECE = 8 * 1024 * 1024
const TAG = 16
const STEP = PIECE + TAG

const importKey = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
const params = (index: number, size: number) => {
  const iv = new Uint8Array(12)
  new DataView(iv.buffer).setUint32(8, index)
  return { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`${index}/${size}`) }
}
const pieces = (size: number) => Math.max(1, Math.ceil(size / PIECE))

const toText = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromText = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>

/** How long a file of `size` bytes is once sealed. */
export const sealedSize = (size: number): number => size + pieces(size) * TAG

/** A file to upload sealed: Drive's client asks for it part by part, so a long film is never sealed whole in memory. */
export interface SealedFile {
  size: number
  type: string
  /** Bytes `start` to `end` (exclusive) of the sealed file. */
  part(start: number, end: number): Promise<Blob>
  /** For the other device, and nobody else. */
  key: string
}

export async function sealedFile(file: Blob): Promise<SealedFile> {
  const raw = crypto.getRandomValues(new Uint8Array(32))
  const key = await importKey(raw)
  // The upload's parts and these pieces are not the same length: the one last sealed is usually needed twice.
  let held: { index: number; bytes: Uint8Array } | null = null
  const piece = async (index: number): Promise<Uint8Array> => {
    if (held?.index !== index) {
      const plain = await file.slice(index * PIECE, (index + 1) * PIECE).arrayBuffer()
      held = { index, bytes: new Uint8Array(await crypto.subtle.encrypt(params(index, file.size), key, plain)) }
    }
    return held.bytes
  }
  return {
    size: sealedSize(file.size),
    type: 'application/octet-stream',
    key: toText(raw),
    async part(start, end) {
      const parts: Uint8Array<ArrayBuffer>[] = []
      for (let index = Math.floor(start / STEP); index * STEP < end; index += 1) {
        const from = index * STEP
        parts.push((await piece(index)).slice(Math.max(0, start - from), end - from))
      }
      return new Blob(parts, { type: 'application/octet-stream' })
    },
  }
}

export interface Opener {
  /** What of the file is whole after these bytes, in order. */
  push(chunk: Uint8Array): Promise<Uint8Array[]>
  /** The rest; throws when something is missing. */
  end(): Promise<Uint8Array[]>
}

/** Opens a sealed file as it comes in. Throws for another key, changed bytes, and a file that is not whole. */
export async function openSealed(keyText: string, size: number): Promise<Opener> {
  const key = await importKey(fromText(keyText))
  const count = pieces(size)
  let index = 0
  let waiting: Uint8Array[] = []
  let length = 0
  const lengthOf = (at: number) => (at < count - 1 ? STEP : size - (count - 1) * PIECE + TAG)
  const take = (wanted: number): Uint8Array<ArrayBuffer> => {
    const whole = new Uint8Array(wanted)
    let at = 0
    while (at < wanted) {
      const first = waiting[0]!
      const part = first.subarray(0, wanted - at)
      whole.set(part, at)
      at += part.length
      if (part.length === first.length) waiting.shift()
      else waiting[0] = first.subarray(part.length)
    }
    length -= wanted
    return whole
  }
  const ready = async () => {
    const out: Uint8Array[] = []
    while (index < count && length >= lengthOf(index)) {
      out.push(new Uint8Array(await crypto.subtle.decrypt(params(index, size), key, take(lengthOf(index)))))
      index += 1
    }
    return out
  }
  return {
    push(chunk) {
      waiting.push(chunk)
      length += chunk.length
      return ready()
    },
    async end() {
      const out = await ready()
      if (index !== count || length > 0) throw new Error('Die Datei kam nicht vollständig an.')
      waiting = []
      return out
    },
  }
}
