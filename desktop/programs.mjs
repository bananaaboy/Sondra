/**
 * Where a program on this machine lies, as a full path (1.3.13).
 *
 * Asked for by its bare name, Windows looks into the folder Sondra was started from before anything else — and
 * „Öffnen mit Sondra“ starts it from the folder of the opened file. An `ffmpeg.exe` that came with a download would
 * have been run. So the search is done here: the folders of PATH, full paths only, never the current one.
 */
import fs from 'node:fs'
import path from 'node:path'

export function findProgram(name, { env = process.env, platform = process.platform } = {}) {
  const windows = platform === 'win32'
  const p = windows ? path.win32 : path.posix
  const file = windows && !/\.exe$/i.test(name) ? `${name}.exe` : name
  const folders = String(env.PATH ?? env.Path ?? '').split(windows ? ';' : ':')
  const here = path.resolve('.')
  for (const raw of folders) {
    const folder = raw.trim().replace(/^"|"$/g, '')
    if (!folder || !p.isAbsolute(folder) || path.resolve(folder) === here) continue
    const candidate = p.join(folder, file)
    try {
      if (fs.statSync(candidate).isFile()) return candidate
    } catch {
      // Not in this folder.
    }
  }
  return null
}

/** A program of Windows itself, by its full path. */
export const systemProgram = (name, env = process.env) => path.win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', name)
