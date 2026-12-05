/**
 * Whether what the Android app's list says about downloaded chapters is still true, and deleting them (1.2.19,
 * „Kapitel löschen, auch in Bulk … checken ob die Status noch stimmen, z. B. steht auf Handy, obwohl du nichts hast …
 * Bibliothek aktualisieren, sowie einzelne Kapitel aktualisieren, wo einfach Drive checkt“).
 *
 * The app knows the phone (`verify`); Drive is known to the page, which reads „Sondra/Lesen“ and tells the app
 * what lies there (`drive-state`). A folder that is not in Drive is read as empty, never made (`make: false`).
 */

import { driveReadable, readDriveTree, trashDriveFiles } from './googleDrive'
import { MIHON_IN_DRIVE } from './mihonDrive'
import { mihonDrivePaths } from './mihonPaths'
import { quellen, QuellenError } from './quellen'

export interface CheckResult {
  /** Entries the phone check changed (gone files, files taken in). */
  phone: number
  /** Entries Drive's answer changed. */
  drive: number
  /** Drive was asked (signed in, and the listing was whole). */
  driveChecked: boolean
}

type InDrive = { path: string; size: number; id: string }

/**
 * The files of one title's folder in „Sondra/Lesen“ (`dir` = `downloads/<Quelle>/<Titel>`), by the path the app
 * lists them under — also those the page put into `downloads/downloads/…` until 4.12.2026. Every copy is returned
 * (deleting takes both); for the state the right folder wins (first).
 */
async function titleInDrive(dir: string): Promise<{ files: InDrive[]; truncated: boolean }> {
  const parts = dir.split('/')
  const own = await readDriveTree({ under: [...MIHON_IN_DRIVE, ...parts], make: false })
  const doubled = await readDriveTree({ under: [...MIHON_IN_DRIVE, 'downloads', ...parts], make: false })
  const files = [...own.files, ...doubled.files]
    // Only what lies in the title's folder itself: chapters and the cover.
    .filter((file) => !file.path.includes('/'))
    .map((file) => ({ path: `${dir}/${file.path}`, size: file.size ?? 0, id: file.id }))
  return { files, truncated: own.truncated || doubled.truncated }
}

/** Everything in „Sondra/Lesen/downloads“, one entry per path. */
async function allInDrive(): Promise<{ files: InDrive[]; truncated: boolean }> {
  const { files, truncated } = await readDriveTree({ under: MIHON_IN_DRIVE, make: false })
  const byPath = mihonDrivePaths(files)
  return {
    files: [...byPath].filter(([path]) => path.startsWith('downloads/')).map(([path, file]) => ({ path, size: file.size ?? 0, id: file.id })),
    truncated,
  }
}

function firstPerPath(files: InDrive[]): { path: string; size: number }[] {
  const seen = new Map<string, { path: string; size: number }>()
  for (const file of files) if (!seen.has(file.path)) seen.set(file.path, { path: file.path, size: file.size })
  return [...seen.values()]
}

/**
 * The list against the phone and — when Drive can be asked without a click — against Drive. `dir` is a title's
 * folder (`downloads/<Quelle>/<Titel>`), `null` the whole library; `only` narrows it to one chapter's path.
 * A listing Drive cut short is not used (the app would take what is missing in it for gone).
 */
export async function checkKept(dir: string | null, { only, drive = true }: { only?: string; drive?: boolean } = {}): Promise<CheckResult> {
  const prefix = only ?? (dir ? `${dir}/` : '')
  const phone = await quellen.verify(prefix)
  let changed = 0
  let driveChecked = false
  if (drive && driveReadable()) {
    // A chapter that reaches Drive while it is read may be missing from the listing; the app keeps its mark.
    const asOf = Date.now()
    const listed = dir ? await titleInDrive(dir) : await allInDrive()
    if (!listed.truncated) {
      const files = firstPerPath(listed.files).filter((file) => file.path.startsWith(prefix))
      changed = await quellen.driveState(prefix, files, asOf)
      driveChecked = true
    }
  }
  return { phone: phone.fixed + phone.added, drive: changed, driveChecked }
}

/** One chapter: its own path in its title's folder. */
export function checkChapter(file: string): Promise<CheckResult> {
  return checkKept(file.slice(0, file.lastIndexOf('/')), { only: file })
}

export interface DeleteResult {
  deleted: number
  /** Android would not let these go from the phone. */
  phoneFailed: number
  /** Drive would not take these into its bin. */
  driveFailed: number
}

/**
 * Chapters (paths as the app lists them) deleted from the phone and/or Drive. Drive goes first, into Drive's own
 * bin (30 days); only what Drive took — or never held — loses its mark „in Drive“. A title's cover goes along in
 * Drive when none of its chapters is left there; on the phone the app does the same.
 */
export async function deleteChapters(paths: string[], where: { phone: boolean; drive: boolean }): Promise<DeleteResult> {
  const stayed = new Set<string>()
  let phoneFailed = 0
  let driveFailed = 0
  if (where.drive) {
    if (!driveReadable()) throw new QuellenError('drive-signin')
    const wanted = new Set(paths)
    const dirs = [...new Set(paths.map((path) => path.slice(0, path.lastIndexOf('/'))))]
    const ids: InDrive[] = []
    for (const dir of dirs) {
      const { files } = await titleInDrive(dir)
      ids.push(...files.filter((file) => wanted.has(file.path)))
      const left = files.some((file) => file.path.endsWith('.cbz') && !wanted.has(file.path))
      if (!left) ids.push(...files.filter((file) => file.path === `${dir}/cover.jpg`))
    }
    const { trashed } = ids.length > 0 ? await trashDriveFiles(ids.map((file) => file.id)) : { trashed: [] as string[] }
    const gone = new Set(trashed)
    for (const file of ids) if (!gone.has(file.id)) stayed.add(file.path)
    driveFailed = paths.filter((path) => stayed.has(path)).length
    // What Drive took, and what it never held, is no longer „in Drive“ (covers included).
    const unmarked = [...new Set([...paths, ...ids.map((file) => file.path)])].filter((path) => !stayed.has(path))
    if (unmarked.length > 0) await quellen.deleteKept(unmarked, { phone: false, drive: true })
  }
  if (where.phone) {
    const answer = await quellen.deleteKept(paths, { phone: true, drive: false })
    for (const path of answer.failed) stayed.add(path)
    phoneFailed = answer.failed.length
  }
  return { deleted: paths.filter((path) => !stayed.has(path)).length, phoneFailed, driveFailed }
}

/** A short sentence for what a check changed. */
export function checkText(result: CheckResult): string {
  const total = result.phone + result.drive
  const fixed = total === 0 ? 'Alles stimmt.' : total === 1 ? 'Ein Eintrag berichtigt.' : `${total} Einträge berichtigt.`
  return result.driveChecked ? fixed : `${fixed} Drive wurde nicht gefragt (nicht angemeldet).`
}
