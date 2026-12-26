/**
 * Sondra's lists in Google Drive, sealed (1.3.13): the Merkliste with „Lesen“, the Kalender, „Weiter bei“, Wrapped's
 * journal, the profiles, the gallery's notes.
 *
 * Every device of the account must read them, so the key must be one they all have, and it must not lie beside them.
 * That is so exactly when the lock holds „auf allen Geräten“ (`vaultShare.ts`): then all of them open the same data
 * key with the same PIN, and the key for Drive is derived from it (`accountKey` in `vault.ts`). Without such a lock
 * the lists lie there as before, guarded by the Google account alone — a key stored next to them would only look
 * like a seal.
 *
 * A sealed file says so in its first bytes and names its key, so a device that does not have it knows why it cannot
 * read — and never writes over it. A version before 1.3.13 takes it for a file that is not Sondra's and leaves it
 * alone too. A key once used is remembered here (sealed like everything Sondra keeps): when the lock is taken away
 * on another device, this one can still open the file and lay it down readable again.
 *
 * What the person puts into Drive to open elsewhere — films, pictures, projects — stays as it is.
 */
import { create } from 'zustand'
import { openRaw, sealRaw } from './sealing'
import { accountKey, accountKeysKnown, vaultOpen, vaultSettings } from './vault'

const HEAD = new TextEncoder().encode('SondraDrive1\0\0\0\0')
const ID = 8

/** Said wherever a list in Drive stays shut; with a button to the place where one can (`DriveSealedNote`). */
export const SEALED_TEXT = 'Ihre Listen in Drive sind mit der Sperre verschlüsselt, die auf Ihren anderen Geräten gilt. Geben Sie sie hier einmal ein, unter Einstellungen → Sperre. Dann gleicht auch dieses Gerät wieder ab.'

export class DriveSealed extends Error {
  constructor() {
    super(SEALED_TEXT)
    this.name = 'DriveSealed'
  }
}

/** Which of the lists in Drive this device could not open at its last look; „Sperre“ in the settings says what helps. */
type SealedList = 'merkliste' | 'kalender' | 'weiter' | 'tagebuch' | 'profile'
export const useDriveShut = create<{ shut: readonly SealedList[] }>(() => ({ shut: [] }))
export function noteShut(list: SealedList, isShut: boolean): void {
  const { shut } = useDriveShut.getState()
  if (shut.includes(list) !== isShut) useDriveShut.setState({ shut: isShut ? [...shut, list] : shut.filter((entry) => entry !== list) })
}

const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
const unhex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16))

export const isDriveSealed = (bytes: Uint8Array): boolean => bytes.length > HEAD.length + ID && HEAD.every((byte, index) => bytes[index] === byte)

/** As it goes to Drive: sealed while the account has a lock this device can open, else as it is. */
export async function toDrive(plain: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const key = await accountKey()
  if (!key) {
    // The lock holds for the account but is shut here: better nothing in Drive than something readable.
    if (vaultSettings()?.shared && !vaultOpen()) throw new DriveSealed()
    return plain as Uint8Array<ArrayBuffer>
  }
  const sealed = sealRaw(key.key, plain)
  const out = new Uint8Array(HEAD.length + ID + sealed.length)
  out.set(HEAD)
  out.set(unhex(key.id), HEAD.length)
  out.set(sealed, HEAD.length + ID)
  return out
}

/** As it came from Drive, opened; `by` is the key it was sealed with (null: it lay there readable). Throws `DriveSealed`. */
export async function fromDrive(bytes: Uint8Array): Promise<{ plain: Uint8Array; by: string | null }> {
  if (!isDriveSealed(bytes)) return { plain: bytes, by: null }
  const by = hex(bytes.subarray(HEAD.length, HEAD.length + ID))
  await accountKey()
  const key = accountKeysKnown().find((entry) => entry.id === by)
  if (!key) throw new DriveSealed()
  try {
    return { plain: openRaw(key.key, bytes.subarray(HEAD.length + ID)), by }
  } catch {
    throw new DriveSealed()
  }
}

/**
 * Whether a file lies in Drive the wrong way — readable though the account has a lock, or sealed with a key that no
 * longer holds — and has to be written again although nothing in it changed. The account is asked first: a lock taken
 * away elsewhere would otherwise have two devices writing against each other.
 */
export async function liesWrong(by: string | null): Promise<boolean> {
  if (((await accountKey())?.id ?? null) === by) return false
  const { checkAccountPin } = await import('./vaultShare')
  await checkAccountPin()
  return ((await accountKey())?.id ?? null) !== by
}
