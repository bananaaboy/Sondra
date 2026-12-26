/**
 * The key this computer shows a mirrored phone („Handy spiegeln“).
 *
 * Whoever holds it can steer a phone that once said „Immer von diesem Computer zulassen“, so it lies sealed like
 * everything else since 1.3.13 (`vault.ts`: this device's key, or the lock's where „Handy spiegeln“ is locked). Before,
 * the ADB library kept it readable in a database of its own, „Tango“; it moves over from there, and the phone goes on
 * knowing this computer.
 */
import type { AdbCredentialStore, AdbPrivateKey } from '@yume-chan/adb'

import { b64, unb64 } from './sealing'
import { onReseal, vaultWritable } from './vault'

const KEY = 'sondra:spiegeln:schluessel'
const OLD = 'Tango'

function kept(): Uint8Array[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(list) ? list.filter((one): one is string => typeof one === 'string').map(unb64) : []
  } catch {
    return []
  }
}
function keep(keys: Uint8Array[]): boolean {
  const text = JSON.stringify([...new Set(keys.map(b64))])
  localStorage.setItem(KEY, text)
  return localStorage.getItem(KEY) === text
}

/** The keys of before 1.3.13; null when that database was never made (asking must not make it). */
async function oldKeys(): Promise<Uint8Array[] | null> {
  if (indexedDB.databases && !(await indexedDB.databases()).some((one) => one.name === OLD)) return null
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OLD)
    // Never there after all: leave nothing behind.
    request.onupgradeneeded = () => request.transaction?.abort()
    request.onerror = () => resolve(null)
    request.onsuccess = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('Authentication')) {
        db.close()
        return resolve([])
      }
      const all = db.transaction('Authentication', 'readonly').objectStore('Authentication').getAll()
      all.onsuccess = () => {
        db.close()
        resolve((all.result as unknown[]).filter((one): one is Uint8Array => one instanceof Uint8Array))
      }
      all.onerror = () => {
        db.close()
        reject(all.error ?? new Error('Tango'))
      }
    }
  })
}
async function takeOver(): Promise<void> {
  if (!vaultWritable('phone')) return
  const old = await oldKeys()
  if (old === null) return
  // Gone only once the new place holds them.
  if (old.length > 0 && !keep([...kept(), ...old])) return
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(OLD)
    request.onsuccess = request.onerror = request.onblocked = () => resolve()
  })
}
onReseal(takeOver)

export class SealedAdbKeys implements AdbCredentialStore {
  private name = `Sondra@${location.hostname}`

  async generateKey(): Promise<AdbPrivateKey> {
    const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-1' }, true, ['sign', 'verify'])
    const buffer = new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey))
    // Without a place for it the phone asks again next time; mirroring works all the same.
    try {
      keep([...kept(), buffer])
    } catch {
      /* no room */
    }
    return { buffer, name: this.name }
  }

  async *iterateKeys(): AsyncGenerator<AdbPrivateKey, void, void> {
    await takeOver().catch(() => undefined)
    for (const buffer of kept()) yield { buffer, name: this.name }
  }
}
