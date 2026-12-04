/**
 * „Sondra/Lesen“ in Google Drive (4.12.2026; until then „Sondra/Mihon“): what the Android app downloaded
 * through „Quellen“ goes there too, in Mihon's layout
 * (`Lesen/downloads/<Quelle>/<Titel>/<Kapitel>.cbz`, `cover.jpg` beside), and the
 * website and the Windows app read it from there — with the same sign-in as
 * the rest of Sondra's folder (`drive.file`), because Sondra made the files.
 * The second, reading sign-in (`drive.readonly`) is only needed for chapters
 * something else put into Drive.
 */

import { blobSource } from './zipRead'
import type { MangaRoot } from './manga'
import { driveReadable, putIntoSondra, readDriveFile, readDriveRange, readDriveTree, relocateInDrive } from './googleDrive'
import { mihonDrivePaths } from './mihonPaths'
import { keptPath, quellen } from './quellen'

/** The folder below „Sondra“ (4.12.2026: „Lesen“, not „Mihon“ — the chapters belong to the tab, not to an app). */
export const MIHON_IN_DRIVE = ['Lesen']
/** Where it was until 4.12.2026; what lies there moves over once (`fromOldFolder`). */
const OLD_IN_DRIVE = ['Mihon']
const MOVED_KEY = 'sondra:quellen:drive-umgezogen'

let moving: Promise<void> | null = null
/**
 * „Sondra/Mihon“ into „Sondra/Lesen“, once per device (the second device finds nothing to move). A file whose name
 * is already taken in „Lesen“ stays where it is (the copy in „Lesen“ is read), and the next round tries again.
 */
function fromOldFolder(): Promise<void> {
  try {
    if (localStorage.getItem(MOVED_KEY) === '1') return Promise.resolve()
  } catch {
    // Without storage: try it each time (it is one lookup when there is nothing).
  }
  moving ??= relocateInDrive(OLD_IN_DRIVE, MIHON_IN_DRIVE)
    .then(({ left }) => {
      if (left > 0) return
      try {
        localStorage.setItem(MOVED_KEY, '1')
      } catch {
        // Asked again next time.
      }
    })
    .catch(() => undefined)
    .finally(() => {
      moving = null
    })
  return moving
}

const SENT_KEY = 'sondra:quellen:drive-gesendet'
const SETTING_KEY = 'sondra:quellen:nach-drive'

/** Whether chapters downloaded on the phone also go to Drive (on unless switched off). */
export function phoneToDriveOn(): boolean {
  try {
    return localStorage.getItem(SETTING_KEY) !== '0'
  } catch {
    return true
  }
}
export function setPhoneToDrive(on: boolean): void {
  try {
    localStorage.setItem(SETTING_KEY, on ? '1' : '0')
  } catch {
    // Only a preference.
  }
}

function sentList(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SENT_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

let running: Promise<{ sent: number; failed: number }> | null = null

/**
 * Every kept file on the phone that is not yet in Drive goes there, one after the other. Quietly does
 * nothing when Drive is not linked or the switch is off; a file that fails is tried again next time.
 */
export function sendPhoneChaptersToDrive(onProgress?: (done: number, total: number) => void): Promise<{ sent: number; failed: number }> {
  running ??= (async () => {
    if (!phoneToDriveOn() || !driveReadable()) return { sent: 0, failed: 0 }
    await fromOldFolder()
    const sent = sentList()
    const files = (await quellen.kept()).filter((file) => !sent.has(`${file.path}:${file.size}`))
    let done = 0
    let failed = 0
    for (const file of files) {
      try {
        const response = await fetch(`/__app/mihon/${file.path.split('/').map(encodeURIComponent).join('/')}`, { cache: 'no-store' })
        if (!response.ok) throw new Error(String(response.status))
        // `downloads/<Quelle>/…` on the phone is `Sondra/Lesen/downloads/<Quelle>/…` in Drive, not `…/downloads/downloads/…`.
        const parts = keptPath(file.path).split('/').slice(1)
        const name = parts.pop() ?? file.path
        await putIntoSondra([...MIHON_IN_DRIVE, 'downloads', ...parts], name, await response.blob(), name.endsWith('.jpg') ? 'image/jpeg' : 'application/zip')
        sent.add(`${file.path}:${file.size}`)
        localStorage.setItem(SENT_KEY, JSON.stringify([...sent].slice(-20_000)))
        done += 1
      } catch {
        failed += 1
      }
      onProgress?.(done, files.length)
    }
    return { sent: done, failed }
  })().finally(() => {
    running = null
  })
  return running
}

/** „Sondra/Lesen“ in Drive as a library: names first, bytes when a chapter is opened (a CBZ with Range). */
export async function mihonDriveRoot(onProgress?: (files: number) => void): Promise<MangaRoot> {
  await fromOldFolder()
  const { files, truncated } = await readDriveTree({ under: MIHON_IN_DRIVE, onProgress })
  const byPath = mihonDrivePaths(files)
  const whole = new Map<string, Promise<Blob>>()
  const blob = (path: string): Promise<Blob> => {
    const file = byPath.get(path)
    if (!file) return Promise.reject(new Error('Die Datei liegt nicht mehr in Drive.'))
    let pending = whole.get(path)
    if (!pending) {
      pending = readDriveFile(file.id).then((bytes) => new Blob([bytes as BlobPart]))
      pending.catch(() => whole.delete(path))
      whole.set(path, pending)
      if (whole.size > 12) whole.delete(whole.keys().next().value as string)
    }
    return pending
  }
  return {
    name: 'Sondra/Lesen in Google Drive',
    id: 'drive:sondra-mihon',
    paths: [...byPath.keys()],
    truncated,
    blob,
    byteSource: async (path) => {
      const file = byPath.get(path)
      if (!file) throw new Error('Die Datei liegt nicht mehr in Drive.')
      let rangeWorks = true
      return {
        size: file.size ?? 0,
        async read(start, end) {
          if (rangeWorks) {
            const bytes = await readDriveRange(file.id, start, end)
            if (bytes) return bytes
            rangeWorks = false
          }
          return blobSource(await blob(path)).read(start, end)
        },
      }
    },
  }
}
