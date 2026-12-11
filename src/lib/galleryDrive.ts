/**
 * The gallery's „Screenshots“ and Drive (1.3.1): the folder „Sondra/Dateien/Bilder“
 * is the one every device of the account shows there. Pictures taken here go
 * up; pictures that are only in Drive come in as known-but-not-fetched (their
 * bytes when they come into view or are opened, then kept here); a picture
 * removed here goes into Drive's bin, and one gone from Drive goes here too.
 *
 * Before 1.3.1 the reader sent its pictures to Drive as well, but each device
 * only ever showed its own — „gerätespezifisch, aber trotzdem in der Drive“.
 */

import { create } from 'zustand'
import { IMAGE_EXT } from './manga'
import { allRecords, deleteRecordQuietly, newImageId, putRecord, SCREENSHOTS, setRemoteFetcher, setRemovedListener, type ImageRecord } from './gallery'
import { md5OfBlob } from './md5'
import { driveProblemText, driveReadable, putIntoSondra, readDriveFile, readDriveTree, trashDriveFiles } from './googleDrive'

/** Below „Sondra“: where the reader's pictures have gone since 1.2.7. */
export const PICTURES_IN_DRIVE = ['Dateien', 'Bilder']
/** Drive ids removed here and not yet taken out of Drive (Drive was not there): not fetched again, binned on the next round. */
const REMOVED_KEY = 'sondra:galerie:entfernt'

export interface GallerySync {
  running: boolean
  at: number | null
  /** What the last round did, for the line under the tabs. */
  added: number
  sent: number
  problem: string | null
}

export const useGallerySync = create<GallerySync>(() => ({ running: false, at: null, added: 0, sent: 0, problem: null }))

function removedHere(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(REMOVED_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string').slice(-500) : []
  } catch {
    return []
  }
}
function keepRemoved(ids: string[]) {
  try {
    if (ids.length === 0) localStorage.removeItem(REMOVED_KEY)
    else localStorage.setItem(REMOVED_KEY, JSON.stringify(ids.slice(-500)))
  } catch {
    /* a full storage only means the bin waits for the next removal */
  }
}

const mimeOf = (name: string) => (/\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : /\.gif$/i.test(name) ? 'image/gif' : /\.avif$/i.test(name) ? 'image/avif' : 'image/jpeg')

setRemoteFetcher(async (record) => {
  if (!record.driveId) throw new Error('Dieses Bild liegt nirgends.')
  const bytes = await readDriveFile(record.driveId)
  return new Blob([bytes as BlobPart], { type: mimeOf(record.name) })
})

setRemovedListener((driveId) => {
  keepRemoved([...removedHere().filter((id) => id !== driveId), driveId])
  void binRemoved()
})

async function binRemoved(): Promise<void> {
  const waiting = removedHere()
  if (waiting.length === 0 || !driveReadable()) return
  const { trashed, failed } = await trashDriveFiles(waiting).catch(() => ({ trashed: [] as string[], failed: [] }))
  // A file already gone from Drive counts as binned.
  const gone = new Set([...trashed, ...failed.filter((entry) => /nicht gefunden|not.?found|fehlt/i.test(entry.reason)).map((entry) => entry.id)])
  keepRemoved(removedHere().filter((id) => !gone.has(id)))
}

let round: Promise<void> | null = null
/** Listeners that want to read the gallery again after a round changed it. */
const changed = new Set<() => void>()
export function onGalleryChange(listener: () => void): () => void {
  changed.add(listener)
  return () => changed.delete(listener)
}

/**
 * One round with Drive. Quietly nothing without Drive (never a sign-in): the
 * pictures of this device stay, the next round sends them.
 */
export function syncGalleryWithDrive(): Promise<void> {
  if (!driveReadable()) return Promise.resolve()
  round ??= runRound().finally(() => {
    round = null
  })
  return round
}

/** „Bild (2).png“ and „Bild.png“ are one name: the suffix Sondra (or Drive) gave a second copy. */
const plainName = (name: string) => name.replace(/ \(\d+\)(?=\.[a-z0-9]+$|$)/i, '')

/**
 * Copies of one picture in the folder count once (1.3.3: „von jedem Bild eine Kopie“): the same bytes
 * by Drive's checksum, else the same name (without „ (2)“) and size. Answers what stays and, for each
 * copy, the file it is a copy of — the one a picture here already points at, else the oldest.
 */
export function oneOfEach<F extends { id: string; name: string; size: number | null; modifiedTime: string | null; md5Checksum?: string }>(
  files: F[],
  linked: ReadonlySet<string>,
): { kept: F[]; copyOf: Map<string, string> } {
  const unique = [...new Map(files.map((file) => [file.id, file])).values()]
  const groups = new Map<string, F[]>()
  for (const file of unique) {
    const key = file.md5Checksum ? `md5:${file.md5Checksum}` : file.size !== null ? `name:${plainName(file.name)}:${file.size}` : `id:${file.id}`
    groups.set(key, [...(groups.get(key) ?? []), file])
  }
  const kept: F[] = []
  const copyOf = new Map<string, string>()
  const age = (file: F) => (file.modifiedTime ? Date.parse(file.modifiedTime) : Number.MAX_SAFE_INTEGER) || Number.MAX_SAFE_INTEGER
  for (const group of groups.values()) {
    const keep = group.find((file) => linked.has(file.id)) ?? [...group].sort((a, b) => age(a) - age(b) || a.id.localeCompare(b.id))[0]
    kept.push(keep)
    for (const file of group) if (file.id !== keep.id) copyOf.set(file.id, keep.id)
  }
  return { kept, copyOf }
}

async function runRound(): Promise<void> {
  useGallerySync.setState({ running: true, problem: null })
  let added = 0
  let sent = 0
  let dropped = 0
  try {
    await binRemoved()
    const removed = new Set(removedHere())
    const { files, truncated } = await readDriveTree({ under: PICTURES_IN_DRIVE, make: false, limit: 5000 })
    // Only the folder itself: what Sondra put there; subfolders are someone's own order.
    const listed = files.filter((file) => !file.path.includes('/') && IMAGE_EXT.test(file.name) && !removed.has(file.id))
    let records = await allRecords()
    const { kept: inDrive, copyOf } = oneOfEach(listed, new Set(records.filter((record) => record.driveId && record.blob).map((record) => record.driveId!)))
    // A copy in Drive goes into Drive's bin (only with the whole list: a cut-off one may miss the original).
    if (!truncated && copyOf.size > 0) await trashDriveFiles([...copyOf.keys()]).catch(() => undefined)

    // Here: one picture per file in Drive. A record of a copy points at the original now; two records of one file are one.
    const byDrive = new Map<string, ImageRecord>()
    for (const record of records) {
      if (!record.driveId) continue
      const target = copyOf.get(record.driveId) ?? record.driveId
      const first = byDrive.get(target)
      if (!first) {
        const moved = target !== record.driveId ? { ...record, driveId: target } : record
        if (moved !== record) await putRecord(moved)
        byDrive.set(target, moved)
        continue
      }
      // The one with its bytes here stays.
      const [stay, go] = !first.blob && record.blob ? [{ ...record, driveId: target }, first] : [first, record]
      if (stay !== first) await putRecord(stay)
      byDrive.set(target, stay)
      await removeLocal(go.id)
      dropped += 1
    }
    records = await allRecords()

    const byId = new Map(inDrive.map((file) => [file.id, file]))
    const byName = new Map(inDrive.map((file) => [file.name, file]))
    const byMd5 = new Map(inDrive.filter((file) => file.md5Checksum).map((file) => [file.md5Checksum!, file]))
    const known = new Set<string>()
    const unsentHere = new Map<string, string>()

    for (const record of records) {
      if (record.driveId) {
        if (byId.has(record.driveId)) {
          known.add(record.driveId)
          continue
        }
        // Gone from Drive (removed on another device): gone here too — only when the list is whole,
        // and only from „Screenshots“ (a picture moved into an own folder is this device's now).
        if (!truncated && !removed.has(record.driveId) && record.folder === SCREENSHOTS) {
          await removeLocal(record.id)
          dropped += 1
        }
        continue
      }
      if (record.folder !== SCREENSHOTS || !record.blob) continue
      // The same bytes: Drive's checksum against this picture's (a name can differ, a size can match by chance).
      const sum = await md5OfBlob(record.blob).catch(() => null)
      if (sum && unsentHere.has(sum)) {
        // Twice here, with the same bytes: one is enough.
        await removeLocal(record.id)
        dropped += 1
        continue
      }
      if (sum) unsentHere.set(sum, record.id)
      const byName_ = byName.get(record.name)
      const twin = (sum ? byMd5.get(sum) : undefined) ?? (byName_ && !byName_.md5Checksum && (byName_.size === null || byName_.size === record.blob.size) ? byName_ : undefined)
      if (twin) {
        if (known.has(twin.id)) {
          // Another picture here is that file already: this one is a copy.
          await removeLocal(record.id)
          dropped += 1
        } else {
          await putRecord({ ...record, driveId: twin.id })
          known.add(twin.id)
        }
        continue
      }
      // Taken here, not in Drive yet: up it goes — under a name of its own, never as a new version of another picture.
      let name = record.name
      for (let n = 2; byName.has(name); n += 1) name = record.name.replace(/(\.[a-z0-9]+)?$/i, (ext) => ` (${n})${ext}`)
      try {
        const put = await putIntoSondra(PICTURES_IN_DRIVE, name, record.blob, record.blob.type || mimeOf(name))
        byName.set(name, { id: put.id, name, size: put.size, modifiedTime: null, mimeType: null, path: name, ...(sum ? { md5Checksum: sum } : {}) })
        if (sum) byMd5.set(sum, byName.get(name)!)
        await putRecord({ ...record, name, driveId: put.id })
        known.add(put.id)
        sent += 1
      } catch (error) {
        useGallerySync.setState({ problem: driveProblemText(error) })
        break
      }
    }

    for (const file of inDrive) {
      if (known.has(file.id)) continue
      known.add(file.id)
      const at = file.modifiedTime ? Date.parse(file.modifiedTime) : Date.now()
      const record: ImageRecord = {
        id: newImageId(),
        folder: SCREENSHOTS,
        name: file.name,
        blob: null,
        thumb: null,
        width: 0,
        height: 0,
        createdAt: Number.isFinite(at) ? at : Date.now(),
        driveId: file.id,
      }
      await putRecord(record)
      added += 1
    }
    useGallerySync.setState({ at: Date.now(), added, sent })
  } catch (error) {
    useGallerySync.setState({ problem: driveProblemText(error) })
  } finally {
    useGallerySync.setState({ running: false })
    if (added || sent || dropped) for (const listener of changed) listener()
  }
}

// Not through `removeImage`: that would put it into Drive's bin, where it already is.
const removeLocal = (id: string) => deleteRecordQuietly(id)
