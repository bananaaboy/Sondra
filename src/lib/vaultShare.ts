/**
 * One PIN for every device of the Google account, or one for this device only (1.3.1: „einstellen, ob das Passwort
 * überall sein soll, also mit Google Drive, oder nur lokal“).
 *
 * „Überall“ shares the data key, not the PIN: the key this device's PIN wraps goes, wrapped exactly so, into
 * `Sondra/Sperre/Sondra-Sperre.json` in Drive. Another device of the account finds it and offers to take it — the PIN
 * is typed there once, opens that key, and what the device guarded is sealed again with it. From then on a changed PIN
 * (the same key, wrapped anew) reaches every device by itself, and so does taking the PIN away.
 *
 * What it costs is said where it is chosen: the wrapped key lies in Drive, and whoever can read that Drive can try
 * PINs against it offline — a short PIN does not hold long against that. „Nur auf diesem Gerät“ keeps it here.
 */

import { create } from 'zustand'
import { driveReadable, putIntoSondra, readDriveFile, readDriveTree } from './googleDrive'
import { adoptShared, dropPinOpen, lockToShare, markShared, takeSharedChange, vaultOpen, vaultSettings, type SharedLock } from './vault'

const PATH = ['Sperre']
const FILE = 'Sondra-Sperre.json'
/** An offer this device turned down: not asked again for this change of the PIN. Outside the guarded keys. */
const DECLINED = 'sondra:sperre:nicht-uebernehmen'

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

export const useVaultShare = create<{ state: ShareState; record: SharedRecord | null; checking: boolean; problem: string | null; at: number | null }>(() => ({
  state: 'quiet',
  record: null,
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
}

/** „Nur auf diesem Gerät“: the PIN stays here; the others keep theirs, and none is offered any more. */
export async function keepLocal(): Promise<void> {
  const at = Date.now()
  if (driveReadable() && pinShared()) await writeRecord({ v: 1, at, mode: 'local', by: deviceName() })
  markShared(null)
  useVaultShare.setState({ state: 'quiet', record: null, at })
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
}

/** Takes the account's PIN on this device (typed here once). False for a wrong PIN. */
export async function adoptAccountPin(pin: string): Promise<boolean> {
  const record = useVaultShare.getState().record ?? (await readRecord())
  if (!record || record.mode !== 'pin' || !record.lock) throw new Error('Im Konto ist keine gemeinsame Sperre mehr.')
  const ok = await adoptShared(pin, record.lock, record.at)
  if (ok) useVaultShare.setState({ state: 'quiet', record: null })
  return ok
}

export function declineAccountPin(): void {
  const record = useVaultShare.getState().record
  try {
    if (record) localStorage.setItem(DECLINED, String(record.at))
  } catch {
    /* asked again next time */
  }
  useVaultShare.setState({ state: 'quiet', record: null })
}

let running: Promise<void> | null = null
/**
 * A look at Drive: takes a changed PIN or a removal over (this device shares it), or offers the account's PIN (it
 * does not). Quietly nothing without Drive; never a sign-in.
 */
export function checkAccountPin(force = false): Promise<void> {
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
        if (record.mode === 'pin' && record.lock) takeSharedChange(record.lock, record.at)
        else if (record.mode === 'removed') await dropPinOpen()
        else markShared(null)
        return void useVaultShare.setState({ state: 'quiet', record: null })
      }
      let declined = 0
      try {
        declined = Number(localStorage.getItem(DECLINED)) || 0
      } catch {
        declined = 0
      }
      if (record.mode === 'pin' && (force || declined < record.at)) useVaultShare.setState({ state: 'offer', record })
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
