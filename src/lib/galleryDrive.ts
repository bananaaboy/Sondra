/**
 * The gallery and Drive. Since 1.3.1 „Screenshots“ was the folder „Sondra/Dateien/Bilder“; since 1.3.4
 * („alle Geräte das selbe sehen … keine doppelt … zeigt nicht immer alle an“) every own folder of the
 * gallery is too: „Sondra/Dateien/Bilder/<Name>“. Each device shows the same folders with the same
 * pictures. Pictures made here go up; pictures only in Drive come in as known-but-not-fetched (their bytes
 * when they come into view or are opened, then kept here); a picture removed here goes into Drive's bin,
 * one gone from Drive goes here too; a picture moved here is moved there, and the other way round. A folder
 * made, renamed or removed here is made, renamed or binned there.
 *
 * Folders of a device (a handle) stay on their device — another device cannot read them; the gallery
 * offers to copy them into an own folder, which then travels.
 *
 * Before 1.3.4 a round only ran while the hour's token held: on the website after an hour (and on a
 * phone back from the background) nothing came, and each device showed what it happened to have.
 * Now the round renews quietly (`ready()`), and says when Drive needs a click.
 */

import { DriveSealed, fromDrive, liesWrong, toDrive } from './driveSeal'
import { create } from 'zustand'
import { IMAGE_EXT } from './manga'
import {
  allRecords,
  applyGalleryMeta,
  createFolder,
  deleteRecordQuietly,
  driveSyncableMeta,
  emptyGalleryMeta,
  GALLERY_META_FILE,
  galleryItemKey,
  galleryReadable,
  listFolders,
  mergeGalleryMeta,
  newImageId,
  onGalleryMetaChange,
  parseGalleryMeta,
  pictureOf,
  pictureSize,
  promoteGalleryMetaKey,
  putFolder,
  putRecord,
  readGalleryMeta,
  removeFolder,
  sameGalleryMeta,
  SCREENSHOTS,
  setFolderRemovedListener,
  setGallerySavedListener,
  setRemoteFetcher,
  setRemovedListener,
  shutDriveFolders,
  type GalleryFolder,
  type ImageRecord,
} from './gallery'
import { md5OfBlob } from './md5'
import { onVaultOpen } from './vault'
import { driveLinked, driveProblemCode, driveProblemText, folderInSondra, moveInSondra, putIntoSondra, readDriveFile, readDriveTree, renameInDrive, trashDriveFiles } from './googleDrive'

/** Below „Sondra“: where the reader's pictures have gone since 1.2.7. */
export const PICTURES_IN_DRIVE = ['Dateien', 'Bilder']
/** Shared gallery metadata (favorites) synced as one small JSON file in „Sondra/Dateien/Bilder“. */
export { driveSyncableMeta, GALLERY_META_FILE }
/** Drive ids removed here and not yet taken out of Drive (Drive was not there): not fetched again, binned on the next round. */
const REMOVED_KEY = 'sondra:galerie:entfernt'

export interface GallerySync {
  running: boolean
  at: number | null
  /** What the last round did, for the line under the tabs. */
  added: number
  sent: number
  problem: string | null
  /** Pictures going up in this round: so far, of all. */
  sending: { done: number; of: number } | null
  /** Drive wants a click (the hour ran out and could not be renewed quietly). */
  wantsSignIn: boolean
}

export const useGallerySync = create<GallerySync>(() => ({ running: false, at: null, added: 0, sent: 0, problem: null, sending: null, wantsSignIn: false }))

function removedHere(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(REMOVED_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string').slice(-5000) : []
  } catch {
    return []
  }
}
function keepRemoved(ids: string[]) {
  try {
    if (ids.length === 0) localStorage.removeItem(REMOVED_KEY)
    else localStorage.setItem(REMOVED_KEY, JSON.stringify(ids.slice(-5000)))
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

const remember = (driveId: string) => {
  keepRemoved([...removedHere().filter((id) => id !== driveId), driveId])
  void binRemoved()
}
setRemovedListener(remember)
// A folder goes into the bin with its pictures; its id waits with theirs.
setFolderRemovedListener(remember)

async function binRemoved(): Promise<void> {
  const waiting = removedHere()
  if (waiting.length === 0 || !driveLinked()) return
  const { trashed, failed } = await trashDriveFiles(waiting).catch(() => ({ trashed: [] as string[], failed: [] }))
  // A file already gone from Drive counts as binned.
  const gone = new Set([...trashed, ...failed.filter((entry) => /nicht gefunden|not.?found|fehlt/i.test(entry.reason)).map((entry) => entry.id)])
  keepRemoved(removedHere().filter((id) => !gone.has(id)))
}

let round: Promise<void> | null = null
let pendingRound = false
let metaSyncTimer: ReturnType<typeof setTimeout> | null = null
/** Listeners that want to read the gallery again after a round changed it. */
const changed = new Set<() => void>()
export function onGalleryChange(listener: () => void): () => void {
  changed.add(listener)
  return () => changed.delete(listener)
}

function requestFollowUpSync(): void {
  if (!driveLinked()) return
  if (round) {
    pendingRound = true
    return
  }
  void syncGalleryWithDrive()
}

function scheduleMetaSync(): void {
  if (!driveLinked()) return
  if (metaSyncTimer !== null) clearTimeout(metaSyncTimer)
  metaSyncTimer = setTimeout(() => {
    metaSyncTimer = null
    requestFollowUpSync()
  }, 1800)
}

onGalleryMetaChange(() => scheduleMetaSync())
onVaultOpen(() => window.setTimeout(() => void syncGalleryWithDrive(), 0))
setGallerySavedListener(() => {
  for (const listener of changed) listener()
  requestFollowUpSync()
})

/**
 * One round with Drive. Quietly nothing without Drive (never a sign-in): the
 * pictures of this device stay, the next round sends them.
 */
export function syncGalleryWithDrive(): Promise<void> {
  if (!driveLinked()) return Promise.resolve()
  // Locked: what lies here was not read — a round would take it for gone, or bring it all a second time.
  if (!galleryReadable()) return Promise.resolve()
  round ??= runRound().finally(() => {
    round = null
    if (pendingRound) {
      pendingRound = false
      if (driveLinked() && !useGallerySync.getState().wantsSignIn) void syncGalleryWithDrive()
    }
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

type TreeFile = { id: string; name: string; size: number | null; modifiedTime: string | null; mimeType?: string | null; md5Checksum?: string; parents?: string[]; path: string }

/** A picture the browser draws: by its ending, or by what Drive says it is („IMG_0042“ without one, „.jfif“). */
export const isDrivePicture = (file: { name: string; mimeType?: string | null }) =>
  file.name !== GALLERY_META_FILE &&
  (IMAGE_EXT.test(file.name) || /^image\/(jpeg|pjpeg|png|webp|gif|avif|bmp)$/i.test(file.mimeType ?? ''))

const sameName = (a: string, b: string) => a.localeCompare(b, 'de', { sensitivity: 'accent' }) === 0

async function syncMetaFromTree(files: TreeFile[], removed: ReadonlySet<string>, truncated: boolean): Promise<boolean> {
  const metaFiles = files.filter((file) => file.name === GALLERY_META_FILE && !file.path.includes('/') && !removed.has(file.id))
  let remoteMerged = emptyGalleryMeta()
  const decoder = new TextDecoder()
  let sealedBy: string | null = null
  for (const file of metaFiles) {
    try {
      const { plain, by } = await fromDrive(await readDriveFile(file.id))
      sealedBy = by
      remoteMerged = mergeGalleryMeta(remoteMerged, parseGalleryMeta(decoder.decode(plain)))
    } catch (error) {
      // Sealed with the account's lock, which this device does not have: nothing readable may be written over it.
      if (error instanceof DriveSealed) return false
      /* ignore unreadable or missing metadata copies so picture sync never fails */
    }
  }
  const local = readGalleryMeta()
  const merged = mergeGalleryMeta(local, remoteMerged)
  const localChanged = !sameGalleryMeta(local, merged)
  if (localChanged) applyGalleryMeta(merged, { notifyLocal: false })

  const remoteIn = driveSyncableMeta(remoteMerged)
  const remoteOut = driveSyncableMeta(merged)
  const needsUpload =
    (metaFiles.length === 0 && Object.keys(remoteOut.items).length > 0) ||
    (metaFiles.length > 0 && (!sameGalleryMeta(remoteIn, remoteOut) || metaFiles.length > 1 || (await liesWrong(sealedBy))))

  if (needsUpload) {
    try {
      const blob = new Blob([await toDrive(new TextEncoder().encode(JSON.stringify(remoteOut)))], { type: 'application/json' })
      const put = await putIntoSondra(PICTURES_IN_DRIVE, GALLERY_META_FILE, blob, 'application/json', 'replace')
      if (!truncated && metaFiles.length > 1) {
        const extras = metaFiles.map((file) => file.id).filter((id) => id !== put.id)
        if (extras.length > 0) await trashDriveFiles(extras).catch(() => undefined)
      }
    } catch {
      /* metadata upload retries on the next round; local favorites remain intact */
    }
  }
  return localChanged
}

async function runRound(): Promise<void> {
  useGallerySync.setState({ running: true, problem: null, wantsSignIn: false, sending: null })
  let added = 0
  let sent = 0
  let dropped = 0
  let changedFolders = false
  try {
    await binRemoved()
    // A folder locked by itself whose pictures cannot be read now is passed over, as if it were not there.
    const shut = await shutDriveFolders()
    const removed = new Set([...removedHere(), ...shut])
    const { files, dirIds, truncated } = await readDriveTree({ under: PICTURES_IN_DRIVE, make: false, limit: 20_000 })

    /* -- Folders: one level below „Bilder“ is one folder of the gallery ------------------------------------ */
    const driveDirs = Object.entries(dirIds)
      .filter(([path, id]) => path && !path.includes('/') && !removed.has(id))
      .map(([name, id]) => ({ name, id }))
    let folders = (await listFolders({ forDrive: true })).filter((folder) => folder.kind === 'app')
    const taken = new Set<string>()
    for (const folder of folders) {
      if (folder.id === SCREENSHOTS) continue
      const there = (folder.driveId ? driveDirs.find((dir) => dir.id === folder.driveId) : undefined) ?? driveDirs.find((dir) => !taken.has(dir.id) && sameName(dir.name, folder.name))
      if (there) {
        taken.add(there.id)
        if (folder.renamed && folder.name !== there.name) {
          // Renamed here: the folder in Drive takes the new name.
          await renameInDrive(there.id, folder.name)
          await putFolder({ ...folder, driveId: there.id, renamed: false })
        } else if (folder.driveId !== there.id || folder.name !== there.name || folder.renamed) {
          // Renamed on another device (or found by its name): this one follows.
          await putFolder({ ...folder, name: there.name, driveId: there.id, renamed: false })
        }
        changedFolders ||= folder.name !== there.name || folder.driveId !== there.id
        continue
      }
      if (folder.driveId && !truncated) {
        // It was in Drive and is not any more: removed on another device. Pictures made here and not sent
        // yet stay (the folder comes back with them); the rest goes.
        const records = (await allRecords()).filter((record) => record.folder === folder.id)
        const unsent = records.filter((record) => !record.driveId && record.blob)
        if (unsent.length === 0) {
          await removeFolder(folder.id, true)
          changedFolders = true
          continue
        }
        for (const record of records) if (record.driveId) await removeLocal(record.id)
        await putFolder({ ...folder, driveId: undefined, renamed: false })
      }
      // Made here: made there too, so an empty folder shows on every device as well.
      const id = await folderInSondra([...PICTURES_IN_DRIVE, folder.name])
      await putFolder({ ...folder, driveId: id, renamed: false })
      taken.add(id)
    }
    for (const dir of driveDirs) {
      if (taken.has(dir.id)) continue
      await createFolder(dir.name, dir.id)
      changedFolders = true
    }
    folders = (await listFolders({ forDrive: true })).filter((folder) => folder.kind === 'app')
    const byDriveDir = new Map(folders.filter((folder) => folder.driveId).map((folder) => [folder.driveId!, folder]))
    const pathOf = (folder: GalleryFolder | undefined) => (!folder || folder.id === SCREENSHOTS ? PICTURES_IN_DRIVE : [...PICTURES_IN_DRIVE, folder.name])
    const folderById = new Map(folders.map((folder) => [folder.id, folder]))

    /* -- Pictures: which gallery folder each file of Drive belongs to ------------------------------------- */
    const groupOf = (file: TreeFile): string | null => {
      if (!file.path.includes('/')) return SCREENSHOTS
      const top = file.path.slice(0, file.path.indexOf('/'))
      const id = dirIds[top]
      return id && !removed.has(id) ? (byDriveDir.get(id)?.id ?? null) : null
    }
    // The name below its folder: „Urlaub/Strand/1.jpg“ is „Strand/1.jpg“ in „Urlaub“.
    const nameIn = (file: TreeFile) => (file.path.includes('/') ? file.path.slice(file.path.indexOf('/') + 1) : file.name)
    const listed = (files as TreeFile[]).filter((file) => isDrivePicture(file) && !removed.has(file.id) && groupOf(file) !== null)
    let records = await allRecords()
    const linked = new Set(records.filter((record) => record.driveId && record.blob).map((record) => record.driveId!))
    // Copies of one picture in one folder count once (the same bytes, or the same name and size).
    const inDrive: TreeFile[] = []
    const copyOf = new Map<string, string>()
    const groups = new Map<string, TreeFile[]>()
    for (const file of listed) groups.set(groupOf(file)!, [...(groups.get(groupOf(file)!) ?? []), file])
    for (const group of groups.values()) {
      const one = oneOfEach(group, linked)
      inDrive.push(...one.kept)
      for (const [copy, of] of one.copyOf) copyOf.set(copy, of)
    }
    // A copy goes into Drive's bin (only with the whole list: a cut-off one may miss the original).
    if (!truncated && copyOf.size > 0) await trashDriveFiles([...copyOf.keys()]).catch(() => undefined)

    // Here: one picture per file in Drive. A record of a copy points at the original now; two records of one file are one.
    const byDrive = new Map<string, ImageRecord>()
    for (const record of records) {
      if (!record.driveId) continue
      const target = copyOf.get(record.driveId) ?? record.driveId
      if (target !== record.driveId) {
        promoteGalleryMetaKey(galleryItemKey({ driveId: record.driveId }), galleryItemKey({ driveId: target }))
      }
      const first = byDrive.get(target)
      if (!first) {
        const moved = target !== record.driveId ? { ...record, driveId: target } : record
        if (moved !== record) await putRecord(moved)
        byDrive.set(target, moved)
        continue
      }
      const [stay, go] = !first.blob && record.blob ? [{ ...record, driveId: target }, first] : [first, record]
      if (stay !== first) await putRecord(stay)
      byDrive.set(target, stay)
      await removeLocal(go.id)
      dropped += 1
    }
    records = await allRecords()

    const byId = new Map(inDrive.map((file) => [file.id, file]))
    const known = new Set<string>()
    // By folder: names and checksums of what is there, for a picture made here that is there already.
    const namesIn = new Map<string, Map<string, TreeFile>>()
    const sumsIn = new Map<string, Map<string, TreeFile>>()
    for (const file of inDrive) {
      const group = groupOf(file)!
      if (!namesIn.has(group)) namesIn.set(group, new Map())
      if (!sumsIn.has(group)) sumsIn.set(group, new Map())
      namesIn.get(group)!.set(nameIn(file), file)
      if (file.md5Checksum) sumsIn.get(group)!.set(file.md5Checksum, file)
    }
    const unsentHere = new Map<string, string>()
    const toSend: { record: ImageRecord; sum: string | null }[] = []

    for (const record of records) {
      const folder = folderById.get(record.folder)
      if (!folder) continue
      if (record.driveId) {
        const file = byId.get(record.driveId)
        if (!file) {
          // Gone from Drive (removed on another device): gone here too — only when the list is whole.
          if (!truncated && !removed.has(record.driveId)) {
            await removeLocal(record.id)
            dropped += 1
          }
          continue
        }
        known.add(file.id)
        const there = groupOf(file)!
        if (there === record.folder) {
          if (record.syncedFolder !== record.folder) await putRecord({ ...record, syncedFolder: record.folder })
        } else if (record.syncedFolder !== record.folder) {
          // Moved here since the last round: moved there too.
          await moveInSondra(file.id, file.parents?.[0], pathOf(folder))
          await putRecord({ ...record, syncedFolder: record.folder })
        } else {
          // Moved on another device: here too.
          await putRecord({ ...record, folder: there, syncedFolder: there })
          added += 1
        }
        continue
      }
      if (!record.blob) continue
      // The same bytes: Drive's checksum against this picture's (a name can differ, a size can match by chance).
      const sum = await pictureOf(record).then((blob) => md5OfBlob(blob!)).catch(() => null)
      const key = `${record.folder}:${sum}`
      if (sum && unsentHere.has(key)) {
        // Twice in one folder here, with the same bytes: one is enough.
        await removeLocal(record.id)
        dropped += 1
        continue
      }
      if (sum) unsentHere.set(key, record.id)
      const named = namesIn.get(record.folder)?.get(record.name)
      const twin = (sum ? sumsIn.get(record.folder)?.get(sum) : undefined) ?? (named && !named.md5Checksum && (named.size === null || named.size === pictureSize(record)) ? named : undefined)
      if (twin) {
        promoteGalleryMetaKey(galleryItemKey({ id: record.id }), galleryItemKey({ driveId: twin.id }))
        if (known.has(twin.id)) {
          await removeLocal(record.id)
          dropped += 1
        } else {
          await putRecord({ ...record, driveId: twin.id, syncedFolder: record.folder })
          known.add(twin.id)
        }
        continue
      }
      toSend.push({ record, sum })
    }

    // Made here, not in Drive yet: up they go — each under a name of its own, never as a new version of another picture.
    if (toSend.length > 0) useGallerySync.setState({ sending: { done: 0, of: toSend.length } })
    for (const { record, sum } of toSend) {
      const folder = folderById.get(record.folder)
      const names = namesIn.get(record.folder) ?? new Map<string, TreeFile>()
      namesIn.set(record.folder, names)
      let name = record.name
      for (let n = 2; names.has(name); n += 1) name = record.name.replace(/(\.[a-z0-9]+)?$/i, (ext) => ` (${n})${ext}`)
      try {
        const blob = (await pictureOf(record))!
        const put = await putIntoSondra(pathOf(folder), name, blob, blob.type || mimeOf(name))
        names.set(name, { id: put.id, name, size: put.size, modifiedTime: null, path: name, ...(sum ? { md5Checksum: sum } : {}) })
        await putRecord({ ...record, name, driveId: put.id, syncedFolder: record.folder })
        promoteGalleryMetaKey(galleryItemKey({ id: record.id }), galleryItemKey({ driveId: put.id }))
        known.add(put.id)
        sent += 1
        useGallerySync.setState({ sending: { done: sent, of: toSend.length } })
      } catch (error) {
        useGallerySync.setState({ problem: driveProblemText(error) })
        break
      }
    }

    for (const file of inDrive) {
      if (known.has(file.id)) continue
      known.add(file.id)
      const at = file.modifiedTime ? Date.parse(file.modifiedTime) : Date.now()
      const folder = groupOf(file)!
      const record: ImageRecord = {
        id: newImageId(),
        folder,
        name: nameIn(file),
        blob: null,
        thumb: null,
        width: 0,
        height: 0,
        createdAt: Number.isFinite(at) ? at : Date.now(),
        driveId: file.id,
        syncedFolder: folder,
      }
      await putRecord(record)
      added += 1
    }
    await syncMetaFromTree(files as TreeFile[], removed, truncated)
    useGallerySync.setState({ at: Date.now(), added, sent })
  } catch (error) {
    const code = driveProblemCode(error)
    useGallerySync.setState({ problem: driveProblemText(error), wantsSignIn: code === 'expired' || code === 'unauthorized' })
  } finally {
    useGallerySync.setState({ running: false, sending: null })
    if (added || sent || dropped || changedFolders) for (const listener of changed) listener()
  }
}

// Not through `removeImage`: that would put it into Drive's bin, where it already is.
const removeLocal = (id: string) => deleteRecordQuietly(id)
