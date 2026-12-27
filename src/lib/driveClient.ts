/**
 * Google Drive's REST API, as far as Sondra uses it: one folder tree under
 * „Sondra", files put into it, listed and read back.
 *
 * Kept apart from the sign-in and from the page (`googleDrive.ts`), so
 * `scripts/verify-drive.mts` can run it under Node against a stand-in for
 * Drive. It knows nothing of tokens but where to ask for one.
 *
 * With the `drive.file` scope Sondra sees only what it put there itself: a
 * folder called „Sondra" that the user made by hand is not found, and a
 * second one appears beside it. That is the price of not asking to read the
 * whole Drive.
 */

import { inParents, walkDrive } from './driveWalk'

export type DriveErrorCode =
  | 'not-configured'
  | 'unauthorized'
  | 'expired'
  | 'popup-blocked'
  | 'denied'
  | 'cancelled'
  | 'timeout'
  | 'scope'
  | 'quota'
  | 'offline'
  | 'missing'
  | 'app-outdated'
  | 'failed'

export class DriveError extends Error {
  code: DriveErrorCode
  detail: string
  constructor(code: DriveErrorCode, detail = '') {
    super(code)
    this.code = code
    this.detail = detail
  }
}

/** Where things go. Names as Drive shows them; the keys are Sondra's own. */
export type DriveFolder = 'root' | 'projects' | 'files' | 'audio' | 'video' | 'images' | 'other' | 'downloads' | 'merkliste' | 'lesen'

export const DRIVE_TREE: Record<DriveFolder, { name: string; parent: DriveFolder | null }> = {
  root: { name: 'Sondra', parent: null },
  projects: { name: 'Projekte', parent: 'root' },
  files: { name: 'Dateien', parent: 'root' },
  audio: { name: 'Ton', parent: 'files' },
  video: { name: 'Video', parent: 'files' },
  images: { name: 'Bilder', parent: 'files' },
  other: { name: 'Andere', parent: 'files' },
  downloads: { name: 'Heruntergeladen', parent: 'root' },
  merkliste: { name: 'Merkliste', parent: 'root' },
  lesen: { name: 'Lesen', parent: 'root' },
}

/** The folder's path as Drive shows it, „Sondra/Dateien/Ton". */
export function folderPath(key: DriveFolder): string {
  const { name, parent } = DRIVE_TREE[key]
  return parent ? `${folderPath(parent)}/${name}` : name
}

export const GOOGLE_API = {
  api: 'https://www.googleapis.com/drive/v3',
  upload: 'https://www.googleapis.com/upload/drive/v3',
}

const FOLDER_TYPE = 'application/vnd.google-apps.folder'
const FILE_FIELDS = 'id,name,size,modifiedTime,mimeType,md5Checksum'
/** Up to this, one request; above it, a resumable upload in pieces. */
const SIMPLE_LIMIT = 5 * 1024 * 1024
/** A piece of a resumable upload; Drive wants a multiple of 256 KiB. */
export const DEFAULT_CHUNK = 8 * 1024 * 1024

export interface DriveFile {
  id: string
  name: string
  size: number | null
  modifiedTime: string | null
  mimeType: string | null
  /** The folder it is in, where Drive said (the tree asks for it). */
  parents?: string[]
  /** When it went into Drive's bin, where the bin was asked for. */
  trashedTime?: string
  /** Sondra's own notes on the file, private to it: which episode it was filed as. */
  appProperties?: Record<string, string>
  /** Drive's checksum of the bytes (binary files only): two files with the same one are the same picture. */
  md5Checksum?: string
}

/** Something to upload that is made as it goes, part by part (`handoverSeal.ts`); a part asked for twice is the same. */
export interface PartedData {
  size: number
  type: string
  part(start: number, end: number): Promise<Blob>
}

export interface PutOptions {
  mime?: string
  /**
   * `replace`: a file of the same name becomes a new version of it (Drive
   * keeps the earlier ones). `skip-same`: one of the same name and size is
   * taken to be this one already, and nothing is sent; another size becomes
   * a new version.
   */
  mode: 'replace' | 'skip-same'
  appProperties?: Record<string, string>
  onProgress?: (loaded: number, total: number) => void
  signal?: AbortSignal
}

export interface PutResult {
  file: DriveFile
  skipped: boolean
  replaced: boolean
}

export interface DriveClientOptions {
  /** An access token; `refused` after Drive turned the last one away. */
  token: (refused: boolean) => Promise<string>
  fetch?: typeof fetch
  endpoints?: typeof GOOGLE_API
  chunk?: number
  /** Folder ids from an earlier visit; checked once before they are used. */
  folders?: { read: () => Partial<Record<DriveFolder, string>>; write: (ids: Partial<Record<DriveFolder, string>>) => void }
  wait?: (ms: number) => Promise<void>
}

/** A string in a Drive query, quoted. */
export function quote(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

function asFile(raw: Record<string, unknown>): DriveFile {
  const size = raw.size === undefined || raw.size === null ? null : Number(raw.size)
  return {
    id: String(raw.id),
    name: String(raw.name ?? ''),
    size: Number.isFinite(size) ? size : null,
    modifiedTime: typeof raw.modifiedTime === 'string' ? raw.modifiedTime : null,
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : null,
    ...(Array.isArray(raw.parents) ? { parents: raw.parents.map(String) } : {}),
    ...(typeof raw.trashedTime === 'string' ? { trashedTime: raw.trashedTime } : {}),
    ...(raw.appProperties && typeof raw.appProperties === 'object' ? { appProperties: raw.appProperties as Record<string, string> } : {}),
    ...(typeof raw.md5Checksum === 'string' && raw.md5Checksum ? { md5Checksum: raw.md5Checksum } : {}),
  }
}

/** Drive's reason for a refusal: `storageQuotaExceeded`, `rateLimitExceeded` … */
async function reasonOf(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  try {
    const body = JSON.parse(text) as { error?: { message?: string; errors?: { reason?: string }[]; status?: string } }
    const reason = body.error?.errors?.[0]?.reason ?? body.error?.status ?? ''
    return `${reason} ${body.error?.message ?? ''}`.trim()
  } catch {
    return text.slice(0, 200)
  }
}

function refusal(status: number, reason: string): DriveError {
  if (status === 401) return new DriveError('expired', reason)
  if (/storageQuotaExceeded|quotaExceeded/.test(reason)) return new DriveError('quota', reason)
  if (/insufficientPermissions|insufficientScopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/.test(reason)) return new DriveError('scope', reason)
  if (status === 404) return new DriveError('missing', reason)
  return new DriveError('failed', `${status} ${reason}`.trim())
}

const retryable = (status: number, reason: string) =>
  status === 429 || status >= 500 || (status === 403 && /rateLimitExceeded|userRateLimitExceeded/.test(reason))

const backoff = (attempt: number) => Math.min(16_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250)

/** The first byte Drive does not have yet, from a 308's `Range: bytes=0-n`. */
function nextByte(response: Response): number | null {
  const range = response.headers.get('Range')
  const match = range ? /bytes=0-(\d+)/.exec(range) : null
  return match ? Number(match[1]) + 1 : null
}

const aborted = (signal?: AbortSignal) => signal?.aborted === true

export function createDriveClient({
  token,
  fetch: ask = (input, init) => fetch(input, init),
  endpoints = GOOGLE_API,
  chunk = DEFAULT_CHUNK,
  folders,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: DriveClientOptions) {
  /**
   * Past the browser's own cache, always: it keeps what comes from Drive readable on the disk — names, lists, whole
   * films (1.3.16). What Sondra keeps it seals itself.
   */
  const send = (input: string, init: RequestInit = {}) => ask(input, { cache: 'no-store', ...init })
  /** One request with a token; once more with a new one when Drive refuses it. */
  async function call(url: string, init: RequestInit = {}): Promise<Response> {
    let refused = false
    for (let attempt = 0; ; attempt += 1) {
      const bearer = await token(refused)
      let response: Response
      try {
        response = await send(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${bearer}` } })
      } catch (error) {
        if (aborted(init.signal ?? undefined)) throw error
        if (attempt < 3) {
          await wait(backoff(attempt))
          continue
        }
        throw new DriveError('offline', String((error as Error)?.message ?? error))
      }
      if (response.ok || response.status === 308) return response
      if (response.status === 401 && !refused) {
        refused = true
        continue
      }
      const reason = await reasonOf(response)
      if (retryable(response.status, reason) && attempt < 4) {
        await wait(backoff(attempt))
        continue
      }
      throw refusal(response.status, reason)
    }
  }

  async function json<T = Record<string, unknown>>(url: string, init?: RequestInit): Promise<T> {
    return (await (await call(url, init)).json()) as T
  }

  const query = (params: Record<string, string>) => new URLSearchParams(params).toString()

  /** Folders found or made this visit; earlier ids are checked once first. */
  const known = new Map<DriveFolder, string>()
  const running = new Map<DriveFolder, Promise<string>>()

  async function folder(key: DriveFolder): Promise<string> {
    const ready = known.get(key)
    if (ready) return ready
    const pending = running.get(key)
    if (pending) return pending
    const job = (async () => {
      const { name, parent } = DRIVE_TREE[key]
      const parentId = parent ? await folder(parent) : 'root'
      // From an earlier visit: still there and not in the bin?
      const cached = folders?.read()[key]
      if (cached) {
        try {
          const meta = await json<{ trashed?: boolean; mimeType?: string }>(`${endpoints.api}/files/${encodeURIComponent(cached)}?fields=id,trashed,mimeType`)
          if (!meta.trashed && meta.mimeType === FOLDER_TYPE) return cached
        } catch (error) {
          if (!(error instanceof DriveError) || error.code !== 'missing') throw error
        }
      }
      const found = await json<{ files?: Record<string, unknown>[] }>(
        `${endpoints.api}/files?${query({
          q: `name = ${quote(name)} and mimeType = '${FOLDER_TYPE}' and ${quote(parentId)} in parents and trashed = false`,
          fields: 'files(id,name)',
          spaces: 'drive',
          pageSize: '10',
        })}`,
      )
      let id = found.files?.[0]?.id ? String(found.files[0].id) : null
      if (!id) {
        const made = await json<{ id: string }>(`${endpoints.api}/files?fields=id`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: JSON.stringify({ name, mimeType: FOLDER_TYPE, parents: [parentId] }),
        })
        id = made.id
      }
      return id
    })()
    running.set(key, job)
    try {
      const id = await job
      known.set(key, id)
      if (folders) folders.write({ ...folders.read(), [key]: id })
      return id
    } finally {
      running.delete(key)
    }
  }

  /** The newest file of this name in the folder, if there is one. */
  async function find(parentId: string, name: string): Promise<DriveFile | null> {
    const found = await json<{ files?: Record<string, unknown>[] }>(
      `${endpoints.api}/files?${query({
        q: `name = ${quote(name)} and ${quote(parentId)} in parents and mimeType != '${FOLDER_TYPE}' and trashed = false`,
        fields: `files(${FILE_FIELDS})`,
        orderBy: 'modifiedTime desc',
        spaces: 'drive',
        pageSize: '10',
      })}`,
    )
    return found.files?.[0] ? asFile(found.files[0]) : null
  }

  /** Up to five megabytes: metadata and content in one request. */
  async function simple(
    parentId: string,
    name: string,
    data: Blob,
    mime: string,
    existing: DriveFile | null,
    signal?: AbortSignal,
    extra: Record<string, unknown> = {},
  ) {
    if (existing) {
      return asFile(
        await json(`${endpoints.upload}/files/${encodeURIComponent(existing.id)}?uploadType=media&fields=${FILE_FIELDS}`, {
          method: 'PATCH',
          headers: { 'Content-Type': mime },
          body: data,
          signal,
        }),
      )
    }
    const boundary = `sondra${Math.random().toString(36).slice(2)}`
    const meta = JSON.stringify({ name, parents: [parentId], mimeType: mime, ...extra })
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
      data,
      `\r\n--${boundary}--`,
    ])
    return asFile(
      await json(`${endpoints.upload}/files?uploadType=multipart&fields=${FILE_FIELDS}`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
        signal,
      }),
    )
  }

  /** Above five megabytes: a resumable upload, piece by piece, picked up again after a dropped connection. */
  async function resumable(
    parentId: string,
    name: string,
    data: Blob | PartedData,
    mime: string,
    existing: DriveFile | null,
    options: Pick<PutOptions, 'onProgress' | 'signal'>,
    extra: Record<string, unknown> = {},
  ) {
    const size = data.size
    const opened = await call(
      existing
        ? `${endpoints.upload}/files/${encodeURIComponent(existing.id)}?uploadType=resumable&fields=${FILE_FIELDS}`
        : `${endpoints.upload}/files?uploadType=resumable&fields=${FILE_FIELDS}`,
      {
        method: existing ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': mime,
          'X-Upload-Content-Length': String(size),
        },
        body: JSON.stringify(existing ? {} : { name, parents: [parentId], mimeType: mime, ...extra }),
        signal: options.signal,
      },
    )
    const session = opened.headers.get('Location')
    if (!session) throw new DriveError('failed', 'Drive nannte keine Upload-Adresse')

    let offset = 0
    let tries = 0
    for (;;) {
      const end = Math.min(offset + chunk, size)
      const part = data instanceof Blob ? data.slice(offset, end) : await data.part(offset, end)
      let response: Response | null = null
      try {
        response = await send(session, {
          method: 'PUT',
          headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${size}` },
          body: part,
          signal: options.signal,
        })
      } catch (error) {
        if (aborted(options.signal)) throw error
      }
      if (response && (response.status === 200 || response.status === 201)) {
        options.onProgress?.(size, size)
        return asFile(await response.json())
      }
      if (response && response.status === 308) {
        // Drive says how far it got; a browser that does not show the header
        // means it took the whole piece.
        offset = nextByte(response) ?? end
        tries = 0
        options.onProgress?.(offset, size)
        continue
      }
      if (response && (response.status === 404 || response.status === 410)) {
        throw new DriveError('failed', 'Die Upload-Sitzung ist abgelaufen')
      }
      if (response) {
        const reason = await reasonOf(response)
        if (!retryable(response.status, reason)) throw refusal(response.status, reason)
      }
      // Dropped or a server hiccup: ask where it stands, then go on from there.
      tries += 1
      if (tries > 4) throw new DriveError('offline', 'Upload abgebrochen')
      await wait(backoff(tries))
      const status = await send(session, { method: 'PUT', headers: { 'Content-Range': `bytes */${size}` }, signal: options.signal }).catch(
        () => null,
      )
      if (status && (status.status === 200 || status.status === 201)) {
        options.onProgress?.(size, size)
        return asFile(await status.json())
      }
      if (status && status.status === 308) {
        offset = nextByte(status) ?? 0
        options.onProgress?.(offset, size)
      }
    }
  }

  /**
   * A folder by its path below „Sondra“, made where it is missing:
   * [„Serien“, „Frieren“, „Staffel 1“]. One that is there is used, also
   * when another device made it.
   */
  const foldersAt = new Map<string, string>()
  async function folderAt(path: string[]): Promise<string> {
    const cached = foldersAt.get(path.join('/'))
    if (cached) return cached
    const id = await walk(path)
    foldersAt.set(path.join('/'), id)
    return id
  }
  async function walk(path: string[]): Promise<string> {
    let parentId = await folder('root')
    for (const name of path) {
      const found = await json<{ files?: Record<string, unknown>[] }>(
        `${endpoints.api}/files?${query({
          q: `name = ${quote(name)} and mimeType = '${FOLDER_TYPE}' and ${quote(parentId)} in parents and trashed = false`,
          fields: 'files(id,name)',
          spaces: 'drive',
          pageSize: '10',
        })}`,
      )
      parentId = found.files?.[0]?.id
        ? String(found.files[0].id)
        : (
            await json<{ id: string }>(`${endpoints.api}/files?fields=id`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json; charset=UTF-8' },
              body: JSON.stringify({ name, mimeType: FOLDER_TYPE, parents: [parentId] }),
            })
          ).id
    }
    return parentId
  }

  /** A folder below „Sondra“ by its path, only if it is there (nothing is made). */
  async function folderIfThere(path: string[]): Promise<string | null> {
    let parentId = await folder('root')
    for (const name of path) {
      const found = await json<{ files?: Record<string, unknown>[] }>(
        `${endpoints.api}/files?${query({
          q: `name = ${quote(name)} and mimeType = '${FOLDER_TYPE}' and ${quote(parentId)} in parents and trashed = false`,
          fields: 'files(id,name)',
          spaces: 'drive',
          pageSize: '10',
        })}`,
      )
      const id = found.files?.[0]?.id
      if (!id) return null
      parentId = String(id)
    }
    return parentId
  }

  /** Every non-binned folder of this name directly in one of these folders. */
  async function namedIn(parents: string[], name: string): Promise<string[]> {
    const ids: string[] = []
    for (const parentId of parents) {
      const found = await json<{ files?: Record<string, unknown>[] }>(
        `${endpoints.api}/files?${query({
          q: `name = ${quote(name)} and mimeType = '${FOLDER_TYPE}' and ${quote(parentId)} in parents and trashed = false`,
          fields: 'files(id,name)',
          spaces: 'drive',
          pageSize: '100',
        })}`,
      )
      for (const file of found.files ?? []) if (file.id && !ids.includes(String(file.id))) ids.push(String(file.id))
    }
    return ids
  }

  /**
   * Every folder at this path below „Sondra“ — also the twins: two devices that made „Sondra“ or „Bilder“ at the
   * same moment leave two folders of the same name, and each device kept to the one it had found first. A reader
   * that took only `files[0]` saw half the pictures, depending on the device (1.3.5). The one this device uses
   * comes first.
   */
  async function allFoldersAt(path: string[]): Promise<string[]> {
    const own = await folder('root')
    let ids = [own, ...(await namedIn(['root'], DRIVE_TREE.root.name)).filter((id) => id !== own)]
    for (const name of path) {
      ids = await namedIn(ids, name)
      if (ids.length === 0) return []
    }
    return ids
  }

  /** What lies directly in a folder (files and folders). */
  async function children(id: string): Promise<DriveFile[]> {
    const all: DriveFile[] = []
    let pageToken = ''
    do {
      const page = await json<{ files?: Record<string, unknown>[]; nextPageToken?: string }>(
        `${endpoints.api}/files?${query({
          q: `${quote(id)} in parents and trashed = false`,
          fields: `nextPageToken,files(${FILE_FIELDS})`,
          spaces: 'drive',
          pageSize: '1000',
          ...(pageToken ? { pageToken } : {}),
        })}`,
      )
      all.push(...(page.files ?? []).map(asFile))
      pageToken = page.nextPageToken ?? ''
    } while (pageToken)
    return all
  }

  /** Everything in `fromId` into `toId`: folders of the same name are merged, a file whose name is taken stays. */
  async function mergeInto(fromId: string, toId: string): Promise<{ moved: number; left: number }> {
    const there = await children(toId)
    let moved = 0
    let left = 0
    for (const entry of await children(fromId)) {
      const isFolder = entry.mimeType === FOLDER_TYPE
      const same = there.find((other) => other.name === entry.name && (other.mimeType === FOLDER_TYPE) === isFolder)
      if (!same) {
        await json(`${endpoints.api}/files/${encodeURIComponent(entry.id)}?${query({ addParents: toId, removeParents: fromId, fields: 'id' })}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: '{}',
        })
        moved += 1
      } else if (isFolder) {
        const inner = await mergeInto(entry.id, same.id)
        moved += inner.moved
        left += inner.left
      } else {
        left += 1
      }
    }
    return { moved, left }
  }

  async function putIn(parentId: string, name: string, data: Blob, options: PutOptions): Promise<PutResult> {
    const existing = await find(parentId, name)
    if (existing && options.mode === 'skip-same' && existing.size === data.size) {
      options.onProgress?.(data.size, data.size)
      return { file: existing, skipped: true, replaced: false }
    }
    const mime = options.mime || data.type || 'application/octet-stream'
    const extra = options.appProperties ? { appProperties: options.appProperties } : {}
    options.onProgress?.(0, data.size)
    const file =
      data.size <= SIMPLE_LIMIT
        ? await simple(parentId, name, data, mime, existing, options.signal, extra)
        : await resumable(parentId, name, data, mime, existing, options, extra)
    options.onProgress?.(data.size, data.size)
    return { file, skipped: false, replaced: Boolean(existing) }
  }

  return {
    folder,

    /** Puts a file into one of Sondra's folders. */
    async put(key: DriveFolder, name: string, data: Blob, options: PutOptions): Promise<PutResult> {
      return putIn(await folder(key), name, data, options)
    },

    /** Puts a file into a folder by its path below „Sondra“ (made where missing): [„Mihon“, „downloads“, …]. */
    async putAt(path: string[], name: string, data: Blob, options: PutOptions): Promise<PutResult> {
      return putIn(await folderAt(path), name, data, options)
    },

    /** Bytes `start` to `end` (exclusive) of a file; `null` when Drive sent the whole file instead. */
    async range(id: string, start: number, end: number, signal?: AbortSignal): Promise<Uint8Array | null> {
      const response = await call(`${endpoints.api}/files/${encodeURIComponent(id)}?alt=media`, { signal, headers: { Range: `bytes=${start}-${end - 1}` } })
      if (response.status === 206) return new Uint8Array(await response.arrayBuffer())
      await response.body?.cancel().catch(() => undefined)
      return null
    },

    /** The files in one of Sondra's folders, newest first. */
    async list(key: DriveFolder): Promise<DriveFile[]> {
      const parentId = await folder(key)
      const found = await json<{ files?: Record<string, unknown>[] }>(
        `${endpoints.api}/files?${query({
          q: `${quote(parentId)} in parents and mimeType != '${FOLDER_TYPE}' and trashed = false`,
          fields: `files(${FILE_FIELDS})`,
          orderBy: 'modifiedTime desc',
          spaces: 'drive',
          pageSize: '100',
        })}`,
      )
      return (found.files ?? []).map(asFile)
    },

    /**
     * Everything below „Sondra“, its subfolders walked through: each file
     * with its path inside, „Heruntergeladen/Frieren S01E01.mp4“. Only what
     * Sondra put there — `drive.file` shows nothing else.
     */
    async tree({ limit = 20_000, signal, onProgress, under, make = true }: { limit?: number; signal?: AbortSignal; onProgress?: (files: number) => void; under?: string[]; make?: boolean } = {}) {
      const files: (DriveFile & { path: string })[] = []
      const dirs: string[] = ['']
      /** Each folder's id by its path (the gallery keeps its folders by them, 1.3.4). */
      const dirIds: Record<string, string> = {}
      let truncated = false
      // `under`: only one folder below „Sondra“ (its paths start there), made if missing — unless `make` is false
      // (a check must not leave empty folders behind): then a missing folder is an empty tree.
      // Every twin of the folder is read too (`allFoldersAt`): what lies in it belongs to the same path. The first,
      // the one this device writes to, keeps the ids.
      const own = under?.length ? (make ? await folderAt(under) : await folderIfThere(under)) : await folder('root')
      if (!own) return { files, dirs: dirs.sort(), dirIds, truncated }
      const twins = under?.length ? (await allFoldersAt(under)).filter((id) => id !== own) : []
      dirIds[''] = own
      let heard = 0
      await walkDrive<DriveFile>({
        start: [own, ...twins].map((id) => ({ id, path: '' })),
        async list(ids, pageToken) {
          if (aborted(signal)) throw new DOMException('Abgebrochen', 'AbortError')
          const page = await json<{ files?: Record<string, unknown>[]; nextPageToken?: string }>(
            `${endpoints.api}/files?${query({
              q: `${inParents(ids, quote)} and trashed = false`,
              fields: `nextPageToken,files(${FILE_FIELDS},parents,appProperties)`,
              spaces: 'drive',
              pageSize: '1000',
              ...(pageToken ? { pageToken } : {}),
            })}`,
            { signal },
          )
          return { entries: (page.files ?? []).map(asFile), next: page.nextPageToken }
        },
        parentsOf: (entry) => entry.parents,
        onAnswer: (entries) => onProgress?.(Math.min(limit, (heard += entries))),
        take(entry, path) {
          const inside = path ? `${path}/${entry.name}` : entry.name
          if (entry.mimeType === FOLDER_TYPE) {
            if (!(inside in dirIds)) {
              dirs.push(inside)
              dirIds[inside] = entry.id
            }
            return { id: entry.id, path: inside }
          }
          if (files.length >= limit) {
            truncated = true
            return false
          }
          files.push({ ...entry, path: inside })
          return null
        },
      })
      onProgress?.(files.length)
      return { files, dirs: dirs.sort(), dirIds, truncated }
    },

    /** A new name for a file or folder. */
    async rename(id: string, name: string): Promise<void> {
      await call(`${endpoints.api}/files/${encodeURIComponent(id)}?fields=id`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ name }),
      })
      // A renamed folder is no longer at its old path.
      foldersAt.clear()
    },

    folderAt,

    /**
     * What lies in the folder `from` (below „Sondra“) goes into `to`, made if missing: folders of the same name are
     * merged, a file whose name is already taken stays where it is. Folders that end up empty go to the bin.
     * Nothing happens when `from` is not there.
     */
    async relocate(from: string[], to: string[]): Promise<{ moved: number; left: number }> {
      const fromId = await folderIfThere(from)
      if (!fromId) return { moved: 0, left: 0 }
      const result = await mergeInto(fromId, await folderAt(to))
      if (result.left === 0) {
        await call(`${endpoints.api}/files/${encodeURIComponent(fromId)}?fields=id`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: JSON.stringify({ trashed: true }),
        }).catch(() => undefined)
      }
      foldersAt.clear()
      return result
    },

    /** Moves a file into another folder, with Sondra's notes on it. */
    async move(id: string, { to, from, appProperties }: { to: string; from?: string; appProperties?: Record<string, string> }): Promise<DriveFile> {
      const params: Record<string, string> = { addParents: to, fields: `${FILE_FIELDS},parents,appProperties` }
      if (from && from !== to) params.removeParents = from
      return asFile(
        await json(`${endpoints.api}/files/${encodeURIComponent(id)}?${query(params)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: JSON.stringify(appProperties ? { appProperties } : {}),
        }),
      )
    },

    /** One file of this name in the folder, if there is one. */
    async find(key: DriveFolder, name: string): Promise<DriveFile | null> {
      return find(await folder(key), name)
    },

    async read(id: string, signal?: AbortSignal, onProgress?: (loaded: number) => void): Promise<Uint8Array> {
      const response = await call(`${endpoints.api}/files/${encodeURIComponent(id)}?alt=media`, { signal })
      if (!onProgress || !response.body) return new Uint8Array(await response.arrayBuffer())
      // Piece by piece, so a long film can say how far it got.
      const reader = response.body.getReader()
      const rawLength = Number(response.headers.get('content-length'))
      const declaredLength = Number.isFinite(rawLength) && rawLength > 0 ? rawLength : 0
      const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
      let lastReport = 0
      let loaded = 0

      if (declaredLength > 0 && declaredLength <= 1_500_000_000) {
        const buffer = new Uint8Array(declaredLength)
        let overflow: Uint8Array[] | null = null
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          if (!overflow && loaded + value.byteLength <= buffer.byteLength) {
            buffer.set(value, loaded)
          } else {
            if (!overflow) overflow = [buffer.subarray(0, loaded)]
            overflow.push(value)
          }
          loaded += value.byteLength
          const t = nowMs()
          if (t - lastReport >= 100) {
            lastReport = t
            onProgress(loaded)
          }
        }
        onProgress(loaded)
        if (!overflow) {
          return loaded === buffer.byteLength ? buffer : buffer.subarray(0, loaded)
        }
        const whole = new Uint8Array(loaded)
        let at = 0
        for (const part of overflow) {
          whole.set(part, at)
          at += part.byteLength
        }
        return whole
      }

      const parts: Uint8Array[] = []
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        parts.push(value)
        loaded += value.byteLength
        const t = nowMs()
        if (t - lastReport >= 100) {
          lastReport = t
          onProgress(loaded)
        }
      }
      onProgress(loaded)
      const whole = new Uint8Array(loaded)
      let at = 0
      for (const part of parts) {
        whole.set(part, at)
        at += part.byteLength
      }
      return whole
    },

    /**
     * Files anywhere Sondra can see that match a query on its notes,
     * `appProperties has { key='sondraAn' and value='…' }`, oldest first.
     */
    async search(q: string, signal?: AbortSignal): Promise<DriveFile[]> {
      const found = await json<{ files?: Record<string, unknown>[] }>(
        `${endpoints.api}/files?${query({
          q: `${q} and mimeType != '${FOLDER_TYPE}' and trashed = false`,
          fields: `files(${FILE_FIELDS},appProperties,createdTime)`,
          orderBy: 'createdTime',
          spaces: 'drive',
          pageSize: '200',
        })}`,
        { signal },
      )
      return (found.files ?? []).map(asFile)
    },

    /** A new file in a folder below „Sondra“, with Sondra's notes on it. Never replaces one. */
    async create(
      path: string[],
      name: string,
      data: Blob | PartedData,
      options: { mime?: string; appProperties?: Record<string, string>; onProgress?: (loaded: number, total: number) => void; signal?: AbortSignal } = {},
    ): Promise<DriveFile> {
      const mime = options.mime || data.type || 'application/octet-stream'
      const extra = options.appProperties ? { appProperties: options.appProperties } : {}
      const put = async () => {
        const parentId = path.length ? await folderAt(path) : await folder('root')
        options.onProgress?.(0, data.size)
        return data.size <= SIMPLE_LIMIT
          ? await simple(parentId, name, data instanceof Blob ? data : await data.part(0, data.size), mime, null, options.signal, extra)
          : await resumable(parentId, name, data, mime, null, options, extra)
      }
      let file: DriveFile
      try {
        file = await put()
      } catch (error) {
        // The folder remembered from earlier was deleted meanwhile: find or make it anew.
        if (!(error instanceof DriveError) || error.code !== 'missing' || !path.length) throw error
        foldersAt.delete(path.join('/'))
        file = await put()
      }
      options.onProgress?.(data.size, data.size)
      return file
    },

    /** New content for a file Sondra made; its name, folder and notes stay. */
    async rewrite(id: string, data: Blob, mime = 'application/json'): Promise<DriveFile> {
      return asFile(
        await json(`${endpoints.upload}/files/${encodeURIComponent(id)}?uploadType=media&fields=${FILE_FIELDS},appProperties`, {
          method: 'PATCH',
          headers: { 'Content-Type': mime },
          body: data,
        }),
      )
    },

    /** Into Drive's bin, where it stays restorable for 30 days; one that is gone already is fine. */
    async trash(id: string): Promise<void> {
      try {
        await call(`${endpoints.api}/files/${encodeURIComponent(id)}?fields=id`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: JSON.stringify({ trashed: true }),
        })
        // It may have been a folder whose path is remembered.
        foldersAt.clear()
      } catch (error) {
        if (!(error instanceof DriveError) || error.code !== 'missing') throw error
      }
    },

    /**
     * What Sondra put into Drive's bin and it still keeps (30 days), the last
     * first. `drive.file` shows only the files Sondra made, so this is never
     * more than Sondra's own.
     */
    async trashed(): Promise<DriveFile[]> {
      const files: DriveFile[] = []
      let pageToken = ''
      do {
        const page = await json<{ files?: Record<string, unknown>[]; nextPageToken?: string }>(
          `${endpoints.api}/files?${query({
            q: `trashed = true and mimeType != '${FOLDER_TYPE}'`,
            fields: `nextPageToken,files(${FILE_FIELDS},trashedTime)`,
            orderBy: 'modifiedTime desc',
            spaces: 'drive',
            pageSize: '200',
            ...(pageToken ? { pageToken } : {}),
          })}`,
        )
        files.push(...(page.files ?? []).map(asFile))
        pageToken = page.nextPageToken ?? ''
      } while (pageToken && files.length < 2000)
      return files
    },

    /** Out of Drive's bin, back where it was. */
    async untrash(id: string): Promise<void> {
      await call(`${endpoints.api}/files/${encodeURIComponent(id)}?fields=id`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ trashed: false }),
      })
    },

    /** Deletes a file for good; one that is gone already is fine. */
    async remove(id: string): Promise<void> {
      try {
        await call(`${endpoints.api}/files/${encodeURIComponent(id)}`, { method: 'DELETE' })
      } catch (error) {
        if (!(error instanceof DriveError) || error.code !== 'missing') throw error
      }
    },

    /** A file's content as a stream, for something too large to hold. */
    async open(id: string, signal?: AbortSignal): Promise<Response> {
      return call(`${endpoints.api}/files/${encodeURIComponent(id)}?alt=media`, { signal })
    },

    async account(): Promise<{ name: string; email: string }> {
      const about = await json<{ user?: { displayName?: string; emailAddress?: string } }>(
        `${endpoints.api}/about?fields=${encodeURIComponent('user(displayName,emailAddress)')}`,
      )
      return { name: about.user?.displayName ?? '', email: about.user?.emailAddress ?? '' }
    },
  }
}

export type DriveClient = ReturnType<typeof createDriveClient>
