/**
 * Pictures and files, sealed (1.3.10): the gallery, the kept covers and chapter names of „Lesen“, the Tresor, and the
 * last session (1.3.13). They are far bigger than what `localStorage` holds, so they are sealed with the browser's own
 * AES-GCM (its speed is the machine's) under keys of their own — 32 random bytes each. There are two: the lock's
 * (`sondra:dateischluessel`, sealed by the lock like every guarded key) for the parts it covers, and this device's
 * (`…:geraet`, 1.3.13, sealed by `deviceKey.ts`) for everything else. Whatever is sealed says which one it needs
 * (`by`; missing means the lock's, as before). A new PIN, another device's PIN or another device key re-wraps that one
 * key; nothing big has to be written again.
 */
import { FILE_KEY, sealedBy, vaultOpen, type SealedBy } from './vault'

const DEVICE_FILE_KEY = `${FILE_KEY}:geraet`

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

export class VaultClosedError extends Error {
  constructor(what = 'Das') {
    super(`${what} ist gesperrt — entsperren Sie Sondra zuerst.`)
  }
}

const cached = new Map<SealedBy, { text: string; key: Promise<CryptoKey> }>()
const importKey = (text: string) => crypto.subtle.importKey('raw', unb64(text) as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt'])

/** A key of the files; made the first time. Null while it is behind the lock. */
export function fileKey(by: SealedBy = 'lock'): Promise<CryptoKey> | null {
  const name = by === 'lock' ? FILE_KEY : DEVICE_FILE_KEY
  let text = localStorage.getItem(name)
  if (text === null) {
    // Locked (the key belongs to the lock itself, not to a part): it may lie there sealed — never a second one over it.
    if (by === 'lock' && !vaultOpen()) return null
    text = b64(crypto.getRandomValues(new Uint8Array(32)))
    localStorage.setItem(name, text)
    if (localStorage.getItem(name) !== text) return null
  }
  let known = cached.get(by)
  if (known?.text !== text) cached.set(by, (known = { text, key: importKey(text) }))
  return known.key
}
export { sealedBy, type SealedBy }

const IV = 12
/** `bytes` sealed: 12 bytes of nonce, then AES-GCM. `about` binds it to its place, so pieces cannot be swapped. */
export async function sealPiece(key: CryptoKey, bytes: BufferSource, about = ''): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(IV))
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(about) }, key, bytes))
  const out = new Uint8Array(IV + sealed.length)
  out.set(iv)
  out.set(sealed, IV)
  return out
}
export async function openPiece(key: CryptoKey, data: Uint8Array<ArrayBuffer>, about = ''): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, IV), additionalData: new TextEncoder().encode(about) }, key, data.subarray(IV)))
}

async function keyFor(by: SealedBy | undefined): Promise<CryptoKey> {
  const key = fileKey(by ?? 'lock')
  if (!key) throw new VaultClosedError()
  return key
}
/** A picture sealed; its kind stays readable as the blob's `type`, nothing else. */
export const sealBlob = async (blob: Blob, by?: SealedBy): Promise<Uint8Array<ArrayBuffer>> => sealPiece(await keyFor(by), await blob.arrayBuffer())
export const openBlob = async (data: Uint8Array<ArrayBuffer>, type: string, by?: SealedBy): Promise<Blob> => new Blob([await openPiece(await keyFor(by), data)], { type })
export const sealJson = async (value: unknown, by?: SealedBy): Promise<Uint8Array<ArrayBuffer>> => sealPiece(await keyFor(by), new TextEncoder().encode(JSON.stringify(value)))
export const openJson = async <T>(data: Uint8Array<ArrayBuffer>, by?: SealedBy): Promise<T> => JSON.parse(new TextDecoder().decode(await openPiece(await keyFor(by), data))) as T

/** Something of any length in one blob: pieces of 8 MB, each sealed and bound to its place. */
const LONG = 8 * 1024 * 1024
export async function sealLong(bytes: Uint8Array, by?: SealedBy): Promise<Blob> {
  const key = await keyFor(by)
  const parts: Blob[] = []
  for (let at = 0, i = 0; at < bytes.length || i === 0; at += LONG, i += 1) parts.push(new Blob([await sealPiece(key, bytes.subarray(at, at + LONG) as Uint8Array<ArrayBuffer>, `${i}/${bytes.length}`)]))
  return new Blob(parts)
}
export async function openLong(blob: Blob, length: number, by?: SealedBy): Promise<Uint8Array<ArrayBuffer>> {
  const key = await keyFor(by)
  const out = new Uint8Array(length)
  // Nonce and tag around each piece.
  const step = LONG + IV + 16
  for (let at = 0, i = 0; at < length || i === 0; at += LONG, i += 1) out.set(await openPiece(key, new Uint8Array(await blob.slice(i * step, (i + 1) * step).arrayBuffer()), `${i}/${length}`), at)
  return out
}
