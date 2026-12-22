/**
 * „Sondra/Lesen“ in Google Drive (4.12.2026; until then „Sondra/Mihon“): what the Android app downloaded
 * through „Quellen“ goes there too, in Mihon's layout
 * (`Lesen/downloads/<Quelle>/<Titel>/<Kapitel>.cbz`, `cover.jpg` beside), and the
 * website and the Windows app read it from there — with the same sign-in as
 * the rest of Sondra's folder (`drive.file`), because Sondra made the files.
 * The second, reading sign-in (`drive.readonly`) is only needed for chapters
 * something else put into Drive.
 */

import { aheadSource, sourcesKept } from './aheadSource'
import { blobSource } from './zipRead'
import type { MangaRoot } from './manga'
import { driveAccessFor, driveLinked, driveReadable, putIntoSondra, readDriveFile, readDriveRange, readDriveTree, relocateInDrive, useDrive } from './googleDrive'
import { mihonDrivePaths } from './mihonPaths'
import { keptPath, quellen, QuellenError, type QSettings } from './quellen'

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
/** The switch until 5.12.2026 („auch in Drive ablegen“); '0' was a choice for the phone alone and is carried over. */
const SETTING_KEY = 'sondra:quellen:nach-drive'

/** Whether chapters downloaded on the phone also go to Drive — the old switch, for an app before 1.2.16. */
export function phoneToDriveOn(): boolean {
  try {
    return localStorage.getItem(SETTING_KEY) !== '0'
  } catch {
    return true
  }
}

/** The old switch, for an app before 1.2.16. */
export function setPhoneToDrive(on: boolean): void {
  try {
    localStorage.setItem(SETTING_KEY, on ? '1' : '0')
  } catch {
    // Without storage the default (on) stays.
  }
}

let settingsAsked: Promise<QSettings | null> | null = null
/**
 * The app's settings (`null` from an app before 1.2.16). An app that never had any gets the old switch carried
 * over once: off meant „Nur Handy“; otherwise it starts at the new default, „Nur Drive“ — which never removes a
 * chapter from before (those keep their phone copy, `keepOnPhone`).
 */
export function quellenSettings(): Promise<QSettings | null> {
  settingsAsked ??= quellen
    .settings()
    .then((settings) => (settings.fresh && !phoneToDriveOn() ? quellen.setSettings({ place: 'phone' }) : settings))
    .catch((error) => {
      settingsAsked = null
      if (error instanceof QuellenError && error.code === 'rejected') return null
      throw error
    })
  return settingsAsked
}

export async function setQuellenSettings(next: Partial<Pick<QSettings, 'place' | 'chapters' | 'pages' | 'limitMb'>>): Promise<QSettings> {
  const settings = await quellen.setSettings(next)
  settingsAsked = Promise.resolve(settings)
  return settings
}

/** Forget the settings asked before (the page asks again, e.g. for the bytes used after a round). */
export function settingsChanged(): void {
  settingsAsked = null
}

function sentList(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SENT_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

let running: Promise<{ sent: number; failed: number }> | null = null
const sentListeners = new Set<() => void>()
/** Called after a round that put chapters into Drive (a title page then shows „✓ In Drive“). */
export function onSentToDrive(listener: () => void): () => void {
  sentListeners.add(listener)
  return () => sentListeners.delete(listener)
}

/** Asked again while a round ran (another chapter came down meanwhile): one more round follows. */
let again = false

/**
 * Every chapter on the phone that Drive does not hold yet goes there, one after the other — under „Nur Drive“
 * and „Handy und Drive“. Drive's answer is checked: only a file Drive holds with the same size is marked
 * (`in-drive`), and only then does the app remove the phone copy of a chapter written under „Nur Drive“.
 * Quietly does nothing when Drive is not linked; a file that fails is tried again next time.
 * An app before 1.2.16 has no settings: the old switch decides, and a page-side list remembers what went.
 */
export function sendPhoneChaptersToDrive(onProgress?: (done: number, total: number) => void): Promise<{ sent: number; failed: number }> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    let sent = 0
    let failed = 0
    do {
      again = false
      const round = await sendRound(onProgress)
      sent += round.sent
      failed = round.failed
    } while (again)
    if (sent > 0) {
      settingsChanged()
      for (const listener of sentListeners) listener()
    }
    return { sent, failed }
  })().finally(() => {
    running = null
  })
  return running
}

async function sendRound(onProgress?: (done: number, total: number) => void): Promise<{ sent: number; failed: number }> {
  if (!driveReadable()) return { sent: 0, failed: 0 }
  // Only an app that does not know settings (`rejected`, before 1.2.16) is asked about the old switch. Any other
  // failure skips this round: until 1.2.17 it counted as „old app“, and the old switch (on by default) sent
  // chapters to Drive under „Nur Handy“.
  const settings = await quellenSettings().catch(() => undefined)
  if (settings === undefined) return { sent: 0, failed: 0 }
  const legacy = settings === null
  if (legacy ? !phoneToDriveOn() : settings.place === 'phone') return { sent: 0, failed: 0 }
  await fromOldFolder()
  const sent = sentList()
  const files = (await quellen.kept()).filter((file) => file.phone !== false && !file.drive && !(legacy && sent.has(`${file.path}:${file.size}`)))
  let done = 0
  let failed = 0
  for (const file of files) {
    try {
      const response = await fetch(`/__app/mihon/${file.path.split('/').map(encodeURIComponent).join('/')}`, { cache: 'no-store' })
      if (!response.ok) throw new Error(String(response.status))
      const blob = await response.blob()
      // `downloads/<Quelle>/…` on the phone is `Sondra/Lesen/downloads/<Quelle>/…` in Drive, not `…/downloads/downloads/…`.
      const parts = keptPath(file.path).split('/').slice(1)
      const name = parts.pop() ?? file.path
      const put = await putIntoSondra([...MIHON_IN_DRIVE, 'downloads', ...parts], name, blob, name.endsWith('.jpg') ? 'image/jpeg' : 'application/zip')
      if (legacy) {
        sent.add(`${file.path}:${file.size}`)
        localStorage.setItem(SENT_KEY, JSON.stringify([...sent].slice(-20_000)))
      } else {
        // Only what Drive holds whole lets the phone copy go.
        if (put.size !== file.size || blob.size !== file.size) throw new QuellenError('size')
        await quellen.inDrive(file.path, file.size)
      }
      done += 1
    } catch {
      failed += 1
    }
    onProgress?.(done, files.length)
  }
  return { sent: done, failed }
}

/**
 * Whether chapters should be asked for with `direct` (1.2.18): the app can send them straight to Drive, and Drive is
 * set up here. Under „Nur Google Drive“ they then never touch the phone's Downloads; under the other places the app
 * ignores it.
 */
export async function directToDrive(): Promise<boolean> {
  if (!useDrive.getState().configured) return false
  const settings = await quellenSettings().catch(() => null)
  return Boolean(settings?.direct)
}

let feeding: Promise<void> | null = null

/** The app gets this page's Drive access (token, its end, `Sondra/Lesen/downloads`) — or hears that Drive is signed out. */
export function feedAppDrive(): Promise<void> {
  feeding ??= (async () => {
    if (!(await directToDrive())) return
    if (!driveLinked()) {
      await quellen.driveToken({ linked: false })
      return
    }
    // Linked, but no token without a click (an hour-long sign-in ran out): the app renews it itself if it can,
    // and otherwise waits, saying „Wartet auf Google Drive“.
    if (!driveReadable()) {
      await quellen.driveToken({ linked: true })
      return
    }
    await fromOldFolder()
    const access = await driveAccessFor([...MIHON_IN_DRIVE, 'downloads'])
    await quellen.driveToken({ ...access, linked: true })
  })()
    .catch(() => undefined)
    .finally(() => {
      feeding = null
    })
  return feeding
}

/**
 * Started once in the Android app (1.2.18): the Drive access goes to the app when Sondra starts, when Drive is
 * signed in or out or the account changes, when the app asks (`quellen-drive`), and every 40 minutes while the page
 * runs. The app renews the token itself with the lasting sign-in, so a queue goes on with the page asleep.
 */
export function watchAppDrive(): () => void {
  void feedAppDrive()
  const off = quellen.onDriveWanted(() => void feedAppDrive())
  const unsubscribe = useDrive.subscribe((now, before) => {
    if (now.connected !== before.connected || driveLinked(now) !== driveLinked(before) || now.settings.email !== before.settings.email) void feedAppDrive()
  })
  const every = window.setInterval(() => void feedAppDrive(), 40 * 60_000)
  return () => {
    off()
    unsubscribe()
    window.clearInterval(every)
  }
}

/** „Sondra/Lesen“ in Drive as a library: names first, bytes when a chapter is opened (a CBZ with Range). */
export async function mihonDriveRoot(onProgress?: (files: number) => void): Promise<MangaRoot> {
  return (await mihonDriveScan(onProgress)).root
}

/** „Sondra/Lesen“ read, with the Drive id and size of each path — for the names kept for next time (`mangaCache`). */
export async function mihonDriveScan(onProgress?: (files: number) => void): Promise<{ root: MangaRoot; ids: Record<string, [string, number] | [string, number, number]> }> {
  await fromOldFolder()
  const { files, truncated } = await readDriveTree({ under: MIHON_IN_DRIVE, onProgress })
  const byPath = new Map(
    [...mihonDrivePaths(files)].map(([path, file]) => {
      const modified = Date.parse(file.modifiedTime ?? '')
      return [path, { id: file.id, size: file.size, ...(modified > 0 ? { modified } : {}) }]
    }),
  )
  const ids = Object.fromEntries([...byPath].map(([path, file]) => [path, (file.modified ? [file.id, file.size ?? 0, file.modified] : [file.id, file.size ?? 0]) as [string, number] | [string, number, number]]))
  return { root: mihonRootFrom(byPath, truncated), ids }
}

/** The library from the names alone (kept from last time): the bytes come from Drive when a chapter is opened. */
export function mihonRootFrom(byPath: Map<string, { id: string; size: number | null; modified?: number }>, truncated: boolean): MangaRoot {
  const whole = new Map<string, Promise<Blob>>()
  const kept = sourcesKept()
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
    times: Object.fromEntries([...byPath].filter(([, file]) => file.modified).map(([path, file]) => [path, file.modified as number])),
    blob,
    byteSource: async (path) => {
      const file = byPath.get(path)
      if (!file) throw new Error('Die Datei liegt nicht mehr in Drive.')
      let rangeWorks = true
      return kept(path, () => aheadSource({
        size: file.size ?? 0,
        async read(start, end) {
          if (rangeWorks) {
            const bytes = await readDriveRange(file.id, start, end)
            if (bytes) return bytes
            rangeWorks = false
          }
          return blobSource(await blob(path)).read(start, end)
        },
      }))
    },
  }
}
