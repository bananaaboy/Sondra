/**
 * The profiles in Drive (1.3.2): `Sondra/Profile/Sondra-Profile.json`, shared by every device of the account. A round
 * reads it, merges (per profile and per overlay entry, the later change winning), and writes only when the file does
 * not already hold exactly that. A file there that is not one of profiles is never overwritten. Apart from
 * `profiles.ts` so that module (used by the Merkliste everywhere) does not pull Drive in.
 */
import { DriveSealed, fromDrive, liesWrong, noteShut, toDrive } from './driveSeal'
import { driveReadable, putIntoSondra, readDriveFile, readDriveTree, useDrive } from './googleDrive'
import { onVaultOpen, vaultOpen, vaultSettings, vaultWritable } from './vault'
import { PROFILE_FILE as FILE, PROFILE_PATH as PATH, applyProfileFile, mergeProfileFiles, onProfilesChanged, readProfileFile, useProfiles, type ProfileFile } from './profiles'

const keyOf = (file: ProfileFile) => JSON.stringify(file)

async function round(): Promise<void> {
  if (!driveReadable()) return
  try {
    const { files } = await readDriveTree({ under: PATH, make: false, limit: 20 })
    const found = files.find((entry) => entry.path === FILE)
    let remote: ProfileFile | null = null
    let sealedBy: string | null = null
    if (found) {
      const { plain, by } = await fromDrive(await readDriveFile(found.id))
      sealedBy = by
      try {
        remote = readProfileFile(JSON.parse(new TextDecoder().decode(plain)))
      } catch {
        // Something else stands there under this name: it is never overwritten.
        useProfiles.setState({ problem: 'In Drive liegt unter „Sondra/Profile“ eine Datei, die Sondra nicht lesen kann.' })
        return
      }
    }
    const local = useProfiles.getState().file
    const merged = remote ? mergeProfileFiles(local, remote) : local
    if (keyOf(merged) !== keyOf(local)) applyProfileFile(merged)
    const onlyMain = merged.profiles.length === 1 && !Object.keys(merged.removed).length
    if ((!remote && !onlyMain) || (remote && (keyOf(merged) !== keyOf(remote) || (await liesWrong(sealedBy))))) {
      await putIntoSondra(PATH, FILE, new Blob([await toDrive(new TextEncoder().encode(JSON.stringify(merged)))], { type: 'application/json' }), 'application/json', 'replace')
    }
    noteShut('profile', false)
    useProfiles.setState({ syncedAt: Date.now(), problem: null })
  } catch (error) {
    if (error instanceof DriveSealed) noteShut('profile', true)
    useProfiles.setState({ problem: error instanceof Error ? error.message : String(error) })
  }
}

let running: Promise<void> | null = null
let again = false
export function syncProfiles(): Promise<void> {
  if (!vaultWritable() || (vaultSettings()?.shared && !vaultOpen())) return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  running = round().finally(() => {
    running = null
    if (again) {
      again = false
      void syncProfiles()
    }
  })
  return running
}

let timer = 0
let watching = false
/** Rounds at the start, 2.5 s after every change, every 20 minutes and on coming back to the window. */
export function watchProfiles(): void {
  if (watching || typeof window === 'undefined') return
  watching = true
  onProfilesChanged(() => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void syncProfiles(), 2500)
  })
  void syncProfiles()
  onVaultOpen(() => window.setTimeout(() => void syncProfiles(), 0))
  // Signed in to Drive later: a round right then.
  useDrive.subscribe((state, before) => {
    if (state.connected && !before.connected) void syncProfiles()
  })
  window.setInterval(() => void syncProfiles(), 20 * 60_000)
  let last = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return
    last = Date.now()
    void syncProfiles()
  })
}
