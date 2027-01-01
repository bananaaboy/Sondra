/**
 * The seals themselves, without saying whose key it is (1.3.13): XChaCha20-Poly1305 over bytes, synchronous
 * (`@noble/ciphers`), and two ways of writing sealed bytes as text. `vault.ts` (the lock) and `deviceKey.ts` (this
 * device's own key) both seal with these.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'

export const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

export const b64 = (bytes: Uint8Array): string => {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}
export const unb64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** 24 bytes of nonce, then the sealed bytes with their tag. */
export function sealRaw(key: Uint8Array, plain: Uint8Array): Uint8Array {
  const nonce = random(24)
  const sealed = xchacha20poly1305(key, nonce).encrypt(plain)
  const out = new Uint8Array(24 + sealed.length)
  out.set(nonce)
  out.set(sealed, 24)
  return out
}
/** A key, and the mark that says at the front whose it is. */
export interface Sealer {
  key: Uint8Array
  mark: Uint8Array
}
export function sealWith({ key, mark }: Sealer, plain: Uint8Array): Uint8Array {
  const sealed = sealRaw(key, plain)
  const out = new Uint8Array(mark.length + sealed.length)
  out.set(mark)
  out.set(sealed, mark.length)
  return out
}
/** Throws for another key and for bytes somebody changed. */
export function openRaw(key: Uint8Array, data: Uint8Array): Uint8Array {
  return xchacha20poly1305(key, data.subarray(0, 24)).decrypt(data.subarray(24))
}

/**
 * Bytes as text for `localStorage`, 15 bits in each character (U+3400–U+B3FF, all of them whole characters of their
 * own). The browser counts characters there, about five million for the whole site: base 64 would make every sealed
 * value a third longer than it was, and a long Merkliste would no longer fit. This way it takes half the room.
 * The first character says how many bytes the last ones hold.
 */
const FIRST = 0x3400
export function dense(bytes: Uint8Array): string {
  const units = new Uint16Array(1 + Math.ceil((bytes.length * 8) / 15))
  units[0] = FIRST + (bytes.length % 15)
  let at = 1
  let held = 0
  let bits = 0
  for (let i = 0; i < bytes.length; i += 1) {
    held = (held << 8) | bytes[i]!
    bits += 8
    if (bits >= 15) {
      bits -= 15
      units[at++] = FIRST + (held >> bits)
      held &= (1 << bits) - 1
    }
  }
  if (bits > 0) units[at] = FIRST + (held << (15 - bits))
  let text = ''
  for (let i = 0; i < units.length; i += 0x4000) text += String.fromCharCode(...units.subarray(i, i + 0x4000))
  return text
}
export function undense(text: string): Uint8Array {
  const most = Math.floor(((text.length - 1) * 15) / 8)
  const rest = text.charCodeAt(0) - FIRST
  if (!(rest >= 0 && rest < 15)) throw new Error('kein dichter Text')
  const out = new Uint8Array(most - ((((most - rest) % 15) + 15) % 15))
  let at = 0
  let held = 0
  let bits = 0
  for (let i = 1; i < text.length; i += 1) {
    held = (held << 15) | (text.charCodeAt(i) - FIRST)
    bits += 15
    while (bits >= 8 && at < out.length) {
      bits -= 8
      out[at++] = (held >> bits) & 255
    }
    held &= (1 << bits) - 1
  }
  return out
}
