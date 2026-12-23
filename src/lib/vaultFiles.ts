/**
 * Pictures and files behind the lock (1.3.10): the gallery, the kept covers and chapter names of „Lesen“, and the
 * Tresor. They are far bigger than what `localStorage` holds, so they are sealed with the browser's own AES-GCM (its
 * speed is the machine's) under a key of their own — 32 random bytes that lie under `sondra:dateischluessel`, sealed
 * by the lock like every guarded key. A new PIN, another device's PIN or another choice of parts re-wraps that one
 * key; nothing big has to be written again. Without a lock the key lies plain, and what it sealed still opens.
 */
import { FILE_KEY, vaultOpen } from './vault'

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

export class VaultClosedError extends Error {
  constructor(what = 'Das') {
    super(`${what} ist gesperrt — entsperren Sie Sondra zuerst.`)
  }
}

let cached: { text: string; key: Promise<CryptoKey> } | null = null
const importKey = (text: string) => crypto.subtle.importKey('raw', unb64(text) as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt'])

/** The key of the files; made the first time. Null while it is behind the lock. */
export function fileKey(): Promise<CryptoKey> | null {
  let text = localStorage.getItem(FILE_KEY)
  if (text === null) {
    // Locked (the key belongs to the lock itself, not to a part): it may lie there sealed — never a second one over it.
    if (!vaultOpen()) return null
    text = b64(crypto.getRandomValues(new Uint8Array(32)))
    localStorage.setItem(FILE_KEY, text)
    if (localStorage.getItem(FILE_KEY) !== text) return null
  }
  if (cached?.text !== text) cached = { text, key: importKey(text) }
  return cached.key
}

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

/** A picture sealed; its kind stays readable as the blob's `type`, nothing else. */
export async function sealBlob(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  const key = fileKey()
  if (!key) throw new VaultClosedError()
  return sealPiece(await key, await blob.arrayBuffer())
}
export async function openBlob(data: Uint8Array<ArrayBuffer>, type: string): Promise<Blob> {
  const key = fileKey()
  if (!key) throw new VaultClosedError()
  return new Blob([await openPiece(await key, data)], { type })
}
export async function sealJson(value: unknown): Promise<Uint8Array<ArrayBuffer>> {
  const key = fileKey()
  if (!key) throw new VaultClosedError()
  return sealPiece(await key, new TextEncoder().encode(JSON.stringify(value)))
}
export async function openJson<T>(data: Uint8Array<ArrayBuffer>): Promise<T> {
  const key = fileKey()
  if (!key) throw new VaultClosedError()
  return JSON.parse(new TextDecoder().decode(await openPiece(await key, data))) as T
}
