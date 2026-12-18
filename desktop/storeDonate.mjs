/**
 * Donations in the Microsoft Store build: the page asks, this runs SondraStore.exe (desktop/store/SondraStore.cs)
 * and passes its one line of JSON back. Sondra sells nothing else — a donation unlocks nothing.
 *
 * The helper lies in the package (resources/store) and is only there in the Store build. One purchase at a time;
 * the page never names a program or an argument, only a Store ID, which must look like one.
 */

import { execFile } from 'node:child_process'
import fs from 'node:fs'

/** A Store ID: twelve characters, capitals and digits (9NBLGGH4R315). */
export const STORE_ID = /^[0-9A-Z]{12}$/

/** The window handle Electron hands out as bytes, as the decimal number the helper reads. */
export function handleNumber(buffer) {
  if (!buffer || typeof buffer.length !== 'number') return '0'
  if (buffer.length >= 8) return buffer.readBigUInt64LE(0).toString()
  if (buffer.length >= 4) return String(buffer.readUInt32LE(0))
  return '0'
}

/** The last line of the helper's output that is a JSON object, or null. */
export function lastAnswer(output) {
  const lines = String(output ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      const value = JSON.parse(lines[index])
      if (value && typeof value === 'object' && !Array.isArray(value)) return value
    } catch {
      // not this line
    }
  }
  return null
}

/**
 * @param {{ helper: string | null, store: boolean, window: () => (import('electron').BrowserWindow | null), log?: (line: string) => void, run?: typeof execFile }} options
 */
export function createDonations({ helper, store, window, log = () => {}, run = execFile }) {
  let buying = false
  const present = () => Boolean(store && helper && fs.existsSync(helper))

  const call = (args, timeout) =>
    new Promise((resolve) => {
      run(helper, args, { windowsHide: true, timeout, encoding: 'utf8', maxBuffer: 1 << 20 }, (error, stdout) => {
        const answer = lastAnswer(stdout)
        if (answer) return resolve(answer)
        const reason = error?.killed ? 'timeout' : 'helper'
        log(`Spenden: ${args[0]} ohne Antwort (${reason}${error?.code != null ? `, ${error.code}` : ''})`)
        resolve({ ok: false, reason })
      })
    })

  async function handle(action, args = []) {
    if (action === 'status') return { available: present(), store: Boolean(store) }
    if (!present()) return { ok: false, reason: 'unavailable' }
    if (action === 'products') {
      const answer = await call(['products'], 30_000)
      if (!answer.ok) log(`Spenden: Liste nicht geladen (${answer.reason}${answer.detail ? `, ${answer.detail}` : ''})`)
      return answer
    }
    if (action === 'buy') {
      const id = String(args[0] ?? '')
      if (!STORE_ID.test(id)) return { ok: false, reason: 'bad-id' }
      if (buying) return { ok: false, reason: 'busy' }
      const owner = window()
      if (!owner || owner.isDestroyed()) return { ok: false, reason: 'no-window' }
      buying = true
      try {
        // The person is in the Store's dialog meanwhile: up to ten minutes.
        const answer = await call(['buy', id, handleNumber(owner.getNativeWindowHandle())], 600_000)
        log(`Spenden: ${id} → ${answer.ok ? answer.status : `${answer.reason}${answer.detail ? `, ${answer.detail}` : ''}`}${answer.fulfilled === false ? ' (nicht als erfüllt gemeldet)' : ''}`)
        return answer
      } finally {
        buying = false
      }
    }
    return { ok: false, reason: 'unknown-action' }
  }

  return { handle }
}
