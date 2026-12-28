/**
 * One PIN for every device of the Google account, or one for this device only (1.3.1: „einstellen, ob das Passwort
 * überall sein soll, also mit Google Drive, oder nur lokal“).
 *
 * „Überall“ shares the data key, not the PIN: the key this device's PIN wraps goes, wrapped exactly so, into
 * `Sondra/Sperre/Sondra-Sperre.json` in Drive. Another device of the account finds it and offers to take it — the PIN
 * is typed there once, opens that key, and what the device guarded is sealed again with it. From then on a changed PIN
 * (the same key, wrapped anew) reaches every device by itself, and so does taking the PIN away.
 *
 * With it the lists Sondra keeps in Drive are sealed too (1.3.13, `driveSeal.ts`).
 *
 * What it costs is said where it is chosen: the wrapped key lies in Drive, and whoever can read that Drive can try
 * PINs against it offline — a short PIN does not hold long against that. „Nur auf diesem Gerät“ keeps it here.
 */

import { create } from 'zustand'
import { fromDrive, isDriveSealed, useDriveShut } from './driveSeal'
import { driveReadable, putIntoSondra, readDriveFile, readDriveTree, trashDriveFiles } from './googleDrive'
import { adoptShared, dropPinOpen, lockToShare, markShared, takeSharedChange, vaultOpen, vaultSettings, type SharedLock } from './vault'

const PATH = ['Sperre']
const FILE = 'Sondra-Sperre.json'
/**
 * An offer this device turned down: the line under the header does not ask again for this change of the PIN. The offer
 * itself stays in „Einstellungen“ → „Sperre“. The mark says that the refusal was given knowing that it stops the lists
 * in Drive (1.3.13); one without it dates from when it cost nothing, and is asked for once more.
 */
const DECLINED = 'sondra:sperre:nicht-uebernehmen'
const DECLINED_MARK = 'listen:'

export interface SharedRecord {
  v: 1
  /** When it was last changed; the newest wins. */
  at: number
  /** `pin`: this PIN everywhere. `local`: every device keeps its own (no longer shared). `removed`: the PIN went, everywhere. */
  mode: 'pin' | 'local' | 'removed'
  lock?: SharedLock
  /** The device that changed it, by name — shown, not trusted. */
  by?: string
}

export type ShareState =
  /** Nothing to say: no record, or this device is in step. */
  | 'quiet'
  /** The account has a PIN for every device, and this one does not use it yet. */
  | 'offer'

export const useVaultShare = create<{ state: ShareState; record: SharedRecord | null; declined: boolean; checking: boolean; problem: string | null; at: number | null }>(() => ({
  state: 'quiet',
  record: null,
  declined: false,
  checking: false,
  problem: null,
  at: null,
}))

function parse(text: string): SharedRecord | null {
  try {
    const value = JSON.parse(text) as Partial<SharedRecord>
    if (value?.v !== 1 || typeof value.at !== 'number' || (value.mode !== 'pin' && value.mode !== 'local' && value.mode !== 'removed')) return null
    if (value.mode === 'pin') {
      const lock = value.lock
      if (!lock || lock.v !== 1 || typeof lock.salt !== 'string' || typeof lock.wrapped !== 'string' || typeof lock.rounds !== 'number' || lock.rounds < 100_000) return null
    }
    return value as SharedRecord
  } catch {
    return null
  }
}

async function readRecord(): Promise<SharedRecord | null> {
  const { files } = await readDriveTree({ under: PATH, make: false, limit: 20 })
  const file = files.find((entry) => entry.path === FILE)
  if (!file) return null
  return parse(new TextDecoder().decode(await readDriveFile(file.id)))
}

async function writeRecord(record: SharedRecord): Promise<void> {
  await putIntoSondra(PATH, FILE, new Blob([JSON.stringify(record)], { type: 'application/json' }), 'application/json', 'replace')
}

const deviceName = () => {
  try {
    return (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || 'ein Gerät'
  } catch {
    return 'ein Gerät'
  }
}

/** Whether this device's PIN holds everywhere. */
export const pinShared = (): boolean => Boolean(vaultSettings()?.shared)

/** „Auf allen Geräten“: this device's PIN goes to Drive. Needs a PIN set and given here. */
export async function shareEverywhere(): Promise<void> {
  const lock = lockToShare()
  if (!lock || !vaultOpen()) throw new Error('Richten Sie zuerst eine Sperre ein.')
  if (!driveReadable()) throw new Error('Dafür muss Google Drive verbunden sein.')
  const at = Date.now()
  await writeRecord({ v: 1, at, mode: 'pin', lock, by: deviceName() })
  markShared(at)
  useVaultShare.setState({ state: 'quiet', record: null, at })
  void layDownAnew()
}

/** „Nur auf diesem Gerät“: the PIN stays here; the others keep theirs, and none is offered any more. */
export async function keepLocal(): Promise<void> {
  const at = Date.now()
  if (driveReadable() && pinShared()) await writeRecord({ v: 1, at, mode: 'local', by: deviceName() })
  markShared(null)
  useVaultShare.setState({ state: 'quiet', record: null, at })
  void layDownAnew()
}

/** The lists in Drive follow the lock at once (`driveSeal.ts`): sealed now that it holds for the account, readable when it does not. */
async function layDownAnew(): Promise<void> {
  const [{ syncMerklisteWithDrive }, { syncShared }, { syncProfiles }, { syncGalleryWithDrive }, { syncCovers }] = await Promise.all([
    import('./googleDrive'),
    import('./driveShared'),
    import('./profilesDrive'),
    import('./galleryDrive'),
    import('./coverStore'),
  ])
  await syncMerklisteWithDrive({ quiet: true })
  await syncShared()
  await syncProfiles()
  await syncGalleryWithDrive()
  await syncCovers()
}

/** After the PIN changed here: the others take the new wrapping. */
export async function afterPinChanged(): Promise<void> {
  if (!pinShared() || !driveReadable()) return
  const lock = lockToShare()
  if (!lock) return
  const at = Date.now()
  await writeRecord({ v: 1, at, mode: 'pin', lock, by: deviceName() }).catch(() => undefined)
  markShared(at)
}

/** After the PIN was taken away here while it was shared: it goes everywhere. */
export async function afterPinRemoved(wasShared: boolean): Promise<void> {
  if (!wasShared || !driveReadable()) return
  await writeRecord({ v: 1, at: Date.now(), mode: 'removed', by: deviceName() }).catch(() => undefined)
  void layDownAnew()
}

/** Where Sondra's sealed lists lie, below „Sondra“. */
const SEALED_FOLDERS = [['Merkliste'], ['Kalender'], ['Abspielen'], ['Wrapped'], ['Profile'], ['Lesen'], ['Dateien', 'Bilder']]

/**
 * Nobody knows the account's PIN any more: its lists in Drive are noise for good. They go into Drive's bin, the lock no
 * longer holds for the account, and this device's lists go there anew. A device that still has the lock keeps it as
 * its own and puts its lists in again with its next round, so nothing it knows is lost.
 */
export async function startAnewInDrive(): Promise<number> {
  if (!driveReadable()) throw new Error('Dafür muss Google Drive verbunden sein.')
  const gone: string[] = []
  for (const under of SEALED_FOLDERS) {
    const { files } = await readDriveTree({ under, make: false, limit: 20_000 })
    for (const file of files) {
      if (!/^\.?sondra-[\w-]+\.(json|sqlite)$/i.test(file.path)) continue
      const bytes = await readDriveFile(file.id)
      if (!isDriveSealed(bytes)) continue
      const opens = await fromDrive(bytes).then(() => true, () => false)
      if (!opens) gone.push(file.id)
    }
  }
  // The covers say in their names whose key they were sealed with.
  gone.push(...(await (await import('./coverStore')).coversNobodyOpens()))
  if (gone.length) await trashDriveFiles(gone)
  // A lock of this device that holds for the account goes on doing so: only what nobody opens any more is gone.
  if (!pinShared()) await writeRecord({ v: 1, at: Date.now(), mode: 'local', by: deviceName() })
  useVaultShare.setState({ state: 'quiet', record: null })
  useDriveShut.setState({ shut: [] })
  void layDownAnew()
  return gone.length
}

/** Takes the account's PIN on this device (typed here once). False for a wrong PIN. */
export async function adoptAccountPin(pin: string): Promise<boolean> {
  const record = useVaultShare.getState().record ?? (await readRecord())
  if (!record || record.mode !== 'pin' || !record.lock) throw new Error('Im Konto ist keine gemeinsame Sperre mehr.')
  const ok = await adoptShared(pin, record.lock, record.at)
  if (ok) {
    useVaultShare.setState({ state: 'quiet', record: null })
    void layDownAnew()
  }
  return ok
}

export function declineAccountPin(): void {
  const record = useVaultShare.getState().record
  try {
    if (record) localStorage.setItem(DECLINED, `${DECLINED_MARK}${record.at}`)
  } catch {
    /* asked again next time */
  }
  useVaultShare.setState({ declined: true })
}
function declinedAt(): number {
  try {
    const value = localStorage.getItem(DECLINED) ?? ''
    return value.startsWith(DECLINED_MARK) ? Number(value.slice(DECLINED_MARK.length)) || 0 : 0
  } catch {
    return 0
  }
}

let running: Promise<void> | null = null
/**
 * A look at Drive: takes a changed PIN or a removal over (this device shares it), or offers the account's PIN (it
 * does not). Quietly nothing without Drive; never a sign-in.
 */
export function checkAccountPin(): Promise<void> {
  if (!driveReadable()) return Promise.resolve()
  running ??= (async () => {
    useVaultShare.setState({ checking: true, problem: null })
    try {
      const record = await readRecord()
      useVaultShare.setState({ at: Date.now() })
      if (!record) return void useVaultShare.setState({ state: 'quiet', record: null })
      const mine = vaultSettings()
      if (mine?.shared) {
        if (record.at <= mine.shared) return
        if (record.mode === 'pin' && record.lock) {
          const taken = await takeSharedChange(record.lock, record.at)
          if (taken === 'later') return
          if (taken === 'other') return void useVaultShare.setState({ state: 'offer', record, declined: false })
        }
        else if (record.mode === 'removed') await dropPinOpen()
        else markShared(null)
        return void useVaultShare.setState({ state: 'quiet', record: null })
      }
      if (record.mode === 'pin') useVaultShare.setState({ state: 'offer', record, declined: declinedAt() >= record.at })
      else useVaultShare.setState({ state: 'quiet', record: null })
    } catch (error) {
      useVaultShare.setState({ problem: error instanceof Error ? error.message : String(error) })
    } finally {
      useVaultShare.setState({ checking: false })
    }
  })().finally(() => {
    running = null
  })
  return running
}
