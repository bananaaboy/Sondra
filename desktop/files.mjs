/**
 * The app's own small files, encrypted (1.3.13).
 *
 * What Sondra remembers beside the page — the WebDAV address, the notices' server, the folder for downloads, which
 * network adapter — used to lie in the data folder as readable JSON; only passwords were encrypted. Now every one of
 * them is written through the system's own store (Electron's `safeStorage`: on Windows a key bound to this Windows
 * account), in one piece through a temporary file.
 *
 * A file from before is still read, and rewritten sealed as soon as it has been. Where the system has no such store,
 * the files stay readable text: better remembered than lost.
 */
import fs from 'node:fs'
import path from 'node:path'

const HEAD = Buffer.from('SondraSafe1\n', 'latin1')

/** `safeStorage` as the parts below want it; without one, nothing is sealed. */
export function createSealer({ encrypt, decrypt, canEncrypt } = {}) {
  const able = () => {
    try {
      return Boolean(encrypt && decrypt && canEncrypt?.())
    } catch {
      return false
    }
  }
  return {
    able,
    seal: (text) => (able() ? Buffer.concat([HEAD, encrypt(String(text))]) : Buffer.from(String(text), 'utf8')),
    /** The text of a file's bytes; throws when it is sealed and cannot be opened here. */
    open: (bytes) => (isSealed(bytes) ? decrypt(bytes.subarray(HEAD.length)) : bytes.toString('utf8')),
  }
}

export const isSealed = (bytes) => bytes.length >= HEAD.length && bytes.subarray(0, HEAD.length).equals(HEAD)

/** Writes a file whole: a crash half-way leaves the one before. */
export function writeWhole(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, bytes, { mode: 0o600 })
  try {
    fs.renameSync(temporary, file)
  } catch {
    // Windows refuses to replace a file someone has open just now: then in place, as it always was.
    fs.writeFileSync(file, bytes, { mode: 0o600 })
    fs.rmSync(temporary, { force: true })
  }
}

/**
 * One JSON file, sealed.
 *
 * `read()` answers `{}` for a file that is not there or cannot be opened (another Windows account, a portable folder
 * on another computer): then it is entered anew, as a password already had to be.
 */
export function createJsonFile(file, sealer, log = () => {}) {
  const read = () => {
    let bytes
    try {
      bytes = fs.readFileSync(file)
    } catch {
      return {}
    }
    try {
      const value = JSON.parse(sealer.open(bytes)) ?? {}
      if (!isSealed(bytes) && sealer.able()) write(value)
      return value
    } catch {
      log(`${path.basename(file)} nicht lesbar, bitte neu einstellen`)
      return {}
    }
  }
  const write = (value) => writeWhole(file, sealer.seal(JSON.stringify(value)))
  return { file, read, write, patch: (values) => write({ ...read(), ...values }), remove: () => fs.rmSync(file, { force: true }) }
}
