/**
 * Work folders in the system's temporary folder, and none of them left behind (1.3.18).
 *
 * FFmpeg and the way to a WebDAV folder need files as they are, so for as long as one job runs they lie there readable.
 * They went with the job — unless Sondra ended in the middle of it: then a film or a song stayed for good. Now every
 * such folder names the process it belongs to, all of them go when Sondra ends, and what a crash left goes at the next
 * start.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const OURS = /^sondra-(?:ff|webdav)-(?:(\d+)-)?[\w-]+$/
/** A folder from before 1.3.18 names nobody; a job that old is over. */
const OLD_MS = 12 * 60 * 60 * 1000

const mine = new Set()
const remove = (folder) => {
  mine.delete(folder)
  try {
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 2 })
  } catch {
    // Still open somewhere; the next start takes it.
  }
}

/** A new work folder of this process; `drop` it when the job is done. */
export function workFolder(kind) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), `sondra-${kind}-${process.pid}-`))
  mine.add(folder)
  return { folder, drop: () => remove(folder) }
}

function isRunning(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (failure) {
    return failure?.code === 'EPERM'
  }
}

/** Takes away what an earlier Sondra left; another one still running (the portable beside the installed) keeps its own. */
export function sweepLeftovers(now = Date.now()) {
  let names = []
  try {
    names = fs.readdirSync(os.tmpdir())
  } catch {
    return 0
  }
  let gone = 0
  for (const name of names) {
    const found = OURS.exec(name)
    if (!found) continue
    const folder = path.join(os.tmpdir(), name)
    try {
      const about = fs.lstatSync(folder)
      if (!about.isDirectory() || mine.has(folder)) continue
      const old = now - about.mtimeMs > OLD_MS
      if (found[1] ? !old && isRunning(Number(found[1])) : !old) continue
      remove(folder)
      gone += 1
    } catch {
      // Gone since.
    }
  }
  return gone
}

process.once('exit', () => {
  for (const folder of [...mine]) remove(folder)
})
